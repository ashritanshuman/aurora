import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {SignalTracker} from '../utils/signals.js';

/**
 * AppManager — Event-driven application discovery and activation using
 * verified GNOME APIs (Shell.AppSystem, Shell.WindowTracker, AppFavorites).
 *
 * - No polling.
 * - No .desktop file scanning.
 * - Deduplicates favorites and running apps by app.get_id().
 * - Batches burst state updates onto a single idle callback.
 * - Tracks per-app 'windows-changed' only for currently running apps.
 */
export class AppManager {
    /**
     * @param {import('../core/shell-compat.js').ShellCompat} shellCompat
     * @param {import('../core/resource-manager.js').ResourceManager} resourceManager
     * @param {Function} onAppsChanged - Called with ordered array of app descriptors.
     */
    constructor(shellCompat, resourceManager, onAppsChanged) {
        this._shellCompat = shellCompat;
        this._resources = resourceManager;
        this._onAppsChanged = onAppsChanged;

        this._appSystem = Shell.AppSystem.get_default();
        this._windowTracker = Shell.WindowTracker.get_default();
        this._signals = new SignalTracker('app-manager');
        this._appWindowSignals = new Map(); // appId -> {app, id}
        this._runningOrder = []; // Preserves stable ordering of non-favorite running apps.
        this._refreshIdleId = 0;
        this._destroyed = false;

        this._signals.connect(this._appSystem, 'app-state-changed', () => this._scheduleRefresh());
        this._signals.connect(this._appSystem, 'installed-changed', () => this._scheduleRefresh());

        const appFavorites = this._shellCompat.getAppFavorites();
        if (appFavorites)
            this._signals.connect(appFavorites, 'changed', () => this._scheduleRefresh());

        if (this._windowTracker)
            this._signals.connect(this._windowTracker, 'notify::focus-app', () => this._scheduleRefresh());
    }

    /**
     * Compute the current deduplicated list of dock application entries.
     *
     * @returns {Array<{id: string, app: Shell.App, isFavorite: boolean, isRunning: boolean, isFocused: boolean, isStarting: boolean, windowCount: number}>}
     */
    getEntries() {
        const seen = new Set();
        const entries = [];
        const focusAppId = this._windowTracker?.get_focus_app?.()?.get_id?.() ?? null;

        // 1. Favorite applications in user-configured order.
        const favorites = this._shellCompat.getFavoriteApps();
        const favIds = new Set();
        for (const app of favorites) {
            const id = app?.get_id?.();
            if (!id || seen.has(id))
                continue;
            seen.add(id);
            favIds.add(id);
            entries.push(this._describeApp(app, id, true, focusAppId));
        }

        // 2. Running non-favorite applications (stable insertion order).
        const runningApps = this._appSystem.get_running?.() ?? [];
        const runningMap = new Map();
        for (const app of runningApps) {
            const id = app?.get_id?.();
            if (!id || favIds.has(id))
                continue;
            const winCount = app.get_n_windows?.() ?? 0;
            const state = app.get_state?.();
            if (state === Shell.AppState.RUNNING && winCount === 0)
                continue;
            runningMap.set(id, app);
        }

        // Retain still-running apps in their prior order.
        this._runningOrder = this._runningOrder.filter(id => runningMap.has(id));
        for (const id of runningMap.keys()) {
            if (!this._runningOrder.includes(id))
                this._runningOrder.push(id);
        }

        for (const id of this._runningOrder) {
            if (seen.has(id))
                continue;
            const app = runningMap.get(id);
            seen.add(id);
            entries.push(this._describeApp(app, id, false, focusAppId));
        }

        this._syncPerAppWindowSignals(entries);
        return entries;
    }

    /**
     * Trigger an immediate initial emission.
     */
    emitNow() {
        if (this._destroyed)
            return;
        this._cancelPendingRefresh();
        const entries = this.getEntries();
        this._onAppsChanged?.(entries);
    }

