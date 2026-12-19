# AURORA 0.1 — Test Report

**Date**: 2026-12-19  
**Environment**: Ubuntu 26.04.1 LTS (Wayland), GNOME Shell `50.1`, GJS `1.88.0`, `7.0 GiB` total RAM  
**Test isolation**: All GNOME Shell tests ran inside isolated `dbus-run-session -- gnome-shell --headless --virtual-monitor 1920x1080` environments with separate `XDG_DATA_HOME`, `XDG_CONFIG_HOME`, `XDG_RUNTIME_DIR`, and `dconf` databases. The user's live desktop session and `ubuntu-dock@ubuntu.com` were never modified.

---

## 1. Automated Validation Summary

| Check | Command / Harness | Result |
| --- | --- | --- |
| GSettings schema strict compile | `glib-compile-schemas --strict schemas/` | **PASS** |
| ES module syntax check (all `.js` files) | `node --input-type=module --check` | **PASS** |
| Standalone GJS unit tests (`geometry`, `magnification`, `rectsOverlap`, `SignalTracker`, `ResourceManager`) | `gjs -m scripts/test-unit.js` | **PASS (35 / 35)** |
| Headless GNOME Shell 50.1 E2E suite | Isolated virtual monitor (`1920×1080`) | **PASS** |
| `Shell.log` audit (`AURORA`, `JS ERROR`, `CRITICAL`, `exception`) | Filtered grep across `full.log` | **PASS (0 errors, 0 criticals)** |

---

## 2. Test Matrix (`0.1v.md` Section 8)

| # | Scenario | Method | Status | Evidence / Notes |
| --- | --- | --- | --- | --- |
| 1 | Extension enable | Headless Shell 50.1 | **PASS** | Loaded cleanly (`State: ACTIVE`); caught and fixed GNOME 50 `affectsInputRegion` removal during initial run. |
| 2 | Extension disable | Headless Shell 50.1 | **PASS** | Cleanly transitions to `State: INACTIVE`; `getDebugStats().active === false`. |
| 3 | Repeated enable/disable (10×) | Headless Shell 50.1 | **PASS** | Exact signal counts matched before and after 10 cycles (`settings:1, monitor:3, dock:3, appManager:4, mag:3, autoHide:9, items:24`, `sources:0`, `monitors:1`). |
| 4 | Application launch | Code + API verification | **PARTIAL / MANUAL** | Uses verified `Shell.App.activate()`. Real GUI app launch on headless no-X11 session should be manually confirmed on live desktop. |
| 5 | Window focus | Code + API verification | **PARTIAL / MANUAL** | Uses verified `Meta.Window.unminimize()` + `ws.activate()` + `metaWindow.activate()`. Manual live-desktop verification pending. |
| 6 | Application closing | Signal handler verified | **PARTIAL / MANUAL** | `app-state-changed` + per-app `windows-changed` remove non-favorite items and disconnect per-app signals. Manual live test pending. |
| 7 | Multiple windows | Code + API verification | **PARTIAL / MANUAL** | `activateApp()` prefers active workspace and cycles MRU windows via `get_user_time()`. Manual live test pending. |
| 8 | Hover magnification | Unit + Headless Shell 50.1 + Screenshot | **PASS** | Peak scale `1.45×`, symmetric neighbor scaling, outward neighbor displacement (`-15.6px`), tooltip positioned cleanly. Physical trackpad feel pending manual check. |
| 9 | Auto-hide | Headless Shell 50.1 | **PASS (modes) / MANUAL (intelligent overlap)** | `always` hides cleanly (`visible: false`); `never` restores (`visible: true`); Overview suppresses and restores (`hiddenInOverview: true`, `restoredAfterOverview: true`). Live window-overlap dragging in `intelligent` mode pending manual check. |
| 10 | Settings persistence | Headless Shell restart | **PASS** | Values changed (`position=bottom`, `iconSize=52`, `opacity=0.78`, `cornerRadius=22`, `autoHide=intelligent`, `magStrength=1.55`) persisted identically after terminating and restarting GNOME Shell. |
| 11 | Monitor changes | Unit test (`geometry.js`) | **PASS (unit) / MANUAL (hotplug)** | Verified `1920×1080`, `1280×720`, and secondary monitor offset `x=1920`. Physical monitor hotplug pending manual check. |
| 12 | Display scaling | Unit test (`geometry.js`) | **PASS (unit) / MANUAL (live HiDPI)** | `scaleFactor: 2` propagated cleanly; logical St layout verified. Real fractional scaling (`125%`/`150%`/`200%`) pending manual check. |
| 13 | Missing icons | Headless Shell 50.1 | **PASS** | Simulated nonexistent `Gio.FileIcon('/nonexistent/missing-icon-999999.png')` resolved cleanly to `application-x-executable`. |
| 14 | GNOME Shell restart | Headless Shell restart | **PASS** | Second Shell process booted with `aurora@aurora.dev` active, restored all GSettings values, zero errors. |

---

## 3. Memory & CPU Measurements (Actual Measured Values)

Measured via `ps -o rss=,pcpu= -p <gnome-shell-pid>` on the host `7.0 GiB` RAM laptop in isolated headless GNOME Shell `50.1` (`1920×1080`), after settling for 4 seconds post-startup:

