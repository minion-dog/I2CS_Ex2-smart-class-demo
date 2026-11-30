// =====================================================================
//  real-mode.cjs - the live site's REAL mode, in real browsers, with several devices
// =====================================================================
// Since 29 Nov 2026 the site opens in real mode (web/js/data/firebase-store.js). The other
// browser suites run the pages on the demo store and on the local server; this one runs them
// on the REAL store, the way the live site works: Google's sign-in and Google's database are
// replaced by stand-ins (web/test/browser/fake-firebase/), and ONE pretend database in this
// process (web/test/rules/pretend-firestore.mjs) is shared by every device, so the lecturer's
// computer and the students' phones see the same class.
//
// What it plays: the lecturer signs in; adds a second lecturer by e-mail; a student whose
// account is not on the class list asks to join and is added with one press (his page opens
// by itself); a lesson; the student scans the flickering code with his phone's camera (the
// camera films a picture of the board); a second account on the same phone is refused; the
// lecturer removes the first student and the phone is free again; a new student is added by
// hand; the lesson ends through the page's own question box.
// What it does not prove: Google's real sign-in window, and Firebase's real rules (those run
// on Google's own emulator: web/test/rules/real-store.mjs).
//
// Run:  npm run test:real-browser      (needs Playwright once: npm i --no-save playwright)

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { answerQuestions } = require('./answer.cjs');

const WEB = path.resolve(__dirname, '..', '..');
const FAKE = path.join(__dirname, 'fake-firebase');
const PHONE = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const WAIT_MS = 15000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

// The Google accounts of the story (a uid as Firebase gives one, the e-mail as Google gives it).
const MAOR = { uid: 'uidMaor', email: 'Maor.Kron@Gmail.com', emailVerified: true, displayName: 'Maor Kron' };
const NOAM = { uid: 'uidNoam', email: 'noam.ohayon@gmail.com', emailVerified: true, displayName: 'Noam Ohayon' };
const DANA = { uid: 'uidDana', email: 'dana.levi@gmail.com', emailVerified: true, displayName: 'Dana Levi' };
const YOSSI = { uid: 'uidYossi', email: 'yossi.cohen@gmail.com', emailVerified: true, displayName: 'Yossi Cohen' };

const results = [];
let scene = '';
const PICTURES = process.env.PICTURES || '';      // a folder: pictures of the main steps are kept there

/**
 * Keeps a picture of a page when PICTURES is set (for looking at the real flow by eye).
 * @param {object} page - the page
 * @param {string} name - the file's name
 */
async function picture(page, name)
{
    if (PICTURES)
    {
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(PICTURES, name + '.png') });
    }
}

/**
 * Records one check.
 * @param {string} what - the promise that was checked
 * @param {boolean} ok - true when it holds
 */
function check(what, ok)
{
    results.push({ scene: scene, what: what, ok: Boolean(ok) });
    if (!ok)
    {
        console.log('  FAILED: ' + scene + ': ' + what);
    }
}

/**
 * Serves the site's folder on a free port.
 * @returns {Promise<{url: string, close: function():void}>} the address
 */
function serve()
{
    const server = http.createServer((req, res) =>
    {
        const name = decodeURIComponent(req.url.split('?')[0]);
        const file = path.join(WEB, name === '/' ? 'index.html' : name);
        if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
        {
            res.writeHead(404);
            res.end();
            return;
        }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () =>
        resolve({ url: 'http://127.0.0.1:' + server.address().port + '/', close: () => server.close() })));
}

/**
 * The shared pretend database and what the devices send to it. It checks only who may read
 * the lessons (the line between "student" and "not on the class list"), like the rules do.
 * @param {function(string, string):void} onCode - called with (lesson, token) when a lecturer shows a code
 * @returns {Promise<{handle: function(object):Promise<object>, seed: function(string, object):Promise<void>, read: function(string):Promise<?object>}>} the database
 */
