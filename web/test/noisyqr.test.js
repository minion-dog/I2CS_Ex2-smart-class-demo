// Tests for the "QR you can't photograph" v2 (core/noisyqr.js): the flicker code.
// A simulated hand-held 30 fps camera films the screen (exposure blends phases,
// sensor noise, hand shake). TC-QR-1..20; TC-QR-13 to 15 film the yellow code, TC-QR-16 the
// blue one, TC-QR-17 the dark one, with a camera that sees colour (color-camera.js); TC-QR-20 checks
// that the plain join code sits in the middle of its square. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { matrixFromText, FlickerSchedule, squaresToGrey, ChangeMap, seededRandom, greyLook, offerStrongCode, joinedPhoto, NOISE } from '../js/core/noisyqr.js';
import { ScanEngine, CHANNELS } from '../js/core/scan-engine.js';
import { colourCamera, luminance } from './color-camera.js';

const require = createRequire(import.meta.url);
const qrcode = require('../vendor/qrcode.js');
const jsQR = require('../vendor/jsQR.js');

const TEXT = 'SC2/K7Q2M9X4TB/8F3KQ2M9X4TB7Z';    // the real format: 25x25 squares
const SCALE = 8;           // camera pixels per square
const ROOM = 40;           // grey room around the screen, in pixels
const CAMERA_MS = 1000 / 30;
const EXPOSURE_MS = 16;

/**
 * Films one camera frame of the screen at time t (ms).
 * @returns {Uint8ClampedArray} grey frame, (side + 2*ROOM)^2 pixels
 */
function cameraFrame(plan, t, rng, shake)
{
    const a = squaresToGrey(plan.frame(Math.floor(t / NOISE.PHASE_MS)), plan.total, SCALE);
    const b = squaresToGrey(plan.frame(Math.floor((t + EXPOSURE_MS) / NOISE.PHASE_MS)), plan.total, SCALE);
    const side = a.side;
    const full = side + 2 * ROOM;
    const out = new Uint8ClampedArray(full * full).fill(120);
    for (let y = 0; y < side; y++)
    {
        for (let x = 0; x < side; x++)
        {
            const sx = Math.min(side - 1, Math.max(0, x + shake.x));
            const sy = Math.min(side - 1, Math.max(0, y + shake.y));
            const i = sy * side + sx;
            const noise = (rng() - 0.5) * 24;
            out[(y + ROOM) * full + (x + ROOM)] = (a.pixels[i] + b.pixels[i]) / 2 + noise;
        }
    }
    return out;
}

/**
 * Films n frames with a slow random-walk hand shake.
 * @returns {{frames:Uint8ClampedArray[], side:number}} frames
 */
function film(seed, n, shakeStep)
{
    const m = matrixFromText(qrcode, TEXT);
    const plan = new FlickerSchedule(m, seed * 7919);
    const rng = seededRandom(seed);
    const t0 = rng() * 10000;
    const shake = { x: 0, y: 0 };
    const frames = [];
    for (let k = 0; k < n; k++)
    {
        if (shakeStep > 0 && rng() < shakeStep)
        {
            shake.x += rng() < 0.5 ? -1 : 1;
            shake.y += rng() < 0.5 ? -1 : 1;
        }
        frames.push(cameraFrame(plan, t0 + k * CAMERA_MS, rng, shake));
    }
    return { frames: frames, side: Math.sqrt(frames[0].length) };
}

/**
 * Decodes a grey image with jsQR (normal and inverted).
 * @returns {string|null} text or null
 */
function decode(grey, side)
{
    const rgba = new Uint8ClampedArray(side * side * 4);
    for (let i = 0; i < side * side; i++)
    {
        rgba[i * 4] = grey[i];
        rgba[i * 4 + 1] = grey[i];
        rgba[i * 4 + 2] = grey[i];
        rgba[i * 4 + 3] = 255;
    }
    const r = jsQR(rgba, side, side, { inversionAttempts: 'attemptBoth' });
    // an empty text is a false find in noise (jsQR now and then "finds" a code in random
    // dots): the real scanner ignores it too
    return r && r.data ? r.data : null;
}

/**
 * Everything an attacker could do to one still photo: stretch the contrast,
 * then try it as is and black-and-white at several thresholds.
 * @returns {boolean} true when any version decodes
 */
function attackerReads(photo, side)
{
    let lo = 255;
    let hi = 0;
    for (const v of photo)
    {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
    }
    const stretched = photo.map((v) => 255 * (v - lo) / Math.max(1, hi - lo));
    if (decode(stretched, side) !== null)
    {
        return true;
    }
    for (const t of [64, 96, 128, 160, 192])
    {
        if (decode(stretched.map((v) => (v > t ? 255 : 0)), side) !== null)
        {
            return true;
        }
    }
    return false;
}