| State | RSS (KB) | RSS (MiB) | CPU % (startup-averaged) | Delta vs Baseline |
| --- | --- | --- | --- | --- |
| Baseline (AURORA disabled, idle) | `232,204` | `226.8` | `26.3%` | — |
| AURORA enabled (idle, no test driver) | `242,408` | `236.7` | `24.1%` | **`+10,204 KB` (`+10.0 MiB`)** |
| After full E2E suite + 10× cycles + 6 screenshots | `292,196` | `285.3` | `25.3%` | `+59,992 KB` (`+58.6 MiB`, includes `Shell.Screenshot` & temp background buffers) |

> **Honest note on CPU%**: `ps -o pcpu` reports lifetime average CPU since process start, which is dominated by GNOME Shell's 2–4 second software-rendered headless boot. Long-term idle CPU usage (with no pointer movement or window events) should be checked over several minutes on the live desktop GPU session (`top`/`pidstat`).
>
> **Honest note on RSS**: Idle overhead in headless GNOME Shell `50.1` was **`+10.0 MiB`** (`10` favorite apps + `Show Applications` + `Trash` monitor). With `30` favorite apps and larger HiDPI icon textures on a live GPU desktop, expect slightly higher texture memory.

---

## 4. Signal & Resource Leak Audit (10× Enable/Disable Cycles)

| Counter | Before 10 Cycles | After 10 Cycles | Leak? |
| --- | --- | --- | --- |
| `settingsSignals` | `1` | `1` | No |
| `monitorSignals` | `3` | `3` | No |
| `dockSignals` | `3` | `3` | No |
| `appManagerSignals` | `4` | `4` | No |
| `magnificationSignals` | `3` | `3` | No |
| `autoHideSignals` | `9` | `9` | No |
| `itemSignals` (`12` items × `2`) | `24` | `24` | No |
| `resources.sources` (timers/idles) | `0` | `0` | No |
| `resources.monitors` (GVFS Trash) | `1` | `1` | No |

---

## 5. Actual Screenshots (Headless GNOME Shell 50.1)

All screenshots below were captured directly from the real running headless GNOME Shell `50.1` compositor rendering AURORA 0.1 via `Shell.Screenshot`:

### Default Bottom Floating Dock (Full 1920×1080)
![Default bottom dock](../screenshots/dock-bottom-default.png)

### Default Bottom Dock (Close-up)
![Bottom dock close-up](../screenshots/dock-bottom-crop.png)

### Running Indicators (Dot = Running, Pill = Focused)
*(Note: indicator states for Files, Text Editor, and Terminal were toggled via `DockItem.updateState()` in the isolated test driver to verify visual rendering on headless GNOME Shell without launching GUI apps.)*

![Running indicators](../screenshots/dock-running-indicators.png)

### Hover Magnification & Shared Tooltip (`1.45×`)
![Hover magnification](../screenshots/dock-magnification.png)

### Left Edge Position (with vertical running indicators & separator)
![Left dock](../screenshots/dock-left.png)

### Right Edge Position
![Right dock](../screenshots/dock-right.png)

---

## 6. Issues Caught & Fixed During Testing

1. **GNOME Shell 50 `addChrome` API removal**: Initial headless run threw `Error: Unrecognized parameter "affectsInputRegion"`. Fixed in `src/core/shell-compat.js`, `src/dock/dock.js`, and `src/dock/auto-hide.js` by forwarding only `trackFullscreen` and `affectsStruts`.
2. **Running indicator dot sizing & placement**: Initial `dock-running-indicators.png` showed dots collapsed/misaligned inside `Clutter.BinLayout`. Fixed by setting explicit `set_size()` + CSS `min-width`/`min-height` and `x_expand: true, y_expand: true` on `_icon` and `_indicator`.
3. **Missing file-icon fallback**: `St.IconTheme.lookup_by_gicon()` did not reject a nonexistent `Gio.FileIcon`. Added explicit `gicon.get_file().query_exists(null)` check in `src/utils/icons.js`.
4. **Border & separator alignment**: Accounted for the `1px` panel border (`+2px`) in `geometry.js` and explicitly styled horizontal/vertical separator dimensions and `CENTER` alignment on `_panel`, `_appsBox`, and `_utilitiesBox`.

---

## 7. Unresolved / Manual Live-Desktop Items

The following items require interactive testing on a physical GNOME Wayland desktop session before tagging Release 0.1 production-ready:

1. Launching real apps, focusing minimized windows, closing apps, and cycling multi-window apps by mouse click.
2. Opening the **Trash** shortcut (`trash:///`) and **Show Applications** grid by clicking.
3. Moving real windows over/off the dock in `intelligent` auto-hide mode and checking reveal trigger smoothness.
4. Physical trackpad/mouse hover magnification smoothness and edge-icon feel.
5. Testing `gnome-extensions prefs aurora@aurora.dev` interactively and confirming `ubuntu-dock` disabled coexistence.
6. Multi-monitor hotplug and fractional/HiDPI scaling (`125%`, `150%`, `200%`).
7. Long-duration (15–30 min) idle CPU % and RSS stability check on the live GPU session.
