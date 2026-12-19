/**
 * Pure dock geometry calculation — kept free of GNOME Shell globals so it can
 * be unit tested directly under standalone gjs.
 *
 * Accounts for:
 * - Bottom, left, and right screen-edge anchoring.
 * - Monitor workarea (avoids GNOME top bar and other reserved struts).
 * - Automatic overflow clamping when many favorite apps are configured
 *   (e.g. 30 favorites on a 1920x1080 display or smaller virtual monitor).
 * - HiDPI / scale-factor aware logical sizing (St operates in logical px).
 */

const MIN_EFFECTIVE_ICON_SIZE = 24;
const MIN_EFFECTIVE_SPACING = 2;
const TRIGGER_THICKNESS = 4;

/**
 * Compute dock layout and positioning geometry.
 *
 * @param {object} params
 * @param {'bottom'|'left'|'right'} params.position
 * @param {number} params.iconSize - Configured logical icon size.
 * @param {number} params.spacing - Configured spacing between items.
 * @param {number} params.margin - Configured distance from screen edge.
 * @param {number} params.itemCount - Total visible dock items (apps + utilities).
 * @param {boolean} params.hasSeparator - Whether separator between apps and utilities is shown.
 * @param {{x: number, y: number, width: number, height: number}} params.monitor
 * @param {{x: number, y: number, width: number, height: number}} params.workArea
 * @param {number} params.scaleFactor - Display scale factor (>= 1).
 * @returns {object} Computed geometry descriptor.
 */
export function computeDockGeometry({
    position,
    iconSize,
    spacing,
    margin,
    itemCount,
    hasSeparator,
    monitor,
    workArea,
    scaleFactor = 1,
}) {
    const safeScale = Math.max(1, Number(scaleFactor) || 1);
    const isVertical = position === 'left' || position === 'right';
    const count = Math.max(0, Math.floor(itemCount));

    // All layout measurements below are in stage logical pixels (GNOME Shell
    // already scales St CSS pixels by St.ThemeContext.scale_factor internally).
    // Wait: Meta monitor/workArea rects are in logical stage coordinates in
    // Mutter/GNOME Shell 45+. We keep padding/item math in the same logical space.
    const availableMain = isVertical ? workArea.height : workArea.width;
    const basePaddingMain = Math.max(8, Math.round(iconSize * 0.22));
    const basePaddingCross = Math.max(6, Math.round(iconSize * 0.16));
    const borderTotal = 2; // 1px subtle border on each side.
    const indicatorSpace = 10; // Room between icon edge and panel border for dot.
    const separatorGap = hasSeparator ? Math.max(10, spacing + 8) : 0;

    // Fit items inside 96% of available workarea along the main axis.
    const maxPanelMain = Math.max(
        MIN_EFFECTIVE_ICON_SIZE + basePaddingMain * 2 + borderTotal,
        Math.floor(availableMain * 0.96) - margin * 2
    );

    let effectiveIconSize = Math.max(MIN_EFFECTIVE_ICON_SIZE, Math.round(iconSize));
    let effectiveSpacing = Math.max(0, Math.round(spacing));
    let paddingMain = basePaddingMain;

    if (count > 0) {
        const calcSpan = (iSize, gap, pad, sep) =>
            count * iSize + Math.max(0, count - 1) * gap + sep + pad * 2 + borderTotal;

        // First tighten spacing down to MIN_EFFECTIVE_SPACING while keeping icon size.
        let currentSpan = calcSpan(effectiveIconSize, effectiveSpacing, paddingMain, separatorGap);
        if (currentSpan > maxPanelMain) {
            effectiveSpacing = Math.min(effectiveSpacing, MIN_EFFECTIVE_SPACING);
            paddingMain = Math.max(6, Math.round(paddingMain * 0.75));
            const reducedSep = hasSeparator ? 8 : 0;
            currentSpan = calcSpan(effectiveIconSize, effectiveSpacing, paddingMain, reducedSep);

            if (currentSpan > maxPanelMain) {
                const overhead = Math.max(0, count - 1) * effectiveSpacing + reducedSep + paddingMain * 2 + borderTotal;
                const fitted = Math.floor((maxPanelMain - overhead) / count);
                effectiveIconSize = Math.max(MIN_EFFECTIVE_ICON_SIZE, Math.min(effectiveIconSize, fitted));
            }
        }
    }

    const effectiveSeparatorGap = hasSeparator ? (effectiveIconSize < iconSize ? 8 : separatorGap) : 0;
    const itemSlotCross = effectiveIconSize + indicatorSpace;
    const paddingCross = Math.max(6, Math.round(basePaddingCross * (effectiveIconSize / Math.max(1, iconSize))));

    const panelMain = count > 0
        ? count * effectiveIconSize + Math.max(0, count - 1) * effectiveSpacing + effectiveSeparatorGap + paddingMain * 2 + borderTotal
        : effectiveIconSize + paddingMain * 2 + borderTotal;
    const panelCross = itemSlotCross + paddingCross * 2 + borderTotal;

    const panelWidth = isVertical ? panelCross : panelMain;
    const panelHeight = isVertical ? panelMain : panelCross;

    let x = 0;
    let y = 0;
    let hiddenOffsetX = 0;
    let hiddenOffsetY = 0;
    let triggerRect = {x: 0, y: 0, width: 0, height: 0};

    if (position === 'bottom') {
        x = Math.round(workArea.x + (workArea.width - panelWidth) / 2);
        y = Math.round(monitor.y + monitor.height - panelHeight - margin);
        hiddenOffsetY = panelHeight + margin + 12;
        triggerRect = {
            x: Math.max(monitor.x, x - 24),
            y: monitor.y + monitor.height - TRIGGER_THICKNESS,
            width: Math.min(monitor.width, panelWidth + 48),
            height: TRIGGER_THICKNESS,
        };
    } else if (position === 'left') {
        x = Math.round(monitor.x + margin);
        y = Math.round(workArea.y + (workArea.height - panelHeight) / 2);
        hiddenOffsetX = -(panelWidth + margin + 12);
        triggerRect = {
            x: monitor.x,
            y: Math.max(workArea.y, y - 24),
            width: TRIGGER_THICKNESS,
            height: Math.min(workArea.height, panelHeight + 48),
        };
    } else {
        // right
        x = Math.round(monitor.x + monitor.width - panelWidth - margin);
        y = Math.round(workArea.y + (workArea.height - panelHeight) / 2);
        hiddenOffsetX = panelWidth + margin + 12;
        triggerRect = {
            x: monitor.x + monitor.width - TRIGGER_THICKNESS,
            y: Math.max(workArea.y, y - 24),
            width: TRIGGER_THICKNESS,
            height: Math.min(workArea.height, panelHeight + 48),
        };
    }

    return {
        position,
        isVertical,
        scaleFactor: safeScale,
        effectiveIconSize,
        effectiveSpacing,
        effectiveSeparatorGap,
        indicatorSpace,
        paddingMain,
        paddingCross,
        x,
        y,
        width: panelWidth,
        height: panelHeight,
        hiddenOffsetX,
        hiddenOffsetY,
        restingRect: {x, y, width: panelWidth, height: panelHeight},
        triggerRect,
    };
}

