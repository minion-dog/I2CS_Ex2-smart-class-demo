// Tests for the still frame around the code (core/frame.js, decision 54: Maor's idea).
// The board is filmed by the colour camera (color-camera.js), which can draw the frame and turn
// the board like a turning hand. TC-FRM-1..5. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { matrixFromText, FlickerSchedule, seededRandom, NOISE } from '../js/core/noisyqr.js';
import { findFrame, squareTo, FRAME } from '../js/core/frame.js';
import { ScanEngine, toGrey } from '../js/core/scan-engine.js';
import { colourCamera } from './color-camera.js';

const require = createRequire(import.meta.url);
const qrcode = require('../vendor/qrcode.js');
const jsQR = require('../vendor/jsQR.js');

const TEXT = 'SC2/K7Q2M9X4TB/8F3KQ2M9X4TB7Z';
const SIDE = 400;                                 // the scanner's analysed square

/**
 * Reads RGBA like the real scanner.
 * @returns {string|null} the text
 */
function read(rgba, w, h)
{
    const r = jsQR(rgba, w, h, { inversionAttempts: 'dontInvert' });
    return r && r.data ? r.data : null;
}

/**
 * The inner corners of the ring as the camera shows them, in analysed pixels.
 * @param {object} scene - the board (box, angle)
 * @param {number} n - squares of the code
 * @param {{x:number, y:number}} shake - the hand
 * @returns {{x:number, y:number}[]} top-left, top-right, bottom-right, bottom-left
 */
function truth(scene, n, shake)
{
    const m = scene.box.s / n;
    const g = NOISE.FRAME.GAP * m;
    const cx = scene.box.x + scene.box.s / 2;
    const cy = scene.box.y + scene.box.s / 2;
    const a = scene.angle || 0;
    const half = scene.box.s / 2 + g;
    return [[-half, -half], [half, -half], [half, half], [-half, half]].map(([dx, dy]) => ({
        x: (cx + dx * Math.cos(a) - dy * Math.sin(a) - shake.x) * SIDE / 400,
        y: (cy + dx * Math.sin(a) + dy * Math.cos(a) - shake.y) * SIDE / 400
    }));
}

/**
 * A board with the frame, and a camera that films it.
 * @returns {{scene:object, camera:object, plan:FlickerSchedule}} the setting
 */
function setting(seed, box, angle, look, cam)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 7919);
    const camera = colourCamera(cam, seededRandom(seed));
    return { plan: plan, camera: camera, scene: { plan: plan, look: look, box: box, frame: true, angle: angle } };
}

test('TC-FRM-1: the frame is found in one picture, near or small, straight or turned, and its inner corners are within a pixel', () =>
{
    const quiet = { lumaNoise: 0, chromaNoise: 0 };
    const crop = { x: 0, y: 0, s: 400 };
    const cases = [[{ x: 60, y: 60, s: 280 }, 0], [{ x: 120, y: 90, s: 150 }, 0], [{ x: 70, y: 70, s: 260 }, 10 * Math.PI / 180],
        [{ x: 80, y: 70, s: 240 }, -20 * Math.PI / 180], [{ x: 150, y: 160, s: 100 }, 5 * Math.PI / 180]];
    for (const look of [NOISE.LOOKS.black, NOISE.LOOKS.blue, NOISE.LOOKS.yellow])
    {
        for (const [box, angle] of cases)
        {
            const s = setting(3, box, angle, look, quiet);
            const shake = { x: 0, y: 0 };
            const rgba = s.camera.shoot(s.scene, 1000, crop, shake, SIDE);
            const found = findFrame(toGrey(rgba), SIDE);
            assert.notEqual(found, null, 'found: box ' + JSON.stringify(box) + ' angle ' + angle.toFixed(2));
            const want = truth(s.scene, s.plan.total, shake);
            for (let k = 0; k < 4; k++)
            {
                const err = Math.hypot(found.corners[k].x - want[k].x, found.corners[k].y - want[k].y);
                assert.ok(err < 1.2, 'corner ' + k + ' off by ' + err.toFixed(2) + ' px (box ' + JSON.stringify(box) + ', angle ' + angle.toFixed(2) + ')');
            }
        }
    }
});

