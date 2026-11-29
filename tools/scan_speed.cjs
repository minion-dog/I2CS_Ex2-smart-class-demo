// =====================================================================
//  scan_speed.cjs - how long a slow phone needs to read the code
// =====================================================================
// The scanner of the site (web/js/ui/scanner.js) films a moving picture of the board
// (the real flicker code, drawn by web/js/ui/qr-display.js) in Chromium with a slowed-down
// processor, like a mid-range phone (6 x slower by default), and the time until it reads the
// code is measured. Two ways: with the scanner's second thread (as on the phones), and with
// the work on the page's own thread (old browsers).
//
// Chromium slows only the page's thread (Emulation.setCPUThrottlingRate), but a phone's
// cores are all slow. So the second thread is slowed too: after each frame it waits
// (rate - 1) times as long as the frame took (the same as Chromium does to the page).
// --fast-worker leaves the second thread at full speed; --worker-rate gives it its own
// slow-down. Here the page's thread also draws the board, which a phone does not do, so
// with both threads slowed the page sends fewer frames than a phone would: --rate 1
// --worker-rate 6 is the phone whose page keeps up with the camera and whose second
// thread does the heavy work slowly.
//
// Why: the second thread made reading fast on 25 Nov (4.8 s -> 2.2 s on a 6 x slower
// processor). On 29 Nov the scanner learned to read the gentle yellow code with a second
// picture (blue), which costs work on every frame; Maor felt the scanner was slower. This
// measures it, and compares with another version of the site (a folder with its web/ files).
//
//   node tools/scan_speed.cjs                       this version, black and gentle, 5 runs each
//   node tools/scan_speed.cjs --other <web folder>  the same for another version, side by side
//                                                   (--other may be given more than once)
//   node tools/scan_speed.cjs --rate 4 --runs 8     another slow-down, more runs
//   node tools/scan_speed.cjs --fast-worker         the second thread not slowed
//   node tools/scan_speed.cjs --rate 1 --worker-rate 6   only the second thread slowed
//
// Needs Playwright (see web/test/browser/lesson.cjs).

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const GIVE_UP_MS = 20000;

/**
 * What is added to the end of the scanner's second thread (js/ui/scan-worker.js): after each
 * frame the thread waits (rate - 1) times as long as the frame took, like a slower processor.
 * @param {number} rate - how much slower
 * @returns {string} code
 */
function slowDown(rate)
{
    return '\n// added by tools/scan_speed.cjs: this thread is as slow as the page\'s thread\n' +
        '{\n' +
        '    const handle = self.onmessage;\n' +
        '    self.onmessage = (e) =>\n' +
        '    {\n' +
        '        const t0 = performance.now();\n' +
        '        handle(e);\n' +
        '        const until = performance.now() + (performance.now() - t0) * ' + (rate - 1) + ';\n' +
        '        while (performance.now() < until)\n' +
        '        {\n' +
        '            // a slower processor\n' +
        '        }\n' +
        '    };\n' +
        '}\n';
}

/**
 * Serves a folder over http on a free port. Nothing is cached, so every case gets the files as
 * they are served now.
 * @param {string} dir - the web folder
 * @param {number} workerRate - how much slower the second thread is (1 = full speed)
 * @returns {Promise<{url:string, close:function}>} the address
 */
function serve(dir, workerRate)
{
    const server = http.createServer((req, res) =>
    {
        const name = decodeURIComponent(req.url.split('?')[0]);
        const file = path.join(dir, name === '/' ? 'index.html' : name);
        if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
        {
            res.writeHead(404);
            res.end();
            return;
        }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        if (name.endsWith('/js/ui/scan-worker.js') && workerRate > 1)
        {
            res.end(fs.readFileSync(file, 'utf8') + slowDown(workerRate));
            return;
        }
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () =>
        resolve({ url: 'http://127.0.0.1:' + server.address().port, close: () => server.close() })));
}

/**
 * One scan: the board shows a fresh code; the scanner films it until it reads it.
 * @param {object} page - a page of the site
 * @param {boolean} gentle - the gentle colours (the lecturer's switch)
 * @param {boolean} worker - the scanner's second thread (false = the page's own thread)
 * @returns {Promise<number|null>} seconds until read, or null
 */
