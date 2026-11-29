// =====================================================================
//  test_report.cjs - one command runs every test suite and keeps a short report
// =====================================================================
// The lecturer's request (lectures of 28 Oct and 4 Nov 2026): "every commit runs the tests,
// measures the run time and prints a very short report; keep the old reports and compare".
//
//   npm run report               logic + local server + the four browser suites  (about 3 minutes)
//   npm run report -- --quick    logic + local server only                         (about 30 seconds)
//   npm run report -- --all      everything, and the planted bugs                  (about 5 minutes)
//   npm run report -- --ci       prints the report only (GitHub runs this on every push)
//
// What it writes: docs/test-reports/history.json (the numbers of every run) and
// docs/test-reports/README.md (the same as a table, newest first). Nothing else is changed.
// The exit code is 0 only when every suite that ran has no failure.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'test-reports');
const HISTORY = path.join(OUT_DIR, 'history.json');
const REPORT = path.join(OUT_DIR, 'README.md');

const KEEP_RUNS = 60;                  // rows kept in the table; older runs stay in git's history
const SLOWER_BY = 1.3;                 // a suite is called "slower" when its time grew by 30%...
const SLOWER_MIN_S = 3;                // ...and by at least this many seconds
const MAX_OUTPUT = 64 * 1024 * 1024;   // the most text read from one suite

const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const ALL = args.includes('--all');
const CI = args.includes('--ci');

/**
 * The first number after a word in a summary line such as "# pass 95" or "pass 60".
 * @param {string} text - a suite's output
 * @param {RegExp} pattern - with one group: the number
 * @returns {number} the number, or -1 when the line is missing
 */
function numberOf(text, pattern)
{
    const m = text.match(pattern);
    return m ? Number(m[1]) : -1;
}

/**
 * The lines of the output that name what failed.
 * @param {string} text - a suite's output
 * @param {RegExp} pattern - a global pattern with one group: the name
 * @returns {string[]} the names, each once
 */
function namesOf(text, pattern)
{
    const names = [];
    for (const m of text.matchAll(pattern))
    {
        const name = m[1].trim();
        if (!names.includes(name))
        {
            names.push(name);
        }
    }
    return names;
}

/** Python is "python3" on Linux and macOS and "python" on Windows. */
function python()
{
    for (const name of ['python3', 'python'])
    {
        if (spawnSync(name, ['--version'], { encoding: 'utf8' }).status === 0)
        {
            return name;
        }
    }
    return null;
}

/** True when the browser suites can run here. */
function hasPlaywright()
{
    try
    {
        require.resolve('playwright', { paths: [ROOT] });
        return true;
    }
    catch (e)
    {
        return false;
    }
}

const PY = python();
const NEED_PY = 'Python is not installed';
const NEED_PW = 'Playwright is not installed: npm i --no-save playwright && npx playwright install chromium';

