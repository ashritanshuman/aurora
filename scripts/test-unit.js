import GLib from 'gi://GLib';

import {ResourceManager} from '../src/core/resource-manager.js';
import {computeDockGeometry, computeMagnificationProfile, rectsOverlap} from '../src/utils/geometry.js';
import {SignalTracker} from '../src/utils/signals.js';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
    if (cond) {
        passed++;
        print(`  PASS: ${msg}`);
    } else {
        failed++;
        printerr(`  FAIL: ${msg}`);
    }
}

function approx(a, b, eps = 1e-3) {
    return Math.abs(a - b) <= eps;
}

print('=== Geometry Tests ===');
{
    const mon = {x: 0, y: 0, width: 1920, height: 1080};
    const work = {x: 0, y: 32, width: 1920, height: 1048};

    // Standard bottom dock
    const g1 = computeDockGeometry({
        position: 'bottom',
        iconSize: 48,
        spacing: 6,
        margin: 10,
        itemCount: 8,
        hasSeparator: true,
        monitor: mon,
        workArea: work,
        scaleFactor: 1,
    });
    assert(g1.effectiveIconSize === 48, 'standard 8-item bottom dock keeps configured 48px icon size');
    assert(!g1.isVertical, 'bottom dock is horizontal');
    assert(g1.x >= 0 && g1.x + g1.width <= 1920, 'bottom dock fits within 1920px width');
    assert(g1.y + g1.height === 1080 - 10, 'bottom dock sits 10px above bottom edge');
    assert(g1.hiddenOffsetY > g1.height, 'bottom dock hiddenOffsetY moves fully offscreen');
    assert(g1.triggerRect.height === 4, 'bottom trigger zone is 4px tall');

    // 32 items (30 favorites + Show Apps + Trash) on 1920x1080
    const g32 = computeDockGeometry({
        position: 'bottom',
        iconSize: 48,
        spacing: 6,
        margin: 10,
        itemCount: 32,
        hasSeparator: true,
        monitor: mon,
        workArea: work,
        scaleFactor: 1,
    });
    assert(g32.x >= 0 && g32.x + g32.width <= 1920, `32-item dock fits within 1920px (width=${g32.width}, icon=${g32.effectiveIconSize})`);
    assert(g32.effectiveIconSize >= 24 && g32.effectiveIconSize <= 48, '32-item effective icon size stays within [24, 48]');

    // 18 items on smaller 1280x720 monitor
    const gSmall = computeDockGeometry({
        position: 'bottom',
        iconSize: 56,
        spacing: 8,
        margin: 12,
        itemCount: 18,
        hasSeparator: true,
        monitor: {x: 0, y: 0, width: 1280, height: 720},
        workArea: {x: 0, y: 27, width: 1280, height: 693},
        scaleFactor: 1,
    });
    assert(gSmall.x >= 0 && gSmall.x + gSmall.width <= 1280, `18-item dock scales down for 1280px (width=${gSmall.width}, icon=${gSmall.effectiveIconSize})`);

    // Left and right vertical docks
    const gLeft = computeDockGeometry({
        position: 'left',
        iconSize: 48,
        spacing: 6,
        margin: 10,
        itemCount: 10,
        hasSeparator: true,
        monitor: mon,
        workArea: work,
        scaleFactor: 2,
    });
    assert(gLeft.isVertical, 'left dock is vertical');
    assert(gLeft.x === 10, 'left dock sits 10px from left edge');
    assert(gLeft.y >= 32 && gLeft.y + gLeft.height <= 1080, 'left dock stays within workarea vertically');
    assert(gLeft.hiddenOffsetX < 0, 'left dock hides toward negative X');
    assert(gLeft.scaleFactor === 2, 'scaleFactor propagates cleanly');

    const gRight = computeDockGeometry({
        position: 'right',
        iconSize: 48,
        spacing: 6,
        margin: 10,
        itemCount: 10,
        hasSeparator: true,
        monitor: {x: 1920, y: 0, width: 1920, height: 1080},
        workArea: {x: 1920, y: 32, width: 1920, height: 1048},
        scaleFactor: 1,
    });
    assert(gRight.x + gRight.width === 3840 - 10, 'right dock handles secondary monitor X offset');
    assert(gRight.hiddenOffsetX > 0, 'right dock hides toward positive X');

    // Empty dock
    const gEmpty = computeDockGeometry({
        position: 'bottom',
        iconSize: 48,
        spacing: 6,
        margin: 10,
        itemCount: 0,
        hasSeparator: false,
        monitor: mon,
        workArea: work,
        scaleFactor: 1,
    });
    assert(gEmpty.width > 0 && gEmpty.height > 0, 'empty dock still has positive safe dimensions');
}

