// =====================================================================
//  update.cjs - a browser that holds yesterday's site gets today's
// =====================================================================
// The bug of 29 Nov 2026: right after we published a new version, a browser that still
// held files of the old one (GitHub says "keep each file for 10 minutes") mixed old files
// with new ones, and the buttons of the pages stopped working. Every other test of ours
// starts with a clean browser, so none of them saw it.
//
// Here one browser profile visits version A of the site, the server switches to version B,
// and the visitor refreshes the page. The page must work with no other action from him.
//
// How the two versions are made: the site is copied twice into a temporary folder. In
// copy A the "start lesson" button has another id, in its page and in its script. So A's
// page with B's script (or the other way round) stops with an error, exactly like two real
// versions that do not fit each other. The server answers like GitHub Pages: https,
// "Cache-Control: max-age=600" and an ETag.
// The browser TRUSTS the test server's certificate (by its key), as it trusts GitHub's:
// Chrome keeps no file in its cache from a site whose certificate has an error, and then
// the old files are not there to be mixed (found 29 Nov 2026: on GitHub's computers the
// mix never happened, and this test's own check below failed).
//
// Three visitors:
//   1. no service worker   (the worker of the version before never installed: its list named a missing file)
//   2. yesterday's worker  (it trusted the browser's own cache, and it waited for every tab to close)
//   3. today's worker      (it asks the server about every file on every load)
// Even today's worker cannot stop the first refresh of an open tab from mixing: the browser
// reuses scripts that it still holds in memory before it asks any worker. So what we promise,
// and check for all three, is that the page loads itself again once and then works.
//
// Run:  npm run test:update      (needs Playwright once: npm i --no-save playwright)

const { chromium } = require('playwright');
const { answerQuestions } = require('./answer.cjs');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const CERT = path.join(ROOT, 'server', 'demo-cert.pem');
const KEEP_SECONDS = 600;              // what GitHub Pages tells a browser
const SETTLE_MS = 30000;               // the page must be right again within this time, by itself
const POLL_MS = 400;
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
 * Copies a folder with everything in it, except the private key file.
 * @param {string} from - folder
 * @param {string} to - new folder
 */
function copyFolder(from, to)
{
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from, { withFileTypes: true }))
    {
        if (f.name === 'ai-key.local.js' || f.name === 'test' || f.name === 'node_modules')
        {
            continue;
        }
        if (f.isDirectory())
        {
            copyFolder(path.join(from, f.name), path.join(to, f.name));
        }
        else
        {
            fs.copyFileSync(path.join(from, f.name), path.join(to, f.name));
        }
    }
}

/**
 * Changes a file of a copy: every old text must be found, or the test would test nothing.
 * @param {string} file - the file
 * @param {Array<[string, string]>} pairs - [old text, new text]
 */
function change(file, pairs)
{
    let text = fs.readFileSync(file, 'utf8');
    for (const [from, to] of pairs)
    {
        if (!text.includes(from))
        {
            throw new Error('the copy could not be changed: "' + from.slice(0, 40) + '" is not in ' + path.basename(file));
        }
        text = text.split(from).join(to);
    }
    fs.writeFileSync(file, text);
}

/**
 * Makes "yesterday's version" (A) for one kind of visitor. Version B is the site as it is.
 * @param {string} dir - where to make it
 * @param {number} visitor - 1, 2 or 3 (see the top of the file)
 */
