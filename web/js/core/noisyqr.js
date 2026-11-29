// =====================================================================
//  noisyqr.js - the "QR you can't photograph" (version 2: flicker code)
// =====================================================================
// WHY version 2: version 1 drew the QR with noise that cancels out when
// frames are averaged. Real phones take a photo by MERGING several frames
// (HDR, night mode), which is averaging, so photos could be read. Here
// the QR is hidden in HOW FAST each square changes, not in its colour:
//
//   * every square shows a random colour (black or white; with the gentle
//     switch yellow or white, see NOISE.LOOKS);
//   * a DARK square of the QR keeps its random colour for HOLD phases;
//   * a LIGHT square (and the quiet border) gets a new random colour
//     every phase.
//
// So any single frame is random dots, and the average of ANY number of
// frames is plain grey (each square is black half of the time). A photo -
// even a merged one - carries nothing. Our scanner measures, for every
// pixel, how much it CHANGES between consecutive camera frames: light
// squares change a lot, dark squares hardly change, and that "change map"
// IS the QR. Only a live video can do this.
//
// Pure logic, no DOM: the same file runs in the browser and in Node tests.

// ---------------------------------------------------------------------
//  CONSTANTS
// ---------------------------------------------------------------------

/** Tuning constants (checked with a simulation of a hand-held 30 fps camera). */
export const NOISE = Object.freeze({
    PHASE_MS: 33,              // a new phase every 33 ms (30 per second)
    HOLD: 8,                   // a dark square keeps its colour for 8 phases (~0.27 s)
    FRAMES: 25,                // camera frames in the change map (~0.8 s at 30 fps)
    BLUR_SIGMA: 1.5,           // smooths square edges in the change map (pixels, at 400 px)
    ERROR_CORRECTION: 'Q',     // QR error correction Q (25 %): with the short text the code is 25x25 squares
    QUIET_ZONE: 2,             // flickering border in squares (2 is enough for our readers; bigger squares)
    DARK: 0,
    LIGHT: 255,
    // The colours of the board, [red, green, blue]. "black" is the default. "yellow" is the
    // lecturer's gentle switch (decision 51, Maor's idea, 29 Nov 2026): yellow squares on a
    // pale yellow ground. The two are exactly as bright on a normal screen, so to the eye the
    // flicker is a soft colour shimmer, not a flash ("they almost blend in", Maor's pick of
    // five pairs). But yellow has no blue, so in the blue colour of the camera picture it is as
    // dark as black, and the scanner reads it there (core/scan-engine.js); the pale ground
    // keeps some blue, which a phone that over-exposes the screen turns white. Measured with
    // the colour camera (tools/flicker_measure.mjs pairs): read near and from the back, also
    // over-exposed; near in a dim room it is the slowest of the pairs. (First the switch was
    // grey 128: on real phones it was not read, and it still hurt. Then yellow on white: still
    // too strong to the eye.)
    // "blue" is the gentle switch since the evening of 29 Nov (decision 53): blue squares on a
    // softer blue ground, Maor's pick by eye of four blue pairs (a friend's idea: blue, read by
    // the scanner "the other way around"). The two are equally bright, and both dark: the screen
    // sends 7% of white's light. The scanner reads blue in brightness minus blue, where it is
    // dark like black. The softest blue pair: near in a dim room the slowest for the phone.
    // The still frame around the code (decision 54, Maor's idea): a margin, a black ring that
    // never flickers, a gap, then the code; in squares. The scanner finds the ring in every
    // picture and looks only inside it (core/frame.js).
    FRAME: Object.freeze({ MARGIN: 1, RING: 2, GAP: 1 }),
    LOOKS: Object.freeze({
        black: Object.freeze({ dark: Object.freeze([0, 0, 0]), light: Object.freeze([255, 255, 255]) }),
        yellow: Object.freeze({ dark: Object.freeze([255, 255, 0]), light: Object.freeze([255, 251, 160]) }),
        blue: Object.freeze({ dark: Object.freeze([0, 0, 255]), light: Object.freeze([46, 46, 210]) }),
        // the gentle switch since the night of 29 Nov (decision 55): black on a dark grey. Maor's
        // phone did not see the two blues apart (his video: one flat blue), so the gentle code
        // differs in brightness, which phones see best, but at the dark end, under the 10% of a
        // flash (WCAG 2.3.1). Grey 80 read well on Maor's phone and he asked for darker: grey 72,
        // a step of 6.5% of white; the screen sends 3% of white's light (decision 56)
        dark: Object.freeze({ dark: Object.freeze([0, 0, 0]), light: Object.freeze([72, 72, 72]) })
    }),
    // ?grey=NN on the lecturer's page tries another grey on real phones (decision 56); 88 is the
    // lightest grey whose step stays under the 10% of a flash (9.8%)
    GREY: Object.freeze({ MIN: 48, MAX: 88 }),
    // the board offers the strong code when the gentle one is not read (decision 57, an idea of
    // nitay12, a classmate): a minute after it went on the board, fewer than a third registered
    HELP: Object.freeze({ AFTER_MS: 60_000, SHARE: 1 / 3 })
});