/**
 * Merges frames the way a phone's HDR / night mode does (average).
 * @returns {Uint8ClampedArray} the merged photo
 */
function mergedPhoto(frames)
{
    const out = new Float64Array(frames[0].length);
    for (const f of frames)
    {
        for (let i = 0; i < f.length; i++)
        {
            out[i] += f[i];
        }
    }
    return Uint8ClampedArray.from(out, (v) => v / frames.length);
}

/**
 * Runs our scanner like the real one: a sliding window of FRAMES frames,
 * a decode attempt every 3rd frame once the window is full.
 * @returns {string|null} decoded text
 */
function ourScanner(frames, side)
{
    const map = new ChangeMap(side * side, NOISE.FRAMES);
    for (let k = 0; k < frames.length; k++)
    {
        map.push(frames[k]);
        const full = map.count() >= Math.min(NOISE.FRAMES, frames.length);
        if (full && (k % 3 === 0 || k === frames.length - 1))
        {
            const text = decode(map.image(side), side);
            if (text !== null)
            {
                return text;
            }
        }
    }
    return null;
}

const TWO_SECONDS = 60;     // camera frames
const THREE_SECONDS = 90;   // the gentle code is softer: it is given 3 s near, as in tools/flicker_measure.mjs

test('TC-QR-1: the QR itself is valid (a clean drawing decodes)', () =>
{
    const m = matrixFromText(qrcode, TEXT);
    const total = m.size + 2 * NOISE.QUIET_ZONE;
    const squares = new Uint8Array(total * total);
    for (let r = 0; r < m.size; r++)
    {
        for (let c = 0; c < m.size; c++)
        {
            squares[(r + NOISE.QUIET_ZONE) * total + c + NOISE.QUIET_ZONE] = m.dark[r * m.size + c];
        }
    }
    const img = squaresToGrey(squares, total, SCALE);
    assert.equal(decode(img.pixels, img.side), TEXT);
});

test('TC-QR-2: a single photo never decodes, whatever the attacker does to it', () =>
{
    for (let seed = 1; seed <= 8; seed++)
    {
        const { frames, side } = film(seed, 1, 0);
        assert.equal(attackerReads(frames[0], side), false, 'seed ' + seed);
    }
});

test('TC-QR-3: a merged photo (HDR / night mode: 3, 10, 30, 90 frames) never decodes', () =>
{
    for (const k of [3, 10, 30, 90])
    {
        for (let seed = 1; seed <= 3; seed++)
        {
            const { frames, side } = film(seed * 13 + k, k, 0);
            assert.equal(attackerReads(mergedPhoto(frames), side), false, k + ' frames, seed ' + seed);
        }
    }
});

test('TC-QR-4: a merged photo is plain grey: dark and light squares look the same', () =>
{
    const m = matrixFromText(qrcode, TEXT);
    const plan = new FlickerSchedule(m, 12345);
    const PHASES = 800;
    let darkSum = 0;
    let darkN = 0;
    let lightSum = 0;
    let lightN = 0;
    for (let p = 0; p < PHASES; p++)
    {
        const f = plan.frame(p);
        for (let i = 0; i < f.length; i++)
        {
            if (plan.slow[i] === 1)
            {
                darkSum += f[i];
                darkN++;
            }
            else
            {
                lightSum += f[i];
                lightN++;
            }
        }
    }
    assert.ok(Math.abs(darkSum / darkN - 0.5) < 0.02, 'dark ' + darkSum / darkN);
    assert.ok(Math.abs(lightSum / lightN - 0.5) < 0.02, 'light ' + lightSum / lightN);
});

test('TC-QR-5: our scanner reads it within 2 s (steady phone)', () =>
{
    let ok = 0;
    for (let seed = 1; seed <= 10; seed++)
    {
        const { frames, side } = film(seed, TWO_SECONDS, 0);
        if (ourScanner(frames, side) === TEXT)
        {
            ok++;
        }
    }
    assert.equal(ok, 10, 'decoded ' + ok + '/10');
});

test('TC-QR-6: our scanner reads it within 2 s with hand shake', () =>
{
    let ok = 0;
    for (let seed = 1; seed <= 10; seed++)
    {
        const { frames, side } = film(seed + 100, TWO_SECONDS, 0.3);
        if (ourScanner(frames, side) === TEXT)
        {
            ok++;
        }
    }
    assert.ok(ok >= 9, 'decoded ' + ok + '/10');
});

test('TC-QR-7: a burst of 3 photos is not enough, even with our algorithm', () =>
{
    let ok = 0;
    for (let seed = 1; seed <= 10; seed++)
    {
        const { frames, side } = film(seed + 200, 3, 0);
        if (ourScanner(frames, side) !== null)
        {
            ok++;
        }
    }
    assert.equal(ok, 0);
});

