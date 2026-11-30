// =====================================================================
//  manual_screenshots.cjs - makes the pictures of the teacher's manual
// =====================================================================
// Runs the real pages in demo mode and takes the screenshots that
// docs/MANUAL_HE.md shows. Run it again after a change of the screens and
// the manual is up to date.
//
// What is staged, so the pictures tell the truth about what they are:
//   - the class (44 students) and their names are the site's made-up sample class;
//   - the class photo is the site's sample photo (a made-up collage);
//   - the sample students register, mark themselves and answer through the demo's
//     own buttons (the pictures hide those buttons: the real site does not have them);
//     two "students" are real pages of this run, opened as phones;
//   - the one "scan" picture: the camera is a picture of a board with a code;
//   - the AI's answers (summary, report, homework check) are EXAMPLES that
//     we wrote: no AI key is used here. The manual says so;
//   - the clock of the pages shows a morning hour, whenever the script runs
//     (a manual with "good night" on every picture reads strangely).
//
// Run:  node tools/manual_screenshots.cjs        (needs Playwright, see web/test/browser/lesson.cjs)

const { chromium } = require('playwright');
const { answerQuestions } = require('../web/test/browser/answer.cjs');
const { spawnSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'web');
const OUT = path.join(__dirname, '..', 'docs', 'manual');
const SHEET_PDF = path.join(WEB, 'test', 'assets', 'assignment-sample.pdf');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const LESSON_HOUR_UTC = 8;             // the pictures' lesson starts at 10:15 in Israel (winter time)
const LESSON_MINUTE = 15;
/** The demo's own buttons and notes are not part of the real site: the pictures leave them out. */
const NO_DEMO = '#demo-banner, #demo-class, #demo-photo, #tr-sample, #demo-box, #ai-off, #toast { display: none !important; }';

/** Example answers of the AI, written by us for the pictures. */
const EXAMPLE = {
    summary: '0:00 מיון בועות, הרעיון: משווים כל שני שכנים ומחליפים אם צריך. אחרי כל מעבר האיבר הגדול ביותר מגיע לסוף.\n'
        + '1:03 כמה מעברים: לכל היותר n-1, ולכן זמן הריצה n².\n'
        + '1:47 שיפור: דגל שעוצר כשלא הייתה החלפה. במערך ממוין זה מעבר אחד.\n'
        + '2:28 תכונות: יציב ובמקום, אבל איטי לקלט גדול.\n'
        + 'לשיעור הבא: לממש עם הדגל ולבדוק על מערך ממוין ועל מערך הפוך.',
    coach: {
        summary: 'מיון בועות: הרעיון, מספר המעברים, שיפור עם דגל, יציבות ומקום.',
        good: ['דוגמה מוחשית: הגדול "צף" כמו בועה', 'שאלה לכיתה בסוף כל חלק'],
        improve: ['לענות עד הסוף על "למה בריבוע" במקום "נחזור לזה"', 'פחות "אוקיי" ו"כאילו" בתחילת משפט'],
        unclear: [{ at: '1:27', what: 'למה זמן הריצה בריבוע אם כל מעבר קצר יותר' }],
        promises: [{ at: '0:37', what: 'הובטחה הדגמה חיה על המסך, ולא נעשתה' }],
        language: ['"אן בריבוע": עדיף לכתוב על הלוח n²']
    },
    check: {
        requirements: [
            { req: 'רישום נוכחות אוטומטי', status: 'met', where: 'Attendance.java' },
            { req: 'סקרים בזמן אמת', status: 'partly', where: 'Poll.java: התוצאות לא נשמרות' },
            { req: 'סיכום שיעור בעזרת AI', status: 'missing', where: '' },
            { req: 'README ובדיקות יחידה', status: 'met', where: 'README.md, AttendanceTest.java' }
        ],
        fix: ['להוסיף סיכום שיעור', 'לשמור את תוצאות הסקר'],
        quality: ['שמות ברורים', 'חסרות בדיקות לסקרים'],
        class: 'רוב הכיתה כבר מימשה סיכום שיעור; אצלך הוא חסר.',
        next: ['סיכום שיעור', 'שמירת תוצאות הסקר', 'בדיקות לסקרים'],
        summary: 'A Java app with QR attendance and polls, no lesson summary yet.'
    }
};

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
 * Replaces a phone's camera with a moving picture of the board (see web/test/browser/lesson.cjs).
 * @param {object} page - a student's page
 * @param {string} lesson - the open lesson's id
 * @returns {Promise<void>}
 */
