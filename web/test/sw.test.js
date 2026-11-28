// Tests of the offline list in the service worker (web/sw.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(WEB, 'sw.js'), 'utf8');
const listed = [...source.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

/**
 * Every file under a folder of the site.
 * @param {string} dir - folder inside web/
 * @returns {string[]} paths relative to web/
 */
function filesIn(dir)
{
    return readdirSync(join(WEB, dir), { withFileTypes: true }).flatMap((f) =>
        (f.isDirectory() ? filesIn(dir + '/' + f.name) : [dir + '/' + f.name]));
}

test('TC-SW-1: every file kept for offline use exists (one missing file would stop the whole install)', () =>
{
    assert.ok(listed.length > 50);
    assert.deepEqual(listed.filter((f) => !existsSync(join(WEB, f))), []);
    assert.equal(new Set(listed).size, listed.length, 'no file is listed twice');
});

test('TC-SW-2: every page, style and script of the site is kept for offline use; the private key file never is', () =>
{
    const own = filesIn('js').concat(filesIn('css')).filter((f) => f !== 'js/ai-key.local.js');
    assert.deepEqual(own.filter((f) => !listed.includes(f)), []);
    assert.ok(!listed.includes('js/ai-key.local.js'));
    for (const page of ['index.html', 'student.html', 'lecturer.html'])
    {
        assert.ok(listed.includes(page), page);
    }
});
