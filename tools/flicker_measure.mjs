// =====================================================================
//  flicker_measure.mjs - in which colours can the board flicker?
// =====================================================================
// The code on the board flickers white against black. Black is not gentle on the eyes,
// so the lecturer has a switch. It showed white against grey 128 (decision 36); on real
// phones that code was not read, and the flicker still hurt. Maor's idea (29 Nov 2026):
// a bright colour the phone can find, and a scanner that reads that colour as black.
// Yellow is almost as bright as white, but has no blue: in the blue colour of the camera
// picture it is as dark as black (decision 51).
//
// Yellow on white was still too strong to the eye, so Maor compared five pairs playing side by
// side (the "Flicker Colour Picker" page) and chose yellow on pale yellow: "they almost blend
// in". Beige squares, his first idea for a softer colour, have blue in them, so a phone that
// over-exposes the screen loses them, as it lost the grey.
//
// Then a friend's idea: blue squares, read by the scanner "the other way around" (decision 53).
// Blue keeps the screen dark. Of the blue pairs Maor chose blue on a softer blue by eye (G).
//
// This script films each colour with the colour camera of web/test/color-camera.js
// (light adds up, the phone may over-expose a bright screen, colour at half the
// resolution, noise) and reads it with the real scan engine (core/scan-engine.js), which
// looks at brightness, at blue (yellow is dark there) and at blue turned around (blue is dark
// there) and chooses. For each colour it prints how many runs were read, how long it took, and
// in which picture (l brightness, b blue, i blue turned around).
//
//   node tools/flicker_measure.mjs near          the code fills the picture     (about 3 minutes)
//   node tools/flicker_measure.mjs far 0.15      the code is 15% of the picture (about 10 minutes)
//   node tools/flicker_measure.mjs pairs         the pairs Maor compared        (about 15 minutes)
//   node tools/flicker_measure.mjs pairs D G     only these pairs
//   node tools/flicker_measure.mjs eyes          how bright each colour is (the WCAG flash test)
//   add --1080 for a 1080p camera from the back (the scanner asks phones for 1080p; default 720p)
//
// The results of 29 Nov 2026 are in docs/08_TESTING_STRATEGY.md; decisions 36, 51, 52 and 53 follow from them.

import { createRequire } from 'node:module';
import { matrixFromText, FlickerSchedule, seededRandom, NOISE } from '../web/js/core/noisyqr.js';
import { ScanEngine, CHANNELS } from '../web/js/core/scan-engine.js';
import { colourCamera, luminance, toLight } from '../web/test/color-camera.js';

const require = createRequire(import.meta.url);
const qrcode = require('../web/vendor/qrcode.js');
const jsQR = require('../web/vendor/jsQR.js');

const TEXT = 'SC2/K7Q2M9X4TB/8F3KQ2M9X4TB7Z';     // the real format of our code: 25x25 squares
const YELLOW_ON_WHITE = { dark: [255, 255, 0], light: [246, 246, 255] };
const LOOKS = [
    ['black', NOISE.LOOKS.black],
    ['grey 128 (the first switch)', { dark: [128, 128, 128], light: [255, 255, 255] }],
    ['yellow on white (the second)', YELLOW_ON_WHITE],
    ['yellow on pale yellow (the yellow switch)', NOISE.LOOKS.yellow],
    ['blue on soft blue (the switch)', NOISE.LOOKS.blue]
];
// the five pairs of the "Flicker Colour Picker" page
const PAIRS = [
    ['A black on white', NOISE.LOOKS.black],
    ['B yellow on white', YELLOW_ON_WHITE],
    ['C yellow on cream', { dark: [255, 255, 0], light: [255, 248, 200] }],
    ['D yellow on pale yellow (chosen first)', NOISE.LOOKS.yellow],
    ['E beige squares on white', { dark: [232, 214, 170], light: [255, 255, 255] }],
    ['F blue on dark grey', { dark: [0, 0, 255], light: [76, 76, 76] }],
    ['G blue on soft blue (chosen)', NOISE.LOOKS.blue],
    ['H blue on black', { dark: [0, 0, 255], light: [0, 0, 0] }]
];
// the real scanner looks at both pictures; one picture alone shows what each one can do
const READERS = [
    ['the scanner', [CHANNELS.LUMA, CHANNELS.BLUE, CHANNELS.BLUE_INVERTED]],
    ['brightness only', [CHANNELS.LUMA]],
    ['blue only', [CHANNELS.BLUE]],
    ['blue turned around only', [CHANNELS.BLUE_INVERTED]]
];
const SCALE = 8;                                   // camera pixels per square, near
const ROOM = 40;                                   // room around the screen, in pixels
const CAMERA_MS = 1000 / 30;
const NEAR_SECONDS = 3;
const FAR_SECONDS = 4;
const NEAR_RUNS = 12;
const FAR_RUNS = 6;
// Far: a 720p camera (--1080: 1080p); the scanner analyses a square of the picture and zooms in on what changes.
const FAR = process.argv.includes('--1080')
    ? { W: 1920, H: 1080, SIDE: 400, MIN_CROP: 200, FILL: 1.35, ZOOM_WHEN: 0.6 }
    : { W: 1280, H: 720, SIDE: 400, MIN_CROP: 200, FILL: 1.35, ZOOM_WHEN: 0.6 };

