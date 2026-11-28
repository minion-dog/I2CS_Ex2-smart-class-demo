// =====================================================================
//  lesson.cjs - automatic users in a real browser (Playwright)
// =====================================================================
// An automatic lecturer and automatic students go through a whole lesson
// on the real pages (demo mode). Every step is checked:
//   1. attendance: a student films the code and is registered; a PHOTO of
//      the code registers nobody; with no internet the student is told he is
//      not registered; registered against people in the photo; each student
//      marks himself, also after the lesson, inside the appeal week; when
//      the week has passed the photo is deleted and numbers stay; the
//      sheet's check rows; the Excel file
//   2. a comment from a shy student, "comments after the lesson only",
//      the comments' Excel file, a one-tap poll
//   3. the recorded lesson: transcript file -> numbers -> the lecturer's
//      report; students get the transcript with no names and no report
//   4. homework: PDF + deadline, the student's check before submitting
//      (the AI's answer is faked here), the class comparison, submit
//   5. "Delete the photo now" on a lesson that ended
// The phone's camera is replaced by a moving picture of a room with the
// lesson's code in it, drawn by the site's own display code (the one the
// lecturer's screen uses), so the real scanner reads real flicker.
// Not here: real AI answers (no key is used in tests; the answers are faked).
//
// Run:  npm run test:browser
// Needs Playwright once:  npm i --no-save playwright && npx playwright install chromium

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', '..');
const PHOTO = path.join(__dirname, '..', 'assets', 'class-sample.jpg');
const SHEET_PDF = path.join(__dirname, '..', 'assets', 'assignment-sample.pdf');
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
 * Replaces a phone's camera with a picture of a room in which the open lesson's code is
 * shown (300 px in a 1280x720 picture, like a phone a few rows back).
 * @param {object} page - a student's page
 * @param {boolean} live - true = the code flickers and changes as on the board;
 *        false = one frozen frame of it (a photo of the board held to the camera)
 * @returns {Promise<void>}
 */