/**
 * Whether the board should offer the strong (black and white) code: the gentle code has been on the
 * board for a minute and fewer than a third of the class registered (with no class list: nobody did).
 * The lecturer decides; nothing switches by itself.
 * @param {number|null} gentleSince - when the gentle code went on the board, ms (null: it is not on it)
 * @param {number} now - ms
 * @param {number} registeredCount - students registered in this lesson
 * @param {number} students - students on the class list (0: no list)
 * @returns {boolean} true to show the offer
 */
export function offerStrongCode(gentleSince, now, registeredCount, students)
{
    if (gentleSince === null || now - gentleSince < NOISE.HELP.AFTER_MS)
    {
        return false;
    }
    return students > 0 ? registeredCount < NOISE.HELP.SHARE * students : registeredCount === 0;
}

/**
 * Ten photos of the board joined into one, like a long exposure: each pixel is the average of
 * the photos (decision 60: the lecturer shows the class what a photo of the code gives).
 * @param {(Uint8ClampedArray|number[])[]} photos - RGBA pictures of one size
 * @returns {Uint8ClampedArray} the joined picture, RGBA (alpha 255)
 */
export function joinedPhoto(photos)
{
    const n = photos.length;
    const out = new Uint8ClampedArray(n > 0 ? photos[0].length : 0);
    for (let i = 0; i < out.length; i += 4)
    {
        for (let c = 0; c < 3; c++)
        {
            let sum = 0;
            for (const p of photos)
            {
                sum += p[i + c];
            }
            out[i + c] = Math.round(sum / n);
        }
        out[i + 3] = 255;
    }
    return out;
}

/**
 * A gentle look of black on a grey of the lecturer's choice, for trying greys on real phones
 * (?grey=NN on the lecturer's page). Outside NOISE.GREY the default dark look is used.
 * @param {number} grey - 0..255, the light squares' grey
 * @returns {{dark:number[], light:number[]}} the look
 */
export function greyLook(grey)
{
    if (!Number.isInteger(grey) || grey < NOISE.GREY.MIN || grey > NOISE.GREY.MAX)
    {
        return NOISE.LOOKS.dark;
    }
    return Object.freeze({ dark: Object.freeze([0, 0, 0]), light: Object.freeze([grey, grey, grey]) });
}

// ---------------------------------------------------------------------
//  BUILD THE MATRIX
// ---------------------------------------------------------------------

/**
 * Builds the QR module matrix for a text.
 * @param {object} qrcodeLib - the qrcode-generator library (injected so this file stays pure)
 * @param {string} text - what the QR holds
 * @returns {{size:number, dark:Uint8Array}} size = modules per side; dark[r*size+c] = 1 for dark
 */
export function matrixFromText(qrcodeLib, text)
{
    const qr = qrcodeLib(0, NOISE.ERROR_CORRECTION);
    // capitals/digits fit QR's alphanumeric mode: fewer, bigger squares
    qr.addData(text, /^[0-9A-Z $%*+\-./:]*$/.test(text) ? 'Alphanumeric' : 'Byte');
    qr.make();
    const size = qr.getModuleCount();
    const dark = new Uint8Array(size * size);
    for (let r = 0; r < size; r++)
    {
        for (let c = 0; c < size; c++)
        {
            dark[r * size + c] = qr.isDark(r, c) ? 1 : 0;
        }
    }
    return { size: size, dark: dark };
}

