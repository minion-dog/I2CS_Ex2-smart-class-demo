// =====================================================================
//  course.cjs - the class photo as a pop-up, the student's course page, the AI's review
// =====================================================================
// The changes of 29 Nov 2026, after the first lesson on the real site, in a real browser
// (demo mode): an automatic lecturer on a computer and automatic students on phones.
//   1. The class photo is a pop-up of the lecturer's page (Maor: "it's a pop up, easier
//      and more convenient"): closed, nothing of it is on the page; closing keeps unsaved
//      boxes and the button says so; saving closes it and the button shows who marked.
//   2. After a student is registered he lands on his course page (Maor: "after the student
//      successfully took the attendance there would be a page for him"); the class photo
//      that waits for him is one line and one button away; after marking he is back.
//   3. Each lesson on the course page: my attendance, the recording link the lecturer
//      pasted (web links only), the AI summary, the transcript, the questions.
//   4. The course's name, typed once by the lecturer.
//   5. An assignment: submitting runs the AI's review of what was submitted; the review is
//      kept for the student (it is there after a reload) and never shown to the lecturer;
//      before the work reaches the AI, ID numbers, e-mails, phones and the student's name
//      are taken out (idea of Maayan Cohen), and the student is told what was taken out.
//      A PDF in a submission: its text goes to the AI, the PDF to the lecturer.
//   6. (30 Nov 2026, decision 65) a student who missed the code asks to be marked, with a note;
//      the lesson's card on the lecturer's home page lights up until he answers.
//   7. More time for an assignment: yes gives that student his own deadline.
//   8. (decision 64) Several courses: a new course has its own lessons; a student of the first
//      course does not get the new course's lesson.
//   9. (decision 68) The lecturer changes a student's attendance in the sheet: a lesson's cell
//      asks "was he there?"; "was there" also answers a waiting "I was there"; "was not there"
//      takes a scan off; Esc changes nothing. (It runs before scene 8: that one moves to another course.)
// The AI is faked (no key is used in tests); its requests are kept to see what reached it.
//
// Run:  node web/test/browser/course.cjs        (PICTURES=<folder> keeps pictures of the steps)

