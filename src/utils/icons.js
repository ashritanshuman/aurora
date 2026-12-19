import Gio from 'gi://Gio';
import St from 'gi://St';

import {SignalTracker} from './signals.js';

export const FALLBACK_APP_ICON = 'application-x-executable';
export const SHOW_APPS_ICON = 'view-app-grid-symbolic';
export const TRASH_EMPTY_ICON = 'user-trash';
export const TRASH_FULL_ICON = 'user-trash-full';

const MAX_CACHE_ENTRIES = 128;

/**
 * IconCache — Lightweight bounded LRU cache for resolved Gio.Icon metadata.
 *
 * Intentionally caches Gio.Icon descriptors rather than live Clutter actors:
 * each DockItem owns a single reused St.Icon actor and updates its gicon/size
 * in place, preventing duplicate-parent bugs and actor/texture leaks.
 */
export class IconCache {
    constructor(onThemeChanged = null) {
        this._cache = new Map();
        this._onThemeChanged = onThemeChanged;
        this._signals = new SignalTracker('icon-cache');

        this._themeContext = St.ThemeContext.get_for_stage(global.stage);
        if (this._themeContext) {
            this._signals.connect(this._themeContext, 'changed', () => this._invalidate());
            this._signals.connect(this._themeContext, 'notify::scale-factor', () => this._invalidate());
        }

        // Verified on St-18 (GNOME Shell 50.1): St.TextureCache emits 'icon-theme-changed'
        // and St.IconTheme exposes new() + lookup_by_gicon() + rescan_if_needed().
        try {
            this._textureCache = St.TextureCache.get_default();
            if (this._textureCache)
                this._signals.connect(this._textureCache, 'icon-theme-changed', () => this._invalidate());
        } catch (_err) {
            this._textureCache = null;
        }

        try {
            this._iconTheme = new St.IconTheme();
        } catch (_err) {
            this._iconTheme = null;
        }
    }

    /**
     * Resolve and cache a Gio.Icon for a Shell.App.
     * Falls back cleanly to a themed icon name when the app has no icon or
     * when its icon lookup fails.
     *
     * @param {object} app - Shell.App
     * @returns {Gio.Icon}
     */
    getAppIcon(app) {
        const appId = app?.get_id?.() ?? 'unknown';
        const cacheKey = `app:${appId}`;

        const cached = this._get(cacheKey);
        if (cached)
            return cached;

        let icon = null;
        try {
            const rawIcon = app?.get_icon?.() ?? null;
            if (rawIcon && this._isIconResolvable(rawIcon))
                icon = rawIcon;
        } catch (_err) {
            icon = null;
        }

        if (!icon)
            icon = Gio.ThemedIcon.new(FALLBACK_APP_ICON);

        this._set(cacheKey, icon);
        return icon;
    }

    /**
     * Resolve a named system icon with fallback safety.
     *
     * @param {string} iconName
     * @param {string} [fallbackName]
     * @returns {Gio.Icon}
     */
    getNamedIcon(iconName, fallbackName = FALLBACK_APP_ICON) {
        const cacheKey = `name:${iconName}`;
        const cached = this._get(cacheKey);
        if (cached)
            return cached;

        const themed = Gio.ThemedIcon.new(iconName);
        const icon = this._isIconResolvable(themed) ? themed : Gio.ThemedIcon.new(fallbackName);
        this._set(cacheKey, icon);
        return icon;
    }

    /**
     * Resolve a GVFS Trash icon with safe fallback.
     *
     * @param {Gio.Icon|null} gvfsIcon
     * @param {boolean} isFull
     * @returns {Gio.Icon}
     */
    getTrashIcon(gvfsIcon, isFull) {
        if (gvfsIcon && this._isIconResolvable(gvfsIcon))
            return gvfsIcon;
        return this.getNamedIcon(isFull ? TRASH_FULL_ICON : TRASH_EMPTY_ICON, FALLBACK_APP_ICON);
    }

    /**
     * Apply a resolved icon to an existing reused St.Icon actor without
     * allocating a new actor.
     *
     * @param {St.Icon} stIcon
     * @param {Gio.Icon} gicon
     * @param {number} logicalSize
     */
    applyToActor(stIcon, gicon, logicalSize) {
        if (!stIcon)
            return;

        if (stIcon.get_icon_size() !== logicalSize)
            stIcon.set_icon_size(logicalSize);

        stIcon.set_fallback_icon_name(FALLBACK_APP_ICON);

        const current = stIcon.get_gicon();
        if (!current || !gicon || !current.equal(gicon))
            stIcon.set_gicon(gicon);
    }

    /**
     * Number of cached icon descriptors.
     *
     * @returns {number}
     */
    get size() {
        return this._cache.size;
    }

    get signalCount() {
        return this._signals.count;
    }

    clear() {
        this._cache.clear();
    }

    _get(key) {
        if (!this._cache.has(key))
            return null;
        // Refresh LRU order.
        const val = this._cache.get(key);
        this._cache.delete(key);
        this._cache.set(key, val);
        return val;
    }

    _set(key, value) {
        if (this._cache.has(key))
            this._cache.delete(key);
        else if (this._cache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = this._cache.keys().next().value;
            this._cache.delete(oldestKey);
        }
        this._cache.set(key, value);
    }

    _isIconResolvable(gicon) {
        if (!gicon)
            return false;
        // Explicitly verify file-backed icons exist on disk (missing icons fallback).
        if (gicon instanceof Gio.FileIcon) {
            try {
                const file = gicon.get_file();
                return Boolean(file && file.query_exists(null));
            } catch (_err) {
                return false;
            }
        }
        if (!this._iconTheme || typeof this._iconTheme.lookup_by_gicon !== 'function')
            return true;
        try {
            const flags = St.IconLookupFlags?.NONE ?? 0;
            return this._iconTheme.lookup_by_gicon(gicon, 48, flags) !== null;
        } catch (_err) {
            // Fall back to letting St.Icon attempt loading with fallback_icon_name.
            return true;
        }
    }

    _invalidate() {
        this._cache.clear();
        try {
            this._iconTheme?.rescan_if_needed?.();
        } catch (_err) {
            // Ignore icon theme rescan errors during teardown.
        }
        if (typeof this._onThemeChanged === 'function')
            this._onThemeChanged();
    }

    destroy() {
        this._signals.destroy();
        this._cache.clear();
        this._themeContext = null;
        this._textureCache = null;
        this._iconTheme = null;
        this._onThemeChanged = null;
    }
}
