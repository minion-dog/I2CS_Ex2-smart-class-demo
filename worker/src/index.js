// =====================================================================
//  SmartClass AI Worker (Cloudflare Workers, free plan)
// =====================================================================
// Decision (ours, 25 Nov 2026): the Gemini key must be built in but
// private. In a website, any key the browser holds can be read, so the
// key lives ONLY here, as a Worker secret (GEMINI_KEY). Nobody types it.
//
// Every request:
//   1. comes from our site (Origin in ALLOWED_ORIGINS),
//   2. carries the user's Firebase sign-in token,
//   3. the Worker asks Firestore, WITH THAT TOKEN, who this is. Firestore
//      checks the token's signature and our security rules, so the Worker
//      needs no crypto of its own.
//   4. Only then the Worker adds the key and forwards to Gemini.
//
// Two kinds of users (decision 28 Nov 2026):
//   - A lecturer may ask anything: transcript, summary, quiz, class photo. A lecturer is
//     an account that Firestore lets read its own document in staff/: staff/{e-mail}
//     (added on the site, since 29 Nov 2026) or staff/{uid} (made by hand).
//   - A student may only run the homework check, and only 5 times a day per
//     assignment. The request names its assignment in the X-SmartClass-Check
//     header; before calling Gemini the Worker adds 1 to
//     assignments/{a}/checks/{uid} with the student's own token. The rules
//     accept that step only from a student of the class, only "+1", only up to
//     5 a day. So the limit holds even if somebody changes the page's code.
//     A check is text only, has a size limit, and always answers in JSON.
// Visitors and other sites get 401/403 and never touch the key.
//
// Decision 90 (30 Nov 2026, Maor: "the AI just needs to work"): on the live site Google answered
// "This model is currently experiencing high demand" for every request, and a recording got no
// answer at all for 100 s (Cloudflare gave 524). So the Worker no longer depends on one model:
// it asks the main model (MODEL), and when that one is busy, over its free limit, gone, or silent
// for 35 s, it asks the next model of FALLBACK_MODELS, all with the same key and the same request,
// and all within 95 s. A wrong request or key (400, 401, 403) is not tried again: every model
// would refuse it the same way. The answer says which model answered (X-SmartClass-Model) and
// what each one said (X-SmartClass-Tried), so a problem can be seen without logs. When the Worker
// also has a GROQ_KEY secret (Maor added one), Groq is the last turn: Whisper for a recording, a chat
// model for text (not for pictures), with 20 s kept free for it.
//
// Decision 91 (30 Nov 2026, Maor): "transcribe from the link". A lecturer's GET /drive?id=<file id>
// downloads a Google Drive file shared as "anyone with the link" and passes it on to the page as it
// comes (nothing is kept, nothing is read): Google's download address does not let another site's page
// read the file itself. Lecturers only, Drive only, and a file that is not public is said so.

/** Limits. */
export const LIMITS = Object.freeze({
    MAX_BODY_BYTES: 26 * 1024 * 1024,   // the lecturer: an 18 MB recording in base64 fits
    MAX_CHECK_BYTES: 500 * 1024,        // a student's check: the sheet + the work + the class sentences, text only
    CHECK_OUTPUT_TOKENS: 16000,         // the longest answer of a check
    CHECKS_PER_DAY: 5,                  // the same number as in firestore.rules and web/js/core/assignments.js
    DAY_MS: 24 * 3600 * 1000,
    PER_MINUTE: 30,                     // requests per user per minute
    CHECK_TTL_MS: 5 * 60 * 1000,        // a lecturer check is reused for 5 minutes
    FIRST_MS: 35 * 1000,                // the main model's time before the next one is asked
    NEXT_MS: 25 * 1000,                 // each next model's time
    ALL_MS: 95 * 1000,                  // all the models together: under the 100 s after which we saw 524
    MIN_TRY_MS: 3 * 1000,               // less time than this left: no new model is asked
    GROQ_MS: 20 * 1000,                 // each Groq model's time (kept free for it at the end)
    BODY_KEYS: ['contents', 'systemInstruction', 'generationConfig']
});

