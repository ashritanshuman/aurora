import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {rectsOverlap} from '../utils/geometry.js';
import {SignalTracker} from '../utils/signals.js';

const SHOW_DELAY_MS = 80;
const HIDE_DELAY_MS = 350;
const SHOW_DURATION_MS = 180;
const HIDE_DURATION_MS = 220;

/**
 * AutoHideController — Flicker-resistant, event-driven dock visibility manager.
 *
 * Modes:
 * - 'never': always visible (except when suppressed by Overview).
 * - 'intelligent': hides only when a non-minimized window on the active workspace
 *   and dock monitor overlaps the dock's resting rect (or when fullscreen).
 * - 'always': hides whenever the pointer leaves the dock / edge trigger zone.
 *
 * Zero polling: window overlap is re-evaluated strictly on display, workspace,
 * and active window geometry signals.
 */
export class AutoHideController {
    /**
     * @param {object} params
     * @param {object} params.dockActor - Root dock container actor.
     * @param {object} params.panelActor - Reactive panel actor for hover tracking.
     * @param {import('../core/shell-compat.js').ShellCompat} params.shellCompat
     * @param {import('../core/resource-manager.js').ResourceManager} params.resourceManager
     * @param {Function} params.onHidden - Called when dock finishes hiding (stops magnification etc.).
     */
    constructor({dockActor, panelActor, shellCompat, resourceManager, onHidden}) {
        this._dockActor = dockActor;
        this._panelActor = panelActor;
        this._shellCompat = shellCompat;
        this._resources = resourceManager;
        this._onHidden = onHidden;

        this._signals = new SignalTracker('auto-hide');
        this._windowSignals = new SignalTracker('auto-hide-windows');
        this._trackedWindows = new Set();

        this._mode = 'never';
        this._geometry = null;
        this._suppressed = false; // True while GNOME Overview is visible.
        this._visible = true;
        this._hoveringDock = false;
        this._hoveringTrigger = false;
        this._pendingTimerId = 0;
        this._pendingTarget = null;
        this._destroyed = false;

        this._trigger = new St.Widget({
            style_class: 'aurora-edge-trigger',
            reactive: true,
            visible: false,
        });
        this._shellCompat.addChrome(this._trigger, {
            affectsStruts: false,
            trackFullscreen: true,
        });

        this._signals.connect(this._trigger, 'enter-event', () => {
            this._hoveringTrigger = true;
            this._evaluate(false);
            return Clutter.EVENT_PROPAGATE;
        });
        this._signals.connect(this._trigger, 'leave-event', () => {
            this._hoveringTrigger = false;
            this._evaluate(false);
            return Clutter.EVENT_PROPAGATE;
        });

        this._signals.connect(this._panelActor, 'notify::hover', () => {
            this._hoveringDock = Boolean(this._panelActor?.hover);
            this._evaluate(false);
        });

        // Display & workspace signals for intelligent auto-hide.
        if (global.display) {
            this._signals.connect(global.display, 'notify::focus-window', () => {
                this._trackWindowSignals();
                this._evaluate(false);
            });
            this._signals.connect(global.display, 'window-created', () => {
                this._trackWindowSignals();
                this._evaluate(false);
            });
            this._signals.connect(global.display, 'grab-op-end', () => this._evaluate(false));
            this._signals.connect(global.display, 'in-fullscreen-changed', () => this._evaluate(false));
        }

        if (global.workspace_manager) {
            this._signals.connect(global.workspace_manager, 'active-workspace-changed', () => {
                this._trackWindowSignals();
                this._evaluate(false);
            });
            this._signals.connect(global.workspace_manager, 'workspace-switched', () => {
                this._trackWindowSignals();
                this._evaluate(false);
            });
        }
    }

    /**
     * Update auto-hide mode and resting geometry.
     *
     * @param {'never'|'intelligent'|'always'} mode
     * @param {object|null} geometry - Output from MonitorHelper.computeGeometry().
     */
    updateConfig(mode, geometry) {
        this._mode = mode;
        this._geometry = geometry;

        if (geometry?.triggerRect) {
            const tr = geometry.triggerRect;
            this._trigger.set_position(tr.x, tr.y);
            this._trigger.set_size(tr.width, tr.height);
        }

        if (this._mode === 'intelligent') {
            this._trackWindowSignals();
        } else {
            this._clearWindowSignals();
        }

        this._updateTriggerVisibility();
        this._evaluate(true);
    }

    /**
     * Suppress auto-hide and hide dock cleanly while GNOME Overview is open.
     *
     * @param {boolean} suppressed
     */
    setSuppressed(suppressed) {
        if (this._suppressed === suppressed)
            return;
        this._suppressed = suppressed;
        this._cancelPendingTimer();
        this._updateTriggerVisibility();

        if (suppressed) {
            this._applyHidden(true);
        } else {
            this._evaluate(true);
        }
    }

    get isVisible() {
        return this._visible;
    }

    get signalCount() {
        return this._signals.count + this._windowSignals.count;
    }

    _updateTriggerVisibility() {
        this._trigger.visible = !this._suppressed && this._mode !== 'never' && Boolean(this._geometry);
    }

