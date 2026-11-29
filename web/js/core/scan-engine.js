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
// Blue codes (decision 53, 29 Nov evening): the gentle code is now blue squares on a softer blue
// (Maor's pick by eye; blue, and reading it "the other way around", are a friend's idea). Blue is
// bright in blue minus brightness, so it is read in that picture turned around, brightness minus
// blue (CHANNELS.BLUE_INVERTED), where blue is dark like black. It too is half the size and made
// only when the camera sees strong blue. The yellow code is still read, so a board that still
// shows yellow (an old page) is read as well.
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
// The still frame (decision 54, Maor's idea, 29 Nov evening): his phone read the gentle code only
// very close, and "a human moves too much for it". The board now draws a black ring around the
// code that never flickers. When the engine sees it in 3 pictures in a row (a random dark blob of
// the flicker does not stay), it straightens the inside of the ring onto a fixed square
// (core/frame.js) and keeps a second set of change maps there, with no lining up: the pictures
// lie on the same squares however the hand moves or turns. The frame also shows where the code
// is from the first pictures, so the scanner zooms in at once, and the straightened maps are kept
// across the zoom. A board without the frame (an old page) is read the old way.
//
// Messages: { rgba, gen, reset, decode } in; for a decode request the answer is
// { gen, ready, box, text, view, channel, framed }.

import { ChangeMap, NOISE } from './noisyqr.js';
import { FRAME, findFrame, straighten } from './frame.js';

/** The pictures, how the first is chosen, and when another one is tried. */
export const CHANNELS = Object.freeze({
    LUMA: 'luma',               // brightness: (299 R + 587 G + 114 B) / 1000
    BLUE: 'blue',               // blue minus brightness (+ BLUE_ZERO): yellow is dark here, like black
    BLUE_INVERTED: 'blue-inverted', // the other way around, brightness minus blue (+ BLUE_ZERO): blue is dark here
    BLUE_ZERO: 230,             // where a grey pixel lands in both colour pictures (yellow, or blue, lands far below)
    BLUE_SCALE: 2,              // the colour pictures are half the size: one pixel per 2x2 block
    PREFER: 0.5,                // first choice: a colour picture when its code flickers at least half as strongly
    SWITCH_AFTER: 3,            // failed reads in a row, then the next picture
    COLOUR_GAP: 90,             // "strong yellow": blue this far below brightness (yellow: about 226);
                                // "strong blue": this far above (pure blue: about 170, the soft blue ground: about 115)
    COLOUR_PART: 0.002,         // a colour picture starts when 0.2% of the looked-at pixels have its colour
                                // (a code at the back of the room is a few % of the picture)
    COLOUR_STEP: 7              // look at every 7th pixel of every 7th row (cheap)
});

/** Turns camera frames into change maps and reads the code from them. */
export class ScanEngine
{
    /**
     * Creates the engine.
     * @param {number} side - frames are side x side pixels
     * @param {function(Uint8ClampedArray, number, number):(string|null)} read - QR reader (RGBA in, text out)
     * @param {string[]} [channels] - the pictures to look at, in the order preferred on a tie
     *        (all three by default; fewer only for measurements)
     * @param {boolean} [useFrame] - look for the still frame around the code (false only for measurements)
     */
    constructor(side, read, channels = [CHANNELS.LUMA, CHANNELS.BLUE, CHANNELS.BLUE_INVERTED], useFrame = true)
    {
        this.side = side;
        this.read = read;
        this.useFrame = useFrame;
        this.plain = new Pictures(side, channels, true);            // the camera picture, lined up by shifting
        this.framed = new Pictures(FRAME.CANON, channels, false);   // the inside of the frame, straightened
        this.ring = null;           // the frame in the last picture that showed it (once steady)
        this.lost = 0;              // pictures in a row without the frame
        this.last = null;           // the frame found in the last picture (steady or not)
        this.streak = 0;            // pictures in a row in which it was found in about the same place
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
            // a new part of the camera picture. The straightened pictures do not depend on it,
            // so they are kept while the frame is still seen (a zoom costs no time). But the
            // frame's box was in the old part's pixels: it counts again only once the frame is
            // found in the new part (an old box made the scanner zoom again and again, into the
            // middle of the code, where the frame was out of the picture)
            this.plain.reset();
            this.ring = null;
            this.last = null;
            this.streak = 0;
        }
        const ring = this.useFrame ? findFrame(toGrey(msg.rgba), this.side) : null;
        this.streak = ring !== null && this.last !== null && similar(ring.box, this.last.box) ? this.streak + 1 : (ring !== null ? 1 : 0);
        this.last = ring;
        if (ring !== null && this.streak >= STEADY_FRAMES)
        {
            this.ring = ring;
            this.lost = 0;
            this.framed.push(straighten(msg.rgba, this.side, ring.corners));
        }
        else
        {
            this.lost++;
            if (this.lost > LOST_FRAMES)
            {
                this.ring = null;
                this.framed.reset();
            }
            this.plain.push(msg.rgba);
        }
        if (!msg.decode)
        {
            return null;
        }
        if (this.ring !== null && this.lost <= LOST_FRAMES)
        {
            // the frame shows where the code is at once: the scanner can zoom in on it now
            const r = this.framed.decode(this.read);
            const view = r.bw === null ? null : toRgba(enlarge(r.bw, FRAME.CANON, this.side));
            return { gen: msg.gen, ready: true, box: this.ring.box, text: r.text, view: view, channel: r.channel, framed: true };
        }
        const r = this.plain.decode(this.read);
        if (!r.ready)
        {
            return { gen: msg.gen, ready: false };
        }
        if (r.box === null)
        {
            return { gen: msg.gen, ready: true, box: null, text: null, view: null, channel: null };
        }
        // the scanner shows the map and moves its box in full-size pixels
        const view = toRgba(r.scale === 1 ? r.bw : enlarge(r.bw, r.side, this.side));
        return { gen: msg.gen, ready: true, box: scaleBox(r.box, r.scale), text: r.text, view: view, channel: r.channel };
    }
}

