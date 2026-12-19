# Contributing to AURORA

Thanks for your interest in contributing to AURORA!

## Local Development Setup

### Prerequisites
- GNOME Shell 49 or 50
- GJS (`gjs`)
- `glib-compile-schemas` (`libglib2.0-bin`)
- Node.js (optional, for fast syntax checking)
- `zip` (for building release bundles)

### Install in development mode

```bash
./scripts/install.sh --symlink
gnome-extensions enable aurora@aurora.dev
```

## Checks Before Opening a Pull Request

Run all automated checks locally:

```bash
# 1. Strict GSettings schema compilation
glib-compile-schemas --strict schemas/

# 2. ES module syntax check
for f in extension.js prefs.js $(find src -name '*.js' | sort); do
    node --input-type=module --check < "$f"
done

# 3. Standalone GJS unit tests
gjs -m scripts/test-unit.js

# 4. Build distributable package
./scripts/package.sh
```

## Architecture & Engineering Guidelines

1. **Zero polling / no background daemon**: Drive updates strictly through GObject, Clutter, Meta, or GVFS signals.
2. **Signal and resource ownership**: Track every signal through `SignalTracker` (`src/utils/signals.js`) and every timer, idle source, `Gio.FileMonitor`, and `Gio.Cancellable` through `ResourceManager` (`src/core/resource-manager.js`). Every `enable()` must tear down cleanly in `disable()`.
3. **GNOME Shell API verification**: Verify methods against installed Shell/St/Clutter/Meta typelibs (`Shell-18`, `St-18`, `Clutter-18`, `Meta-18` on GNOME 50). Do not invent APIs.
4. **Isolate unstable internals**: Any internal Shell JS module or fragile integration point belongs in `src/core/shell-compat.js` with documented risks and fallbacks.
5. **Low-RAM discipline**: Keep actor counts minimal, reuse `DockItem` actors, avoid per-frame layout thrashing, and stop transitions when hidden.
6. **Never touch other extensions**: Do not programmatically disable or modify `ubuntu-dock` or any other user extension.

## Commit Style

Use concise, clear commit messages (e.g. `fix(dock): align vertical separator on HiDPI displays`, `feat(auto-hide): ...`, `docs: ...`).

## Scope & Releases

Keep pull requests focused on the active release milestone. Please open an issue first to discuss large architectural changes or future release features.