print('=== rectsOverlap Tests ===');
{
    assert(rectsOverlap({x: 0, y: 0, width: 100, height: 100}, {x: 50, y: 50, width: 100, height: 100}), 'overlapping rects return true');
    assert(!rectsOverlap({x: 0, y: 0, width: 100, height: 100}, {x: 100, y: 0, width: 100, height: 100}), 'touching edges return false');
    assert(!rectsOverlap({x: 0, y: 0, width: 50, height: 50}, {x: 200, y: 200, width: 50, height: 50}), 'disjoint rects return false');
}

print('=== Magnification Profile Tests ===');
{
    const centers = [100, 154, 208, 262, 316, 370, 424, 478, 532];
    const mid = 4; // 316
    const profile = computeMagnificationProfile({
        pointerAxis: centers[mid],
        centers,
        baseSize: 48,
        strength: 1.5,
    });
    assert(approx(profile[mid].scale, 1.5), 'center hovered item hits exact peak strength 1.5');
    assert(approx(profile[mid].offset, 0), 'center hovered item has zero displacement');
    assert(approx(profile[mid - 1].scale, profile[mid + 1].scale), 'immediate neighbors magnify symmetrically');
    assert(approx(profile[mid - 1].offset, -profile[mid + 1].offset), 'immediate neighbors displace antisymmetrically');
    assert(profile[mid - 1].offset < 0 && profile[mid + 1].offset > 0, 'neighbors part outward');
    assert(profile[0].scale === 1.0 && profile[8].scale === 1.0, 'distant items remain unscaled at 1.0');

    const flat = computeMagnificationProfile({
        pointerAxis: centers[mid],
        centers,
        baseSize: 48,
        strength: 1.0,
    });
    assert(flat.every(p => p.scale === 1.0 && p.offset === 0), 'strength 1.0 is pure identity');
}

print('=== SignalTracker Tests ===');
{
    function makeEmitter() {
        let nextId = 1;
        const map = new Map();
        return {
            connect(sig, cb) {
                const id = nextId++;
                map.set(id, {sig, cb});
                return id;
            },
            disconnect(id) {
                if (!map.delete(id))
                    throw new Error(`double disconnect ${id}`);
            },
            get size() {
                return map.size;
            },
        };
    }

    const e1 = makeEmitter();
    const e2 = makeEmitter();
    const st = new SignalTracker('test');
    const id1 = st.connect(e1, 'a', () => {});
    st.connect(e1, 'b', () => {});
    st.connect(e2, 'c', () => {});
    assert(st.count === 3, 'tracks 3 active signals');
    st.disconnectId(e1, id1);
    assert(st.count === 2 && e1.size === 1, 'disconnectId removes exact signal');
    st.disconnectObject(e1);
    assert(st.count === 1 && e1.size === 0, 'disconnectObject removes all signals for object');
    st.destroy();
    st.destroy();
    assert(st.count === 0 && e2.size === 0, 'destroy is idempotent and leaves 0 signals');
}

print('=== ResourceManager Tests ===');
{
    const rm = new ResourceManager();
    let monitorCancelled = 0;
    let cancelCalled = 0;
    const order = [];

    rm.timeoutAdd(GLib.PRIORITY_DEFAULT, 60000, () => GLib.SOURCE_REMOVE);
    rm.idleAdd(GLib.PRIORITY_DEFAULT_IDLE, () => GLib.SOURCE_REMOVE);
    rm.trackMonitor({cancel: () => { monitorCancelled++; }});
    rm.trackCancellable({cancel: () => { cancelCalled++; }});
    rm.registerDisposable(() => order.push('first'));
    rm.registerDisposable(() => order.push('second'));

    const before = rm.getStats();
    assert(before.sources === 2 && before.monitors === 1 && before.cancellables === 1 && before.disposables === 2, 'tracks all resources before destroy');

    rm.destroy();
    rm.destroy();
    const after = rm.getStats();
    assert(after.sources === 0 && after.monitors === 0 && after.cancellables === 0 && after.disposables === 0, 'all resources cleared after destroy');
    assert(monitorCancelled === 1 && cancelCalled === 1, 'monitor and cancellable cancelled once');
    assert(order.join(',') === 'second,first', 'disposables executed in LIFO order');
}

print(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0)
    throw new Error(`${failed} unit test(s) failed`);
