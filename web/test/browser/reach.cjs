// =====================================================================
//  reach.cjs - on a phone-size screen every control can be reached
// =====================================================================
// The bug of 29 Nov 2026: on a phone the "remove" button of a row in the attendance list
// stood outside the screen, to the side. Nothing was wrong in the code, and no test of
// ours looked at where a button IS. This one does: on two phone widths it walks through
// the pages (sign-in, the lecturer's lesson with a full class, the photo, a question, the
// tabs, the student's pages) and, for every control that is shown, checks that
//   - it is inside the screen (not pushed out sideways),
//   - a tap in its middle reaches it (nothing covers it),
//   - a button is at least 30 px high.
// What is folded in a closed "details", and the page behind a full-screen question, are
// not shown and are not checked.
//
// Run:  npm run test:reach      (needs Playwright once: npm i --no-save playwright)

const { chromium } = require('playwright');
const { answerQuestions } = require('./answer.cjs');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.resolve(__dirname, '..', '..');
const WIDTHS = [360, 390];             // a small phone and a common one
const HEIGHT = 760;
const TOAST_MS = 3400;                 // a short message at the bottom covers a strip until it leaves
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

const results = [];
let scene = '';

/**
 * Records one check.
 * @param {string} what - the promise that was checked
 * @param {boolean} ok - true when it holds
 */
function check(what, ok)
{
    results.push({ scene: scene, what: what, ok: ok });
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
 * Checks every control that the page shows now.
 * @param {import('playwright').Page} page - the page
 * @param {string} where - the state of the page, for the report
 * @returns {Promise<void>}
 */
async function reach(page, where)
{
    const bad = await page.evaluate(async () =>
    {
        const out = [];
        const stage = [...document.querySelectorAll('#quiz-stage, #quiz-play')].find((x) => !x.hidden && x.getBoundingClientRect().height >= innerHeight * 0.8);
        // an open pop-up (the class photo) covers the page: only what is in it can be reached
        const modal = [...document.querySelectorAll('dialog[open]')].pop() || null;
        for (const el of document.querySelectorAll('button, a[href], input, select, textarea, summary'))
        {
            if (el.offsetParent === null || el.disabled || el.type === 'hidden' || el.closest('[hidden]'))
            {
                continue;
            }
            // folded away: inside a closed <details>, other than the line that opens it (a
            // <details> inside a closed one is folded away with its own line)
            let folded = el.closest('details:not([open])');
            if (folded && el.tagName === 'SUMMARY' && el.parentElement === folded)
            {
                folded = folded.parentElement ? folded.parentElement.closest('details:not([open])') : null;
            }
            if (folded || (stage && !stage.contains(el)) || (modal && !modal.contains(el)))
            {
                continue;              // folded away, or behind a full-screen question or a pop-up
            }
            if (el.type === 'file' && getComputedStyle(el).opacity === '0')
            {
                continue;              // a file field under its own button
            }
            // Bring it into view up and down only. A control that needs a sideways scroll to be
            // seen is the bug we look for, so every box is put back where it stood sideways.
            const sideways = [];
            for (let box = el.parentElement; box !== null; box = box.parentElement)
            {
                sideways.push([box, box.scrollLeft]);
            }
            el.scrollIntoView({ block: 'center', inline: 'nearest' });
            for (const [box, left] of sideways)
            {
                box.scrollLeft = left;
            }
            await new Promise((r) => requestAnimationFrame(r));
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2)
            {
                continue;
            }
            const name = (el.id ? '#' + el.id : el.tagName.toLowerCase()) + ' "' + (el.textContent || el.placeholder || el.value || '').trim().slice(0, 20) + '"';
            // inside the screen, and inside every box that cuts what sticks out of it
            let cutLeft = 0;
            let cutRight = innerWidth;
            for (const [box] of sideways)
            {
                if (getComputedStyle(box).overflowX !== 'visible')
                {
                    const edge = box.getBoundingClientRect();
                    cutLeft = Math.max(cutLeft, edge.left);
                    cutRight = Math.min(cutRight, edge.right);
                }
            }
            if (r.left < cutLeft - 1 || r.right > cutRight + 1)
            {
                out.push(name + ' is not whole on the screen (a sideways scroll is needed to see it)');
                continue;
            }
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            const label = el.labels ? [...el.labels].some((l) => l.contains(hit)) : false;
            if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !label)
            {
                out.push(name + ' is covered by ' + (hit.id ? '#' + hit.id : hit.tagName.toLowerCase()));
            }
            if (el.tagName === 'BUTTON' && r.height < 30)
            {
                out.push(name + ' is only ' + Math.round(r.height) + ' px high');
            }
        }
        window.scrollTo(0, 0);
        return [...new Set(out)];
    });
    check(where + (bad.length > 0 ? ': ' + bad.join('; ') : ''), bad.length === 0);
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

/**
 * Walks through the pages on one screen width.
 * @param {import('playwright').Browser} browser - the browser
 * @param {string} base - the site's address
 * @param {number} width - the screen's width in px
 * @param {string[]} errors - page errors are added here
 */