/** The header that names the assignment of a student's check. */
export const CHECK_HEADER = 'X-SmartClass-Check';

/** The models asked after the main one (env.MODEL), in this order; env.FALLBACK_MODELS (a comma list) replaces them. */
// Order from the live test (30 Nov 2026, 20:00): 3.5-flash-lite answered a recording while 3.5-flash, 3.8-flash
// and 3.6-flash were busy or silent, so the light model comes right after the main one.
export const FALLBACK_MODELS = Object.freeze(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-3.6-flash']);

/** The answer's headers: the model that answered, and what each model that was asked said. */
export const MODEL_HEADER = 'X-SmartClass-Model';
export const TRIED_HEADER = 'X-SmartClass-Tried';

/** Groq, the last turn when the Worker has a GROQ_KEY (decision 90): Whisper hears Hebrew; the chat models answer text. */
export const GROQ = Object.freeze({
    BASE: 'https://api.groq.com/openai/v1/',
    AUDIO_MODEL: 'whisper-large-v3',
    CHAT_MODELS: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'],
    MAX_TOKENS: 16000
});

/** The lecturer's download of a public Google Drive file (decision 91): the path, the file id, Google's address. */
export const DRIVE_PATH = '/drive';
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;
const DRIVE_DOWNLOAD = 'https://drive.usercontent.google.com/download?export=download&confirm=t&id=';

/** Google's answers after which another model may answer: gone, too many requests, busy or down, too slow. */
const TRY_NEXT = new Set([404, 408, 429, 500, 502, 503, 504, 524]);
const MODEL_NAME = /^[a-z0-9][a-z0-9.-]{0,63}$/;

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const FIRESTORE_BASE = 'https://firestore.googleapis.com/v1/';
const ID = /^[A-Za-z0-9_-]{1,64}$/;      // an assignment id
const EMAIL = /^[^@/\s]{1,64}@[^@/\s]{1,120}$/;   // the name of a lecturer's document (no "/": it goes into an address)
const checked = new Map();              // token -> {uid, until}
const counts = new Map();               // uid -> {minute, n}

export default {
    /**
     * Cloudflare entry point.
     * @param {Request} request - incoming request
     * @param {object} env - GEMINI_KEY and GROQ_KEY (secrets), FIREBASE_PROJECT, ALLOWED_ORIGINS, MODEL, FALLBACK_MODELS
     * @returns {Promise<Response>} answer
     */
    async fetch(request, env)
    {
        return handle(request, env, fetch);
    }
};

/**
 * The whole Worker, with fetch passed in so tests can fake Google.
 * @param {Request} request - incoming request
 * @param {object} env - settings and the secret key
 * @param {function} send - fetch
 * @param {object} [times] - FIRST_MS, NEXT_MS, ALL_MS, MIN_TRY_MS (tests give short ones; LIMITS otherwise)
 * @returns {Promise<Response>} answer
 */
export async function handle(request, env, send, times)
{
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env.ALLOWED_ORIGINS);
    if (cors === null)
    {
        return json({ error: { message: 'origin not allowed' } }, 403, {});
    }
    if (request.method === 'OPTIONS')
    {
        return new Response(null, { status: 204, headers: cors });
    }
    const drive = request.method === 'GET' && new URL(request.url).pathname === DRIVE_PATH;
    if (request.method !== 'POST' && !drive)
    {
        return json({ error: { message: 'POST only' } }, 405, cors);
    }
    if (!env.GEMINI_KEY)
    {
        return json({ error: { message: 'the Worker has no GEMINI_KEY secret' } }, 500, cors);
    }
    const token = bearer(request.headers.get('Authorization'));
    const claims = token ? tokenClaims(token) : null;
    if (claims === null || claims.aud !== env.FIREBASE_PROJECT || claims.exp * 1000 < Date.now())
    {
        return json({ error: { message: 'sign in first' } }, 401, cors);
    }
    const uid = claims.user_id || claims.sub;
    if (drive)
    {
        return driveFile(request, token, claims, uid, env, send, cors);
    }
    const assignment = request.headers.get(CHECK_HEADER) || '';
    const isCheck = assignment !== '';
    if (isCheck && !ID.test(assignment))
    {
        return json({ error: { message: 'bad request' } }, 400, cors);
    }
    if (!isCheck && !await isLecturer(token, claims, env.FIREBASE_PROJECT, send))
    {
        return json({ error: { message: 'lecturer only' } }, 403, cors);
    }
    if (!underLimit(uid, Date.now()))
    {
        return json({ error: { message: 'too many requests, wait a minute' } }, 429, cors);
    }
    const max = isCheck ? LIMITS.MAX_CHECK_BYTES : LIMITS.MAX_BODY_BYTES;
    if (Number(request.headers.get('Content-Length') || 0) > max)
    {
        return json({ error: { message: 'request too large' } }, 413, cors);
    }
    let body;
    try
    {
        const raw = await request.text();
        if (raw.length > max)                      // characters never outnumber bytes
        {
            return json({ error: { message: 'request too large' } }, 413, cors);
        }
        body = cleanBody(JSON.parse(raw));
        if (isCheck)
        {
            body = checkBody(body);
        }
    }
    catch (e)
    {
        return json({ error: { message: 'bad request' } }, 400, cors);
    }
    if (isCheck)
    {
        // Count the check BEFORE the AI is called, so a refused or repeated request costs nothing.
        const counted = await countCheck(token, uid, assignment, env.FIREBASE_PROJECT, send, Date.now());
        if (counted === 'limit')
        {
            return json({ error: { message: 'check-limit' } }, 429, cors);
        }
        if (counted !== 'ok')
        {
            return json({ error: { message: 'students of the class only' } }, 403, cors);
        }
    }
    const answer = await askModels(JSON.stringify(body), body, env, send, times || LIMITS);
    return new Response(answer.text, {
        status: answer.status,
        headers: { ...cors, 'Content-Type': 'application/json', [MODEL_HEADER]: answer.model, [TRIED_HEADER]: answer.tried.join('; ') }
    });
}