const { chromium } = require('playwright');
const { answerQuestions } = require('./answer.cjs');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const WEB = path.join(__dirname, '..', '..');
const SHEET_PDF = path.join(__dirname, '..', 'assets', 'assignment-sample.pdf');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
    '.mjs': 'text/javascript' };
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const PICTURES = process.env.PICTURES || '';
const ZOOM = 'https://ariel-ac-il.zoom.us/rec/share/lesson-one';
const COURSE_NAME = 'מבוא להנדסת תוכנה';
const SUMMARY = 'סיכום: מחלקות, ממשקים ובדיקות יחידה.';
const ID = '214790719';
const FAKE_CHECK = {
    requirements: [
        { req: 'README with how to run', status: 'met', where: 'README.md' },
        { req: 'unit tests', status: 'missing', where: '' }
    ],
    fix: ['add unit tests'], quality: ['clear names'], class: 'The comparison is limited for now.',
    next: ['tests', 'run them on GitHub'], summary: 'A Java project with a README and no tests yet.'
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
 * Keeps a picture of a page when PICTURES is set.
 * @param {object} page - the page
 * @param {string} name - file name, without .png
 * @param {boolean} [full] - the whole page, not only the screen
 */
async function picture(page, name, full)
{
    if (PICTURES)
    {
        fs.mkdirSync(PICTURES, { recursive: true });
        await page.screenshot({ path: path.join(PICTURES, name + '.png'), fullPage: Boolean(full) });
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
 * @param {object} ctx - browser context (the pages share the demo data)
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
    page.on('dialog', (d) =>
    {
        errors.push('a browser pop-up: ' + d.message());
        d.dismiss();
    });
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
 * The tab a student's page shows now.
 * @param {object} page - the student's page
 * @returns {Promise<string>} 'scan' | 'course' | ''
 */
function shownTab(page)
{
    return page.evaluate(() => (document.querySelector('#tabs [aria-selected="true"]') || { dataset: {} }).dataset.tab || '');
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
    const popped = await page.waitForSelector('#reg-done[open]', { timeout: 2500 }).then(() => true, () => false);
    if (popped)
    {
        await page.click('#reg-done-go');
        await page.waitForFunction(() => !document.querySelector('#reg-done').open);
    }
    return popped;
}

/** The whole run. */
async function main()
{
    const site = await serve();
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ acceptDownloads: true });
    await ctx.grantPermissions(['notifications']);      // decision 67: the lecturer allowed notifications
    await answerQuestions(ctx);
    const errors = [];
    const aiCalls = [];
    await ctx.route(/jsdelivr|storage\.googleapis/, (r) => r.abort());
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = 'TEST-KEY';" }));
    await ctx.route(/generativelanguage\.googleapis\.com/, async (r) =>
    {
        const body = JSON.parse(r.request().postData());
        const asked = (body.contents[0].parts || []).map((part) => part.text || '').join('\n')
            + '\n' + ((body.systemInstruction && body.systemInstruction.parts) || []).map((part) => part.text || '').join('\n');
        aiCalls.push(asked);
        let text = 'not json';
        if (asked.includes('THE ASSIGNMENT SHEET'))
        {
            text = JSON.stringify(FAKE_CHECK);
        }
        else if (/summar/i.test(asked))
        {
            text = SUMMARY;
        }
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) });
    });
    await ctx.route(/api\.github\.com/, (r) => r.fulfill({ contentType: 'application/json',
        body: JSON.stringify({ tree: [{ path: 'README.md', type: 'blob', size: 100 }] }) }));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ contentType: 'text/plain',
        body: '# Ex3\nBy Student One, ID ' + ID + ', student.one@gmail.com, 050-1234567\nRun: java Main' }));

    const first = await ctx.newPage();
    await first.goto(site.url + '/index.html?demo=1');
    await first.waitForSelector('#demo-student option', { state: 'attached' });
    const students = await first.$$eval('#demo-student option', (o) => o.map((x) => ({ email: x.value, name: x.textContent })));
    await first.close();
    const L = await enter(ctx, site.url, null, errors);

    // ------------------------------------------------------------ 1. the class photo is a pop-up
    scene = 'the class photo is a pop-up';
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    // a poll before attendance (the red-team review, 30 Nov): with nobody registered yet the first answer
    // closed it on every phone; the class size is known only once attendance was taken and closed
    const S = await enter(ctx, site.url, students[0].email, errors);
    await S.waitForFunction(() => document.querySelector('#scan-title').textContent.trim() !== '');   // his page knows the lesson
    await L.click('#quiz-presets button');
    await S.waitForSelector('#quiz-play .qz-btn');
    await S.locator('#quiz-play .qz-btn').first().click();
    await L.waitForFunction(() => /1/.test(document.querySelector('#quiz-stage .qz-bars').textContent));
    await L.waitForTimeout(2500);
    check('a poll before attendance stays open after the first answer', await L.isVisible('#quiz-stage .qz-skip'));
    await L.click('#quiz-stage .qz-skip');
    await L.waitForSelector('#quiz-stage .qz-go');
    await L.click('#quiz-stage .qz-go');
    await L.waitForFunction(() => document.querySelector('#quiz-stage').hidden);
    await openAttendance(L);
    check('with the pop-up closed, nothing of the class photo is on the page', await L.isHidden('#photo-now')
        && !(await L.evaluate(() => document.querySelector('#photo-dialog').open)));
    check('the button says what to do: the photo was not taken yet', (await L.textContent('#act-photo-sub')).length > 3);

    // a student registers before the photo: he lands on his course page
    await S.waitForSelector('#demo-join:not([hidden])');
    check('during a lesson the student\'s page opens on "The lesson now"', await shownTab(S) === 'scan');
    await picture(S, '01-student-lesson-now');
    await S.click('#demo-join');
    const popped = await popupHome(S);
    await S.waitForFunction(() => document.querySelector('#tabs [aria-selected="true"]').dataset.tab === 'course');
    check('registered, and the lesson needs nothing more: "You are registered" pops up, and its button takes him to his home page',
        popped && await S.isVisible('#lesson-list') && await S.isVisible('#assignment-list'));
    await picture(S, '02-student-course-page');

    await L.click('#act-photo');
    await L.waitForSelector('#photo-dialog[open] #photo-now');
    check('"The class photo" opens the pop-up, with "take a photo now" and "upload"', await L.isVisible('#photo-now'));
    await picture(L, '03-lecturer-photo-popup');
    await L.click('#demo-photo');
    await L.waitForSelector('#face-edit:not([hidden])');
    await picture(L, '04-lecturer-photo-boxes');
    await L.click('#photo-close');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    check('closing keeps the unsaved boxes, and the button says they are not saved',
        await L.evaluate(() => document.querySelector('#act-photo-sub').classList.contains('warn-text')));
    await L.click('#act-photo');
    check('opened again, the boxes are still there to save', await L.isVisible('#face-edit'));
    await L.click('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    // the count comes with the saved photo, a moment after the pop-up closes (on a slow machine, later)
    const counted = await L.waitForFunction(() =>
    {
        const sub = document.querySelector('#act-photo-sub');
        return /0/.test(sub.textContent) && !sub.classList.contains('warn-text');
    }, null, { timeout: 10000 }).then(() => true, () => false);
    check('saving closes the pop-up; the button now counts who marked themselves', counted);
    await picture(L, '05-lecturer-after-photo');

    // ------------------------------------------------------------ 2. the photo waits for the student
    scene = 'the photo waits for the student';
    await S.waitForSelector('#course-photo-note:not([hidden])');
    check('on his course page: one line and one button to the photo, and a dot on "The lesson now"',
        await S.isVisible('#course-photo-go') && await S.isVisible('#lesson-dot'));
    await picture(S, '06-student-photo-note');
    await S.click('#course-photo-go');
    await S.waitForSelector('#face-step:not([hidden])');
    check('the button opens the photo on "The lesson now"', await shownTab(S) === 'scan');
    const box = await (await S.$('#face-pick-view img')).boundingBox();
    const boxes = await S.$$('#face-pick-view .fv-box:not(.taken)');
    if (boxes.length > 0)
    {
        await boxes[0].click();
    }
    else
    {
        await S.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    await S.waitForSelector('#face-confirm:not([hidden])');
    await S.click('#face-yes');
    await S.waitForFunction(() => document.querySelector('#tabs [aria-selected="true"]').dataset.tab === 'course');
    check('after marking himself he is back on his course page, and the note is gone',
        await S.isHidden('#course-photo-note') && await S.isHidden('#lesson-dot'));
    await L.waitForFunction(() => /1/.test(document.querySelector('#act-photo-sub').textContent));
    check('the lecturer\'s button counts him', /1/.test(await L.textContent('#act-photo-sub')));

    // ------------------------------------------------------------ 3. the lesson on the course page
    scene = 'a lesson on the course page';
    // the recorded lesson has its own tab (30 Nov 2026), on the lesson that is open on the lesson tab
    await L.click('[data-tab="summary"]');
    check('the summary tab shows the lesson that is open now', await L.evaluate(() =>
        document.querySelector('#sum-lesson').selectedOptions[0].textContent.includes('●')) && await L.isVisible('#rec-card'));
    check('with no transcript, the summary button waits and says what it needs (not "no summary yet")',
        await L.isDisabled('#make-summary') && (await L.textContent('#sum-need')).length > 20);
    await L.fill('#rec-link', 'javascript:alert(1)');
    await L.click('#rec-link-save');
    check('a link that is not a web link is refused, and the lecturer is told why', await L.evaluate(() => document.querySelector('#rec-link-status').className.includes('warn')));
    await L.fill('#rec-link', ZOOM);
    await L.click('#rec-link-save');
    await L.waitForFunction(() => document.querySelector('#rec-link-status').className.includes('ok'));
    await L.click('#tr-sample');
    await L.waitForFunction(() => document.querySelector('#transcript-box').textContent.length > 100);
    await L.click('#make-summary');
    await L.waitForFunction((t) => document.querySelector('#sum-edit').value.includes(t), SUMMARY);
    check('the AI\'s summary comes back as a draft in a box, and the students do not see it yet (decision 89)',
        await L.isVisible('#sum-edit') && await L.isVisible('#sum-publish') && !(await S.content()).includes(SUMMARY));
    await L.fill('#sum-edit', SUMMARY + ' (checked by the lecturer)');
    await L.click('#sum-publish');
    await L.waitForFunction((t) => document.querySelector('#summary-box').textContent.includes(t), SUMMARY + ' (checked by the lecturer)');
    check('"Publish to students": the summary as the lecturer fixed it, and "Edit" / "Hide from students" for later',
        await L.isHidden('#sum-edit') && await L.isVisible('#sum-hide'));
    check('the band\'s "End the lesson" is not on the summary tab', await L.isHidden('#end-session'));
    await L.click('[data-tab="live"]');
    await L.click('#end-session');
    await L.waitForSelector('#close-view:not([hidden])');
    const card = S.locator('#lesson-list details.lesson').first();
    await S.waitForFunction(() => /▶/.test((document.querySelector('#lesson-list details.lesson summary') || {}).textContent || ''));
    check('the lesson\'s line says I was there, and that it has a recording and a summary',
        await card.locator('summary .badge.present').count() === 1 && await card.locator('summary .chip').count() === 2);
    await card.locator('summary.lesson-head').click();
    await S.waitForSelector('#lesson-list details.lesson[open] a.rec-open');
    check('opened: the recording opens the lecturer\'s link in a new tab, safely',
        await card.locator('a.rec-open').getAttribute('href') === ZOOM && await card.locator('a.rec-open').getAttribute('target') === '_blank'
        && (await card.locator('a.rec-open').getAttribute('rel')).includes('noopener'));
    check('the summary is there, as the lecturer published it', (await card.textContent()).includes(SUMMARY + ' (checked by the lecturer)'));
    await card.locator('details.lesson-more').first().locator('summary').click();
    await S.waitForFunction(() => document.querySelector('#lesson-list details.lesson .transcript-text').textContent.length > 100);
    check('and the transcript, when opened', true);
    await card.locator('details.lesson-more').nth(1).locator('summary').click();
    const q = card.locator('details.lesson-more').nth(1);
    await q.locator('input[type=text]').fill('Will the slides be on Moodle?');
    await q.locator('.row button').click();
    await S.waitForFunction(() => document.querySelector('#lesson-list details.lesson .feed').textContent.includes('slides'));
    check('a question about a lesson that ended is written in its card', true);
    await picture(S, '07-student-lesson-card', true);
    check('my attendance on top: 1 of 1 lessons', (await S.textContent('#tile-att-v')).trim() === '1/1');

    // ------------------------------------------------------------ 4. the course's name
    scene = 'the course\'s name';
    await L.click('[data-tab="roster"]');
    await L.fill('#course-name', '  ' + COURSE_NAME + '  ');
    await L.click('#course-save');
    await S.waitForFunction((n) => document.querySelector('#course-name').textContent === n, COURSE_NAME);
    check('the lecturer names the course once; it is on top of the student\'s course page', true);
    await L.click('#course-home');
    check('saved: "to the course\'s home page" takes him there in one tap (Maor, 30 Nov 2026)',
        await L.evaluate(() => document.querySelector('#tabs [aria-selected="true"]').dataset.tab) === 'home');

    // ------------------------------------------------------------ 5. an assignment and the AI's review
    scene = 'an assignment and the AI\'s review';
    await L.click('[data-tab="assignments"]');
    await L.setInputFiles('#a-pdf', SHEET_PDF);
    await L.waitForSelector('#a-drop.ready');
    const later = new Date(Date.now() + 50 * 3600 * 1000);
    await L.fill('#a-due', later.getFullYear() + '-' + String(later.getMonth() + 1).padStart(2, '0') + '-' + String(later.getDate()).padStart(2, '0'));
    await L.click('#a-create');
    await L.waitForSelector('#a-list .a-item');
    await S.waitForSelector('.hw-card');
    check('the new assignment is counted "to submit" on top of the course page', (await S.textContent('#tile-tasks-n')).trim() === '1');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-'));
    const mine = path.join(tmp, 'Main.java');
    fs.writeFileSync(mine, '// ' + students[0].name + ' ' + ID + ' ' + students[0].email + ' 052-7654321\npublic class Main { }\n');
    await S.locator('.hw-card input[type=file]').setInputFiles([mine, SHEET_PDF]);
    await S.fill('.hw-card input[type=url]', 'https://github.com/student-one/ex3');
    const before = aiCalls.length;
    await S.click('.hw-card .hw-actions button:not(.secondary)');
    await S.waitForSelector('.check-box[data-kind="submitted"]', { timeout: 20000 });
    const asked = aiCalls.slice(before).join('\n');
    check('submitting runs the AI\'s review of what was submitted', aiCalls.length > before && asked.includes('just SUBMITTED'));
    check('no ID number, e-mail or phone number reached the AI (taken out first: idea of Maayan Cohen)',
        !asked.includes(ID) && !asked.includes(students[0].email) && !asked.includes('student.one@gmail.com')
        && !asked.includes('052-7654321') && !asked.includes('050-1234567') && asked.includes('[ID]'));
    check('the PDF\'s text reached the AI too', /assignment|מטלה|Ex|SmartClass/i.test(asked.split('assignment-sample.pdf')[1] || ''));
    check('the student is told what was taken out of his work', /2|3/.test(await S.textContent('.check-box .review-removed')));
    check('the review shows every requirement with its mark', await S.locator('.check-box .req.met').count() === 1 && await S.locator('.check-box .req.missing').count() === 1);
    await S.waitForFunction(() => document.querySelector('#tile-tasks-n').textContent.trim() === '0');
    check('submitted: nothing left "to submit"', true);
    await picture(S, '08-student-review', true);
    await S.reload();
    await S.waitForSelector('.check-box[data-kind="submitted"]');
    check('the review is kept: it is there after the page is opened again', await S.locator('.check-box .req').count() === 2);
    await L.click('#a-list .a-item .a-actions button:last-child');
    await L.waitForSelector('#a-subs .sub');
    check('the lecturer gets the submission with its PDF', await L.locator('#a-subs .sub button', { hasText: 'assignment-sample.pdf' }).count() === 1);
    const lecturerText = await L.textContent('#tab-assignments');
    check('the lecturer never sees the AI\'s review', !lecturerText.includes('add unit tests') && !lecturerText.includes(FAKE_CHECK.requirements[0].req));
    await picture(L, '09-lecturer-submission');

    // ------------------------------------------------------------ 6. a request to be marked (decision 65)
    scene = 'a request to be marked';
    // the lecturer's page goes behind other apps: its notifications are recorded instead of shown
    await L.evaluate(() =>
    {
        window.shownNotices = [];
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        // a headless browser always answers "denied"; a person pressed "allow" here
        Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
        navigator.serviceWorker.getRegistration = async () => ({ showNotification: async (title, o) => { window.shownNotices.push(o.body); } });
    });
    const S2 = await enter(ctx, site.url, students[1].email, errors);
    await S2.waitForSelector('#lesson-list details.lesson');
    const card2 = S2.locator('#lesson-list details.lesson').first();
    await card2.locator('summary.lesson-head').click();
    await S2.waitForSelector('#lesson-list details.lesson[open] .ask-box .ask-open');
    check('a student who is not registered in a lesson that ended is offered "I was there – ask to be marked"', true);
    await card2.locator('.ask-box .ask-open').click();
    await card2.locator('.ask-box textarea').fill('I came after the code, I was on reserve duty');
    await card2.locator('.ask-box .row button:not(.secondary)').click();
    await S2.waitForSelector('#lesson-list details.lesson[open] .ask-box .ask-state.waiting');
    check('sent: his card says it waits for the lecturer, with his note', (await card2.locator('.ask-box').textContent()).includes('reserve duty'));
    const noticed = await L.waitForFunction(() => (window.shownNotices || []).some((b) => b.includes('🙋')), null, { timeout: 5000 }).then(() => true, () => false);
    check('the lecturer\'s page, behind other apps, showed a notification of the request (decision 67)', noticed);
    await L.evaluate(() => delete document.hidden);
    await L.click('[data-tab="home"]');                // the lecturer's home page has its own tab (30 Nov 2026)
    await L.waitForSelector('#past-sessions .feed-card .note-chip.ask.lit');
    check('the home page\'s "waiting for you" has the request, with its note, and the tab counts it',
        await L.locator('#inbox-list .inbox-item', { hasText: 'reserve duty' }).count() === 1 && await L.isVisible('#home-count'));
    check('the lecturer\'s home: the lesson\'s card has a lit note for the request', /1/.test(await L.textContent('#past-sessions .feed-card .note-chip.ask')));
    check('the card also shows the question and the summary of the lesson',
        await L.locator('#past-sessions .feed-card .note-chip.q').count() === 1 && await L.locator('#past-sessions .feed-card .note-chip.sum').count() === 1);
    check('the card shows the newest question itself, so a missed one is seen from the home page (Maor, 30 Nov 2026)',
        (await L.textContent('#past-sessions .feed-card .feed-latest')).replace(/[💬📝"\s]/gu, '').length > 3);
    await L.locator('#past-sessions').scrollIntoViewIfNeeded();
    await picture(L, '10-lecturer-home-feed');
    await L.click('#past-sessions .feed-card');
    check('a lesson\'s card opens the lesson on its own tab', await L.evaluate(() => document.querySelector('#tabs [aria-selected="true"]').dataset.tab) === 'live');
    await L.waitForSelector('#asks-card:not([hidden]) #ask-list .ask-item');
    check('in the lesson: the request with its note, and yes / no', (await L.textContent('#ask-list')).includes('reserve duty'));
    await L.click('#ask-list .ask-actions button:not(.secondary)');
    await L.waitForSelector('#ask-list .ask-item.done');
    await S2.waitForSelector('#lesson-list details.lesson[open] .ask-box .ask-state.ok');
    check('approved: the student is marked by hand, and his card says so',
        await card2.locator('summary .badge.manual').count() === 1);
    await L.click('#close-view');
    await L.waitForFunction(() => !document.querySelector('#past-sessions .note-chip.ask'));
    check('answered: the note is no longer lit on the lecturer\'s home', true);

    // ------------------------------------------------------------ 7. more time for an assignment (decision 65)
    scene = 'more time for an assignment';
    await S2.waitForSelector('.hw-card .ask-box .ask-open');
    await S2.click('.hw-card .ask-box .ask-open');
    await S2.fill('.hw-card .ask-box textarea', 'I was on reserve duty this week');
    await S2.click('.hw-card .ask-box .row button:not(.secondary)');
    await S2.waitForSelector('.hw-card .ask-state.waiting');
    check('the student asks for more time with a note, and sees that it waits', true);
    await L.click('[data-tab="assignments"]');
    await L.waitForSelector('#a-list .note-chip.ask.lit');
    check('the assignment\'s row has a lit note for the request', true);
    await L.click('#a-list .note-chip.ask');
    await L.waitForSelector('#ext-box:not([hidden]) #ext-list .ask-item input[type=date]');
    check('the request shows with its note and a new deadline to give (3 days later)', (await L.textContent('#ext-list')).includes('reserve duty'));
    await L.click('#ext-list .ask-actions button:not(.secondary)');
    await L.waitForSelector('#ext-list .ask-item.done');
    await S2.waitForSelector('.hw-card .ask-state.ok');
    check('yes: the student has his own new deadline on the card', /מועד אישי|own deadline/.test(await S2.textContent('.hw-card')));
    await picture(S2, '11-student-more-time', true);

    // ------------------------------------------------------------ 8. an assignment changed after it is published (decision 87)
    scene = 'an assignment changed after it is published';
    // Maor, 30 Nov 2026: "change the date and add files even if he already started, and add notes"
    await L.click('[data-tab="assignments"]');
    const aRow = L.locator('#a-list .a-item').first();
    await aRow.locator('.a-update').click();
    await L.waitForSelector('#a-list .a-panel:not([hidden])');
    check('"Update" opens the assignment\'s panel: name and deadline, files, notes to the class',
        await aRow.locator('.a-panel h4').count() === 3 && await aRow.locator('.a-update[aria-expanded="true"]').count() === 1);
    await aRow.locator('.a-panel textarea').fill('In question 2 you may assume n > 0');
    await aRow.locator('.a-note-publish').click();
    await S.waitForSelector('.hw-card .hw-notes .asg-note');
    check('the student sees the lecturer\'s note on the assignment\'s card, marked new',
        (await S.textContent('.hw-card .hw-notes')).includes('n > 0') && await S.locator('.hw-card .asg-note .note-new').count() === 1);
    await L.waitForSelector('#a-list .a-item .a-added');
    check('the lecturer\'s row says what was added (one note)', /📝/.test(await aRow.locator('.a-added').textContent()));
    await aRow.locator('.a-notes .asg-note-actions button.secondary').click();
    check('"Edit" puts the note in the box, with "Save the change" and "Cancel"',
        (await aRow.locator('.a-panel textarea').inputValue()).includes('n > 0') && await aRow.locator('.a-note-publish + button:not([hidden])').count() === 1);
    await aRow.locator('.a-panel textarea').fill('In question 2 you may assume n >= 1');
    await aRow.locator('.a-note-publish').click();
    await S.waitForFunction(() => document.querySelector('.hw-card .hw-notes').textContent.includes('n >= 1'));
    check('the student sees the changed note, marked edited', /נערך|edited/.test(await S.textContent('.hw-card .hw-notes')));
    const day = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    await aRow.locator('.a-panel input[type=date]').fill(day(new Date(Date.now() + 98 * 3600 * 1000)));
    await aRow.locator('.a-panel .due-edit button').click();
    await S.waitForSelector('.hw-card .asg-note.due');
    check('a moved deadline is told to the class: "the deadline moved", from the old date to the new one',
        /📅/.test(await S.textContent('.hw-card .asg-note.due')) && await S.locator('.hw-card .asg-note').count() === 2);
    const tmpFiles = fs.mkdtempSync(path.join(os.tmpdir(), 'asg-'));
    const dataFile = path.join(tmpFiles, 'tests-input.csv');
    const dataText = 'n,expected\n1,1\n5,120\n';
    fs.writeFileSync(dataFile, dataText);
    await aRow.locator('.a-panel input[type=file]').setInputFiles(dataFile);
    await S.waitForSelector('.hw-card .hw-files li');
    check('a file added after publishing is on the student\'s card, with its size', /tests-input\.csv/.test(await S.textContent('.hw-card .hw-files')));
    await L.waitForSelector('#a-list .a-files .a-file');
    const [got] = await Promise.all([S.waitForEvent('download'), S.click('.hw-card .hw-files button')]);
    check('the student downloads it whole, with its own name',
        got.suggestedFilename() === 'tests-input.csv' && fs.readFileSync(await got.path(), 'utf8') === dataText);
    await picture(L, '12c-lecturer-assignment-update');
    await picture(S, '12d-student-assignment-news', true);
    await aRow.locator('.a-files button.danger').click();          // asked first (the test answers "yes")
    await S.waitForFunction(() => !document.querySelector('.hw-card .hw-files'));
    check('the lecturer removes the file: it is gone from the student\'s card', true);
    await aRow.locator('.a-notes .asg-note:not(.due) .asg-note-actions button.danger').click();
    await S.waitForFunction(() => document.querySelectorAll('.hw-card .asg-note').length === 1);
    check('the lecturer deletes his note: only "the deadline moved" is left', await S.locator('.hw-card .asg-note.due').count() === 1);

    // ------------------------------------------------------------ 9. attendance changed in the sheet (decision 68)
    scene = 'attendance changed in the sheet';
    // a third student missed the code and asks to be marked; the lecturer answers from the sheet
    const S3 = await enter(ctx, site.url, students[2].email, errors);
    await S3.waitForSelector('#lesson-list details.lesson');
    const card3 = S3.locator('#lesson-list details.lesson').first();
    await card3.locator('summary.lesson-head').click();
    await card3.locator('.ask-box .ask-open').click();
    await card3.locator('.ask-box textarea').fill('I sat in the back row');
    await card3.locator('.ask-box .row button:not(.secondary)').click();
    await S3.waitForSelector('#lesson-list details.lesson[open] .ask-box .ask-state.waiting');
    await L.click('[data-tab="sheet"]');
    await L.waitForSelector('#sheet-table tbody .sheet-cell');
    const lessonCols = await L.$$eval('#sheet-table thead th.lesson', (h) => h.length);
    const perRow = await L.$$eval('#sheet-table tbody tr', (rows) => rows.map((r) => r.querySelectorAll('.sheet-cell').length));
    check('every lesson\'s cell of the sheet is a button, and the sheet says what a click does',
        lessonCols > 0 && perRow.length > 0 && perRow.every((n) => n === lessonCols) && await L.isVisible('#sheet-edit-hint'));
    const cellOf = (email) => '#sheet-table .sheet-cell[data-email="' + email + '"]';
    const cellLesson = await L.getAttribute(cellOf(students[2].email), 'data-sid');
    const registeredInLesson = async () => Number(await L.textContent('#sheet-table tfoot tr:first-child td[data-sid="' + cellLesson + '"]'));
    const sheetBefore = await registeredInLesson();
    check('on the screen the sheet starts with the name and the total, then the lessons (newest first); ID and e-mail last',
        await L.evaluate(() =>
        {
            const th = [...document.querySelectorAll('#sheet-table thead th')];
            const lessons = th.filter((x) => x.classList.contains('lesson'));
            return th.indexOf(lessons[0]) === 2 && th.length === lessons.length + 4;
        }));
    await L.fill('#sheet-find', students[2].email.slice(0, 6));
    check('the sheet\'s search keeps the matching student and hides the rest',
        await L.evaluate((e) => [...document.querySelectorAll('#sheet-table tbody tr')].filter((tr) => !tr.hidden).every((tr) => tr.dataset.find.includes(e.slice(0, 6)))
            && [...document.querySelectorAll('#sheet-table tbody tr')].some((tr) => tr.hidden), students[2].email));
    await L.fill('#sheet-find', '');
    await L.click(cellOf(students[2].email));
    await L.waitForSelector('dialog.choose[open]');
    check('a click asks "was he there?": what is so now ("not marked"), and two answers; "was not there" is the one of now',
        /לא סומן נוכח|Not marked present/.test(await L.textContent('dialog.choose .choose-text'))
        && await L.locator('dialog.choose .choose-option').count() === 2
        && await L.getAttribute('dialog.choose .choose-option[data-value="absent"]', 'aria-pressed') === 'true');
    await picture(L, '13-lecturer-sheet-change');
    await L.click('dialog.choose .choose-option[data-value="present"]');
    await L.waitForSelector(cellOf(students[2].email) + '[data-state="manual"]');
    check('"was there": his cell shows ✍️ (by hand), the lesson counts one more, and the cell keeps the keyboard\'s place',
        (await L.textContent(cellOf(students[2].email))).trim() === '✍️' && await registeredInLesson() === sheetBefore + 1
        && await L.evaluate((e) => document.activeElement && document.activeElement.dataset.email === e, students[2].email));
    await S3.waitForSelector('#lesson-list details.lesson[open] .ask-box .ask-state.ok');
    const toldS3 = await S3.waitForFunction(() => /סימן אותך נוכח|marked you present/.test((document.querySelector('#toast') || {}).textContent || ''),
        null, { timeout: 5000 }).then(() => true, () => false);
    check('his waiting "I was there" is answered by the same mark: his phone says yes, and tells him', await card3.locator('summary .badge.manual').count() === 1 && toldS3);
    await L.click(cellOf(students[0].email));
    await L.waitForSelector('dialog.choose[open]');
    check('for a student who scanned, the box says when, and that "was not there" deletes the registration',
        /סרק את הקוד|Scanned the code/.test(await L.textContent('dialog.choose .choose-text')));
    await L.keyboard.press('Escape');
    await L.waitForSelector('dialog.choose', { state: 'detached' });
    check('Esc closes the box and changes nothing', await L.getAttribute(cellOf(students[0].email), 'data-state') === 'present');
    await L.click(cellOf(students[0].email));
    await L.waitForSelector('dialog.choose[open]');
    await L.click('dialog.choose .choose-option[data-value="absent"]');
    await L.waitForSelector(cellOf(students[0].email) + '[data-state="absent"]');
    await S.waitForFunction(() => document.querySelector('#lesson-list details.lesson summary .badge.over') !== null);
    const toldS = await S.waitForFunction(() => /שלא נכחת|as not there/.test((document.querySelector('#toast') || {}).textContent || ''),
        null, { timeout: 5000 }).then(() => true, () => false);
    check('"was not there": his cell is empty, the lesson counts one less, and his own page says he was not there, and tells him',
        await registeredInLesson() === sheetBefore && toldS);
    await S3.close();

    // ------------------------------------------------------------ 10. the course's links and syllabus (decision 92)
    scene = 'the course\'s links and syllabus';
    await L.click('[data-tab="home"]');
    await L.click('#info-card > summary');
    await L.fill('#info-rows .info-row:first-child .info-label', 'הקלטות זום');
    await L.fill('#info-rows .info-row:first-child .info-url', 'https://ariel-ac-il.zoom.us/rec/share/all');
    await L.click('#info-add');
    await L.fill('#info-rows .info-row:nth-child(2) .info-url', 'not a link');
    await L.click('#info-save');
    await L.waitForSelector('#info-rows .info-row.bad');
    check('a row whose link is not one is marked, and nothing is saved', await L.locator('#info-rows .info-row.bad').count() === 1
        && await L.evaluate(() => document.activeElement.classList.contains('info-url')));
    await L.fill('#info-rows .info-row:nth-child(2) .info-url', 'lecturer@ariel.ac.il');
    await L.fill('#syl-url', 'https://moodle.ariel.ac.il/syllabus.pdf');
    await L.fill('#syl-text', 'שבוע 1: Git\nשבוע 2: מחלקות');
    await L.click('#info-save');
    await L.waitForFunction(() => document.querySelector('#info-status').textContent.startsWith('✓'));
    await L.locator('#info-card').scrollIntoViewIfNeeded();
    await picture(L, '19-lecturer-course-links');
    await S.click('#tabs button[data-tab="course"]');
    await S.waitForSelector('#course-info:not([hidden]) .info-link');
    const hrefs = await S.$$eval('#info-links .info-link', (a) => a.map((x) => x.getAttribute('href') + '|' + x.textContent));
    check('the student\'s course page has the links: the Zoom recordings by name, the e-mail as "e-mail the lecturer"',
        hrefs.length === 2 && hrefs[0].startsWith('https://ariel-ac-il.zoom.us/rec/share/all|') && hrefs[0].includes('הקלטות זום')
        && hrefs[1].startsWith('mailto:lecturer@ariel.ac.il|'));
    check('and the syllabus: its file and its text', await S.getAttribute('#syllabus-link', 'href') === 'https://moodle.ariel.ac.il/syllabus.pdf'
        && (await S.textContent('#syllabus-text')).includes('מחלקות'));
    await S.locator('#course-info').scrollIntoViewIfNeeded();
    await picture(S, '20-student-course-links');

    // ------------------------------------------------------------ 8. several courses (decision 64)
    scene = 'several courses';
    await L.click('[data-tab="home"]');
    check('the lecturer\'s page says which course it works in', await L.isVisible('#course-bar') && await L.inputValue('#course-pick') === 'main');
    await L.click('#course-new');
    await L.fill('#course-new-name', 'אלגברה ליניארית');
    await Promise.all([L.waitForNavigation(), L.click('#course-new-make')]);
    await L.waitForFunction(() => document.querySelector('#course-pick').value !== 'main' && document.querySelector('#course-pick').options.length === 2);
    check('a new course opens on its own, on its class list', await L.evaluate(() => document.querySelector('#tabs [aria-selected="true"]').dataset.tab) === 'roster');
    await L.click('[data-tab="home"]');
    check('the new course has no lessons of the first course', await L.isHidden('#past-box'));
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await S.waitForTimeout(1500);
    check('a student of the first course does not get the new course\'s lesson', await S.evaluate(() => document.querySelector('#lesson-dot').hidden));
    await L.click('#end-session');
    await L.waitForSelector('#close-view:not([hidden])');
    // the student joins the new course too (as if its class list had him): his home collects both courses
    // (Maor, 30 Nov 2026: a student in two courses was sent to the first one)
    const newCourse = await L.inputValue('#course-pick');
    await S.evaluate(([email, cid]) =>
    {
        const d = JSON.parse(localStorage.getItem('smartclass-demo-v1'));
        const me = d.roster[email] || Object.values(d.roster).find((r) => r.email === email);
        me.courses = (me.courses && me.courses.length > 0 ? me.courses : ['main']).concat([cid]);
        localStorage.setItem('smartclass-demo-v1', JSON.stringify(d));
    }, [students[0].email, newCourse]);
    await S.evaluate(() => sessionStorage.clear());        // he signs in again: his courses are read at sign-in
    await S.goto(site.url + '/index.html?demo=1');
    await S.waitForSelector('#demo-student option', { state: 'attached' });
    await S.selectOption('#demo-student', students[0].email);
    await S.click('#demo-student-go');
    await S.waitForURL(/student/);
    await S.click('#tabs button[data-tab="course"]');
    await S.waitForFunction(() => document.querySelectorAll('#course-chips .course-chip').length === 3, null, { timeout: 8000 }).catch(() => {});
    check('a student in two courses lands on "all my courses": a chip for all, one per course',
        await S.locator('#course-chips .course-chip').count() === 3
        && await S.evaluate(() => document.querySelector('#course-chips .course-chip.on') === document.querySelector('#course-chips .course-chip')));
    check('his home has the lessons of both courses, each with its course\'s name',
        await S.locator('#lesson-list .course-tag', { hasText: 'אלגברה ליניארית' }).count() === 1
        && await S.locator('#lesson-list details.lesson').count() > 1);
    check('"all my courses" is a home page: a card per course, each with its lessons and his attendance (Maor, 30 Nov 2026)',
        await S.locator('#my-course-cards:not([hidden]) .course-card').count() === 2
        && /אלגברה ליניארית/.test(await S.textContent('#my-course-cards')));
    await picture(S, '12c-student-my-courses');
    await S.locator('#my-course-cards .course-card', { hasText: 'אלגברה ליניארית' }).click();
    check('a course card opens that course alone, and the cards step aside', await S.locator('#lesson-list details.lesson').count() === 1
        && await S.isHidden('#my-course-cards') && await S.locator('#course-chips .course-chip.on', { hasText: 'אלגברה ליניארית' }).count() === 1);
    await S.click('#courses-menu-btn');
    await S.waitForSelector('#courses-sheet[open]');
    check('"My courses" in the bottom bar slides up a menu: home, and each course', await S.locator('#courses-sheet-list .course-chip').count() === 3);
    await picture(S, '12d-student-courses-sheet');
    await S.locator('#courses-sheet-list .course-chip').first().click();
    check('a choice in the menu closes it and opens that page', !(await S.evaluate(() => document.querySelector('#courses-sheet').open))
        && await S.isVisible('#my-course-cards') && await shownTab(S) === 'course');
    await S.locator('#course-chips .course-chip', { hasText: 'אלגברה ליניארית' }).click();
    check('a course chip shows that course alone', await S.locator('#lesson-list details.lesson').count() === 1
        && await S.locator('#lesson-list .course-tag').count() === 0);
    await Promise.all([L.waitForNavigation(), L.selectOption('#course-pick', 'main')]);
    await L.waitForSelector('#past-sessions .feed-card');
    check('back in the first course: only its own lesson is on the home page', await L.locator('#past-sessions .feed-card').count() === 1);
    await picture(L, '12-lecturer-course-bar');
    // my courses (decision 86, Maor, 30 Nov 2026): the home tab starts with a card per course, a card opens its page
    check('inside a course its page has the way back to all the courses', await L.isVisible('#back-courses') && await L.isHidden('#courses-home'));
    await L.click('#back-courses');
    await L.waitForSelector('#courses-home:not([hidden])');
    const algebra = L.locator('#course-cards .course-card', { hasText: 'אלגברה ליניארית' });
    check('"← All courses": a card per course, each with what matters in it, and the course of the page marked',
        await L.locator('#course-cards .course-card').count() === 2 && await L.isHidden('#no-session')
        && await L.locator('#course-cards .course-card.here').count() === 1 && await algebra.count() === 1
        && /👥/.test(await L.textContent('#course-cards .course-card.here')) && /📝/.test(await algebra.textContent()));
    check('the new course\'s card counts its one lesson; no lesson is open in it', /אחד|One/.test(await algebra.textContent())
        && await algebra.locator('.cc-live').count() === 0);
    await picture(L, '12b-my-courses');
    check('a course\'s card shows what is new in it: the question its lesson got (Maor, 30 Nov 2026)',
        await L.locator('#course-cards .course-card.here .cc-notes .note-chip.q').count() === 1);
    await L.reload();
    await L.waitForSelector('#courses-home:not([hidden])');
    check('the page opened again in this tab: still the cards, until a course is opened', await L.isHidden('#no-session'));
    await Promise.all([L.waitForNavigation(), algebra.click()]);
    await L.waitForSelector('#no-session:not([hidden])');
    check('a card opens that course\'s own page', await L.inputValue('#course-pick') !== 'main' && await L.isVisible('#back-courses')
        && await L.isHidden('#courses-home'));
    await Promise.all([L.waitForNavigation(), L.selectOption('#course-pick', 'main')]);
    await L.waitForSelector('#no-session:not([hidden])');

    // ------------------------------------------------------------ the end
    scene = 'the end';
    check('no page error and no browser pop-up', errors.length === 0);
    if (errors.length > 0)
    {
        console.log(errors.slice(0, 5).join('\n'));
    }
    await browser.close();
    site.close();
}

main().catch((e) =>
{
    results.push({ scene: scene, what: 'the run stopped', ok: false });
    console.log('  FAILED: ' + scene + ': ' + String(e && (e.stack || e.message)).split('\n').slice(0, 2).join(' | '));
}).finally(() =>
{
    const failed = results.filter((r) => !r.ok).length;
    for (const s of [...new Set(results.map((r) => r.scene))])
    {
        const part = results.filter((r) => r.scene === s);
        console.log((part.every((r) => r.ok) ? 'ok   ' : 'FAIL ') + s + ' (' + part.filter((r) => r.ok).length + '/' + part.length + ')');
    }
    console.log('# course-page checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