// Every suite: how to run it, and how to read "how many passed" from what it prints.
const SUITES = [
    {
        key: 'logic', name: 'Logic', when: 'always',
        cmd: process.execPath, args: ['--test', '--test-reporter=tap', ...logicFiles()], cwd: ROOT,
        total: (o) => numberOf(o, /^# tests (\d+)/m), pass: (o) => numberOf(o, /^# pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*not ok \d+ - (.+)$/gm)
    },
    {
        key: 'server', name: 'Local server', when: 'always', missing: PY === null ? NEED_PY : null,
        cmd: PY, args: ['-m', 'unittest'], cwd: path.join(ROOT, 'server'),
        total: (o) => numberOf(o, /^Ran (\d+) tests?/m),
        pass: (o) => numberOf(o, /^Ran (\d+) tests?/m) - namesOf(o, /^(?:FAIL|ERROR): (.+)$/gm).length,
        failed: (o) => namesOf(o, /^(?:FAIL|ERROR): (.+)$/gm)
    },
    {
        // the real store (Firebase) through a whole lesson; with Google's emulator (GitHub) also the rules
        key: 'realstore', name: 'Real store', when: 'always',
        cmd: process.execPath, args: ['web/test/rules/real-store.mjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# real-store checks (\d+)/m), pass: (o) => numberOf(o, /^# real-store checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        key: 'browser', name: 'Browser lessons', when: 'full', missing: hasPlaywright() ? null : NEED_PW,
        cmd: process.execPath, args: ['web/test/browser/lesson.cjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# browser checks (\d+)/m), pass: (o) => numberOf(o, /^# browser checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        key: 'devices', name: 'Two devices', when: 'full',
        missing: !hasPlaywright() ? NEED_PW : (PY === null ? NEED_PY : null),
        cmd: process.execPath, args: ['web/test/browser/two-devices.cjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# two-device checks (\d+)/m), pass: (o) => numberOf(o, /^# two-device checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        // the live site's real mode (the real store) on several devices, Google replaced by stand-ins
        key: 'realmode', name: 'Real mode', when: 'full', missing: hasPlaywright() ? null : NEED_PW,
        cmd: process.execPath, args: ['web/test/browser/real-mode.cjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# real-mode checks (\d+)/m), pass: (o) => numberOf(o, /^# real-mode checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        // 29 Nov 2026: the class photo as a pop-up, the student's course page, the AI's review
        key: 'course', name: 'Course page', when: 'full', missing: hasPlaywright() ? null : NEED_PW,
        cmd: process.execPath, args: ['web/test/browser/course.cjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# course-page checks (\d+)/m), pass: (o) => numberOf(o, /^# course-page checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        key: 'reach', name: 'Phone screen', when: 'full', missing: hasPlaywright() ? null : NEED_PW,
        cmd: process.execPath, args: ['web/test/browser/reach.cjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# reach checks (\d+)/m), pass: (o) => numberOf(o, /^# reach checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        key: 'update', name: 'Update', when: 'full', missing: hasPlaywright() ? null : NEED_PW,
        cmd: process.execPath, args: ['web/test/browser/update.cjs'], cwd: ROOT,
        total: (o) => numberOf(o, /^# update checks (\d+)/m), pass: (o) => numberOf(o, /^# update checks \d+ · pass (\d+)/m),
        failed: (o) => namesOf(o, /^\s*FAILED: (.+)$/gm)
    },
    {
        key: 'planted', name: 'Planted bugs', when: 'all', missing: PY === null ? NEED_PY : null,
        cmd: PY, args: ['tools/planted_bugs.py'], cwd: ROOT,
        total: (o) => numberOf(o, /^# planted (\d+)/m), pass: (o) => numberOf(o, /^# planted \d+ · caught (\d+)/m),
        failed: (o) => namesOf(o, /^(?:NOT CAUGHT|NOT PLANTED)\s+(.+)$/gm)
    }
];

/** The logic test files (the shell does not expand "*.test.js" on Windows, so we list them). */
function logicFiles()
{
    const dir = path.join(ROOT, 'web', 'test');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join('web', 'test', f));
}

/**
 * Runs one suite and reads its result.
 * @param {object} suite - one of SUITES
 * @returns {{key:string, total:number, pass:number, seconds:number, failed:string[], warnings:number, note:string}} the result
 */
function run(suite)
{
    if (suite.missing)
    {
        return { key: suite.key, total: 0, pass: 0, seconds: 0, failed: [], warnings: 0, note: suite.missing };
    }
    const start = Date.now();
    const r = spawnSync(suite.cmd, suite.args, { cwd: suite.cwd, encoding: 'utf8', maxBuffer: MAX_OUTPUT });
    const seconds = (Date.now() - start) / 1000;
    const out = String(r.stdout || '') + '\n' + String(r.stderr || '');
    const total = suite.total(out);
    const pass = suite.pass(out);
    const failed = suite.failed(out);
    if (total < 0 || pass < 0)
    {
        // no summary line: the suite did not finish (a crash, a missing program)
        const why = (out.trim().split('\n').pop() || 'no output').slice(0, 160);
        return { key: suite.key, total: 0, pass: 0, seconds: seconds, failed: ['the suite did not finish: ' + why], warnings: 0, note: '' };
    }
    if (r.status !== 0 && failed.length === 0 && pass === total)
    {
        failed.push('the suite ended with an error code (' + r.status + ')');
    }
    // "no warnings left": a line of a tool that says Warning (not the name of a test)
    const warnings = out.split('\n').filter((l) => /\b\w*Warning\b/.test(l) && !/^\s*(ok|not ok|#)\b/.test(l)).length;
    return { key: suite.key, total: total, pass: pass, seconds: seconds, failed: failed, warnings: warnings, note: '' };
}

/**
 * Which code was tested: the last commit, and "+" when files changed after it.
 * @returns {string} for example "81f5b07" or "81f5b07+"
 */
function codeState()
{
    const git = (a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' });
    const head = git(['rev-parse', '--short', 'HEAD']);
    if (head.status !== 0)
    {
        return 'no git';
    }
    const changed = String(git(['status', '--porcelain', '--', '.', ':!docs/test-reports']).stdout || '').trim() !== '';
    return head.stdout.trim() + (changed ? '+' : '');
}

/**
 * A time for people: "4.2 s", "58 s", "4 min 38 s".
 * @param {number} s - seconds
 * @returns {string} text
 */
function timeText(s)
{
    if (s < 10)
    {
        return s.toFixed(1) + ' s';
    }
    if (s < 100)
    {
        return Math.round(s) + ' s';
    }
    return Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s';
}

/**
 * One cell of the table: "95/95 · 24 s", or "–" for a suite that was not part of the run.
 * @param {?object} r - the suite's result in a run
 * @returns {string} text
 */
function cell(r)
{
    if (!r)
    {
        return '–';
    }
    if (r.note)
    {
        return 'not run';
    }
    const mark = r.pass === r.total && r.failed.length === 0 ? '' : ' ✗';
    return (mark ? '**' : '') + r.pass + '/' + r.total + mark + (mark ? '**' : '') + ' · ' + timeText(r.seconds);
}

/**
 * What changed since the last run that had the same suite.
 * @param {object} now - this run
 * @param {object[]} before - earlier runs, newest first
 * @returns {string[]} short sentences; empty when nothing changed
 */
function changes(now, before)
{
    const lines = [];
    for (const r of now.suites)
    {
        if (r.note)
        {
            continue;
        }
        const name = SUITES.find((s) => s.key === r.key).name;
        const old = before.map((run) => run.suites.find((x) => x.key === r.key && !x.note)).find(Boolean);
        if (!old)
        {
            lines.push(name + ': first run.');
            continue;
        }
        if (r.total !== old.total)
        {
            lines.push(name + ': ' + old.total + ' → ' + r.total + ' checks.');
        }
        if (r.pass === r.total && old.pass !== old.total)
        {
            lines.push(name + ': all pass again (' + (old.total - old.pass) + ' failed before).');
        }
        if (r.pass !== r.total && old.pass === old.total)
        {
            lines.push(name + ': ' + (r.total - r.pass) + ' failed now; all passed before.');
        }
        if (r.seconds > old.seconds * SLOWER_BY && r.seconds - old.seconds > SLOWER_MIN_S)
        {
            lines.push(name + ': slower, ' + timeText(old.seconds) + ' → ' + timeText(r.seconds) + '.');
        }
    }
    return lines;
}

/**
 * The report as Markdown.
 * @param {object[]} runs - every kept run, newest first
 * @returns {string} the page
 */
function page(runs)
{
    const last = runs[0];
    const ok = last.suites.every((r) => r.note || (r.pass === r.total && r.failed.length === 0));
    const lines = [];
    lines.push('# Test reports');
    lines.push('');
    lines.push('Written by `npm run report` ([tools/test_report.cjs](../../tools/test_report.cjs)): it runs every test suite,');
    lines.push('measures the time, and adds one row here. GitHub runs the same command on every push');
    lines.push('([the workflow](../../.github/workflows/tests.yml)). What each suite proves: [testing strategy](../08_TESTING_STRATEGY.md).');
    lines.push('');
    lines.push('## Last run: ' + (ok ? 'everything passes' : 'SOMETHING FAILS'));
    lines.push('');
    lines.push('- **When:** ' + last.when + ' UTC · **code:** `' + last.code + '`' + (last.code.endsWith('+') ? ' (the commit, and changes not committed yet)' : ''));
    for (const r of last.suites)
    {
        const name = SUITES.find((s) => s.key === r.key).name;
        lines.push('- **' + name + ':** ' + (r.note ? 'not run (' + r.note + ')' : r.pass + ' of ' + r.total + ' in ' + timeText(r.seconds)));
    }
    lines.push('- **Warnings printed by the tools:** ' + last.warnings);
    const changed = changes(last, runs.slice(1));
    lines.push('- **Against the run before:** ' + (runs.length === 1 ? 'this is the first run.' : (changed.length === 0 ? 'no change.' : changed.join(' '))));
    const failed = last.suites.filter((r) => r.failed.length > 0);
    if (failed.length > 0)
    {
        lines.push('');
        lines.push('### What failed');
        lines.push('');
        for (const r of failed)
        {
            for (const f of r.failed)
            {
                lines.push('- ' + SUITES.find((s) => s.key === r.key).name + ': ' + f);
            }
        }
    }
    lines.push('');
    lines.push('## Every run (newest first)');
    lines.push('');
    lines.push('A cell is "passed/all · time". "–" means the suite was not part of that run (`--quick` runs two suites, `--all` adds the planted bugs).');
    lines.push('');
    lines.push('| When (UTC) | Code | ' + SUITES.map((s) => s.name).join(' | ') + ' | Warnings | All together |');
    lines.push('|---|---|' + SUITES.map(() => '---').join('|') + '|---|---|');
    for (const run of runs)
    {
        const cells = SUITES.map((s) => cell(run.suites.find((r) => r.key === s.key)));
        lines.push('| ' + run.when + ' | `' + run.code + '` | ' + cells.join(' | ') + ' | ' + run.warnings + ' | ' + timeText(run.seconds) + ' |');
    }
    lines.push('');
    return lines.join('\n');
}

/** Runs the suites, prints the short report, keeps it. */
function main()
{
    const chosen = SUITES.filter((s) => s.when === 'always' || (s.when === 'full' && !QUICK) || (s.when === 'all' && ALL));
    const start = Date.now();
    const results = [];
    for (const s of chosen)
    {
        process.stdout.write(s.name + ' ... ');
        const r = run(s);
        results.push(r);
        console.log(r.note ? 'not run (' + r.note + ')' : r.pass + ' of ' + r.total + ' in ' + timeText(r.seconds));
        for (const f of r.failed)
        {
            console.log('    FAILED: ' + f);
        }
    }
    const now = {
        when: new Date().toISOString().slice(0, 16).replace('T', ' '),
        code: codeState(),
        seconds: (Date.now() - start) / 1000,
        warnings: results.reduce((n, r) => n + r.warnings, 0),
        suites: results
    };
    let runs = [];
    if (fs.existsSync(HISTORY))
    {
        runs = JSON.parse(fs.readFileSync(HISTORY, 'utf8'));
    }
    const all = [now, ...runs].slice(0, KEEP_RUNS);
    const failed = results.some((r) => !r.note && (r.pass !== r.total || r.failed.length > 0));
    const notRun = results.filter((r) => r.note).length;
    const text = page(all);
    if (CI)
    {
        // on GitHub the report is shown on the page of the run; the repository is not changed
        if (process.env.GITHUB_STEP_SUMMARY)
        {
            // only the last run: the table of earlier runs is kept in the repository
            const lastRun = text.slice(text.indexOf('## Last run'), text.indexOf('## Every run'));
            fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '# SmartClass tests\n\n' + lastRun.replace('## Last run: ', '**') .replace('\n', '**\n'));
        }
    }
    else
    {
        fs.mkdirSync(OUT_DIR, { recursive: true });
        fs.writeFileSync(HISTORY, JSON.stringify(all, null, 1) + '\n');
        fs.writeFileSync(REPORT, text);
        console.log('The report: docs/test-reports/README.md');
    }
    const changed = changes(now, runs);
    console.log('# report · ' + (failed ? 'SOMETHING FAILS' : 'everything passes') + ' · warnings ' + now.warnings
        + ' · ' + timeText(now.seconds) + (notRun > 0 ? ' · ' + notRun + ' suite(s) not run' : '')
        + (changed.length > 0 ? ' · ' + changed.join(' ') : ''));
    // a suite that could not run is a failure on GitHub (there everything is installed), not on a PC
    process.exit(failed || (CI && notRun > 0) ? 1 : 0);
}

main();
