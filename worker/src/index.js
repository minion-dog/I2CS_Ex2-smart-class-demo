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

/** Limits. */
export const LIMITS = Object.freeze({
    MAX_BODY_BYTES: 26 * 1024 * 1024,   // the lecturer: an 18 MB recording in base64 fits
    MAX_CHECK_BYTES: 500 * 1024,        // a student's check: the sheet + the work + the class sentences, text only
    CHECK_OUTPUT_TOKENS: 16000,         // the longest answer of a check
    CHECKS_PER_DAY: 5,                  // the same number as in firestore.rules and web/js/core/assignments.js
    DAY_MS: 24 * 3600 * 1000,
    PER_MINUTE: 30,                     // requests per user per minute
    CHECK_TTL_MS: 5 * 60 * 1000,        // a lecturer check is reused for 5 minutes
    BODY_KEYS: ['contents', 'systemInstruction', 'generationConfig']
});

/** The header that names the assignment of a student's check. */
export const CHECK_HEADER = 'X-SmartClass-Check';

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
     * @param {object} env - GEMINI_KEY (secret), FIREBASE_PROJECT, ALLOWED_ORIGINS, MODEL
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
 * @returns {Promise<Response>} answer
 */
export async function handle(request, env, send)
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
    if (request.method !== 'POST')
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
    const res = await send(GEMINI_BASE + (env.MODEL || 'gemini-3.5-flash') + ':generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': env.GEMINI_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const text = await res.text();
    return new Response(text, { status: res.status, headers: { ...cors, 'Content-Type': 'application/json' } });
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
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, ' + CHECK_HEADER,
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
