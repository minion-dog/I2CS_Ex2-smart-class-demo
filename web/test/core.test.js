// Tests for the pure logic: class list, attendance sheet, QR payload, XLSX.
// Run: node --test web/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, rosterFromRows, normaliseEmail } from '../js/core/classlist.js';
import { encodePayload, decodePayload, newToken, newSessionId, isCurrentCode, CODE } from '../js/core/payload.js';
import { buildAttendanceSheet, commentsSheet, canCommentNow, lowAttendance, STATUS, CHECK, LOW } from '../js/core/sheet.js';
import { writeXlsx, readXlsx } from '../js/core/xlsx.js';

// ---------------------------------------------------------- class list
const MOODLE_CSV = '\ufeff"שם פרטי","שם משפחה","מספר זיהוי","דוא""ל",קבוצות  \n' +
    'גיא,אביב,111111111,Guy.Test@Gmail.com,3  \n' +
    '"דניאל שלמה",אהרן,222222222,dan@gmail.com,3  \n' +
    'בועז,"בן משה",333333333,lecturer@ariel.ac.il,  \n' +
    '\n';

test('TC-CL-1: CSV parser handles BOM, quotes, doubled quotes and trailing spaces', () =>
{
    const rows = parseCsv(MOODLE_CSV);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows[0], ['שם פרטי', 'שם משפחה', 'מספר זיהוי', 'דוא"ל', 'קבוצות']);
    assert.equal(rows[2][0], 'דניאל שלמה');
});

test('TC-CL-2: roster rows: lower-case emails, staff = no group', () =>
{
    const roster = rosterFromRows(parseCsv(MOODLE_CSV));
    assert.equal(roster.length, 3);
    assert.equal(roster[0].email, 'guy.test@gmail.com');
    assert.equal(roster[0].staff, false);
    assert.equal(roster[2].staff, true);
    assert.equal(roster[1].first, 'דניאל שלמה');
});

test('TC-CL-3: rows without an email are skipped, duplicates kept once', () =>
{
    const rows = [['a', 'b', 'c', 'd', 'e'], ['x', 'y', '1', '', '3'], ['p', 'q', '2', 'A@b.com', '3'], ['p', 'q', '2', 'a@B.com', '3']];
    const roster = rosterFromRows(rows);
    assert.equal(roster.length, 1);
    assert.equal(normaliseEmail('  A@B.Com '), 'a@b.com');
});

// ------------------------------------------------------------- payload
test('TC-PL-1: payload round trip, capitals/digits only (QR alphanumeric mode)', () =>
{
    const sid = newSessionId();
    const text = encodePayload(sid, 'TOK123');
    assert.match(text, /^[0-9A-Z/]+$/);
    assert.deepEqual(decodePayload(text), { sessionId: sid, token: 'TOK123' });
});

test('TC-PL-2: foreign QR codes are rejected', () =>
{
    assert.equal(decodePayload('https://example.com'), null);
    assert.equal(decodePayload('SC2/ONLYTWO'), null);
    assert.equal(decodePayload('SC2/A/B/C'), null);
    assert.deepEqual(decodePayload('SC2/smwltc5it/DEF'), { sessionId: 'smwltc5it', token: 'DEF' });  // a lecture from an older version
    assert.equal(decodePayload('SC2/a-b/DEF'), null);           // only letters and digits
    assert.equal(decodePayload('SC1|A|B'), null);              // the old format
});

test('TC-PL-3: tokens are random, 14 capitals/digits (70 bits); session ids 10', () =>
{
    const a = newToken();
    const b = newToken();
    assert.notEqual(a, b);
    assert.match(a, /^[0-9A-HJKMNP-TV-Z]{14}$/);
    assert.match(newSessionId(), /^[0-9A-HJKMNP-TV-Z]{10}$/);
    const seen = new Set();
    for (let i = 0; i < 2000; i++)
    {
        seen.add(newToken());
    }
    assert.equal(seen.size, 2000);
});

