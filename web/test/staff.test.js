// Tests of the lecturers list, the phone's own number and the sign-in messages
// (web/js/core/staff.js, web/js/core/signin.js): pure logic, no Firebase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAFF, cleanEmail, lecturerRows, phoneId, phoneState, splitName, rosterEntry, joinStep } from '../js/core/staff.js';
import { authErrorKey, inAppBrowser, cameraPath } from '../js/core/signin.js';
import { keysOf } from '../js/ui/i18n.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A pretend localStorage. */
function storage(start)
{
    const map = new Map(Object.entries(start || {}));
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map: map };
}

/** A pretend crypto.getRandomValues that counts up, so a test knows the number. */
function counting(from)
{
    let n = from;
    return (bytes) =>
    {
        for (let i = 0; i < bytes.length; i++)
        {
            bytes[i] = n++ % 256;
        }
    };
}

test('TC-STF-1: an e-mail that somebody typed is cleaned; what is not an e-mail is refused', () =>
{
    assert.equal(cleanEmail('  Dana.Levi@Gmail.com '), 'dana.levi@gmail.com');
    assert.equal(cleanEmail('noam@campus.ac.il'), 'noam@campus.ac.il', 'any Google account, not only gmail.com');
    for (const bad of ['', 'dana', 'dana@', '@gmail.com', 'dana@gmail', 'da na@gmail.com', 'a@b@c.com', 'staff/x@y.com', null, undefined])
    {
        assert.equal(cleanEmail(bad), '', String(bad));
    }
    assert.equal(cleanEmail('a'.repeat(STAFF.EMAIL_MAX) + '@x.com'), '', 'too long');
});

test('TC-STF-2: the e-mails the page accepts are e-mails the security rules accept (the same shape)', () =>
{
    // the rule: id.matches('^[^@/ ]+@[^@/ ]+[.][^@/ ]+$') && id == id.lower()
    const rules = readFileSync(join(ROOT, 'firestore.rules'), 'utf8');
    const shape = /id\.matches\('(\^\[\^@\/ \]\+@\[\^@\/ \]\+\[\.\]\[\^@\/ \]\+\$)'\)/.exec(rules);
    assert.ok(shape, 'the rule for a lecturer\'s document is where this test expects it');
    const rule = new RegExp(shape[1]);
    for (const typed of ['Dana.Levi@Gmail.com', 'x@y.z', 'a.b-c_d+tag@sub.domain.co.il', 'dana@gmail', 'da na@gmail.com', 'a/b@c.d', 'a\tb@c.d'])
    {
        const clean = cleanEmail(typed);
        if (clean !== '')
        {
            assert.ok(rule.test(clean) && clean === clean.toLowerCase(), typed);
        }
    }
});

test('TC-STF-3: the lecturers list: me first, my account once, only others\' e-mails can be removed', () =>
{
    const me = { uid: 'UID1', email: 'maor@gmail.com' };
    const rows = lecturerRows([
        { id: 'zed@gmail.com', addedBy: 'maor@gmail.com', addedAt: 2000 },
        { id: 'UID1' },                                  // me, made by hand in the console
        { id: 'UID7' },                                  // another account made by hand: no e-mail is known
        { id: 'noam@gmail.com', addedBy: 'maor@gmail.com', addedAt: 1000 }
    ], me);
    assert.deepEqual(rows.map((r) => r.email || r.id), ['maor@gmail.com', 'noam@gmail.com', 'UID7', 'zed@gmail.com']);
    assert.deepEqual(rows.map((r) => r.me), [true, false, false, false]);
    assert.deepEqual(rows.map((r) => r.canRemove), [false, true, false, true], 'never myself, never a document made by hand');
    assert.equal(rows[1].addedAt, 1000);

    // my account has both documents: it is shown once, and still cannot be removed
    const both = lecturerRows([{ id: 'UID1' }, { id: 'maor@gmail.com', addedBy: 'noam@gmail.com', addedAt: 5 }], me);
    assert.equal(both.length, 1);
    assert.deepEqual([both[0].email, both[0].me, both[0].canRemove], ['maor@gmail.com', true, false]);
    assert.deepEqual(lecturerRows([], me), []);
});

test('TC-STF-4: a phone gets its own number once and keeps it', () =>
{
    const phone = storage();
    const first = phoneId(phone, counting(0));
    assert.match(first, /^[0-9a-f]{32}$/);
    assert.equal(first, '000102030405060708090a0b0c0d0e0f');
    assert.equal(phoneId(phone, counting(100)), first, 'the second visit reads the kept number');
    assert.equal(phone.map.get(STAFF.PHONE_KEY), first);
    // another phone gets another number; a broken value is replaced
    assert.notEqual(phoneId(storage(), counting(50)), first);
    assert.match(phoneId(storage({ [STAFF.PHONE_KEY]: 'not-a-number' }), counting(7)), /^[0-9a-f]{32}$/);
});

