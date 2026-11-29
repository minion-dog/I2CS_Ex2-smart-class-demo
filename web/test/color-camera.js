// =====================================================================
//  color-camera.js - a simulated phone camera that sees colour (a test helper)
// =====================================================================
// The grey camera of noisyqr.test.js is enough for a white-and-black code. For the yellow
// code (decision 51) what matters is how a phone treats colour, so this camera:
//   * adds up light in linear units, as light does: the screen's light, plus the
//     projector's own black and the room's light that fall on the screen;
//   * can over-expose: a phone pointed at a bright screen in a dark room exposes for the
//     room, and the screen's white clips to 255 - a light grey with it, while a colour
//     with no blue at all keeps its blue dark;
//   * codes its picture with a gamma, like every camera;
//   * keeps colour at half the resolution in each direction (YUV 4:2:0, the format in
//     which phones send video to the browser), so a small coloured square loses its colour
//     before it loses its brightness;
//   * adds noise: to brightness per pixel, to colour per 2x2 block;
//   * can draw the still frame around the code (decision 54) and turn the board (a turning hand).
// What it does not know: how a real projector shows yellow, and a phone's own colour
// processing (some phones wash out colours near white). Real phones decide.
//
// Pure logic, no DOM: used by web/test/noisyqr.test.js and tools/flicker_measure.mjs.

import { NOISE } from '../js/core/noisyqr.js';

/** The camera's settings. */
export const CAMERA = Object.freeze({
    EXPOSURE_MS: 16,            // one frame sees the phase at t and at t + 16 ms (as the grey camera)
    AMBIENT: 0.03,              // the projector's black and the room's light on the screen (white = 1)
    ROOM: 0.05,                 // the room around the screen
    WHITE_AT: 0.85,             // normal exposure: the screen's white fills 85% of the camera's range
    GAMMA: 1 / 2.2
});

/**
 * A screen colour (0..255, as the page draws it) as light (0..1, linear).
 * @param {number} v - sRGB value
 * @returns {number} linear light
 */