/** Pictures in a row without the frame before the straightened pictures are forgotten (0.5 s). */
const LOST_FRAMES = 15;
/** The frame counts once it is found in this many pictures in a row, in about the same place. */
const STEADY_FRAMES = 3;

/**
 * Two boxes of the frame in pictures one after the other: about the same place and size
 * (a hand moves little in 33 ms; a random blob of the flicker does not stay).
 * @param {{cx:number, cy:number, size:number}} a - one box
 * @param {{cx:number, cy:number, size:number}} b - the other
 * @returns {boolean} true when they match
 */
function similar(a, b)
{
    const size = Math.max(a.size, b.size);
    return Math.abs(a.size - b.size) <= 0.2 * size && Math.hypot(a.cx - b.cx, a.cy - b.cy) <= 0.2 * size;
}

/**
 * The change maps of one kind of picture (the camera picture, or the straightened inside of the
 * frame): brightness, and the colour pictures once their colour is seen; which one is read.
 */
class Pictures
{
    /**
     * @param {number} side - pictures are side x side pixels
     * @param {string[]} channels - the pictures, in the order preferred on a tie
     * @param {boolean} align - line each picture up with the last one (the camera picture)
     */
    constructor(side, channels, align)
    {
        this.side = side;
        this.maps = channels.map((name) =>
        {
            // the colour pictures of the camera picture are half the size (phones send colour at half
            // the resolution, and the work matters); the inside of the frame is small anyway
            const scale = name === CHANNELS.LUMA || !align ? 1 : CHANNELS.BLUE_SCALE;
            const s = Math.floor(side / scale);
            return { name: name, scale: scale, side: s, map: new ChangeMap(s * s, NOISE.FRAMES, NOISE.BLUR_SIGMA / scale, align) };
        });
        this.colours = this.maps.filter((m) => m.name !== CHANNELS.LUMA).map((m) => m.name);
        this.reset();
    }

    /** Forgets everything. */
    reset()
    {
        this.current = null;        // the picture being read now (null = choose again)
        this.misses = 0;            // its failed reads in a row
        this.seen = new Set();      // the colour pictures being made (their colour was seen)
        for (const m of this.maps)
        {
            m.map.reset();
        }
    }

    /**
     * Adds one picture.
     * @param {Uint8ClampedArray} rgba - side x side x 4
     */
    push(rgba)
    {
        // a colour picture only once its colour was seen (black and white: one picture)
        if (this.maps.length > 1 && this.seen.size < this.colours.length)
        {
            for (const name of seesColours(rgba, this.side))
            {
                if (this.colours.includes(name))
                {
                    this.seen.add(name);
                }
            }
        }
        const active = this.active();
        const planes = toPlanes(rgba, active.map((m) => m.name), this.side, this.maps.some((m) => m.scale > 1) ? CHANNELS.BLUE_SCALE : 1);
        for (const m of active)
        {
            m.map.push(planes[m.name]);
        }
    }

    /** @returns {object[]} the maps being made now */
    active()
    {
        return this.maps.filter((m) => m.name === CHANNELS.LUMA || this.seen.has(m.name) || this.maps.length === 1);
    }