test('TC-STF-5: a phone that cannot keep a number has no lock (and nothing breaks)', () =>
{
    assert.equal(phoneId(null, counting(0)), '');
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    assert.equal(phoneId(blocked, counting(0)), '');
    const forgets = { getItem: () => null, setItem: () => {} };            // a private window that keeps nothing
    assert.equal(phoneId(forgets, counting(0)), '');
});

test('TC-STF-6: one phone, one student: a scan is refused only when the server showed another student on this phone', () =>
{
    assert.equal(phoneState({ exists: false }, 'ME'), 'free');
    assert.equal(phoneState({ exists: true, uid: 'ME' }, 'ME'), 'mine');
    assert.equal(phoneState({ exists: true, uid: 'FRIEND' }, 'ME'), 'used');
    // no answer, a broken answer: the scan goes on (the lock must never block a student in the room)
    for (const noAnswer of [null, undefined, 'x', { exists: true }, { exists: true, uid: '' }, { exists: true, uid: 7 }])
    {
        assert.equal(phoneState(noAnswer, 'ME'), 'unknown', JSON.stringify(noAnswer));
    }
});

test('TC-STF-7: the real store refuses a scan for "used" only, and writes the lock only for "free"', () =>
{
    const src = readFileSync(join(ROOT, 'web', 'js', 'data', 'firebase-store.js'), 'utf8');
    assert.match(src, /if \(phone\.state === 'used'\)\s*\{\s*throw new Error\('phone-used'\);/);
    assert.match(src, /if \(phone\.state === 'free'\)/);
    assert.match(src, /\.catch\(\(\) => 'unknown'\)/, 'an error while asking is "unknown", never "used"');
    assert.equal((src.match(/'phone-used'/g) || []).length, 2, 'thrown in one place (and named in its comment)');
});

test('TC-SGN-1: every known sign-in failure has a sentence in both languages; an unknown one gets the general sentence', () =>
{
    const codes = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/popup-blocked', 'auth/network-request-failed',
        'auth/unauthorized-domain', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported',
        'auth/too-many-requests', 'auth/user-disabled'];
    const he = keysOf('he');
    const en = keysOf('en');
    for (const code of codes)
    {
        const key = authErrorKey(code);
        assert.notEqual(key, 'loginFailed', code);
        assert.ok(he.includes(key) && en.includes(key), code + ' -> ' + key);
    }
    assert.equal(authErrorKey('auth/popup-closed-by-user'), 'loginClosed');
    assert.equal(authErrorKey('auth/popup-blocked'), 'loginBlocked');
    assert.equal(authErrorKey('auth/something-new'), 'loginFailed');
    assert.equal(authErrorKey(undefined), 'loginFailed');
    assert.ok(he.includes('loginFailed') && en.includes('loginFailed'));
});

test('TC-SGN-2: a page inside another app\'s own browser is recognised; Chrome and Safari are not', () =>
{
    const inApp = [
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.24.89',
        'Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/466.0.0.47.106;]',
        'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0 Mobile Safari/537.36',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_34.1.0 BytedanceWebview/d8a21c6'
    ];
    const browsers = [
        'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        ''
    ];
    for (const ua of inApp)
    {
        assert.equal(inAppBrowser(ua), true, ua.slice(-60));
    }
    for (const ua of browsers)
    {
        assert.equal(inAppBrowser(ua), false, ua.slice(-60));
    }
});

test('TC-SGN-3: a phone that does not give its camera is told the way for its own kind only (decision 88)', () =>
{
    const android = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36';
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const chromeIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.6422.80 Mobile/15E148 Safari/604.1';
    const instagram = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.24.89';
    const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
    assert.equal(cameraPath(android), 'android');
    assert.equal(cameraPath(safari), 'ios');
    assert.equal(cameraPath(chromeIos), 'iosApp', 'Chrome on an iPhone: the iPhone\'s own Settings');
    assert.equal(cameraPath(instagram), 'app', 'another app\'s browser: open the site in Chrome or Safari');
    assert.equal(cameraPath(desktop), 'other');
    assert.equal(cameraPath(''), 'other');
});

test('TC-STF-8: a request to join: the name is split for the class list, and the sign-in page shows one step', () =>
{
    assert.deepEqual(splitName('  Dana   Levi '), { first: 'Dana', last: 'Levi' });
    assert.deepEqual(splitName('דנה בת שבע לוי'), { first: 'דנה', last: 'בת שבע לוי' });
    assert.deepEqual(splitName('Madonna'), { first: 'Madonna', last: '' });
    assert.deepEqual(splitName(''), { first: '', last: '' });
    assert.deepEqual(rosterEntry('Avi New', ' Avi.New@Gmail.com '),
        { first: 'Avi', last: 'New', id: '', email: 'avi.new@gmail.com', group: '', staff: false });
    assert.equal(rosterEntry('', 'noname@gmail.com').first, 'noname', 'no name from Google: the part before @');
    assert.equal(joinStep(null), 'ask');
    assert.equal(joinStep({ status: 'pending' }), 'waiting');
    assert.equal(joinStep({ status: 'ok' }), 'added');
    assert.equal(joinStep({ status: 'no' }), 'refused');
    assert.equal(joinStep({ status: 'strange' }), 'ask');
});