test('TC-QR-8: a frozen picture held in front of the scanner (forwarded photo) never decodes', () =>
{
    const { frames, side } = film(5, 1, 0);
    const still = [];
    for (let k = 0; k < NOISE.FRAMES; k++)
    {
        still.push(frames[0]);
    }
    assert.equal(ourScanner(still, side), null);
    const map = new ChangeMap(side * side, NOISE.FRAMES);
    for (const f of still)
    {
        map.push(f);
    }
    assert.equal(map.hasSignal(), false);
});

// ---------------------------------------------------------------------
//  From the back of the class: the code is small in the camera picture
// ---------------------------------------------------------------------
// BLACK and WHITE: what the camera sees of the screen's black and white from far (never 0 and 255)
const FAR = { W: 1280, H: 720, SIDE: 400, MIN_CROP: 200, FILL: 1.35, ZOOM_WHEN: 0.6, BLACK: 25, WHITE: 230 };

/**
 * A 720p camera films a room where the code covers only `frac` of the picture height.
 * `crop` is the part of the camera picture the scanner analyses (in camera pixels),
 * scaled to SIDE x SIDE like the real scanner does.
 * @returns {Uint8ClampedArray} grey analysed frame
 */
function farFrame(plan, box, t, crop, shake, rng)
{
    const n = plan.total;
    const a = plan.frame(Math.floor(t / NOISE.PHASE_MS));
    const b = plan.frame(Math.floor((t + EXPOSURE_MS) / NOISE.PHASE_MS));
    const g = new Uint8ClampedArray(FAR.SIDE * FAR.SIDE);
    for (let y = 0; y < FAR.SIDE; y++)
    {
        for (let x = 0; x < FAR.SIDE; x++)
        {
            let acc = 0;
            for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]])
            {
                const vx = crop.x + (x + sx) * crop.s / FAR.SIDE + shake.x;
                const vy = crop.y + (y + sy) * crop.s / FAR.SIDE + shake.y;
                const c = Math.floor((vx - box.x) / box.s * n);
                const r = Math.floor((vy - box.y) / box.s * n);
                let v = 60;                                   // the dark room around the screen
                if (r >= 0 && r < n && c >= 0 && c < n)
                {
                    v = ((a[r * n + c] ? FAR.BLACK : FAR.WHITE) + (b[r * n + c] ? FAR.BLACK : FAR.WHITE)) / 2;
                }
                acc += v;
            }
            g[y * FAR.SIDE + x] = acc / 4 + (rng() - 0.5) * 16;
        }
    }
    return g;
}

/**
 * Runs the scanner from far away, with or without zooming in on the code like scanner.js.
 * @returns {{text:string|null, box:object|null}} what was read, and the first box found
 */
function farScanner(frac, zoom, seed, shakeStep = 1.2)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 131);
    const rng = seededRandom(seed);
    const s = frac * FAR.H;
    const box = { x: (FAR.W - s) / 2 + 40, y: (FAR.H - s) / 2 - 25, s: s };    // a bit off the middle
    const map = new ChangeMap(FAR.SIDE * FAR.SIDE, NOISE.FRAMES);
    let crop = { x: (FAR.W - FAR.H) / 2, y: 0, s: FAR.H };
    const shake = { x: 0, y: 0 };
    let firstBox = null;
    for (let k = 0; k < 3 * 30; k++)
    {
        shake.x += (rng() - 0.5) * shakeStep;
        shake.y += (rng() - 0.5) * shakeStep;
        map.push(farFrame(plan, box, k * CAMERA_MS, crop, shake, rng));
        if (map.count() >= NOISE.FRAMES && k % 3 === 0)
        {
            const text = decode(map.image(FAR.SIDE), FAR.SIDE);
            if (text !== null)
            {
                return { text: text, box: firstBox };
            }
            const b = map.activeBox();
            firstBox = firstBox || (b && { cx: crop.x + b.cx * crop.s / FAR.SIDE, cy: crop.y + b.cy * crop.s / FAR.SIDE });
            if (zoom && b !== null && b.size < FAR.ZOOM_WHEN * FAR.SIDE)
            {
                const per = crop.s / FAR.SIDE;
                const side = Math.max(FAR.MIN_CROP, b.size * FAR.FILL * per);
                if (side <= 0.8 * crop.s)
                {
                    crop = { x: crop.x + b.cx * per - side / 2, y: crop.y + b.cy * per - side / 2, s: side };
                    map.reset();
                }
            }
        }
    }
    return { text: null, box: firstBox };
}

