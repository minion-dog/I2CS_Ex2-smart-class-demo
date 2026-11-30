// =====================================================================
//  lesson.cjs - automatic users in a real browser (Playwright)
// =====================================================================
// An automatic lecturer and automatic students go through a whole lesson
// on the real pages (demo mode). Every step is checked:
//   1. attendance: a student films the code and is registered, and from
//      that moment he is done (no scan button, nothing holds him); a PHOTO
//      of the code registers nobody; with no internet the student is told he
//      is not registered; the lecturer adds a student by hand by his name;
//      registered against people in the photo; each student marks himself
//      and the photo closes; also after the lesson, inside the appeal week;
//      when the week has passed the photo is deleted and numbers stay; the
//      sheet's check rows; the Excel file
//   2. a second lesson on the same day: the student registers again; then a
//      comment from a shy student, "comments after the lesson only", the
//      comments' Excel file, a one-tap poll
//   3. the recorded lesson: transcript file -> numbers -> the lecturer's
//      report; students get the transcript with no names and no report
//   4. homework: PDF + deadline, the student's check before submitting
//      (the AI's answer is faked here), the class comparison, submit
//   5. "Delete the photo now" on a lesson that ended
//   6. a lesson that was left open: the lecturer is asked, and after six
//      hours it is closed by itself
//   7. the demo alone: sample students, a sample photo, answers to a poll
// The phone's camera is replaced by a moving picture of a room with the
// lesson's code in it, drawn by the site's own display code (the one the
// lecturer's screen uses), so the real scanner reads real flicker.
// Not here: real AI answers (no key is used in tests; the answers are faked).
// Since 29 Nov 2026 the class photo is a pop-up of the lecturer's page, and a student has two
// pages, "The lesson now" and his course page, where he lands once registered (course.cjs
// tests those changes themselves; here the lesson goes on through them).
//
// Run:  npm run test:browser
// Needs Playwright once:  npm i --no-save playwright && npx playwright install chromium

const { chromium, devices } = require('playwright');
const { answerQuestions } = require('./answer.cjs');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', '..');
const PHOTO = path.join(__dirname, '..', 'assets', 'class-sample.jpg');
const SHEET_PDF = path.join(__dirname, '..', 'assets', 'assignment-sample.pdf');
// a lesson's video (made with ffmpeg: 5:40 of tone, a pause at 4:57-4:58.5, VP8 + Opus, 360 KB)
const LESSON_VIDEO = path.join(__dirname, '..', 'assets', 'lesson-sample.webm');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
/** What the faked AI answers to a homework check. */
const FAKE_CHECK = {
    requirements: [
        { req: 'automatic attendance', status: 'met', where: 'Attendance.java' },
        { req: 'live polls', status: 'partly', where: 'Poll.java: results are not saved' },
        { req: 'AI lesson summary', status: 'missing', where: '' }
    ],
    fix: ['add the lesson summary'], quality: ['clear names'], class: 'Most of the class already has a summary.',
    next: ['summary', 'save poll results', 'tests'], summary: 'A Java app with QR attendance and polls, no summary yet.'
};

const results = [];
let scene = '';

/**
 * Records one check of the current scene.
 * @param {string} what - the sentence that must be true
 * @param {boolean} ok - whether it is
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
 * Serves the website's folder on a free port.
 * @returns {Promise<{url:string, close:function():void}>} the address and how to stop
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
        resolve({ url: 'http://127.0.0.1:' + server.address().port, close: () => server.close() })));
}

/**
 * Replaces Google's own code (Firebase) with a few lines that act like it: nobody is signed
 * in, and the Google window fails as window.nextAuthError says ("closed" when not set).
 * @param {object} ctx - browser context
 */
async function fakeGoogle(ctx)
{
    const modules = {
        'firebase-app.js': 'export function initializeApp(c) { return { options: c }; }',
        'firebase-auth.js': [
            'export function getAuth() { return { currentUser: null }; }',
            'export function onAuthStateChanged(auth, cb) { setTimeout(() => cb(null), 30); return () => {}; }',
            'export class GoogleAuthProvider { setCustomParameters() {} }',
            'export async function signInWithPopup() { await new Promise((r) => setTimeout(r, 50));',
            "    const e = new Error('Firebase: Error'); e.code = window.nextAuthError || 'auth/popup-closed-by-user'; throw e; }",
            'export async function signOut() {}'
        ].join('\n'),
        'firebase-firestore.js': ['export function initializeFirestore() { return {}; }', 'export function persistentLocalCache() { return {}; }',
            'export function persistentMultipleTabManager() { return {}; }'].join('\n')
    };
    await ctx.route(/gstatic\.com\/firebasejs\/[^/]+\/(firebase-[a-z]+\.js)$/, (r) =>
    {
        const name = /firebase-[a-z]+\.js$/.exec(r.request().url())[0];
        r.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: modules[name] || '' });
    });
}

/**
 * Opens a page of one automatic user and signs in (demo mode).
 * @param {object} ctx - browser context (one "classroom": the pages share the demo data)
 * @param {string} base - the site's address
 * @param {?string} email - a student's e-mail, or null for the lecturer
 * @param {string[]} errors - page errors are added here
 * @returns {Promise<object>} the page
 */
async function enter(ctx, base, email, errors)
{
    const page = await ctx.newPage();
    await page.setViewportSize(email === null ? DESKTOP : PHONE);
    page.on('pageerror', (e) => errors.push((email || 'lecturer') + ': ' + e.message));
    await page.goto(base + '/index.html?demo=1');
    if (email === null)
    {
        await page.click('#demo-lecturer');
        await page.waitForURL(/lecturer/);
    }
    else
    {
        await page.selectOption('#demo-student', email);
        await page.click('#demo-student-go');
        await page.waitForURL(/student/);
    }
    return page;
}

/**
 * Waits until a student's page says he is registered (on either of his two pages).
 * @param {object} page - the student's page
 * @param {number} [timeout] - ms
 * @returns {Promise<void>}
 */
async function registered(page, timeout)
{
    await page.waitForFunction(() => !document.querySelector('#me-state').hidden, null, { timeout: timeout || 10000 });
    // "You are registered" pops up when the lesson needs nothing more from him (decision 63): the
    // student takes its one button home, as a person would
    const popped = await page.waitForSelector('#reg-done[open]', { timeout: 1500 }).then(() => true, () => false);
    if (popped)
    {
        await page.click('#reg-done-go');
        await page.waitForFunction(() => !document.querySelector('#reg-done').open);
    }
}

/**
 * The page a student's site shows now.
 * @param {object} page - the student's page
 * @returns {Promise<string>} 'scan' (the lesson now) | 'course' | ''
 */
function shownTab(page)
{
    return page.evaluate(() => (document.querySelector('#tabs [aria-selected="true"]') || { dataset: {} }).dataset.tab || '');
}

/**
 * Opens the lecturer's class photo (a pop-up since 29 Nov 2026).
 * @param {object} page - the lecturer's page
 * @returns {Promise<void>}
 */