    _evaluate(immediate = false) {
        if (this._destroyed || this._suppressed || !this._geometry)
            return;

        let shouldShow = true;

        if (this._mode === 'always') {
            shouldShow = this._hoveringDock || this._hoveringTrigger;
        } else if (this._mode === 'intelligent') {
            if (this._hoveringDock || this._hoveringTrigger) {
                shouldShow = true;
            } else {
                shouldShow = !this._hasOverlappingWindow();
            }
        } else {
            shouldShow = true;
        }

        if (shouldShow === this._visible) {
            this._cancelPendingTimer();
            return;
        }

        if (immediate) {
            this._cancelPendingTimer();
            if (shouldShow)
                this._applyVisible(false);
            else
                this._applyHidden(false);
            return;
        }

        if (this._pendingTarget === shouldShow && this._pendingTimerId > 0)
            return;

        this._cancelPendingTimer();
        this._pendingTarget = shouldShow;
        const delay = shouldShow ? SHOW_DELAY_MS : HIDE_DELAY_MS;

        this._pendingTimerId = this._resources.timeoutAdd(GLib.PRIORITY_DEFAULT, delay, () => {
            this._pendingTimerId = 0;
            this._pendingTarget = null;
            if (this._destroyed || this._suppressed)
                return GLib.SOURCE_REMOVE;

            if (shouldShow)
                this._applyVisible(true);
            else
                this._applyHidden(true);
            return GLib.SOURCE_REMOVE;
        });
    }

    _applyVisible(animated) {
        if (!this._dockActor)
            return;

        this._visible = true;
        this._dockActor.remove_all_transitions();
        this._dockActor.visible = true;
        this._dockActor.reactive = true;

        if (animated) {
            this._dockActor.ease({
                translation_x: 0,
                translation_y: 0,
                opacity: 255,
                duration: SHOW_DURATION_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else {
            this._dockActor.set_translation(0, 0, 0);
            this._dockActor.opacity = 255;
        }
    }

    _applyHidden(animated) {
        if (!this._dockActor || !this._geometry)
            return;

        this._visible = false;
        this._onHidden?.();
        this._dockActor.remove_all_transitions();

        const tx = this._geometry.hiddenOffsetX ?? 0;
        const ty = this._geometry.hiddenOffsetY ?? 0;

        if (animated) {
            this._dockActor.ease({
                translation_x: tx,
                translation_y: ty,
                opacity: 0,
                duration: HIDE_DURATION_MS,
                mode: Clutter.AnimationMode.EASE_IN_QUAD,
                onComplete: () => {
                    if (!this._visible && this._dockActor) {
                        this._dockActor.visible = false;
                        this._dockActor.reactive = false;
                    }
                },
            });
        } else {
            this._dockActor.set_translation(tx, ty, 0);
            this._dockActor.opacity = 0;
            this._dockActor.visible = false;
            this._dockActor.reactive = false;
        }
    }

    _hasOverlappingWindow() {
        const ws = global.workspace_manager?.get_active_workspace?.();
        if (!ws || !this._geometry?.restingRect)
            return false;

        const targetMonitor = this._shellCompat.getLayoutManager()?.primaryMonitor?.index ?? 0;
        const resting = this._geometry.restingRect;
        const windows = ws.list_windows?.() ?? [];

        for (const win of windows) {
            if (!win || win.minimized || win.is_skip_taskbar?.())
                continue;

            const type = win.get_window_type?.();
            if (type !== Meta.WindowType.NORMAL && type !== Meta.WindowType.DIALOG)
                continue;

            if (win.get_monitor?.() !== targetMonitor)
                continue;

            if (win.fullscreen)
                return true;

            const rect = win.get_frame_rect?.();
            if (rect && rectsOverlap(rect, resting))
                return true;
        }

        return false;
    }

    _trackWindowSignals() {
        if (this._destroyed || this._mode !== 'intelligent')
            return;

        const ws = global.workspace_manager?.get_active_workspace?.();
        if (!ws)
            return;

        const activeWindows = new Set();
        for (const win of ws.list_windows?.() ?? []) {
            if (!win || win.is_skip_taskbar?.())
                continue;
            const type = win.get_window_type?.();
            if (type !== Meta.WindowType.NORMAL && type !== Meta.WindowType.DIALOG)
                continue;

            activeWindows.add(win);
            if (!this._trackedWindows.has(win)) {
                this._trackedWindows.add(win);
                this._windowSignals.connect(win, 'position-changed', () => this._evaluate(false));
                this._windowSignals.connect(win, 'size-changed', () => this._evaluate(false));
                this._windowSignals.connect(win, 'notify::minimized', () => this._evaluate(false));
                this._windowSignals.connect(win, 'notify::fullscreen', () => this._evaluate(false));
                this._windowSignals.connect(win, 'unmanaged', () => {
                    this._windowSignals.disconnectObject(win);
                    this._trackedWindows.delete(win);
                    this._evaluate(false);
                });
            }
        }

        for (const win of this._trackedWindows) {
            if (!activeWindows.has(win)) {
                this._windowSignals.disconnectObject(win);
                this._trackedWindows.delete(win);
            }
        }
    }

    _clearWindowSignals() {
        this._windowSignals.destroy();
        this._trackedWindows.clear();
    }

    _cancelPendingTimer() {
        if (this._pendingTimerId > 0) {
            this._resources.removeSource(this._pendingTimerId);
            this._pendingTimerId = 0;
        }
        this._pendingTarget = null;
    }

    destroy() {
        this._destroyed = true;
        this._cancelPendingTimer();
        this._clearWindowSignals();
        this._signals.destroy();

        this._dockActor?.remove_all_transitions();

        if (this._trigger) {
            this._shellCompat.removeChrome(this._trigger);
            this._trigger.destroy();
            this._trigger = null;
        }

        this._onHidden = null;
        this._dockActor = null;
        this._panelActor = null;
        this._shellCompat = null;
        this._resources = null;
    }
}