/**
 * The models to ask, in order: the main one, then the fallbacks (decision 90). Names that are
 * not model names are left out, and a model is asked once.
 * @param {{MODEL?:string, FALLBACK_MODELS?:string}} env - settings
 * @returns {string[]} model names
 */
export function modelsOf(env)
{
    const next = env.FALLBACK_MODELS !== undefined ? String(env.FALLBACK_MODELS).split(',') : FALLBACK_MODELS;
    const all = [env.MODEL || 'gemini-3.5-flash'].concat(next).map((m) => String(m).trim()).filter((m) => MODEL_NAME.test(m));
    return all.filter((m, i) => all.indexOf(m) === i);
}

/**
 * Asks the models one after another until one answers (decision 90): the Gemini models, then,
 * when the Worker has a GROQ_KEY, Groq (Maor added it the same evening): Whisper for a recording,
 * a chat model for text. Groq is not asked about pictures. The Gemini request is the same text
 * every time, so a big recording is turned into text once.
 * @param {string} payload - the Gemini request body, as JSON text
 * @param {object} body - the same body (Groq's request is built from it)
 * @param {object} env - MODEL, FALLBACK_MODELS, GEMINI_KEY, GROQ_KEY
 * @param {function} send - fetch
 * @param {{FIRST_MS:number, NEXT_MS:number, ALL_MS:number, MIN_TRY_MS:number, GROQ_MS:number}} times - how long to wait
 * @returns {Promise<{status:number, text:string, model:string, tried:string[]}>} the answer to pass on:
 *          the first good one; else the first refusal from a model that exists; else "no answer in time"
 */