test('TC-PL-4: current and previous code are accepted, older are not', () =>
{
    const t0 = 1_000_000;
    assert.equal(isCurrentCode(t0, t0 + 5_000), true);
    assert.equal(isCurrentCode(t0, t0 + 2 * CODE.ROTATE_MS), true);           // the previous code still works
    assert.equal(isCurrentCode(t0, t0 + 2 * CODE.ROTATE_MS + CODE.NETWORK_SLACK_MS + 1), false);
    assert.equal(CODE.ROTATE_MS, 5_000);
});

// --------------------------------------------------------------- sheet
test('TC-SH-5: under the students, each lecture shows registered, people in the photo, and a mismatch mark', () =>
{
    const roster = Array.from({ length: 40 }, (_, i) => ({ email: 's' + i + '@x', first: 'S' + i, last: '', id: String(i), staff: false }));
    const marks = (n) => Object.fromEntries(roster.slice(0, n).map((r, i) => [r.email, { status: i === 0 ? STATUS.MANUAL : STATUS.PRESENT }]));
    const sessions = [
        { id: 'a', title: 'A', startedAt: 1, headcount: { count: 32 } },      // 38 registered, 32 in the photo
        { id: 'b', title: 'B', startedAt: 2, headcount: { count: 38 } },      // 38 and 38
        { id: 'c', title: 'C', startedAt: 3, headcount: null },               // no photo was taken
        { id: 'd', title: 'D', startedAt: 4, headcount: { count: 40 } }       // more people than scans: not suspicious
    ];
    const sheet = buildAttendanceSheet(roster, sessions, { a: marks(38), b: marks(38), c: marks(5), d: marks(30) });
    assert.equal(sheet.rows.length, 40, 'the students\' rows are unchanged');
    assert.deepEqual(sheet.summary, [
        ['', '', '', CHECK.REGISTERED, 38, 38, 5, 30, ''],
        ['', '', '', CHECK.IN_PHOTO, 32, 38, '', 40, ''],
        ['', '', '', CHECK.RESULT, CHECK.MISMATCH, CHECK.OK, '', CHECK.OK, '']
    ]);
    assert.ok(sheet.summary.every((r) => r.length === sheet.header.length), 'aligned with the columns');
});

test('TC-SH-6: "needs attention" lists the students under 70% of the lessons, fewest first, from the fourth lesson on', () =>
{
    const roster = [
        { email: 'a@x', first: 'Dana', last: 'Levi', id: '1', staff: false },
        { email: 'b@x', first: 'Avi', last: 'Cohen', id: '2', staff: false },
        { email: 'c@x', first: 'Noa', last: '', id: '3', staff: false },
        { email: 't@x', first: 'Teacher', last: '', id: '', staff: true }
    ];
    const lesson = (id, t) => ({ id: id, title: id, startedAt: t, headcount: null });
    const came = (...emails) => Object.fromEntries(emails.map((e) => [e, { status: STATUS.PRESENT }]));
    // two or three lessons: nobody is listed yet, even a student who missed them all
    const two = buildAttendanceSheet(roster, [lesson('a', 1), lesson('b', 2)], { a: came('a@x'), b: came('a@x') });
    assert.deepEqual(lowAttendance(two), []);
    const three = buildAttendanceSheet(roster, [lesson('a', 1), lesson('b', 2), lesson('c', 3)], { a: came('a@x'), b: came('a@x'), c: came('a@x') });
    assert.deepEqual(lowAttendance(three), []);
    // four lessons: Dana 4 of 4, Avi 2 of 4 (one by hand), Noa 0 of 4; 70% of 4 is 2.8
    const att = { a: came('a@x', 'b@x'), b: came('a@x'), c: came('a@x'), d: { ...came('a@x'), 'b@x': { status: STATUS.MANUAL } } };
    const four = buildAttendanceSheet(roster, [lesson('a', 1), lesson('b', 2), lesson('c', 3), lesson('d', 4)], att);
    assert.deepEqual(lowAttendance(four), [{ name: 'Noa', attended: 0, of: 4 }, { name: 'Avi Cohen', attended: 2, of: 4 }]);
    assert.equal(LOW.SHARE, 0.7);
});