async function database(onCode)
{
    const { pretendFirestore } = await import('../rules/pretend-firestore.mjs');
    const p = pretendFirestore();
    const f = p.f;
    const ref = (pathText) => f.doc(p.db, ...pathText.split('/'));
    const exists = async (pathText) => (await f.getDoc(ref(pathText))).exists();
    // JSON from the pages <-> values of the database (times are marked {__ts})
    const toStore = (v) =>
    {
        if (Array.isArray(v))
        {
            return v.map(toStore);
        }
        if (v && typeof v === 'object')
        {
            if (Object.keys(v).length === 1 && '__ts' in v)
            {
                return v.__ts === 'server' ? f.serverTimestamp() : f.Timestamp.fromMillis(v.__ts);
            }
            return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toStore(x)]));
        }
        return v;
    };
    const fromStore = (v) =>
    {
        if (v && typeof v === 'object' && typeof v.toMillis === 'function')
        {
            return { __ts: v.toMillis() };
        }
        if (Array.isArray(v))
        {
            return v.map(fromStore);
        }
        if (v && typeof v === 'object')
        {
            return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromStore(x)]));
        }
        return v;
    };
    const deny = () =>
    {
        const e = new Error('Missing or insufficient permissions.');
        e.code = 'permission-denied';
        throw e;
    };
    /** Who is asking: a lecturer, a student of the class, or nobody of the class. */
    const roleOf = async (who) =>
    {
        if (!who)
        {
            return 'nobody';
        }
        const email = String(who.email || '').toLowerCase();
        if (await exists('staff/' + who.uid) || (who.emailVerified && await exists('staff/' + email)))
        {
            return 'lecturer';
        }
        return who.emailVerified && await exists('roster/' + email) ? 'student' : 'nobody';
    };
    const handle = async (req) =>
    {
        try
        {
            if (req.op === 'get')
            {
                const s = await f.getDoc(ref(req.path));
                return { exists: s.exists(), data: s.exists() ? fromStore(s.data()) : null };
            }
            if (req.op === 'list')
            {
                const role = await roleOf(req.who);
                if ((req.col === 'sessions' && role === 'nobody') || (req.col === 'joinRequests' && role !== 'lecturer'))
                {
                    deny();
                }
                const parts = (req.parts || []).map((x) =>
                {
                    if (x.part === 'where')
                    {
                        return f.where(x.field, x.op, toStore(x.value));
                    }
                    return x.part === 'order' ? f.orderBy(x.field, x.dir) : f.limit(x.n);
                });
                const col = f.collection(p.db, ...req.col.split('/'));
                const snap = await f.getDocs(parts.length > 0 ? f.query(col, ...parts) : col);
                return { docs: snap.docs.map((d) => ({ path: d.ref.path, data: fromStore(d.data()) })) };
            }
            if (req.op === 'batch')
            {
                const batch = f.writeBatch(p.db);
                for (const [kind, pathText, data, merge] of req.steps)
                {
                    if (kind === 'set')
                    {
                        batch.set(ref(pathText), toStore(data), merge ? { merge: true } : undefined);
                    }
                    else if (kind === 'update')
                    {
                        batch.update(ref(pathText), toStore(data));
                    }
                    else
                    {
                        batch.delete(ref(pathText));
                    }
                }
                await batch.commit();
                for (const [kind, pathText] of req.steps)
                {
                    const code = /^sessions\/([^/]+)\/codes\/([^/]+)$/.exec(pathText);
                    if (kind === 'set' && code)
                    {
                        onCode(code[1], code[2]);
                    }
                }
                return { ok: true };
            }
            return { error: { code: 'invalid-argument', message: 'unknown request ' + req.op } };
        }
        catch (e)
        {
            return { error: { code: e.code || 'unknown', message: e.message } };
        }
    };
    return {
        handle: handle,
        seed: (pathText, data) => f.setDoc(ref(pathText), data),
        read: async (pathText) =>
        {
            const s = await f.getDoc(ref(pathText));
            return s.exists() ? fromStore(s.data()) : null;
        }
    };
}