async function pointCameraAtBoard(page, live)
{
    await page.evaluate(async (isLive) =>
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
        // what the board shows now: the open lesson and its newest code (the demo keeps them in this browser)
        const onBoard = () =>
        {
            const data = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
            const open = Object.values(data.sessions).find((x) => x.endedAt === null);
            const newest = Object.entries(data.sub[open.id].codes).sort((a, b) => b[1].createdAt - a[1].createdAt)[0][0];
            return encodePayload(open.id, newest);
        };
        let shown = onBoard();
        qr.setText(shown);
        qr.start();
        if (isLive)
        {
            setInterval(() =>
            {
                const now = onBoard();
                if (now !== shown)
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
    }, live);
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
    const errors = [];
    const aiCalls = [];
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
        const text = asked.includes('THE ASSIGNMENT SHEET') ? JSON.stringify(FAKE_CHECK) : 'not json';
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) });
    });
    await ctx.route(/api\.github\.com/, (r) => r.fulfill({ contentType: 'application/json',
        body: JSON.stringify({ tree: [{ path: 'README.md', type: 'blob', size: 100 }, { path: 'src/Attendance.java', type: 'blob', size: 300 }] }) }));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ contentType: 'text/plain', body: '// file' }));

    const first = await ctx.newPage();
    await first.goto(site.url + '/index.html?demo=1');
    await first.click('#demo-load');
    await first.waitForTimeout(300);
    const emails = await first.$$eval('#demo-student option', (os) => os.map((o) => o.value).filter(Boolean));
    await first.close();
    const L = await enter(ctx, site.url, null, errors);
    L.on('dialog', (d) => d.accept());

    // ------------------------------------------------------------ 1. attendance
    scene = 'attendance';
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    check('the code is on the screen when the lesson starts', await L.isVisible('#qr'));
    const filmer = await enter(ctx, site.url, emails[2], errors);
    await pointCameraAtBoard(filmer, true);
    await filmer.click('#scan-start');
    await filmer.waitForSelector('#scan-where.present', { timeout: 25000 });
    await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('1'));
    check('a student who films the live code is registered as in class', await L.locator('#attendance-list .badge.present').count() === 1);
    await filmer.click('#scan-start');
    await filmer.waitForFunction(() => document.querySelector('#scan-result').textContent.trim() !== ''
        && document.querySelector('#scanner').hidden, null, { timeout: 25000 });
    check('a second scan does not register again', await L.locator('#attendance-list tr').count() === 1);
    await filmer.close();
    const cheater = await enter(ctx, site.url, emails[3], errors);
    await pointCameraAtBoard(cheater, false);
    await cheater.click('#scan-start');
    await cheater.waitForTimeout(8000);
    check('a photo of the code registers nobody', await cheater.isHidden('#scan-where')
        && await L.locator('#attendance-list tr').count() === 1);
    await cheater.close();
    const noNet = await enter(ctx, site.url, emails[5], errors);
    await pointCameraAtBoard(noNet, true);
    await ctx.setOffline(true);
    await noNet.click('#scan-start');
    await noNet.waitForSelector('#scan-result.error', { timeout: 25000 });
    check('with no internet the student is told he is NOT registered', await noNet.isHidden('#scan-where')
        && await L.locator('#attendance-list tr').count() === 1);
    await ctx.setOffline(false);
    await noNet.close();
    for (const e of [emails[0], emails[1], emails[4]])   // three more are added by hand: 4 registered
    {
        await L.fill('#manual-search', e);
        await L.click('#manual-add');
        await L.waitForTimeout(120);
    }
    await L.setInputFiles('#photo', PHOTO);
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForTimeout(1200);
    await L.evaluate(() => document.querySelector('#face-edit-view').scrollIntoView());
    const box = await (await L.$('#face-edit-view img')).boundingBox();
    for (const fx of [0.07, 0.22])                    // the lecturer marks 2 people in the photo
    {
        await L.mouse.click(box.x + fx * box.width, box.y + 0.76 * box.height);
    }
    check('the lecturer added two boxes by tapping', await L.textContent('#face-count') === '2');
    await L.click('#face-save');
    await L.waitForSelector('#face-live:not([hidden])');
    const line = await L.textContent('#head-compare');
    check('4 registered and 2 in the photo is shown as a mismatch', /4/.test(line) && /2/.test(line)
        && (await L.getAttribute('#head-compare', 'class')).includes('error'));
    const S = await enter(ctx, site.url, emails[0], errors);
    await S.waitForSelector('#face-step:not([hidden])');
    await S.evaluate(() => document.querySelector('#face-pick-view').scrollIntoView());
    const sBox = await (await S.$('#face-pick-view img')).boundingBox();
    await S.mouse.click(sBox.x + 0.07 * sBox.width + 4, sBox.y + 0.76 * sBox.height + 4);
    await S.waitForSelector('#face-confirm:not([hidden])');
    await S.click('#face-yes');
    await L.waitForFunction(() => document.querySelector('#f-confirmed').textContent === '1');
    check('the student marked himself and the lecturer sees it', true);
    const S2 = await enter(ctx, site.url, emails[1], errors);
    await S2.waitForSelector('#face-step:not([hidden])');
    check('a classmate sees that box as taken', await S2.locator('#face-pick-view .fv-box.taken').count() === 1);
    const stored = () => L.evaluate(() => JSON.stringify(localStorage).includes('data:image'));
    await L.click('#end-session');
    await L.waitForSelector('#photo-kept:not([hidden])');
    check('after the lesson the photo is kept for appeals, and the screen says until when', await stored()
        && await L.isVisible('#face-live') && await L.isHidden('#photo-take') && await L.isVisible('#photo-forget'));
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
    const [xlsx] = await Promise.all([L.waitForEvent('download'), L.click('#sheet-xlsx')]);
    check('the attendance Excel file downloads', fs.readFileSync(await xlsx.path()).slice(0, 2).toString() === 'PK');

    // ------------------------------------------------------- 2. comments, poll
    scene = 'comments and poll';
    await L.click('[data-tab="live"]');
    await L.fill('#session-title', 'Lesson 2');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await S.click('#tabs button[data-tab="lecture"]');
    await S.waitForFunction(() => !document.querySelector('#lecture-body').hidden);
    await S.fill('#comment-text', 'I did not understand the last part');
    await S.check('#comment-anon');
    await S.click('#comment-send');
    await L.waitForFunction(() => document.querySelector('#comment-feed').textContent.includes('did not understand'));
    check('the lecturer sees the comment, with no name', !(await L.textContent('#comment-feed')).includes(emails[0]));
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

    // ------------------------------------------------------ 3. recorded lesson
    scene = 'recorded lesson';
    await L.click('#tr-sample');
    await L.waitForSelector('#talk-box:not([hidden])');
    check('the numbers appear without AI (3 minutes, 87 words a minute)', await L.textContent('#talk-minutes') === '3'
        && await L.textContent('#talk-wpm') === '87');
    check('a tip is given for many filler words', await L.locator('#talk-tips li').count() >= 1);
    await L.click('#make-coach');
    await L.waitForSelector('#coach-card:not([hidden])');
    check('the report is still shown when the AI answer is unusable', await L.isVisible('#coach-box'));
    const transcript = await L.textContent('#transcript-box');
    check('no speaker name is stored in the transcript', !/דנה|יוסי/.test(transcript) && /דובר 1/.test(transcript));
    await S.waitForFunction(() => document.querySelector('#transcript-box').textContent.length > 100);
    const studentPage = await S.content();
    check('students get the transcript but never the lecturer\'s report', !studentPage.includes('coach-box'));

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
        await page.click('#quiz-play .qz-close');        // the finished poll is still on the phone
        await page.click('[data-tab="assignments"]');
        await page.waitForSelector('.hw-card');
        await page.fill('.hw-card input[type=url]', repo);
        await page.click('.hw-card .hw-actions button.secondary');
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
    // in demo mode the shared "database" is one entry of the browser's storage; the check is kept apart, per student
    const shared = await L.evaluate(() => localStorage.getItem('smartclass-demo-v1'));
    check('the student\'s check is not in the shared data, so the lecturer never gets it', !shared.includes('results are not saved'));

    scene = 'delete the photo now';
    await L.click('[data-tab="live"]');
    await L.setInputFiles('#photo', PHOTO);
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForTimeout(1200);
    await L.evaluate(() => document.querySelector('#face-edit-view').scrollIntoView());
    const again = await (await L.$('#face-edit-view img')).boundingBox();
    await L.mouse.click(again.x + 0.07 * again.width, again.y + 0.76 * again.height);
    await L.click('#face-save');
    await L.waitForSelector('#face-live:not([hidden])');
    await L.evaluate(() => window.scrollTo(0, 0));
    await L.click('#end-session');
    await L.waitForSelector('#photo-forget:not([hidden])');
    check('the photo is still there after "End lesson"', await stored());
    await L.click('#photo-forget');                   // the page asks "delete now?"; the test answers yes
    await L.waitForFunction(() => !JSON.stringify(localStorage).includes('data:image'));
    await L.waitForFunction(() => document.querySelector('#photo-forget').hidden);
    check('"Delete the photo now" removes it at once; the numbers stay on the screen',
        /1/.test(await L.textContent('#photo-kept')) && await L.isHidden('#face-live'));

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
    console.log('  FAILED: ' + scene + ': ' + e.message.split('\n')[0]);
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
