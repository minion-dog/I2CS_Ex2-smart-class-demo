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
// picture, and its BLUE: how much bluer each pixel is than its brightness (blue minus
// brightness, the camera's own blue-difference colour). The board shows the code in black
// and white, or, with the lecturer's gentle switch, in yellow on pale yellow. The two yellows
// are equally bright, so in brightness the gentle code hardly flickers; but yellow has no
// blue, so in the blue picture it is as dark as black: there the scanner reads yellow as black
// (Maor's idea). Blue minus brightness, not blue alone: noise and changes of brightness (the
// hand, the room's lights) are the same in all three colours, so they cancel.
//
// The blue picture is half the size of the brightness one (each of its pixels is a 2x2 block):
// phones send colour at half the resolution anyway, so nothing is lost, the four pixels' noise
// averages out, and it costs the phone a quarter of the work (Maor's test: with two full-size
// pictures every frame took almost three times the work, and a phone that cannot keep up
// reads late).
//
// The blue picture is made only when the camera sees strong yellow (a sparse look at every
// frame): for the black-and-white code the scanner does exactly the work of 25 Nov (Maor: "it
// got slower in the black and white too").
//
// Which picture: first blue when the code flickers there at least half as strongly as in
// brightness (a black-and-white code hardly shows in the blue picture: grey has no colour),
// else brightness (it is sharper: phones send colour at half the resolution). Then, when the chosen
// picture fails to read SWITCH_AFTER times in a row, the other one. WHY (Maor's test on a real
// phone, 29 Nov): the bright screen against a darker wall makes an edge, and a shaking hand
// makes that edge "flicker" in brightness, so brightness looked stronger and was chosen again
// and again while the gentle code was in the blue picture; it was read only from the narrow
// distance where the screen's edges are out of the picture. Nothing tells the scanner which
// colour the board shows, so a lecturer can switch while students scan.
//
// Messages: { rgba, gen, reset, decode } in; for a decode request the answer is
// { gen, ready, box, text, view, channel }.

import { ChangeMap, NOISE } from './noisyqr.js';