export async function askModels(payload, body, env, send, times)
{
    const tries = modelsOf(env).map((m, i) => ({
        name: m, ms: i === 0 ? times.FIRST_MS : times.NEXT_MS, groq: false,
        call: (signal) => send(GEMINI_BASE + m + ':generateContent', {
            method: 'POST',
            headers: { 'x-goog-api-key': env.GEMINI_KEY, 'Content-Type': 'application/json' },
            body: payload, signal: signal
        }).then(async (res) => ({ status: res.status, text: await res.text() }))
    })).concat(env.GROQ_KEY ? groqTries(body, env.GROQ_KEY, send, times.GROQ_MS) : []);
    const reserve = tries.some((t) => t.groq) ? times.GROQ_MS : 0;      // Groq always gets its turn
    const start = Date.now();
    const tried = [];
    let kept = null;
    for (const t of tries)
    {
        const left = times.ALL_MS - (Date.now() - start) - (t.groq ? 0 : reserve);
        const wait = Math.min(t.ms, left);
        if (wait < times.MIN_TRY_MS)
        {
            continue;
        }
        const got = await withTime(t.call, wait);
        tried.push(t.name + ' ' + (got ? got.status : 'no answer'));
        if (got && ((got.status >= 200 && got.status < 300) || !TRY_NEXT.has(got.status)))
        {
            return { status: got.status, text: got.text, model: t.name, tried: tried };
        }
        if (got && (kept === null || (kept.status === 404 && got.status !== 404)))
        {
            kept = got;
        }
    }
    if (kept !== null)
    {
        return { status: kept.status, text: kept.text, model: '', tried: tried };
    }
    return {
        status: 504,
        text: JSON.stringify({ error: { message: 'The AI did not answer in time. Try again in a few minutes.' } }),
        model: '', tried: tried
    };
}

/**
 * Runs one request, given up after ms.
 * @param {function(AbortSignal):Promise<{status:number, text:string}>} call - the request
 * @param {number} ms - how long to wait for the whole answer
 * @returns {Promise<{status:number, text:string}|null>} the answer, or null when none came in time
 */
async function withTime(call, ms)
{
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ms);
    try
    {
        return await call(stop.signal);
    }
    catch (e)
    {
        return null;                               // too slow (stopped), or no connection
    }
    finally
    {
        clearTimeout(timer);
    }
}

/**
 * Groq's turns for a Gemini request: a recording goes to Whisper, text goes to the chat models;
 * a picture gets none. Each answer is turned back into Gemini's shape, so the page reads it as usual.
 * @param {object} body - the Gemini request body (clean)
 * @param {string} key - GROQ_KEY
 * @param {function} send - fetch
 * @param {number} ms - each turn's time
 * @returns {object[]} tries ({name, ms, groq, call})
 */