/**
 * One device (a computer or a phone): its own storage, Google's files replaced by the
 * stand-ins, the shared database, no outside service, no AI key, and a Google account in it.
 * @param {import('playwright').Browser} browser - Chromium
 * @param {object} db - the shared database
 * @param {{width:number, height:number}} size - the screen
 * @param {object} account - the Google account of this device
 * @param {string[]} errors - page errors are added here
 * @returns {Promise<{ctx: object, page: object}>} the device
 */
async function device(browser, db, size, account, errors)
{
    const ctx = await browser.newContext({ viewport: size, isMobile: size.width < 600, hasTouch: size.width < 600 });
    await answerQuestions(ctx);
    await ctx.exposeBinding('__firestore', (source, req) => db.handle(req));
    await ctx.route(/gstatic\.com\/firebasejs\/[^/]+\/(firebase-[a-z]+\.js)$/, (r) =>
    {
        const name = /firebase-[a-z]+\.js$/.exec(r.request().url())[0];
        r.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(path.join(FAKE, name), 'utf8') });
    });
    await ctx.route(/jsdelivr|storage\.googleapis|generativelanguage|workers\.dev/, (r) => r.abort());   // no outside service, the AI Worker too
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = '';" }));
    await ctx.addInitScript((acct) =>
    {
        if (!localStorage.getItem('fake-google-device-account'))
        {
            localStorage.setItem('fake-google-device-account', JSON.stringify(acct));
        }
    }, account);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(account.displayName + ': ' + e.message));
    page.on('dialog', (d) =>
    {
        errors.push(account.displayName + ': a browser pop-up: ' + d.message());
        d.dismiss();
    });
    return { ctx: ctx, page: page };
}

/**
 * Puts another Google account on a device (as if someone else signed in on that phone).
 * @param {object} page - a page of the device
 * @param {object} account - the account
 */
async function holdAccount(page, account)
{
    await page.evaluate((acct) => localStorage.setItem('fake-google-device-account', JSON.stringify(acct)), account);
}

/**
 * Signs in with Google on the sign-in page.
 * @param {object} page - the device's page
 * @param {string} base - the site's address
 */
async function signIn(page, base)
{
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => !document.querySelector('#google').disabled, null, { timeout: WAIT_MS });
    await page.click('#google');
}

/**
 * Replaces a phone's camera with a picture of a room with the board in it. The code on the
 * board is set from outside with window.__board(lesson, token) (as in two-devices.cjs).
 * @param {object} page - a student's page
 */
async function giveCamera(page)
{
    await page.evaluate(async () =>
    {
        if (window.__board)
        {
            return;
        }
        await new Promise((ok) =>
        {
            const sc = document.createElement('script');
            sc.src = 'vendor/qrcode.js';
            sc.onload = ok;
            document.head.append(sc);
        });
        const { NoisyQrDisplay } = await import('./js/ui/qr-display.js');
        const { encodePayload } = await import('./js/core/payload.js');
        const code = document.createElement('canvas');
        code.width = 300;
        code.height = 300;
        const qr = new NoisyQrDisplay(code, globalThis.qrcode);
        let running = false;
        window.__board = (sid, token) =>
        {
            qr.setText(encodePayload(sid, token));
            if (!running)
            {
                running = true;
                qr.start();
            }
        };
        const room = document.createElement('canvas');
        room.width = 1280;
        room.height = 720;
        const g = room.getContext('2d');
        const draw = () =>
        {
            g.fillStyle = '#d8d4cc';
            g.fillRect(0, 0, 1280, 720);
            g.drawImage(code, 490, 210, 300, 300);
            requestAnimationFrame(draw);
        };
        draw();
        navigator.mediaDevices.getUserMedia = async () => room.captureStream(30);
    });
}

/**
 * Scans the code on the board with the phone and waits for the page's answer.
 * @param {object} page - the student's page
 * @returns {Promise<string>} 'registered', or the text of the error the page wrote
 */