function makeYesterday(dir, visitor)
{
    copyFolder(WEB, dir);
    // the two versions do not fit each other: the same button, another id
    change(path.join(dir, 'lecturer.html'), [['id="start-session"', 'id="begin-lesson"']]);
    change(path.join(dir, 'js', 'ui', 'lecturer.js'), [["'start-session'", "'begin-lesson'"]]);
    change(path.join(dir, 'sw.js'), [[/const CACHE = '[^']+'/.exec(fs.readFileSync(path.join(dir, 'sw.js'), 'utf8'))[0], "const CACHE = 'smartclass-yesterday'"]]);
    if (visitor === 3)
    {
        return;
    }
    // before 29 Nov: no update.js; the page registered the worker itself, or (visitor 1) nothing did
    for (const page of ['index.html', 'lecturer.html', 'student.html'])
    {
        change(path.join(dir, page), [['    <script src="js/update.js"></script>\n', '']]);
    }
    change(path.join(dir, 'js', 'ui', 'page.js'), [['if (!window.scUpdate)', visitor === 2 ? "if ('serviceWorker' in navigator)" : 'if (false)'],
        ["script.src = 'js/update.js';", "script.src = 'js/none.js';" + (visitor === 2 ? " navigator.serviceWorker.register('sw.js').catch(() => {});" : '')]]);
    // (the sign-in page's script gives update.js to an old page too, since 29 Nov; yesterday's did not)
    change(path.join(dir, 'js', 'ui', 'login.js'), [['if (!window.scUpdate)', 'if (false)']]);
    if (visitor === 2)
    {
        change(path.join(dir, 'sw.js'), [['    self.skipWaiting();\n', ''], ["FILES.map((f) => new Request(f, { cache: 'reload' }))", 'FILES'],
            ['\n        .then(() => self.clients.claim())', ''], ["fetch(ev.request, { cache: 'no-cache' })", 'fetch(ev.request)']]);
    }
}

/**
 * Serves a folder like GitHub Pages does; the folder can be switched while it runs.
 * @param {{root: string}} site - what is served now
 * @returns {Promise<{url: string, close: function():void}>} the address
 */
function serve(site)
{
    const options = { key: fs.readFileSync(path.join(ROOT, 'server', 'demo-key.pem')), cert: fs.readFileSync(CERT) };
    const server = https.createServer(options, (req, res) =>
    {
        let rel = decodeURIComponent(req.url.split('?')[0]);
        if (rel.endsWith('/'))
        {
            rel += 'index.html';
        }
        const file = path.join(site.root, rel);
        if (!file.startsWith(site.root) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
        {
            res.writeHead(404, { 'Cache-Control': 'max-age=' + KEEP_SECONDS });
            res.end('not found');
            return;
        }
        const body = fs.readFileSync(file);
        const tag = '"' + path.basename(site.root) + '-' + body.length + '-' + require('crypto').createHash('md5').update(body).digest('hex').slice(0, 12) + '"';
        const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=' + KEEP_SECONDS, 'ETag': tag };
        if (req.headers['if-none-match'] === tag)
        {
            res.writeHead(304, headers);
            res.end();
            return;
        }
        res.writeHead(200, headers);
        res.end(body);
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () =>
        resolve({ url: 'https://127.0.0.1:' + server.address().port + '/', close: () => server.close() })));
}

/**
 * The fingerprint of the test certificate's key, in the form Chrome's
 * --ignore-certificate-errors-spki-list wants: the browser then trusts this one server
 * fully (and keeps its files in the cache), and no other.
 * @returns {string} base64 of the SHA-256 of the certificate's public key (SPKI)
 */
function trustedKey()
{
    const crypto = require('crypto');
    const spki = new crypto.X509Certificate(fs.readFileSync(CERT)).publicKey.export({ type: 'spki', format: 'der' });
    return crypto.createHash('sha256').update(spki).digest('base64');
}

/**
 * Waits until the lecturer's page of version B shows the open lesson, however many times
 * the page loads itself again on the way, and until version B's service worker has taken
 * over (it then loads an open page once more: the test must not press a button just
 * before that reload; found 29 Nov 2026 on GitHub, where the take-over came a second later).
 * @param {import('playwright').Page} page - the visitor's tab
 * @returns {Promise<boolean>} true when it got there in time
 */
async function settles(page)
{
    const until = Date.now() + SETTLE_MS;
    let good = 0;
    while (Date.now() < until && good < 3)
    {
        try
        {
            // version B's page (its own id), drawn by a script that runs: the lesson and the "end" button;
            // and yesterday's service worker is gone (B's worker deletes its store when it takes over)
            const ok = await page.evaluate(async () => document.getElementById('start-session') !== null
                && !document.getElementById('live').hidden && !document.getElementById('end-session').hidden
                && document.getElementById('n-present').textContent !== ''
                && !(await caches.keys()).includes('smartclass-yesterday'));
            good = ok ? good + 1 : 0;
        }
        catch (e)
        {
            good = 0;                  // the page is loading again
        }
        await new Promise((r) => setTimeout(r, POLL_MS));
    }
    return good >= 3;
}

/**
 * One visitor: uses version A, the site is updated to B, he refreshes.
 * @param {number} visitor - 1, 2 or 3
 * @param {string} name - for the report
 * @returns {Promise<{mixed: boolean}>} whether a script error was seen during the update
 */
async function visit(visitor, name)
{
    scene = name;
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'smartclass-update-'));
    const yesterday = path.join(work, 'yesterday');
    const today = path.join(work, 'today');
    makeYesterday(yesterday, visitor);
    copyFolder(WEB, today);
    const site = { root: yesterday };
    const server = await serve(site);
    // one profile on the disk, the browser's own cache switched on (no request is intercepted),
    // and the test server's certificate trusted like a real one, so the cache keeps its files
    const ctx = await chromium.launchPersistentContext(path.join(work, 'profile'),
        { args: ['--ignore-certificate-errors-spki-list=' + trustedKey()], viewport: { width: 1280, height: 900 } });
    await answerQuestions(ctx);
    const errors = [];
    try
    {
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('dialog', (d) => d.accept().catch(() => {}));
        // the demo door: the update's mechanics are the same in every mode, and the real
        // mode needs Google's servers, which a test must not depend on
        await page.goto(server.url + 'index.html?demo=1');
        await page.waitForSelector('#demo-login:not([hidden])');
        await page.click('#demo-lecturer');
        await page.waitForURL(/lecturer/);
        await page.click('#begin-lesson');
        await page.waitForSelector('#live:not([hidden])');
        if (visitor !== 1)
        {
            // the worker first copies every file of the site (about 100): on a slow GitHub machine this took over 20 s once (30 Nov)
            // a second visit: the worker of version A is in charge of the page
            await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => Boolean(r && r.active)), null, { timeout: 60000 });
            await page.reload();
            await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 60000 });
            await page.waitForSelector('#live:not([hidden])');
        }
        // ---------------------------------------- the site is updated; the visitor refreshes
        site.root = today;
        errors.length = 0;
        await page.reload().catch(() => {});
        const settled = await settles(page);
        let works = false;
        if (settled)
        {
            // the buttons of the new version work: end the lesson, back to the list, start another
            await page.click('#end-session');
            await page.waitForSelector('#close-view:not([hidden])', { timeout: 8000 });
            await page.click('#close-view');
            await page.waitForSelector('#no-session:not([hidden])', { timeout: 8000 });
            await page.fill('#session-title', 'After the update');
            await page.click('#start-session');
            await page.waitForSelector('#live:not([hidden])', { timeout: 8000 });
            works = (await page.textContent('#hero-title')).includes('After the update');
        }
        check('after the update the page works again by itself: the open lesson is shown, and "end", "start" work', settled && works);
        return { mixed: errors.length > 0 };
    }
    finally
    {
        await ctx.close();
        server.close();
        fs.rmSync(work, { recursive: true, force: true });
    }
}

/** The three visitors, then the report. */
async function main()
{
    const first = await visit(1, 'a visitor with no service worker');
    const second = await visit(2, "a visitor with yesterday's service worker");
    await visit(3, "a visitor with today's service worker");
    scene = 'the test itself';
    check('the mixed page really happened on the way (a script stopped with an error), so the test tests something'
        + (first.mixed && second.mixed ? '' : ' [mixed: no worker ' + first.mixed + ', yesterday\'s worker ' + second.mixed + ']'),
        first.mixed && second.mixed);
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
    console.log('# update checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
