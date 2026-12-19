import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {SignalTracker} from '../utils/signals.js';

/**
 * DockItem — Reusable, minimal-actor dock item button.
 *
 * Actor tree (3 actors per item + button root):
 *   St.Button (root)
 *     └─ St.Widget (layout box, fixed slot)
 *          ├─ St.Icon (reused, scaled via GPU transform pivot)
 *          └─ St.Widget (running indicator dot)
 *
 * Tooltip is owned once by Dock (shared singleton) to keep actor count low.
 */
export class DockItem {
    /**
     * @param {object} params
     * @param {'app'|'show-apps'|'trash'} params.kind
     * @param {string} params.id
     * @param {string} params.label
     * @param {object|null} params.app - Shell.App for kind === 'app'.
     * @param {number} params.iconSize
     * @param {'bottom'|'left'|'right'} params.position
     * @param {object} params.gicon - Resolved Gio.Icon.
     * @param {import('../utils/icons.js').IconCache} params.iconCache
     * @param {Function} params.onActivate - Click handler.
     * @param {Function} params.onHoverChanged - (item, isHovered) handler.
     */
    constructor({
        kind,
        id,
        label,
        app = null,
        iconSize,
        position,
        gicon,
        iconCache,
        onActivate,
        onHoverChanged,
    }) {
        this.kind = kind;
        this.id = id;
        this.label = label;
        this.app = app;
        this._iconCache = iconCache;
        this._iconSize = iconSize;
        this._position = position;
        this._isRunning = false;
        this._isFocused = false;
        this._showIndicator = true;
        this._signals = new SignalTracker(`dock-item:${id}`);

        this.actor = new St.Button({
            style_class: 'aurora-dock-item',
            reactive: true,
            can_focus: true,
            track_hover: true,
            accessible_name: label,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._slot = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: false,
        });

        this._icon = new St.Icon({
            style_class: 'aurora-dock-icon',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
            x_expand: true,
            y_expand: true,
            icon_size: iconSize,
        });
        this._iconCache.applyToActor(this._icon, gicon, iconSize);

        this._indicator = new St.Widget({
            style_class: 'aurora-running-dot',
            visible: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.END,
            x_expand: true,
            y_expand: true,
        });

        this._slot.add_child(this._icon);
        this._slot.add_child(this._indicator);
        this.actor.set_child(this._slot);

        this.setLayout(iconSize, position);

        this._signals.connect(this.actor, 'clicked', () => {
            onActivate?.(this);
        });
        this._signals.connect(this.actor, 'notify::hover', () => {
            onHoverChanged?.(this, this.actor.hover);
        });
    }

    /**
     * Update icon size and anchor edge in place (no actor recreation).
     *
     * @param {number} iconSize
     * @param {'bottom'|'left'|'right'} position
     */
    setLayout(iconSize, position) {
        this._iconSize = iconSize;
        this._position = position;

        const isVertical = position === 'left' || position === 'right';
        const indicatorReserve = 10;

        this._slot.set_size(
            isVertical ? iconSize + indicatorReserve : iconSize,
            isVertical ? iconSize : iconSize + indicatorReserve
        );

        if (this._icon.get_icon_size() !== iconSize)
            this._icon.set_icon_size(iconSize);

        // Anchor icon scale pivot on the side facing the screen edge so
        // magnification expands smoothly away from the edge (macOS Sequoia feel).
        if (position === 'bottom') {
            this._icon.set_pivot_point(0.5, 1.0);
            this._icon.x_align = Clutter.ActorAlign.CENTER;
            this._icon.y_align = Clutter.ActorAlign.START;
            this._indicator.x_align = Clutter.ActorAlign.CENTER;
            this._indicator.y_align = Clutter.ActorAlign.END;
        } else if (position === 'left') {
            this._icon.set_pivot_point(0.0, 0.5);
            this._icon.x_align = Clutter.ActorAlign.END;
            this._icon.y_align = Clutter.ActorAlign.CENTER;
            this._indicator.x_align = Clutter.ActorAlign.START;
            this._indicator.y_align = Clutter.ActorAlign.CENTER;
        } else {
            this._icon.set_pivot_point(1.0, 0.5);
            this._icon.x_align = Clutter.ActorAlign.START;
            this._icon.y_align = Clutter.ActorAlign.CENTER;
            this._indicator.x_align = Clutter.ActorAlign.END;
            this._indicator.y_align = Clutter.ActorAlign.CENTER;
        }

        this._refreshIndicatorClasses();
    }