/**
 * Reads an RGBA picture like the real scanner (jsQR, no inverted try).
 * @param {Uint8ClampedArray} rgba - pixels
 * @param {number} w - width
 * @param {number} h - height
 * @returns {string|null} the text, or null
 */
function read(rgba, w, h)
{
    const r = jsQR(rgba, w, h, { inversionAttempts: 'dontInvert' });
    return r && r.data ? r.data : null;
}

/**
 * Films a code that fills the picture until the engine reads it.
 * @param {number} seed - which run
 * @param {object} look - the board's colours
 * @param {string[]} channels - the pictures the engine looks at
 * @param {object} cam - camera settings (colourCamera)
 * @param {number} shakeStep - how often the hand moves a pixel (0 = steady)
 * @returns {{time:number, channel:string}|null} when it was read and in which picture, or null
 */
function nearRun(seed, look, channels, cam, shakeStep)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 7919);
    const rng = seededRandom(seed);
    const camera = colourCamera(cam, rng);
    const t0 = rng() * 10000;
    const side = plan.total * SCALE + 2 * ROOM;
    const scene = { plan: plan, look: look, box: { x: ROOM, y: ROOM, s: plan.total * SCALE } };
    const crop = { x: 0, y: 0, s: side };
    const engine = new ScanEngine(side, read, channels);
    const shake = { x: 0, y: 0 };
    for (let k = 0; k < NEAR_SECONDS * 30; k++)
    {
        if (shakeStep > 0 && rng() < shakeStep)
        {
            shake.x += rng() < 0.5 ? -1 : 1;
            shake.y += rng() < 0.5 ? -1 : 1;
        }
        const out = engine.handle({ rgba: camera.shoot(scene, t0 + k * CAMERA_MS, crop, shake, side), gen: 1, reset: k === 0, decode: k % 3 === 0 });
        if (out !== null && out.ready && out.box !== null && out.text === TEXT)
        {
            return { time: (k + 1) / 30, channel: out.channel };
        }
    }
    return null;
}

/**
 * Films a code that is small in the camera picture, zooming in like the real scanner, until it is read.
 * @param {number} frac - the code's height as a part of the picture's height
 * @param {number} seed - which run
 * @param {object} look - the board's colours
 * @param {string[]} channels - the pictures the engine looks at
 * @param {object} cam - camera settings (colourCamera)
 * @param {number} shakeStep - hand movement per frame, in camera pixels
 * @returns {{time:number, channel:string}|null} when it was read and in which picture, or null
 */