// ---------------------------------------------------------------------
//  THE SCREEN SIDE: WHAT EACH PHASE SHOWS
// ---------------------------------------------------------------------

/**
 * Decides the colour of every square in every phase, including the quiet border
 * (the border is "light", so it flickers fast and frames the code in the change map).
 */
export class FlickerSchedule
{
    /**
     * Builds the plan for one QR.
     * @param {{size:number, dark:Uint8Array}} matrix - the clean QR
     * @param {number} seed - random seed (a fresh one for every code)
     */
    constructor(matrix, seed)
    {
        this.size = matrix.size;
        this.total = matrix.size + 2 * NOISE.QUIET_ZONE;
        this.seed = seed >>> 0;
        this.slow = new Uint8Array(this.total * this.total);
        this.offset = new Uint8Array(this.total * this.total);
        const q = NOISE.QUIET_ZONE;
        for (let r = 0; r < matrix.size; r++)
        {
            for (let c = 0; c < matrix.size; c++)
            {
                this.slow[(r + q) * this.total + (c + q)] = matrix.dark[r * matrix.size + c];
            }
        }
        for (let i = 0; i < this.offset.length; i++)
        {
            // slow squares change at different moments, so no frame shows "who just changed"
            this.offset[i] = mix(this.seed, i, 0x51ED, 7) % NOISE.HOLD;
        }
    }

    /**
     * Returns the colours of one phase, border included.
     * @param {number} phase - phase number (time / PHASE_MS)
     * @returns {Uint8Array} total*total values, 1 = black
     */
    frame(phase)
    {
        const out = new Uint8Array(this.total * this.total);
        for (let i = 0; i < out.length; i++)
        {
            if (this.slow[i] === 1)
            {
                // dark: a new random colour every HOLD phases (changes ~6 % of the time)
                const epoch = Math.floor((phase + this.offset[i]) / NOISE.HOLD);
                out[i] = mix(this.seed, i, epoch, 1) & 1;
            }
            else
            {
                // light: a new random colour every phase (changes 50 % of the time).
                // Not more: if light squares changed MORE often than at random, lining
                // up two frames of a shaking phone would prefer a wrong shift.
                out[i] = mix(this.seed, i, phase, 0) & 1;
            }
        }
        return out;
    }
}

/**
 * Turns a frame of squares into a grey image.
 * @param {Uint8Array} squares - total*total values, 1 = black
 * @param {number} total - squares per side (border included)
 * @param {number} scale - pixels per square
 * @param {number} [dark] - the grey level of a "black" square (measurements try other greys)
 * @returns {{side:number, pixels:Uint8ClampedArray}} the image
 */
export function squaresToGrey(squares, total, scale, dark = NOISE.DARK)
{
    const side = total * scale;
    const pixels = new Uint8ClampedArray(side * side);
    for (let r = 0; r < total; r++)
    {
        for (let c = 0; c < total; c++)
        {
            const v = squares[r * total + c] === 1 ? dark : NOISE.LIGHT;
            for (let y = r * scale; y < (r + 1) * scale; y++)
            {
                pixels.fill(v, y * side + c * scale, y * side + (c + 1) * scale);
            }
        }
    }
    return { side: side, pixels: pixels };
}

// ---------------------------------------------------------------------
//  THE SCANNER SIDE: THE CHANGE MAP
// ---------------------------------------------------------------------

/**
 * Keeps the newest FRAMES camera frames and builds the change map:
 * per pixel, the average absolute difference between consecutive frames.
 * Running sums make every frame cost one pass.
 */