async function openPhoto(page)
{
    if (!await page.evaluate(() => document.querySelector('#photo-dialog').open))
    {
        await page.click('#act-photo');
    }
    await page.waitForSelector('#photo-dialog[open]');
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
 * Closes the lecturer's class photo.
 * @param {object} page - the lecturer's page
 * @returns {Promise<void>}
 */
async function closePhoto(page)
{
    if (await page.evaluate(() => document.querySelector('#photo-dialog').open))
    {
        await page.click('#photo-close');
    }
    await page.waitForFunction(() => !document.querySelector('#photo-dialog').open);
}

/**
 * Replaces a phone's camera with a picture of a room in which the open lesson's code is
 * shown (300 px in a 1280x720 picture, like a phone a few rows back).
 * @param {object} page - a student's page
 * @param {boolean} live - true = the code flickers and changes as on the board;
 *        false = one frozen frame of it (a photo of the board held to the camera)
 * @param {boolean} [gentle] - true = the board shows the gentle flicker (black on a dark grey)
 * @returns {Promise<void>}
 */
async function pointCameraAtBoard(page, live, gentle = false)
{
    await page.evaluate(async ([isLive, isGentle]) =>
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
        qr.setGentle(isGentle);
        // what the board shows now: the open lesson and its newest code (the demo keeps them in this browser)
        const onBoard = () =>
        {
            const data = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
            const open = Object.values(data.sessions).find((x) => x.endedAt === null);
            const codes = open ? Object.entries(data.sub[open.id].codes) : [];
            if (codes.length === 0)
            {
                return null;                          // no lesson is open: the board shows no new code
            }
            return encodePayload(open.id, codes.sort((a, b) => b[1].createdAt - a[1].createdAt)[0][0]);
        };
        let shown = onBoard();
        qr.setText(shown);
        qr.start();
        if (isLive)
        {
            setInterval(() =>
            {
                const now = onBoard();
                if (now !== null && now !== shown)
                {
                    shown = now;
                    qr.setText(now);
                }
            }, 300);
        }
        else
        {
            setTimeout(() => qr.stop(), 200);          // the picture freezes: this is a photo
        }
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
        navigator.mediaDevices.getUserMedia = async () => room.captureStream(30);    // a fresh camera every time it is opened
    }, [live, gentle]);
}

/**
 * The whole run.
 * @returns {Promise<void>}
 */
