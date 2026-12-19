import GLib from 'gi://GLib';

/**
 * ResourceManager — Tracks GLib timers/idles, Gio.FileMonitors,
 * Gio.Cancellables, and arbitrary teardown callbacks in LIFO order.
 * Prevents lingering background sources after extension disable().
 */
export class ResourceManager {
    constructor() {
        /** @type {Set<number>} */
        this._sourceIds = new Set();
        /** @type {Set<object>} */
        this._monitors = new Set();
        /** @type {Set<object>} */
        this._cancellables = new Set();
        /** @type {Array<Function>} */
        this._disposables = [];
        this._destroyed = false;
    }

    /**
     * Schedule a GLib timeout tracked for automatic cleanup.
     *
     * @param {number} priority - GLib priority constant.
     * @param {number} intervalMs - Delay in milliseconds.
     * @param {Function} callback - Return GLib.SOURCE_CONTINUE or SOURCE_REMOVE.
     * @returns {number} GLib source ID, or 0 if destroyed.
     */
    timeoutAdd(priority, intervalMs, callback) {
        if (this._destroyed)
            return 0;

        let id = 0;
        id = GLib.timeout_add(priority, intervalMs, () => {
            if (this._destroyed) {
                this._sourceIds.delete(id);
                return GLib.SOURCE_REMOVE;
            }
            const keep = callback();
            if (keep !== GLib.SOURCE_CONTINUE)
                this._sourceIds.delete(id);
            return keep;
        });
        if (id > 0)
            this._sourceIds.add(id);
        return id;
    }

    /**
     * Schedule a GLib idle callback tracked for automatic cleanup.
     *
     * @param {number} priority - GLib priority constant.
     * @param {Function} callback - Return GLib.SOURCE_CONTINUE or SOURCE_REMOVE.
     * @returns {number} GLib source ID, or 0 if destroyed.
     */
    idleAdd(priority, callback) {
        if (this._destroyed)
            return 0;

        let id = 0;
        id = GLib.idle_add(priority, () => {
            if (this._destroyed) {
                this._sourceIds.delete(id);
                return GLib.SOURCE_REMOVE;
            }
            const keep = callback();
            if (keep !== GLib.SOURCE_CONTINUE)
                this._sourceIds.delete(id);
            return keep;
        });
        if (id > 0)
            this._sourceIds.add(id);
        return id;
    }

    /**
     * Remove a previously registered timeout or idle source.
     *
     * @param {number} id
     */
    removeSource(id) {
        if (!id || id <= 0)
            return;

        if (this._sourceIds.delete(id)) {
            try {
                GLib.Source.remove(id);
            } catch (_err) {
                // Already removed.
            }
        }
    }

    /**
     * Track a Gio.FileMonitor for cancellation on teardown.
     *
     * @param {object} monitor
     * @returns {object}
     */
    trackMonitor(monitor) {
        if (monitor && !this._destroyed)
            this._monitors.add(monitor);
        else if (monitor)
            this._cancelMonitor(monitor);
        return monitor;
    }

    /**
     * Cancel and untrack a specific Gio.FileMonitor.
     *
     * @param {object} monitor
     */
    releaseMonitor(monitor) {
        if (!monitor)
            return;
        if (this._monitors.delete(monitor))
            this._cancelMonitor(monitor);
    }

    /**
     * Track a Gio.Cancellable for cancellation on teardown.
     *
     * @param {object} cancellable
     * @returns {object}
     */
    trackCancellable(cancellable) {
        if (cancellable && !this._destroyed)
            this._cancellables.add(cancellable);
        else if (cancellable)
            this._cancelCancellable(cancellable);
        return cancellable;
    }

    /**
     * Untrack a completed Gio.Cancellable.
     *
     * @param {object} cancellable
     */
    releaseCancellable(cancellable) {
        if (cancellable)
            this._cancellables.delete(cancellable);
    }

    /**
     * Register a cleanup callback executed in LIFO order on destroy().
     *
     * @param {Function} fn
     */
    registerDisposable(fn) {
        if (typeof fn !== 'function')
            return;
        if (this._destroyed) {
            try {
                fn();
            } catch (_err) {
                // Best-effort cleanup.
            }
            return;
        }
        this._disposables.push(fn);
    }

    /**
     * Return resource counts for leak inspection in tests.
     *
     * @returns {{sources: number, monitors: number, cancellables: number, disposables: number}}
     */
    getStats() {
        return {
            sources: this._sourceIds.size,
            monitors: this._monitors.size,
            cancellables: this._cancellables.size,
            disposables: this._disposables.length,
        };
    }

    /**
     * Cancel all tracked resources and invoke registered disposables.
     * Idempotent.
     */
    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;

        for (const id of this._sourceIds) {
            try {
                GLib.Source.remove(id);
            } catch (_err) {
                // Ignore already removed source.
            }
        }
        this._sourceIds.clear();

        for (const cancellable of this._cancellables)
            this._cancelCancellable(cancellable);
        this._cancellables.clear();

        for (const monitor of this._monitors)
            this._cancelMonitor(monitor);
        this._monitors.clear();

        const disposables = this._disposables;
        this._disposables = [];
        for (let i = disposables.length - 1; i >= 0; i--) {
            try {
                disposables[i]();
            } catch (err) {
                console.error(`[AURORA] Disposable error: ${err}`);
            }
        }
    }

    _cancelMonitor(monitor) {
        try {
            if (typeof monitor.cancel === 'function')
                monitor.cancel();
        } catch (_err) {
            // Already cancelled.
        }
    }

    _cancelCancellable(cancellable) {
        try {
            if (typeof cancellable.cancel === 'function')
                cancellable.cancel();
        } catch (_err) {
            // Already cancelled.
        }
    }
}