function farRun(frac, seed, look, channels, cam, shakeStep)
{
    const plan = new FlickerSchedule(matrixFromText(qrcode, TEXT), seed * 131);
    const rng = seededRandom(seed);
    const camera = colourCamera(cam, rng);
    const s = frac * FAR.H;
    const scene = { plan: plan, look: look, box: { x: (FAR.W - s) / 2 + 40, y: (FAR.H - s) / 2 - 25, s: s } };
    const engine = new ScanEngine(FAR.SIDE, read, channels);
    let crop = { x: (FAR.W - FAR.H) / 2, y: 0, s: FAR.H };
    let reset = true;
    const shake = { x: 0, y: 0 };
    for (let k = 0; k < FAR_SECONDS * 30; k++)
    {
        shake.x += (rng() - 0.5) * shakeStep;
        shake.y += (rng() - 0.5) * shakeStep;
        const out = engine.handle({ rgba: camera.shoot(scene, k * CAMERA_MS, crop, shake, FAR.SIDE), gen: 1, reset: reset, decode: k % 3 === 0 });
        reset = false;
        if (out === null || !out.ready || out.box === null)
        {
            continue;
        }
        if (out.text === TEXT)
        {
            return { time: (k + 1) / 30, channel: out.channel };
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
    return null;
}

/**
 * A line of the report: how many runs were read, the median time, the slowest, and in which picture.
 * @param {({time:number, channel:string}|null)[]} runs - per run
 * @returns {string} text
 */
function summary(runs)
{
    const read = runs.filter((r) => r !== null).sort((x, y) => x.time - y.time);
    if (read.length === 0)
    {
        return '0/' + runs.length;
    }
    const names = { [CHANNELS.LUMA]: 'brightness', [CHANNELS.BLUE]: 'blue', [CHANNELS.BLUE_INVERTED]: 'blue turned around' };
    const counts = {};
    for (const r of read)
    {
        counts[r.channel] = (counts[r.channel] || 0) + 1;
    }
    const where = Object.entries(counts).map(([c, n]) => (n === read.length ? '' : n + ' in ') + names[c]).join(', ');
    return read.length + '/' + runs.length + '  median ' + read[Math.floor(read.length / 2)].time.toFixed(2)
        + ' s  slowest ' + read[read.length - 1].time.toFixed(2) + ' s  (read in ' + where + ')';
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

/**
 * Prints one block of the report: every colour with the scanner, and the single pictures where they tell something.
 * @param {string} title - the case
 * @param {function(object, string[]):string} run - runs one colour with one reader, returns its summary
 */
function block(title, run)
{
    console.log(title);
    for (const [name, look] of LOOKS)
    {
        for (const [reader, channels] of READERS)
        {
            // one picture alone: brightness for yellow (why blue is needed), blue for black (what blue costs it)
            const yellow = look.dark[2] === 0 && look.dark[0] === 255;
            const useful = reader === 'the scanner' || (reader === 'brightness only' && yellow)
                || (reader === 'blue only' && look === NOISE.LOOKS.black);
            if (useful)
            {
                console.log('   ' + (name + ', ' + reader).padEnd(44) + ' ' + run(look, channels));
            }
        }
    }
}

const what = process.argv[2] || 'near';
if (what === 'pairs')
{
    // the page's table: each pair, what the eye gets, and five seats for the phone (6 runs each)
    const NEAR = { lumaNoise: 24, chromaNoise: 12 };
    const DIM = { lumaNoise: 48, chromaNoise: 24 };
    const LIT = { lumaNoise: 16, chromaNoise: 8 };
    const DARK = { lumaNoise: 16, chromaNoise: 8, overExpose: 4 };
    const DARK_NOISY = { lumaNoise: 32, chromaNoise: 16, overExpose: 4 };
    const scanner = [CHANNELS.LUMA, CHANNELS.BLUE, CHANNELS.BLUE_INVERTED];
    const only = process.argv.slice(3).filter((a) => /^[A-Z]$/.test(a));
    console.log('the back of the room: a ' + (FAR.H === 1080 ? '1080p' : '720p') + ' camera');
    for (const [name, look] of PAIRS.filter(([n]) => only.length === 0 || only.includes(n[0])))
    {
        const d = luminance(look.dark);
        const l = luminance(look.light);
        const blue = Math.abs(toLight(look.light[2]) - toLight(look.dark[2]));
        console.log(name + ' · brightness step ' + (100 * Math.abs(l - d)).toFixed(1) + '% · colour (blue) jump '
            + (100 * blue).toFixed(0) + '% of yellow on white · the screen sends ' + (50 * (d + l)).toFixed(0) + '% of white\'s light');
        console.log('   near                          ' + summary(seeds(6).map((s) => nearRun(s, look, scanner, NEAR, 0))));
        console.log('   near, dim room, shaking hand  ' + summary(seeds(6, 101).map((s) => nearRun(s, look, scanner, DIM, 0.3))));
        console.log('   back of the room (15%)        ' + summary(seeds(6).map((s) => farRun(0.15, s, look, scanner, LIT, 1.2))));
        console.log('   back, dark room (over-exposed) ' + summary(seeds(6).map((s) => farRun(0.15, s, look, scanner, DARK, 1.2))));
        console.log('   back, dark room, noisy camera ' + summary(seeds(6).map((s) => farRun(0.15, s, look, scanner, DARK_NOISY, 1.2))));
    }
}
else if (what === 'eyes')
{
    // WCAG 2.3.1: a "general flash" is a change of 10% or more of the brightest white,
    // where the darker of the two is below 0.80 (relative luminance)
    for (const [name, look] of LOOKS)
    {
        const d = luminance(look.dark);
        const l = luminance(look.light);
        const flash = Math.abs(l - d) >= 0.1 && Math.min(l, d) < 0.8;
        console.log(name.padEnd(36) + ' dark ' + d.toFixed(3) + '  light ' + l.toFixed(3) + '  step ' + (100 * Math.abs(l - d)).toFixed(1)
            + '%  a flash by WCAG 2.3.1: ' + (flash ? 'yes' : 'no'));
    }
}
else if (what === 'near')
{
    const cases = [['a steady hand', { lumaNoise: 24, chromaNoise: 12 }, 0], ['a shaking hand', { lumaNoise: 24, chromaNoise: 12 }, 0.3],
        ['a shaking hand, a noisy camera (x2, a dim room)', { lumaNoise: 48, chromaNoise: 24 }, 0.3]];
    for (const [label, cam, shake] of cases)
    {
        block('NEAR · ' + label + ' (read within ' + NEAR_SECONDS + ' s)',
            (look, channels) => summary(seeds(NEAR_RUNS, shake ? 101 : 1).map((s) => nearRun(s, look, channels, cam, shake))));
    }
}
else
{
    const frac = Number(process.argv[3] || 0.15);
    const cases = [['a lit room', { lumaNoise: 16, chromaNoise: 8 }],
        ['a dark room: the phone over-exposes the screen x4', { lumaNoise: 16, chromaNoise: 8, overExpose: 4 }],
        ['a dark room, over-exposed x4, a noisy camera (x2)', { lumaNoise: 32, chromaNoise: 16, overExpose: 4 }]];
    for (const [label, cam] of cases)
    {
        block('FAR · the code is ' + Math.round(frac * 100) + '% of the picture · ' + label + ' (read within ' + FAR_SECONDS + ' s)',
            (look, channels) => summary(seeds(FAR_RUNS).map((s) => farRun(frac, s, look, channels, cam, 1.2))));
    }
}
