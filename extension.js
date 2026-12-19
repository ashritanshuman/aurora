import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Lifecycle} from './src/core/lifecycle.js';

/**
 * AURORA 0.1 — Floating Dock GNOME Shell Extension entry point.
 */
export default class AuroraExtension extends Extension {
    enable() {
        this._lifecycle = new Lifecycle(this);
        this._lifecycle.enable();
    }

    disable() {
        this._lifecycle?.destroy();
        this._lifecycle = null;
    }

    /**
     * Read-only diagnostics helper for automated verification tests.
     */
    getDebugStats() {
        return this._lifecycle?.getDebugStats() ?? {active: false};
    }
}
