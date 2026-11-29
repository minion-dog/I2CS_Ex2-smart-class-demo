// =====================================================================
//  scan-engine.js - the scanner's heavy work, away from the screen
// =====================================================================
// A real-phone test (25 Nov 2026) found the code but the camera preview was
// slow and jumpy: every few frames the phone built the black-and-white map
// and ran the QR reader on the page's own thread, so the preview stopped
// for a moment each time. This module does that work; the scanner runs it in
// a Web Worker (a second thread), so the preview stays smooth. When a phone
// has no workers it runs right here, as before.
//
// Two pictures of every frame (decision 51, 29 Nov 2026): the BRIGHTNESS of the camera
// picture, and its BLUE colour alone. The board shows the code in black and white, or,
// with the lecturer's gentle switch, in yellow on pale yellow. The two yellows are equally
// bright, so in brightness the gentle code hardly flickers; but yellow has no blue, so in
// the blue colour it is as dark as black: there the scanner reads yellow as black (Maor's
// idea). The engine keeps a change map of each picture and reads the code from the one in
// which it flickers much more strongly; on a near tie, brightness (it is sharper: phones
// send colour at half the resolution, and it has less noise). Nothing tells the scanner
// which colour the board shows, so a lecturer can switch while students scan.
//
// Messages: { rgba, gen, reset, decode } in; for a decode request the answer is
// { gen, ready, box, text, view, channel }.

import { ChangeMap, NOISE } from './noisyqr.js';

/** The two pictures, and how much more the blue one must flicker to be chosen. */
export const CHANNELS = Object.freeze({
    LUMA: 'luma',               // brightness: (299 R + 587 G + 114 B) / 1000
    BLUE: 'blue',               // the blue colour alone: yellow is dark here, like black
    PREFER: 1.5                 // blue is read only when its code flickers 1.5 x as strongly
});

/** Turns camera frames into change maps and reads the code from them. */
export class ScanEngine
{
    /**
     * Creates the engine.
     * @param {number} side - frames are side x side pixels
     * @param {function(Uint8ClampedArray, number, number):(string|null)} read - QR reader (RGBA in, text out)
     * @param {string[]} [channels] - the pictures to look at, in the order preferred on a tie
     *        (both by default; one only for measurements)
     */
    constructor(side, read, channels = [CHANNELS.LUMA, CHANNELS.BLUE])
    {
        this.side = side;
        this.read = read;
        this.maps = channels.map((name) => ({ name: name, map: new ChangeMap(side * side, NOISE.FRAMES) }));
    }

    /**
     * Adds one frame; for a decode request also finds the code and tries to read it.
     * @param {{rgba:Uint8ClampedArray, gen:number, reset:boolean, decode:boolean}} msg - one camera frame (RGBA)
     * @returns {object|null} the answer to a decode request, else null
     */
    handle(msg)
    {
        const planes = toPlanes(msg.rgba, this.maps.map((m) => m.name));
        for (const m of this.maps)
        {
            if (msg.reset)
            {
                m.map.reset();
            }
            m.map.push(planes[m.name]);
        }
        if (!msg.decode)
        {
            return null;
        }
        const full = this.maps.filter((m) => m.map.count() >= NOISE.FRAMES);
        if (full.length === 0)
        {
            return { gen: msg.gen, ready: false };
        }
        const best = choose(full.filter((m) => m.map.hasSignal()), this.side);
        if (best === null)
        {
            return { gen: msg.gen, ready: true, box: null, text: null, view: null, channel: null };
        }
        const bw = best.map.image(this.side, best.box, best.range);
        const view = new Uint8ClampedArray(bw.length * 4);
        for (let i = 0; i < bw.length; i++)
        {
            view[i * 4] = bw[i];
            view[i * 4 + 1] = bw[i];
            view[i * 4 + 2] = bw[i];
            view[i * 4 + 3] = 255;
        }
        return { gen: msg.gen, ready: true, box: best.box, text: this.read(view, this.side, this.side), view: view, channel: best.name };
    }
}

/**
 * Chooses the picture to read: the first one (brightness) unless a later one finds the
 * code flickering PREFER times as strongly. A picture in which no code is found is skipped.
 * @param {{name:string, map:ChangeMap}[]} maps - the pictures with a signal, preferred first
 * @param {number} side - pixels per side
 * @returns {{name:string, map:ChangeMap, box:object, range:object}|null} the choice, or null when no picture shows a code
 */
function choose(maps, side)
{
    let best = null;
    for (const m of maps)
    {
        const box = m.map.activeBox();
        if (box === null)
        {
            continue;
        }
        const range = m.map.spread(side, box);
        const strength = range.hi - range.lo;
        if (best === null || strength > CHANNELS.PREFER * best.strength)
        {
            best = { name: m.name, map: m.map, box: box, range: range, strength: strength };
        }
    }
    return best;
}

/**
 * RGBA camera pixels to the pictures the engine looks at.
 * @param {Uint8ClampedArray} rgba - 4 values per pixel
 * @param {string[]} names - which pictures (CHANNELS.LUMA, CHANNELS.BLUE)
 * @returns {Object<string, Uint8ClampedArray>} one value per pixel, per picture
 */
export function toPlanes(rgba, names)
{
    const out = {};
    if (names.includes(CHANNELS.LUMA))
    {
        out[CHANNELS.LUMA] = toGrey(rgba);
    }
    if (names.includes(CHANNELS.BLUE))
    {
        const blue = new Uint8ClampedArray(rgba.length / 4);
        for (let i = 0; i < blue.length; i++)
        {
            blue[i] = rgba[i * 4 + 2];
        }
        out[CHANNELS.BLUE] = blue;
    }
    return out;
}

/**
 * RGBA camera pixels to grey (integer luma: (299 R + 587 G + 114 B) / 1000).
 * @param {Uint8ClampedArray} rgba - 4 values per pixel
 * @returns {Uint8ClampedArray} one value per pixel
 */
export function toGrey(rgba)
{
    const grey = new Uint8ClampedArray(rgba.length / 4);
    for (let i = 0; i < grey.length; i++)
    {
        grey[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
    }
    return grey;
}
