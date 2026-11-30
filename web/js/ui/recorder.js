// =====================================================================
//  recorder.js - record the lecture and transcribe it piece by piece
// =====================================================================
// WHY pieces of 60 s: sending one 2-hour file at the end is slow and one
// failure loses everything. Each minute the recorder is stopped and
// restarted (so every piece is a complete, playable file), the piece is
// sent to the AI, and its text is stored as transcript/<n>. Students see
// the transcript grow during the lecture. Each piece starts with its time
// from the start of the recording ("[12:00] ..."), like an uploaded Zoom
// transcript, so the summary can name where each topic starts.

import { transcribe } from '../ai/ai.js';
import { GEMINI } from '../ai/gemini.js';
import { clock } from '../core/transcript.js';
import { PIECES, cutPoints, mono, loudness, wav } from '../core/audio-pieces.js';

const PIECE_MS = 60000;
const LANGUAGE = 'he';     // the lecturer teaches in Hebrew (SRS section 9)

/** Records the microphone in 60-second pieces and transcribes each one. */
export class LectureRecorder
{
    /**
     * Creates a recorder for one session.
     * @param {object} store - data layer
     * @param {string} sid - session
     * @param {function(string):void} onStatus - progress messages
     */
    constructor(store, sid, onStatus)
    {
        this.store = store;
        this.sid = sid;
        this.onStatus = onStatus;
        this.stream = null;
        this.recorder = null;
        this.timer = null;
        this.index = Date.now();   // piece numbers stay in order even across restarts
        this.active = false;
        this.startedAt = 0;        // when this recording started (for the time marks)
    }

    /**
     * Starts recording.
     * @returns {Promise<void>}
     */
    async start()
    {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.active = true;
        this.startedAt = Date.now();
        this.recordPiece();
    }

    /** Stops after the current piece. */
    stop()
    {
        this.active = false;
        clearTimeout(this.timer);
        if (this.recorder && this.recorder.state !== 'inactive')
        {
            this.recorder.stop();
        }
        if (this.stream)
        {
            for (const tr of this.stream.getTracks())
            {
                tr.stop();
            }
        }
    }

    /** Records one piece, then sends it and starts the next. */
    recordPiece()
    {
        const chunks = [];
        const rec = new MediaRecorder(this.stream);
        this.recorder = rec;
        const myIndex = this.index++;
        const startSec = (Date.now() - this.startedAt) / 1000;
        rec.ondataavailable = (ev) =>
        {
            if (ev.data.size > 0)
            {
                chunks.push(ev.data);
            }
        };
        rec.onstop = () =>
        {
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            this.sendPiece(myIndex, blob, startSec);
            if (this.active)
            {
                this.recordPiece();
            }
        };
        rec.start();
        this.timer = setTimeout(() =>
        {
            if (rec.state !== 'inactive')
            {
                rec.stop();
            }
        }, PIECE_MS);
    }

    /**
     * Transcribes one piece and stores it.
     * @param {number} index - piece number
     * @param {Blob} blob - audio
     * @param {number} startSec - where this piece starts in the recording
     */
    async sendPiece(index, blob, startSec)
    {
        if (blob.size < 2000)
        {
            return;     // silence or a too-short tail
        }
        try
        {
            this.onStatus('…');
            const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
            const file = new File([blob], 'piece-' + index + '.' + ext, { type: blob.type });
            const text = await transcribe(file, LANGUAGE);
            if (text !== '')
            {
                await this.store.addTranscript(this.sid, index, '[' + clock(startSec) + '] ' + text);
            }
            this.onStatus('✓');
        }
        catch (e)
        {
            this.onStatus(e.message);
        }
    }
}

/**
 * Transcribes an uploaded recording file in one request.
 * @param {object} store - data layer
 * @param {string} sid - session
 * @param {File} file - audio file (up to 18 MB is sent in one request)
 * @returns {Promise<void>}
 */
export async function transcribeUpload(store, sid, file)
{
    const text = await transcribe(file, LANGUAGE);
    await store.addTranscript(sid, Date.now(), text);
}

/** Waits before a piece is sent again (the AI's free plan has a limit a minute). */
const RETRY_WAIT_MS = [10000, 30000];

/**
 * Opens a recording's sound in the browser: the video or audio file's sound, at 16,000 samples a second.
 * @param {File} file - video or audio
 * @returns {Promise<AudioBuffer>} the sound
 */
