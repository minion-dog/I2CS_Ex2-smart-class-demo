// =====================================================================
//  manual_screenshots.cjs - makes the pictures of the teacher's manual
// =====================================================================
// Runs the real pages in demo mode with a made-up class of 46 students and
// takes the screenshots that docs/MANUAL_HE.md shows. Run it again after a
// change of the screens and the manual is up to date.
//
// What is staged, so the pictures tell the truth about what they are:
//   - the class, the names and the comments are invented;
//   - the class photo is the site's sample photo (a made-up collage);
//   - students are registered through the demo store (no camera), except
//     the one "scan" picture, where the camera is a picture of the board;
//   - the AI's answers (summary, report, homework check) are EXAMPLES that
//     we wrote: no AI key is used here. The manual says so.
//
// Run:  node tools/manual_screenshots.cjs        (needs Playwright, see web/test/browser/lesson.cjs)

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'web');
const OUT = path.join(__dirname, '..', 'docs', 'manual');
const PHOTO = path.join(WEB, 'test', 'assets', 'class-sample.jpg');
const SHEET_PDF = path.join(WEB, 'test', 'assets', 'assignment-sample.pdf');
const BOXES = JSON.parse(fs.readFileSync(path.join(WEB, 'demo', 'class-sample.json'), 'utf8')).boxes;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const FIRST = ['דנה', 'יוסי', 'נועה', 'עומר', 'שירה', 'איתי', 'מאיה', 'אורי', 'תמר', 'דניאל', 'רוני', 'גיל', 'ליאור', 'עדי', 'אלון', 'הילה', 'נדב', 'יעל',
    'עידו', 'מיכל', 'אסף', 'רותם', 'טל'];
const LAST = ['לוי', 'כהן', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'דהן', 'אזולאי', 'פרידמן', 'שפירא', 'גבאי', 'חדד', 'סויסה', 'קליין', 'בן דוד', 'אוחנה',
    'רוזן', 'וקנין', 'שלום', 'גולן', 'נחום', 'מלכה', 'ברק'];
const CLASS_SIZE = 46;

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
 * The made-up class.
 * @returns {object[]} class-list entries, with the lecturer as a staff row
 */
function madeUpClass()
{
    const list = [];
    for (let i = 0; i < CLASS_SIZE; i++)
    {
        list.push({ first: FIRST[i % FIRST.length], last: LAST[(i * 7 + 3) % LAST.length], id: String(100000001 + i),
            email: 'student' + (i + 1) + '@demo', group: '1', staff: false });
    }
    list.push({ first: 'המרצה', last: 'הדגמה', id: '', email: 'lecturer@demo', group: '', staff: true });
    return list;
}

/**
 * Lets made-up students act through the demo store, with no camera: register, mark a
 * box, say "not in the photo", comment, answer the open poll, submit homework.
 * @param {object} helper - a page of the site (demo mode)
 * @param {object[]} acts - {email, mark?:boolean, box?:number, comment?:{text, visibility, anonymous}, answer?:number, submit?:string}
 * @returns {Promise<void>}
 */
async function act(helper, acts)
{
    await helper.evaluate(async (list) =>
    {
        const { getStore } = await import('./js/data/store.js');
        const store = getStore();
        const data = () => JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        for (const a of list)
        {
            await store.signInAs(a.email);
            const open = Object.values(data().sessions).find((x) => x.endedAt === null);
            const sub = open ? data().sub[open.id] : null;
            if (a.mark)
            {
                const newest = Object.entries(sub.codes).sort((x, y) => y[1].createdAt - x[1].createdAt)[0][0];
                await store.markMe(open.id, { token: newest });
            }
            if (a.box !== undefined)
            {
                await store.chooseFace(open.id, sub.photo.v, a.box);
            }
            if (a.comment)
            {
                await store.addComment(open.id, a.comment);
            }
            if (a.answer !== undefined)
            {
                const quiz = Object.values(sub.quizzes).find((q) => q.state.phase === 'question');
                await store.answerQuiz(open.id, quiz.id, quiz.state.index, a.answer);
            }
            if (a.submit)
            {
                const aid = Object.keys(data().assignments)[0];
                await store.submit(aid, { repoUrl: a.submit, files: [] });
            }
        }
    }, acts);
}