/**
 * Return true if two axis-aligned rectangles overlap with strictly positive area.
 *
 * @param {{x: number, y: number, width: number, height: number}} a
 * @param {{x: number, y: number, width: number, height: number}} b
 * @returns {boolean}
 */
export function rectsOverlap(a, b) {
    if (!a || !b)
        return false;
    return (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
    );
}

/**
 * Pure macOS Sequoia-style cosine magnification profile.
 *
 * Computes scale and outward displacement along the dock's main axis for each
 * item center given the pointer position. Displacement spreads neighbors away
 * from the hovered item so magnified icons do not collide visually.
 *
 * @param {object} params
 * @param {number} params.pointerAxis - Pointer coordinate along the dock main axis.
 * @param {number[]} params.centers - Resting center coordinates of each item along main axis.
 * @param {number} params.baseSize - Effective icon size (px).
 * @param {number} params.strength - Peak magnification multiplier (>= 1.0).
 * @returns {Array<{scale: number, offset: number}>}
 */
export function computeMagnificationProfile({
    pointerAxis,
    centers,
    baseSize,
    strength,
}) {
    const count = centers.length;
    if (count === 0)
        return [];

    const clampedStrength = Math.max(1.0, Math.min(2.0, Number(strength) || 1.0));
    if (clampedStrength <= 1.001)
        return centers.map(() => ({scale: 1.0, offset: 0}));

    // Radius covers roughly 2.6 icons on each side of the cursor.
    const radius = Math.max(48, baseSize * 2.6);
    const scales = new Array(count);
    const extras = new Array(count);

    for (let i = 0; i < count; i++) {
        const dist = Math.abs(pointerAxis - centers[i]);
        if (dist < radius) {
            const factor = 0.5 * (1 + Math.cos((Math.PI * dist) / radius));
            scales[i] = 1.0 + (clampedStrength - 1.0) * factor;
        } else {
            scales[i] = 1.0;
        }
        extras[i] = (scales[i] - 1.0) * baseSize;
    }

    // Compute cumulative midpoints for each item's extra width.
    const mids = new Array(count);
    let running = 0;
    for (let i = 0; i < count; i++) {
        mids[i] = running + extras[i] * 0.5;
        running += extras[i];
    }

    // Interpolate the anchor point along the cumulative midpoints so that when
    // pointerAxis === centers[k], item k has offset === 0 and neighbors part
    // symmetrically around it.
    let anchor = 0;
    if (pointerAxis <= centers[0]) {
        anchor = mids[0];
    } else if (pointerAxis >= centers[count - 1]) {
        anchor = mids[count - 1];
    } else {
        for (let i = 0; i < count - 1; i++) {
            if (pointerAxis >= centers[i] && pointerAxis <= centers[i + 1]) {
                const span = Math.max(1e-6, centers[i + 1] - centers[i]);
                const t = (pointerAxis - centers[i]) / span;
                anchor = mids[i] + (mids[i + 1] - mids[i]) * t;
                break;
            }
        }
    }

    const result = new Array(count);
    for (let i = 0; i < count; i++) {
        result[i] = {
            scale: scales[i],
            offset: (mids[i] - anchor) * 0.90,
        };
    }

    return result;
}
