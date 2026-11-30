// Tests of the Cloudflare AI Worker (worker/src/index.js) with a fake Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, corsHeaders, tokenClaims, cleanBody, checkBody, underLimit, LIMITS, CHECK_HEADER as WORKER_HEADER, modelsOf, FALLBACK_MODELS, MODEL_HEADER, TRIED_HEADER, DRIVE_PATH } from '../../worker/src/index.js';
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
 * Fake Google. Firestore: an account reads only its own documents of staff/, the one
 * named by its e-mail and the one named by its uid, and only when they exist (like our
 * rules); a check counter can be read by its owner and written only by a student of the
 * class. Gemini echoes.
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
            // staff/{name}: 200 only for the token's own e-mail or uid, when that document exists
            const name = decodeURIComponent(url.split('/staff/')[1] || '');
            const mine = STAFF_DOCS.find((d) => token.includes(d.token) && d.name === name);
            return new Response('{}', { status: mine ? 200 : (name === '' ? 403 : 404) });
        }
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 });
    };
}

const exp = Math.floor(Date.now() / 1000) + 3600;
const LECTURER = jwt({ aud: 'oop-ex2', user_id: 'LECT1', exp: exp });
// a lecturer who was added on the site: the document is named by the e-mail (in lower case)
const LECTURER_BY_MAIL = jwt({ aud: 'oop-ex2', user_id: 'LECT2', email: 'Dana.Levi@Gmail.com', email_verified: true, exp: exp });
/** The fake Firestore's staff/ documents, each readable only with its owner's token. */
const STAFF_DOCS = [{ token: LECTURER, name: 'LECT1' }, { token: LECTURER_BY_MAIL, name: 'dana.levi@gmail.com' }];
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

test('TC-WRK-8: a lecturer who was added on the site by e-mail is a lecturer for the Worker too', async () =>
{
    const log = [];
    const res = await handle(post(LECTURER_BY_MAIL, SITE), ENV, fakeGoogle(log));
    assert.equal(res.status, 200);
    const asked = log.filter((l) => l.url.includes('/staff/')).map((l) => decodeURIComponent(l.url.split('/staff/')[1]));
    assert.deepEqual(asked, ['dana.levi@gmail.com'], 'asked by the e-mail in lower case, with the account\'s own token');
    assert.ok(log.filter((l) => l.url.includes('/staff/')).every((l) => l.init.headers.Authorization === 'Bearer ' + LECTURER_BY_MAIL));

    // a student whose token carries an e-mail is asked about twice (e-mail, uid) and refused
    const student = jwt({ aud: 'oop-ex2', user_id: 'STUD9', email: 'student@gmail.com', email_verified: true, exp: exp });
    const log2 = [];
    assert.equal((await handle(post(student, SITE), ENV, fakeGoogle(log2))).status, 403);
    assert.equal(log2.filter((l) => l.url.includes('/staff/')).length, 2);
    assert.ok(!log2.some((l) => l.url.includes('generativelanguage')), 'Gemini was never called');

    // an "e-mail" with a slash can never become part of the address that is asked
    const odd = jwt({ aud: 'oop-ex2', user_id: 'STUD8', email: 'a/../../config/ai@x.y', email_verified: true, exp: exp });
    const log3 = [];
    assert.equal((await handle(post(odd, SITE), ENV, fakeGoogle(log3))).status, 403);
    assert.deepEqual(log3.filter((l) => l.url.includes('firestore')).map((l) => l.url.split('/documents/')[1]), ['staff/STUD8']);
});

/**
 * Fake Google and Groq for the fallback (decision 90): Firestore as in fakeGoogle; each model answers
 * by the plan: a status, 'hang' (no answer until the Worker stops waiting), or 200 with its name.
 * @param {object[]} log - every call lands here
 * @param {Object<string, number|string>} plan - model name -> status or 'hang'
 * @returns {function} fetch
 */
function fakeModels(log, plan)
{
    const google = fakeGoogle([]);
    return async (url, init) =>
    {
        log.push({ url: url, init: init });
        if (url.includes('firestore'))
        {
            return google(url, init);
        }
        const model = url.includes('groq.com')
            ? 'groq ' + (url.endsWith('/audio/transcriptions') ? init.body.get('model') : JSON.parse(init.body).model)
            : url.split('/models/')[1].split(':')[0];
        const what = plan[model] === undefined ? 404 : plan[model];
        if (what === 'hang')
        {
            return new Promise((_, fail) => init.signal.addEventListener('abort', () => fail(new Error('aborted'))));
        }
        if (what !== 200)
        {
            return new Response(JSON.stringify({ error: { message: model + ' says ' + what } }), { status: what });
        }
        if (url.includes('groq.com'))
        {
            return new Response(JSON.stringify(url.endsWith('/audio/transcriptions') ? { text: 'heard' } : { choices: [{ message: { content: 'from ' + model } }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'from ' + model } ] } }] }), { status: 200 });
    };
}