/** The two pictures, how the first is chosen, and when the other one is tried. */
export const CHANNELS = Object.freeze({
    LUMA: 'luma',               // brightness: (299 R + 587 G + 114 B) / 1000
    BLUE: 'blue',               // blue minus brightness (+ BLUE_ZERO): yellow is dark here, like black
    BLUE_ZERO: 230,             // where a grey pixel lands in the blue picture (yellow lands near 0)
    BLUE_SCALE: 2,              // the blue picture is half the size: one pixel per 2x2 block
    PREFER: 0.5,                // first choice: blue when its code flickers at least half as strongly
    SWITCH_AFTER: 3,            // failed reads in a row, then the other picture
    YELLOW_GAP: 90,             // "strong yellow": blue at least this far below brightness (yellow: about 226)
    YELLOW_PART: 0.002,         // the blue picture starts when 0.2% of the looked-at pixels are strong yellow
                                // (a code at the back of the room is a few % of the picture)
    YELLOW_STEP: 7              // look at every 7th pixel of every 7th row (cheap)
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
        this.maps = channels.map((name) =>
        {
            const scale = name === CHANNELS.BLUE ? CHANNELS.BLUE_SCALE : 1;
            const s = Math.floor(side / scale);
            return { name: name, scale: scale, side: s, map: new ChangeMap(s * s, NOISE.FRAMES, NOISE.BLUR_SIGMA / scale) };
        });
        this.current = null;        // the picture being read now (null = choose again)
        this.misses = 0;            // its failed reads in a row
        this.colour = false;        // strong yellow was seen: the blue picture is being made
    }

    /**
     * Adds one frame; for a decode request also finds the code and tries to read it.
     * @param {{rgba:Uint8ClampedArray, gen:number, reset:boolean, decode:boolean}} msg - one camera frame (RGBA)
     * @returns {object|null} the answer to a decode request, else null
     */
    handle(msg)
    {
        if (msg.reset)
        {
            this.current = null;
            this.misses = 0;
            this.colour = false;
            for (const m of this.maps)
            {
                m.map.reset();
            }
        }
        // with two pictures, blue only once strong yellow was seen (black and white: one picture)
        if (!this.colour && this.maps.length > 1)
        {
            this.colour = seesYellow(msg.rgba, this.side);
        }
        const active = this.maps.filter((m) => m.name !== CHANNELS.BLUE || this.colour || this.maps.length === 1);
        const planes = toPlanes(msg.rgba, active.map((m) => m.name), this.side);
        for (const m of active)
        {
            m.map.push(planes[m.name]);
        }
        if (!msg.decode)
        {
            return null;
        }
        const full = active.filter((m) => m.map.count() >= NOISE.FRAMES);
        if (full.length === 0)
        {
            return { gen: msg.gen, ready: false };
        }
        const found = codes(full.filter((m) => m.map.hasSignal()));
        if (found.length === 0)
        {
            return { gen: msg.gen, ready: true, box: null, text: null, view: null, channel: null };
        }
        let best = found.find((f) => f.name === this.current);
        if (best === undefined)
        {
            best = strongest(found);
            this.current = best.name;
            this.misses = 0;
        }
        const bw = best.map.image(best.side, best.box, best.range);
        const text = this.read(toRgba(bw), best.side, best.side);
        if (text === null)
        {
            this.missed(found, best);
        }
        // the scanner shows the map and moves its box in full-size pixels
        const view = toRgba(best.scale === 1 ? bw : enlarge(bw, best.side, this.side));
        return { gen: msg.gen, ready: true, box: scaleBox(best.box, best.scale), text: text, view: view, channel: best.name };
    }

    /**
     * Counts a failed read of the chosen picture; after SWITCH_AFTER in a row, the next
     * picture that shows the code is read instead.
     * @param {{name:string}[]} found - the pictures that show a code, in preference order
     * @param {{name:string}} tried - the one that was read
     */
    missed(found, tried)
    {
        this.misses++;
        if (this.misses >= CHANNELS.SWITCH_AFTER && found.length > 1)
        {
            const i = found.findIndex((f) => f.name === tried.name);
            this.current = found[(i + 1) % found.length].name;
            this.misses = 0;
        }
    }
}

/**
 * Finds the code in each picture: its box, and how strongly it flickers there. A picture in
 * which no code is found is left out.
 * @param {{name:string, scale:number, side:number, map:ChangeMap}[]} maps - the pictures with a signal, preferred first
 * @returns {{name:string, scale:number, side:number, map:ChangeMap, box:object, range:object, strength:number}[]} in the same order
 */
function codes(maps)
{
    const found = [];
    for (const m of maps)
    {
        const box = m.map.activeBox();
        if (box === null)
        {
            continue;
        }
        const range = m.map.spread(m.side, box);
        found.push({ name: m.name, scale: m.scale, side: m.side, map: m.map, box: box, range: range, strength: range.hi - range.lo });
    }
    return found;
}

/**
 * Tells whether the camera sees strong yellow (the gentle code): a sparse look at the frame.
 * @param {Uint8ClampedArray} rgba - 4 values per pixel, side x side
 * @param {number} side - pixels per side
 * @returns {boolean} true when at least YELLOW_PART of the looked-at pixels are strong yellow
 */
function seesYellow(rgba, side)
{
    let seen = 0;
    let looked = 0;
    for (let y = 0; y < side; y += CHANNELS.YELLOW_STEP)
    {
        for (let x = 0; x < side; x += CHANNELS.YELLOW_STEP)
        {
            const i = (y * side + x) * 4;
            const luma = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
            looked++;
            if (luma - rgba[i + 2] >= CHANNELS.YELLOW_GAP)
            {
                seen++;
            }
        }
    }
    return seen >= CHANNELS.YELLOW_PART * looked;
}