async function main()
{
    const site = await serve();
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ acceptDownloads: true });
    await answerQuestions(ctx);
    const errors = [];
    const aiCalls = [];
    const audioAsks = [];                // the pieces of sound sent to be transcribed
    let audioRefused = false;            // the AI refuses sound (a Worker stopped by its host, 30 Nov 2026)
    // No outside service is called: the face finder's model and the AI are cut off or faked.
    await ctx.route(/jsdelivr|storage\.googleapis/, (r) => r.abort());
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = 'TEST-KEY';" }));
    await ctx.route(/generativelanguage\.googleapis\.com/, async (r) =>
    {
        const body = JSON.parse(r.request().postData());
        const asked = (body.contents[0].parts || []).map((part) => part.text || '').join('\n');
        aiCalls.push(asked);
        // a homework check gets a real-looking answer; every other request (the photo, the
        // lesson report) gets an unusable one on purpose: the pages must cope with that
        let text = asked.includes('THE ASSIGNMENT SHEET') ? JSON.stringify(FAKE_CHECK) : 'not json';
        const sound = (body.contents[0].parts || []).find((part) => part.inline_data && /^audio\//.test(part.inline_data.mime_type));
        if (sound && audioRefused)
        {
            await r.fulfill({ status: 503, contentType: 'text/html', body: '<html>Worker exceeded resource limits</html>' });
            return;
        }
        if (sound)
        {
            audioAsks.push({ type: sound.inline_data.mime_type, bytes: Math.floor(sound.inline_data.data.length * 3 / 4) });
            text = 'שלום לכולם, היום נדבר על רשימות מקושרות.';
        }
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) });
    });
    await ctx.route(/api\.github\.com/, (r) => r.fulfill({ contentType: 'application/json',
        body: JSON.stringify({ tree: [{ path: 'README.md', type: 'blob', size: 100 }, { path: 'src/Attendance.java', type: 'blob', size: 300 }] }) }));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ contentType: 'text/plain', body: '// file' }));

    const first = await ctx.newPage();
    await first.goto(site.url + '/index.html?demo=1');
    await first.waitForSelector('#demo-student option', { state: 'attached' });     // the sample class loads by itself
    const students = await first.$$eval('#demo-student option', (os) => os.map((o) => ({ email: o.value, name: o.textContent })));
    const emails = students.map((x) => x.email);
    await first.close();
    const L = await enter(ctx, site.url, null, errors);
    // A browser pop-up must never be used: some browsers block it and answer "no" by themselves.
    // Here it is answered "no" the same way, and counted as an error.
    L.on('dialog', (d) =>
    {
        errors.push('a browser pop-up: ' + d.message());
        d.dismiss();
    });

    // ------------------------------------------------------------ 1. attendance
    scene = 'attendance';
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    check('the lesson starts with its join code (a plain QR that opens the site), "Take attendance" under it, no attendance code yet',
        await L.isVisible('#join-code') && await L.isHidden('#qr') && await L.isVisible('#att-open') && await L.isHidden('#att-close'));
    // Maor, 30 Nov 2026: "full screen" in the card's corner, apart from the lesson's step under the code;
    // projector mode by the e-mail in the top bar, as a setting of the page
    check('"full screen" is in the top corner of the code card, above the code, and not next to "Take attendance"',
        await L.isVisible('#fullscreen') && await L.evaluate(() => document.querySelector('#fullscreen').closest('.qr-head') !== null
            && document.querySelector('#fullscreen').getBoundingClientRect().bottom <= document.querySelector('#join-code').getBoundingClientRect().top
            && document.querySelector('#att-open').parentElement.querySelector('#fullscreen') === null));
    check('projector mode is switched in the top bar, next to the e-mail',
        await L.isVisible('#projector-btn') && await L.evaluate(() => document.querySelector('#projector-btn').closest('.topbar') !== null
            && document.querySelector('#projector-btn').previousElementSibling.classList.contains('who')));
    const waiter = await enter(ctx, site.url, emails[2], errors);
    check('a student who opens the site before attendance is in the lesson (questions), with no scan button yet',
        await shownTab(waiter) === 'scan' && await waiter.isVisible('#live-card') && await waiter.isHidden('#scan-start'));
    // ① joined (Maor, 30 Nov 2026): opening the lesson on the phone, by the join code or from the site,
    // puts him on the lecturer's list with the time he came in, before any attendance
    await L.waitForFunction(() => document.querySelectorAll('#attendance-list tr.joined-row').length === 1);
    check('a student who opens the lesson on his phone is on the lecturer\'s list as "joined, not registered", with the time he came in',
        await L.locator('#attendance-list tr.joined-row .badge.joined').count() === 1
        && /\d:\d\d/.test(await L.textContent('#attendance-list tr.joined-row td:nth-child(2)'))
        && (await L.textContent('#n-joined')).startsWith('1/') && (await L.textContent('#n-present')).startsWith('0'));
    // Maor, 30 Nov 2026: the whole class in view, with no button to show or hide it
    check('the rest of the class list is in view: each one "did not join", with "mark present", and no button to hide them',
        await L.locator('#attendance-list tr.rest-row').count() === students.length - 1
        && await L.locator('#attendance-list tr.rest-row .badge.absent').count() === students.length - 1
        && await L.locator('#attendance-list tr.rest-row button').count() === students.length - 1
        && await L.locator('#class-rest').count() === 0);
    await waiter.close();
    await L.click('#att-open');
    await L.waitForSelector('#photo-dialog[open]');
    check('"Take attendance" opens the class photo as step 1, with a way to go on without a photo', await L.isVisible('#att-step') && await L.isVisible('#att-skip'));
    await L.click('#att-skip');
    await L.waitForFunction(() => !document.querySelector('#qr').hidden);
    check('then the attendance code is on the screen, with "Close attendance"', await L.isVisible('#qr') && await L.isVisible('#att-close') && await L.isHidden('#join-code'));
    await L.click('#fullscreen');
    await L.waitForTimeout(500);
    const big = await L.evaluate(() =>
    {
        const code = document.querySelector('#qr').getBoundingClientRect();
        const layer = document.querySelector('#qr-wrap').getBoundingClientRect();
        return { code: code.width, layer: layer.width, screen: innerWidth, high: innerHeight };
    });
    check('"Big code for the projector" fills the screen: the code is as high as the screen allows',
        big.layer >= big.screen - 2 && big.code >= Math.min(big.high - 90, big.screen * 0.9));
    await L.click('#qr-wrap');
    await L.waitForTimeout(300);
    check('a click on the big code brings the page back', (await L.evaluate(() => document.querySelector('#qr').getBoundingClientRect().width)) < 300);
    await L.click('#fullscreen');
    await L.waitForSelector('#qr-back', { state: 'visible' });
    await L.click('#qr-back');
    await L.waitForTimeout(300);
    check('"Back" on the big code brings the page back too', await L.evaluate(() => !document.querySelector('#qr-wrap').classList.contains('full')));
    const filmer = await enter(ctx, site.url, emails[2], errors);
    await pointCameraAtBoard(filmer, true);
    await filmer.click('#scan-start');
    await filmer.waitForSelector('#reg-done[open]', { timeout: 25000 });
    check('a student who films the live code sees "You are registered" in a pop-up, with the lesson\'s name and one button home',
        (await filmer.textContent('#reg-done-line')).length > 5 && await filmer.isVisible('#reg-done-go'));
    await registered(filmer, 25000);
    await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('1/'));
    check('a student who films the live code is registered as in class', await L.locator('#attendance-list .badge.present').count() === 1);
    check('his row now has two times, when he came in and when he registered, and he is no longer "joined, not registered"',
        await L.locator('#attendance-list tr.joined-row').count() === 0
        && /\d:\d\d/.test(await L.textContent('#attendance-list tr.att-row td:nth-child(2)'))
        && /\d:\d\d/.test(await L.textContent('#attendance-list tr.att-row td:nth-child(3)')));
    check('once registered the student is done: he is on his course page, no scan button, the camera is off',
        await shownTab(filmer) === 'course' && await filmer.evaluate(() => document.querySelector('#scan-start').hidden
            && document.querySelector('#scanner').hidden && document.querySelector('#face-step').hidden));
    await filmer.close();
    const cheater = await enter(ctx, site.url, emails[3], errors);
    await pointCameraAtBoard(cheater, false);
    await cheater.click('#scan-start');
    await cheater.waitForTimeout(8000);
    check('a photo of the code registers nobody', await cheater.isHidden('#me-state')
        && await L.locator('#attendance-list tr.att-row').count() === 1);
    check('he opened the lesson, so he is on the list as "joined, not registered", with "mark present" for the lecturer',
        await L.locator('#attendance-list tr.joined-row').count() === 1
        && (await L.textContent('#attendance-list tr.joined-row button')).length > 0);
    await cheater.close();
    const noNet = await enter(ctx, site.url, emails[5], errors);
    await pointCameraAtBoard(noNet, true);
    await ctx.setOffline(true);
    await noNet.click('#scan-start');
    await noNet.waitForSelector('#scan-result.error', { timeout: 25000 });
    check('with no internet the student is told he is NOT registered', await noNet.isHidden('#me-state')
        && await L.locator('#attendance-list tr.att-row').count() === 1);
    await ctx.setOffline(false);
    await noNet.close();
    // "What if the phone does not give the camera?" (classmates, 30 Nov 2026): how to allow it on his
    // phone, and a request to be marked instead, with its note written for him
    const noCam = await enter(ctx, site.url, emails[6], errors);
    await noCam.evaluate(() =>
    {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission dismissed', 'NotAllowedError'); };
    });
    await noCam.click('#scan-start');
    await noCam.waitForSelector('#scan-result.error');
    check('a camera the browser may not use: he is told how to allow it, and offered to ask the lecturer instead',
        /הרשאות|Permissions|aA|הסמל|icon|אישור|Allow/.test(await noCam.textContent('#scan-result')) && await noCam.isVisible('#scan-ask')
        && /🙋/.test(await noCam.textContent('#scan-ask')));
    await noCam.click('#scan-ask');
    await noCam.waitForSelector('#lesson-list details.lesson[open] .ask-box textarea');
    check('the request opens with its note already written for him (he may change it)',
        (await noCam.inputValue('#lesson-list details.lesson[open] .ask-box textarea')).length > 10);
    await noCam.click('#lesson-list details.lesson[open] .ask-box .row button:not(.secondary)');
    await noCam.waitForSelector('#lesson-list details.lesson[open] .ask-state.waiting');
    // projector mode keeps requests off the board: the lecturer turns it off to answer, then on again
    await L.waitForSelector('#asks-card:not([hidden]) #ask-list .ask-item', { state: 'attached' });
    check('the lecturer gets it in the live lesson at once, with its note', /מצלמה|camera/i.test(await L.textContent('#ask-list')));
    await L.click('#projector-btn');
    await L.click('#ask-list .ask-item .ask-actions button.secondary');            // "no" here: the counts below stay as they are
    await noCam.waitForSelector('#lesson-list details.lesson[open] .ask-state.no');
    await L.click('#projector-btn');
    check('the answer reaches his phone', await L.evaluate(() => document.querySelector('#projector-btn').getAttribute('aria-pressed') === 'true'));
    await noCam.close();
    // three more are added by hand, by name (no e-mail is typed): 4 registered
    await L.click('#manual-open');
    check('"add by hand" lists the students who are not registered yet', await L.locator('#manual-list li').count() === students.length - 1);
    for (const who of [students[0], students[1], students[4]])
    {
        await L.fill('#manual-search', who.name.split(' ')[0]);          // a part of the name is enough
        await L.click('#manual-list li:has-text("' + who.name + '") button');
        await L.waitForFunction((n) => ![...document.querySelectorAll('#manual-list li')].some((li) => li.textContent.includes(n)), who.name);
    }
    check('three students were added by hand with one tap each', await L.textContent('#n-manual') === '3'
        && (await L.textContent('#n-present')).startsWith('4/'));
    // a new student who is not on the class list (he joined late): his name and the e-mail of
    // his Google account, in the same box; and what was added is taken out again right there
    const roomBefore = await L.textContent('#n-present');
    await L.fill('#manual-search', 'Avi');
    check('a name that is not on the class list goes into the "new student" form by itself', await L.inputValue('#ns-name') === 'Avi');
    await L.fill('#ns-name', 'Avi New');
    await L.fill('#ns-email', ' Avi.New@Gmail.com ');
    await L.click('#ns-add');
    await L.waitForFunction(() => document.querySelector('#n-manual').textContent === '4');
    check('a new student is put on the class list and marked present with one press',
        await L.textContent('#n-present') === '5/' + (students.length + 1)
        && await L.locator('#attendance-list tr:has-text("Avi New")').count() === 1
        && (await L.textContent('#ns-status')).includes('Avi New') && await L.inputValue('#ns-email') === '');
    await L.click('#attendance-list tr:has-text("Avi New") button');
    await L.waitForFunction(() => document.querySelector('#n-manual').textContent === '3');
    await L.evaluate(() => document.querySelector('#tabs [data-tab="roster"]').click());
    await L.click('#roster-list li:has-text("avi.new@gmail.com") button');
    await L.waitForFunction(() => !document.querySelector('#roster-list').textContent.includes('avi.new@gmail.com'));
    await L.evaluate(() => document.querySelector('#tabs [data-tab="live"]').click());
    check('and he is taken out of the lesson and off the class list right there', await L.textContent('#n-present') === roomBefore);
    await L.click('#manual-open');
    await openPhoto(L);                               // "The class photo" opens its pop-up
    await L.setInputFiles('#photo-file', PHOTO);      // "upload a photo from this device"
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForTimeout(1200);
    await L.evaluate(() => document.querySelector('#face-edit-view').scrollIntoView());
    const box = await (await L.$('#face-edit-view img')).boundingBox();
    for (const fx of [0.07, 0.22])                    // the lecturer marks 2 people in the photo
    {
        await L.mouse.click(box.x + fx * box.width, box.y + 0.76 * box.height);
    }
    check('a photo uploaded from the device opens, and the lecturer added two boxes by tapping', await L.textContent('#face-count') === '2');
    await L.click('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);      // saved: the pop-up closes
    await openPhoto(L);
    await L.waitForSelector('#face-live:not([hidden])');
    const line = await L.textContent('#head-compare');
    // the same line stands at the top of the page too, where nobody has to scroll for it
    check('4 registered and 2 in the photo is shown as a mismatch, in the photo card and at the top of the page',
        /4/.test(line) && /2/.test(line)
        && (await L.getAttribute('#head-compare', 'class')).includes('error')
        && await L.isVisible('#head-top') && await L.textContent('#head-top') === line
        && (await L.getAttribute('#head-top', 'class')).includes('error'));
    const S = await enter(ctx, site.url, emails[0], errors);
    await S.waitForSelector('#face-step:not([hidden])');
    await S.evaluate(() => document.querySelector('#face-pick-view').scrollIntoView());
    const sBox = await (await S.$('#face-pick-view img')).boundingBox();
    await S.mouse.click(sBox.x + 0.07 * sBox.width + 4, sBox.y + 0.76 * sBox.height + 4);
    await S.waitForSelector('#face-confirm:not([hidden])');
    await S.click('#face-yes');
    await L.waitForFunction(() => document.querySelector('#f-confirmed').textContent === '1');
    check('the student marked himself and the lecturer sees it', true);
    await S.waitForFunction(() => document.querySelector('#face-step').hidden);
    await S.waitForSelector('#reg-done[open]');
    const popped = await S.textContent('#reg-done-line');
    await S.click('#reg-done-go');
    const after = await shownTab(S);
    await S.click('#tabs [data-tab="scan"]');
    check('after marking, the photo closes, "You are registered" pops up and its button takes him to his home page, and "The lesson now" says he is done',
        popped.length > 5 &&
        after === 'course' && await S.isVisible('#next-step.ok') && await S.isHidden('#scan-start') && await S.isVisible('#face-open'));
    const S2 = await enter(ctx, site.url, emails[1], errors);
    await S2.waitForSelector('#face-step:not([hidden])');
    check('a classmate sees that box as taken', await S2.locator('#face-pick-view .fv-box.taken').count() === 1);
    const stored = () => L.evaluate(() => JSON.stringify(localStorage).includes('data:image'));
    // the question before ending is a box of the page, so a browser that blocks pop-ups still
    // asks it; "Cancel" keeps the lesson open
    await closePhoto(L);
    await L.evaluate(() =>
    {
        window.__askByHand = true;
    });
    await L.click('#end-session');
    await L.waitForSelector('dialog.ask[open]');
    const question = await L.textContent('dialog.ask .ask-text');
    const yesWords = await L.textContent('dialog.ask .ask-yes');
    await L.click('dialog.ask .ask-no');
    await L.waitForSelector('dialog.ask', { state: 'detached' });
    check('"End the lesson" asks in a box of the page, with the lesson\'s name; "Cancel" keeps the lesson open',
        question.includes(await L.textContent('#hero-title')) && yesWords === await L.textContent('#end-session')
        && await L.isVisible('#end-session') && await L.isVisible('#qr'));
    await L.evaluate(() =>
    {
        window.__askByHand = false;
    });
    await L.click('#end-session');
    await L.waitForSelector('#close-view:not([hidden])');
    await openPhoto(L);
    await L.waitForSelector('#photo-kept:not([hidden])');
    check('after the lesson the photo is kept for appeals, and the screen says until when', await stored()
        && await L.isVisible('#face-live') && await L.isHidden('#photo-take') && await L.isVisible('#photo-forget'));
    await closePhoto(L);
    // the appeal week: a student who did not mark himself in class can still do it
    await S2.waitForSelector('#face-after:not([hidden])');
    await S2.evaluate(() => document.querySelector('#face-pick-view').scrollIntoView());
    const lateBox = await (await S2.$('#face-pick-view img')).boundingBox();
    await S2.mouse.click(lateBox.x + 0.22 * lateBox.width + 4, lateBox.y + 0.76 * lateBox.height + 4);
    await S2.waitForSelector('#face-confirm:not([hidden])');
    await S2.click('#face-yes');
    await L.waitForFunction(() => document.querySelector('#f-confirmed').textContent === '2');
    check('a student marks himself after the lesson, inside the appeal week', true);
    // a week passes: the lecturer's page deletes the photo by itself and keeps the numbers
    await L.evaluate(() =>
    {
        const data = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        for (const lesson of Object.values(data.sessions))
        {
            lesson.photoUntil = Date.now() - 1000;
        }
        localStorage.setItem('smartclass-demo-v1', JSON.stringify(data));
    });
    await L.reload();
    await L.waitForFunction(() => !JSON.stringify(localStorage).includes('data:image'));
    const numbers = await L.evaluate(() => Object.values(JSON.parse(localStorage.getItem('smartclass-demo-v1')).sessions)[0].headcount);
    check('when the week has passed the photo is deleted and only numbers stay',
        numbers.count === 2 && numbers.inPerson === 4 && numbers.confirmed === 2);
    await S.waitForFunction(() => document.querySelector('#face-step').hidden);
    check('the students no longer see the photo', await S2.isHidden('#face-step'));
    await L.click('[data-tab="sheet"]');
    await L.waitForSelector('#sheet-table tfoot tr');
    const foot = await L.$$eval('#sheet-table tfoot tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent).join('|')));
    check('the sheet shows registered 4, in the photo 2, mismatch', foot[0].includes('|4|') && foot[1].includes('|2|')
        && await L.locator('#sheet-table tfoot td.mismatch').count() === 1);
    check('"needs attention" waits for the fourth lesson (one lesson so far)', await L.isHidden('#sheet-low'));
    const [xlsx] = await Promise.all([L.waitForEvent('download'), L.click('#sheet-xlsx')]);
    check('the attendance Excel file downloads', fs.readFileSync(await xlsx.path()).slice(0, 2).toString() === 'PK');

    // ------------------------------------------------------- 2. comments, poll
    scene = 'comments and poll';
    await L.click('[data-tab="home"]');
    await L.fill('#session-title', 'Lesson 2');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await openAttendance(L);
    // a second lesson on the same day: a student of the first lesson registers again
    await S.waitForSelector('#scan-start:not([hidden])');
    check('a second lesson on the same day: the student is offered to register again', await S.isHidden('#me-state'));
    // in this lesson the lecturer chose the gentle flicker: the code is black on a dark grey, not black and white
    await L.check('#qr-gentle');
    await L.waitForTimeout(200);
    const colours = await L.evaluate(() =>
    {
        const c = document.querySelector('#qr');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let brightest = 0;
        let grey = true;
        let ring = false;
        for (let y = 0; y < c.height; y++)
        {
            for (let x = 0; x < c.width; x++)
            {
                const i = (y * c.width + x) * 4;
                const middle = Math.abs(x - c.width / 2) < 0.3 * c.width && Math.abs(y - c.height / 2) < 0.3 * c.height;
                if (middle)
                {
                    brightest = Math.max(brightest, d[i], d[i + 1], d[i + 2]);   // the code itself
                    grey = grey && d[i] === d[i + 1] && d[i + 1] === d[i + 2];
                }
                else if (d[i] + d[i + 1] + d[i + 2] === 0)
                {
                    ring = true;                                     // the still black frame around it
                }
            }
        }
        return { brightest: brightest, grey: grey, ring: ring };
    });
    await pointCameraAtBoard(S, true, true);
    await S.click('#scan-start');
    await registered(S, 25000);
    await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('1/'));
    check('the same student is registered in the second lesson too', (await S.textContent('#me-state-sub')).includes('Lesson 2'));
    check('the gentle flicker: the code is black on a dark grey (no colour, nothing brighter than 80) inside the still black frame, no offer of the strong code yet, and a student who films it is registered',
        colours.brightest <= 80 && colours.brightest > 0 && colours.grey && colours.ring && await L.isHidden('#qr-strong')
        && await S.evaluate(() => !document.querySelector('#me-state').hidden));
    await L.uncheck('#qr-gentle');
    check('the student sees what was checked, in one line', (await S.textContent('#me-trust')).includes('✓') && await S.isVisible('#me-trust'));
    await S.reload();                                 // he leaves the site and comes back
    await registered(S);
    check('a student who leaves and comes back is still registered: his course page opens, with no scan button',
        await shownTab(S) === 'course' && await S.evaluate(() => document.querySelector('#scan-start').hidden));
    await S2.waitForSelector('#demo-join:not([hidden])');
    await S2.click('#demo-join');                     // demo only: a second window of one browser registers with one press
    await registered(S2);
    await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('2/'));
    check('demo: a window of the same browser registers with one press (it cannot film its own screen)', true);
    await S.click('#tabs button[data-tab="scan"]');
    await S.waitForSelector('#live-card:not([hidden])');
    await S.fill('#comment-text', 'I did not understand the last part');
    await S.check('#comment-anon');
    await S.click('#comment-send');
    await L.waitForFunction(() => document.querySelector('#comment-feed').textContent.includes('did not understand'));
    check('the lecturer sees the comment, with no name', !(await L.textContent('#comment-feed')).includes(emails[0]));
    // Maor, 30 Nov 2026: the author fixes or deletes his own comment; nobody else has the buttons
    check('only the author has "Edit" and "Delete" on his comment (not the other student, not the lecturer)',
        await S.locator('#comment-feed .comment .c-edit').count() === 1 && await S.locator('#comment-feed .comment .c-delete').count() === 1
        && await S2.locator('#comment-feed .comment .c-edit').count() === 0 && await L.locator('#comment-feed .comment .c-edit').count() === 0);
    await S.click('#comment-feed .comment .c-edit');
    await S.fill('#comment-feed .comment-edit', 'I did not understand the last part (the inner loop)');
    await S.click('#comment-feed .comment-editor button:not(.secondary)');
    await L.waitForFunction(() => document.querySelector('#comment-feed').textContent.includes('(the inner loop)'));
    const edited = await L.evaluate(() => (document.documentElement.lang === 'en' ? 'edited' : 'נערך'));
    check('he fixes it: the lecturer sees the new text, marked as edited', (await L.textContent('#comment-feed')).includes('(' + edited + ')')
        && !(await L.textContent('#comment-feed')).includes('last part\n'));
    await S.fill('#comment-text', 'a comment sent by mistake');
    await S.click('#comment-send');
    await L.waitForFunction(() => document.querySelector('#comment-feed').textContent.includes('sent by mistake'));
    await S.locator('#comment-feed .comment', { hasText: 'sent by mistake' }).locator('.c-delete').click();
    await L.waitForFunction(() => !document.querySelector('#comment-feed').textContent.includes('sent by mistake'));
    check('he deletes a comment sent by mistake (the page asks first): it is gone from the lecturer\'s page too',
        (await L.textContent('#comment-feed')).includes('(the inner loop)'));
    await L.uncheck('#comments-live');
    await S.waitForFunction(() => document.querySelector('#comment-text').disabled);
    check('"after the lesson only" closes the student\'s comment box', await S.isVisible('#comments-later'));
    const [comments] = await Promise.all([L.waitForEvent('download'), L.click('#comments-xlsx')]);
    check('the comments Excel file downloads', fs.readFileSync(await comments.path()).slice(0, 2).toString() === 'PK');
    await L.click('#quiz-presets button');
    await L.waitForSelector('#quiz-stage:not([hidden]) .qz-bars');
    await S.waitForSelector('#quiz-play .qz-btn');
    check('one tap opens the poll on the phone', await S.locator('#quiz-play .qz-btn').count() === 3);
    await S.locator('#quiz-play .qz-btn').first().click();
    await L.waitForFunction(() => /1/.test(document.querySelector('#quiz-stage .qz-bars').textContent));
    check('the answer is counted on the board', true);
    await S2.waitForSelector('#quiz-play .qz-btn');
    await S2.locator('#quiz-play .qz-btn').nth(1).click();
    await S2.waitForTimeout(300);
    check('a student cannot answer twice', await S2.locator('#quiz-play .qz-btn:not([disabled])').count() === 0);
    await L.click('#quiz-stage .qz-skip');            // the lecturer closes the poll: results, then back to the lesson
    await L.waitForTimeout(300);
    await L.click('#quiz-stage .qz-go');
    await L.waitForTimeout(300);
    // each phone closes its own thank-you screen a few seconds after it got the end: wait for both
    const leaves = (page) => page.waitForFunction(() => document.querySelector('#quiz-play').hidden, null, { timeout: 15000 }).then(() => true, () => false);
    check('the finished question leaves the phone by itself: nothing holds the student', await leaves(S) && await leaves(S2));

    // ------------------------------------------------------ 3. recorded lesson
    scene = 'recorded lesson';
    await L.click('[data-tab="summary"]');          // the recorded lesson has its own tab (30 Nov 2026)
    await L.click('#tr-sample');
    await L.waitForSelector('#talk-box:not([hidden])');
    check('the numbers appear without AI (3 minutes, 87 words a minute)', await L.textContent('#talk-minutes') === '3'
        && await L.textContent('#talk-wpm') === '87');
    check('a tip is given for many filler words', await L.locator('#talk-tips li').count() >= 1);
    // what the class asked, by the minute (decision 84): the student's public question, its time, no name
    await L.waitForFunction(() => document.querySelectorAll('#timeline-list li').length === 1);
    check('"What the class asked" shows the student\'s public question at its minute, and the busiest five minutes',
        (await L.textContent('#timeline-list')).includes('(the inner loop)') && /\d+:\d\d/.test(await L.textContent('#timeline-list li .mono'))
        && /\d+:\d\d/.test(await L.textContent('#timeline-busy')));
    const coachFrom = aiCalls.length;
    await L.click('#make-coach');
    await L.waitForSelector('#coach-card:not([hidden])');
    check('the report is still shown when the AI answer is unusable', await L.isVisible('#coach-box'));
    const coachAsk = aiCalls.slice(coachFrom).find((a) => a.includes('public questions during the lesson')) || '';
    check('the lecturer\'s report reads what the class asked, each question with its time, and no name or e-mail',
        /\[\d+:\d\d\] I did not understand the last part \(the inner loop\)/.test(coachAsk) && !emails.some((e) => coachAsk.includes(e)));
    // the summary is asked with the lesson's public comment, and no name (decision 58)
    const asksBefore = aiCalls.length;
    await L.click('#make-summary');
    await L.waitForFunction(() => document.querySelector('#rec-status').textContent === '✓', null, { timeout: 15000 });
    const summaryAsk = aiCalls.slice(asksBefore).join('\n');
    check('the summary is asked with the lesson\'s public comment, and no name or e-mail', summaryAsk.includes('I did not understand the last part')
        && summaryAsk.includes('questions and comments') && !emails.some((e) => summaryAsk.includes(e)));
    const transcript = await L.textContent('#transcript-box');
    check('no speaker name is stored in the transcript', !/דנה|יוסי/.test(transcript) && /דובר 1/.test(transcript));
    await S.click('#tabs button[data-tab="course"]');
    const today = S.locator('#lesson-list details.lesson').first();
    await today.locator('summary.lesson-head').click();
    await today.locator('details.lesson-more').first().locator('summary').click();
    await S.waitForFunction(() => document.querySelector('#lesson-list details.lesson .transcript-text').textContent.length > 100);
    const studentPage = await S.content();
    check('students get the transcript but never the lecturer\'s report', !studentPage.includes('coach-box'));
    // a whole recorded lesson, from its video file (Maor, 30 Nov 2026): the browser takes out the sound,
    // cuts it in the pause near five minutes, and each piece goes to the AI as a small WAV with its time
    await L.setInputFiles('#rec-upload', LESSON_VIDEO);
    await L.waitForFunction(() => document.querySelector('#rec-upload-stop').hidden
        && document.querySelector('#rec-status').textContent.startsWith('✓'), null, { timeout: 30000 });
    const fromVideo = await L.textContent('#transcript-box');
    check('a lesson\'s video is transcribed in pieces: its sound only, cut in the pause near 5:00, each piece with its time',
        audioAsks.length === 2 && audioAsks.every((a) => a.type === 'audio/wav')
        && fromVideo.includes('[0:00] שלום לכולם') && /\[4:5[78]\] שלום לכולם/.test(fromVideo));
    check('every piece fits one request to the AI (a five-minute piece is about 9.6 MB, the limit is 18 MB)',
        audioAsks.every((a) => a.bytes > 1000000 && a.bytes <= 18 * 1024 * 1024));
    check('the new transcript opens by itself (it was folded away: Maor, 30 Nov 2026)',
        await L.evaluate(() => document.querySelector('#transcript-box').closest('details').open));
    // a recording with no sound: said so, not "✓ transcribed"
    const silentWav = Buffer.alloc(44 + 16000 * 2 * 3);
    silentWav.write('RIFF', 0);
    silentWav.writeUInt32LE(silentWav.length - 8, 4);
    silentWav.write('WAVEfmt ', 8);
    silentWav.writeUInt32LE(16, 16);
    silentWav.writeUInt16LE(1, 20);
    silentWav.writeUInt16LE(1, 22);
    silentWav.writeUInt32LE(16000, 24);
    silentWav.writeUInt32LE(32000, 28);
    silentWav.writeUInt16LE(2, 32);
    silentWav.writeUInt16LE(16, 34);
    silentWav.write('data', 36);
    silentWav.writeUInt32LE(16000 * 2 * 3, 40);
    const soundsBefore = audioAsks.length;
    await L.setInputFiles('#rec-upload', { name: 'silent.wav', mimeType: 'audio/wav', buffer: silentWav });
    await L.waitForFunction(() => document.querySelector('#rec-upload-stop').hidden && !document.querySelector('#rec-status').textContent.startsWith('✓')
        && document.querySelector('#rec-status').textContent.length > 10, null, { timeout: 30000 });
    check('a silent recording: "no sound in this recording", nothing sent to the AI',
        /לא נמצא קול|no sound/i.test(await L.textContent('#rec-status')) && audioAsks.length === soundsBefore);
    // "transcribe from the link" (decision 91): a direct link to the lesson's file is downloaded and cut into pieces
    // like a chosen file; a Zoom link says what to do instead, and nothing is sent
    await L.route('https://media.example.test/**', (route) => route.fulfill({
        status: 200, body: fs.readFileSync(LESSON_VIDEO),
        headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' }
    }));
    const linkAsksBefore = audioAsks.length;
    await L.fill('#rec-link', 'https://media.example.test/lesson-3.webm');
    await L.click('#rec-from-link');
    await L.waitForFunction(() => document.querySelector('#rec-upload-stop').hidden
        && document.querySelector('#rec-status').textContent.startsWith('✓'), null, { timeout: 30000 });
    check('"transcribe from the link": a direct link to the recording is downloaded and transcribed in its pieces',
        audioAsks.length === linkAsksBefore + 2);
    await L.fill('#rec-link', 'https://ariel-ac-il.zoom.us/rec/share/abc?pwd=x');
    await L.click('#rec-from-link');
    await L.waitForFunction(() => /זום|Zoom/.test(document.querySelector('#rec-status').textContent));
    check('a Zoom link: the page says to download it from Zoom and choose the file; nothing is sent',
        audioAsks.length === linkAsksBefore + 2 && !(await L.isDisabled('#rec-from-link')));
    await L.fill('#rec-link', '');
    // the AI refuses every piece (on 30 Nov the free Worker was stopped by its host): never "✓", and the reason is said
    audioRefused = true;
    const refusedRun = await L.evaluate(async () =>
    {
        const { transcribeRecording } = await import('./js/ui/recorder.js');
        const file = new File([await (await fetch('test/assets/lesson-sample.webm')).blob()], 'lesson.webm', { type: 'video/webm' });
        const kept = [];
        const r = await transcribeRecording({ addTranscript: async (sid, i, text) => kept.push(text) }, 'none', file, () => {}, () => false, [0, 0]);
        return Object.assign(r, { kept: kept.length });
    });
    audioRefused = false;
    check('when the AI refuses every piece: none saved, each counted as failed, with the AI\'s own answer (HTTP 503) to say',
        refusedRun.pieces === 2 && refusedRun.failed === 2 && refusedRun.saved === 0 && refusedRun.kept === 0 && /503/.test(refusedRun.error));

    await L.click('[data-tab="live"]');

    // ------------------------------------------------------------- 4. homework
    scene = 'homework';
    await L.click('[data-tab="assignments"]');
    await L.click('#a-create');
    check('an assignment with no PDF is refused', await L.locator('#a-list .a-item').count() === 0);
    await L.setInputFiles('#a-pdf', SHEET_PDF);
    await L.waitForSelector('#a-drop.ready');
    const tomorrow = new Date(Date.now() + 26 * 3600 * 1000);
    const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    await L.fill('#a-due', iso(tomorrow));
    await L.click('#a-create');
    await L.waitForSelector('#a-list .a-item');
    check('the lecturer side has no AI button', await L.locator('#tab-assignments button:has-text("AI")').count() === 0);
    const before = aiCalls.length;
    for (const [page, repo] of [[S, 'https://github.com/student-a/ex3'], [S2, 'https://github.com/student-b/ex3']])
    {
        await page.click('[data-tab="course"]');
        await page.waitForSelector('.hw-card');
        await page.fill('.hw-card input[type=url]', repo);
        await page.click('.hw-card .hw-actions button.secondary');          // "AI check without submitting"
        await page.waitForSelector('.check-box');
    }
    check('the check lists every requirement: 1 met, 1 partly, 1 missing', await S.locator('.req.met').count() === 1
        && await S.locator('.req.partly').count() === 1 && await S.locator('.req.missing').count() === 1);
    const firstAsk = aiCalls[before];
    const secondAsk = aiCalls[before + 1];
    check('the assignment sheet\'s text reaches the AI', firstAsk.includes('THE ASSIGNMENT SHEET') && firstAsk.includes('README.md'));
    check('the second check is compared with the first one\'s anonymous sentence', secondAsk.includes('Student A: A Java app'));
    check('no name, e-mail or link of the other student reaches the AI', !secondAsk.includes(emails[0]) && !secondAsk.includes('student-a'));
    await S.click('.hw-card .hw-actions button:not(.secondary)');
    await S.waitForSelector('.my-sub');
    await L.click('#a-list .a-item .a-actions button:last-child');
    await L.waitForSelector('#a-subs .sub');
    check('the lecturer sees the submission, on time', await L.locator('#a-subs .badge.present').count() === 1);
    // the lecturer's page never shows a student's check (the rules and the local server keep it
    // from the lecturer as well: real-store.mjs, server/test_server.py)
    check('the lecturer\'s page shows nothing of the students\' checks', !(await L.textContent('#tab-assignments')).includes('results are not saved'));

    // Two buttons bring the class photo, and each does what it says on every device (29 Nov):
    // "take a photo now" is the computer's own camera in the page, or the phone's camera.
    scene = 'bringing the class photo';
    await L.click('[data-tab="live"]');
    await L.evaluate(async (src) =>
    {
        // the computer's camera of this test looks at the sample photo
        const img = new Image();
        img.src = src;
        await img.decode();
        const room = document.createElement('canvas');
        room.width = 1280;
        room.height = Math.round(1280 * img.height / img.width);
        const draw = () =>
        {
            room.getContext('2d').drawImage(img, 0, 0, room.width, room.height);
            requestAnimationFrame(draw);
        };
        draw();
        navigator.mediaDevices.getUserMedia = async () => room.captureStream(15);
    }, 'test/assets/class-sample.jpg');
    await openPhoto(L);
    await L.click('#photo-now');
    await L.waitForSelector('#cam-box:not([hidden])');
    await L.waitForFunction(() => document.querySelector('#cam-video').videoWidth > 0);
    await L.click('#cam-shoot');
    await L.waitForSelector('#face-edit:not([hidden])');
    check('on a computer "take a photo now" shows the computer\'s camera, and the picture it takes opens for checking',
        await L.isHidden('#cam-box') && await L.evaluate(() => document.querySelector('#face-edit-view img').naturalWidth > 0));
    const pocket = await browser.newContext(Object.assign({}, devices['Pixel 7']));
    await pocket.route(/jsdelivr|storage\.googleapis|generativelanguage/, (r) => r.abort());
    await pocket.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = '';" }));
    const P = await pocket.newPage();
    P.on('pageerror', (e) => errors.push('phone lecturer: ' + e.message));
    await P.goto(site.url + '/index.html?demo=1');
    await P.waitForSelector('#demo-student option', { state: 'attached' });
    await P.tap('#demo-lecturer');
    await P.waitForURL(/lecturer/);
    await P.tap('#start-session');
    await P.waitForSelector('#live:not([hidden])');
    await P.tap('#act-photo');
    await P.waitForSelector('#photo-dialog[open] #photo-now');
    const [chooser] = await Promise.all([P.waitForEvent('filechooser', { timeout: 8000 }), P.tap('#photo-now')]);
    check('on a phone "take a photo now" opens the phone\'s own camera', await chooser.element().getAttribute('capture') === 'environment');
    await pocket.close();

    scene = 'delete the photo now';
    await L.waitForTimeout(1200);
    await L.evaluate(() => document.querySelector('#face-edit-view').scrollIntoView());
    const again = await (await L.$('#face-edit-view img')).boundingBox();
    await L.mouse.click(again.x + 0.07 * again.width, again.y + 0.76 * again.height);
    await L.click('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    await L.evaluate(() => window.scrollTo(0, 0));
    await L.click('#end-session');
    await L.waitForSelector('#close-view:not([hidden])');
    await openPhoto(L);
    await L.waitForSelector('#photo-forget:not([hidden])');
    check('the photo is still there after "End lesson"', await stored());
    await L.click('#photo-forget');                   // the page asks "delete now?"; the test answers yes
    await L.waitForFunction(() => !JSON.stringify(localStorage).includes('data:image'));
    await L.waitForFunction(() => document.querySelector('#photo-forget').hidden);
    check('"Delete the photo now" removes it at once; the numbers stay on the screen',
        /1/.test(await L.textContent('#photo-kept')) && await L.isHidden('#face-live'));
    await closePhoto(L);

    // -------------------------------------------------- 6. a lesson left open
    scene = 'a lesson left open';
    const moveStart = (minutesAgo) => L.evaluate((m) =>
    {
        const data = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        const open = Object.values(data.sessions).find((x) => x.endedAt === null);
        open.startedAt = Date.now() - m * 60000;
        localStorage.setItem('smartclass-demo-v1', JSON.stringify(data));
    }, minutesAgo);
    await L.click('#close-view');
    await L.fill('#session-title', 'Lesson 3');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    check('a lesson the lecturer just started is not asked about', await L.isHidden('#still-open'));
    await openAttendance(L);
    await moveStart(30);
    await L.reload();                                 // the same tab: a language switch reloads the page
    await L.waitForSelector('#live:not([hidden])');
    await L.waitForTimeout(400);
    check('a reload in the same tab (a language switch) does not ask again about the lesson it started', await L.isHidden('#still-open'));
    await L.evaluate(() => sessionStorage.removeItem('smartclass-same'));   // a new tab, or the next morning
    await L.reload();
    await L.waitForSelector('#still-open:not([hidden])');
    check('opening the site on a lesson that is open for a while asks "the same lesson?"', (await L.textContent('#still-text')).includes('Lesson 3'));
    await L.click('#still-yes');
    check('"Yes, go on" keeps the lesson and its code (attendance was open, and stays open)', await L.isHidden('#still-open') && await L.isVisible('#qr'));
    await S2.click('#tabs button[data-tab="scan"]');
    await S2.waitForSelector('#demo-join:not([hidden])');
    await S2.click('#demo-join');
    await registered(S2);
    await moveStart(7 * 60);
    await S2.reload();                                // a student opens the site seven hours later; nobody ended the lesson
    await S2.waitForSelector('#scan-title', { state: 'attached' });
    await S2.waitForTimeout(800);
    check('a lesson that was forgotten open is not shown to a student as today\'s lesson',
        await S2.isHidden('#me-state') && !(await S2.textContent('#hero-title')).includes('Lesson 3'));
    await L.reload();
    await L.waitForSelector('#no-session:not([hidden])');
    const leftOpen = await L.evaluate(() => Object.values(JSON.parse(localStorage.getItem('smartclass-demo-v1')).sessions).filter((x) => x.endedAt === null).length);
    check('a lesson open for more than six hours is closed by itself', leftOpen === 0);

    // ------------------------------------------------------- 7. the demo alone
    scene = 'the demo alone';
    await L.fill('#session-title', 'Lesson 4');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await openAttendance(L);
    await L.click('#demo-class');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '43/44');
    check('one press registers the sample class: 43 of 44', await L.locator('#attendance-list tr.att-row').count() === 43);
    await L.reload();                                 // the lecturer's page is opened again in the middle of the lesson
    await L.waitForSelector('#live:not([hidden])');
    await L.waitForTimeout(500);
    check('a page opened in the middle of a lesson shows the lesson as it is: 43 of 44, the code, the list',
        await L.textContent('#n-present') === '43/44' && await L.locator('#attendance-list tr.att-row').count() === 43 && await L.isVisible('#qr'));
    await openPhoto(L);
    await L.click('#demo-photo');
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForFunction(() => document.querySelector('#face-count').textContent === '43');
    await L.click('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    await openPhoto(L);
    await L.waitForSelector('#face-live:not([hidden])');
    check('the sample photo: 43 people against 43 registered is a match',
        (await L.getAttribute('#head-compare', 'class')).includes('ok-text')
        && (await L.getAttribute('#head-top', 'class')).includes('ok-text') && /43/.test(await L.textContent('#head-top')));
    await L.waitForFunction(() => document.querySelector('#f-confirmed').textContent === '41', null, { timeout: 10000 });
    check('the sample students mark themselves in the photo; two do not (under the photo\'s number)',
        await L.textContent('#k-confirmed') === '41' && /(^|\D)2(\D|$)/.test(await L.textContent('#k-waiting')));
    await closePhoto(L);
    await L.click('#quiz-presets button');
    await L.waitForSelector('#quiz-stage:not([hidden]) .qz-bars');
    await L.waitForFunction(() => parseInt(document.querySelector('#quiz-stage').innerText.match(/(\d+) /)[1], 10) >= 30, null, { timeout: 15000 }).catch(() => {});
    const answered = await L.evaluate(() =>
    {
        const data = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        const open = Object.values(data.sessions).find((x) => x.endedAt === null);
        return Object.values(data.sub[open.id].quizzes).reduce((n, q) => n + Object.keys(q.answers).length, 0);
    });
    check('the sample students answer the question on the board (most of them)', answered >= 30 && answered < 43);
    await L.click('#quiz-stage .qz-skip');
    await L.waitForTimeout(300);
    await L.click('#quiz-stage .qz-go');
    const asStudent = await enter(ctx, site.url, emails[3], errors);     // a person signs in under a sample student's name
    await asStudent.waitForSelector('#demo-join:not([hidden])');
    check('a person who signs in under a sample student\'s name registers and marks himself', await asStudent.isHidden('#me-state'));
    check('a student who opens the site after a question ended is not shown it', await asStudent.isHidden('#quiz-play'));
    await asStudent.click('#demo-join');
    await asStudent.waitForSelector('#face-step:not([hidden])');
    await asStudent.reload();                         // a phone that comes back while it still has to mark itself
    await registered(asStudent);
    await asStudent.waitForTimeout(500);
    check('a student who comes back before marking himself gets the photo at once', await asStudent.isVisible('#face-step'));
    await asStudent.close();
    // The controls are on the spot (found on a real phone, 29 Nov): on a phone-size screen the
    // "remove" button of a row was pushed out of the screen, and the demo had no way back.
    await L.evaluate(() =>
    {
        const x = document.querySelector('#quiz-stage:not([hidden]) .qz-close');
        if (x)
        {
            x.click();
        }
    });
    await L.setViewportSize({ width: 360, height: 760 });
    await L.waitForTimeout(300);
    const place = await L.evaluate(() =>
    {
        const button = document.querySelector('#attendance-list tr.att-row button');
        button.scrollIntoView({ block: 'center' });
        const r = button.getBoundingClientRect();
        return { left: r.left, right: r.right, screen: innerWidth };
    });
    check('on a phone-size screen the "remove" button of a row is inside the screen', place.left >= 0 && place.right <= place.screen);
    await L.setViewportSize({ width: 1280, height: 900 });
    await L.evaluate(() => window.scrollTo(0, 0));
    await L.click('#demo-class');                     // now it says "remove the sample students"
    await L.waitForFunction(() => document.querySelectorAll('#attendance-list tr.att-row').length === 1);
    check('one press takes the sample students out of the lesson; the person who signed in stays',
        (await L.textContent('#n-present')).startsWith('1/') && (await L.textContent('#attendance-list')).includes(await L.evaluate((e) =>
        {
            const r = JSON.parse(localStorage.getItem('smartclass-demo-v1')).roster[e];
            return r.first;
        }, emails[3])));
    await L.click('#demo-again');                     // "start the demo over" is on every page (the question is accepted)
    await L.waitForSelector('#demo-student option', { state: 'attached' });
    const kept = await L.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('smartclass-demo-v1')).sessions).length);
    check('"start the demo over" on the lecturer\'s page empties the demo and opens the sign-in page', kept === 0);

    // ------------------------------------------------------------ the real sign-in page
    // The site opens in real mode. Google's own code is replaced here by a few lines that act
    // like it (nobody is signed in; the Google window is closed or blocked), so the page's
    // own steps are checked with no account and no internet.
    scene = 'the real sign-in page';
    const real = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
    await fakeGoogle(real);
    const R = await real.newPage();
    R.on('pageerror', (e) => errors.push('real sign-in: ' + e.message));
    await R.goto(site.url + '/index.html');
    await R.waitForFunction(() => !document.querySelector('#google').disabled);
    check('the site opens on the real sign-in: one Google button and nothing else to choose (no demo button: Maor, 30 Nov)',
        await R.isVisible('#google') && await R.locator('#try-demo').count() === 0 && await R.isHidden('#demo-login') && await R.isHidden('#demo-banner'));
    await R.tap('#google');
    await R.waitForSelector('#error:not([hidden])');
    check('the Google window was closed: the page says so in words, and the button works again',
        (await R.textContent('#error')).includes(await R.evaluate(() => (document.documentElement.lang === 'en' ? 'closed' : 'נסגר')))
        && !(await R.isDisabled('#google')) && (await R.textContent('#login-wait')) === '');
    await R.evaluate(() =>
    {
        window.nextAuthError = 'auth/popup-blocked';
    });
    await R.tap('#google');
    await R.waitForFunction(() => /חסם|blocked/.test(document.querySelector('#error').textContent));
    check('the browser blocked the window: the page says what to do', /אפשר|Allow/.test(await R.textContent('#error')));
    check('under the button: "by signing in you agree to the terms of use and privacy policy", one tap away (decision 93)',
        await R.isVisible('#terms-link') && await R.getAttribute('#terms-link', 'href') === 'terms.html');
    await R.tap('#terms-link');
    await R.waitForURL(/terms\.html/);
    check('the terms page says what is kept, that the class photo is deleted after a week, and that there are no tracking cookies',
        /שבוע אחרי השיעור/.test(await R.textContent('main')) && /עוגיות של פרסום או מעקב/.test(await R.textContent('main')));
    await R.goto(site.url + '/index.html?demo=1');
    await R.waitForSelector('#demo-login:not([hidden])');
    check('trying it without an account has its own link, and its words say so, not "demo"', await R.isVisible('#demo-lecturer')
        && !/הדגמה|demo/i.test(await R.textContent('#demo-banner')) && (await R.textContent('#demo-banner')).length > 10);
    await real.close();
    // Google's code cannot be reached (no internet, or a blocked network)
    const cut = await browser.newContext({ viewport: PHONE });
    await cut.route(/gstatic\.com/, (r) => r.abort());
    const C = await cut.newPage();
    C.on('pageerror', (e) => errors.push('no Google: ' + e.message));
    await C.goto(site.url + '/index.html');
    await C.waitForSelector('#error:not([hidden])');
    check('with no connection to Google the page says so, and the button stays asleep',
        /Google/.test(await C.textContent('#error')) && await C.isDisabled('#google'));
    await cut.close();
    // inside another app's own browser (Instagram...) Google refuses to sign in: the page says where to open it
    const app = await browser.newContext({ viewport: PHONE, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.24.89' });
    await fakeGoogle(app);
    const A = await app.newPage();
    await A.goto(site.url + '/index.html');
    await A.waitForFunction(() => !document.querySelector('#google').disabled);
    check('inside another app the page asks to open the site in Chrome or Safari', await A.isVisible('#login-inapp'));
    await app.close();

    scene = 'all pages';
    check('no page raised an error', errors.length === 0);
    if (errors.length > 0)
    {
        console.log(errors);
    }
    await browser.close();
    site.close();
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
    console.log('# browser checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
