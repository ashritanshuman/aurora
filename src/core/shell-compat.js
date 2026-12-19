import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as OverviewControls from 'resource:///org/gnome/shell/ui/overviewControls.js';

const TRASH_URI = 'trash:///';
const CONFLICTING_DOCK_UUIDS = [
    'ubuntu-dock@ubuntu.com',
    'dash-to-dock@micxgx.gmail.com',
    'dash2dock-lite@icedman.github.com',
];

/**
 * ShellCompat — Compatibility boundary isolating GNOME Shell 49/50
 * internal UI modules and integration points.
 *
 * Risk notes:
 * - AppFavorites ('resource:///org/gnome/shell/ui/appFavorites.js') is an internal
 *   Shell JS module. Its public surface (getAppFavorites, getFavorites, changed signal)
 *   has been stable through GNOME 45–50 but could change in future Shell releases.
 * - OverviewControls.ControlsState.APP_GRID is an internal enum used to open the
 *   applications grid directly. Fallback opens the standard Overview.
 * - Main.extensionManager.lookup() is internal; used strictly read-only to warn
 *   about overlapping dock extensions without modifying their state.
 */
export class ShellCompat {
    constructor() {
        this._appFavorites = null;
        this._trashFile = null;
    }

    /**
     * Retrieve the GNOME AppFavorites singleton, or null if unavailable.
     *
     * @returns {object|null}
     */
    getAppFavorites() {
        if (!this._appFavorites) {
            try {
                if (typeof AppFavorites.getAppFavorites === 'function')
                    this._appFavorites = AppFavorites.getAppFavorites();
            } catch (err) {
                console.warn(`[AURORA] AppFavorites unavailable: ${err}`);
                this._appFavorites = null;
            }
        }
        return this._appFavorites;
    }

    /**
     * Return favorite Shell.App objects in user-configured order.
     *
     * @returns {Array<object>}
     */
    getFavoriteApps() {
        const favs = this.getAppFavorites();
        if (!favs || typeof favs.getFavorites !== 'function')
            return [];

        try {
            const list = favs.getFavorites();
            return Array.isArray(list) ? list.filter(Boolean) : [];
        } catch (err) {
            console.warn(`[AURORA] Failed to read favorites: ${err}`);
            return [];
        }
    }

    /**
     * Open the GNOME Shell Applications Grid (or Overview fallback).
     */
    showApplications() {
        try {
            const appGridState = OverviewControls?.ControlsState?.APP_GRID;
            if (typeof Main.overview?.show === 'function') {
                if (appGridState !== undefined)
                    Main.overview.show(appGridState);
                else
                    Main.overview.show();
            }
        } catch (err) {
            console.warn(`[AURORA] Failed to open Applications grid: ${err}`);
            try {
                Main.overview?.toggle?.();
            } catch (_fallbackErr) {
                // Nothing further to do.
            }
        }
    }

    /**
     * Whether GNOME Overview is currently visible or showing.
     *
     * @returns {boolean}
     */
    isOverviewVisible() {
        return Boolean(Main.overview?.visible || Main.overview?.visibleTarget);
    }

    /**
     * Return Main.overview emitter for showing/hiding signals.
     *
     * @returns {object|null}
     */
    getOverview() {
        return Main.overview ?? null;
    }

    /**
     * Register a chrome actor with Main.layoutManager.
     *
     * Note: GNOME Shell 50 removed the legacy `affectsInputRegion` parameter
     * from `LayoutManager._trackActor`; only `trackFullscreen` and `affectsStruts`
     * are forwarded here.
     *
     * @param {object} actor
     * @param {object} params
     */
    addChrome(actor, params = {}) {
        const sanitized = {};
        if ('trackFullscreen' in params)
            sanitized.trackFullscreen = Boolean(params.trackFullscreen);
        if ('affectsStruts' in params)
            sanitized.affectsStruts = Boolean(params.affectsStruts);
        Main.layoutManager.addChrome(actor, sanitized);
    }

    /**
     * Unregister a chrome actor from Main.layoutManager.
     *
     * @param {object} actor
     */
    removeChrome(actor) {
        try {
            Main.layoutManager.removeChrome(actor);
        } catch (_err) {
            // Actor may already be detached.
        }
    }

    /**
     * Return Main.layoutManager.
     *
     * @returns {object}
     */
    getLayoutManager() {
        return Main.layoutManager;
    }

    /**
     * Read-only detection of other enabled dock extensions.
     * Never modifies or disables other extensions.
     *
     * @returns {Array<string>} UUIDs of enabled conflicting dock extensions.
     */
    detectConflictingDocks() {
        const found = [];
        try {
            const manager = Main.extensionManager;
            if (!manager || typeof manager.lookup !== 'function')
                return found;

            for (const uuid of CONFLICTING_DOCK_UUIDS) {
                const ext = manager.lookup(uuid);
                // ExtensionState.ACTIVE === 1 in GNOME Shell.
                if (ext && (ext.state === 1 || ext.state === 'ENABLED'))
                    found.push(uuid);
            }
        } catch (_err) {
            // Non-critical diagnostic only.
        }
        return found;
    }

    /**
     * Probe whether GVFS Trash and a default handler are available.
     *
     * @returns {{supported: boolean, file: Gio.File|null, handlerId: string|null}}
     */
    probeTrashSupport() {
        try {
            if (!this._trashFile)
                this._trashFile = Gio.File.new_for_uri(TRASH_URI);

            const handler = this._trashFile.query_default_handler(null);
            if (!handler)
                return {supported: false, file: null, handlerId: null};

            return {
                supported: true,
                file: this._trashFile,
                handlerId: handler.get_id() ?? null,
            };
        } catch (_err) {
            return {supported: false, file: null, handlerId: null};
        }
    }

    /**
     * Asynchronously query GVFS Trash item count and icon.
     *
     * @param {Gio.File} trashFile
     * @param {Gio.Cancellable} cancellable
     * @param {Function} callback - Called with ({itemCount, icon, isFull} | null).
     */
    queryTrashInfoAsync(trashFile, cancellable, callback) {
        if (!trashFile) {
            callback(null);
            return;
        }

        trashFile.query_info_async(
            'trash::item-count,standard::icon',
            Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_LOW,
            cancellable,
            (file, res) => {
                try {
                    const info = file.query_info_finish(res);
                    const itemCount = info.get_attribute_uint32('trash::item-count');
                    const icon = info.get_icon();
                    callback({
                        itemCount,
                        icon,
                        isFull: itemCount > 0,
                    });
                } catch (err) {
                    if (!err.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        callback(null);
                }
            }
        );
    }

    /**
     * Create an event-driven GVFS directory monitor for trash:///.
     *
     * @param {Gio.File} trashFile
     * @returns {Gio.FileMonitor|null}
     */
    createTrashMonitor(trashFile) {
        if (!trashFile)
            return null;

        try {
            return trashFile.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        } catch (_err) {
            return null;
        }
    }

    /**
     * Open trash:/// using its verified default handler.
     *
     * @returns {boolean} True if launch succeeded.
     */
    launchTrash() {
        try {
            const support = this.probeTrashSupport();
            if (!support.supported || !support.file)
                return false;

            const handler = support.file.query_default_handler(null);
            if (!handler)
                return false;

            const context = global.create_app_launch_context(global.get_current_time(), -1);
            return handler.launch([support.file], context);
        } catch (err) {
            console.warn(`[AURORA] Failed to open Trash: ${err}`);
            return false;
        }
    }

    destroy() {
        this._appFavorites = null;
        this._trashFile = null;
    }
}