async function openSound(file)
{
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new Ctx(1, 1, PIECES.RATE);              // its rate is the rate the sound is opened at
    return await ctx.decodeAudioData(await file.arrayBuffer());
}

/**
 * Sends one piece to the AI, again after a short wait when it did not go through.
 * @param {File} piece - a WAV file
 * @param {number[]} waits - how long to wait before each new try (ms)
 * @returns {Promise<{text:?string, error:string}>} the text, or text null and the AI's last answer
 *          when it did not go through (said to the lecturer: 30 Nov 2026, "the AI was busy" hid the reason)
 * @throws {Error} 'no-key' when the AI is not set up (no use trying again)
 */
async function sendWithRetry(piece, waits)
{
    for (let attempt = 0; ; attempt++)
    {
        try
        {
            return { text: await transcribe(piece, LANGUAGE), error: '' };
        }
        catch (e)
        {
            if (e.message === 'no-key')
            {
                throw e;                         // the AI is not set up: no use trying again
            }
            if (attempt >= waits.length)
            {
                return { text: null, error: String(e && e.message || e) };
            }
            await new Promise((done) => setTimeout(done, waits[attempt]));
        }
    }
}

/**
 * Transcribes a whole recorded lesson, a video or an audio file of any length the browser can open
 * (Maor, 30 Nov 2026: a real lesson's file was far bigger than the one request we sent before).
 * The browser takes out the sound and cuts it into pieces of about five minutes, each cut in a quiet
 * moment (core/audio-pieces.js); each piece is transcribed with its time from the start and saved
 * at once, so the transcript grows on the screen and nothing is lost when one piece fails or the
 * lecturer stops. A file the browser cannot open is sent whole when it is small enough.
 * @param {object} store - data layer
 * @param {string} sid - the lesson
 * @param {File} file - video or audio
 * @param {function(number, number, number):void} progress - (piece now (1..), pieces, seconds of sound)
 * @param {function():boolean} stopped - true once the lecturer pressed "Stop"
 * @param {number[]} [waits] - how long to wait before each new try of a piece (ms; a test gives [0, 0])
 * @returns {Promise<{pieces:number, done:number, failed:number, silent:number, saved:number, error:string}>} what was done:
 *          the pieces, those done (silent ones too), failed, silent, those that gave text, and the AI's last refusal
 * @throws {Error} 'cannot-open' when the browser cannot open the sound and the file is too big to send
 */
export async function transcribeRecording(store, sid, file, progress, stopped, waits = RETRY_WAIT_MS)
{
    let sound = null;
    try
    {
        sound = await openSound(file);
    }
    catch (e)
    {
        if (file.size <= GEMINI.MAX_INLINE_BYTES)
        {
            progress(1, 1, 0);
            await transcribeUpload(store, sid, file);
            return { pieces: 1, done: 1, failed: 0, silent: 0, saved: 1, error: '' };
        }
        throw new Error('cannot-open');
    }
    const channels = [];
    for (let c = 0; c < sound.numberOfChannels; c++)
    {
        channels.push(sound.getChannelData(c));
    }
    const rate = sound.sampleRate;
    const cuts = cutPoints(channels[0], rate);
    const pieces = cuts.length - 1;
    const base = Date.now();                 // the pieces keep their order among the lesson's transcript
    let done = 0;
    let failed = 0;
    let silent = 0;
    let saved = 0;
    let error = '';
    for (let k = 0; k < pieces && !stopped(); k++)
    {
        progress(k + 1, pieces, sound.duration);
        const part = mono(channels, cuts[k], cuts[k + 1]);
        if (loudness(part) < PIECES.SILENT)
        {
            done++;
            silent++;
            continue;                         // silence: nothing to send
        }
        const sent = await sendWithRetry(new File([wav(part, rate)], 'piece-' + (k + 1) + '.wav', { type: 'audio/wav' }), waits);
        if (sent.text === null)
        {
            failed++;
            error = sent.error;
            continue;
        }
        if (sent.text.trim() !== '')
        {
            await store.addTranscript(sid, base + k, '[' + clock(cuts[k] / rate) + '] ' + sent.text.trim());
            saved++;
        }
        done++;
    }
    return { pieces: pieces, done: done, failed: failed, silent: silent, saved: saved, error: error };
}