async function pointCameraAtBoard(page, lesson)
{
    await page.evaluate(async (sid) =>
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
        qr.setText(encodePayload(sid, 'ABCDEFGHJKMNPQ'));      // the open lesson with a code that is not valid: nothing is registered
        qr.start();
        const room = document.createElement('canvas');
        room.width = 1280;
        room.height = 720;
        const g = room.getContext('2d');
        const draw = () =>
        {
            g.fillStyle = '#d8d4cc';
            g.fillRect(0, 0, 1280, 720);
            g.fillStyle = '#f4f1ea';
            g.fillRect(380, 120, 520, 480);
            g.drawImage(code, 490, 210, 300, 300);
            requestAnimationFrame(draw);
        };
        draw();
        navigator.mediaDevices.getUserMedia = async () => room.captureStream(30);
    }, lesson);
}

/**
 * Presses a button of the page from its script: the demo's buttons are hidden in the pictures.
 * @param {object} page - a page
 * @param {string} id - the button's id
 * @returns {Promise<void>}
 */
function press(page, id)
{
    return page.evaluate((x) => document.getElementById(x).click(), id);
}

/**
 * Opens a phone of a student (demo mode) with the demo's own parts hidden.
 * @param {object} ctx - the browser context (the pages share the demo's data)
 * @param {string} base - the site's address
 * @param {string} email - the student
 * @returns {Promise<object>} the page
 */
async function phone(ctx, base, email)
{
    const page = await ctx.newPage();
    await page.setViewportSize(PHONE);
    page.on('dialog', (d) => d.accept());
    await page.goto(base + '/index.html?demo=1');
    await page.waitForSelector('#demo-student option', { state: 'attached' });
    await page.selectOption('#demo-student', email);
    await page.click('#demo-student-go');
    await page.waitForURL(/student/);
    await page.addStyleTag({ content: NO_DEMO });
    return page;
}

/**
 * The whole run.
 * @returns {Promise<void>}
 */