const QUICK = { FIRST_MS: 60, NEXT_MS: 40, ALL_MS: 400, MIN_TRY_MS: 5, GROQ_MS: 60 };
const asked = (log) => log.filter((l) => !l.url.includes('firestore')).map((l) => l.url.includes('groq.com') ? 'groq' : l.url.split('/models/')[1].split(':')[0]);

test('TC-WRK-9: when the main model is busy, gone or silent the Worker asks the next one, and Groq last (decision 90)', async () =>
{
    const env = { ...ENV, FALLBACK_MODELS: 'f1, f2,m1,bad/name' };
    assert.deepEqual(modelsOf(env), ['m1', 'f1', 'f2'], 'the main model first, each once, no strange names');
    assert.deepEqual(modelsOf({ MODEL: 'x' }).slice(1), [...FALLBACK_MODELS]);

    // busy -> the next model answers; the same request and the key go to both
    let log = [];
    let res = await handle(post(LECTURER, SITE), env, fakeModels(log, { m1: 503, f1: 200 }), QUICK);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).candidates[0].content.parts[0].text, 'from f1');
    assert.equal(res.headers.get(MODEL_HEADER), 'f1');
    assert.equal(res.headers.get(TRIED_HEADER), 'm1 503; f1 200');
    assert.match(res.headers.get('Access-Control-Expose-Headers'), /X-SmartClass-Model/);
    const g = log.filter((l) => l.url.includes('generativelanguage'));
    assert.equal(g[0].init.body, g[1].init.body);
    assert.ok(g.every((l) => l.init.headers['x-goog-api-key'] === 'SECRET'));

    // gone (404), over the limit (429), silent -> on to the next
    log = [];
    res = await handle(post(LECTURER, SITE), env, fakeModels(log, { m1: 'hang', f1: 429, f2: 200 }), QUICK);
    assert.equal(res.headers.get(TRIED_HEADER), 'm1 no answer; f1 429; f2 200');

    // a wrong request (400) is not sent again: every model would refuse it
    log = [];
    res = await handle(post(LECTURER, SITE), env, fakeModels(log, { m1: 400, f1: 200 }), QUICK);
    assert.equal(res.status, 400);
    assert.deepEqual(asked(log), ['m1']);

    // all busy: the main model's own words come back (not a "no such model" of a fallback)
    log = [];
    res = await handle(post(LECTURER, SITE), env, fakeModels(log, { m1: 503, f2: 503 }), QUICK);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.message, 'm1 says 503');
    assert.equal(res.headers.get(MODEL_HEADER), '');

    // nobody answers: a clear message, within the time
    const t0 = Date.now();
    res = await handle(post(LECTURER, SITE), env, fakeModels([], { m1: 'hang', f1: 'hang', f2: 'hang' }), QUICK);
    assert.equal(res.status, 504);
    assert.match((await res.json()).error.message, /did not answer in time/);
    assert.ok(Date.now() - t0 < QUICK.ALL_MS + 200);

    // Groq last, with its time kept free; its answer comes in Gemini's shape
    log = [];
    res = await handle(post(LECTURER, SITE), { ...env, GROQ_KEY: 'GSECRET' }, fakeModels(log, { m1: 'hang', f1: 'hang', f2: 'hang', 'groq openai/gpt-oss-120b': 503, 'groq llama-3.3-70b-versatile': 200 }), QUICK);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).candidates[0].content.parts[0].text, 'from groq llama-3.3-70b-versatile');
    const groq = log.filter((l) => l.url.includes('groq.com'));
    assert.equal(groq[0].init.headers.Authorization, 'Bearer GSECRET');
    assert.deepEqual(JSON.parse(groq[0].init.body).messages, [{ role: 'user', content: 'hi' }]);
    assert.ok(!log.some((l) => l.url.includes('groq.com') && l.init.headers['x-goog-api-key']), 'the Gemini key never goes to Groq');
});

