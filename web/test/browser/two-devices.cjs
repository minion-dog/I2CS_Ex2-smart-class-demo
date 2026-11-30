// =====================================================================
//  two-devices.cjs - separate devices and the real local server (Playwright)
// =====================================================================
// The lecturer's PC and two students' phones are separate browsers: they share nothing
// but the network. They talk to server/server.py over HTTPS, as in a classroom with the
// local server (plan B). The run follows one day with two lessons:
//   lesson 1: a student films the code and is registered, marks himself in the class
//             photo, and the photo closes; a second student is added by hand by name,
//             asks for a box, is not held, and the lecturer approves it
//   lesson 2, the same day: the first student registers again; he leaves the site and
//             comes back, and is still registered
//   after the lesson: an appeal is accepted by hand and shows on the student's phone
//   the sheet: both lessons, V and M in the right places
// The phone's camera is replaced by a moving picture of the board with the lesson's
// code, drawn by the site's own display code, so the real scanner reads real flicker.
// The code on the "board" is the one the lecturer's page publishes to the server.
//
// Run:  npm run test:devices      (needs Python 3 and Playwright with Chromium)

const { chromium } = require('playwright');
const { answerQuestions } = require('./answer.cjs');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

/**
 * Waits until a student's page says he is registered (on either of his two pages, 29 Nov 2026).
 * @param {object} page - the student's page
 * @param {number} [timeout] - ms
 * @returns {Promise<void>}
 */
async function isRegistered(page, timeout)
{
    await page.waitForFunction(() => !document.querySelector('#me-state').hidden, null, { timeout: timeout || 10000 });
    await popupHome(page);              // "You are registered" pops up (decision 63): its button goes home
}

/**
 * Shows "The lesson now" on a student's page.
 * @param {object} page - the student's page
 * @returns {Promise<void>}
 */
async function lessonNow(page)
{
    if (await page.evaluate(() => document.querySelector('#reg-done').open))
    {
        await page.click('#reg-done-go');           // "You are registered" is still up: it goes home first
    }
    await page.click('#tabs [data-tab="scan"]');
}

const ROOT = path.join(__dirname, '..', '..', '..');
const PHOTO = path.join(__dirname, '..', 'assets', 'class-sample.jpg');
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const PASSWORD = 'test-run-only';
const SCAN_MS = 25000;

const results = [];
let scene = '';

/**
 * Records one check of the current scene.
 * @param {string} what - the sentence that must be true
 * @param {boolean} ok - whether it is
 */
function check(what, ok)
{
    if (process.env.STEPS)
    {
        console.log('  ' + (ok ? 'ok' : 'NO') + '  ' + what);
    }
    results.push({ scene: scene, what: what, ok: Boolean(ok) });
    if (!ok)
    {
        console.log('  FAILED: ' + scene + ': ' + what);
    }
}

/**
 * Waits until something outside the pages becomes true (never for ever).
 * @param {function():boolean} isTrue - the condition
 * @param {string} what - what is waited for, for the error message
 * @returns {Promise<void>}
 */
async function until(isTrue, what)
{
    const give = Date.now() + 15000;
    while (!isTrue())
    {
        if (Date.now() > give)
        {
            throw new Error('waited too long for ' + what);
        }
        await new Promise((ok) => setTimeout(ok, 100));
    }
}

/**
 * Finds a free port on this computer.
 * @returns {Promise<number>} the port
 */
