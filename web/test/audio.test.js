// Tests of a whole recorded lesson in pieces (web/js/core/audio-pieces.js; Maor, 30 Nov 2026): where
// the sound is cut, that every piece fits one request to the AI, the WAV file each piece becomes,
// and that silence is not sent. The browser's own opening of the file is tested in the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PIECES, cutPoints, mono, loudness, wav } from '../js/core/audio-pieces.js';
import { GEMINI } from '../js/ai/gemini.js';

/**
 * Made-up "speech": a loud tone, with silence in the given stretches.
 * @param {number} seconds - the length
 * @param {number} rate - samples a second
 * @param {Array<[number, number]>} quiet - [from, to] seconds of silence
 * @returns {Float32Array} the sound
 */
function speech(seconds, rate, quiet)
{
    const out = new Float32Array(Math.round(seconds * rate));
    for (let i = 0; i < out.length; i++)
    {
        const s = i / rate;
        out[i] = quiet.some(([a, b]) => s >= a && s < b) ? 0 : 0.5 * Math.sin(i * 0.7) + 0.2 * Math.sin(i * 0.13);
    }
    return out;
}

test('TC-AU-1 a whole lesson is cut every five minutes, in the quiet moment next to each place: no word is cut in half', () =>
{
    const rate = 200;                                       // the cutting does not depend on the rate
    const quiet = [[297.0, 297.5], [603.4, 603.9], [905.0, 905.5]];
    const cuts = cutPoints(speech(17 * 60, rate, quiet), rate);
    assert.equal(cuts.length, 5, 'four pieces: 0, ~5, ~10, ~15 minutes, and the end');
    assert.equal(cuts[0], 0);
    assert.equal(cuts[cuts.length - 1], 17 * 60 * rate);
    quiet.forEach(([a, b], k) =>
    {
        const s = cuts[k + 1] / rate;
        assert.ok(s >= a && s <= b, 'cut ' + (k + 1) + ' at ' + s + ' s is in the silence ' + a + '-' + b);
    });
});

test('TC-AU-2 a short recording is one piece, and a short tail joins the piece before it', () =>
{
    const rate = 100;
    assert.deepEqual(cutPoints(new Float32Array(0), rate), [0], 'no sound: no piece');
    assert.deepEqual(cutPoints(speech(90, rate, []), rate), [0, 90 * rate], 'a minute and a half: one piece');
    assert.equal(cutPoints(speech(310, rate, []), rate).length, 2, '5:10 is one piece: its last 10 s are too short for a piece');
    assert.equal(cutPoints(speech(340, rate, []), rate).length, 3, '5:40 is two pieces');
});

test('TC-AU-3 every piece of a three-hour lesson fits one request to the AI', () =>
{
    const rate = 50;
    const n = 3 * 3600 * rate;
    const sound = new Float32Array(n);
    for (let i = 0; i < n; i++)
    {
        sound[i] = Math.sin(i * 0.37) * (0.3 + 0.2 * Math.sin(i / 997));     // never silent: the cuts may move anywhere
    }
    const cuts = cutPoints(sound, rate);
    let longest = 0;
    for (let k = 0; k + 1 < cuts.length; k++)
    {
        assert.ok(cuts[k + 1] > cuts[k], 'the pieces follow each other');
        longest = Math.max(longest, (cuts[k + 1] - cuts[k]) / rate);
    }
    assert.ok(longest <= PIECES.PIECE_S + PIECES.SEARCH_S + PIECES.MIN_LAST_S, 'the longest piece is ' + longest + ' s');
    const bytes = 44 + 2 * Math.ceil(longest * PIECES.RATE);              // its WAV at the real rate
    assert.ok(bytes <= GEMINI.MAX_INLINE_BYTES, 'the longest piece is ' + bytes + ' bytes of WAV');
    assert.ok(cuts.length - 1 >= 34 && cuts.length - 1 <= 37, 'about 36 pieces of five minutes: ' + (cuts.length - 1));
});

test('TC-AU-4 each piece becomes a WAV file: 16-bit, one channel, the channels averaged', () =>
{
    const left = Float32Array.from([0, 1, -1, 0.5]);
    const right = Float32Array.from([0, 0, -1, -0.5]);
    const one = mono([left, right], 1, 4);
    assert.deepEqual(Array.from(one), [0.5, -1, 0]);
    const buf = wav(Float32Array.from([0, 1, -1, 2, -2]), 16000);
    const v = new DataView(buf);
    const text = (at, len) => String.fromCharCode(...new Uint8Array(buf, at, len));
    assert.equal(text(0, 4), 'RIFF');
    assert.equal(text(8, 4), 'WAVE');
    assert.equal(text(36, 4), 'data');
    assert.equal(buf.byteLength, 44 + 5 * 2);
    assert.equal(v.getUint32(4, true), buf.byteLength - 8);
    assert.equal(v.getUint16(22, true), 1, 'one channel');
    assert.equal(v.getUint32(24, true), 16000);
    assert.equal(v.getUint16(34, true), 16, '16 bits');
    assert.deepEqual([0, 1, 2, 3, 4].map((i) => v.getInt16(44 + i * 2, true)), [0, 32767, -32768, 32767, -32768], 'too loud is clipped, not wrapped');
});

test('TC-AU-5 silence is not sent to the AI (it may invent words for it), speech is', () =>
{
    assert.equal(loudness(new Float32Array(1000)), 0);
    assert.ok(loudness(speech(1, 1000, [])) > 0.1);
    assert.ok(loudness(Float32Array.from({ length: 1000 }, () => 0.0002)) < PIECES.SILENT, 'a hiss is silence');
    assert.ok(loudness(Float32Array.from({ length: 1000 }, (x, i) => 0.01 * Math.sin(i))) > PIECES.SILENT, 'a quiet voice is not');
});
