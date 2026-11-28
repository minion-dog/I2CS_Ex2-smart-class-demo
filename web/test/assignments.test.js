// Tests for homework rules (core/assignments.js). TC-HW-1..7. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    HW, STATUS, dueMs, dueFromInputs, dueInputs, lateBy, timeLeft, span, titleFromFile, splitParts, bytesToBase64, base64ToBytes,
    dayNumber, checksUsed, nextCounter, parseCheck, checkScore, notSubmitted, randomId
} from '../js/core/assignments.js';

const HOUR = 3600 * 1000;

test('TC-HW-1: the deadline: date + time from the form, end of day for old date-only assignments, none when empty', () =>
{
    const at = dueFromInputs('2026-11-30', '18:30');
    assert.equal(new Date(at).getHours(), 18);
    assert.deepEqual(dueInputs(at), { date: '2026-11-30', time: '18:30' });
    assert.equal(dueMs({ dueAt: at, due: '2020-01-01' }), at, 'dueAt wins');
    const old = dueMs({ due: '2026-11-30' });
    assert.deepEqual(dueInputs(old), { date: '2026-11-30', time: '23:59' });
    assert.equal(dueMs({ due: '' }), 0);
    assert.equal(dueMs({ due: '30/11/2026' }), 0, 'another format is "no deadline", never a wrong date');
    assert.equal(dueFromInputs('2026-11-30', ''), old);
    assert.deepEqual(dueInputs(0), { date: '', time: '' });
});

test('TC-HW-2: on time, late by how much, and moving the deadline changes it', () =>
{
    const a = { dueAt: 1000 * HOUR };
    assert.equal(lateBy(a, 999 * HOUR), 0);
    assert.equal(lateBy(a, 1000 * HOUR), 0, 'exactly at the deadline is on time');
    assert.equal(lateBy(a, 1003 * HOUR), 3 * HOUR);
    assert.equal(lateBy({ dueAt: 1005 * HOUR }, 1003 * HOUR), 0, 'the lecturer moved the deadline');
    assert.equal(lateBy({ due: '' }, 5), 0, 'no deadline: never late');
    assert.deepEqual(span(3 * HOUR), { n: 3, unit: 'hours' });
    assert.deepEqual(span(20 * 1000), { n: 1, unit: 'minutes' });
    assert.deepEqual(span(47 * HOUR), { n: 47, unit: 'hours' });
    assert.deepEqual(span(72 * HOUR), { n: 3, unit: 'days' });
});

test('TC-HW-3: time left: open, the last day, passed, or no deadline', () =>
{
    const a = { dueAt: 100 * HOUR };
    assert.deepEqual(timeLeft(a, 10 * HOUR), { state: 'open', ms: 90 * HOUR });
    assert.equal(timeLeft(a, 90 * HOUR).state, 'soon');
    assert.deepEqual(timeLeft(a, 101 * HOUR), { state: 'over', ms: HOUR });
    assert.equal(timeLeft({}, 5).state, 'none');
});

test('TC-HW-4: the PDF travels as text in pieces and comes back byte for byte', () =>
{
    const bytes = new Uint8Array(100000);
    for (let i = 0; i < bytes.length; i++)
    {
        bytes[i] = (i * 31 + 7) % 256;
    }
    const text = bytesToBase64(bytes);
    const parts = splitParts(text, 30000);
    assert.equal(parts.length, Math.ceil(text.length / 30000));
    assert.ok(parts.every((p) => p.length <= 30000));
    assert.deepEqual(base64ToBytes(parts.join('')), bytes);
    assert.deepEqual(splitParts('', 10), []);
    assert.ok(Math.ceil(HW.PDF_MAX_BYTES * 4 / 3 / HW.PART_CHARS) <= 12, 'the biggest PDF fits the server\'s 12 pieces');
    assert.equal(titleFromFile('Ex2_smart-class__v2.PDF'), 'Ex2 smart-class v2');
    assert.equal(titleFromFile('מטלה 3.pdf'), 'מטלה 3');
});

test('TC-HW-5: AI checks: a daily allowance per assignment, a new one the next day', () =>
{
    const now = 20000 * HW.DAY_MS + 5 * HOUR;
    let c = null;
    for (let n = 1; n <= HW.CHECKS_PER_DAY; n++)
    {
        assert.equal(checksUsed(c, now), n - 1);
        c = nextCounter(c, now, HW.CHECKS_PER_DAY);
        assert.deepEqual(c, { day: dayNumber(now), n: n });
    }
    assert.equal(nextCounter(c, now + HOUR, HW.CHECKS_PER_DAY), null, 'the limit holds for the rest of the day');
    assert.deepEqual(nextCounter(c, now + HW.DAY_MS, HW.CHECKS_PER_DAY), { day: dayNumber(now) + 1, n: 1 });
    assert.equal(checksUsed(c, now + HW.DAY_MS), 0);
    assert.equal(dayNumber(now), 20000);
});

test('TC-HW-6: the check\'s answer is read safely: fences, unknown marks, junk and oversize are handled', () =>
{
    const answer = '```json\n' + JSON.stringify({
        requirements: [
            { req: 'Attendance', status: 'met', where: 'Attendance.java' },
            { req: 'Polls', status: 'PARTLY', where: '' },
            { req: 'Summary', status: 'missing' },
            { req: 'Docs', status: 'great' },
            { req: '   ' },
            'A bare string'
        ],
        fix: ['Add the summary', '', 5, { not: 'text' }],
        quality: ['Good names'],
        class: 'Most of the class also has tests.',
        next: ['1', '2', '3', '4', '5', '6', '7'],
        summary: 'x'.repeat(HW.DIGEST_CHARS + 50),
        grade: 100
    }) + '\n```';
    const c = parseCheck(answer);
    assert.deepEqual(c.requirements.map((r) => r.status), [STATUS.MET, STATUS.PARTLY, STATUS.MISSING, STATUS.PARTLY, STATUS.PARTLY]);
    assert.equal(c.requirements[4].req, 'A bare string');
    assert.deepEqual(c.fix, ['Add the summary', '5']);
    assert.equal(c.compare, 'Most of the class also has tests.');
    assert.equal(c.next.length, 5);
    assert.equal(c.summary.length, HW.DIGEST_CHARS);
    assert.equal(c.grade, undefined, 'a grade from the model is dropped');
    assert.deepEqual(checkScore(c), { met: 1, partly: 3, missing: 1, total: 5 });
    assert.equal(parseCheck('I cannot help with that'), null);
    assert.equal(parseCheck('{ broken'), null);
    assert.equal(parseCheck('{"summary":"only this"}'), null, 'nothing to show = unreadable');
    assert.equal(parseCheck(''), null);
});

test('TC-HW-7: who did not submit yet (staff rows are not students); digest ids are random', () =>
{
    const roster = [{ email: 'a@x' }, { email: 'b@x' }, { email: 'ta@x', staff: true }];
    assert.deepEqual(notSubmitted(roster, [{ email: 'a@x' }]).map((r) => r.email), ['b@x']);
    assert.deepEqual(notSubmitted(roster, []).length, 2);
    const ids = new Set(Array.from({ length: 50 }, randomId));
    assert.equal(ids.size, 50);
    assert.ok([...ids].every((id) => /^[0-9a-f]{32}$/.test(id)), 'the shape the security rules expect');
});