test('TC-QR-9: the scanner finds where a small code is (the box around what changes)', () =>
{
    const r = farScanner(0.25, false, 5);
    const s = 0.25 * FAR.H;
    assert.ok(r.box !== null, 'no box found');
    assert.ok(Math.abs(r.box.cx - ((FAR.W - s) / 2 + 40 + s / 2)) < 15, 'box x off');
    assert.ok(Math.abs(r.box.cy - ((FAR.H - s) / 2 - 25 + s / 2)) < 15, 'box y off');
});

test('TC-QR-10: from the back of the class (code = 15-30% of the picture) zooming in reads it within 3 s', () =>
{
    for (const frac of [0.3, 0.2, 0.15])
    {
        for (const seed of [1, 2])
        {
            assert.equal(farScanner(frac, true, seed).text, TEXT, 'code at ' + frac + ', seed ' + seed);
        }
    }
    // without zooming, a code this small is not read (that was the bug)
    assert.equal(farScanner(0.2, false, 1).text, null);
});

test('TC-QR-11: zoomed in from far with a shaking hand (up to 8 camera px per frame) still reads within 3 s', () =>
{
    for (const step of [3, 8])
    {
        for (const seed of [1, 2])
        {
            assert.equal(farScanner(0.15, true, seed, step).text, TEXT, 'shake ' + step + ', seed ' + seed);
        }
    }
});

test('TC-QR-12: the scan engine (the scanner\'s second thread) reads the code from RGBA frames, ignores the old part after a reset', async () =>
{
    const { ScanEngine } = await import('../js/core/scan-engine.js');
    const { frames, side } = film(5, TWO_SECONDS, 0.3);
    const read = (rgba, w, h) =>
    {
        const r = jsQR(rgba, w, h, { inversionAttempts: 'dontInvert' });
        return r && r.data ? r.data : null;
    };
    const rgbaOf = (g) =>
    {
        const out = new Uint8ClampedArray(g.length * 4);
        for (let i = 0; i < g.length; i++)
        {
            out[i * 4] = g[i];
            out[i * 4 + 1] = g[i];
            out[i * 4 + 2] = g[i];
            out[i * 4 + 3] = 255;
        }
        return out;
    };
    const engine = new ScanEngine(side, read);
    let text = null;
    let early = null;
    for (let k = 0; k < frames.length && text === null; k++)
    {
        const out = engine.handle({ rgba: rgbaOf(frames[k]), gen: 1, reset: k === 0, decode: k % 3 === 0 });
        if (k === 3)
        {
            early = out;                                   // not enough frames yet
        }
        if (out !== null && out.ready && out.text)
        {
            text = out.text;
            assert.ok(out.box !== null && out.view.length === side * side * 4);
        }
    }
    assert.equal(early.ready, false);
    assert.equal(text, TEXT);
    // a frozen picture (the same frame again and again) never reads
    const still = new ScanEngine(side, read);
    let frozen = null;
    for (let k = 0; k < 40; k++)
    {
        frozen = still.handle({ rgba: rgbaOf(frames[0]), gen: 1, reset: false, decode: true }) || frozen;
    }
    assert.equal(frozen.box, null);
});


// ---------------------------------------------------------------------
//  The yellow code (the lecturer's gentle switch, decision 51)
// ---------------------------------------------------------------------
// A camera that sees colour (color-camera.js): light adds up, the phone may over-expose a
// bright screen, colour is kept at half the resolution, noise. The scan engine reads RGBA.

/** Reads an RGBA picture like the real scanner. */
function readRgba(rgba, w, h)
{
    const r = jsQR(rgba, w, h, { inversionAttempts: 'dontInvert' });
    return r && r.data ? r.data : null;
}

/**
 * Films a code that fills the picture with the colour camera.
 * @returns {{frames:Uint8ClampedArray[], side:number}} RGBA frames
 */
function filmColour(seed, n, shakeStep, look, cam = { lumaNoise: 24, chromaNoise: 12 })
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 7919);
    const rng = seededRandom(seed);
    const camera = colourCamera(cam, rng);
    const t0 = rng() * 10000;
    const side = plan.total * SCALE + 2 * ROOM;
    const scene = { plan: plan, look: look, box: { x: ROOM, y: ROOM, s: plan.total * SCALE } };
    const shake = { x: 0, y: 0 };
    const frames = [];
    for (let k = 0; k < n; k++)
    {
        if (shakeStep > 0 && rng() < shakeStep)
        {
            shake.x += rng() < 0.5 ? -1 : 1;
            shake.y += rng() < 0.5 ? -1 : 1;
        }
        frames.push(camera.shoot(scene, t0 + k * CAMERA_MS, { x: 0, y: 0, s: side }, shake, side));
    }
    return { frames: frames, side: side };
}

/**
 * Feeds RGBA frames to the scan engine like the scanner does (a decode request every 3rd frame).
 * @returns {{text:string|null, channel:string|null}} what was read, and in which picture
 */
