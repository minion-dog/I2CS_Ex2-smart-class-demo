// =====================================================================
//  frame.js - the still frame around the flickering code
// =====================================================================
// Maor's test on his phone (29 Nov evening): the gentle code, yellow or blue, was read only
// very close and slowly, and "a human moves too much for it". His idea: a frame around the
// code that leads the camera there, and, "just like a real scan", the scanner looks only
// inside the frame (decision 54).
//
// The frame is a black square ring that never flickers, with a still margin on both sides of
// it (NOISE.FRAME). It carries nothing: a photo of the board still shows only random dots inside.
//
// Every camera picture: find the ring (a dark blob shaped like a ring, with a hole, that does not
// touch the edge of the picture), fit a straight line to each of its four inner edges (so a phone
// that is turned or tilted is fine), and map the square inside it onto a fixed square of
// FRAME.CANON pixels. Every picture of the change map then lies on the same squares, however the
// hand moves: before, the scanner lined pictures up by moving them sideways only, so a turning
// hand smeared the code, and it had to wait 25 pictures to learn where the code is.
//
// Pure logic, no DOM: the same file runs in the browser and in Node tests.

/** How the frame is found. */
export const FRAME = Object.freeze({
    CANON: 248,                 // the inside of the ring as a square of 248 pixels (31 squares of 8)
    MIN_SIDE: 12,               // the ring's box: at least 12 pixels of the half-size picture
    MAX_ASPECT: 1.6,            // width / height of its box (a tilted phone sees a trapezium)
    MIN_FILL: 0.08,             // the ring covers this part of its box at least ...
    MAX_FILL: 0.45,             // ... and at most (a 2-square ring around 31 squares: 0.22)
    SAMPLES: 16,                // points measured on each side of the ring
    MIN_POINTS: 8               // a side needs at least this many to fit its line
});

/**
 * Finds the ring in a grey picture and the four corners of the square inside it.
 * @param {Uint8ClampedArray} grey - side x side brightness values
 * @param {number} side - pixels per side
 * @returns {{corners:{x:number, y:number}[], box:{x0:number, y0:number, x1:number, y1:number, cx:number, cy:number, size:number}}|null}
 *          the inner corners (top-left, top-right, bottom-right, bottom-left; pixel centres are at
 *          k + 0.5) and the ring's outer box, or null when there is no frame
 */
export function findFrame(grey, side)
{
    const h = side >> 1;
    const small = new Uint8Array(h * h);
    for (let y = 0; y < h; y++)
    {
        for (let x = 0; x < h; x++)
        {
            const i = 2 * y * side + 2 * x;
            small[y * h + x] = (grey[i] + grey[i + 1] + grey[i + side] + grey[i + side + 1]) >> 2;
        }
    }
    const level = otsuLevel(small);
    const ring = bestRing(small, h, level);
    if (ring === null)
    {
        return null;
    }
    // the outer corners, roughly, in full-size pixels (a half-size pixel x covers 2x .. 2x + 2)
    const outer = ring.extremes.map((p) => ({ x: 2 * p.x + 1, y: 2 * p.y + 1 }));
    const sideLength = (dist(outer[0], outer[1]) + dist(outer[1], outer[2]) + dist(outer[2], outer[3]) + dist(outer[3], outer[0])) / 4;
    const area = 4 * ring.area;
    const thickness = (sideLength - Math.sqrt(Math.max(0, sideLength * sideLength - area))) / 2;
    if (!(thickness > 0.5))
    {
        return null;
    }
    // each inner edge, measured along its side and fitted with a straight line
    const lines = [];
    for (let s = 0; s < 4; s++)
    {
        const a = outer[s];
        const b = outer[(s + 1) % 4];
        const points = innerEdge(grey, side, level, a, b, thickness);
        if (points.length < FRAME.MIN_POINTS)
        {
            return null;
        }
        lines.push(fitLine(points));
    }
    const corners = [];
    for (let s = 0; s < 4; s++)
    {
        const p = intersect(lines[(s + 3) % 4], lines[s]);   // a corner joins the side before it and its own side
        if (p === null)
        {
            return null;
        }
        corners.push(p);
    }
    // the inside must lie inside the ring's box, and be about as big as it (31 of 35 squares)
    const box = boxOf(outer);
    const inner = (dist(corners[0], corners[1]) + dist(corners[1], corners[2]) + dist(corners[2], corners[3]) + dist(corners[3], corners[0])) / 4;
    if (inner < 0.6 * sideLength || inner > sideLength || !corners.every((p) => p.x > box.x0 && p.x < box.x1 && p.y > box.y0 && p.y < box.y1))
    {
        return null;
    }
    return { corners: corners, box: box };
}

