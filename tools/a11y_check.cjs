// =====================================================================
//  a11y_check.cjs - an accessibility check of the screens (axe-core)
// =====================================================================
// Runs the real pages in demo mode and lets axe-core (the open-source checker that browsers'
// own tools use) test each screen against the WCAG 2.0, 2.1 and 2.2 rules of levels A and AA
// that a program can check: contrast, names of buttons and fields, roles, the language of
// the page, and more. Thirteen screens: the sign-in page on a phone; the lecturer's new lesson,
// a lesson with its join code, taking attendance (the photo as step 1), a live lesson with a
// full class, the class photo, the
// sheet, the class list and the assignments; the student's lesson before and after the scan,
// "You are registered" and his home page. Each in the light and in the dark look.
// The mouse stays where the last click left it, as a person's does (that is how the check
// found dark writing on dark violet under the mouse, 30 Nov 2026).
//
// What a program cannot check (is the order of reading sensible, does a sentence say what
// it should) is left to people: the manual's pictures and our use of the pages.
//
// Run:  npm i --no-save playwright axe-core@4.10.2   (once)
//       node tools/a11y_check.cjs                    (exit code 0 = no violation)

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg', '.png': 'image/png', '.vtt': 'text/vtt', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const SETTLE_MS = 700;          // a card fades in, a tab's colour changes: the check waits for them
let checked = 0;                // screens checked so far

let AXE;
try
{
    AXE = require.resolve('axe-core/axe.min.js');
}
catch (e)
{
    console.error('axe-core is missing: npm i --no-save axe-core@4.10.2');
    process.exit(2);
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
 * Lets axe-core check the screen as it is now.
 * @param {object} page - the page
 * @param {string} name - the screen, for the report
 * @param {object[]} found - the violations found so far (added to)
 * @returns {Promise<void>}
 */
async function check(page, name, found)
{
    await page.waitForTimeout(SETTLE_MS);
    await page.addScriptTag({ path: AXE });
    checked++;
    const violations = await page.evaluate(async (rules) =>
    {
        const result = await window.axe.run(document, { runOnly: { type: 'tag', values: rules } });
        return result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help,
            where: v.nodes.slice(0, 5).map((n) => n.target.join(' ') + '  ' + (n.failureSummary || '').split('\n').slice(1, 2).join(' ')) }));
    }, RULES);
    console.log((violations.length === 0 ? 'ok   ' : 'FAIL ') + name + (violations.length ? ': ' + violations.map((v) => v.id).join(', ') : ''));
    for (const v of violations)
    {
        found.push({ screen: name, ...v });
        for (const w of v.where)
        {
            console.log('       ' + v.help + ' - ' + w);
        }
    }
}

/**
 * Goes through the thirteen screens in one look.
 * @param {object} browser - Chromium
 * @param {string} base - the site's address
 * @param {'light'|'dark'} look - the phone's light or dark setting (the site follows it)
 * @param {object[]} found - the violations found so far
 * @returns {Promise<void>}
 */
async function screens(browser, base, look, found)
{
    const ctx = await browser.newContext({ viewport: DESKTOP, colorScheme: look });
    const tag = ' (' + look + ')';
    const signIn = await ctx.newPage();
    await signIn.setViewportSize(PHONE);
    await signIn.goto(base + '/index.html?demo=1');
    await signIn.waitForSelector('#demo-student option', { state: 'attached' });
    await check(signIn, 'sign-in, phone' + tag, found);
    await signIn.close();

    const L = await ctx.newPage();
    L.on('dialog', (d) => d.accept());
    await L.goto(base + '/index.html?demo=1');
    await L.click('#demo-lecturer');
    await L.waitForURL(/lecturer/);
    await check(L, 'lecturer: a new lesson' + tag, found);
    await L.fill('#session-title', 'Lesson 1');
    await L.click('#start-session');
    await L.waitForSelector('#live:not([hidden])');
    await check(L, 'lecturer: a lesson with its join code' + tag, found);
    await L.click('#att-open');
    await L.waitForSelector('#photo-dialog[open]');
    await check(L, 'lecturer: taking attendance, step 1 (the class photo)' + tag, found);
    await L.click('#att-skip');
    await L.waitForFunction(() => !document.querySelector('#qr').hidden && !document.querySelector('#photo-dialog').open);
    await L.evaluate(() => document.getElementById('demo-class').click());
    await L.waitForFunction(() => document.querySelector('#n-present').textContent.startsWith('43/'));
    await check(L, 'lecturer: a live lesson, full class' + tag, found);
    await L.click('#act-photo');
    await L.waitForSelector('#photo-dialog[open]');
    await check(L, 'lecturer: the class photo' + tag, found);
    await L.click('#photo-close');
    for (const tab of ['sheet', 'roster', 'assignments'])
    {
        await L.click('[data-tab="' + tab + '"]');
        await check(L, 'lecturer: tab ' + tab + tag, found);
    }

    const S = await ctx.newPage();
    await S.setViewportSize(PHONE);
    S.on('dialog', (d) => d.accept());
    await S.goto(base + '/index.html?demo=1');
    await S.waitForSelector('#demo-student option', { state: 'attached' });
    await S.selectOption('#demo-student', 'dana@demo');
    await S.click('#demo-student-go');
    await S.waitForURL(/student/);
    await check(S, 'student: the lesson now, to scan' + tag, found);
    await S.waitForSelector('#demo-join:not([hidden])');
    await S.click('#demo-join');
    await S.waitForSelector('#reg-done[open]');
    await check(S, 'student: "You are registered" pop-up' + tag, found);
    await S.click('#reg-done-go');
    await S.waitForFunction(() => document.querySelector('#me-ticket').dataset.state === 'in');
    await check(S, 'student: course page, registered' + tag, found);
    await S.click('#tabs button[data-tab="scan"]');
    await check(S, 'student: the lesson now, registered' + tag, found);
    await ctx.close();
}

/**
 * The whole run: both looks; prints every violation and returns 0 when there is none.
 * @returns {Promise<number>} the exit code
 */
async function main()
{
    const site = await serve();
    const browser = await chromium.launch();
    const found = [];
    try
    {
        for (const look of ['light', 'dark'])
        {
            await screens(browser, site.url, look, found);
        }
    }
    finally
    {
        await browser.close();
        site.close();
    }
    const version = JSON.parse(fs.readFileSync(path.join(path.dirname(AXE), 'package.json'), 'utf8')).version;
    console.log('# accessibility (axe-core ' + version + ', WCAG 2.0-2.2 A and AA): screens ' + checked + ' · violations ' + found.length);
    return found.length === 0 ? 0 : 1;
}

main().then((code) => process.exit(code)).catch((e) =>
{
    console.error(e);
    process.exit(1);
});
