import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {AppManager} from './app-manager.js';
import {AutoHideController} from './auto-hide.js';
import {DockItem} from './dock-item.js';
import {MagnificationController} from './magnification.js';
import {SHOW_APPS_ICON, TRASH_EMPTY_ICON} from '../utils/icons.js';
import {SignalTracker} from '../utils/signals.js';

/**
 * Dock — Main floating dock container coordinating layout, actor reuse,
 * shared tooltip, dynamic styling, optional Show Applications and GVFS Trash
 * controls, magnification, and intelligent auto-hide.
 */
export class Dock {
    /**
     * @param {object} params
     * @param {import('../core/settings.js').SettingsManager} params.settings
     * @param {import('../core/resource-manager.js').ResourceManager} params.resourceManager
     * @param {import('../core/shell-compat.js').ShellCompat} params.shellCompat
     * @param {import('../utils/monitor.js').MonitorHelper} params.monitorHelper
     * @param {import('../utils/icons.js').IconCache} params.iconCache
     */
    constructor({settings, resourceManager, shellCompat, monitorHelper, iconCache}) {
        this._settings = settings;
        this._resources = resourceManager;
        this._shellCompat = shellCompat;
        this._monitorHelper = monitorHelper;
        this._iconCache = iconCache;

        this._signals = new SignalTracker('dock');
        /** @type {Map<string, DockItem>} */
        this._appItems = new Map();
        /** @type {Array<string>} */
        this._appOrder = [];

        this._showAppsItem = null;
        this._trashItem = null;
        this._trashSupported = false;
        this._trashFile = null;
        this._trashMonitor = null;
        this._trashCancellable = null;
        this._trashState = {itemCount: 0, icon: null, isFull: false};

        this._geometry = null;
        this._hoveredItem = null;
        this._destroyed = false;

        this._buildActors();

        this._magnification = new MagnificationController(
            this._panel,
            () => this._getOrderedItems()
        );

        this._autoHide = new AutoHideController({
            dockActor: this._container,
            panelActor: this._panel,
            shellCompat: this._shellCompat,
            resourceManager: this._resources,
            onHidden: () => {
                this._magnification.cancel();
                this._hideTooltip();
            },
        });

        this._appManager = new AppManager(
            this._shellCompat,
            this._resources,
            entries => this._syncApps(entries)
        );

        this._setupOverviewHooks();
        this._setupSettingsHooks();
        this._syncTrashSupport();
        this._syncUtilities();
        this._appManager.emitNow();
        if (!this._geometry)
            this.relayout();
    }