async function scan(page)
{
    await page.waitForSelector('#scan-start:not([hidden])', { timeout: WAIT_MS });
    await page.click('#scan-start');
    await page.waitForFunction(() => !document.querySelector('#me-state').hidden
        || document.querySelector('#scan-result').classList.contains('error'), null, { timeout: 25000 });
    // registered: "You are registered" pops up and its button goes home (decision 63), so the page's own state is read
    if (await page.evaluate(() => !document.querySelector('#me-state').hidden))
    {
        await popupHome(page);
        return 'registered';
    }
    return await page.textContent('#scan-result');
}

/**
 * Opens the lesson's attendance with no photo (decision 63): "Take attendance" opens the class
 * photo as step 1, and "No photo: show the attendance code" goes on to the code.
 * @param {object} page - the lecturer's page
 * @returns {Promise<void>}
 */
async function openAttendance(page)
{
    await page.click('#att-open');
    await page.waitForSelector('#photo-dialog[open]');
    await page.click('#att-skip');
    await page.waitForFunction(() => !document.querySelector('#qr').hidden && !document.querySelector('#photo-dialog').open);
}

/**
 * Takes "You are registered" home when it pops up (decision 63), as a person would.
 * @param {object} page - a student's page
 * @returns {Promise<boolean>} true when it popped up
 */
async function popupHome(page)
{
    const popped = await page.waitForSelector('#reg-done[open]', { timeout: 6000 }).then(() => true, () => false);
    if (popped)
    {
        await page.click('#reg-done-go');
        await page.waitForFunction(() => !document.querySelector('#reg-done').open);
    }
    return popped;
}

