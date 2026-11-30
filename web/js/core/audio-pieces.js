// =====================================================================
//  audio-pieces.js - a whole recorded lesson, in pieces the AI can take
// =====================================================================
// A lesson's recording (Zoom's video, a phone's audio) is far bigger than one request to the AI
// can carry (about 20 MB). The page takes out only the sound, at 16,000 samples a second in one
// channel (enough for speech), and cuts it into pieces of about five minutes, each cut at the
// quietest moment near its place, so that no word is cut in half. Each piece becomes a small WAV
// file (about 9.6 MB) that is transcribed on its own, with its time from the start ("[12:00] ...").
// (Maor, 30 Nov 2026: a real lesson's file was too big for the one request we sent before.)
//
// The browser opens the file (ui/recorder.js); this file is the plain arithmetic, so the tests
// check it without a browser.

/** Settings. */
export const PIECES = Object.freeze({
    RATE: 16000,            // samples a second: speech needs no more
    PIECE_S: 300,           // about five minutes a piece: 9.6 MB of WAV, under the AI's 20 MB
    SEARCH_S: 10,           // a cut moves up to 10 s to the quietest moment around it
    FRAME_S: 0.1,           // the loudness is measured every tenth of a second
    MIN_LAST_S: 20,         // a shorter tail is not a piece of its own: it joins the one before
    SILENT: 0.001           // a piece this quiet (RMS) is silence: it is not sent (the AI may invent words for it)
});

/**
 * Where to cut the sound: the first sample of every piece, and the end.
 * Every cut is the middle of the quietest tenth of a second within SEARCH_S of its place.
 * @param {Float32Array|number[]} samples - the sound, one channel
 * @param {number} rate - samples a second
 * @param {number} [pieceS] - the length of a piece, in seconds
 * @param {number} [searchS] - how far a cut may move to a quiet moment, in seconds
 * @returns {number[]} sample indices: [0, cut1, cut2, ..., length]; piece k is [cuts[k], cuts[k+1])
 */
export function cutPoints(samples, rate, pieceS, searchS)
{
    const n = samples.length;
    if (n === 0)
    {
        return [0];
    }
    const piece = Math.max(1, Math.round((pieceS || PIECES.PIECE_S) * rate));
    const search = Math.max(0, Math.round((searchS === undefined ? PIECES.SEARCH_S : searchS) * rate));
    const frame = Math.max(1, Math.round(PIECES.FRAME_S * rate));
    const minLast = Math.round(PIECES.MIN_LAST_S * rate);
    const cuts = [0];
    let at = piece;
    while (at < n - minLast)
    {
        const from = Math.max(cuts[cuts.length - 1] + frame, at - search);
        const to = Math.min(n - minLast, at + search);
        let best = at;
        let quiet = Infinity;
        for (let f = from; f + frame <= to; f += frame)
        {
            let sum = 0;
            for (let i = f; i < f + frame; i++)
            {
                sum += samples[i] * samples[i];
            }
            if (sum < quiet)
            {
                quiet = sum;
                best = f + Math.floor(frame / 2);
            }
        }
        cuts.push(best);
        at = best + piece;
    }
    cuts.push(n);
    return cuts;
}

/**
 * One channel from several: the average of the channels, for a part of the sound.
 * @param {Array<Float32Array|number[]>} channels - the channels (one or more)
 * @param {number} from - first sample
 * @param {number} to - end (not included)
 * @returns {Float32Array} the part, in one channel
 */
export function mono(channels, from, to)
{
    const out = new Float32Array(Math.max(0, to - from));
    for (const ch of channels)
    {
        for (let i = 0; i < out.length; i++)
        {
            out[i] += ch[from + i] / channels.length;
        }
    }
    return out;
}

/**
 * How loud a part of the sound is (root mean square, 0 = silence, 1 = the loudest).
 * @param {Float32Array|number[]} samples - the part
 * @returns {number} loudness
 */
export function loudness(samples)
{
    if (samples.length === 0)
    {
        return 0;
    }
    let sum = 0;
    for (let i = 0; i < samples.length; i++)
    {
        sum += samples[i] * samples[i];
    }
    return Math.sqrt(sum / samples.length);
}

/**
 * A WAV file of the sound: 16-bit PCM, one channel.
 * @param {Float32Array|number[]} samples - the sound, -1..1
 * @param {number} rate - samples a second
 * @returns {ArrayBuffer} the file's bytes
 */
export function wav(samples, rate)
{
    const n = samples.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const text = (at, s) =>
    {
        for (let i = 0; i < s.length; i++)
        {
            v.setUint8(at + i, s.charCodeAt(i));
        }
    };
    text(0, 'RIFF');
    v.setUint32(4, 36 + n * 2, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    v.setUint32(16, 16, true);          // the size of this part
    v.setUint16(20, 1, true);           // PCM
    v.setUint16(22, 1, true);           // one channel
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true);    // bytes a second
    v.setUint16(32, 2, true);           // bytes a sample
    v.setUint16(34, 16, true);          // bits a sample
    text(36, 'data');
    v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++)
    {
        const x = Math.max(-1, Math.min(1, samples[i]));
        v.setInt16(44 + i * 2, x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff), true);
    }
    return buf;
}