    _buildActors() {
        this._container = new St.Widget({
            style_class: 'aurora-dock-container',
            reactive: false,
            clip_to_allocation: false,
            layout_manager: new Clutter.BinLayout(),
        });

        this._panel = new St.BoxLayout({
            style_class: 'aurora-dock-panel',
            orientation: Clutter.Orientation.HORIZONTAL,
            reactive: true,
            track_hover: true,
            clip_to_allocation: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._appsBox = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            clip_to_allocation: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._separator = new St.Widget({
            style_class: 'aurora-dock-separator',
            visible: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._utilitiesBox = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            clip_to_allocation: false,
            visible: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._panel.add_child(this._appsBox);
        this._panel.add_child(this._separator);
        this._panel.add_child(this._utilitiesBox);
        this._container.add_child(this._panel);

        // Single shared tooltip actor instead of one per dock item.
        this._tooltip = new St.Label({
            style_class: 'aurora-dock-tooltip',
            text: '',
            visible: false,
            opacity: 0,
            reactive: false,
        });

        this._shellCompat.addChrome(this._container, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        this._shellCompat.addChrome(this._tooltip, {
            affectsStruts: false,
            trackFullscreen: true,
        });
    }

    _setupOverviewHooks() {
        const overview = this._shellCompat.getOverview();
        if (!overview)
            return;

        this._signals.connect(overview, 'showing', () => {
            this._hideTooltip();
            this._magnification.cancel();
            this._autoHide.setSuppressed(true);
        });
        this._signals.connect(overview, 'hidden', () => {
            this._autoHide.setSuppressed(false);
        });

        if (this._shellCompat.isOverviewVisible())
            this._autoHide.setSuppressed(true);
    }

    _setupSettingsHooks() {
        this._settings.connectAnyChanged(key => {
            if (this._destroyed)
                return;

            if (key === 'dock-opacity' || key === 'dock-corner-radius' || key === 'dock-shadow-enabled') {
                this._applyVisualStyle();
            } else if (key === 'dock-show-applications' || key === 'dock-show-trash') {
                this._syncTrashSupport();
                this._syncUtilities();
                this.relayout();
            } else if (key === 'dock-running-indicators') {
                this._appManager.emitNow();
            } else if (key === 'dock-magnification-enabled' || key === 'dock-magnification-strength') {
                this._updateMagnificationConfig();
            } else {
                // position, icon-size, spacing, margin, auto-hide
                this.relayout();
            }
        });
    }

    _syncApps(entries) {
        if (this._destroyed)
            return;

        const showIndicators = this._settings.runningIndicators;
        const position = this._settings.position;
        const iconSize = this._geometry?.effectiveIconSize ?? this._settings.iconSize;
        const nextIds = new Set();

        for (const entry of entries) {
            nextIds.add(entry.id);
            let item = this._appItems.get(entry.id);

            if (!item) {
                const gicon = this._iconCache.getAppIcon(entry.app);
                item = new DockItem({
                    kind: 'app',
                    id: entry.id,
                    label: entry.name,
                    app: entry.app,
                    iconSize,
                    position,
                    gicon,
                    iconCache: this._iconCache,
                    onActivate: clicked => {
                        this._hideTooltip();
                        if (!clicked.app)
                            return;
                        const wasStopped = clicked.app.get_state?.() !== Shell.AppState.RUNNING;
                        this._appManager.activateApp(clicked.app);
                        if (wasStopped)
                            clicked.pulseLaunch();
                    },
                    onHoverChanged: (hovered, isHovering) => this._onItemHover(hovered, isHovering),
                });
                this._appItems.set(entry.id, item);
                this._appsBox.add_child(item.actor);
            }

            item.updateState(entry, showIndicators);
        }

        // Remove apps that are no longer favorite or running.
        for (const [id, item] of this._appItems) {
            if (!nextIds.has(id)) {
                if (this._hoveredItem === item)
                    this._hideTooltip();
                this._appsBox.remove_child(item.actor);
                item.destroy();
                this._appItems.delete(id);
            }
        }

        // Reorder children only when ordering actually changed.
        const nextOrder = entries.map(e => e.id);
        const orderChanged = nextOrder.length !== this._appOrder.length ||
            nextOrder.some((id, idx) => id !== this._appOrder[idx]);

        if (orderChanged) {
            for (let i = 0; i < nextOrder.length; i++) {
                const item = this._appItems.get(nextOrder[i]);
                if (item)
                    this._appsBox.set_child_at_index(item.actor, i);
            }
            this._appOrder = nextOrder;
            this.relayout();
        }
    }

    _syncTrashSupport() {
        const wantTrash = this._settings.showTrash;
        if (!wantTrash) {
            this._teardownTrashMonitor();
            this._trashSupported = false;
            return;
        }

        const probe = this._shellCompat.probeTrashSupport();
        this._trashSupported = probe.supported;
        this._trashFile = probe.file;

        if (!this._trashSupported) {
            this._teardownTrashMonitor();
            return;
        }

        if (!this._trashMonitor) {
            const monitor = this._shellCompat.createTrashMonitor(this._trashFile);
            if (monitor) {
                this._trashMonitor = this._resources.trackMonitor(monitor);
                this._signals.connect(this._trashMonitor, 'changed', () => this._refreshTrashInfo());
            }
        }

        this._refreshTrashInfo();
    }

    _refreshTrashInfo() {
        if (this._destroyed || !this._trashSupported || !this._trashFile)
            return;

        if (this._trashCancellable) {
            this._trashCancellable.cancel();
            this._resources.releaseCancellable(this._trashCancellable);
        }

        const cancellable = this._resources.trackCancellable(new Gio.Cancellable());
        this._trashCancellable = cancellable;

        this._shellCompat.queryTrashInfoAsync(this._trashFile, cancellable, info => {
            this._resources.releaseCancellable(cancellable);
            if (this._trashCancellable === cancellable)
                this._trashCancellable = null;

            if (this._destroyed || !info)
                return;

            this._trashState = info;
            if (this._trashItem) {
                const icon = this._iconCache.getTrashIcon(info.icon, info.isFull);
                this._trashItem.setIcon(icon);
                this._trashItem.setLabel(
                    info.isFull ? `Trash (${info.itemCount})` : 'Trash'
                );
            }
        });
    }

    _teardownTrashMonitor() {
        if (this._trashCancellable) {
            this._trashCancellable.cancel();
            this._resources.releaseCancellable(this._trashCancellable);
            this._trashCancellable = null;
        }

        if (this._trashMonitor) {
            this._signals.disconnectObject(this._trashMonitor);
            this._resources.releaseMonitor(this._trashMonitor);
            this._trashMonitor = null;
        }
    }

    _syncUtilities() {
        const position = this._settings.position;
        const iconSize = this._geometry?.effectiveIconSize ?? this._settings.iconSize;

        // Show Applications launcher.
        if (this._settings.showApplications) {
            if (!this._showAppsItem) {
                this._showAppsItem = new DockItem({
                    kind: 'show-apps',
                    id: '__show_apps__',
                    label: 'Applications',
                    iconSize,
                    position,
                    gicon: this._iconCache.getNamedIcon(SHOW_APPS_ICON),
                    iconCache: this._iconCache,
                    onActivate: () => {
                        this._hideTooltip();
                        this._shellCompat.showApplications();
                    },
                    onHoverChanged: (hovered, isHovering) => this._onItemHover(hovered, isHovering),
                });
                this._utilitiesBox.add_child(this._showAppsItem.actor);
            }
        } else if (this._showAppsItem) {
            if (this._hoveredItem === this._showAppsItem)
                this._hideTooltip();
            this._utilitiesBox.remove_child(this._showAppsItem.actor);
            this._showAppsItem.destroy();
            this._showAppsItem = null;
        }

        // Trash shortcut (shown only when enabled AND GVFS backend + handler exist).
        if (this._settings.showTrash && this._trashSupported) {
            if (!this._trashItem) {
                const icon = this._iconCache.getTrashIcon(this._trashState.icon, this._trashState.isFull);
                this._trashItem = new DockItem({
                    kind: 'trash',
                    id: '__trash__',
                    label: this._trashState.isFull ? `Trash (${this._trashState.itemCount})` : 'Trash',
                    iconSize,
                    position,
                    gicon: icon,
                    iconCache: this._iconCache,
                    onActivate: () => {
                        this._hideTooltip();
                        this._shellCompat.launchTrash();
                    },
                    onHoverChanged: (hovered, isHovering) => this._onItemHover(hovered, isHovering),
                });
                this._utilitiesBox.add_child(this._trashItem.actor);
            }
        } else if (this._trashItem) {
            if (this._hoveredItem === this._trashItem)
                this._hideTooltip();
            this._utilitiesBox.remove_child(this._trashItem.actor);
            this._trashItem.destroy();
            this._trashItem = null;
        }
    }

    /**
     * Recompute dock geometry, update orientation/spacing/icon sizes,
     * and synchronize auto-hide and magnification controllers.
     */
    relayout() {
        if (this._destroyed)
            return;

        const utilityCount = (this._showAppsItem ? 1 : 0) + (this._trashItem ? 1 : 0);
        const appCount = this._appOrder.length;
        const totalItems = appCount + utilityCount;
        const hasSeparator = appCount > 0 && utilityCount > 0;

        const position = this._settings.position;
        const geometry = this._monitorHelper.computeGeometry({
            position,
            iconSize: this._settings.iconSize,
            spacing: this._settings.spacing,
            margin: this._settings.margin,
            itemCount: totalItems,
            hasSeparator,
        });

        if (!geometry)
            return;

        this._geometry = geometry;
        const orientation = geometry.isVertical
            ? Clutter.Orientation.VERTICAL
            : Clutter.Orientation.HORIZONTAL;

        this._panel.orientation = orientation;
        this._appsBox.orientation = orientation;
        this._utilitiesBox.orientation = orientation;

        const spacingStyle = `spacing: ${geometry.effectiveSpacing}px;`;
        this._appsBox.set_style(spacingStyle);
        this._utilitiesBox.set_style(spacingStyle);

        this._utilitiesBox.visible = utilityCount > 0;
        this._separator.visible = hasSeparator;

        if (hasSeparator) {
            const sepMain = Math.max(4, Math.round(geometry.effectiveSeparatorGap / 2));
            const sepCross = Math.round(geometry.effectiveIconSize * 0.65);
            if (geometry.isVertical) {
                this._separator.set_size(sepCross, 1);
                this._separator.set_style(
                    `width: ${sepCross}px; height: 1px; margin: ${sepMain}px 0; background-color: rgba(255, 255, 255, 0.22);`
                );
            } else {
                this._separator.set_size(1, sepCross);
                this._separator.set_style(
                    `width: 1px; height: ${sepCross}px; margin: 0 ${sepMain}px; background-color: rgba(255, 255, 255, 0.22);`
                );
            }
        }

        // Update all reused items in place.
        for (const item of this._getOrderedItems())
            item.setLayout(geometry.effectiveIconSize, position);

        this._applyVisualStyle();

        this._container.set_position(geometry.x, geometry.y);
        this._container.set_size(geometry.width, geometry.height);

        this._updateMagnificationConfig();
        this._autoHide.updateConfig(this._settings.autoHideMode, geometry);
    }

    /**
     * Refresh all item icons after an icon theme or scale factor change.
     */
    refreshIcons() {
        if (this._destroyed)
            return;

        for (const item of this._appItems.values()) {
            if (item.app)
                item.setIcon(this._iconCache.getAppIcon(item.app));
        }

        if (this._showAppsItem)
            this._showAppsItem.setIcon(this._iconCache.getNamedIcon(SHOW_APPS_ICON));

        if (this._trashItem) {
            this._trashItem.setIcon(
                this._iconCache.getTrashIcon(this._trashState.icon, this._trashState.isFull)
            );
        }
    }

    _applyVisualStyle() {
        if (!this._panel)
            return;

        const opacity = this._settings.opacity.toFixed(2);
        const radius = this._settings.cornerRadius;
        const shadow = this._settings.shadowEnabled
            ? '0 12px 32px rgba(0, 0, 0, 0.42), 0 2px 8px rgba(0, 0, 0, 0.24)'
            : 'none';

        const padMain = this._geometry?.paddingMain ?? 10;
        const padCross = this._geometry?.paddingCross ?? 8;
        const isVertical = this._geometry?.isVertical ?? false;
        const padding = isVertical
            ? `${padMain}px ${padCross}px`
            : `${padCross}px ${padMain}px`;

        this._panel.set_style(
            `background-color: rgba(28, 28, 30, ${opacity}); ` +
            `border-radius: ${radius}px; ` +
            `box-shadow: ${shadow}; ` +
            `padding: ${padding};`
        );
    }

    _updateMagnificationConfig() {
        this._magnification.configure({
            enabled: this._settings.magnificationEnabled,
            strength: this._settings.magnificationStrength,
            position: this._settings.position,
            effectiveIconSize: this._geometry?.effectiveIconSize ?? this._settings.iconSize,
        });
    }

    _getOrderedItems() {
        const list = [];
        for (const id of this._appOrder) {
            const item = this._appItems.get(id);
            if (item)
                list.push(item);
        }
        if (this._showAppsItem)
            list.push(this._showAppsItem);
        if (this._trashItem)
            list.push(this._trashItem);
        return list;
    }

    _onItemHover(item, isHovering) {
        if (this._destroyed)
            return;

        if (isHovering && this._autoHide.isVisible) {
            this._hoveredItem = item;
            this._showTooltipFor(item);
        } else if (this._hoveredItem === item) {
            this._hideTooltip();
        }
    }

    _showTooltipFor(item) {
        if (!this._tooltip || !item?.actor || !this._geometry)
            return;

        this._tooltip.set_text(item.label);
        this._tooltip.visible = true;

        // Ensure tooltip has measured size before positioning.
        const [, natW] = this._tooltip.get_preferred_width(-1);
        const [, natH] = this._tooltip.get_preferred_height(-1);
        const [itemX, itemY] = item.actor.get_transformed_position();
        const [itemW, itemH] = item.actor.get_transformed_size();

        const extraLift = this._settings.magnificationEnabled
            ? Math.round(this._geometry.effectiveIconSize * (this._settings.magnificationStrength - 1) * 0.8)
            : 0;
        const gap = 12 + extraLift;

        let tx = itemX;
        let ty = itemY;
        if (this._geometry.position === 'bottom') {
            tx = Math.round(itemX + (itemW - natW) / 2);
            ty = Math.round(this._geometry.y - natH - gap);
        } else if (this._geometry.position === 'left') {
            tx = Math.round(this._geometry.x + this._geometry.width + gap);
            ty = Math.round(itemY + (itemH - natH) / 2);
        } else {
            tx = Math.round(this._geometry.x - natW - gap);
            ty = Math.round(itemY + (itemH - natH) / 2);
        }

        const monitor = this._monitorHelper.getTargetMonitor();
        if (monitor) {
            tx = Math.max(monitor.x + 6, Math.min(monitor.x + monitor.width - natW - 6, tx));
            ty = Math.max(monitor.y + 6, Math.min(monitor.y + monitor.height - natH - 6, ty));
        }

        this._tooltip.set_position(tx, ty);
        this._tooltip.remove_all_transitions();
        this._tooltip.ease({
            opacity: 255,
            duration: 110,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    _hideTooltip() {
        this._hoveredItem = null;
        if (!this._tooltip)
            return;

        this._tooltip.remove_all_transitions();
        this._tooltip.opacity = 0;
        this._tooltip.visible = false;
    }

    /**
     * Diagnostic snapshot used by automated leak tests.
     */
    getDebugStats() {
        let itemSignals = 0;
        for (const item of this._getOrderedItems())
            itemSignals += item.signalCount;

        return {
            appItems: this._appItems.size,
            utilities: (this._showAppsItem ? 1 : 0) + (this._trashItem ? 1 : 0),
            trashSupported: this._trashSupported,
            dockSignals: this._signals.count,
            appManagerSignals: this._appManager?.signalCount ?? 0,
            magnificationSignals: this._magnification?.signalCount ?? 0,
            autoHideSignals: this._autoHide?.signalCount ?? 0,
            itemSignals,
            visible: this._autoHide?.isVisible ?? false,
            geometry: this._geometry,
        };
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;

        this._hideTooltip();
        this._teardownTrashMonitor();
        this._signals.destroy();

        this._appManager?.destroy();
        this._appManager = null;

        this._magnification?.destroy();
        this._magnification = null;

        this._autoHide?.destroy();
        this._autoHide = null;

        for (const item of this._appItems.values())
            item.destroy();
        this._appItems.clear();
        this._appOrder = [];

        this._showAppsItem?.destroy();
        this._showAppsItem = null;
        this._trashItem?.destroy();
        this._trashItem = null;

        if (this._tooltip) {
            this._shellCompat.removeChrome(this._tooltip);
            this._tooltip.destroy();
            this._tooltip = null;
        }

        if (this._container) {
            this._shellCompat.removeChrome(this._container);
            this._container.destroy();
            this._container = null;
        }

        this._panel = null;
        this._appsBox = null;
        this._separator = null;
        this._utilitiesBox = null;
        this._geometry = null;
        this._settings = null;
        this._resources = null;
        this._shellCompat = null;
        this._monitorHelper = null;
        this._iconCache = null;
    }
}