/**
 * A black-and-white picture as RGBA, for the QR reader and the scanner's small view.
 * @param {Uint8ClampedArray} bw - one value per pixel
 * @returns {Uint8ClampedArray} 4 values per pixel
 */
function toRgba(bw)
{
    const out = new Uint8ClampedArray(bw.length * 4);
    for (let i = 0; i < bw.length; i++)
    {
        out[i * 4] = bw[i];
        out[i * 4 + 1] = bw[i];
        out[i * 4 + 2] = bw[i];
        out[i * 4 + 3] = 255;
    }
    return out;
}

/**
 * Enlarges a small square picture to the full size (each pixel becomes a block).
 * @param {Uint8ClampedArray} small - from - pixels per side
 * @param {number} from - its side
 * @param {number} to - the full side
 * @returns {Uint8ClampedArray} to x to pixels
 */
function enlarge(small, from, to)
{
    const out = new Uint8ClampedArray(to * to);
    for (let y = 0; y < to; y++)
    {
        const sy = Math.min(from - 1, Math.floor(y * from / to));
        for (let x = 0; x < to; x++)
        {
            out[y * to + x] = small[sy * from + Math.min(from - 1, Math.floor(x * from / to))];
        }
    }
    return out;
}

/**
 * A box of a smaller picture in full-size pixels.
 * @param {object} b - activeBox() of a picture
 * @param {number} scale - full-size pixels per pixel of that picture
 * @returns {object} the same box, full size
 */
function scaleBox(b, scale)
{
    if (scale === 1)
    {
        return b;
    }
    return { x0: b.x0 * scale, y0: b.y0 * scale, x1: b.x1 * scale, y1: b.y1 * scale, cx: b.cx * scale, cy: b.cy * scale, size: b.size * scale };
}

/**
 * The first choice: the first picture (brightness) unless a later one (blue) finds the code
 * flickering at least PREFER times as strongly. Grey has no colour, so a black-and-white code
 * is weak in the blue picture; a yellow code is strong there.
 * @param {{strength:number}[]} found - from codes(), at least one
 * @returns {object} one of them
 */
function strongest(found)
{
    let best = found[0];
    for (const f of found.slice(1))
    {
        if (f.strength >= CHANNELS.PREFER * best.strength)
        {
            best = f;
        }
    }
    return best;
}

/**
 * RGBA camera pixels to the pictures the engine looks at.
 * @param {Uint8ClampedArray} rgba - 4 values per pixel, side x side
 * @param {string[]} names - which pictures (CHANNELS.LUMA, CHANNELS.BLUE)
 * @param {number} side - pixels per side
 * @returns {Object<string, Uint8ClampedArray>} brightness (side x side) and blue (half the size)
 */
export function toPlanes(rgba, names, side)
{
    const out = {};
    const luma = toGrey(rgba);
    if (names.includes(CHANNELS.LUMA))
    {
        out[CHANNELS.LUMA] = luma;
    }
    if (names.includes(CHANNELS.BLUE))
    {
        // blue minus brightness, over a 2x2 block: what all three colours share (noise, the
        // room's light) cancels, and the four pixels' noise averages out
        const k = CHANNELS.BLUE_SCALE;
        const half = Math.floor(side / k);
        const blue = new Uint8ClampedArray(half * half);
        for (let y = 0; y < half; y++)
        {
            for (let x = 0; x < half; x++)
            {
                let sum = 0;
                for (let dy = 0; dy < k; dy++)
                {
                    for (let dx = 0; dx < k; dx++)
                    {
                        const i = (y * k + dy) * side + x * k + dx;
                        sum += rgba[i * 4 + 2] - luma[i];
                    }
                }
                blue[y * half + x] = sum / (k * k) + CHANNELS.BLUE_ZERO;
            }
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