    /**
     * Finds the code and tries to read it.
     * @param {function(Uint8ClampedArray, number, number):(string|null)} read - QR reader
     * @returns {{ready:boolean, box:object|null, bw:Uint8ClampedArray|null, text:string|null, channel:string|null, scale:number, side:number}} what was found
     */
    decode(read)
    {
        const none = { ready: false, box: null, bw: null, text: null, channel: null, scale: 1, side: this.side };
        const full = this.active().filter((m) => m.map.count() >= NOISE.FRAMES);
        if (full.length === 0)
        {
            return none;
        }
        const found = codes(full.filter((m) => m.map.hasSignal()));
        if (found.length === 0)
        {
            return { ...none, ready: true };
        }
        let best = found.find((f) => f.name === this.current);
        if (best === undefined)
        {
            best = strongest(found);
            this.current = best.name;
            this.misses = 0;
        }
        const bw = best.map.image(best.side, best.box, best.range);
        const text = read(toRgba(bw), best.side, best.side);
        if (text === null)
        {
            this.missed(found, best);
        }
        return { ready: true, box: best.box, bw: bw, text: text, channel: best.name, scale: best.scale, side: best.side };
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
 * Which colours the camera sees strongly (a gentle code): a sparse look at the frame.
 * @param {Uint8ClampedArray} rgba - 4 values per pixel, side x side
 * @param {number} side - pixels per side
 * @returns {string[]} the colour pictures to make: CHANNELS.BLUE for strong yellow,
 *          CHANNELS.BLUE_INVERTED for strong blue (each when at least COLOUR_PART of the looked-at pixels have it)
 */
function seesColours(rgba, side)
{
    let yellow = 0;
    let blue = 0;
    let looked = 0;
    for (let y = 0; y < side; y += CHANNELS.COLOUR_STEP)
    {
        for (let x = 0; x < side; x += CHANNELS.COLOUR_STEP)
        {
            const i = (y * side + x) * 4;
            const luma = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
            looked++;
            if (luma - rgba[i + 2] >= CHANNELS.COLOUR_GAP)
            {
                yellow++;
            }
            else if (rgba[i + 2] - luma >= CHANNELS.COLOUR_GAP)
            {
                blue++;
            }
        }
    }
    const seen = [];
    if (yellow >= CHANNELS.COLOUR_PART * looked)
    {
        seen.push(CHANNELS.BLUE);
    }
    if (blue >= CHANNELS.COLOUR_PART * looked)
    {
        seen.push(CHANNELS.BLUE_INVERTED);
    }
    return seen;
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
 * The first choice: brightness, unless the strongest colour picture finds the code flickering
 * at least PREFER times as strongly. Grey has no colour, so a black-and-white code is weak in
 * the colour pictures; a yellow code is strong in the blue one, a blue code in the other.
 * @param {{name:string, strength:number}[]} found - from codes(), at least one
 * @returns {object} one of them
 */
function strongest(found)
{
    const luma = found.find((f) => f.name === CHANNELS.LUMA);
    let colour = null;
    for (const f of found)
    {
        if (f.name !== CHANNELS.LUMA && (colour === null || f.strength > colour.strength))
        {
            colour = f;
        }
    }
    if (luma === undefined)
    {
        return colour;
    }
    return colour !== null && colour.strength >= CHANNELS.PREFER * luma.strength ? colour : luma;
}

/**
 * RGBA camera pixels to the pictures the engine looks at.
 * @param {Uint8ClampedArray} rgba - 4 values per pixel, side x side
 * @param {string[]} names - which pictures (CHANNELS.LUMA, CHANNELS.BLUE, CHANNELS.BLUE_INVERTED)
 * @param {number} side - pixels per side
 * @param {number} [k] - the colour pictures are k times smaller (CHANNELS.BLUE_SCALE for the camera picture)
 * @returns {Object<string, Uint8ClampedArray>} brightness (side x side) and the colour pictures
 */
export function toPlanes(rgba, names, side, k = CHANNELS.BLUE_SCALE)
{
    const out = {};
    const luma = toGrey(rgba);
    if (names.includes(CHANNELS.LUMA))
    {
        out[CHANNELS.LUMA] = luma;
    }
    const wantBlue = names.includes(CHANNELS.BLUE);
    const wantInverted = names.includes(CHANNELS.BLUE_INVERTED);
    if (wantBlue || wantInverted)
    {
        // blue minus brightness, over a k x k block: what all three colours share (noise, the
        // room's light) cancels, and the pixels' noise averages out
        const half = Math.floor(side / k);
        const blue = wantBlue ? new Uint8ClampedArray(half * half) : null;
        const inverted = wantInverted ? new Uint8ClampedArray(half * half) : null;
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
                const d = sum / (k * k);
                if (blue !== null)
                {
                    blue[y * half + x] = d + CHANNELS.BLUE_ZERO;            // yellow: dark
                }
                if (inverted !== null)
                {
                    inverted[y * half + x] = CHANNELS.BLUE_ZERO - d;        // blue: dark
                }
            }
        }
        if (blue !== null)
        {
            out[CHANNELS.BLUE] = blue;
        }
        if (inverted !== null)
        {
            out[CHANNELS.BLUE_INVERTED] = inverted;
        }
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
