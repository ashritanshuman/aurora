import St from 'gi://St';

import {SignalTracker} from './signals.js';
import {computeDockGeometry, rectsOverlap} from './geometry.js';

export {computeDockGeometry, rectsOverlap};

/**
 * MonitorHelper — Tracks monitor layout changes, workarea updates,
 * and display scale factor changes using verified GNOME Shell signals.
 */
export class MonitorHelper {
    /**
     * @param {import('../core/shell-compat.js').ShellCompat} shellCompat
     * @param {Function} onChanged - Invoked when monitors, workareas, or scale factor change.
     */
    constructor(shellCompat, onChanged) {
        this._shellCompat = shellCompat;
        this._onChanged = onChanged;
        this._signals = new SignalTracker('monitor');

        const layoutManager = this._shellCompat.getLayoutManager();
        this._signals.connect(layoutManager, 'monitors-changed', () => this._notify());

        if (global.display)
            this._signals.connect(global.display, 'workareas-changed', () => this._notify());

        this._themeContext = St.ThemeContext.get_for_stage(global.stage);
        if (this._themeContext)
            this._signals.connect(this._themeContext, 'notify::scale-factor', () => this._notify());
    }

    /**
     * Return the primary monitor descriptor, or null when no monitors exist.
     *
     * @returns {{index: number, x: number, y: number, width: number, height: number}|null}
     */
    getTargetMonitor() {
        const lm = this._shellCompat.getLayoutManager();
        const monitor = lm?.primaryMonitor ?? lm?.monitors?.[0] ?? null;
        if (!monitor)
            return null;

        return {
            index: monitor.index ?? 0,
            x: monitor.x,
            y: monitor.y,
            width: monitor.width,
            height: monitor.height,
        };
    }

    /**
     * Return the usable workarea rectangle for the specified monitor index.
     *
     * @param {number} monitorIndex
     * @returns {{x: number, y: number, width: number, height: number}|null}
     */
    getWorkArea(monitorIndex) {
        const lm = this._shellCompat.getLayoutManager();
        try {
            const area = lm?.getWorkAreaForMonitor?.(monitorIndex);
            if (area) {
                return {
                    x: area.x,
                    y: area.y,
                    width: area.width,
                    height: area.height,
                };
            }
        } catch (_err) {
            // Fall through to full monitor bounds.
        }
        return this.getTargetMonitor();
    }

    /**
     * Current display scale factor.
     *
     * @returns {number}
     */
    getScaleFactor() {
        const factor = this._themeContext?.scale_factor ?? 1;
        return Math.max(1, Number(factor) || 1);
    }

    /**
     * Compute dock geometry for the current primary monitor and workarea.
     *
     * @param {object} params
     * @returns {object|null}
     */
    computeGeometry(params) {
        const monitor = this.getTargetMonitor();
        if (!monitor)
            return null;

        const workArea = this.getWorkArea(monitor.index) ?? monitor;
        return computeDockGeometry({
            ...params,
            monitor,
            workArea,
            scaleFactor: this.getScaleFactor(),
        });
    }

    get signalCount() {
        return this._signals.count;
    }

    _notify() {
        if (typeof this._onChanged === 'function')
            this._onChanged();
    }

    destroy() {
        this._signals.destroy();
        this._themeContext = null;
        this._onChanged = null;
        this._shellCompat = null;
    }
}
