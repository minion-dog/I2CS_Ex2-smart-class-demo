// Tests of the Cloudflare AI Worker (worker/src/index.js) with a fake Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, corsHeaders, tokenClaims, cleanBody, checkBody, underLimit, LIMITS, CHECK_HEADER as WORKER_HEADER } from '../../worker/src/index.js';
import { proxySender, CHECK_HEADER } from '../js/ai/ai.js';
import { HW } from '../js/core/assignments.js';

const ENV = { GEMINI_KEY: 'SECRET', FIREBASE_PROJECT: 'oop-ex2', ALLOWED_ORIGINS: 'https://site.test', MODEL: 'm1' };
const SITE = 'https://site.test';

/** A fake Firebase ID token (the Worker never trusts it itself; Firestore checks it). */
function jwt(claims)
{
    const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    return b({ alg: 'RS256' }) + '.' + b(claims) + '.sig';
}

/**
 * Fake Google. Firestore: staff/{uid} is readable only with the lecturer's token;
 * a check counter can be read by its owner and written only by a student of the
 * class (like our rules). Gemini echoes.
 * @param {object[]} log - every call lands here
 * @param {Map<string,object>} [docs] - the fake Firestore documents (url -> body)
 * @returns {function} fetch
 */
function fakeGoogle(log, docs)
{
    const store = docs || new Map();
    return async (url, init) =>
    {
        log.push({ url: url, init: init });
        const token = init.headers.Authorization || '';
        if (url.includes('/checks/'))
        {
            if (init.method === 'PATCH')
            {
                if (!token.includes(STUDENT))
                {
                    return new Response('{}', { status: 403 });          // not on the class list
                }
                store.set(url, JSON.parse(init.body));
                return new Response(init.body, { status: 200 });
            }
            return store.has(url) ? new Response(JSON.stringify(store.get(url)), { status: 200 })
                : new Response('{}', { status: 404 });
        }
        if (url.includes('firestore'))
        {
            return new Response('{}', { status: token.includes(LECTURER) ? 200 : 403 });
        }
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 });
    };
}

const exp = Math.floor(Date.now() / 1000) + 3600;
const LECTURER = jwt({ aud: 'oop-ex2', user_id: 'LECT1', exp: exp });
const STUDENT = jwt({ aud: 'oop-ex2', user_id: 'STUD1', exp: exp });
const VISITOR = jwt({ aud: 'oop-ex2', user_id: 'VISIT1', exp: exp });      // signed in, but not in the class

/**
 * A student's homework check sent to the Worker.
 * @param {string} token - ID token
 * @param {string} assignment - assignment id (the header)
 * @param {object} [body] - request body
 * @returns {Request} request
 */
function check(token, assignment, body)
{
    return new Request('https://worker.test/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': SITE, 'Authorization': 'Bearer ' + token, [WORKER_HEADER]: assignment },
        body: JSON.stringify(body || {
            contents: [{ role: 'user', parts: [{ text: 'my work' }] }],
            systemInstruction: { parts: [{ text: 'check it' }] },
            generationConfig: { temperature: 0.3, maxOutputTokens: 999999 }
        })
    });
}

/**
 * A POST to the Worker.
 * @param {string} token - ID token ('' = none)
 * @param {string} origin - Origin header
 * @returns {Request} request
 */
function post(token, origin)
{
    const headers = { 'Content-Type': 'application/json', 'Origin': origin };
    if (token)
    {
        headers.Authorization = 'Bearer ' + token;
    }
    return new Request('https://worker.test/', {
        method: 'POST', headers: headers,
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }], tools: [{ evil: 1 }] })
    });
}

test('TC-WRK-1: the lecturer gets an answer; the key is added only by the Worker; extra fields are dropped', async () =>
{
    const log = [];
    const res = await handle(post(LECTURER, SITE), ENV, fakeGoogle(log));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), SITE);
    const gemini = log.find((l) => l.url.includes('generativelanguage'));
    assert.ok(gemini.url.endsWith('/m1:generateContent'));
    assert.equal(gemini.init.headers['x-goog-api-key'], 'SECRET');
    assert.equal(JSON.parse(gemini.init.body).tools, undefined, 'only contents / systemInstruction / generationConfig');
});

test('TC-WRK-2: students, no token, other projects, expired tokens and other sites are refused', async () =>
{
    const log = [];
    assert.equal((await handle(post(STUDENT, SITE), ENV, fakeGoogle(log))).status, 403);
    assert.equal((await handle(post('', SITE), ENV, fakeGoogle(log))).status, 401);
    assert.equal((await handle(post(jwt({ aud: 'other', user_id: 'LECT1', exp: exp }), SITE), ENV, fakeGoogle(log))).status, 401);
    assert.equal((await handle(post(jwt({ aud: 'oop-ex2', user_id: 'LECT1', exp: 1 }), SITE), ENV, fakeGoogle(log))).status, 401);
    assert.equal((await handle(post(LECTURER, 'https://evil.test'), ENV, fakeGoogle(log))).status, 403);
    assert.ok(!log.some((l) => l.url.includes('generativelanguage')), 'Gemini was never called');
});

