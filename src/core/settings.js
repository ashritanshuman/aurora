import {SignalTracker} from '../utils/signals.js';

export const SCHEMA_ID = 'org.gnome.shell.extensions.aurora';

export const VALID_POSITIONS = new Set(['bottom', 'left', 'right']);
export const VALID_AUTO_HIDE_MODES = new Set(['never', 'intelligent', 'always']);

function clampNumber(value, min, max, fallback) {
    if (typeof value !== 'number' || Number.isNaN(value))
        return fallback;
    return Math.min(max, Math.max(min, value));
}

/**
 * SettingsManager — Typed, validated wrapper around AURORA's GSettings schema.
 * Owns its SignalTracker and cleanly disconnects on destroy().
 */
export class SettingsManager {
    /**
     * @param {object} extension - GNOME Shell Extension instance providing getSettings().
     */
    constructor(extension) {
        this._settings = extension.getSettings(SCHEMA_ID);
        this._signals = new SignalTracker('settings');
    }

    get position() {
        const val = this._settings.get_string('dock-position');
        return VALID_POSITIONS.has(val) ? val : 'bottom';
    }

    get iconSize() {
        return Math.round(clampNumber(this._settings.get_int('dock-icon-size'), 24, 96, 48));
    }

    get spacing() {
        return Math.round(clampNumber(this._settings.get_int('dock-spacing'), 0, 24, 6));
    }

    get margin() {
        return Math.round(clampNumber(this._settings.get_int('dock-margin'), 0, 32, 10));
    }

    get magnificationEnabled() {
        return this._settings.get_boolean('dock-magnification-enabled');
    }

    get magnificationStrength() {
        return clampNumber(this._settings.get_double('dock-magnification-strength'), 1.0, 2.0, 1.45);
    }

    get autoHideMode() {
        const val = this._settings.get_string('dock-auto-hide');
        return VALID_AUTO_HIDE_MODES.has(val) ? val : 'never';
    }

    get runningIndicators() {
        return this._settings.get_boolean('dock-running-indicators');
    }

    get showApplications() {
        return this._settings.get_boolean('dock-show-applications');
    }

    get showTrash() {
        return this._settings.get_boolean('dock-show-trash');
    }

    get opacity() {
        return clampNumber(this._settings.get_double('dock-opacity'), 0.2, 1.0, 0.72);
    }

    get cornerRadius() {
        return Math.round(clampNumber(this._settings.get_int('dock-corner-radius'), 0, 32, 18));
    }

    get shadowEnabled() {
        return this._settings.get_boolean('dock-shadow-enabled');
    }

    /**
     * Snapshot of all validated settings values.
     */
    getSnapshot() {
        return {
            position: this.position,
            iconSize: this.iconSize,
            spacing: this.spacing,
            margin: this.margin,
            magnificationEnabled: this.magnificationEnabled,
            magnificationStrength: this.magnificationStrength,
            autoHideMode: this.autoHideMode,
            runningIndicators: this.runningIndicators,
            showApplications: this.showApplications,
            showTrash: this.showTrash,
            opacity: this.opacity,
            cornerRadius: this.cornerRadius,
            shadowEnabled: this.shadowEnabled,
        };
    }

    /**
     * Subscribe to changes for a specific schema key.
     *
     * @param {string} key
     * @param {Function} callback
     * @returns {number}
     */
    connectChanged(key, callback) {
        return this._signals.connect(this._settings, `changed::${key}`, () => {
            callback(key);
        });
    }

    /**
     * Subscribe to any key change in the AURORA schema.
     *
     * @param {Function} callback - Called with (key).
     * @returns {number}
     */
    connectAnyChanged(callback) {
        return this._signals.connect(this._settings, 'changed', (_settings, key) => {
            callback(key);
        });
    }

    get signalCount() {
        return this._signals.count;
    }

    destroy() {
        this._signals.destroy();
        this._settings = null;
    }
}