function engineReads(frames, side, channels)
{
    const engine = new ScanEngine(side, readRgba, channels);
    for (let k = 0; k < frames.length; k++)
    {
        const out = engine.handle({ rgba: frames[k], gen: 1, reset: k === 0, decode: k % 3 === 0 });
        if (out !== null && out.ready && out.box !== null && out.text)
        {
            return { text: out.text, channel: out.channel };
        }
    }
    return { text: null, channel: null };
}

/**
 * One colour of RGBA pixels as a grey picture (an attacker may look at any colour).
 * @param {Uint8ClampedArray} rgba - pixels
 * @param {number} c - 0 red, 1 green, 2 blue, 3 brightness
 * @returns {Uint8ClampedArray} grey
 */
function colourPlane(rgba, c)
{
    const g = new Uint8ClampedArray(rgba.length / 4);
    for (let i = 0; i < g.length; i++)
    {
        g[i] = c < 3 ? rgba[i * 4 + c] : (299 * rgba[i * 4] + 587 * rgba[i * 4 + 1] + 114 * rgba[i * 4 + 2]) / 1000;
    }
    return g;
}

/**
 * A code small in the picture (the back of the class), filmed in colour, read by the engine
 * zooming in like scanner.js.
 * @returns {{text:string|null, channel:string|null}} what was read, and in which picture
 */
function farColour(frac, seed, look, cam)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 131);
    const rng = seededRandom(seed);
    const camera = colourCamera(cam, rng);
    const s = frac * FAR.H;
    const scene = { plan: plan, look: look, box: { x: (FAR.W - s) / 2 + 40, y: (FAR.H - s) / 2 - 25, s: s } };
    const engine = new ScanEngine(FAR.SIDE, readRgba);
    let crop = { x: (FAR.W - FAR.H) / 2, y: 0, s: FAR.H };
    let reset = true;
    const shake = { x: 0, y: 0 };
    for (let k = 0; k < 4 * 30; k++)
    {
        shake.x += (rng() - 0.5) * 1.2;
        shake.y += (rng() - 0.5) * 1.2;
        const out = engine.handle({ rgba: camera.shoot(scene, k * CAMERA_MS, crop, shake, FAR.SIDE), gen: 1, reset: reset, decode: k % 3 === 0 });
        reset = false;
        if (out === null || !out.ready || out.box === null)
        {
            continue;
        }
        if (out.text)
        {
            return { text: out.text, channel: out.channel };
        }
        if (out.box.size < FAR.ZOOM_WHEN * FAR.SIDE)
        {
            const per = crop.s / FAR.SIDE;
            const side = Math.max(FAR.MIN_CROP, out.box.size * FAR.FILL * per);
            if (side <= 0.8 * crop.s)
            {
                crop = { x: crop.x + out.box.cx * per - side / 2, y: crop.y + out.box.cy * per - side / 2, s: side };
                reset = true;
            }
        }
    }
    return { text: null, channel: null };
}

test('TC-QR-13: the yellow code is read in blue, near and from the back (also when the phone over-exposes the screen), and a photo of it shows nothing in any colour', () =>
{
    const yellow = NOISE.LOOKS.yellow;
    let near = 0;
    for (let seed = 1; seed <= 3; seed++)
    {
        for (const shake of [0, 0.3])
        {
            const { frames, side } = filmColour(seed + (shake ? 100 : 0), TWO_SECONDS, shake, yellow);
            const r = engineReads(frames, side);
            near += r.text === TEXT && r.channel === CHANNELS.BLUE ? 1 : 0;
        }
    }
    assert.ok(near >= 5, 'near, within 2 s, in blue: ' + near + '/6');
    // the back of the class (the code is 15% of the picture), a dark room: the phone over-exposes the screen x4
    for (const seed of [1, 2])
    {
        const r = farColour(0.15, seed, yellow, { lumaNoise: 16, chromaNoise: 8, overExpose: 4 });
        assert.equal(r.text, TEXT, 'far, over-exposed, seed ' + seed);
        assert.equal(r.channel, CHANNELS.BLUE);
    }
    // the photo attacks of TC-QR-2 and TC-QR-3, in red, green, blue and brightness
    for (let seed = 1; seed <= 3; seed++)
    {
        const one = filmColour(seed, 1, 0, yellow);
        for (let c = 0; c < 4; c++)
        {
            assert.equal(attackerReads(colourPlane(one.frames[0], c), one.side), false, 'one photo, seed ' + seed + ', colour ' + c);
        }
    }
    for (const k of [3, 10, 30])
    {
        const many = filmColour(k * 13 + 1, k, 0, yellow);
        for (let c = 0; c < 4; c++)
        {
            const merged = mergedPhoto(many.frames.map((f) => colourPlane(f, c)));
            assert.equal(attackerReads(merged, many.side), false, k + ' joined photos, colour ' + c);
        }
    }
});

