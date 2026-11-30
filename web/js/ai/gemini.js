// =====================================================================
//  gemini.js - Google Gemini (free tier), the project's AI provider
// =====================================================================
// Two jobs: speech to text (Hebrew) and chat (summary, homework review).
// The key is passed in by ai.js (built in, never typed by the lecturer).
// Model names checked with this key against the models list (25 Nov 2026).

/** Models and limits. */
export const GEMINI = Object.freeze({
    BASE: 'https://generativelanguage.googleapis.com/v1beta/models/',
    MODEL: 'gemini-3.5-flash',              // answers in Hebrew; tested 25 Nov 2026
    MAX_INLINE_BYTES: 18 * 1024 * 1024      // audio sent inside the request (Gemini limit 20 MB)
});

/**
 * Turns OpenAI-style messages into a Gemini request body.
 * system -> systemInstruction, assistant -> role "model".
 * @param {{role:string, content:string}[]} messages - the conversation
 * @param {boolean} [json] - true to ask for a JSON answer
 * @returns {object} the request body
 */
export function toGeminiBody(messages, json)
{
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = messages.filter((m) => m.role !== 'system').map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
    }));
    const body = { contents: contents, generationConfig: { temperature: 0.3 } };
    if (json)
    {
        body.generationConfig.responseMimeType = 'application/json';
    }
    if (system !== '')
    {
        body.systemInstruction = { parts: [{ text: system }] };
    }
    return body;
}

/**
 * Reads the text out of a Gemini answer.
 * @param {object} data - the response body
 * @returns {string} the text ('' when the model returned nothing)
 */
export function textOf(data)
{
    const c = data.candidates && data.candidates[0];
    if (!c || !c.content || !c.content.parts)
    {
        return '';
    }
    return c.content.parts.map((p) => p.text || '').join('').trim();
}

/**
 * Asks Gemini.
 * @param {string|function} key - the API key, or a sender function
 * @param {{role:string, content:string}[]} messages - the conversation
 * @param {{json?:boolean, check?:string}} [opts] - json: ask for a JSON answer; check: the assignment
 *        a student's check belongs to (the Worker counts it against the daily limit)
 * @returns {Promise<string>} the answer
 */
export async function geminiChat(key, messages, opts)
{
    const o = opts || {};
    return textOf(await call(key, toGeminiBody(messages, o.json === true), o.check ? { check: o.check } : null));
}

/**
 * Transcribes audio with Gemini (the audio goes inside the request).
 * @param {string|function} key - the API key, or a sender function
 * @param {Blob} audio - a recording
 * @param {string} language - ISO code, 'he' for Hebrew
 * @returns {Promise<string>} the text
 */
export async function geminiTranscribe(key, audio, language)
{
    if (audio.size > GEMINI.MAX_INLINE_BYTES)
    {
        throw new Error('file-too-large');
    }
    const data = await base64Of(audio);
    return textOf(await call(key, transcribeBody(data, (audio.type || 'audio/webm').split(';')[0], language)));
}

/**
 * The request for one recording or piece. A speech-to-text job, not a conversation: the live test of
 * 30 Nov 2026 (35 minutes of unclear, machine-made speech) got invented sentences and a chatty "sorry,
 * could you ask again?" from a light model, so the model is told to write only what is said, to mark
 * what it cannot hear, and to write nothing when there is no clear speech.
 * @param {string} data - the sound, base64
 * @param {string} mime - its type, such as audio/wav
 * @param {string} language - ISO code, 'he' for Hebrew
 * @returns {object} the request body
 */
export function transcribeBody(data, mime, language)
{
    const lang = language === 'he' ? 'Hebrew' : 'the spoken language';
    const unclear = language === 'he' ? '[לא ברור]' : '[unclear]';
    return {
        systemInstruction: { parts: [{ text: 'You are a speech-to-text engine, not a chat assistant. Write only the words that are ' +
            'actually spoken in the recording, in their order. Where the speech cannot be understood, write ' + unclear +
            ' instead of guessing. Never invent, complete, summarise, translate, answer, greet or comment. ' +
            'If there is no clear speech at all, output nothing.' }] },
        contents: [{
            role: 'user',
            parts: [
                { text: 'Transcribe this lecture recording word by word in ' + lang + '. Output only the transcript.' },
                { inline_data: { mime_type: mime, data: data } }
            ]
        }],
        generationConfig: { temperature: 0 }
    };
}

/**
 * Asks Gemini about a picture (used to find faces in the class photo).
 * @param {string|function} key - the API key, or a sender function
 * @param {string} prompt - what to do
 * @param {string} base64 - the picture (JPEG, base64 without prefix)
 * @param {boolean} json - true to ask for a JSON answer
 * @returns {Promise<string>} the answer text
 */
export async function geminiVision(key, prompt, base64, json)
{
    return textOf(await call(key, visionBody(prompt, base64, json)));
}

/**
 * The request body for a question about a picture.
 * @param {string} prompt - what to do
 * @param {string} base64 - JPEG, base64
 * @param {boolean} json - JSON answer
 * @returns {object} body
 */
export function visionBody(prompt, base64, json)
{
    const config = { temperature: 0 };
    if (json)
    {
        config.responseMimeType = 'application/json';
    }
    return {
        contents: [{
            role: 'user',
            parts: [{ inline_data: { mime_type: 'image/jpeg', data: base64 } }, { text: prompt }]
        }],
        generationConfig: config
    };
}

/**
 * Sends a request to generateContent and turns errors into exceptions with Google's message.
 * @param {string|function(object):Promise<object>} auth - the API key, or a sender
 *        function (the Cloudflare Worker route: the key never reaches this browser)
 * @param {object} body - request body
 * @param {{check:string}|null} [extra] - context for the Worker (a student's check)
 * @returns {Promise<object>} the response body
 */
async function call(auth, body, extra)
{
    if (typeof auth === 'function')
    {
        return auth(body, extra || null);
    }
    const res = await fetch(GEMINI.BASE + GEMINI.MODEL + ':generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return answerOf(res);
}

/**
 * Reads a generateContent answer (direct or through the Worker).
 * @param {Response} res - HTTP response
 * @returns {Promise<object>} the body
 * @throws {Error} Google's (or the Worker's) message
 */
export async function answerOf(res)
{
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
    {
        throw new Error(data.error && data.error.message ? data.error.message : 'HTTP ' + res.status);
    }
    return data;
}

/**
 * Reads a Blob as base64 (without the "data:...;base64," prefix).
 * @param {Blob} blob - data
 * @returns {Promise<string>} base64
 */
function base64Of(blob)
{
    return new Promise((resolve, reject) =>
    {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
    });
}