test('TC-SH-3: the lesson\'s comments as a sheet: oldest first, anonymous has no name, the lecturer is marked', () =>
{
    const words = { time: 'time', from: 'from', visibility: 'who sees', text: 'comment', anonymous: 'anonymous', lecturer: 'lecturer' };
    const sheet = commentsSheet([
        { createdAt: 300, visibility: 'public', fromLecturer: true, authorName: 'Dr X', text: 'good question' },
        { createdAt: 100, visibility: 'private', authorName: 'Dana', text: 'I understood nothing' },
        { createdAt: 200, visibility: 'public', text: 'slower please' }
    ], words, (ms) => 't' + ms);
    assert.deepEqual(sheet.header, ['time', 'from', 'who sees', 'comment']);
    assert.deepEqual(sheet.rows, [
        ['t100', 'Dana', 'private', 'I understood nothing'],
        ['t200', 'anonymous', 'public', 'slower please'],
        ['t300', 'lecturer', 'public', 'good question']
    ]);
    assert.deepEqual(commentsSheet([], words, String).rows, []);
});

test('TC-SH-4: live comments can be switched off for a lesson; after the lesson everyone can write', () =>
{
    assert.equal(canCommentNow({ endedAt: null }), true, 'default: live');
    assert.equal(canCommentNow({ endedAt: null, commentsLive: true }), true);
    assert.equal(canCommentNow({ endedAt: null, commentsLive: false }), false, 'the lecturer asked for "after class only"');
    assert.equal(canCommentNow({ endedAt: 5, commentsLive: false }), true, 'the lesson ended');
    assert.equal(canCommentNow(null), false);
});

test('TC-SH-1: attendance sheet has one row per student and one column per session', () =>
{
    const roster = [
        { email: 'a@x.com', first: 'א', last: 'א', id: '1', staff: false },
        { email: 'b@x.com', first: 'ב', last: 'ב', id: '2', staff: false },
        { email: 't@x.com', first: 'מ', last: 'מ', id: '3', staff: true }
    ];
    const sessions = [{ id: 's1', title: 'שיעור 1', startedAt: 1 }, { id: 's2', title: 'שיעור 2', startedAt: 2 }];
    const attendance = { s1: { 'a@x.com': { status: STATUS.PRESENT } }, s2: { 'a@x.com': { status: STATUS.MANUAL }, 'b@x.com': { status: STATUS.MANUAL } } };
    const sheet = buildAttendanceSheet(roster, sessions, attendance);
    assert.deepEqual(sheet.header.slice(-3), ['שיעור 1', 'שיעור 2', 'סה"כ']);
    assert.equal(sheet.rows.length, 2);
    assert.deepEqual(sheet.rows[0].slice(-3), ['V', 'M', 2]);
    assert.deepEqual(sheet.rows[1].slice(-3), ['', 'M', 1]);
});

test('TC-SH-2: sessions are ordered by start time', () =>
{
    const sheet = buildAttendanceSheet([], [{ id: 'b', title: 'B', startedAt: 9 }, { id: 'a', title: 'A', startedAt: 3 }], {});
    assert.deepEqual(sheet.header.slice(-3, -1), ['A', 'B']);
});

// ---------------------------------------------------------------- xlsx
test('TC-XL-1: XLSX round trip keeps Hebrew text and numbers', async () =>
{
    const rows = [['שם', 'ציון'], ['מאור', 95], ['נועם', 100]];
    const bytes = writeXlsx('נוכחות', rows);
    assert.equal(bytes[0], 0x50);   // "PK", a zip file
    assert.equal(bytes[1], 0x4B);
    const back = await readXlsx(bytes);
    assert.deepEqual(back, [['שם', 'ציון'], ['מאור', '95'], ['נועם', '100']]);
});

test('TC-XL-2: numeric XML entities (decimal and hex) are decoded', async () =>
{
    const { zipForTest } = await import('./zip-helper.js');
    const xml = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&#1489;&#x05D5;&#1506;&#1494;</t></is></c>' +
        '<c r="C1"><v>7</v></c></row></sheetData></worksheet>';
    const back = await readXlsx(zipForTest('xl/worksheets/sheet1.xml', xml));
    assert.deepEqual(back, [['בועז', '', '7']]);
});