test('TC-QR-14: the engine chooses by itself: black in brightness, yellow in blue, also when the board switches during a scan; yellow is no flash by WCAG 2.3.1', () =>
{
    const black = filmColour(7, TWO_SECONDS, 0.3, NOISE.LOOKS.black);
    assert.deepEqual(engineReads(black.frames, black.side), { text: TEXT, channel: CHANNELS.LUMA });
    const yellow = filmColour(7, THREE_SECONDS, 0.3, NOISE.LOOKS.yellow);
    assert.deepEqual(engineReads(yellow.frames, yellow.side), { text: TEXT, channel: CHANNELS.BLUE });
    // brightness alone hardly sees the yellow code: that is why the engine also looks at blue
    assert.equal(engineReads(yellow.frames, yellow.side, [CHANNELS.LUMA]).text, null);
    // the lecturer switches from black to yellow while a student scans: the first second is
    // black, then yellow; the engine is not told and still reads (in blue)
    const switched = black.frames.slice(0, 30).concat(filmColour(8, THREE_SECONDS, 0.3, NOISE.LOOKS.yellow).frames);
    assert.deepEqual(engineReads(switched.slice(25), black.side).channel, CHANNELS.BLUE);
    assert.equal(engineReads(switched, black.side).text, TEXT);
    // WCAG 2.3.1: a flash is a change of 10% of white or more, with the darker below 0.80
    const step = (look) => Math.abs(luminance(look.light) - luminance(look.dark));
    assert.ok(step(NOISE.LOOKS.yellow) < 0.1 && Math.min(luminance(NOISE.LOOKS.yellow.light), luminance(NOISE.LOOKS.yellow.dark)) >= 0.8,
        'yellow: step ' + step(NOISE.LOOKS.yellow));
    assert.ok(step(NOISE.LOOKS.black) >= 0.1, 'black is a flash (why the switch exists)');
});

test('TC-QR-15: a room that flickers in brightness does not hold the scanner, and a picture that fails 3 reads in a row makes way for the other one', () =>
{
    // Maor's real-phone test (29 Nov): the bright screen against a darker wall makes an edge,
    // and a shaking hand makes it change in brightness; the brightness picture looked stronger,
    // was chosen, and could not read. Here the room around the code is a grey that jumps to a
    // random brightness every frame (grey: the blue picture does not see it).
    const film = filmColour(11, THREE_SECONDS, 0, NOISE.LOOKS.yellow);
    const side = film.side;
    const rng = seededRandom(99);
    const room = (x, y) => x < ROOM || y < ROOM || x >= side - ROOM || y >= side - ROOM;
    const frames = film.frames.map((f) =>
    {
        const out = Uint8ClampedArray.from(f);
        const level = Math.floor(rng() * 256);
        for (let y = 0; y < side; y++)
        {
            for (let x = 0; x < side; x++)
            {
                if (room(x, y))
                {
                    const i = (y * side + x) * 4;
                    out[i] = level;
                    out[i + 1] = level;
                    out[i + 2] = level;
                }
            }
        }
        return out;
    });
    assert.deepEqual(engineReads(frames, side), { text: TEXT, channel: CHANNELS.BLUE });
    // the rule itself: a reader that never succeeds; the picture changes after every 3 failed reads
    const engine = new ScanEngine(side, () => null);
    const tried = [];
    for (let k = 0; k < frames.length; k++)
    {
        const out = engine.handle({ rgba: frames[k], gen: 1, reset: k === 0, decode: k % 3 === 0 });
        if (out !== null && out.ready && out.box !== null)
        {
            tried.push(out.channel === CHANNELS.LUMA ? 'L' : 'B');
        }
    }
    const runs = tried.join('').match(/L+|B+/g);
    assert.ok(runs.length >= 3, 'the pictures alternate: ' + tried.join(''));
    assert.ok(runs.slice(0, -1).every((r) => r.length === CHANNELS.SWITCH_AFTER), 'every ' + CHANNELS.SWITCH_AFTER + ' failures: ' + tried.join(''));
});