export function groqTries(body, key, send, ms)
{
    const parts = body.contents.flatMap((c) => c.parts || []);
    const media = parts.filter((p) => p && (p.inline_data || p.inlineData));
    const auth = { 'Authorization': 'Bearer ' + key };
    if (media.length === 1 && /^audio\//.test(mimeOf(media[0])))
    {
        const said = parts.map((p) => p.text || '').join(' ');
        return [{
            name: 'groq ' + GROQ.AUDIO_MODEL, ms: ms, groq: true,
            call: async (signal) =>
            {
                const form = new FormData();
                const mime = mimeOf(media[0]);
                const ext = (mime.split('/')[1] || 'wav').replace('x-', '').replace('mpeg', 'mp3');
                form.append('file', new Blob([bytesOf((media[0].inline_data || media[0].inlineData).data)], { type: mime }), 'piece.' + ext);
                form.append('model', GROQ.AUDIO_MODEL);
                form.append('response_format', 'json');
                form.append('temperature', '0');
                if (/Hebrew/.test(said))
                {
                    form.append('language', 'he');
                }
                const res = await send(GROQ.BASE + 'audio/transcriptions', { method: 'POST', headers: auth, body: form, signal: signal });
                const data = await res.json().catch(() => ({}));
                return res.ok ? { status: 200, text: geminiShape(data.text || '') } : { status: res.status, text: JSON.stringify(data) };
            }
        }];
    }
    if (media.length > 0)
    {
        return [];                                   // a picture: Gemini only
    }
    const config = body.generationConfig || {};
    const messages = [];
    if (body.systemInstruction)
    {
        messages.push({ role: 'system', content: (body.systemInstruction.parts || []).map((p) => p.text || '').join('\n') });
    }
    for (const c of body.contents)
    {
        messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: (c.parts || []).map((p) => p.text || '').join('\n') });
    }
    return GROQ.CHAT_MODELS.map((m) => ({
        name: 'groq ' + m, ms: ms, groq: true,
        call: async (signal) =>
        {
            const ask = { model: m, messages: messages, temperature: typeof config.temperature === 'number' ? config.temperature : 0.3 };
            if (config.responseMimeType === 'application/json')
            {
                ask.response_format = { type: 'json_object' };
            }
            if (typeof config.maxOutputTokens === 'number')
            {
                ask.max_completion_tokens = Math.min(config.maxOutputTokens, GROQ.MAX_TOKENS);
            }
            const res = await send(GROQ.BASE + 'chat/completions', {
                method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(ask), signal: signal
            });
            const data = await res.json().catch(() => ({}));
            const text = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content || '' : '';
            return res.ok ? { status: 200, text: geminiShape(text) } : { status: res.status, text: JSON.stringify(data) };
        }
    }));
}

/**
 * The MIME type of an inline part (Gemini takes both spellings).
 * @param {object} part - a part with inline_data or inlineData
 * @returns {string} the type
 */
function mimeOf(part)
{
    const d = part.inline_data || part.inlineData || {};
    return String(d.mime_type || d.mimeType || '');
}

/**
 * Base64 to bytes.
 * @param {string} b64 - base64
 * @returns {Uint8Array} bytes
 */
function bytesOf(b64)
{
    if (typeof Uint8Array.fromBase64 === 'function')
    {
        return Uint8Array.fromBase64(b64);
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++)
    {
        out[i] = bin.charCodeAt(i);
    }
    return out;
}

/**
 * A text in the shape of a Gemini answer, so the page reads Groq's answer the same way.
 * @param {string} text - the answer
 * @returns {string} JSON text
 */
function geminiShape(text)
{
    return JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: text }] } }] });
}

/**
 * A lecturer's download of a public Google Drive file, passed on as it comes (decision 91).
 * @param {Request} request - GET /drive?id=...
 * @param {string} token - the lecturer's Firebase ID token
 * @param {object} claims - its payload (not trusted)
 * @param {string} uid - the user id in it
 * @param {object} env - FIREBASE_PROJECT
 * @param {function} send - fetch
 * @param {object} cors - the CORS headers
 * @returns {Promise<Response>} the file, or a short JSON refusal
 */
async function driveFile(request, token, claims, uid, env, send, cors)
{
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!DRIVE_ID.test(id))
    {
        return json({ error: { message: 'bad request' } }, 400, cors);
    }
    if (!await isLecturer(token, claims, env.FIREBASE_PROJECT, send))
    {
        return json({ error: { message: 'lecturer only' } }, 403, cors);
    }
    if (!underLimit(uid, Date.now()))
    {
        return json({ error: { message: 'too many requests, wait a minute' } }, 429, cors);
    }
    let res;
    try
    {
        res = await send(DRIVE_DOWNLOAD + id, { redirect: 'follow' });
    }
    catch (e)
    {
        return json({ error: { message: 'drive-unreachable' } }, 502, cors);
    }
    const type = (res.headers.get('Content-Type') || '').split(';')[0].trim();
    if (res.status === 403 || res.status === 404 || type === 'text/html')
    {
        return json({ error: { message: 'drive-not-public' } }, 403, cors);   // a sign-in page or "no access", not the file
    }
    if (!res.ok)
    {
        return json({ error: { message: 'drive-' + res.status } }, 502, cors);
    }
    const headers = { ...cors, 'Content-Type': type || 'application/octet-stream', 'Cache-Control': 'no-store' };
    if (res.headers.get('Content-Length'))
    {
        headers['Content-Length'] = res.headers.get('Content-Length');
    }
    return new Response(res.body, { status: 200, headers: headers });
}

