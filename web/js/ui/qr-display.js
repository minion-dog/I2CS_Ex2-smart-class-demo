// =====================================================================
//  qr-display.js - draws the flicker QR on the lecturer's screen
// =====================================================================
// Every PHASE_MS a new phase of the flicker plan is drawn (see
// core/noisyqr.js): dark squares change slowly, light squares fast.
// The canvas is redrawn only when the phase changes.

import { matrixFromText, FlickerSchedule, NOISE } from '../core/noisyqr.js';

const PIXELS_PER_SQUARE = 8;

/**
 * A colour for the canvas.
 * @param {number[]} rgb - [red, green, blue], 0..255
 * @returns {string} for example "rgb(255,255,0)"
 */
function colour(rgb)
{
    return 'rgb(' + rgb.join(',') + ')';
}

/** Shows a QR text as a flicker code on a canvas. */
export class NoisyQrDisplay
{
    /**
     * Creates the display.
     * @param {HTMLCanvasElement} canvas - where to draw
     * @param {function} qrcodeLib - the qrcode-generator global
     */
    constructor(canvas, qrcodeLib)
    {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.qrcodeLib = qrcodeLib;
        this.plan = null;
        this.lastPhase = -1;
        this.running = false;
        this.look = NOISE.LOOKS.black;
    }

    /**
     * Chooses the colours of the code: black on white, or (the gentle switch) black on a dark grey
     * (decision 55). The scanner reads every look by itself (core/scan-engine.js).
     * @param {boolean} on - true for the gentle flicker
     * @param {string|{dark:number[], light:number[]}} [look] - which gentle look: a name of NOISE.LOOKS
     *        (dark, blue, yellow; for comparisons) or a look of its own (greyLook, ?grey=NN)
     */
    setGentle(on, look = 'dark')
    {
        const chosen = typeof look === 'string' ? NOISE.LOOKS[look] : look;
        this.look = on ? chosen || NOISE.LOOKS.dark : NOISE.LOOKS.black;
        this.lastPhase = -1;           // the next tick draws with the new colours
    }

    /**
     * Changes the text (a new token every 5 s) with a fresh random plan.
     * @param {string} text - QR payload
     */
    setText(text)
    {
        const m = matrixFromText(this.qrcodeLib, text);
        const seed = new Uint32Array(1);
        crypto.getRandomValues(seed);
        this.plan = new FlickerSchedule(m, seed[0]);
        const f = NOISE.FRAME;
        const side = (this.plan.total + 2 * (f.MARGIN + f.RING + f.GAP)) * PIXELS_PER_SQUARE;
        this.canvas.width = side;
        this.canvas.height = side;
        this.lastPhase = -1;
    }

    /** Starts the animation. */
    start()
    {
        if (this.running)
        {
            return;
        }
        this.running = true;
        const tick = () =>
        {
            if (!this.running)
            {
                return;
            }
            this.draw(Math.floor(performance.now() / NOISE.PHASE_MS));
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    /** Stops the animation and clears the canvas. */
    stop()
    {
        this.running = false;
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    /**
     * Draws one phase if it is new.
     * @param {number} phase - phase number
     */
    draw(phase)
    {
        if (this.plan === null || phase === this.lastPhase)
        {
            return;
        }
        this.lastPhase = phase;
        const squares = this.plan.frame(phase);
        const n = this.plan.total;
        const ctx = this.ctx;
        const p = PIXELS_PER_SQUARE;
        const f = NOISE.FRAME;
        // the still frame (decision 54): a black ring between two white margins; it never
        // flickers. White in every look, so the ring stands out also around a dark code
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        const ring = (n + 2 * (f.RING + f.GAP)) * p;
        ctx.fillStyle = '#000000';
        ctx.fillRect(f.MARGIN * p, f.MARGIN * p, ring, ring);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect((f.MARGIN + f.RING) * p, (f.MARGIN + f.RING) * p, (n + 2 * f.GAP) * p, (n + 2 * f.GAP) * p);
        const o = (f.MARGIN + f.RING + f.GAP) * p;
        ctx.fillStyle = colour(this.look.light);
        ctx.fillRect(o, o, n * p, n * p);
        ctx.fillStyle = colour(this.look.dark);
        for (let r = 0; r < n; r++)
        {
            for (let c = 0; c < n; c++)
            {
                if (squares[r * n + c] === 1)
                {
                    ctx.fillRect(o + c * p, o + r * p, p, p);
                }
            }
        }
    }
}