test('TC-QR-16: the blue code (the gentle switch) is read in the blue picture turned around, near and from the back; a photo of it shows nothing in any colour; it is no flash; brightness alone cannot read it', () =>
{
    // decision 53: blue squares on a softer blue (Maor's pick; blue read "the other way around"
    // was a friend's idea)
    const blue = NOISE.LOOKS.blue;
    let near = 0;
    for (let seed = 1; seed <= 3; seed++)
    {
        for (const shake of [0, 0.3])
        {
            const { frames, side } = filmColour(seed + (shake ? 100 : 0), THREE_SECONDS, shake, blue);
            const r = engineReads(frames, side);
            near += r.text === TEXT && r.channel === CHANNELS.BLUE_INVERTED ? 1 : 0;
        }
    }
    assert.ok(near >= 5, 'near, within 3 s, in the blue picture turned around: ' + near + '/6');
    // further back: the code is a quarter of a 720p picture (at 15% a 720p phone needs the zoom;
    // 1080p, which the scanner asks for, reads it there: 08_TESTING_STRATEGY.md)
    for (const seed of [1, 2])
    {
        const r = farColour(0.25, seed, blue, { lumaNoise: 16, chromaNoise: 8 });
        assert.equal(r.text, TEXT, 'further back, seed ' + seed);
        assert.equal(r.channel, CHANNELS.BLUE_INVERTED);
    }
    // brightness alone cannot read it: the two blues are equally bright
    for (const seed of [4, 5])
    {
        const f = filmColour(seed, THREE_SECONDS, 0, blue);
        assert.equal(engineReads(f.frames, f.side, [CHANNELS.LUMA]).text, null, 'brightness only, seed ' + seed);
    }
    // the photo attacks of TC-QR-2 and TC-QR-3, in red, green, blue and brightness
    for (let seed = 1; seed <= 3; seed++)
    {
        const one = filmColour(seed, 1, 0, blue);
        for (let c = 0; c < 4; c++)
        {
            assert.equal(attackerReads(colourPlane(one.frames[0], c), one.side), false, 'one photo, seed ' + seed + ', colour ' + c);
        }
    }
    for (const k of [3, 10, 30])
    {
        const many = filmColour(k * 13 + 1, k, 0, blue);
        for (let c = 0; c < 4; c++)
        {
            const merged = mergedPhoto(many.frames.map((f) => colourPlane(f, c)));
            assert.equal(attackerReads(merged, many.side), false, k + ' joined photos, colour ' + c);
        }
    }
    // not a flash by WCAG 2.3.1: the two blues are equally bright (and both dark)
    assert.ok(Math.abs(luminance(blue.light) - luminance(blue.dark)) < 0.1, 'blue: no flash');
});

test('TC-QR-17: the dark code (the gentle switch: black on a dark grey) is read in brightness, near and from the back of a dark room; a photo shows nothing; it is no flash', () =>
{
    // decision 55: Maor's phone did not see the soft colours apart, so the gentle code differs in
    // brightness (what phones see best), at the dark end, by less than a flash
    const dark = NOISE.LOOKS.dark;
    let near = 0;
    for (let seed = 1; seed <= 3; seed++)
    {
        for (const shake of [0, 0.3])
        {
            const { frames, side } = filmColour(seed + (shake ? 100 : 0), TWO_SECONDS, shake, dark);
            const r = engineReads(frames, side);
            near += r.text === TEXT && r.channel === CHANNELS.LUMA ? 1 : 0;
        }
    }
    assert.ok(near >= 5, 'near, within 2 s, in brightness: ' + near + '/6');
    for (const seed of [1, 2])
    {
        const r = farColour(0.15, seed, dark, { lumaNoise: 16, chromaNoise: 8, overExpose: 4 });
        assert.equal(r.text, TEXT, 'the back of a dark room, seed ' + seed);
    }
    for (let seed = 1; seed <= 3; seed++)
    {
        const one = filmColour(seed, 1, 0, dark);
        for (let c = 0; c < 4; c++)
        {
            assert.equal(attackerReads(colourPlane(one.frames[0], c), one.side), false, 'one photo, seed ' + seed + ', colour ' + c);
        }
    }
    for (const k of [3, 10, 30])
    {
        const many = filmColour(k * 13 + 1, k, 0, dark);
        for (let c = 0; c < 4; c++)
        {
            assert.equal(attackerReads(mergedPhoto(many.frames.map((f) => colourPlane(f, c))), many.side), false, k + ' joined photos, colour ' + c);
        }
    }
    const step = Math.abs(luminance(dark.light) - luminance(dark.dark));
    assert.ok(step < 0.1, 'a step of ' + (100 * step).toFixed(1) + '% of white: no flash by WCAG 2.3.1');
    // ?grey=NN tries another grey on real phones (decision 56); outside 48..88 the default stays
    assert.deepEqual(greyLook(80).light, [80, 80, 80]);
    assert.deepEqual(greyLook(80).dark, [0, 0, 0]);
    for (const wrong of [20, 120, 72.5, NaN])
    {
        assert.equal(greyLook(wrong), NOISE.LOOKS.dark, 'not a grey to try: ' + wrong);
    }
    assert.ok(luminance([NOISE.GREY.MAX, NOISE.GREY.MAX, NOISE.GREY.MAX]) < 0.1, 'even the lightest grey to try is no flash');
});