/**
 * CORS headers for an allowed origin, or null.
 * @param {string} origin - request Origin
 * @param {string} allowed - comma-separated list
 * @returns {object|null} headers
 */
export function corsHeaders(origin, allowed)
{
    const list = String(allowed || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!list.includes(origin))
    {
        return null;
    }
    return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, ' + CHECK_HEADER,
        'Access-Control-Expose-Headers': MODEL_HEADER + ', ' + TRIED_HEADER,
        'Access-Control-Max-Age': '600',
        'Vary': 'Origin'
    };
}

/**
 * Reads the payload of a Firebase ID token WITHOUT trusting it (Firestore checks
 * the signature in isLecturer).
 * @param {string} token - JWT
 * @returns {object|null} claims
 */
export function tokenClaims(token)
{
    const parts = token.split('.');
    if (parts.length !== 3)
    {
        return null;
    }
    try
    {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)));
    }
    catch (e)
    {
        return null;
    }
}

/**
 * Keeps only the fields Gemini needs (no tools, no other models).
 * @param {object} body - request body
 * @returns {object} clean body
 */
export function cleanBody(body)
{
    if (!body || !Array.isArray(body.contents) || body.contents.length === 0)
    {
        throw new Error('no contents');
    }
    const out = {};
    for (const k of LIMITS.BODY_KEYS)
    {
        if (body[k] !== undefined)
        {
            out[k] = body[k];
        }
    }
    return out;
}

/**
 * Narrows a student's check: text parts only (no pictures or recordings through
 * this route), a JSON answer, a limited answer length.
 * @param {object} body - a clean body (from cleanBody)
 * @returns {object} the body that is sent to Gemini
 * @throws {Error} when a part is not plain text
 */
export function checkBody(body)
{
    const textOnly = (parts) => Array.isArray(parts) && parts.length > 0
        && parts.every((p) => p && typeof p.text === 'string' && Object.keys(p).length === 1);
    if (!body.contents.every((c) => c && textOnly(c.parts)))
    {
        throw new Error('text only');
    }
    if (body.systemInstruction !== undefined && !textOnly(body.systemInstruction && body.systemInstruction.parts))
    {
        throw new Error('text only');
    }
    const asked = body.generationConfig ? body.generationConfig.temperature : undefined;
    return {
        ...body,
        generationConfig: {
            temperature: typeof asked === 'number' ? Math.min(Math.max(asked, 0), 1) : 0.3,
            responseMimeType: 'application/json',
            maxOutputTokens: LIMITS.CHECK_OUTPUT_TOKENS
        }
    };
}

/**
 * Adds 1 to the student's counter of AI checks for this assignment, today.
 * Both steps use the student's own token, so Firestore's rules decide: the
 * counter moves only for a student of the class, on an assignment that exists.
 * @param {string} token - the student's Firebase ID token
 * @param {string} uid - user id from the token
 * @param {string} assignment - assignment id
 * @param {string} project - Firebase project id
 * @param {function} send - fetch
 * @param {number} now - ms
 * @returns {Promise<string>} 'ok' | 'limit' (5 used today) | 'refused'
 */