test('TC-WRK-10: Groq gets a recording as a file for Whisper and a check as JSON, and never a picture', async () =>
{
    const env = { ...ENV, FALLBACK_MODELS: '', GROQ_KEY: 'GSECRET' };
    const audio = new Request('https://worker.test/', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Origin': SITE, 'Authorization': 'Bearer ' + LECTURER },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Transcribe ... in Hebrew.' }, { inline_data: { mime_type: 'audio/wav', data: Buffer.from('RIFFdata').toString('base64') } }] }] })
    });
    let log = [];
    let res = await handle(audio, env, fakeModels(log, { m1: 503, 'groq whisper-large-v3': 200 }), QUICK);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).candidates[0].content.parts[0].text, 'heard');
    const form = log.find((l) => l.url.endsWith('/audio/transcriptions')).init.body;
    assert.equal(form.get('language'), 'he');
    assert.equal(Buffer.from(await form.get('file').arrayBuffer()).toString(), 'RIFFdata');
    assert.equal(form.get('file').name, 'piece.wav');

    // a student's check: JSON is asked of Groq too, and the answer length is limited
    log = [];
    res = await handle(check(STUDENT, 'A1'), env, fakeModels(log, { m1: 503, 'groq openai/gpt-oss-120b': 200 }), QUICK);
    assert.equal(res.status, 200);
    const ask = JSON.parse(log.find((l) => l.url.includes('groq.com')).init.body);
    assert.deepEqual(ask.response_format, { type: 'json_object' });
    assert.equal(ask.max_completion_tokens, LIMITS.CHECK_OUTPUT_TOKENS);
    assert.equal(ask.messages[0].role, 'system');

    // a picture: Gemini only
    const photo = new Request('https://worker.test/', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Origin': SITE, 'Authorization': 'Bearer ' + LECTURER },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } }, { text: 'faces' }] }] })
    });
    log = [];
    res = await handle(photo, env, fakeModels(log, { m1: 503 }), QUICK);
    assert.equal(res.status, 503);
    assert.ok(!log.some((l) => l.url.includes('groq.com')));
});

test('TC-WRK-11: a lecturer downloads a public Drive file through the Worker; others are refused; a private file is said so (decision 91)', async () =>
{
    const env = { ...ENV, GROQ_KEY: undefined };
    const get = (token, id) => new Request('https://worker.test' + DRIVE_PATH + '?id=' + id, {
        method: 'GET', headers: token ? { 'Origin': SITE, 'Authorization': 'Bearer ' + token } : { 'Origin': SITE }
    });
    const ID = '1AbC_dEf-GhIjKlMnOpQ';
    let drive = () => new Response(new Uint8Array([7, 7, 7]), { status: 200, headers: { 'Content-Type': 'video/mp4', 'Content-Length': '3' } });
    const log = [];
    const google = fakeGoogle(log);
    const send = async (url, init) =>
    {
        if (url.includes('drive.usercontent.google.com'))
        {
            log.push({ url: url, init: init || {} });
            return drive();
        }
        return google(url, init);
    };
    let res = await handle(get(LECTURER, ID), env, send);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'video/mp4');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), SITE);
    assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [7, 7, 7]);
    assert.ok(log.some((l) => l.url.endsWith('&id=' + ID)), 'Google\'s download address, with the file id');
    assert.ok(!log.some((l) => l.url.includes('drive.usercontent') && JSON.stringify(l.init).includes('SECRET')), 'the Gemini key never goes to Drive');
    assert.match(corsHeaders(SITE, SITE)['Access-Control-Allow-Methods'], /GET/);

    // a student, a visitor, no sign-in, a bad id: never reaches Drive
    const before = log.filter((l) => l.url.includes('drive.usercontent')).length;
    assert.equal((await handle(get(STUDENT, ID), env, send)).status, 403);
    assert.equal((await handle(get('', ID), env, send)).status, 401);
    assert.equal((await handle(get(LECTURER, 'bad/../id'), env, send)).status, 400);
    assert.equal(log.filter((l) => l.url.includes('drive.usercontent')).length, before);

    // a file that is not shared with everyone: Google answers with a sign-in page
    drive = () => new Response('<html>sign in</html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    res = await handle(get(LECTURER, ID), env, send);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.message, 'drive-not-public');

    // any other GET is still refused
    const other = new Request('https://worker.test/other', { method: 'GET', headers: { 'Origin': SITE, 'Authorization': 'Bearer ' + LECTURER } });
    assert.equal((await handle(other, env, send)).status, 405);
});