function freePort()
{
    return new Promise((resolve) =>
    {
        const probe = net.createServer();
        probe.listen(0, '127.0.0.1', () =>
        {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
}

/**
 * Starts the local class server with an empty database in a temporary folder.
 * @returns {Promise<{url:string, stop:function():void}>} the address and how to stop it
 */
async function startServer()
{
    const port = await freePort();
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'smartclass-test-'));
    const python = process.platform === 'win32' ? 'py' : 'python3';
    const child = spawn(python, [path.join(ROOT, 'server', 'server.py'), String(port), '--no-browser'], {
        env: Object.assign({}, process.env, { SMARTCLASS_PASSWORD: PASSWORD, SMARTCLASS_DATA_DIR: data, PYTHONUNBUFFERED: '1' })
    });
    let said = '';
    await new Promise((resolve, reject) =>
    {
        const give = setTimeout(() => reject(new Error('the server did not start: ' + said)), 15000);
        const hear = (chunk) =>
        {
            said += chunk;
            if (said.includes('is running'))
            {
                clearTimeout(give);
                resolve();
            }
        };
        child.stdout.on('data', hear);
        child.stderr.on('data', hear);
        child.on('exit', () => reject(new Error('the server stopped: ' + said)));
    });
    return {
        url: 'https://127.0.0.1:' + port,
        stop: () =>
        {
            child.removeAllListeners('exit');
            child.kill();
            fs.rmSync(data, { recursive: true, force: true });
        }
    };
}

/**
 * Opens one device: its own browser storage, no outside service, no AI key.
 * @param {object} browser - Chromium
 * @param {{width:number, height:number}} size - the screen
 * @param {string} who - a name for error messages
 * @param {string[]} errors - page errors are added here
 * @returns {Promise<object>} the device's page
 */
async function device(browser, size, who, errors)
{
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: size, serviceWorkers: 'block' });
    await answerQuestions(ctx);
    await ctx.route(/jsdelivr|storage\.googleapis|generativelanguage/, (r) => r.abort());
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = '';" }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) =>
    {
        errors.push(who + ': ' + e.message);
        if (process.env.SHOW_ERRORS)
        {
            console.log('  page error: ' + who + ': ' + e.message);
        }
    });
    page.on('dialog', (d) => d.accept());
    return page;
}

/**
 * Signs a student in on his phone (the local server: the e-mail from the class list).
 * @param {object} page - the phone
 * @param {string} base - the server's address
 * @param {string} email - the student
 */
async function studentIn(page, base, email)
{
    await page.goto(base + '/index.html?lan=1');
    await page.fill('#lan-email', email);
    await page.click('#lan-student-form button[type=submit]');
    await page.waitForURL(/student/);
}

/**
 * Replaces a phone's camera with a picture of a room with the board in it. The code on
 * the board is set from outside with window.__board(lesson, token).
 * @param {object} page - a student's page
 */
