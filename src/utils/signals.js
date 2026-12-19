/**
 * SignalTracker — Owns GObject/Clutter signal connections and guarantees
 * safe, idempotent disconnection during teardown.
 */
export class SignalTracker {
    constructor(label = 'unnamed') {
        this._label = label;
        /** @type {Array<{obj: object, id: number, signal: string}>} */
        this._connections = [];
    }

    /**
     * Connect a signal handler and track it for cleanup.
     *
     * @param {object} obj - GObject or JS event emitter with connect/disconnect.
     * @param {string} signal - Signal name.
     * @param {Function} callback - Signal handler.
     * @returns {number} Handler ID, or 0 if obj is nullish.
     */
    connect(obj, signal, callback) {
        if (!obj || typeof obj.connect !== 'function')
            return 0;

        const id = obj.connect(signal, callback);
        if (id > 0)
            this._connections.push({obj, id, signal});
        return id;
    }

    /**
     * Connect a signal handler using connect_after when available.
     *
     * @param {object} obj - GObject supporting connect_after.
     * @param {string} signal - Signal name.
     * @param {Function} callback - Signal handler.
     * @returns {number} Handler ID, or 0 if unsupported.
     */
    connectAfter(obj, signal, callback) {
        if (!obj || typeof obj.connect_after !== 'function')
            return 0;

        const id = obj.connect_after(signal, callback);
        if (id > 0)
            this._connections.push({obj, id, signal});
        return id;
    }

    /**
     * Disconnect all tracked handlers belonging to a specific object.
     *
     * @param {object} target - Object whose signals should be removed.
     */
    disconnectObject(target) {
        if (!target)
            return;

        const remaining = [];
        for (const entry of this._connections) {
            if (entry.obj === target)
                this._safeDisconnect(entry);
            else
                remaining.push(entry);
        }
        this._connections = remaining;
    }

    /**
     * Disconnect a single tracked connection by object and handler ID.
     *
     * @param {object} target
     * @param {number} id
     */
    disconnectId(target, id) {
        if (!target || !id)
            return;

        const idx = this._connections.findIndex(e => e.obj === target && e.id === id);
        if (idx === -1)
            return;

        const [entry] = this._connections.splice(idx, 1);
        this._safeDisconnect(entry);
    }

    /**
     * Number of currently tracked active signal connections.
     *
     * @returns {number}
     */
    get count() {
        return this._connections.length;
    }

    /**
     * Disconnect every tracked signal. Safe to call multiple times.
     */
    destroy() {
        const entries = this._connections;
        this._connections = [];

        for (let i = entries.length - 1; i >= 0; i--)
            this._safeDisconnect(entries[i]);
    }

    _safeDisconnect(entry) {
        try {
            if (entry.obj && entry.id > 0 && typeof entry.obj.disconnect === 'function')
                entry.obj.disconnect(entry.id);
        } catch (_err) {
            // Actor or GObject may already have been finalized by Shell teardown.
        }
    }
}