test('TC-QR-18: the board offers the strong code a minute after the gentle one went up, only when fewer than a third registered', () =>
{
    // decision 57, an idea of nitay12, a classmate: the lecturer decides; nothing switches by itself
    const up = 1_000_000;
    const minute = NOISE.HELP.AFTER_MS;
    assert.equal(offerStrongCode(null, up + 10 * minute, 0, 30), false, 'the gentle code is not on the board');
    assert.equal(offerStrongCode(up, up + minute - 1, 0, 30), false, 'not before a minute');
    assert.equal(offerStrongCode(up, up + minute, 9, 30), true, '9 of 30 after a minute: offered');
    assert.equal(offerStrongCode(up, up + minute, 10, 30), false, 'a third registered: not offered');
    assert.equal(offerStrongCode(up, up + 5 * minute, 25, 30), false, 'most registered');
    assert.equal(offerStrongCode(up, up + minute, 0, 0), true, 'no class list and nobody registered');
    assert.equal(offerStrongCode(up, up + minute, 1, 0), false, 'no class list, someone registered: it is read');
});

test('TC-QR-19: "what a photo of the code shows": one frame of the board and ten joined are read by no normal QR reader', () =>
{
    // decision 60: the lecturer shows the class one frame and ten frames joined like a long exposure
    assert.deepEqual([...joinedPhoto([[0, 10, 20, 255], [100, 30, 21, 0]])], [50, 20, 21, 255], 'the average of each colour; alpha 255');
    for (let seed = 1; seed <= 3; seed++)
    {
        const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 31);
        const photos = [];
        let side = 0;
        for (let k = 0; k < 10; k++)                  // a photo every 40 ms, like the board's button
        {
            const g = squaresToGrey(plan.frame(Math.floor(k * 40 / NOISE.PHASE_MS)), plan.total, SCALE);
            side = g.side;
            const rgba = new Uint8ClampedArray(g.side * g.side * 4);
            for (let i = 0; i < g.side * g.side; i++)
            {
                rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = g.pixels[i];
                rgba[4 * i + 3] = 255;
            }
            photos.push(rgba);
        }
        const read = (rgba) => jsQR(rgba, side, side, { inversionAttempts: 'attemptBoth' });
        assert.equal(read(photos[0]), null, 'one photo, seed ' + seed);
        assert.equal(read(joinedPhoto(photos)), null, 'ten photos joined, seed ' + seed);
    }
});


test('TC-QR-20: the plain join code sits in the middle of its square: the same white on the left and the right, on top and at the bottom', async () =>
{
    // Maor, 30 Nov: "beside the QR code at the beginning is off center". A square of 480 pixels does
    // not divide into whole squares of the code; all the rest went to the right and the bottom.
    const { drawQr } = await import('../js/ui/join.js');
    globalThis.qrcode = qrcode;
    const cases = [[480, 'https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/student.html?s=Lx7Qe2M9X4TBfR3k'],
        [232, 'http://192.168.1.20:8000/'], [480, 'https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/']];
    for (const [side, text] of cases)
    {
        const dark = [];
        const g = {
            fillStyle: '',
            /**
             * Keeps every black square the QR drawing paints.
             * @param {number} x - left
             * @param {number} y - top
             * @param {number} w - width
             * @param {number} h - height
             */
            fillRect(x, y, w, h)
            {
                if (this.fillStyle === '#000')
                {
                    dark.push([x, y, w, h]);
                }
            }
        };
        drawQr({ width: side, height: side, getContext: () => g }, text);
        const cell = dark[0][2];
        const left = Math.min(...dark.map((d) => d[0]));
        const right = side - Math.max(...dark.map((d) => d[0] + d[2]));
        const top = Math.min(...dark.map((d) => d[1]));
        const bottom = side - Math.max(...dark.map((d) => d[1] + d[3]));
        assert.ok(Math.abs(left - right) <= 1 && Math.abs(top - bottom) <= 1,
            side + ' px: white left ' + left + ', right ' + right + ', top ' + top + ', bottom ' + bottom);
        assert.ok(Math.min(left, right, top, bottom) >= 2 * cell, 'at least two white squares around the code (' + side + ' px)');
        assert.ok(dark.every((d) => Number.isInteger(d[0]) && Number.isInteger(d[1])), 'whole pixels: sharp edges (' + side + ' px)');
        const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
        for (const [x, y, w, h] of dark)
        {
            for (let yy = y; yy < y + h; yy++)
            {
                for (let xx = x; xx < x + w; xx++)
                {
                    rgba.fill(0, 4 * (yy * side + xx), 4 * (yy * side + xx) + 3);
                }
            }
        }
        const read = jsQR(rgba, side, side);
        assert.equal(read && read.data, text, 'a normal QR reader reads the centred code (' + side + ' px)');
    }
});