test('TC-WRK-3: helpers - CORS list, token payload, body cleaning, rate limit', () =>
{
    assert.equal(corsHeaders('https://a', 'https://a, https://b')['Access-Control-Allow-Origin'], 'https://a');
    assert.equal(corsHeaders('https://c', 'https://a'), null);
    assert.equal(tokenClaims(LECTURER).user_id, 'LECT1');
    assert.equal(tokenClaims('nope'), null);
    assert.throws(() => cleanBody({}), /no contents/);
    let allowed = 0;
    for (let i = 0; i < LIMITS.PER_MINUTE + 5; i++)
    {
        allowed += underLimit('u-limit', 60_000 * 1000) ? 1 : 0;
    }
    assert.equal(allowed, LIMITS.PER_MINUTE);
    assert.equal(underLimit('u-limit', 60_000 * 1001), true, 'a new minute starts again');
});

test('TC-WRK-4: the page side sends the sign-in token, never a key', async () =>
{
    const seen = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) =>
    {
        seen.push(init);
        return new Response(JSON.stringify({ candidates: [] }), { status: 200 });
    };
    try
    {
        await proxySender('https://worker.test', async () => 'ID-TOKEN')({ contents: [] });
    }
    finally
    {
        globalThis.fetch = realFetch;
    }
    assert.equal(seen[0].headers.Authorization, 'Bearer ID-TOKEN');
    assert.ok(!('x-goog-api-key' in seen[0].headers));
});

test('TC-WRK-5: a student may run only homework checks, and the Worker counts them (5 a day per assignment)', async () =>
{
    const log = [];
    const docs = new Map();
    const google = fakeGoogle(log, docs);
    assert.equal(WORKER_HEADER, CHECK_HEADER, 'the page and the Worker use the same header');
    assert.equal(LIMITS.CHECKS_PER_DAY, HW.CHECKS_PER_DAY, 'the page and the Worker use the same limit');
    for (let i = 1; i <= LIMITS.CHECKS_PER_DAY; i++)
    {
        assert.equal((await handle(check(STUDENT, 'hw1'), ENV, google)).status, 200, 'check ' + i);
    }
    const counter = [...docs.entries()][0];
    assert.ok(counter[0].endsWith('/documents/assignments/hw1/checks/STUD1'), 'the counter is the student\'s own');
    assert.equal(counter[1].fields.n.integerValue, String(LIMITS.CHECKS_PER_DAY));
    assert.equal(counter[1].fields.day.integerValue, String(Math.floor(Date.now() / LIMITS.DAY_MS)));
    const writes = log.filter((l) => l.init.method === 'PATCH');
    assert.ok(writes.every((w) => w.init.headers.Authorization === 'Bearer ' + STUDENT), 'counted with the student\'s own sign-in');

    const sixth = await handle(check(STUDENT, 'hw1'), ENV, google);
    assert.equal(sixth.status, 429);
    assert.equal((await sixth.json()).error.message, 'check-limit');
    assert.equal(log.filter((l) => l.url.includes('generativelanguage')).length, LIMITS.CHECKS_PER_DAY, 'the 6th never reached Gemini');
    assert.equal((await handle(check(STUDENT, 'hw2'), ENV, google)).status, 200, 'another assignment has its own counter');

    const sent = JSON.parse(log.find((l) => l.url.includes('generativelanguage')).init.body);
    assert.equal(sent.generationConfig.responseMimeType, 'application/json');
    assert.equal(sent.generationConfig.maxOutputTokens, LIMITS.CHECK_OUTPUT_TOKENS, 'the answer length is set by the Worker');
});

test('TC-WRK-6: a check is refused for visitors, for pictures or recordings, for big bodies and for bad ids', async () =>
{
    const log = [];
    const docs = new Map();
    const google = fakeGoogle(log, docs);
    assert.equal((await handle(check(VISITOR, 'hw1'), ENV, google)).status, 403, 'signed in but not in the class');
    const picture = { contents: [{ role: 'user', parts: [{ text: 'x' }, { inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } }] }] };
    assert.equal((await handle(check(STUDENT, 'hw1', picture), ENV, google)).status, 400);
    const big = { contents: [{ role: 'user', parts: [{ text: 'x'.repeat(LIMITS.MAX_CHECK_BYTES + 1) }] }] };
    assert.equal((await handle(check(STUDENT, 'hw1', big), ENV, google)).status, 413);
    assert.equal((await handle(check(STUDENT, 'a/../../staff'), ENV, google)).status, 400);
    assert.equal(docs.size, 0, 'a refused request does not use up a check');
    assert.ok(!log.some((l) => l.url.includes('generativelanguage')), 'Gemini was never called');

    assert.throws(() => checkBody({ contents: [{ parts: [{ fileData: { fileUri: 'x' } }] }] }), /text only/);
    assert.equal(checkBody({ contents: [{ parts: [{ text: 'a' }] }], generationConfig: { temperature: 9 } }).generationConfig.temperature, 1);

    const pre = await handle(new Request('https://worker.test/', { method: 'OPTIONS', headers: { 'Origin': SITE } }), ENV, google);
    assert.ok(pre.headers.get('Access-Control-Allow-Headers').includes(CHECK_HEADER), 'the browser may send the header');
});

test('TC-WRK-7: the page names the assignment of a check in the header', async () =>
{
    const seen = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) =>
    {
        seen.push(init);
        return new Response(JSON.stringify({ candidates: [] }), { status: 200 });
    };
    try
    {
        const send = proxySender('https://worker.test', async () => 'ID-TOKEN');
        await send({ contents: [] }, { check: 'hw1' });
        await send({ contents: [] }, null);
    }
    finally
    {
        globalThis.fetch = realFetch;
    }
    assert.equal(seen[0].headers[CHECK_HEADER], 'hw1');
    assert.ok(!(CHECK_HEADER in seen[1].headers), 'the lecturer\'s requests carry no check header');
});
