# AURORA 0.1 — Development Notes

## Target Environment & Inspected Versions

- **OS**: Ubuntu 26.04.1 LTS (Resolute Raccoon), Wayland (`ubuntu:GNOME`)
- **GNOME Shell**: `50.1` (extension declares `shell-version: ["49", "50"]`)
- **GJS**: `1.88.0`
- **GLib / `glib-compile-schemas`**: `2.88.0`
- **Typelibs verified**: `Shell-18`, `St-18`, `Clutter-18`, `Meta-18`, `Mtk-18`, `Cogl-18`
- **Host RAM**: `7.0 GiB` total (directly matches the 8 GB laptop target)
- **Host icon theme**: `Yaru-magenta-dark`
- **Host `favorite-apps` count**: `30` (motivated automatic overflow clamping in `geometry.js`)

## Verified GNOME Shell 50.1 API Discoveries

Every Shell/Clutter/Meta/St API used by AURORA was inspected directly against installed typelibs and verified in headless GNOME Shell `50.1`:

1. **`LayoutManager.addChrome` parameter change (caught in headless test)**:
   - GNOME Shell 50 removed `affectsInputRegion` from `LayoutManager._trackActor` (`params.js` throws `Error: Unrecognized parameter "affectsInputRegion"`).
   - **Fix**: `ShellCompat.addChrome()` forwards only `trackFullscreen` and `affectsStruts` (`affectsStruts: false, trackFullscreen: true`).

2. **`St.BoxLayout` orientation**:
   - Uses `orientation: Clutter.Orientation.HORIZONTAL | VERTICAL` (avoids deprecated `vertical` boolean property).

3. **`St.IconTheme` & `St.TextureCache` (St-18)**:
   - `St.IconTheme` has `new()`, `lookup_by_gicon()`, and `rescan_if_needed()` — it does **not** have `get_default()` or `has_gicon()`.
   - Theme invalidation hooks onto `St.TextureCache.get_default()` signal `'icon-theme-changed'` and `St.ThemeContext.get_for_stage(global.stage)` signal `'changed'`.
   - File-backed missing icons (`Gio.FileIcon`) are verified directly with `get_file().query_exists(null)` so broken paths cleanly fall back to `application-x-executable`.

4. **`Clutter.BinLayout` alignment for running indicator dots (caught in screenshots)**:
   - Inside `Clutter.BinLayout`, `St.Widget` with only CSS `width`/`height` collapsed to `0×0` until explicit `set_size()` + `min-width`/`min-height` were applied.
   - Furthermore, `y_align: END` / `x_align: START` required `x_expand: true, y_expand: true` on both `_icon` and `_indicator` so `BinLayout` places dots cleanly in the `10px` gutter outside the icon rather than centered over the icon.

5. **Trash GVFS integration**:
   - On Ubuntu 26.04.1, `Gio.AppInfo.get_default_for_uri_scheme('trash')` returns `undefined`, **but** `Gio.File.new_for_uri('trash:///').query_default_handler(null)` succeeds and returns `org.gnome.Nautilus.desktop`.
   - `query_info_async('trash::item-count,standard::icon', ...)` and `monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null)` (`GDaemonFileMonitor`) both work cleanly without polling.
   - All async queries track a `Gio.Cancellable` inside `ResourceManager`.

## Compatibility Module (`src/core/shell-compat.js`) Risks

| Integration Point | Reason Isolated | Risk & Fallback |
| --- | --- | --- |
| `resource:///org/gnome/shell/ui/appFavorites.js` | Internal Shell JS module | Low-medium: API stable 45–50. Falls back to `[]` if unavailable. |
| `OverviewControls.ControlsState.APP_GRID` | Internal enum for Show Applications | Low: falls back to `Main.overview.show()` / `toggle()`. |
| `Main.layoutManager.addChrome` | Params differ between older/newer Shell | Medium: sanitizes params to `trackFullscreen` & `affectsStruts`. |
| `Main.extensionManager.lookup` | Internal read-only conflict check | Low: wrapped in `try/catch`; strictly read-only, never disables other docks. |
| `trash:///` GVFS backend | Depends on host GVFS + file manager | Low: Trash shortcut is hidden automatically if unsupported. |

## Performance & Memory Architecture

Designed specifically for 8 GB RAM laptops:

- **Zero background daemon / zero polling**: Every update is driven by GObject/Clutter/GVFS signals (`app-state-changed`, `installed-changed`, `changed`, `notify::focus-app`, `windows-changed`, `position-changed`, `size-changed`, `GDaemonFileMonitor`).
- **Actor minimization**:
  - Single shared `_tooltip` `St.Label` owned by `Dock` (not one per item).
  - Each `DockItem` uses only 3 child actors (`_slot`, `_icon`, `_indicator`) inside its `St.Button`.
- **Actor reuse & diffing**: `Dock._syncApps()` keeps a `Map<string, DockItem>` and updates/reorders existing items in place.
- **Bounded icon cache**: `IconCache` is an LRU map capped at `128` `Gio.Icon` descriptors (never caching shared `Clutter.Actor` instances across parents).
- **Per-app window signal scoping**: `AppManager` connects `windows-changed` only for currently running/starting apps and disconnects immediately when an app stops.
- **GPU-only magnification**: `MagnificationController` mutates `scale_x`/`scale_y` and `translation_x`/`translation_y` directly on pointer motion without triggering layout allocations.
- **Coalesced updates**: Burst `app-state-changed` events are batched onto a single `GLib.PRIORITY_DEFAULT_IDLE` pass.
- **Stop transitions when hidden**: `AutoHideController` calls `onHidden` → cancels magnification transitions and hides the tooltip immediately; sets `visible = false` and `reactive = false` once hidden.
- **Deterministic teardown**: `SignalTracker` + `ResourceManager` guarantee every signal, timeout, idle callback, `Gio.FileMonitor`, and `Gio.Cancellable` is cleaned up in LIFO/reverse order on `disable()`.

## Overflow-Safe Auto-Fit Layout

Because the test host has `30` favorite apps configured, `src/utils/geometry.js` implements a pure `computeDockGeometry()` function that fits items inside `96%` of the monitor's usable workarea along the main axis:

1. Keeps configured `dock-icon-size` and `dock-spacing` whenever they fit.
2. When overflowing, tightens spacing down to `2px` and reduces padding proportionally first.
3. If still overflowing, scales `effectiveIconSize` down smoothly to a floor of `24px`.
4. Accounts for the `1px` panel border (`+2px` total) on both axes and reserves `10px` on the screen-edge side for running indicators.

## Deferred Future Work (Not in Release 0.1)

- Right-click quicklists / context menus
- Drag-and-drop pinning & icon reordering
- Window thumbnail previews
- Dynamic GPU-expanded dock pill during hover magnification
- Multi-monitor dock cloning
- Backdrop blur shader