async function giveCamera(page)
{
    await page.evaluate(async () =>
    {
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

/**
 * The whole run.
 * @returns {Promise<void>}
 */
async function main()
{
    const server = await startServer();
    const browser = await chromium.launch();
    const errors = [];
    const cameras = [];                 // phones whose camera looks at the board
    let board = null;                   // the newest code the lecturer's page published
    const showBoard = (page) => board && page.evaluate((b) => window.__board && window.__board(b.sid, b.token), board).catch(() => {});
    try
    {
        // ------------------------------------------------------- the lecturer's PC
        scene = 'sign-in';
        const L = await device(browser, DESKTOP, 'lecturer', errors);
        L.on('request', (req) =>
        {
            if (req.method() === 'POST' && req.url().endsWith('/api/action'))
            {
                const sent = JSON.parse(req.postData() || '{}');
                const action = sent.action || sent;
                if (process.env.STEPS === '2')
                {
                    console.log('    PC -> server:', action.type, action.sid || action.id || '', JSON.stringify(action).length);
                }
                if (action.type === 'publishCode')
                {
                    board = { sid: action.sid, token: action.token };
                    cameras.forEach(showBoard);
                }
            }
        });
        await L.goto(server.url + '/index.html?lan=1');
        await L.click('#lan-login details summary');
        await L.fill('#lan-pass', PASSWORD);
        await L.click('#lan-load');                     // sign in and load the sample class
        await L.waitForURL(/lecturer/);
        check('the lecturer signs in on the PC', await L.isVisible('#start-session'));
        const A = await device(browser, PHONE, 'student A', errors);
        await studentIn(A, server.url, 'dana@demo');
        check('a student signs in on his phone; with no lesson there is nothing to scan', await A.isHidden('#scan-start') && await A.isHidden('#me-state'));

        // ---------------------------------------------------------------- lesson 1
        scene = 'lesson 1';
        await L.fill('#session-title', 'Morning lecture');
        await L.click('#start-session');
        await L.waitForSelector('#live:not([hidden])');
        await openAttendance(L);
        await A.waitForSelector('#scan-start:not([hidden])');
        await giveCamera(A);
        cameras.push(A);
        await until(() => board !== null, 'the first code of the lesson');
        await showBoard(A);
        await A.click('#scan-start');
        await isRegistered(A, SCAN_MS);
        await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('1/'));
        check('the phone films the code on the PC and the student is registered on the PC', await L.locator('#attendance-list tr.att-row').count() === 1);
        check('the phone says "registered", moves to the course page and has no scan button any more',
            await A.isVisible('#lesson-list') && await A.evaluate(() => document.querySelector('#scan-start').hidden && document.querySelector('#scanner').hidden));

        await L.click('#act-photo');                    // the class photo: a pop-up of the lecturer's page
        await L.waitForSelector('#photo-dialog[open]');
        await L.setInputFiles('#photo', PHOTO);
        await L.waitForSelector('#face-edit:not([hidden])');
        await L.waitForTimeout(1200);
        await L.evaluate(() => document.querySelector('#face-edit-view').scrollIntoView());
        const box = await (await L.$('#face-edit-view img')).boundingBox();
        await L.mouse.click(box.x + 0.07 * box.width, box.y + 0.76 * box.height);       // one box, on the first person
        await L.click('#face-save');
        await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
        await A.waitForSelector('#course-photo-note:not([hidden])');       // on his course page: the photo waits for him
        await A.click('#course-photo-go');
        await A.waitForSelector('#face-step:not([hidden])');
        await A.evaluate(() => document.querySelector('#face-pick-view').scrollIntoView());
        const mine = await (await A.$('#face-pick-view img')).boundingBox();
        await A.mouse.click(mine.x + 0.07 * mine.width + 3, mine.y + 0.76 * mine.height + 3);
        await A.waitForSelector('#face-confirm:not([hidden])');
        await A.click('#face-yes');
        await A.waitForFunction(() => document.querySelector('#face-step').hidden);
        await lessonNow(A);
        check('the student marks himself in the class photo and the photo closes by itself', await A.isVisible('#next-step.ok'));
        await L.waitForFunction(() => document.querySelector('#f-confirmed').textContent === '1');
        check('the PC shows that he marked himself', true);

        const B = await device(browser, PHONE, 'student B', errors);
        await studentIn(B, server.url, 'yossi@demo');
        await B.waitForSelector('#scan-start:not([hidden])');
        await L.evaluate(() => window.scrollTo(0, 0));
        await L.click('#manual-open');
        await L.fill('#manual-search', 'יוסי');
        await L.click('#manual-list li:has-text("יוסי כהן") button');
        await isRegistered(B);
        check('a student added by hand (by name, no e-mail typed) sees it on his phone', await B.evaluate(() => document.querySelector('#scan-start').hidden));
        await B.waitForSelector('#face-step:not([hidden])');
        await B.click('#face-place');                   // "there is no box on me"
        await B.evaluate(() => document.querySelector('#face-pick-view').scrollIntoView());
        const where = await (await B.$('#face-pick-view img')).boundingBox();
        await B.mouse.click(where.x + 0.5 * where.width, where.y + 0.5 * where.height);
        await B.waitForSelector('#place-confirm:not([hidden])');
        await B.click('#place-send');
        await B.waitForFunction(() => document.querySelector('#face-step').hidden);
        const waitingLine = await B.textContent('#next-step');
        const onCourse = await B.isVisible('#lesson-list');
        await lessonNow(B);
        check('a box request does not hold the student: the photo closes, he is on his course page, and he is told he is registered',
            onCourse && await B.isVisible('#next-step') && await B.isVisible('#me-state'));
        await L.waitForSelector('#photo-badge:not([hidden])');
        check('the lecturer\'s "class photo" button counts the request', /1/.test(await L.textContent('#photo-badge')));
        await L.click('#act-photo');
        await L.waitForSelector('#req-list li button');
        await L.click('#req-list li button');           // the lecturer approves the box
        await B.waitForFunction((old) => document.querySelector('#next-step').textContent !== old, waitingLine);
        await L.waitForFunction(() => document.querySelector('#f-confirmed').textContent === '2');
        check('the lecturer approves the box and the phone shows it', await B.isVisible('#next-step.ok'));
        await L.click('#photo-close');

        await L.evaluate(() => window.scrollTo(0, 0));
        await L.click('#end-session');                  // the page asks; the test answers yes
        await L.waitForSelector('#close-view:not([hidden])');
        check('the lesson ends: no code, and the way back to the list', await L.isHidden('#end-session') && await L.isHidden('#qr'));

        // ------------------------------------------------- lesson 2, the same day
        scene = 'lesson 2, the same day';
        const lesson1 = board.sid;
        await L.click('#close-view');
        await L.fill('#session-title', 'Afternoon tutorial');
        await L.click('#start-session');
        await L.waitForSelector('#live:not([hidden])');
        await openAttendance(L);
        await A.waitForSelector('#scan-start:not([hidden])');
        check('the phone of a student of lesson 1 moves to lesson 2 and offers to register', await A.isHidden('#me-state') && await A.isHidden('#face-step'));
        await until(() => board.sid !== lesson1, 'the first code of the second lesson');
        await showBoard(A);
        await A.click('#scan-start');
        await isRegistered(A, SCAN_MS);
        await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('1/'));
        check('the same student registers for the second lesson of the day', (await A.textContent('#me-state-sub')).includes('Afternoon tutorial'));
        await A.reload();                               // he leaves the site and comes back
        await isRegistered(A);
        check('after leaving and coming back he is still registered: his course page, with nothing to do',
            await A.isVisible('#lesson-list') && await A.evaluate(() => document.querySelector('#scan-start').hidden && document.querySelector('#face-step').hidden));
        check('a student who did not come to lesson 2 is not registered in it', await B.isVisible('#scan-start') && await B.isHidden('#me-state'));
        await L.click('#end-session');
        await L.waitForSelector('#close-view:not([hidden])');

        // ------------------------------------------------------ after the lesson
        scene = 'after the lesson';
        await L.click('#manual-open');                  // an appeal: "I was there, my phone did not work"
        await L.fill('#manual-search', 'כהן');
        await L.click('#manual-list li:has-text("יוסי כהן") button');
        await B.click('#tabs [data-tab="course"]');
        await B.waitForSelector('#lesson-list details.lesson:first-child summary .badge.manual');
        check('an appeal accepted by hand after the lesson shows on the student\'s course page', true);
        await L.click('[data-tab="sheet"]');
        await L.waitForSelector('#sheet-table tbody tr');
        const marks = (name) => L.$$eval('#sheet-table tbody tr', (trs, n) =>
        {
            const tr = trs.find((x) => x.textContent.includes(n));
            // on the screen ✅ = V and ✍️ = M (Noam, 30 Nov 2026); the Excel file keeps the letters
            return tr ? [...tr.children].map((td) => ({ '✅': 'V', '✍️': 'M' }[td.textContent] || td.textContent)).filter((c) => c === 'V' || c === 'M').join('') : null;
        }, name);
        check('the sheet: the first student has V in both lessons', await marks('דנה') === 'VV');
        check('the sheet: the second student has M in both lessons', await marks('יוסי') === 'MM');

        scene = 'all devices';
        check('no page raised an error', errors.length === 0);
        if (errors.length > 0)
        {
            console.log(errors);
        }
    }
    finally
    {
        await browser.close();
        server.stop();
    }
}

main().catch((e) =>
{
    results.push({ scene: scene, what: 'the run stopped: ' + e.message.split('\n')[0], ok: false });
    console.log('  FAILED: ' + scene + ': ' + e.message.split('\n')[0] + (process.env.SC_STACK ? '\n' + e.stack : ''));
}).finally(() =>
{
    const failed = results.filter((r) => !r.ok).length;
    const scenes = [...new Set(results.map((r) => r.scene))];
    for (const s of scenes)
    {
        const mine = results.filter((r) => r.scene === s);
        console.log((mine.every((r) => r.ok) ? 'ok   ' : 'FAIL ') + s + ' (' + mine.filter((r) => r.ok).length + '/' + mine.length + ')');
    }
    console.log('# two-device checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