export class ChangeMap
{
    /**
     * Creates the map.
     * @param {number} length - pixels per frame
     * @param {number} capacity - frames to look at
     * @param {number} [blurSigma] - how much image() smooths square edges (a smaller picture, a smaller blur)
     * @param {boolean} [align] - line each picture up with the last one (false: the pictures come
     *        straightened already, cut out inside the frame by core/frame.js)
     */
    constructor(length, capacity, blurSigma = NOISE.BLUR_SIGMA, align = true)
    {
        this.length = length;
        this.capacity = capacity;
        this.blurSigma = blurSigma;
        this.align = align;
        this.reset();
    }

    /** Forgets everything (new resolution, or the phone moved a lot). */
    reset()
    {
        this.side = Math.round(Math.sqrt(this.length));
        this.last = null;
        this.diffs = [];
        this.sum = new Float64Array(this.length);
        this.meanCache = null; // the mean change per pixel, until the next frame
        this.cx = 0;           // where the current frame sits relative to the first one
        this.cy = 0;
    }

    /**
     * The mean change per pixel (computed once per frame: the box, the spread and the
     * picture of one decode all use it).
     * @returns {Float32Array} grey levels per pixel
     */
    means()
    {
        if (this.meanCache === null)
        {
            const n = Math.max(1, this.diffs.length);
            this.meanCache = new Float32Array(this.length);
            for (let i = 0; i < this.length; i++)
            {
                this.meanCache[i] = this.sum[i] / n;
            }
        }
        return this.meanCache;
    }

    /**
     * Adds a camera frame. WHY the alignment: a hand-held phone moves a pixel or two
     * between frames, and then the edges of every square would look like "change".
     * So each frame is first lined up with the previous one (best shift within
     * +-MAX_SHIFT pixels), and its differences are stored in the first frame's
     * coordinates, so the map stays sharp while the phone drifts.
     * @param {ArrayLike<number>} grey - one value per pixel (a square image)
     */
    push(grey)
    {
        if (grey.length !== this.length)
        {
            this.length = grey.length;
            this.reset();
        }
        const frame = Uint8ClampedArray.from(grey);
        this.meanCache = null;
        if (this.last !== null)
        {
            const s = this.align ? bestShift(frame, this.last, this.side) : { dx: 0, dy: 0 };
            this.cx += s.dx;
            this.cy += s.dy;
            if (Math.abs(this.cx) > MAX_DRIFT || Math.abs(this.cy) > MAX_DRIFT)
            {
                this.reset();      // moved too much: start over from this frame
                this.last = frame;
                return;
            }
            const n = this.side;
            const d = new Uint8ClampedArray(this.length);
            for (let y = 0; y < n; y++)
            {
                const ly = y + s.dy;          // the same scene point in the previous frame
                const ry = y + this.cy;       // ... and in the first frame
                if (ly < 0 || ly >= n || ry < 0 || ry >= n)
                {
                    continue;
                }
                for (let x = 0; x < n; x++)
                {
                    const lx = x + s.dx;
                    const rx = x + this.cx;
                    if (lx < 0 || lx >= n || rx < 0 || rx >= n)
                    {
                        continue;
                    }
                    const v = Math.abs(frame[y * n + x] - this.last[ly * n + lx]);
                    d[ry * n + rx] = v;
                    this.sum[ry * n + rx] += v;
                }
            }
            this.diffs.push(d);
            if (this.diffs.length > this.capacity - 1)
            {
                const old = this.diffs.shift();
                for (let i = 0; i < old.length; i++)
                {
                    this.sum[i] -= old[i];
                }
            }
        }
        this.last = frame;
    }

    /**
     * Returns how many frames are in the map.
     * @returns {number} frames (differences + 1)
     */
    count()
    {
        return this.last === null ? 0 : this.diffs.length + 1;
    }

    /**
     * Tells whether anything changes at all (a frozen picture held up to the camera does not).
     * @returns {boolean} true when some pixels change
     */
    hasSignal()
    {
        const n = Math.max(1, this.diffs.length);
        for (let i = 0; i < this.length; i++)
        {
            if (this.sum[i] / n >= MIN_SIGNAL)
            {
                return true;
            }
        }
        return false;
    }