async function main()
{
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    const site = await serve();
    // A browser that speaks Hebrew, as on a lecturer's computer in Israel: date and time
    // fields read 02.12.2026 and 23:59, and the "choose a file" button is in Hebrew.
    const browser = await chromium.launch({ env: Object.assign({}, process.env, { LANGUAGE: 'he', LC_ALL: 'he_IL.UTF-8', LANG: 'he_IL.UTF-8' }) });
    const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: DESKTOP, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
    await answerQuestions(ctx);          // the pages ask "are you sure?" in a box of their own
    // The lesson of the pictures is a morning lesson: every page of this run reads the same shifted clock.
    const now = new Date();
    const morning = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), LESSON_HOUR_UTC, LESSON_MINUTE);
    await ctx.addInitScript((shift) =>
    {
        const Real = Date;
        window.Date = class extends Real
        {
            constructor(...a)
            {
                if (a.length === 0)
                {
                    super(Real.now() + shift);
                }
                else
                {
                    super(...a);
                }
            }

            /**
             * The pretend clock's "now".
             * @returns {number} ms
             */
            static now()
            {
                return Real.now() + shift;
            }
        };
    }, morning - now.getTime());
    // No outside service is called: the people finder's model is cut off, the AI's answers are the examples above.
    await ctx.route(/jsdelivr|storage\.googleapis/, (r) => r.abort());
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = 'EXAMPLE';" }));
    await ctx.route(/generativelanguage\.googleapis\.com/, async (r) =>
    {
        const body = JSON.parse(r.request().postData());
        const system = body.systemInstruction ? body.systemInstruction.parts[0].text : '';
        const asked = (body.contents[0].parts || []).map((part) => part.text || '').join('\n');
        let text = 'not json';                                                // photo requests: the lecturer decides
        if (asked.includes('THE ASSIGNMENT SHEET'))
        {
            text = JSON.stringify(EXAMPLE.check);
        }
        else if (system.includes('"promises"'))
        {
            text = JSON.stringify(EXAMPLE.coach);
        }
        else if (asked.includes('[0:00]'))
        {
            text = EXAMPLE.summary;
        }
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) });
    });
    await ctx.route(/api\.github\.com/, (r) => r.fulfill({ contentType: 'application/json',
        body: JSON.stringify({ tree: [{ path: 'README.md', type: 'blob', size: 100 }, { path: 'src/Attendance.java', type: 'blob', size: 300 }] }) }));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ contentType: 'text/plain',
        body: '# Ex3\nSubmitted by Dana Levi, ID 214790719, dana.levi@gmail.com, 050-1234567\n' }));

    const shot = async (target, name) =>
    {
        if (target.mouse)
        {
            await target.mouse.move(1, 1);          // no button looks pressed in a picture
        }
        return target.screenshot({ path: path.join(OUT, name + '.png') });
    };
    // the class photo is a pop-up of the lecturer's page (29 Nov 2026)
    const openPhoto = async () =>
    {
        if (!await L.evaluate(() => document.querySelector('#photo-dialog').open))
        {
            await press(L, 'act-photo');
        }
        await L.waitForSelector('#photo-dialog[open]');
    };
    // decision 63: "Take attendance" opens the class photo as step 1; here it goes on without a photo
    const openAttendance = async (picture) =>
    {
        await press(L, 'att-open');
        await L.waitForSelector('#photo-dialog[open]');
        if (picture)
        {
            await L.waitForTimeout(300);
            await shot(L, '04b-attendance-step');
        }
        await press(L, 'att-skip');
        await L.waitForFunction(() => !document.querySelector('#qr').hidden && !document.querySelector('#photo-dialog').open);
    };
    const closePhoto = async () =>
    {
        await L.evaluate(() => document.querySelector('#photo-dialog').open && document.querySelector('#photo-close').click());
        await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    };
    const top = (page) => page.evaluate(() => window.scrollTo(0, 0));
    const show = async (page, selector) =>
    {
        await page.evaluate((x) => document.querySelector(x).scrollIntoView({ block: 'start' }), selector);
        await page.waitForTimeout(350);
    };

    // ---------------------------------------------------------------- sign-in, class list
    const signIn = await ctx.newPage();
    await signIn.setViewportSize(PHONE);
    await signIn.goto(site.url + '/index.html?demo=1');
    await signIn.waitForSelector('#demo-student option', { state: 'attached' });
    await signIn.evaluate(() =>
    {
        // the look of the real site: one Google button (the demo's own buttons are hidden for this picture)
        for (const id of ['demo-login', 'demo-banner', 'phone-need-server'])
        {
            document.getElementById(id).hidden = true;
        }
        document.getElementById('real-login').hidden = false;
    });
    await shot(signIn, '01-sign-in');
    await signIn.close();

    const L = await ctx.newPage();
    L.on('dialog', (d) => d.accept());
    await L.goto(site.url + '/index.html?demo=1');
    await L.click('#demo-lecturer');
    await L.waitForURL(/lecturer/);
    await L.addStyleTag({ content: NO_DEMO });
    await L.click('[data-tab="roster"]');
    await L.waitForSelector('#roster-list li');
    await L.fill('#course-name', 'אלגוריתמים 1');
    await L.click('#course-save');
    await L.setViewportSize({ width: 1280, height: 720 });
    await L.waitForTimeout(500);                        // the card fades in: the picture waits for it
    await shot(L, '02-class-list');
    await L.setViewportSize(DESKTOP);

    // ------------------------------------------- lesson 1: a mismatch (43 registered, 38 in the photo)
    await L.click('[data-tab="home"]');
    await L.fill('#session-title', 'שיעור 1 · מיון');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await openAttendance(false);
    await press(L, 'demo-class');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '43/44');
    await openPhoto();
    await press(L, 'demo-photo');
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForFunction(() => document.querySelector('#face-count').textContent === '43');
    await show(L, '#face-edit-view');
    for (let i = 0; i < 5; i++)                         // five people left the room before the photo: their boxes are not there
    {
        await L.locator('#face-edit-view .fv-box').first().click();
    }
    await L.click('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    await L.waitForFunction(() => document.querySelector('#k-confirmed').textContent === '38', null, { timeout: 10000 });
    await openPhoto();
    await show(L, '#face-live');
    await shot(L, '10-mismatch');
    await closePhoto();
    await top(L);
    await L.click('#end-session');
    await L.waitForSelector('#close-view:not([hidden])');
    await L.click('#close-view');

    // ---------------------------------------------------------- lesson 2: the lesson of the manual
    await L.fill('#session-title', 'שיעור 2 · מיון בועות');
    await L.setViewportSize({ width: 1280, height: 620 });
    await L.waitForTimeout(500);
    await shot(L, '03-start-lesson');
    await L.setViewportSize(DESKTOP);
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await L.waitForTimeout(400);
    await shot(L, '04a-join-code');                     // decision 63: the lesson starts with its join code
    await openAttendance(true);                         // "Take attendance": the photo is step 1 (here skipped)
    await press(L, 'demo-class');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '43/44');
    // two real phones: their students are not registered by the sample class
    const S = await phone(ctx, site.url, 'dana@demo');
    const S2 = await phone(ctx, site.url, 'yossi@demo');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '41/44');
    await L.waitForTimeout(300);
    await shot(L, '04-live-lesson');
    await L.click('#fullscreen');
    await L.waitForTimeout(400);
    await shot(L, '05-code-on-board');
    await L.click('#qr-wrap');
    // the gentle switch: the same code in black on a dark grey (decision 55)
    await L.check('#qr-gentle');
    await L.click('#fullscreen');
    await L.waitForTimeout(400);
    await shot(L, '05b-gentle-dark');
    await L.click('#qr-wrap');
    await L.uncheck('#qr-gentle');

    // a phone that scans: the camera is a picture of a board with a code that is not valid,
    // so the picture shows the scanner at work and nothing is registered by it
    const openId = await S.evaluate(() => Object.values(JSON.parse(localStorage.getItem('smartclass-demo-v1')).sessions).find((x) => x.endedAt === null).id);
    await pointCameraAtBoard(S, openId);
    // The picture must show the scanner at work. A scan takes about a second, so the picture
    // is taken half a second after the camera opens, and checked: it is taken again when
    // the scan ended in the middle of it.
    const atWorkNow = () => S.evaluate(() => !document.getElementById('scanner').hidden
        && !/done/.test(document.getElementById('scan-guide').className) && document.getElementById('video').readyState >= 2);
    let atWork = false;
    for (let attempt = 0; attempt < 8 && !atWork; attempt++)
    {
        await S.waitForSelector('#scan-start:not([hidden])');
        await S.click('#scan-start');
        await S.waitForSelector('#scanner:not([hidden])');
        await S.waitForTimeout(450);
        atWork = await atWorkNow();
        await shot(S, '06-student-scan');
        atWork = atWork && await atWorkNow();
    }
    if (!atWork)
    {
        throw new Error('the scan picture was not taken while the scanner was at work');
    }
    await S.evaluate(() =>
    {
        const stop = document.getElementById('scan-stop');
        if (!stop.hidden)
        {
            stop.click();                               // the camera is still on: turn it off
        }
    });
    await S.waitForTimeout(1500);                       // a scan that was just read gets its answer ("not valid") before we go on
    await press(S, 'demo-join');                        // the demo's "registered" (the real site: the scan)
    await S.waitForSelector('#reg-done[open]');
    await S.waitForTimeout(400);
    await shot(S, '07a-registered-popup');              // decision 63: "You are registered", a pop-up that cannot be missed
    await S.click('#reg-done-go');
    await S.waitForFunction(() => document.querySelector('#tabs [aria-selected="true"]').dataset.tab === 'course');
    await S.waitForTimeout(500);
    await shot(S, '07-student-registered');             // its button: his home page
    await press(S2, 'demo-join');
    await S2.waitForSelector('#reg-done[open]');
    await S2.click('#reg-done-go');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '43/44');

    // adding by hand: the list of the students who are not registered
    await L.click('#manual-open');
    await L.waitForSelector('#manual-list li');
    await L.fill('#manual-search', 'זיו');
    await L.waitForTimeout(200);
    await shot(L.locator('.att-card'), '08-add-by-hand');
    await L.click('#manual-list li button');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '44/44');
    await L.click('#manual-open');

    // the class photo: the lecturer opens it, checks the boxes, saves; the students mark themselves
    await openPhoto();
    await L.waitForTimeout(300);
    await shot(L, '09a-photo-popup');
    await press(L, 'demo-photo');
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForFunction(() => document.querySelector('#face-count').textContent === '43');
    await shot(L, '09-photo-boxes');
    await L.click('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    await L.waitForFunction(() => Number(document.querySelector('#k-confirmed').textContent) >= 39, null, { timeout: 10000 });
    await S.waitForSelector('#course-photo-note:not([hidden])');
    await S.waitForTimeout(3500);                       // the bell's line fades
    await top(S);
    await shot(S, '10b-student-photo-waits');
    await S.click('#course-photo-go');
    await S.waitForSelector('#face-step:not([hidden])');
    await show(S, '#face-step');
    await shot(S, '11-student-photo');
    await S.locator('#face-pick-view .fv-box:not(.taken)').first().click();
    await S.waitForSelector('#face-confirm:not([hidden])');
    await S.waitForTimeout(500);
    await shot(S, '12-student-is-this-you');
    await S.click('#face-yes');
    await S.waitForFunction(() => document.querySelector('#face-step').hidden);
    await S.waitForTimeout(400);
    await top(S);
    await shot(S, '13-student-done');
    await L.waitForTimeout(600);
    await openPhoto();
    await show(L, '#face-live');
    await shot(L, '14-registered-and-counted');
    await closePhoto();
    // the same line stands at the top of the page, large: this is what the class sees on the board
    await top(L);
    await L.waitForTimeout(300);
    await shot(L, '14b-count-at-top');

    // comments and a question for the class
    for (const [page, text, shy] of [[S, 'לא הבנתי למה זמן הריצה בריבוע', true], [S2, 'אפשר עוד דוגמה עם מערך הפוך?', false]])
    {
        await page.click('#tabs button[data-tab="scan"]');
        await page.waitForSelector('#live-card:not([hidden])');
        await page.fill('#comment-text', text);
        if (shy)
        {
            await page.check('#comment-anon');
        }
        await page.click('#comment-send');
    }
    await L.waitForFunction(() => document.querySelector('#comment-feed').textContent.includes('מערך הפוך'));
    await L.click('#quiz-presets button');
    await L.waitForSelector('#quiz-stage:not([hidden]) .qz-bars');
    await S.waitForSelector('#quiz-play .qz-btn');
    await S.waitForTimeout(300);
    await shot(S, '15-student-question');
    await S.locator('#quiz-play .qz-btn').first().click();
    await L.waitForTimeout(7000);                       // the sample students answer
    await shot(L, '16-question-on-board');
    await L.click('#quiz-stage .qz-skip');
    await L.waitForTimeout(300);
    await L.click('#quiz-stage .qz-go');
    await L.waitForTimeout(300);
    for (const page of [S, S2])                         // the finished question is still on the phones
    {
        if (await page.isVisible('#quiz-play .qz-close'))
        {
            await page.click('#quiz-play .qz-close');
        }
    }
    await show(L, '#quiz-card');
    await shot(L, '17-question-and-comments');

    // the recorded lesson, and the link of its recording for the students (its own tab since 30 Nov 2026)
    await L.click('[data-tab="summary"]');
    await L.fill('#rec-link', 'https://ariel-ac-il.zoom.us/rec/share/sorting-2');
    await L.click('#rec-link-save');
    await press(L, 'tr-sample');
    await L.waitForSelector('#talk-box:not([hidden])');
    await L.click('#make-summary');
    await L.waitForFunction(() => document.querySelector('#sum-edit').value.includes('מיון בועות'));
    await L.click('#sum-publish');                  // decision 89: a draft until the lecturer publishes it
    await L.waitForFunction(() => document.querySelector('#summary-box').textContent.includes('מיון בועות'));
    await L.click('#make-coach');
    await L.waitForSelector('#coach-card:not([hidden])');
    await L.setViewportSize({ width: 1280, height: 1900 });     // the whole card in one picture
    await show(L, '#rec-card');
    await shot(L, '18-recorded-lesson');
    await L.setViewportSize(DESKTOP);
    await L.click('[data-tab="live"]');

    // homework: the lecturer gives it, a student checks and submits, the lecturer sees
    await top(L);
    await L.click('[data-tab="assignments"]');
    await L.setInputFiles('#a-pdf', SHEET_PDF);
    await L.waitForSelector('#a-drop.ready');
    await L.fill('#a-title', 'מטלה 3 · מערכת לניהול שיעור');
    const due = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    await L.fill('#a-due', due.getFullYear() + '-' + String(due.getMonth() + 1).padStart(2, '0') + '-' + String(due.getDate()).padStart(2, '0'));
    await L.setViewportSize({ width: 1280, height: 640 });
    await L.waitForTimeout(500);
    await shot(L, '19-new-assignment');
    await L.setViewportSize(DESKTOP);
    await L.click('#a-create');
    await L.waitForSelector('#a-list .a-item');
    for (const [page, repo] of [[S, 'https://github.com/student-a/ex3'], [S2, 'https://github.com/student-b/ex3']])
    {
        await page.click('[data-tab="course"]');
        await page.waitForSelector('.hw-card');
        await page.fill('.hw-card input[type=url]', repo);
    }
    await S.click('.hw-card .hw-actions button.secondary');
    await S.waitForSelector('.check-box');
    await show(S, '.check-box');
    await S.setViewportSize({ width: 390, height: 1150 });
    await shot(S, '20-student-check');
    await S.setViewportSize(PHONE);
    await S.click('.hw-card .hw-actions button:not(.secondary)');
    await S.waitForSelector('.check-box[data-kind="submitted"]');
    await S.waitForTimeout(3500);
    await show(S, '.my-sub');
    await S.setViewportSize({ width: 390, height: 1150 });
    await shot(S, '20b-student-review');                // submitted; the AI's review of it, kept for him
    await S.setViewportSize(PHONE);
    await S2.click('.hw-card .hw-actions button:not(.secondary)');
    await S2.waitForSelector('.my-sub');
    await L.click('#a-list .a-item .a-actions button:last-child');
    await L.waitForSelector('#a-subs .sub');
    await show(L, '#a-subs-card');
    await shot(L, '21-submissions');

    // the end of the lesson, the earlier lessons, the sheet
    await top(L);
    await L.click('[data-tab="live"]');
    await L.click('#end-session');
    await L.waitForSelector('#close-view:not([hidden])');
    await L.waitForTimeout(3500);                       // the "lesson ended" note fades
    await L.setViewportSize({ width: 1280, height: 620 });
    await shot(L, '22-lesson-ended');
    await L.setViewportSize(DESKTOP);
    await openPhoto();
    await L.waitForSelector('#photo-kept:not([hidden])');
    await shot(L, '23-photo-after-the-lesson');
    await closePhoto();
    // the student's course page after the lesson: the lesson with its recording, summary and transcript
    await S.click('[data-tab="course"]');
    await top(S);
    await S.waitForTimeout(500);
    await shot(S, '27-student-course-page');
    await S.locator('#lesson-list details.lesson summary.lesson-head').first().click();
    await S.waitForTimeout(400);
    await show(S, '#lessons-title');
    await S.setViewportSize({ width: 390, height: 1150 });
    await shot(S, '28-student-lesson');
    await S.setViewportSize(PHONE);
    // decision 65: a student who missed the code asks to be marked, with a note
    // (a student who is not registered in an ended lesson: the newest such lesson)
    const absent = await L.evaluate(() =>
    {
        const d = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        const lessons = Object.values(d.sessions).filter((x) => !x.practice && x.endedAt !== null).sort((a, b) => b.startedAt - a.startedAt);
        for (const l of lessons)
        {
            const came = new Set(Object.keys((d.sub[l.id] || {}).attendance || {}));
            const r = Object.values(d.roster).find((x) => !x.staff && !came.has(x.email));
            if (r)
            {
                return { email: r.email, sid: l.id };
            }
        }
        return null;
    });
    const S3 = await phone(ctx, site.url, absent.email);
    const card3 = '#lesson-list details.lesson[data-sid="' + absent.sid + '"]';
    await S3.waitForSelector(card3 + ' summary.lesson-head');
    await S3.click(card3 + ' summary.lesson-head');
    await S3.waitForSelector('#lesson-list details.lesson[open] .ask-box .ask-open');
    await S3.click('#lesson-list details.lesson[open] .ask-box .ask-open');
    await S3.fill('#lesson-list details.lesson[open] .ask-box textarea', 'הגעתי אחרי שהקוד נסגר, הייתי בכיתה מ-10:20');
    await S3.click('#lesson-list details.lesson[open] .ask-box .row button:not(.secondary)');
    await S3.waitForSelector('#lesson-list details.lesson[open] .ask-state.waiting');
    // in the middle of the screen: at the top, the page's own top bar would cover the card's head
    await S3.evaluate(() => document.querySelector('#lesson-list details.lesson[open]').scrollIntoView({ block: 'center' }));
    await S3.waitForTimeout(3500);                      // the "sent" note fades
    await shot(S3.locator('#lesson-list details.lesson[open]'), '29-student-asks');   // the whole card: its head says "not registered"
    // the lecturer's home: a card per lesson; the lit note says that a request waits
    await top(L);
    await L.click('#close-view');
    await L.waitForSelector('#past-sessions .feed-card .note-chip.ask.lit');
    await L.waitForSelector('#inbox-card:not([hidden]) .inbox-item');
    await show(L, '#inbox-card');
    await L.waitForTimeout(600);
    // the home tab (30 Nov): "Waiting for you" with the request, then "New lesson" and the feed
    await shot(L.locator('#no-session'), '24-lecturer-home');
    await L.click('#past-sessions .feed-card[data-sid="' + absent.sid + '"]');
    await L.waitForSelector('#asks-card:not([hidden]) #ask-list .ask-item');
    await L.waitForTimeout(400);
    await shot(L.locator('#asks-card'), '30-lecturer-asks');
    await L.click('#ask-list .ask-actions button:not(.secondary)');
    await L.waitForSelector('#ask-list .ask-item.done');
    await top(L);
    await L.click('#close-view');
    // more time for an assignment: the student asks, the lecturer gives him his own deadline
    await S3.click('.hw-card .ask-box .ask-open');
    await S3.fill('.hw-card .ask-box textarea', 'הייתי במילואים השבוע');
    await S3.click('.hw-card .ask-box .row button:not(.secondary)');
    await S3.waitForSelector('.hw-card .ask-state.waiting');
    await L.click('[data-tab="assignments"]');
    await L.waitForSelector('#a-list .note-chip.ask.lit');
    await L.click('#a-list .note-chip.ask');
    await L.waitForSelector('#ext-box:not([hidden]) #ext-list .ask-item');
    await L.waitForTimeout(400);
    await shot(L.locator('#ext-box'), '31-lecturer-more-time');
    await L.click('#ext-list .ask-actions button:not(.secondary)');
    await S3.waitForSelector('.hw-card .ask-state.ok');
    await show(S3, '.hw-card');
    await S3.waitForTimeout(3500);
    await shot(S3, '32-student-more-time');
    await S3.close();
    // several courses (decision 64): the course bar, with the new course's name typed
    await top(L);
    await L.click('[data-tab="live"]');
    await L.click('#course-new');
    await L.fill('#course-new-name', 'אלגברה ליניארית 1');
    await L.waitForTimeout(300);
    await shot(L.locator('#course-bar'), '33-course-bar');
    await L.click('#course-new-cancel');
    await L.click('[data-tab="sheet"]');
    await L.waitForSelector('#sheet-table tfoot tr');
    // the picture shows the first 8 students only (the manual says so); the check rows are under them
    await L.addStyleTag({ content: '#sheet-table tbody tr:nth-child(n+9) { display: none; }' });
    await L.setViewportSize({ width: 1280, height: 800 });
    await L.waitForTimeout(600);
    await shot(L, '25-attendance-sheet');
    // decision 68: a lesson's cell asks "was he there?" (here a student who scanned: the box says when)
    await L.click('#sheet-table tbody tr:first-child .sheet-cell');
    await L.waitForSelector('dialog.choose[open]');
    await L.waitForTimeout(400);
    await shot(L, '34-sheet-change');
    await L.keyboard.press('Escape');
    await L.waitForSelector('dialog.choose', { state: 'detached' });
    await L.setViewportSize(DESKTOP);

    // a lesson that was left open: the question the page asks
    await L.click('[data-tab="home"]');
    await L.fill('#session-title', 'שיעור 3 · מיון מהיר');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await L.evaluate(() =>
    {
        const data = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        const open = Object.values(data.sessions).find((x) => x.endedAt === null);
        open.startedAt = Date.now() - 4 * 3600 * 1000;
        localStorage.setItem('smartclass-demo-v1', JSON.stringify(data));
        sessionStorage.removeItem('smartclass-same');      // as a new tab: this tab started the lesson, and would not ask
    });
    await L.reload();
    await L.addStyleTag({ content: NO_DEMO });
    await L.waitForSelector('#still-open:not([hidden])');
    await L.setViewportSize({ width: 1280, height: 560 });
    await shot(L, '26-same-lesson-question');

    // my courses (decision 86): with a second course the home tab starts with a card per course
    await L.click('#still-yes');
    await L.click('[data-tab="home"]');
    await L.click('#course-new');
    await L.fill('#course-new-name', 'אלגברה ליניארית 1');
    await Promise.all([L.waitForNavigation(), L.click('#course-new-make')]);
    await L.waitForFunction(() => document.querySelector('#course-pick').options.length === 2);
    await L.addStyleTag({ content: NO_DEMO });
    await L.click('[data-tab="home"]');
    await L.click('#back-courses');
    await L.waitForSelector('#course-cards .course-card');
    await L.setViewportSize({ width: 1280, height: 700 });
    await L.waitForTimeout(400);
    await shot(L, '35-my-courses');

    await browser.close();
    site.close();
    console.log('pictures written to docs/manual: ' + fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).length);
    // smaller files for the repository (needs Python with Pillow; without it the pictures stay as they are)
    const shrink = spawnSync(process.platform === 'win32' ? 'py' : 'python3', [path.join(__dirname, 'shrink_pictures.py')], { encoding: 'utf8' });
    console.log((shrink.stdout || '').trim() || 'the pictures were not shrunk (Python not found)');
}

main().catch((e) =>
{
    console.error('FAILED: ' + e.message.split('\n').slice(0, 6).join(' // '));
    process.exit(1);
});