test('TC-FRM-2: no frame is found where there is none: a board without it, a room only, a frame cut by the edge of the picture', () =>
{
    const cam = { lumaNoise: 16, chromaNoise: 8 };
    const crop = { x: 0, y: 0, s: 400 };
    for (let seed = 1; seed <= 20; seed++)
    {
        const s = setting(seed, { x: 60, y: 60, s: 280 }, 0, NOISE.LOOKS.black, cam);
        s.scene.frame = false;
        assert.equal(findFrame(toGrey(s.camera.shoot(s.scene, seed * 33, crop, { x: 0, y: 0 }, SIDE)), SIDE), null, 'no frame, seed ' + seed);
    }
    const room = setting(1, { x: 900, y: 900, s: 100 }, 0, NOISE.LOOKS.black, cam);
    assert.equal(findFrame(toGrey(room.camera.shoot(room.scene, 0, crop, { x: 0, y: 0 }, SIDE)), SIDE), null, 'a room only');
    const cut = setting(1, { x: -40, y: 60, s: 280 }, 0, NOISE.LOOKS.black, cam);
    assert.equal(findFrame(toGrey(cut.camera.shoot(cut.scene, 0, crop, { x: 0, y: 0 }, SIDE)), SIDE), null, 'cut by the edge');
});

test('TC-FRM-3: the square of the frame is mapped exactly onto the four corners', () =>
{
    const to = [{ x: 31, y: 22 }, { x: 300, y: 40 }, { x: 280, y: 330 }, { x: 15, y: 290 }];
    const [a, b, c, d, e, f, g, h] = squareTo(FRAME.CANON, to);
    const n = FRAME.CANON;
    [[0, 0], [n, 0], [n, n], [0, n]].forEach(([u, v], k) =>
    {
        const w = g * u + h * v + 1;
        assert.ok(Math.abs((a * u + b * v + c) / w - to[k].x) < 1e-6 && Math.abs((d * u + e * v + f) / w - to[k].y) < 1e-6, 'corner ' + k);
    });
});

/**
 * Films a board for a few seconds with a hand that shakes and turns, and reads it.
 * @returns {{time:number|null, framed:boolean}} when it was read, and whether through the frame
 */
function filmTurning(seed, look, frame, cam, seconds)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 7919);
    const rng = seededRandom(seed);
    const camera = colourCamera(cam, rng);
    const scene = { plan: plan, look: look, box: { x: 90, y: 90, s: 220 }, frame: frame, angle: 0 };
    const engine = new ScanEngine(SIDE, read);
    const shake = { x: 0, y: 0 };
    let turn = 0;
    for (let k = 0; k < seconds * 30; k++)
    {
        shake.x += (rng() - 0.5) * 2;
        shake.y += (rng() - 0.5) * 2;
        turn += (rng() - 0.5) * 0.02;              // the hand turns a little every picture (up to about 0.6 degrees)
        scene.angle = turn;
        const out = engine.handle({ rgba: camera.shoot(scene, k * 1000 / 30, { x: 0, y: 0, s: 400 }, shake, SIDE), gen: 1, reset: k === 0, decode: k % 3 === 0 });
        if (out && out.ready && out.text === TEXT)
        {
            return { time: (k + 1) / 30, framed: out.framed === true };
        }
    }
    return { time: null, framed: false };
}

test('TC-FRM-4: a hand that shakes and turns: the code with the frame is read through it, faster than without', () =>
{
    const cam = { lumaNoise: 24, chromaNoise: 12 };
    let framed = 0;
    let plain = 0;
    let framedTime = 0;
    for (let seed = 1; seed <= 4; seed++)
    {
        const a = filmTurning(seed, NOISE.LOOKS.black, true, cam, 3);
        const b = filmTurning(seed, NOISE.LOOKS.black, false, cam, 3);
        framed += a.time !== null && a.framed ? 1 : 0;
        framedTime += a.time === null ? 3 : a.time;
        plain += b.time !== null ? 1 : 0;
    }
    assert.ok(framed >= 4, 'with the frame, read through it: ' + framed + '/4');
    assert.ok(framedTime / 4 < 1.5, 'with the frame within 1.5 s on average: ' + (framedTime / 4).toFixed(2) + ' s');
    assert.ok(framed > plain || plain === 4, 'with the frame ' + framed + '/4, without ' + plain + '/4');
});

test('TC-FRM-5: a board without the frame is still read the old way, and never through a frame', () =>
{
    const cam = { lumaNoise: 24, chromaNoise: 12 };
    for (let seed = 1; seed <= 3; seed++)
    {
        const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 7919);
        const rng = seededRandom(seed);
        const camera = colourCamera(cam, rng);
        const scene = { plan: plan, look: NOISE.LOOKS.black, box: { x: 60, y: 60, s: 280 } };
        const engine = new ScanEngine(SIDE, read);
        let text = null;
        for (let k = 0; k < 90 && text === null; k++)
        {
            const out = engine.handle({ rgba: camera.shoot(scene, k * 1000 / 30, { x: 0, y: 0, s: 400 }, { x: 0, y: 0 }, SIDE), gen: 1, reset: k === 0, decode: k % 3 === 0 });
            assert.ok(!(out && out.framed), 'no frame was seen, seed ' + seed + ', picture ' + k);
            text = out && out.text ? out.text : null;
        }
        assert.equal(text, TEXT, 'read the old way, seed ' + seed);
    }
});