    /**
     * Finds where the code is: the box around the pixels that change a lot.
     * WHY: when the code is small in the picture (a PC screen seen from 1 m),
     * the still background around it is most of the picture; the scanner uses
     * this box to zoom in, and image() to judge "a lot / a little" only inside it.
     * @returns {{x0:number, y0:number, x1:number, y1:number, cx:number, cy:number, size:number}|null}
     *          the box in pixels, or null when nothing changes
     */
    activeBox()
    {
        const side = this.side;
        const mean = this.means();
        const t = Math.max(MIN_SIGNAL, ACTIVE_LEVEL * percentile(mean, 0.99));
        // counts per column and per row (no big lists: this runs often on phones)
        const xs = new Uint32Array(side);
        const ys = new Uint32Array(side);
        let count = 0;
        for (let i = 0; i < this.length; i++)
        {
            if (mean[i] > t)
            {
                xs[i % side]++;
                ys[(i / side) | 0]++;
                count++;
            }
        }
        if (count < ACTIVE_MIN_PART * this.length)
        {
            return null;
        }
        // 1st..99th percentile of the positions: a few noisy pixels far away do not stretch the box
        const x0 = positionPercentile(xs, count, 0.01);
        const x1 = positionPercentile(xs, count, 0.99);
        const y0 = positionPercentile(ys, count, 0.01);
        const y1 = positionPercentile(ys, count, 0.99);
        return { x0: x0, y0: y0, x1: x1, y1: y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
    }

    /**
     * How the change spreads inside the code's box: the squares that change least (2nd
     * percentile) and most (98th). hi - lo is how strongly the code flickers in this picture:
     * the scan engine compares it between brightness and blue.
     * @param {number} side - width = height in pixels
     * @param {object|null} box - activeBox()
     * @returns {{mean:Float32Array, inside:Uint8Array, lo:number, hi:number}} the spread
     */
    spread(side, box)
    {
        const mean = this.means();
        const inside = this.boxMask(side, box);
        const values = [];
        for (let i = 0; i < this.length; i++)
        {
            if (inside[i])
            {
                values.push(mean[i]);
            }
        }
        return { mean: mean, inside: inside, lo: percentile(values, 0.02), hi: percentile(values, 0.98) };
    }

    /**
     * Builds the black-and-white image a QR reader can read: little change = black,
     * much change = white. Steps: find the code's box, stretch (2nd..98th percentile
     * inside the box), blur, Otsu threshold inside the box. Outside the box = black.
     * @param {number} side - width = height in pixels
     * @param {object|null} [box] - activeBox() when the caller already has it (saves time on phones)
     * @param {object} [range] - spread(side, box) when the caller already has it
     * @returns {Uint8ClampedArray} 0 or 255 per pixel
     */
    image(side, box, range)
    {
        const r = range || this.spread(side, box === undefined ? this.activeBox() : box);
        const mean = r.mean;
        const inside = r.inside;
        const lo = r.lo;
        const span = Math.max(r.hi - lo, 1e-6);
        const img = new Float32Array(this.length);
        for (let i = 0; i < this.length; i++)
        {
            const a = Math.min(1, Math.max(0, (mean[i] - lo) / span));
            img[i] = inside[i] ? 255 * a : 0;   // much change -> white, still -> black
        }
        const blurred = gaussianBlur(img, side, side, this.blurSigma);
        const t = otsu(blurred.filter((v, i) => inside[i]));
        const out = new Uint8ClampedArray(this.length);
        for (let i = 0; i < this.length; i++)
        {
            out[i] = inside[i] && blurred[i] > t ? 255 : 0;
        }
        return out;
    }

    /**
     * Marks the pixels inside the code's box (a little larger, for the white border).
     * @param {number} side - width = height in pixels
     * @param {object|null} b - the code's box (activeBox())
     * @returns {Uint8Array} 1 inside, 0 outside (all 1 when no box is found)
     */
    boxMask(side, b)
    {
        const mask = new Uint8Array(this.length);
        if (b === null)
        {
            return mask.fill(1);
        }
        const m = BOX_MARGIN * b.size;
        const x0 = Math.max(0, Math.floor(b.x0 - m));
        const x1 = Math.min(side - 1, Math.ceil(b.x1 + m));
        const y0 = Math.max(0, Math.floor(b.y0 - m));
        const y1 = Math.min(side - 1, Math.ceil(b.y1 + m));
        for (let y = y0; y <= y1; y++)
        {
            mask.fill(1, y * side + x0, y * side + x1 + 1);
        }
        return mask;
    }
}

// ---------------------------------------------------------------------
//  LOW-LEVEL HELPERS
// ---------------------------------------------------------------------

const MAX_SHIFT = 12;          // largest hand movement between two frames, in pixels (zoomed-in phones shake a lot)
const MAX_DRIFT = 60;          // larger total drift = start the map over
const SHIFT_STEP = 7;          // compare every 7th pixel when lining frames up (fast)
const MIN_SIGNAL = 4;          // below this mean change (grey levels) the picture is frozen
const ACTIVE_LEVEL = 0.35;     // "changes a lot" = above 35% of the strongest change
const ACTIVE_MIN_PART = 0.003; // fewer active pixels than this part of the picture = no code found
const BOX_MARGIN = 0.08;       // the box grows by 8% on each side (the code's white border)

/**
 * Finds the shift that best lines up a frame with the previous one:
 * frame(x, y) ~ last(x + dx, y + dy). Compares a sparse grid of pixels in the
 * middle of the image (the random squares make the match very clear).
 * @param {Uint8ClampedArray} frame - new frame
 * @param {Uint8ClampedArray} last - previous frame
 * @param {number} n - side in pixels
 * @returns {{dx:number, dy:number}} the shift
 */
function bestShift(frame, last, n)
{
    // coarse search every 2nd shift over +-MAX_SHIFT, then the exact shift around the winner
    const coarse = searchShift(frame, last, n, 0, 0, MAX_SHIFT, 2);
    return searchShift(frame, last, n, coarse.dx, coarse.dy, 1, 1);
}

/**
 * Tries the shifts (cx + dx, cy + dy) for |dx|, |dy| <= radius, in steps of `step`,
 * and returns the one with the smallest sum of differences on a sparse grid.
 * @param {Uint8ClampedArray} frame - new frame
 * @param {Uint8ClampedArray} last - previous frame
 * @param {number} n - side in pixels
 * @param {number} cx - centre of the search, x
 * @param {number} cy - centre of the search, y
 * @param {number} radius - how far to try around the centre
 * @param {number} step - try every step-th shift
 * @returns {{dx:number, dy:number}} the best shift
 */
function searchShift(frame, last, n, cx, cy, radius, step)
{
    let best = Infinity;
    let bx = cx;
    let by = cy;
    const margin = MAX_SHIFT + 1;
    const lo = Math.max(Math.floor(n / 4), margin);
    const hi = Math.min(n - Math.floor(n / 4), n - margin);
    for (let dy = cy - radius; dy <= cy + radius; dy += step)
    {
        for (let dx = cx - radius; dx <= cx + radius; dx += step)
        {
            if (Math.abs(dx) > MAX_SHIFT || Math.abs(dy) > MAX_SHIFT)
            {
                continue;
            }
            let sad = 0;
            for (let y = lo; y < hi; y += SHIFT_STEP)
            {
                for (let x = lo; x < hi; x += SHIFT_STEP)
                {
                    sad += Math.abs(frame[y * n + x] - last[(y + dy) * n + (x + dx)]);
                }
            }
            if (sad < best)
            {
                best = sad;
                bx = dx;
                by = dy;
            }
        }
    }
    return { dx: bx, dy: by };
}

/**
 * A fast integer hash (deterministic "random" bits from numbers).
 * @param {number} seed - code seed
 * @param {number} i - square index
 * @param {number} epoch - time slot
 * @param {number} salt - extra input
 * @returns {number} 32-bit unsigned value
 */
function mix(seed, i, epoch, salt)
{
    let h = (seed ^ Math.imul(i + 1, 0x9E3779B1) ^ Math.imul(epoch + 0x7F4A7C15, 0x85EBCA77) ^ Math.imul(salt + 3, 0xC2B2AE3D)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7FEB352D) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x846CA68B) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Returns the value below which a fraction q of the values lie (via a 256-bin histogram).
 * @param {Float32Array} values - values 0..255
 * @param {number} q - fraction 0..1
 * @returns {number} the percentile
 */
/**
 * Like percentile(), for pixel positions given as counts per position.
 * @param {Uint32Array} hist - how many pixels at each position 0..side-1
 * @param {number} count - all pixels
 * @param {number} q - 0..1
 * @returns {number} the position
 */
function positionPercentile(hist, count, q)
{
    const target = q * count;
    let acc = 0;
    for (let v = 0; v < hist.length; v++)
    {
        acc += hist[v];
        if (acc >= target)
        {
            return v;
        }
    }
    return hist.length - 1;
}

/**
 * Value below which a part q of the values lies (values 0..255, histogram).
 * @param {ArrayLike<number>} values - grey levels
 * @param {number} q - 0..1
 * @returns {number} the percentile
 */
function percentile(values, q)
{
    const hist = new Uint32Array(256);
    for (let i = 0; i < values.length; i++)
    {
        hist[Math.min(255, Math.max(0, Math.round(values[i])))]++;
    }
    const target = q * values.length;
    let acc = 0;
    for (let v = 0; v < 256; v++)
    {
        acc += hist[v];
        if (acc >= target)
        {
            return v;
        }
    }
    return 255;
}

/**
 * Blurs an image with a separable Gaussian.
 * @param {Float32Array} img - pixels
 * @param {number} w - width
 * @param {number} h - height
 * @param {number} sigma - blur radius
 * @returns {Float32Array} blurred copy
 */
function gaussianBlur(img, w, h, sigma)
{
    const r = Math.ceil(2 * sigma);
    const k = [];
    let ks = 0;
    for (let i = -r; i <= r; i++)
    {
        const v = Math.exp(-(i * i) / (2 * sigma * sigma));
        k.push(v);
        ks += v;
    }
    for (let i = 0; i < k.length; i++)
    {
        k[i] /= ks;
    }
    const tmp = new Float32Array(img.length);
    const out = new Float32Array(img.length);
    for (let y = 0; y < h; y++)
    {
        for (let x = 0; x < w; x++)
        {
            let s = 0;
            for (let i = -r; i <= r; i++)
            {
                const xx = Math.min(w - 1, Math.max(0, x + i));
                s += img[y * w + xx] * k[i + r];
            }
            tmp[y * w + x] = s;
        }
    }
    for (let y = 0; y < h; y++)
    {
        for (let x = 0; x < w; x++)
        {
            let s = 0;
            for (let i = -r; i <= r; i++)
            {
                const yy = Math.min(h - 1, Math.max(0, y + i));
                s += tmp[yy * w + x] * k[i + r];
            }
            out[y * w + x] = s;
        }
    }
    return out;
}

/**
 * Finds the threshold that best splits an image into two groups (Otsu's method).
 * @param {Float32Array} img - pixels 0..255
 * @returns {number} threshold
 */
function otsu(img)
{
    const hist = new Float64Array(256);
    for (let i = 0; i < img.length; i++)
    {
        hist[Math.min(255, Math.max(0, Math.round(img[i])))]++;
    }
    let total = 0;
    let sumAll = 0;
    for (let v = 0; v < 256; v++)
    {
        total += hist[v];
        sumAll += v * hist[v];
    }
    let wB = 0;
    let sumB = 0;
    let best = 0;
    let bestT = 127;
    for (let t = 0; t < 256; t++)
    {
        wB += hist[t];
        if (wB === 0)
        {
            continue;
        }
        const wF = total - wB;
        if (wF === 0)
        {
            break;
        }
        sumB += t * hist[t];
        const mB = sumB / wB;
        const mF = (sumAll - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best)
        {
            best = between;
            bestT = t;
        }
    }
    return bestT;
}

/**
 * A small seeded random generator (mulberry32), so tests are repeatable.
 * @param {number} seed - any integer
 * @returns {function():number} numbers in [0, 1)
 */
export function seededRandom(seed)
{
    let s = seed >>> 0;
    return function next()
    {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
