import {Dock} from '../dock/dock.js';
import {IconCache} from '../utils/icons.js';
import {MonitorHelper} from '../utils/monitor.js';
import {ResourceManager} from './resource-manager.js';
import {SettingsManager} from './settings.js';
import {ShellCompat} from './shell-compat.js';

/**
 * Lifecycle — Single orchestrator for enabling and tearing down AURORA.
 * Guarantees reverse-order cleanup even if initialization partially fails.
 */
export class Lifecycle {
    /**
     * @param {object} extension - GNOME Shell Extension instance.
     */
    constructor(extension) {
        this._extension = extension;
        this._resources = null;
        this._settings = null;
        this._shellCompat = null;
        this._monitorHelper = null;
        this._iconCache = null;
        this._dock = null;
    }

    enable() {
        try {
            this._resources = new ResourceManager();
            this._settings = new SettingsManager(this._extension);
            this._shellCompat = new ShellCompat();

            const conflicts = this._shellCompat.detectConflictingDocks();
            if (conflicts.length > 0) {
                console.warn(
                    `[AURORA] Another dock extension is currently enabled (${conflicts.join(', ')}). ` +
                    'AURORA does not disable other extensions automatically.'
                );
            }

            this._iconCache = new IconCache(() => {
                this._dock?.refreshIcons();
            });

            this._monitorHelper = new MonitorHelper(this._shellCompat, () => {
                this._dock?.relayout();
            });

            this._dock = new Dock({
                settings: this._settings,
                resourceManager: this._resources,
                shellCompat: this._shellCompat,
                monitorHelper: this._monitorHelper,
                iconCache: this._iconCache,
            });
        } catch (err) {
            console.error(`[AURORA] Failed to enable extension: ${err?.stack ?? err}`);
            this.destroy();
            throw err;
        }
    }

    getDebugStats() {
        return {
            active: Boolean(this._dock),
            resources: this._resources?.getStats() ?? null,
            settingsSignals: this._settings?.signalCount ?? 0,
            monitorSignals: this._monitorHelper?.signalCount ?? 0,
            iconCache: {
                size: this._iconCache?.size ?? 0,
                signals: this._iconCache?.signalCount ?? 0,
            },
            dock: this._dock?.getDebugStats() ?? null,
        };
    }

    destroy() {
        this._dock?.destroy();
        this._dock = null;

        this._monitorHelper?.destroy();
        this._monitorHelper = null;

        this._iconCache?.destroy();
        this._iconCache = null;

        this._shellCompat?.destroy();
        this._shellCompat = null;

        this._settings?.destroy();
        this._settings = null;

        this._resources?.destroy();
        this._resources = null;

        this._extension = null;
    }
}
