# Changelog

All notable changes to AURORA will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-19

### Added
- Floating macOS Sequoia-inspired dock extension (`aurora@aurora.dev`) for GNOME Shell 49 and 50.
- Event-driven application discovery and deduplication via `Shell.AppSystem`, `Shell.WindowTracker`, and `AppFavorites` (zero polling, zero `.desktop` scanning).
- Single-click launch, unminimize/focus, and active-workspace window cycling for multi-window apps.
- Optional running indicators (`4px` dot for running apps, `10×4px` pill for the focused app).
- Smooth cosine-falloff hover magnification using GPU transforms (`scale_x`/`scale_y`, `translation_x`/`translation_y`) with a single shared floating tooltip actor.
- Flicker-resistant auto-hide supporting `never`, `intelligent` (window-overlap aware), and `always` modes with Overview suppression.
- Optional Show Applications launcher and event-driven GVFS Trash shortcut (auto-hidden if unavailable), separated by a hairline divider.
- Overflow-safe auto-fit layout engine (`src/utils/geometry.js`) for large favorites lists and smaller monitors.
- Bounded LRU `Gio.Icon` metadata cache with missing-icon fallback (`application-x-executable`).
- Complete GSettings schema (`org.gnome.shell.extensions.aurora`) with 13 validated keys and a Libadwaita preferences window (`prefs.js`).
- Isolated GNOME Shell compatibility layer (`src/core/shell-compat.js`), signal tracker (`src/utils/signals.js`), and resource manager (`src/core/resource-manager.js`).
- Installer script (`scripts/install.sh`), packaging script (`scripts/package.sh`), and 35 standalone GJS unit tests (`scripts/test-unit.js`).
- Documentation: `README.md`, `docs/development-notes.md`, `docs/test-report.md`, and screenshots from headless GNOME Shell 50.1.

### Fixed (during 0.1.0 verification)
- Removed legacy `affectsInputRegion` parameter passed to `Main.layoutManager.addChrome()` for GNOME Shell 50 compatibility.
- Fixed running indicator dot sizing and gutter alignment inside `Clutter.BinLayout`.
- Added explicit `Gio.FileIcon` existence check so missing file-backed icons fall back cleanly to `application-x-executable`.
- Accounted for panel CSS border width in geometry calculations and centered vertical/horizontal separator alignment.
