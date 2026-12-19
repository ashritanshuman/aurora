import Clutter from 'gi://Clutter';

import {computeMagnificationProfile} from '../utils/geometry.js';
import {SignalTracker} from '../utils/signals.js';

/**
 * MagnificationController — Smooth macOS Sequoia-style cosine hover
 * magnification driven strictly by pointer events on the dock panel.
 *
 * - Zero polling, zero background timers.
 * - Uses GPU transforms (scale_x/y, translation_x/y) without relayouting actors.
 * - Stops all transitions immediately when disabled or when the dock hides.
 */
export class MagnificationController {
    /**
     * @param {object} panelActor - Dock panel container receiving pointer events.
     * @param {Function} getItems - Returns ordered array of currently visible DockItem instances.
     */
    constructor(panelActor, getItems) {
        this._panel = panelActor;
        this._getItems = getItems;
        this._signals = new SignalTracker('magnification');

        this._enabled = true;
        this._strength = 1.45;
        this._position = 'bottom';
        this._effectiveIconSize = 48;
        this._active = false;

        this._signals.connect(this._panel, 'motion-event', (_actor, event) => {
            this._onPointerMove(event);
            return Clutter.EVENT_PROPAGATE;
        });

        this._signals.connect(this._panel, 'enter-event', (_actor, event) => {
            this._onPointerMove(event, true);
            return Clutter.EVENT_PROPAGATE;
        });

        this._signals.connect(this._panel, 'leave-event', () => {
            this.reset(true);
            return Clutter.EVENT_PROPAGATE;
        });
    }

    configure({enabled, strength, position, effectiveIconSize}) {
        this._enabled = Boolean(enabled);
        this._strength = Number(strength) || 1.0;
        this._position = position;
        this._effectiveIconSize = Math.max(24, Number(effectiveIconSize) || 48);

        if (!this._enabled && this._active)
            this.reset(false);
    }

    /**
     * Return all icons smoothly to scale 1.0.
     *
     * @param {boolean} animated
     */
    reset(animated = true) {
        const items = this._getItems?.() ?? [];
        for (const item of items) {
            if (animated)
                item.setMagnification(1.0, 0, true);
            else
                item.stopTransitions();
        }
        this._active = false;
    }

    /**
     * Immediately cancel all magnification animations (called on hide/destroy).
     */
    cancel() {
        const items = this._getItems?.() ?? [];
        for (const item of items)
            item.stopTransitions();
        this._active = false;
    }

    get signalCount() {
        return this._signals.count;
    }

    _onPointerMove(event, firstEnter = false) {
        if (!this._enabled || this._strength <= 1.001 || !this._panel?.visible)
            return;

        const items = this._getItems?.() ?? [];
        if (items.length === 0)
            return;

        const [stageX, stageY] = event.get_coords();
        const isVertical = this._position === 'left' || this._position === 'right';
        const pointerAxis = isVertical ? stageY : stageX;

        const centers = items.map(item => item.getStageCenterAxis());
        const profile = computeMagnificationProfile({
            pointerAxis,
            centers,
            baseSize: this._effectiveIconSize,
            strength: this._strength,
        });

        this._active = true;
        for (let i = 0; i < items.length; i++)
            items[i].setMagnification(profile[i].scale, profile[i].offset, firstEnter);
    }

    destroy() {
        this.cancel();
        this._signals.destroy();
        this._panel = null;
        this._getItems = null;
    }
}