/** The whole story. */
async function main()
{
    const site = await serve();
    const browser = await chromium.launch();
    const errors = [];
    const phones = [];
    let board = null;
    const db = await database((sid, token) =>
    {
        board = { sid: sid, token: token };
        for (const p of phones)
        {
            p.evaluate((b) => window.__board && window.__board(b.sid, b.token), board).catch(() => {});
        }
    });
    // the first lecturer is made by hand in the console, once (docs/SETUP_HE.md)
    await db.seed('staff/' + MAOR.uid, { email: MAOR.email.toLowerCase() });
    try
    {
        // ------------------------------------------------------------ the lecturer
        scene = 'the lecturer signs in';
        const pc = await device(browser, db, PC, MAOR, errors);
        const L = pc.page;
        await signIn(L, site.url);
        await L.waitForURL(/lecturer/, { timeout: WAIT_MS });
        await L.waitForFunction(() => document.querySelector('.who').textContent !== '', null, { timeout: WAIT_MS });
        check('"Sign in with Google" opens the lecturer\'s page for the account made lecturer by hand',
            await L.isVisible('#start-session') && (await L.textContent('.who')).includes('maor.kron@gmail.com'));
        check('the real site shows no demo controls',
            await L.isHidden('#demo-banner') && await L.isHidden('#demo-class'));
        await L.evaluate(() => document.querySelector('#tabs [data-tab="roster"]').click());
        await L.waitForSelector('#staff-card:not([hidden])', { timeout: WAIT_MS });
        await L.fill('#staff-email', ' Noam.Ohayon@Gmail.com ');
        await L.click('#staff-add');
        await L.waitForFunction(() => document.querySelector('#staff-list').textContent.includes('noam.ohayon@gmail.com'), null, { timeout: WAIT_MS });
        check('a second lecturer is added by e-mail, and the list shows him with a "remove" (and me without one)',
            await L.locator('#staff-list li:has-text("noam.ohayon@gmail.com") button').count() === 1
            && await L.locator('#staff-list li').first().locator('button').count() === 0);
        await L.evaluate(() => document.querySelector('#tabs [data-tab="home"]').click());     // the home tab: a new lesson starts there

        scene = 'the second lecturer';
        const noamPc = await device(browser, db, PC, NOAM, errors);
        await signIn(noamPc.page, site.url);
        await noamPc.page.waitForURL(/lecturer/, { timeout: WAIT_MS });
        check('the account that was added by e-mail opens the lecturer\'s page', await noamPc.page.isVisible('#start-session'));
        await noamPc.ctx.close();

        // ------------------------------------------------------------ a student who is not on the class list
        scene = 'asking to join the class';
        const danaPhone = await device(browser, db, PHONE, DANA, errors);
        const D = danaPhone.page;
        await signIn(D, site.url);
        await D.waitForSelector('#join-box:not([hidden])', { timeout: WAIT_MS });
        await picture(D, '1-phone-not-on-list');
        check('an account that is not on the class list is told so, with its e-mail, and can ask to join',
            (await D.textContent('#error')).includes('dana.levi@gmail.com') && await D.isVisible('#join-ask')
            && await D.textContent('#join-who') === 'dana.levi@gmail.com');
        await D.click('#join-ask');
        await D.waitForFunction(() => document.querySelector('#join-ask').hidden, null, { timeout: WAIT_MS });
        await picture(D, '2-phone-request-sent');
        check('after asking, the phone says that the request was sent and that the page will go on by itself',
            (await D.textContent('#join-status')).length > 10 && await D.isHidden('#join-ask'));
        await L.waitForSelector('#join-card:not([hidden])', { timeout: WAIT_MS });
        await picture(L, '3-lecturer-request');
        check('the request shows on the lecturer\'s page at once, with the name and the e-mail',
            (await L.textContent('#join-list')).includes('Dana Levi') && (await L.textContent('#join-list')).includes('dana.levi@gmail.com'));
        await L.click('#join-list li button:not(.secondary)');
        await D.waitForURL(/student/, { timeout: WAIT_MS });
        await L.waitForSelector('#join-card', { state: 'hidden', timeout: WAIT_MS });
        await picture(D, '4-phone-opened-by-itself');
        const entry = await db.read('roster/dana.levi@gmail.com');
        check('one press: she is on the class list (her name split in two), the card is gone, and her phone opened the student\'s page by itself',
            entry !== null && entry.first === 'Dana' && entry.last === 'Levi' && entry.staff === false && D.url().includes('student'));

        // ------------------------------------------------------------ a lesson
        scene = 'a lesson';
        await L.fill('#session-title', 'Real lesson');
        await L.click('#start-session');
        await L.waitForSelector('#live:not([hidden])', { timeout: WAIT_MS });
        check('a lesson starts with its join code: a plain QR with the site\'s address', await L.isVisible('#join-code') && await L.isHidden('#qr'));
        await openAttendance(L);
        phones.push(D);
        await giveCamera(D);
        await L.waitForFunction(() => document.querySelector('#qr-timer').textContent !== '', null, { timeout: WAIT_MS });
        if (board)
        {
            await D.evaluate((b) => window.__board(b.sid, b.token), board);
        }
        const first = await scan(D);
        check('the student films the flickering code with the phone and is registered', first === 'registered');
        await L.waitForFunction(() => [...document.querySelectorAll('#attendance-list tr.att-row')].some((tr) => tr.textContent.includes('Dana')), null, { timeout: WAIT_MS });
        check('the lecturer sees her in the list', (await L.textContent('#n-present')).startsWith('1/'));

        // ------------------------------------------------------------ one phone, one student
        scene = 'one phone, one student';
        // the lecturer adds Yossi by hand as a new student (he is not on the list yet)
        await L.click('#manual-open');
        await L.fill('#ns-name', 'Yossi Cohen');
        await L.fill('#ns-email', 'yossi.cohen@gmail.com');
        await L.click('#ns-add');
        await L.waitForFunction(() => [...document.querySelectorAll('#attendance-list tr.att-row')].some((tr) => tr.textContent.includes('Yossi')), null, { timeout: WAIT_MS });
        check('a new student is put on the class list and marked present from the lesson', (await L.textContent('#n-present')).startsWith('2/'));
        // he is marked by hand; to try the phone lock, the lecturer takes him out of the lesson again
        await L.click('#attendance-list tr.att-row:has-text("Yossi") button');
        await L.waitForFunction(() => ![...document.querySelectorAll('#attendance-list tr.att-row')].some((tr) => tr.textContent.includes('Yossi')), null, { timeout: WAIT_MS });
        await L.click('#manual-open');
        // on Dana's phone: sign out, Yossi signs in, and scans
        await D.click('#signout');
        await D.waitForURL(/index/, { timeout: WAIT_MS });
        await holdAccount(D, YOSSI);
        await D.waitForFunction(() => !document.querySelector('#google').disabled, null, { timeout: WAIT_MS });
        await D.click('#google');
        await D.waitForURL(/student/, { timeout: WAIT_MS });
        await giveCamera(D);
        if (board)
        {
            await D.evaluate((b) => window.__board(b.sid, b.token), board);
        }
        const second = await scan(D);
        await picture(D, '5-phone-second-account-refused');
        check('another account that scans from the same phone in the same lesson is refused, with words',
            second !== 'registered' && /טלפון|phone/.test(second));
        check('and he was not registered', !(await L.evaluate(() => [...document.querySelectorAll('#attendance-list tr.att-row')].some((tr) => tr.textContent.includes('Yossi')))));
        // the lecturer removes Dana from the lesson (the page asks in its own box): her phone is free
        await L.click('#attendance-list tr.att-row:has-text("Dana") button');
        await L.waitForFunction(() => ![...document.querySelectorAll('#attendance-list tr.att-row')].some((tr) => tr.textContent.includes('Dana')), null, { timeout: WAIT_MS });
        await D.click('#scan-start').catch(() => {});
        const third = await (async () =>
        {
            await D.waitForFunction(() => !document.querySelector('#me-state').hidden
                || document.querySelector('#scan-result').classList.contains('error'), null, { timeout: 25000 });
            return await D.evaluate(() => !document.querySelector('#me-state').hidden) ? 'registered' : await D.textContent('#scan-result');
        })();
        check('after the lecturer removed her, the phone is free: he scans and is registered', third === 'registered');
        await popupHome(D);                         // "You are registered": its button goes home
        await L.waitForFunction(() => [...document.querySelectorAll('#attendance-list tr.att-row')].some((tr) => tr.textContent.includes('Yossi')), null, { timeout: WAIT_MS });

        // ------------------------------------------------------------ the end
        scene = 'the end of the lesson';
        await L.click('#end-session');                    // the page asks in its own box; the test answers yes
        await L.waitForSelector('#close-view:not([hidden])', { timeout: WAIT_MS });
        check('"End the lesson" works through the page\'s own question box (no browser pop-up)',
            await L.isHidden('#end-session') && await L.isHidden('#qr'));
        await D.waitForFunction(() => document.querySelector('#scan-start').hidden, null, { timeout: WAIT_MS });
        check('the phone has nothing to scan any more: it is on the course page', await D.isHidden('#scan-start') && await D.isVisible('#lesson-list'));
        const red = await L.locator('.server-line').count() + await D.locator('.server-line').count();
        check('no page showed the red line "the server did not allow"', red === 0);
        await danaPhone.ctx.close();
        await pc.ctx.close();
    }
    finally
    {
        scene = 'all pages';
        check('no page raised an error, and no browser pop-up was used' + (errors.length > 0 ? ': ' + errors.slice(0, 3).join('; ') : ''), errors.length === 0);
        await browser.close();
        site.close();
    }
}

main().catch((e) =>
{
    results.push({ scene: scene, what: 'the run stopped: ' + e.message.split('\n')[0], ok: false });
    console.log('  FAILED: ' + scene + ': ' + e.message.split('\n')[0]);
}).finally(() =>
{
    const failed = results.filter((r) => !r.ok).length;
    for (const s of [...new Set(results.map((r) => r.scene))])
    {
        const part = results.filter((r) => r.scene === s);
        console.log((part.every((r) => r.ok) ? 'ok   ' : 'FAIL ') + s + ' (' + part.filter((r) => r.ok).length + '/' + part.length + ')');
    }
    console.log('# real-mode checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