/**
 * The matrix that maps the corners of a square of side n (0,0 n,0 n,n 0,n) onto four points.
 * @param {number} n - side of the square
 * @param {{x:number, y:number}[]} to - the four points, in the same order
 * @returns {number[]} [a, b, c, d, e, f, g, h]: x = (a u + b v + c) / (g u + h v + 1), y = (d u + e v + f) / (g u + h v + 1)
 */
export function squareTo(n, to)
{
    const from = [[0, 0], [n, 0], [n, n], [0, n]];
    const m = [];
    const r = [];
    for (let k = 0; k < 4; k++)
    {
        const [u, v] = from[k];
        const { x, y } = to[k];
        m.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
        r.push(x);
        m.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
        r.push(y);
    }
    return solve(m, r);
}

/**
 * Cuts the square inside the frame out of a camera picture, straightened: FRAME.CANON x FRAME.CANON.
 * @param {Uint8ClampedArray} rgba - side x side x 4
 * @param {number} side - pixels per side
 * @param {{x:number, y:number}[]} corners - from findFrame
 * @returns {Uint8ClampedArray} RGBA, FRAME.CANON ^ 2 pixels
 */
export function straighten(rgba, side, corners)
{
    const n = FRAME.CANON;
    const [a, b, c, d, e, f, g, hh] = squareTo(n, corners);
    const out = new Uint8ClampedArray(n * n * 4);
    for (let v = 0; v < n; v++)
    {
        const vv = v + 0.5;
        for (let u = 0; u < n; u++)
        {
            const uu = u + 0.5;
            const w = g * uu + hh * vv + 1;
            // the pixel centre k + 0.5 is sampled at k
            const x = (a * uu + b * vv + c) / w - 0.5;
            const y = (d * uu + e * vv + f) / w - 0.5;
            const x0 = Math.min(side - 2, Math.max(0, Math.floor(x)));
            const y0 = Math.min(side - 2, Math.max(0, Math.floor(y)));
            const fx = Math.min(1, Math.max(0, x - x0));
            const fy = Math.min(1, Math.max(0, y - y0));
            const i00 = (y0 * side + x0) * 4;
            const i10 = i00 + 4;
            const i01 = i00 + side * 4;
            const i11 = i01 + 4;
            const o = (v * n + u) * 4;
            for (let k = 0; k < 3; k++)
            {
                const top = rgba[i00 + k] + (rgba[i10 + k] - rgba[i00 + k]) * fx;
                const bottom = rgba[i01 + k] + (rgba[i11 + k] - rgba[i01 + k]) * fx;
                out[o + k] = top + (bottom - top) * fy;
            }
            out[o + 3] = 255;
        }
    }
    return out;
}

// ---------------------------------------------------------------------
//  HELPERS
// ---------------------------------------------------------------------

/**
 * The dark blob that looks most like the ring: not touching the picture's edge, a square box,
 * a hole in the middle, the right part of its box covered; of those, the one with the biggest
 * box. Dark pixels are joined by their four neighbours (one pass with a union-find, then the sizes).
 * @param {Uint8Array} img - h x h brightness
 * @param {number} h - side
 * @param {number} level - dark is at or below this
 * @returns {{area:number, extremes:{x:number, y:number}[]}|null} the ring: its area and its
 *          outer corners (top-left, top-right, bottom-right, bottom-left), in half-size pixels
 */