    /**
     * Update app metadata and running/focused state in place.
     *
     * @param {object} entry
     * @param {boolean} showIndicator
     */
    updateState(entry, showIndicator) {
        this.app = entry.app ?? this.app;
        if (entry.name && entry.name !== this.label) {
            this.label = entry.name;
            this.actor.accessible_name = entry.name;
        }

        this._isRunning = Boolean(entry.isRunning);
        this._isFocused = Boolean(entry.isFocused);
        this._showIndicator = Boolean(showIndicator);

        this._indicator.visible = this.kind === 'app' && this._showIndicator && this._isRunning;
        this._refreshIndicatorClasses();
    }

    /**
     * Refresh the reused St.Icon with a new Gio.Icon.
     *
     * @param {object} gicon
     */
    setIcon(gicon) {
        this._iconCache.applyToActor(this._icon, gicon, this._iconSize);
    }

    /**
     * Update tooltip/accessible label dynamically (e.g. Trash item count).
     *
     * @param {string} label
     */
    setLabel(label) {
        if (label && label !== this.label) {
            this.label = label;
            this.actor.accessible_name = label;
        }
    }

    /**
     * Apply magnification scale and outward axis offset using GPU transforms.
     *
     * @param {number} scale
     * @param {number} offsetPx
     * @param {boolean} animated
     */
    setMagnification(scale, offsetPx, animated = false) {
        const isVertical = this._position === 'left' || this._position === 'right';
        const tx = isVertical ? 0 : offsetPx;
        const ty = isVertical ? offsetPx : 0;

        this._icon.remove_all_transitions();

        if (animated) {
            this._icon.ease({
                scale_x: scale,
                scale_y: scale,
                translation_x: tx,
                translation_y: ty,
                duration: 140,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else {
            this._icon.set_scale(scale, scale);
            this._icon.set_translation(tx, ty, 0);
        }
    }

    /**
     * Cancel running icon transitions immediately (used when hiding dock).
     */
    stopTransitions() {
        this._icon.remove_all_transitions();
        this._icon.set_scale(1.0, 1.0);
        this._icon.set_translation(0, 0, 0);
    }

    /**
     * Subtle single bounce feedback when launching a stopped application.
     */
    pulseLaunch() {
        const isVertical = this._position === 'left' || this._position === 'right';
        const lift = this._position === 'right' ? -8 : (this._position === 'left' ? 8 : -8);

        this._icon.remove_all_transitions();
        this._icon.ease({
            translation_x: isVertical ? lift : 0,
            translation_y: isVertical ? 0 : lift,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (!this._icon)
                    return;
                this._icon.ease({
                    translation_x: 0,
                    translation_y: 0,
                    duration: 180,
                    mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
                });
            },
        });
    }

    /**
     * Return resting center coordinate along the dock's main axis in stage space.
     *
     * @returns {number}
     */
    getStageCenterAxis() {
        const [x, y] = this.actor.get_transformed_position();
        const [w, h] = this.actor.get_transformed_size();
        const isVertical = this._position === 'left' || this._position === 'right';
        return isVertical ? y + h / 2 : x + w / 2;
    }

    get signalCount() {
        return this._signals.count;
    }

    _refreshIndicatorClasses() {
        this._indicator.remove_style_class_name('bottom');
        this._indicator.remove_style_class_name('left');
        this._indicator.remove_style_class_name('right');
        this._indicator.add_style_class_name(this._position);

        const isVertical = this._position === 'left' || this._position === 'right';
        if (this._isFocused) {
            this._indicator.add_style_class_name('focused');
            this._indicator.set_size(isVertical ? 4 : 10, isVertical ? 10 : 4);
        } else {
            this._indicator.remove_style_class_name('focused');
            this._indicator.set_size(4, 4);
        }
    }

    destroy() {
        this._signals.destroy();
        this._icon?.remove_all_transitions();
        this.actor?.destroy();
        this._indicator = null;
        this._icon = null;
        this._slot = null;
        this.actor = null;
        this.app = null;
        this._iconCache = null;
    }
}