    /**
     * Single-click launch or focus behavior:
     * - Stopped or zero windows -> launch via app.activate().
     * - Single window -> unminimize if needed and activate.
     * - Multiple windows -> prefer active workspace; cycle if app is already focused,
     *   otherwise activate most recently used window.
     *
     * Note: window enumeration happens strictly on user click.
     *
     * @param {Shell.App} app
     */
    activateApp(app) {
        if (!app)
            return;

        const state = app.get_state?.();
        const timestamp = global.get_current_time();

        if (state !== Shell.AppState.RUNNING || (app.get_n_windows?.() ?? 0) === 0) {
            app.activate();
            return;
        }

        const rawWindows = app.get_windows?.() ?? [];
        const windows = rawWindows.filter(w => w && !w.is_skip_taskbar?.());
        if (windows.length === 0) {
            app.activate();
            return;
        }

        if (windows.length === 1) {
            this._focusWindow(windows[0], timestamp);
            return;
        }

        const activeWs = global.workspace_manager?.get_active_workspace?.() ?? null;
        const onWorkspace = activeWs
            ? windows.filter(w => w.is_on_all_workspaces?.() || w.get_workspace?.() === activeWs)
            : windows;
        const candidates = onWorkspace.length > 0 ? onWorkspace : windows;

        // Sort stably by user time descending (most recently used first).
        candidates.sort((a, b) => (b.get_user_time?.() ?? 0) - (a.get_user_time?.() ?? 0));

        const focusedWin = global.display?.focus_window ?? null;
        const focusedIdx = focusedWin ? candidates.indexOf(focusedWin) : -1;

        if (focusedIdx !== -1 && candidates.length > 1) {
            const nextWin = candidates[(focusedIdx + 1) % candidates.length];
            this._focusWindow(nextWin, timestamp);
        } else {
            this._focusWindow(candidates[0], timestamp);
        }
    }

    get signalCount() {
        return this._signals.count + this._appWindowSignals.size;
    }

    _describeApp(app, id, isFavorite, focusAppId) {
        const state = app.get_state?.() ?? Shell.AppState.STOPPED;
        const windowCount = app.get_n_windows?.() ?? 0;
        const isRunning = state === Shell.AppState.RUNNING && windowCount > 0;
        const isStarting = state === Shell.AppState.STARTING;
        const isFocused = isRunning && focusAppId === id;

        return {
            id,
            app,
            name: app.get_name?.() ?? id,
            isFavorite,
            isRunning,
            isStarting,
            isFocused,
            windowCount,
        };
    }

    _syncPerAppWindowSignals(entries) {
        const activeIds = new Set();
        for (const entry of entries) {
            if (entry.isRunning || entry.isStarting) {
                activeIds.add(entry.id);
                if (!this._appWindowSignals.has(entry.id)) {
                    const id = entry.app.connect('windows-changed', () => this._scheduleRefresh());
                    if (id > 0)
                        this._appWindowSignals.set(entry.id, {app: entry.app, id});
                }
            }
        }

        for (const [appId, record] of this._appWindowSignals) {
            if (!activeIds.has(appId)) {
                try {
                    record.app.disconnect(record.id);
                } catch (_err) {
                    // App may already be finalized.
                }
                this._appWindowSignals.delete(appId);
            }
        }
    }

    _focusWindow(metaWindow, timestamp) {
        if (!metaWindow)
            return;

        if (metaWindow.minimized)
            metaWindow.unminimize?.();

        const ws = metaWindow.get_workspace?.();
        const activeWs = global.workspace_manager?.get_active_workspace?.();
        if (ws && activeWs && ws !== activeWs && !metaWindow.is_on_all_workspaces?.())
            ws.activate?.(timestamp);

        metaWindow.activate(timestamp);
    }

    _scheduleRefresh() {
        if (this._destroyed || this._refreshIdleId > 0)
            return;

        this._refreshIdleId = this._resources.idleAdd(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._refreshIdleId = 0;
            if (!this._destroyed)
                this._onAppsChanged?.(this.getEntries());
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelPendingRefresh() {
        if (this._refreshIdleId > 0) {
            this._resources.removeSource(this._refreshIdleId);
            this._refreshIdleId = 0;
        }
    }

    destroy() {
        this._destroyed = true;
        this._cancelPendingRefresh();

        for (const record of this._appWindowSignals.values()) {
            try {
                record.app.disconnect(record.id);
            } catch (_err) {
                // Safe teardown.
            }
        }
        this._appWindowSignals.clear();

        this._signals.destroy();
        this._runningOrder = [];
        this._onAppsChanged = null;
        this._windowTracker = null;
        this._appSystem = null;
        this._shellCompat = null;
        this._resources = null;
    }
}