function bestRing(img, h, level)
{
    const label = new Int32Array(h * h).fill(-1);
    const parent = [];
    const find = (a) =>
    {
        while (parent[a] !== a)
        {
            parent[a] = parent[parent[a]];
            a = parent[a];
        }
        return a;
    };
    for (let y = 0; y < h; y++)
    {
        for (let x = 0; x < h; x++)
        {
            const i = y * h + x;
            if (img[i] > level)
            {
                continue;
            }
            const up = y > 0 ? label[i - h] : -1;
            const left = x > 0 ? label[i - 1] : -1;
            if (up < 0 && left < 0)
            {
                label[i] = parent.length;
                parent.push(parent.length);
            }
            else if (up >= 0 && left >= 0)
            {
                const a = find(up);
                const b = find(left);
                label[i] = Math.min(a, b);
                parent[Math.max(a, b)] = Math.min(a, b);
            }
            else
            {
                label[i] = up >= 0 ? up : left;
            }
        }
    }
    const stats = new Map();
    for (let y = 0; y < h; y++)
    {
        for (let x = 0; x < h; x++)
        {
            const i = y * h + x;
            if (label[i] < 0)
            {
                continue;
            }
            const root = find(label[i]);
            label[i] = root;
            let s = stats.get(root);
            if (s === undefined)
            {
                s = { area: 0, x0: x, x1: x, y0: y, y1: y, edge: false,
                    tl: { v: Infinity, x: x, y: y }, br: { v: -Infinity, x: x, y: y }, tr: { v: -Infinity, x: x, y: y }, bl: { v: Infinity, x: x, y: y } };
                stats.set(root, s);
            }
            s.area++;
            s.x0 = Math.min(s.x0, x);
            s.x1 = Math.max(s.x1, x);
            s.y0 = Math.min(s.y0, y);
            s.y1 = Math.max(s.y1, y);
            s.edge = s.edge || x === 0 || y === 0 || x === h - 1 || y === h - 1;
            if (x + y < s.tl.v)
            {
                s.tl = { v: x + y, x: x, y: y };
            }
            if (x + y > s.br.v)
            {
                s.br = { v: x + y, x: x, y: y };
            }
            if (x - y > s.tr.v)
            {
                s.tr = { v: x - y, x: x, y: y };
            }
            if (x - y < s.bl.v)
            {
                s.bl = { v: x - y, x: x, y: y };
            }
        }
    }
    let best = null;
    for (const [root, s] of stats)
    {
        const w = s.x1 - s.x0 + 1;
        const ht = s.y1 - s.y0 + 1;
        const fill = s.area / (w * ht);
        if (s.edge || w < FRAME.MIN_SIDE || ht < FRAME.MIN_SIDE || Math.max(w, ht) > FRAME.MAX_ASPECT * Math.min(w, ht) ||
            fill < FRAME.MIN_FILL || fill > FRAME.MAX_FILL)
        {
            continue;
        }
        // a hole: the middle of the box is not part of the ring
        const mx = (s.x0 + s.x1) >> 1;
        const my = (s.y0 + s.y1) >> 1;
        if (label[my * h + mx] === root)
        {
            continue;
        }
        // the ring holds the code inside it, so it has the biggest box (the dark squares of a
        // black-and-white code can join into a blob with more dark pixels than the ring)
        if (best === null || w * ht > best.boxArea)
        {
            best = { area: s.area, boxArea: w * ht, extremes: [s.tl, s.tr, s.br, s.bl] };
        }
    }
    return best;
}

/**
 * Points on the inner edge of one side of the ring: from the middle of the ring, a line of
 * samples inwards across the edge into the light gap; the edge is where it crosses halfway
 * between the ring's darkness and the gap's light on that line. Halfway on the line itself, not
 * a level of the whole picture: a slightly blurred edge then stays in one place from picture to
 * picture (with a level of the whole picture, which changes with the flicker, it moved by a
 * pixel or two, and the straightened pictures shook).
 * @param {Uint8ClampedArray} grey - side x side
 * @param {number} side - pixels per side
 * @param {number} level - dark is at or below this (the start must be on the ring)
 * @param {{x:number, y:number}} a - one outer corner of the side
 * @param {{x:number, y:number}} b - the next one (clockwise)
 * @param {number} thickness - the ring's width in pixels
 * @returns {{x:number, y:number}[]} the edge points
 */
function innerEdge(grey, side, level, a, b, thickness)
{
    const len = dist(a, b);
    const tx = (b.x - a.x) / len;
    const ty = (b.y - a.y) / len;
    // clockwise corners in a picture whose y grows downwards: the inside is to the right of a -> b
    const nx = -ty;
    const ny = tx;
    const step = 0.5;
    const reach = thickness * 1.5 + 3;
    const points = [];
    for (let k = 0; k < FRAME.SAMPLES; k++)
    {
        const f = 0.15 + 0.7 * k / (FRAME.SAMPLES - 1);
        const mx = a.x + (b.x - a.x) * f + nx * thickness / 2;
        const my = a.y + (b.y - a.y) * f + ny * thickness / 2;
        if (sample(grey, side, mx, my) > level)
        {
            continue;                                  // not on the ring here
        }
        const line = [];
        for (let d = 0; d <= reach; d += step)
        {
            line.push(sample(grey, side, mx + nx * d, my + ny * d));
        }
        // the ring's darkness: the darkest sample of the first half-width; the gap's light: the
        // lightest sample after it (the gap is a whole square wide)
        const ringPart = Math.max(1, Math.round(thickness / 2 / step));
        let dark = Infinity;
        for (let i = 0; i < ringPart && i < line.length; i++)
        {
            dark = Math.min(dark, line[i]);
        }
        let light = -Infinity;
        for (let i = ringPart; i < line.length; i++)
        {
            light = Math.max(light, line[i]);
        }
        if (!(light - dark >= MIN_CONTRAST))
        {
            continue;
        }
        const half = (dark + light) / 2;
        for (let i = 1; i < line.length; i++)
        {
            if (line[i] > half)
            {
                const back = (line[i] - half) / Math.max(1e-6, line[i] - line[i - 1]);
                const d = (i - back) * step;
                points.push({ x: mx + nx * d, y: my + ny * d });
                break;
            }
        }
    }
    return points;
}

/** The ring and the gap must differ by this much on a line to give an edge point. */
const MIN_CONTRAST = 24;

