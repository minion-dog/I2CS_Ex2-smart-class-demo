// =====================================================================
//  flicker_measure.mjs - what does a gentler flicker cost the scanner?
// =====================================================================
// The code on the board is white against black. A second AI that reviewed our design
// suggested white against grey (#9E9E9E), so the flicker is easier on the eyes. Before
// changing a colour we measured: this script films codes of five darkness levels with
// the simulated phone camera of web/test/noisyqr.test.js and prints, for each, how many
// runs were read and how long it took.
//
//   node tools/flicker_measure.mjs near          the code fills the picture     (about 1 minute)
//   node tools/flicker_measure.mjs far 0.15      the code is 15% of the picture (about 5 minutes)
//
// The results of 29 Nov 2026 are in docs/08_TESTING_STRATEGY.md, and decision 36 follows from them.
// What a simulation cannot show: a real phone facing a bright screen can over-expose, and
// then white and a light grey look the same to it. That needs real phones.

import { createRequire } from 'node:module';
import { matrixFromText, FlickerSchedule, ChangeMap, seededRandom, NOISE } from '../web/js/core/noisyqr.js';

const require = createRequire(import.meta.url);
const qrcode = require('../web/vendor/qrcode.js');
const jsQR = require('../web/vendor/jsQR.js');

const TEXT = 'SC2/K7Q2M9X4TB/8F3KQ2M9X4TB7Z';     // the real format of our code: 25x25 squares
const DARKS = [0, 96, 128, 158, 190];              // 0 = black (today); 128 = the gentle switch; 158 = #9E9E9E
const SCALE = 8;                                   // camera pixels per square, near
const ROOM = 40;                                   // grey room around the screen, in pixels
const CAMERA_MS = 1000 / 30;
const EXPOSURE_MS = 16;
const NEAR_SECONDS = 3;
const FAR_SECONDS = 4;
const NEAR_RUNS = 12;
const FAR_RUNS = 6;
// Far: a 720p camera; the scanner analyses a square of the picture and zooms in on what changes.
// BLACK and WHITE are what a camera sees of a screen's black and white from far (as in the tests).
const FAR = { W: 1280, H: 720, SIDE: 400, MIN_CROP: 200, FILL: 1.35, ZOOM_WHEN: 0.6, BLACK: 25, WHITE: 230 };

/**
 * Reads a grey picture with a standard QR reader.
 * @param {Uint8ClampedArray} grey - one value per pixel
 * @param {number} side - width = height
 * @returns {string|null} the text, or null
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
    return r ? r.data : null;
}

/**
 * One camera frame of a code that fills the picture.
 * @param {FlickerSchedule} plan - the code
 * @param {number} t - time in ms
 * @param {function():number} rng - random numbers
 * @param {{x:number, y:number}} shake - where the hand is now
 * @param {number} dark - the grey level of a "black" square
 * @param {number} noise - the width of the sensor noise, in grey levels
 * @returns {Uint8ClampedArray} the frame
 */
function nearFrame(plan, t, rng, shake, dark, noise)
{
    const a = plan.frame(Math.floor(t / NOISE.PHASE_MS));
    const b = plan.frame(Math.floor((t + EXPOSURE_MS) / NOISE.PHASE_MS));
    const n = plan.total;
    const side = n * SCALE;
    const full = side + 2 * ROOM;
    const out = new Uint8ClampedArray(full * full).fill(120);
    for (let y = 0; y < side; y++)
    {
        for (let x = 0; x < side; x++)
        {
            const sx = Math.min(side - 1, Math.max(0, x + shake.x));
            const sy = Math.min(side - 1, Math.max(0, y + shake.y));
            const i = Math.floor(sy / SCALE) * n + Math.floor(sx / SCALE);
            out[(y + ROOM) * full + (x + ROOM)] = ((a[i] ? dark : NOISE.LIGHT) + (b[i] ? dark : NOISE.LIGHT)) / 2 + (rng() - 0.5) * noise;
        }
    }
    return out;
}

/**
 * Films a near code until our scanner reads it.
 * @param {number} seed - which run
 * @param {number} dark - the grey level of a "black" square
 * @param {number} noise - sensor noise
 * @param {number} shakeStep - how often the hand moves a pixel (0 = steady)
 * @returns {number|null} seconds until it was read, or null
 */
function nearRun(seed, dark, noise, shakeStep)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 7919);
    const rng = seededRandom(seed);
    const t0 = rng() * 10000;
    const shake = { x: 0, y: 0 };
    const side = plan.total * SCALE + 2 * ROOM;
    const map = new ChangeMap(side * side, NOISE.FRAMES);
    for (let k = 0; k < NEAR_SECONDS * 30; k++)
    {
        if (shakeStep > 0 && rng() < shakeStep)
        {
            shake.x += rng() < 0.5 ? -1 : 1;
            shake.y += rng() < 0.5 ? -1 : 1;
        }
        map.push(nearFrame(plan, t0 + k * CAMERA_MS, rng, shake, dark, noise));
        if (map.count() >= NOISE.FRAMES && k % 3 === 0 && decode(map.image(side), side) === TEXT)
        {
            return (k + 1) / 30;
        }
    }
    return null;
}