function scanOnce(page, gentle, worker)
{
    return page.evaluate(async ([isGentle, useWorker, giveUp]) =>
    {
        const load = (src) => new Promise((ok) =>
        {
            const s = document.createElement('script');
            s.src = src;
            s.onload = ok;
            document.head.append(s);
        });
        if (!globalThis.qrcode)
        {
            await load('vendor/qrcode.js');
        }
        if (!globalThis.jsQR)
        {
            await load('vendor/jsQR.js');
        }
        const { NoisyQrDisplay } = await import('./js/ui/qr-display.js');
        const { AveragingScanner } = await import('./js/ui/scanner.js');
        const code = document.createElement('canvas');
        code.width = 300;
        code.height = 300;
        const qr = new NoisyQrDisplay(code, globalThis.qrcode);
        if (typeof qr.setGentle !== 'function')
        {
            if (isGentle)
            {
                return -1;                            // this version has no gentle colours
            }
        }
        else
        {
            qr.setGentle(isGentle);
        }
        qr.setText('SC2/K7Q2M9X4TB/' + Math.random().toString(36).slice(2, 12).toUpperCase());
        qr.start();
        // a room in which the board is 300 px of a 1280 x 720 picture (a phone a few rows back)
        const room = document.createElement('canvas');
        room.width = 1280;
        room.height = 720;
        const g = room.getContext('2d');
        let filming = true;
        const draw = () =>
        {
            if (!filming)
            {
                return;
            }
            g.fillStyle = '#d8d4cc';
            g.fillRect(0, 0, 1280, 720);
            g.drawImage(code, 490, 210, 300, 300);
            requestAnimationFrame(draw);
        };
        draw();
        navigator.mediaDevices.getUserMedia = async () => room.captureStream(30);
        const realWorker = window.Worker;
        if (!useWorker)
        {
            window.Worker = function NoWorker()
            {
                throw new Error('no second thread');
            };
        }
        const video = document.createElement('video');
        video.muted = true;
        document.body.append(video);
        const seconds = await new Promise((done) =>
        {
            let scanner = null;
            const t0 = performance.now();
            const finish = (value) =>
            {
                filming = false;
                qr.stop();
                if (scanner)
                {
                    scanner.stop();
                }
                video.remove();
                done(value);
            };
            const timer = setTimeout(() => finish(null), giveUp);
            scanner = new AveragingScanner(video, () =>
            {
                clearTimeout(timer);
                finish((performance.now() - t0) / 1000);
            }, null, () => {});
            scanner.start();
        });
        window.Worker = realWorker;
        return seconds;
    }, [gentle, worker, GIVE_UP_MS]);
}

/**
 * Runs the cases on one version of the site.
 * @param {string} dir - its web folder
 * @param {number} rate - how much slower the processor is
 * @param {number} runs - scans per case
 * @param {number} workerRate - how much slower the second thread is
 * @returns {Promise<object>} case name -> seconds per run
 */
async function measure(dir, rate, runs, workerRate)
{
    const site = await serve(dir, workerRate);
    const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
    const out = {};
    try
    {
        for (const [name, gentle, worker] of [['black, second thread', false, true], ['black, page thread', false, false],
            ['gentle, second thread', true, true], ['gentle, page thread', true, false]])
        {
            const context = await browser.newContext({ viewport: { width: 800, height: 600 }, serviceWorkers: 'block' });
            const page = await context.newPage();
            await page.goto(site.url + '/index.html');
            if (rate > 1)
            {
                const cdp = await page.context().newCDPSession(page);
                await cdp.send('Emulation.setCPUThrottlingRate', { rate: rate });
            }
            out[name] = [];
            for (let k = 0; k < runs; k++)
            {
                out[name].push(await scanOnce(page, gentle, worker));
            }
            await context.close();
        }
    }
    finally
    {
        await browser.close();
        site.close();
    }
    return out;
}

/**
 * A line of the table: runs read, the median, the slowest.
 * @param {(number|null)[]} times - seconds per run
 * @returns {string} text
 */
function line(times)
{
    if (times.every((t) => t === -1))
    {
        return 'not in this version';
    }
    const read = times.filter((t) => t !== null).sort((a, b) => a - b);
    if (read.length === 0)
    {
        return '0/' + times.length;
    }
    return read.length + '/' + times.length + ' · median ' + read[Math.floor(read.length / 2)].toFixed(1) + ' s · slowest ' + read[read.length - 1].toFixed(1) + ' s';
}

(async () =>
{
    const args = process.argv.slice(2);
    const opt = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
    const rate = Number(opt('--rate', 6));
    const runs = Number(opt('--runs', 5));
    const workerRate = args.includes('--fast-worker') ? 1 : Number(opt('--worker-rate', rate));
    const versions = [['this version', path.join(ROOT, 'web')]];
    args.forEach((a, i) =>
    {
        if (a === '--other')
        {
            const dir = path.resolve(args[i + 1]);
            // a folder called web is named after the folder that holds it (versions/v25nov/web -> v25nov)
            versions.push([path.basename(dir) === 'web' ? path.basename(path.dirname(dir)) : path.basename(dir), dir]);
        }
    });
    const results = [];
    for (const [label, dir] of versions)
    {
        results.push([label, await measure(dir, rate, runs, workerRate)]);
    }
    console.log('The page\'s thread ' + rate + ' x slower, the second thread ' + workerRate + ' x slower, ' + runs +
        ' scans a case (seconds until the code is read; given up after ' + GIVE_UP_MS / 1000 + ' s)');
    for (const name of Object.keys(results[0][1]))
    {
        console.log('  ' + name);
        for (const [label, r] of results)
        {
            console.log('    ' + label.padEnd(16) + line(r[name]));
        }
    }
})();
