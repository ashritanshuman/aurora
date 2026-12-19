# AURORA 0.1 — Floating Dock

[![Release](https://img.shields.io/github/v/release/ashritanshuman/aurora)](https://github.com/ashritanshuman/aurora/releases)
[![CI](https://github.com/ashritanshuman/aurora/actions/workflows/ci.yml/badge.svg)](https://github.com/ashritanshuman/aurora/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPLv3%2B-blue.svg)](LICENSE)
![GNOME Shell 49–50](https://img.shields.io/badge/GNOME%20Shell-49%20%7C%2050-4A86CF)

A lightweight, macOS Sequoia-inspired floating application dock for **GNOME Shell 49 and 50** (Ubuntu 25.10 / 26.04+).

![AURORA bottom dock](screenshots/dock-bottom-default.png)

## Features (Release 0.1)

- **Floating Sequoia-inspired design**: Dark translucent rounded container, subtle `1px` border, soft neutral shadow, zero neon or heavy gradients.
- **Native icons**: Uses installed desktop icons from the user's icon theme with automatic fallback (`application-x-executable`) for missing icons.
- **Event-driven app discovery**: Powered by `Shell.AppSystem`, `Shell.WindowTracker`, and `AppFavorites` — no polling and no `.desktop` scanning.
- **Deduplicated favorites & running apps**: Favorites appear in configured order followed by non-favorite running apps with active windows.
- **Single-click launch, focus & window cycling**: Launches stopped apps, unminimizes and focuses single-window apps, and cycles through active-workspace windows on multi-window apps.
- **Running indicators**: Compact `4px` dot for running apps and wider `10×4px` pill for the focused app (optional).
- **Smooth hover magnification**: Cosine falloff curve using GPU transforms (`scale_x`/`scale_y`, `translation_x`/`translation_y`) without triggering container relayouts.
- **Auto-hide**: Supports `never` (always visible), `intelligent` (hides only when overlapped by a window on the active workspace/monitor), and `always`, with flicker-resistant hysteresis and edge reveal zone.
- **Optional utilities**: Configurable **Show Applications** button and **Trash** shortcut (shown automatically only when GVFS Trash and a default file handler are available), separated by a hairline divider.
- **Overflow-safe auto-fit**: Automatically tightens spacing and scales icon size down (min `24px`) so large favorites lists (e.g., 30+ apps) stay centered inside the monitor workarea.
- **Lightweight for 8 GB laptops**: No permanent daemon, no background polling, single shared tooltip actor, bounded icon metadata cache, actor reuse, and strict teardown. Measured idle RAM overhead on GNOME Shell `50.1` is **+10.0 MiB** (see [Test Report](docs/test-report.md)).

## Screenshots

| Running indicators | Hover magnification & tooltip |
| --- | --- |
| ![Running indicators](screenshots/dock-running-indicators.png) | ![Hover magnification](screenshots/dock-magnification.png) |

| Left edge | Right edge |
| --- | --- |
| ![Left dock](screenshots/dock-left.png) | ![Right dock](screenshots/dock-right.png) |

## Requirements

- GNOME Shell **49** or **50** (tested on **Ubuntu 26.04.1 LTS**, GNOME Shell `50.1`, GJS `1.88.0`)
- `glib-compile-schemas` (for installing from source)
- GVFS Trash backend (`trash:///`) if you want the optional Trash shortcut

## Installation

### From GitHub Releases (recommended)

Download `aurora@aurora.dev-v0.1.0.shell-extension.zip` from the [Releases page](https://github.com/ashritanshuman/aurora/releases), then install and enable it:

```bash
gnome-extensions install --force aurora@aurora.dev-v0.1.0.shell-extension.zip
gnome-extensions enable aurora@aurora.dev
```

You can verify the download checksum against `SHA256SUMS.txt` attached to each release.

### From source

```bash
git clone https://github.com/ashritanshuman/aurora.git
cd aurora
./scripts/install.sh
```

Or symlink for development:

```bash
./scripts/install.sh --symlink
```

Then enable the extension:

```bash
gnome-extensions enable aurora@aurora.dev
```

On Wayland, log out and log back in once if GNOME Shell has not yet discovered the newly installed extension directory.

### Coexistence with Ubuntu Dock

AURORA **never** modifies or disables other extensions automatically. If `ubuntu-dock@ubuntu.com` is active, both docks will be visible at the same time (AURORA logs a non-fatal warning in the Shell journal). To use AURORA alone:

```bash
gnome-extensions disable ubuntu-dock@ubuntu.com
```

To restore the default Ubuntu desktop experience:

```bash
gnome-extensions disable aurora@aurora.dev
gnome-extensions enable ubuntu-dock@ubuntu.com
```

### Uninstall

```bash
gnome-extensions disable aurora@aurora.dev
rm -rf ~/.local/share/gnome-shell/extensions/aurora@aurora.dev
```

## Configuration

Open the graphical Libadwaita preferences window:

```bash
gnome-extensions prefs aurora@aurora.dev
```

Or configure any of the 13 validated GSettings keys via CLI (schema: `org.gnome.shell.extensions.aurora`):

| Key | Type | Range / Enum | Default | Description |
| --- | --- | --- | --- | --- |
| `dock-position` | enum | `bottom`, `left`, `right` | `bottom` | Screen edge anchor |
| `dock-icon-size` | int | `24..96` | `48` | Base logical icon size (px) |
| `dock-spacing` | int | `0..24` | `6` | Gap between adjacent icons (px) |
| `dock-margin` | int | `0..32` | `10` | Distance from screen edge (px) |
| `dock-magnification-enabled` | bool | `true`/`false` | `true` | Enable hover magnification |
| `dock-magnification-strength` | double | `1.0..2.0` | `1.45` | Peak scale multiplier |
| `dock-auto-hide` | enum | `never`, `intelligent`, `always` | `never` | Auto-hide mode |
| `dock-running-indicators` | bool | `true`/`false` | `true` | Show running/focused dots |
| `dock-show-applications` | bool | `true`/`false` | `true` | Show Applications grid button |
| `dock-show-trash` | bool | `true`/`false` | `true` | Show Trash shortcut when supported |
| `dock-opacity` | double | `0.2..1.0` | `0.72` | Background surface opacity |
| `dock-corner-radius` | int | `0..32` | `18` | Container corner radius (px) |
| `dock-shadow-enabled` | bool | `true`/`false` | `true` | Soft neutral drop shadow |

Example:

```bash
gsettings set org.gnome.shell.extensions.aurora dock-auto-hide 'intelligent'
gsettings set org.gnome.shell.extensions.aurora dock-icon-size 52
```

## Architecture

```text
extension.js                    Minimal entry point
prefs.js                        Libadwaita preferences UI (13 settings)
stylesheet.css                  Sequoia-inspired dark translucent styles
schemas/                        GSettings XML schema
src/
  core/
    lifecycle.js                Ordered init & reverse-order teardown
    settings.js                 Typed, clamped GSettings wrapper
    resource-manager.js         Tracks timers, idles, monitors, cancellables
    shell-compat.js             Isolated GNOME Shell 49/50 compatibility shims
  dock/
    dock.js                     Main container, actor reuse, shared tooltip, Trash
    dock-item.js                Reusable minimal-actor item + running indicator
    app-manager.js              Signal-driven app discovery & window activation
    magnification.js            Cosine falloff hover magnification (GPU transforms)
    auto-hide.js                Flicker-resistant intelligent/always auto-hide
  utils/
    geometry.js                 Pure layout/auto-fit/overlap/magnification math
    monitor.js                  Monitor, workarea, and scale-factor tracking
    icons.js                    Bounded LRU Gio.Icon cache + fallback handling
    signals.js                  Safe idempotent GObject signal tracker
scripts/
  install.sh                    Validates, compiles schema, installs extension
  test-unit.js                  Standalone GJS unit tests (35 assertions)
docs/
  development-notes.md          API verification, risks & design notes
  test-report.md                Actual test results, RSS metrics & log audit
```

## Known Limitations (Release 0.1)

1. **Fixed panel width during magnification**: For zero-relayout 60 fps performance on low-RAM hardware, the background pill does not dynamically widen during hover magnification. Under extreme magnification (`1.7–2.0×`) on icons near either end of the dock, an outer icon may shift slightly past the panel border.
2. **No right-click context menu / drag reordering / window previews**: Intentionally deferred out of Release 0.1 scope.
3. **Top-edge dock position not included**: `dock-position` supports `bottom`, `left`, and `right` to avoid colliding with GNOME's top bar.
4. **No live blur shader**: Uses dark translucent RGBA background rather than a custom backdrop blur shader to keep GPU/memory cost minimal.
5. **Single target monitor**: Anchors on the primary monitor (`primaryMonitor`). Multi-monitor dock duplication is deferred to a future release.
6. **Trash shortcut requires GVFS**: Automatically hidden if `trash:///` has no default handler on the host system.
7. **Live physical-hardware checks pending**: Automated tests ran in an isolated headless GNOME Shell `50.1` virtual monitor (`1920×1080`). Physical trackpad hover feel, multi-monitor hotplug, and fractional display scaling on real hardware should be manually verified (see [Test Report](docs/test-report.md)).

## Contributing & Security

- See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, test commands, and PR guidelines.
- See [CHANGELOG.md](CHANGELOG.md) for release history.
- See [SECURITY.md](SECURITY.md) for reporting security issues.
- See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community standards.

## License

AURORA is licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`). See [LICENSE](LICENSE) for details.

## Release Status

This repository stops at **Release 0.1** per specification. Release 0.2 work should begin only after reviewing the test report and unresolved manual checks.