/**
 * The lecturer takes the class photo and taps a box on the first `count` people.
 * @param {object} L - the lecturer's page
 * @param {number} count - how many people get a box
 * @returns {Promise<void>}
 */
async function photoWithBoxes(L, count)
{
    await L.setInputFiles('#photo', PHOTO);
    await L.waitForSelector('#face-edit:not([hidden])');
    await L.waitForTimeout(1200);
    await L.evaluate(() => document.querySelector('#face-edit-view').scrollIntoView({ block: 'start' }));
    await L.waitForTimeout(200);
    const img = await (await L.$('#face-edit-view img')).boundingBox();
    for (const b of BOXES.slice(0, count))
    {
        await L.mouse.click(img.x + (b.x + b.w / 2) * img.width, img.y + (b.y + b.h / 2) * img.height);
    }
}

/**
 * Replaces a phone's camera with a moving picture of the board (see web/test/browser/lesson.cjs).
 * @param {object} page - a student's page
 * @returns {Promise<void>}
 */
async function pointCameraAtBoard(page)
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
        qr.setText(encodePayload('ABCDEFGHJK', 'ABCDEFGHJKMNPQ'));      // a code of no lesson: the picture shows the search only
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
    });
}

/**
 * The whole run.
 * @returns {Promise<void>}
 */