/**
 * Brightness between pixels (pixel k covers k .. k + 1, its value sits at k + 0.5).
 * @param {Uint8ClampedArray} grey - side x side
 * @param {number} side - pixels per side
 * @param {number} x - position
 * @param {number} y - position
 * @returns {number} the mixed value
 */
function sample(grey, side, x, y)
{
    const px = Math.min(side - 1.001, Math.max(0, x - 0.5));
    const py = Math.min(side - 1.001, Math.max(0, y - 0.5));
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const fx = px - x0;
    const fy = py - y0;
    const i = y0 * side + x0;
    const top = grey[i] + (grey[i + 1] - grey[i]) * fx;
    const bottom = grey[i + side] + (grey[i + side + 1] - grey[i + side]) * fx;
    return top + (bottom - top) * fy;
}

/**
 * The straight line nearest to some points (the direction in which they spread most).
 * @param {{x:number, y:number}[]} points - at least two
 * @returns {{x:number, y:number, dx:number, dy:number}} a point on the line and its direction
 */
function fitLine(points)
{
    let mx = 0;
    let my = 0;
    for (const p of points)
    {
        mx += p.x;
        my += p.y;
    }
    mx /= points.length;
    my /= points.length;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of points)
    {
        sxx += (p.x - mx) * (p.x - mx);
        syy += (p.y - my) * (p.y - my);
        sxy += (p.x - mx) * (p.y - my);
    }
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return { x: mx, y: my, dx: Math.cos(angle), dy: Math.sin(angle) };
}

/**
 * Where two lines cross.
 * @param {{x:number, y:number, dx:number, dy:number}} p - one line
 * @param {{x:number, y:number, dx:number, dy:number}} q - the other
 * @returns {{x:number, y:number}|null} the point, or null when they are (almost) parallel
 */
function intersect(p, q)
{
    const det = p.dx * q.dy - p.dy * q.dx;
    if (Math.abs(det) < 1e-6)
    {
        return null;
    }
    const t = ((q.x - p.x) * q.dy - (q.y - p.y) * q.dx) / det;
    return { x: p.x + t * p.dx, y: p.y + t * p.dy };
}

/**
 * Solves m x = r (Gaussian elimination with the largest pivot).
 * @param {number[][]} m - n rows of n numbers
 * @param {number[]} r - n numbers
 * @returns {number[]} x
 */
function solve(m, r)
{
    const n = r.length;
    const a = m.map((row, i) => [...row, r[i]]);
    for (let c = 0; c < n; c++)
    {
        let p = c;
        for (let i = c + 1; i < n; i++)
        {
            if (Math.abs(a[i][c]) > Math.abs(a[p][c]))
            {
                p = i;
            }
        }
        [a[c], a[p]] = [a[p], a[c]];
        for (let i = 0; i < n; i++)
        {
            if (i !== c)
            {
                const k = a[i][c] / a[c][c];
                for (let j = c; j <= n; j++)
                {
                    a[i][j] -= k * a[c][j];
                }
            }
        }
    }
    return a.map((row, i) => row[n] / row[i]);
}

/**
 * The level between dark and light that separates them best (Otsu).
 * @param {Uint8Array} img - brightness values
 * @returns {number} the level: dark is at or below it
 */
function otsuLevel(img)
{
    const hist = new Float64Array(256);
    for (const v of img)
    {
        hist[v]++;
    }
    const total = img.length;
    let sum = 0;
    for (let v = 0; v < 256; v++)
    {
        sum += v * hist[v];
    }
    let below = 0;
    let sumBelow = 0;
    let best = -1;
    let level = 127;
    for (let v = 0; v < 256; v++)
    {
        below += hist[v];
        if (below === 0 || below === total)
        {
            continue;
        }
        sumBelow += v * hist[v];
        const m0 = sumBelow / below;
        const m1 = (sum - sumBelow) / (total - below);
        const between = below * (total - below) * (m0 - m1) * (m0 - m1);
        if (between > best)
        {
            best = between;
            level = v;
        }
    }
    return level;
}

/**
 * Distance between two points.
 * @param {{x:number, y:number}} a - a point
 * @param {{x:number, y:number}} b - another
 * @returns {number} the distance
 */
function dist(a, b)
{
    return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * The box around four points, in the scanner's box format.
 * @param {{x:number, y:number}[]} p - points
 * @returns {{x0:number, y0:number, x1:number, y1:number, cx:number, cy:number, size:number}} the box
 */
function boxOf(p)
{
    const x0 = Math.min(...p.map((q) => q.x));
    const x1 = Math.max(...p.map((q) => q.x));
    const y0 = Math.min(...p.map((q) => q.y));
    const y1 = Math.max(...p.map((q) => q.y));
    return { x0: x0, y0: y0, x1: x1, y1: y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
}