/**
 * One analysed frame of a code that is small in the camera picture.
 * @param {FlickerSchedule} plan - the code
 * @param {{x:number, y:number, s:number}} box - where the code is in the camera picture
 * @param {number} t - time in ms
 * @param {{x:number, y:number, s:number}} crop - the part of the picture the scanner analyses
 * @param {{x:number, y:number}} shake - where the hand is now
 * @param {function():number} rng - random numbers
 * @param {number} low - what the camera sees of a "black" square
 * @param {number} noise - sensor noise
 * @returns {Uint8ClampedArray} the frame, SIDE x SIDE
 */
function farFrame(plan, box, t, crop, shake, rng, low, noise)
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
                    v = ((a[r * n + c] ? low : FAR.WHITE) + (b[r * n + c] ? low : FAR.WHITE)) / 2;
                }
                acc += v;
            }
            g[y * FAR.SIDE + x] = acc / 4 + (rng() - 0.5) * noise;
        }
    }
    return g;
}

/**
 * Films a far code, zooming in like the real scanner, until it is read.
 * @param {number} frac - the code's height as a part of the picture's height
 * @param {number} seed - which run
 * @param {number} shakeStep - hand movement per frame, in camera pixels
 * @param {number} dark - the grey level of a "black" square on the screen
 * @param {number} noise - sensor noise
 * @returns {number|null} seconds until it was read, or null
 */
function farRun(frac, seed, shakeStep, dark, noise)
{
    const low = FAR.BLACK + (FAR.WHITE - FAR.BLACK) * dark / 255;
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 131);
    const rng = seededRandom(seed);
    const s = frac * FAR.H;
    const box = { x: (FAR.W - s) / 2 + 40, y: (FAR.H - s) / 2 - 25, s: s };
    const map = new ChangeMap(FAR.SIDE * FAR.SIDE, NOISE.FRAMES);
    let crop = { x: (FAR.W - FAR.H) / 2, y: 0, s: FAR.H };
    const shake = { x: 0, y: 0 };
    for (let k = 0; k < FAR_SECONDS * 30; k++)
    {
        shake.x += (rng() - 0.5) * shakeStep;
        shake.y += (rng() - 0.5) * shakeStep;
        map.push(farFrame(plan, box, k * CAMERA_MS, crop, shake, rng, low, noise));
        if (map.count() >= NOISE.FRAMES && k % 3 === 0)
        {
            if (decode(map.image(FAR.SIDE), FAR.SIDE) === TEXT)
            {
                return (k + 1) / 30;
            }
            const found = map.activeBox();
            if (found !== null && found.size < FAR.ZOOM_WHEN * FAR.SIDE)
            {
                const per = crop.s / FAR.SIDE;
                const side = Math.max(FAR.MIN_CROP, found.size * FAR.FILL * per);
                if (side <= 0.8 * crop.s)
                {
                    crop = { x: crop.x + found.cx * per - side / 2, y: crop.y + found.cy * per - side / 2, s: side };
                    map.reset();
                }
            }
        }
    }
    return null;
}

/**
 * A line of the report: how many runs were read, the median time and the slowest.
 * @param {(number|null)[]} times - seconds per run, null = not read
 * @returns {string} text
 */
function summary(times)
{
    const read = times.filter((t) => t !== null).sort((x, y) => x - y);
    if (read.length === 0)
    {
        return '0/' + times.length;
    }
    return read.length + '/' + times.length + '  median ' + read[Math.floor(read.length / 2)].toFixed(2)
        + ' s  slowest ' + read[read.length - 1].toFixed(2) + ' s';
}

/**
 * The numbers 1..n, or from another start.
 * @param {number} n - how many
 * @param {number} [from] - the first
 * @returns {number[]} the seeds of the runs
 */
function seeds(n, from = 1)
{
    return Array.from({ length: n }, (_, i) => from + i);
}

const what = process.argv[2] || 'near';
if (what === 'near')
{
    const cases = [['a steady hand', 24, 0], ['a shaking hand', 24, 0.3], ['a shaking hand, a noisy camera (x2, a dim room)', 48, 0.3],
        ['a shaking hand, a very noisy camera (x3)', 72, 0.3]];
    for (const [label, noise, shake] of cases)
    {
        console.log('NEAR · ' + label + ' (read within ' + NEAR_SECONDS + ' s)');
        for (const dark of DARKS)
        {
            console.log('   white against ' + String(dark).padStart(3) + ':  ' + summary(seeds(NEAR_RUNS, shake ? 101 : 1).map((s) => nearRun(s, dark, noise, shake))));
        }
    }
}
else
{
    const frac = Number(process.argv[3] || 0.15);
    const cases = [['a normal hand', 16, 1.2], ['a strongly shaking hand (8 px)', 16, 8], ['a normal hand, a noisy camera (x2, a dim room)', 32, 1.2]];
    for (const [label, noise, shake] of cases)
    {
        console.log('FAR · the code is ' + Math.round(frac * 100) + '% of the picture · ' + label + ' (read within ' + FAR_SECONDS + ' s)');
        for (const dark of DARKS)
        {
            console.log('   white against ' + String(dark).padStart(3) + ':  ' + summary(seeds(FAR_RUNS).map((s) => farRun(frac, s, shake, dark, noise))));
        }
    }
}