async function walk(browser, base, width, errors)
{
    scene = 'a screen ' + width + ' px wide';
    const ctx = await browser.newContext({ viewport: { width: width, height: HEIGHT }, hasTouch: true, isMobile: true });
    await answerQuestions(ctx);
    // nothing leaves the test: outside hosts are cut, and the private key file is never read
    await ctx.route(/jsdelivr|storage\.googleapis|generativelanguage/, (r) => r.abort());
    await ctx.route('**/js/ai-key.local.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const GEMINI_KEY = '';" }));
    const L = await ctx.newPage();
    L.on('pageerror', (e) => errors.push('lecturer: ' + e.message));
    L.on('dialog', (d) => d.accept());
    await L.goto(base + 'index.html?demo=1');
    await L.waitForSelector('#demo-student option', { state: 'attached' });
    await reach(L, 'the sign-in page');
    await L.tap('#demo-lecturer');
    await L.waitForURL(/lecturer/);
    await L.waitForTimeout(600);
    await reach(L, 'the lecturer, before a lesson');
    await L.tap('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await openAttendance(L);
    await L.tap('#demo-class');
    await L.waitForFunction(() => document.querySelector('#n-present').textContent === '43/44');
    await L.waitForTimeout(TOAST_MS);
    await reach(L, 'the lecturer, a lesson with 43 registered (each row has its "remove")');
    await L.tap('#manual-open');
    await L.waitForTimeout(300);
    await reach(L, 'the lecturer, the "add by hand" list open');
    await L.tap('#manual-open');
    await L.tap('#act-photo');                     // the class photo is a pop-up (29 Nov 2026)
    await L.waitForSelector('#photo-dialog[open]');
    await reach(L, 'the lecturer, the class photo pop-up');
    await L.tap('#demo-photo');
    await L.waitForFunction(() => document.querySelector('#face-count').textContent === '43');
    await reach(L, 'the lecturer, checking the class photo before saving');
    await L.tap('#face-save');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    await L.waitForTimeout(2600 + TOAST_MS);       // the sample students mark themselves, the messages leave
    await reach(L, 'the lecturer, the photo saved and marked');
    await L.tap('#act-photo');
    await L.waitForSelector('#photo-dialog[open] #face-live:not([hidden])');
    await reach(L, 'the lecturer, who marked which face, in the pop-up');
    await L.tap('#photo-close');
    await L.waitForFunction(() => !document.querySelector('#photo-dialog').open);
    await L.tap('#quiz-presets button');
    await L.waitForSelector('#quiz-stage:not([hidden])');
    await L.waitForTimeout(1200);
    await reach(L, 'the lecturer, a question on the whole screen');
    await L.evaluate(() => document.querySelector('#quiz-stage .qz-close').click());
    for (const tab of ['sheet', 'roster', 'assignments'])
    {
        await L.evaluate((name) => document.querySelector('#tabs [data-tab="' + name + '"]').click(), tab);
        await L.waitForTimeout(500);
        await reach(L, 'the lecturer, the tab "' + tab + '"');
    }
    const S = await ctx.newPage();
    S.on('pageerror', (e) => errors.push('student: ' + e.message));
    S.on('dialog', (d) => d.accept());
    await S.goto(base + 'index.html?demo=1');
    await S.waitForSelector('#demo-student option', { state: 'attached' });
    await S.selectOption('#demo-student', 'ziv@demo');             // the student whom the sample class leaves out
    await S.tap('#demo-student-go');
    await S.waitForURL(/student/);
    await S.waitForSelector('#demo-join:not([hidden])');
    await S.waitForTimeout(600);
    await reach(S, 'the student, a lesson is open and he is not registered');
    await S.tap('#demo-join');
    await S.waitForSelector('#face-step:not([hidden])');
    await S.waitForTimeout(TOAST_MS);
    await reach(S, 'the student, marking himself in the class photo');
    await S.evaluate(() => document.querySelector('#tabs [data-tab="course"]').click());
    await S.waitForTimeout(500);
    await reach(S, 'the student, his course page');
    await S.evaluate(() => document.querySelector('#lesson-list details.lesson summary.lesson-head').click());
    await S.evaluate(() => document.querySelectorAll('#lesson-list details.lesson .lesson-more').forEach((d) => { d.open = true; }));
    await S.waitForTimeout(500);
    await reach(S, 'the student, a lesson opened on his course page');
    await ctx.close();
}

/** Both widths, then the report. */
async function main()
{
    const site = await serve();
    const browser = await chromium.launch();
    const errors = [];
    try
    {
        for (const width of WIDTHS)
        {
            await walk(browser, site.url, width, errors);
        }
        scene = 'all pages';
        check('no page raised an error' + (errors.length > 0 ? ': ' + errors.slice(0, 3).join('; ') : ''), errors.length === 0);
    }
    finally
    {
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
    const scenes = [...new Set(results.map((r) => r.scene))];
    for (const s of scenes)
    {
        const mine = results.filter((r) => r.scene === s);
        console.log((mine.every((r) => r.ok) ? 'ok   ' : 'FAIL ') + s + ' (' + mine.filter((r) => r.ok).length + '/' + mine.length + ')');
    }
    console.log('# reach checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