async function main()
{
    fs.mkdirSync(OUT, { recursive: true });
    const site = await serve();
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ deviceScaleFactor: 2, viewport: DESKTOP });
    // No outside service is called: the people finder's model is cut off, the AI's answers are the examples above.
    await ctx.route(/jsdelivr|storage\.googleapis/, (r) => r.abort());
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = 'EXAMPLE';" }));
    await ctx.route(/generativelanguage\.googleapis\.com/, async (r) =>
    {
        const body = JSON.parse(r.request().postData());
        const system = body.systemInstruction ? body.systemInstruction.parts[0].text : '';
        const asked = (body.contents[0].parts || []).map((part) => part.text || '').join('\n');
        let text = 'not json';                                                // photo requests: the lecturer's boxes stay as they are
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
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ contentType: 'text/plain', body: '// file' }));

    const students = madeUpClass().filter((s) => !s.staff).map((s) => s.email);
    const shot = (target, name) => target.screenshot({ path: path.join(OUT, name + '.png') });

    // ---------------------------------------------------------------- sign-in, class list
    const helper = await ctx.newPage();
    await helper.goto(site.url + '/index.html?demo=1');
    await helper.evaluate(async (list) =>
    {
        const { getStore } = await import('./js/data/store.js');
        await getStore().saveRoster(list);
    }, madeUpClass());
    const signIn = await ctx.newPage();
    await signIn.setViewportSize(PHONE);
    await signIn.goto(site.url + '/index.html?demo=1');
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
    await L.evaluate(() => { document.getElementById('demo-banner').remove(); });
    await L.click('[data-tab="roster"]');
    await L.waitForSelector('#roster-list li');
    await L.setViewportSize({ width: 1280, height: 720 });
    await shot(L, '02-class-list');
    await L.setViewportSize(DESKTOP);

    // ------------------------------------------------- lesson 1: a mismatch (44 registered, 38 in the photo)
    await L.click('[data-tab="live"]');
    await L.fill('#session-title', 'שיעור 1 · מיון');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await L.waitForTimeout(400);
    await act(helper, students.slice(0, 44).map((email) => ({ email: email, mark: true })));
    await photoWithBoxes(L, 38);
    await L.click('#face-save');
    await L.waitForSelector('#face-live:not([hidden])');
    await act(helper, students.slice(0, 36).map((email, i) => ({ email: email, box: i + 1 })));
    await L.waitForTimeout(500);
    await L.evaluate(() => document.querySelector('#photo-card').scrollIntoView({ block: 'start' }));
    await L.waitForTimeout(200);
    await shot(L, '07-mismatch');
    await L.evaluate(() => window.scrollTo(0, 0));
    await L.click('#end-session');
    await L.waitForTimeout(400);
    await L.click('#close-view');

    // ---------------------------------------------------------- lesson 2: the lesson of the manual
    await L.fill('#session-title', 'שיעור 2 · מיון בועות');
    await L.setViewportSize({ width: 1280, height: 620 });
    await shot(L, '03-start-lesson');
    await L.setViewportSize(DESKTOP);
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await L.waitForTimeout(600);
    await act(helper, students.slice(0, 42).map((email) => ({ email: email, mark: true })));
    await L.waitForTimeout(500);
    await shot(L, '04-live-lesson');
    await L.click('#fullscreen');
    await L.waitForTimeout(400);
    await shot(L, '05-code-on-board');
    await L.click('#qr-wrap');

    // a phone that scans (the camera is a picture of the board with a code of no lesson)
    const scanner = await ctx.newPage();
    await scanner.setViewportSize(PHONE);
    await scanner.goto(site.url + '/index.html?demo=1');
    await scanner.selectOption('#demo-student', students[44]);
    await scanner.click('#demo-student-go');
    await scanner.waitForURL(/student/);
    await scanner.evaluate(() => { document.getElementById('demo-banner').remove(); document.getElementById('demo-practice-row').remove(); });
    await pointCameraAtBoard(scanner);
    await scanner.click('#scan-start');
    await scanner.waitForSelector('#finder:not([hidden])', { timeout: 20000 });
    await shot(scanner, '06-student-scan');
    await scanner.close();

    // the class photo: the lecturer checks the boxes, saves, the students mark themselves
    await photoWithBoxes(L, BOXES.length);
    await shot(L, '08-photo-boxes');
    await L.click('#face-save');
    await L.waitForSelector('#face-live:not([hidden])');
    await act(helper, [{ email: students[42], mark: true }]);                       // one more came in: 43 registered, 43 in the photo
    await act(helper, students.slice(0, 37).map((email, i) => ({ email: email, box: i + 1 })));
    await act(helper, [{ email: students[41], box: -2 }]);                          // "I can't find myself"

    const S = await ctx.newPage();
    await S.setViewportSize(PHONE);
    await S.goto(site.url + '/index.html?demo=1');
    await S.selectOption('#demo-student', students[40]);
    await S.click('#demo-student-go');
    await S.waitForURL(/student/);
    await S.evaluate(() => { document.getElementById('demo-banner').remove(); document.getElementById('demo-practice-row').remove(); });
    await S.waitForSelector('#face-step:not([hidden])');
    await S.evaluate(() => document.querySelector('#face-step').scrollIntoView({ block: 'start' }));
    await S.waitForTimeout(500);
    await shot(S, '09-student-photo');
    const sImg = await (await S.$('#face-pick-view img')).boundingBox();
    const mine = BOXES[40];
    await S.mouse.click(sImg.x + (mine.x + mine.w / 2) * sImg.width, sImg.y + (mine.y + mine.h / 2) * sImg.height);
    await S.waitForSelector('#face-confirm:not([hidden])');
    await S.waitForTimeout(500);
    await shot(S, '10-student-is-this-you');
    await S.click('#face-yes');
    await L.waitForTimeout(600);
    await L.evaluate(() => document.querySelector('#photo-card').scrollIntoView({ block: 'start' }));
    await L.waitForTimeout(300);
    await shot(L, '11-registered-and-counted');

    // comments and a poll
    await act(helper, [
        { email: students[3], comment: { text: 'לא הבנתי למה זמן הריצה בריבוע', visibility: 'private', anonymous: true } },
        { email: students[8], comment: { text: 'אפשר עוד דוגמה עם מערך הפוך?', visibility: 'public', anonymous: false } },
        { email: students[15], comment: { text: 'המצגת תעלה למודל?', visibility: 'public', anonymous: true } }
    ]);
    await L.click('#quiz-presets button');
    await L.waitForSelector('#quiz-stage:not([hidden]) .qz-bars');
    await S.waitForSelector('#quiz-play .qz-btn');
    await S.waitForTimeout(300);
    await shot(S, '13-student-poll');
    await act(helper, students.slice(0, 34).map((email, i) => ({ email: email, answer: i < 19 ? 0 : (i < 29 ? 1 : 2) })));
    await L.waitForTimeout(700);
    await shot(L, '12-poll-on-board');
    await L.click('#quiz-stage .qz-skip');
    await L.waitForTimeout(300);
    await L.click('#quiz-stage .qz-go');
    await L.waitForTimeout(300);
    await S.click('#quiz-play .qz-close');
    await L.evaluate(() => document.querySelector('#comment-feed').closest('.card').scrollIntoView({ block: 'start' }));
    await L.waitForTimeout(300);
    await shot(L, '14-comments-and-polls');

    // the recorded lesson
    await L.click('#tr-sample');
    await L.waitForSelector('#talk-box:not([hidden])');
    await L.click('#make-summary');
    await L.waitForFunction(() => document.querySelector('#summary-box').textContent.includes('מיון בועות'));
    await L.click('#make-coach');
    await L.waitForSelector('#coach-card:not([hidden])');
    await L.waitForTimeout(600);
    await shot(L.locator('#rec-card'), '15-recorded-lesson');

    // homework: the lecturer gives it, a student checks and submits, the lecturer sees
    await L.evaluate(() => window.scrollTo(0, 0));
    await L.click('[data-tab="assignments"]');
    await L.setInputFiles('#a-pdf', SHEET_PDF);
    await L.waitForSelector('#a-drop.ready');
    await L.fill('#a-title', 'מטלה 3 · מערכת לניהול שיעור');
    const due = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    await L.fill('#a-due', due.getFullYear() + '-' + String(due.getMonth() + 1).padStart(2, '0') + '-' + String(due.getDate()).padStart(2, '0'));
    await L.setViewportSize({ width: 1280, height: 640 });
    await shot(L, '16-new-assignment');
    await L.setViewportSize(DESKTOP);
    await L.click('#a-create');
    await L.waitForSelector('#a-list .a-item');
    await S.click('[data-tab="assignments"]');
    await S.waitForSelector('.hw-card');
    await S.fill('.hw-card input[type=url]', 'https://github.com/student/ex3');
    await S.click('.hw-card .hw-actions button.secondary');
    await S.waitForSelector('.check-box');
    await S.evaluate(() => document.querySelector('.check-box').scrollIntoView({ block: 'start' }));
    await S.waitForTimeout(300);
    await S.setViewportSize({ width: 390, height: 1150 });
    await shot(S, '17-student-check');
    await S.setViewportSize(PHONE);
    await S.click('.hw-card .hw-actions button:not(.secondary)');
    await S.waitForSelector('.my-sub');
    await act(helper, students.slice(0, 9).map((email, i) => ({ email: email, submit: 'https://github.com/student' + (i + 1) + '/ex3' })));
    await L.click('#a-list .a-item .a-actions button:last-child');
    await L.waitForSelector('#a-subs .sub');
    await L.evaluate(() => document.querySelector('#a-subs-card').scrollIntoView({ block: 'start' }));
    await L.waitForTimeout(300);
    await shot(L, '18-submissions');

    // the end of the lesson and the sheet
    await L.evaluate(() => window.scrollTo(0, 0));
    await L.click('[data-tab="live"]');
    await L.click('#end-session');
    await L.waitForSelector('#photo-kept:not([hidden])');
    await L.click('[data-tab="sheet"]');
    await L.waitForSelector('#sheet-table tfoot tr');
    // the picture shows the first 8 students only (the manual says so); the check rows are under them
    await L.addStyleTag({ content: '#sheet-table tbody tr:nth-child(n+9) { display: none; }' });
    await L.setViewportSize({ width: 1280, height: 760 });
    await shot(L, '19-attendance-sheet');

    await browser.close();
    site.close();
    console.log('pictures written to docs/manual: ' + fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).length);
}

main().catch((e) =>
{
    console.error('FAILED: ' + e.message.split('\n')[0]);
    process.exit(1);
});