export function toLight(v)
{
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Relative luminance of a screen colour (what the eye calls brightness; WCAG uses it for flashes).
 * @param {number[]} rgb - [r, g, b] 0..255
 * @returns {number} 0 (black) .. 1 (white)
 */
export function luminance(rgb)
{
    return 0.2126 * toLight(rgb[0]) + 0.7152 * toLight(rgb[1]) + 0.0722 * toLight(rgb[2]);
}

/**
 * Creates a camera.
 * @param {{overExpose?:number, lumaNoise?:number, chromaNoise?:number, ambient?:number}} opts -
 *        overExpose: 1 = normal, 4 = the screen gets four times too much light;
 *        lumaNoise / chromaNoise: the width of the noise, in grey levels
 * @param {function():number} rng - random numbers 0..1 (seeded, so runs repeat)
 * @returns {{shoot:function}} the camera
 */
export function colourCamera(opts, rng)
{
    const over = opts.overExpose || 1;
    const lumaNoise = opts.lumaNoise === undefined ? 16 : opts.lumaNoise;
    const chromaNoise = opts.chromaNoise === undefined ? 8 : opts.chromaNoise;
    const ambient = opts.ambient === undefined ? CAMERA.AMBIENT : opts.ambient;
    const gain = CAMERA.WHITE_AT * over / (1 + ambient);

    /**
     * The camera's YCbCr for a light (per colour, linear, before exposure).
     * @param {number[]} light - [r, g, b] linear
     * @returns {number[]} [Y, Cb, Cr] 0..255
     */
    function code(light)
    {
        const [r, g, b] = light.map((l) => 255 * Math.pow(Math.min(1, gain * l), CAMERA.GAMMA));
        return [0.299 * r + 0.587 * g + 0.114 * b, 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, 128 + 0.5 * r - 0.418688 * g - 0.081312 * b];
    }

    /**
     * Films one frame: what the scanner gets, an RGBA square of side x side pixels.
     * @param {{plan:object, look:{dark:number[], light:number[]}, box:{x:number, y:number, s:number}, frame?:boolean, angle?:number}} scene -
     *        the code, its colours, where it is in the camera picture (camera pixels); frame: the
     *        board draws the still frame around it; angle: the board is turned by this much (radians)
     * @param {number} t - time in ms
     * @param {{x:number, y:number, s:number}} crop - the part of the camera picture the scanner analyses
     * @param {{x:number, y:number}} shake - how far the scene moved on the sensor (the hand)
     * @param {number} side - the analysed square, in pixels
     * @returns {Uint8ClampedArray} RGBA, side * side * 4
     */
    function shoot(scene, t, crop, shake, side)
    {
        const plan = scene.plan;
        const n = plan.total;
        const a = plan.frame(Math.floor(t / NOISE.PHASE_MS));
        const b = plan.frame(Math.floor((t + CAMERA.EXPOSURE_MS) / NOISE.PHASE_MS));
        const dark = scene.look.dark.map(toLight);
        const light = scene.look.light.map(toLight);
        // a square is light in both phases (0), in one (1), or dark in both (2); 3 = the room; 4 = the frame's
        // black ring; 5 = the frame's white margins
        const tone = [0, 1, 2].map((k) => code([0, 1, 2].map((c) => ((2 - k) * light[c] + k * dark[c]) / 2 + ambient)));
        tone.push(code([CAMERA.ROOM, CAMERA.ROOM, CAMERA.ROOM]));
        tone.push(code([ambient, ambient, ambient]));
        tone.push(code([1 + ambient, 1 + ambient, 1 + ambient]));
        const f = NOISE.FRAME;
        const ringIn = f.GAP;                          // the ring, in squares outside the code: GAP .. GAP + RING
        const ringOut = f.GAP + f.RING;
        const edge = f.GAP + f.RING + f.MARGIN;
        const turn = scene.angle || 0;
        const cosA = Math.cos(-turn);
        const sinA = Math.sin(-turn);
        const mx = scene.box.x + scene.box.s / 2;
        const my = scene.box.y + scene.box.s / 2;
        // the camera pixels under the crop, starting on an even pixel (the 2x2 colour blocks)
        const x0 = Math.floor(crop.x / 2) * 2;
        const y0 = Math.floor(crop.y / 2) * 2;
        const w = Math.ceil((crop.x + crop.s - x0 + 2) / 2) * 2;
        const h = Math.ceil((crop.y + crop.s - y0 + 2) / 2) * 2;
        const kind = new Uint8Array(w * h);
        for (let py = 0; py < h; py++)
        {
            for (let px = 0; px < w; px++)
            {
                // the camera pixel, turned back onto the board
                const dx = x0 + px + 0.5 + shake.x - mx;
                const dy = y0 + py + 0.5 + shake.y - my;
                const sx = mx + dx * cosA - dy * sinA;
                const sy = my + dx * sinA + dy * cosA;
                const r = Math.floor((sy - scene.box.y) / scene.box.s * n);
                const c = Math.floor((sx - scene.box.x) / scene.box.s * n);
                let k = 3;
                if (r >= 0 && r < n && c >= 0 && c < n)
                {
                    k = a[r * n + c] + b[r * n + c];
                }
                else if (scene.frame && r >= -edge && r < n + edge && c >= -edge && c < n + edge)
                {
                    // squares outside the code: the ring is black, the margins white
                    const out = Math.max(-r, r - n + 1, -c, c - n + 1);
                    k = out > ringIn && out <= ringOut ? 4 : 5;
                }
                kind[py * w + px] = k;
            }
        }
        const rgb = new Uint8ClampedArray(w * h * 3);
        for (let by = 0; by < h; by += 2)
        {
            for (let bx = 0; bx < w; bx += 2)
            {
                const px = [by * w + bx, by * w + bx + 1, (by + 1) * w + bx, (by + 1) * w + bx + 1];
                let cb = 0;
                let cr = 0;
                for (const i of px)
                {
                    cb += tone[kind[i]][1] / 4;
                    cr += tone[kind[i]][2] / 4;
                }
                cb += (rng() - 0.5) * chromaNoise - 128;
                cr += (rng() - 0.5) * chromaNoise - 128;
                for (const i of px)
                {
                    const y = tone[kind[i]][0] + (rng() - 0.5) * lumaNoise;
                    rgb[i * 3] = y + 1.402 * cr;
                    rgb[i * 3 + 1] = y - 0.344136 * cb - 0.714136 * cr;
                    rgb[i * 3 + 2] = y + 1.772 * cb;
                }
            }
        }
        // the scanner's square: 4 points per analysed pixel, each the nearest camera pixel
        const out = new Uint8ClampedArray(side * side * 4);
        const per = crop.s / side;
        for (let y = 0; y < side; y++)
        {
            for (let x = 0; x < side; x++)
            {
                let sr = 0;
                let sg = 0;
                let sb = 0;
                for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]])
                {
                    const cx = Math.min(w - 1, Math.max(0, Math.floor(crop.x + (x + sx) * per - x0)));
                    const cy = Math.min(h - 1, Math.max(0, Math.floor(crop.y + (y + sy) * per - y0)));
                    const i = (cy * w + cx) * 3;
                    sr += rgb[i];
                    sg += rgb[i + 1];
                    sb += rgb[i + 2];
                }
                const o = (y * side + x) * 4;
                out[o] = sr / 4;
                out[o + 1] = sg / 4;
                out[o + 2] = sb / 4;
                out[o + 3] = 255;
            }
        }
        return out;
    }

    return { shoot: shoot };
}