export async function countCheck(token, uid, assignment, project, send, now)
{
    if (!uid || !/^[A-Za-z0-9]+$/.test(uid))
    {
        return 'refused';
    }
    const url = FIRESTORE_BASE + 'projects/' + project + '/databases/(default)/documents/assignments/'
        + assignment + '/checks/' + uid;
    const auth = { 'Authorization': 'Bearer ' + token };
    const read = await send(url, { headers: auth });
    let used = 0;
    const day = Math.floor(now / LIMITS.DAY_MS);
    if (read.status === 200)
    {
        const fields = (await read.json().catch(() => ({}))).fields || {};
        used = numberOf(fields.day) === day ? numberOf(fields.n) : 0;
    }
    else if (read.status !== 404)                 // 404 = no check yet; anything else = not allowed
    {
        return 'refused';
    }
    if (used >= LIMITS.CHECKS_PER_DAY)
    {
        return 'limit';
    }
    const write = await send(url, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { day: { integerValue: String(day) }, n: { integerValue: String(used + 1) } } })
    });
    return write.status === 200 ? 'ok' : 'refused';
}

/**
 * A number out of a Firestore REST value.
 * @param {{integerValue?:string, doubleValue?:number}|undefined} v - value
 * @returns {number} the number, 0 when missing
 */
function numberOf(v)
{
    if (!v)
    {
        return 0;
    }
    return Number(v.integerValue !== undefined ? v.integerValue : v.doubleValue) || 0;
}

/**
 * Counts requests per user per minute.
 * @param {string} uid - user
 * @param {number} now - ms
 * @returns {boolean} allowed
 */
export function underLimit(uid, now)
{
    const minute = Math.floor(now / 60000);
    const c = counts.get(uid);
    if (!c || c.minute !== minute)
    {
        counts.set(uid, { minute: minute, n: 1 });
        return true;
    }
    c.n++;
    return c.n <= LIMITS.PER_MINUTE;
}

/**
 * Asks Firestore, with the user's own token, for the user's own document in staff/:
 * first staff/{e-mail} (a lecturer added on the site), then staff/{uid} (made by hand).
 * Firestore verifies the token and applies our rules (an account may read only its own
 * two documents, and the e-mail one only when Google verified the address), so
 * 200 = a real, signed-in lecturer. The e-mail in the token is only used to build the
 * question; a false one gets "not allowed" from Firestore.
 * @param {string} token - Firebase ID token
 * @param {{user_id?:string, sub?:string, email?:string}} claims - the token's payload (not trusted)
 * @param {string} project - Firebase project id
 * @param {function} send - fetch
 * @returns {Promise<boolean>} lecturer
 */
async function isLecturer(token, claims, project, send)
{
    const uid = claims.user_id || claims.sub;
    const hit = checked.get(token);
    if (hit && hit.until > Date.now())
    {
        return hit.uid === uid;
    }
    if (!uid || !/^[A-Za-z0-9]+$/.test(uid))
    {
        return false;
    }
    const email = String(claims.email || '').toLowerCase();
    const names = (EMAIL.test(email) ? [encodeURIComponent(email)] : []).concat([uid]);
    for (const name of names)
    {
        const url = FIRESTORE_BASE + 'projects/' + project + '/databases/(default)/documents/staff/' + name;
        const res = await send(url, { headers: { 'Authorization': 'Bearer ' + token } });
        if (res.status === 200)
        {
            checked.set(token, { uid: uid, until: Date.now() + LIMITS.CHECK_TTL_MS });
            return true;
        }
    }
    return false;
}

/**
 * The token after "Bearer ".
 * @param {string|null} header - Authorization header
 * @returns {string} token or ''
 */
function bearer(header)
{
    const m = /^Bearer\s+(\S+)$/.exec(header || '');
    return m ? m[1] : '';
}

/**
 * A JSON response.
 * @param {object} data - body
 * @param {number} status - HTTP status
 * @param {object} headers - extra headers
 * @returns {Response} response
 */
function json(data, status, headers)
{
    return new Response(JSON.stringify(data), { status: status, headers: { ...headers, 'Content-Type': 'application/json' } });
}
