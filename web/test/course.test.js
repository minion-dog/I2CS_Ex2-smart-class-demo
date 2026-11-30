// Tests of the student's course page logic (web/js/core/course.js) and of the review prompt:
// pure logic, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSE, cleanCourseName, cleanRecordingUrl, cleanReview, lessonRows, attendanceTally, landingPage, stillToDo, takingAttendance, joinTimes } from '../js/core/course.js';
import { checkPrompt } from '../js/ai/prompts.js';

const H = 3600 * 1000;
const NOW = Date.UTC(2026, 10, 29, 10, 0, 0);

/**
 * A lesson.
 * @param {string} id - id
 * @param {number} hoursAgo - when it started
 * @param {boolean} ended - ended or still open
 * @param {object} [more] - other fields
 * @returns {object} the lesson
 */
function lesson(id, hoursAgo, ended, more)
{
    return Object.assign({ id: id, title: 'L ' + id, startedAt: NOW - hoursAgo * H, endedAt: ended ? NOW - (hoursAgo - 1.5) * H : null, summary: null }, more || {});
}

test('TC-CRS-1: the course\'s name is one clean line, at most ' + COURSE.NAME_MAX + ' letters', () =>
{
    assert.equal(cleanCourseName('  Intro to\n  Software   Engineering '), 'Intro to Software Engineering');
    assert.equal(cleanCourseName('מבוא להנדסת תוכנה'), 'מבוא להנדסת תוכנה');
    assert.equal(cleanCourseName('x'.repeat(300)).length, COURSE.NAME_MAX);
    assert.equal(cleanCourseName(null), '');
});

test('TC-CRS-2: a recording link is kept only when it is a web link; empty removes it', () =>
{
    assert.equal(cleanRecordingUrl(' https://ariel-ac-il.zoom.us/rec/share/abc '), 'https://ariel-ac-il.zoom.us/rec/share/abc');
    assert.equal(cleanRecordingUrl('http://youtu.be/x1'), 'http://youtu.be/x1');
    assert.equal(cleanRecordingUrl(''), '');
    assert.equal(cleanRecordingUrl(undefined), '');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x.y/z', 'www.youtube.com/x', 'https://a b.com', 'https://' + 'a'.repeat(COURSE.LINK_MAX)])
    {
        assert.equal(cleanRecordingUrl(bad), null, bad);
    }
});

test('TC-CRS-3: my attendance in every lesson, newest first; practice lessons are not lessons of the course', () =>
{
    const sessions = [lesson('a', 72, true), lesson('b', 48, true, { summary: 'S', recordingUrl: 'https://x.y/r' }), lesson('c', 24, true),
        lesson('d', 0.5, false), lesson('p', 0.2, false, { practice: true })];
    const mine = new Map([['a', { status: 'present' }], ['b', { status: 'manual' }], ['c', null], ['d', null]]);
    const rows = lessonRows(sessions, mine, NOW);
    assert.deepEqual(rows.map((r) => [r.id, r.state]), [['d', 'now'], ['c', 'absent'], ['b', 'manual'], ['a', 'present']]);
    assert.deepEqual(rows.find((r) => r.id === 'b'), { id: 'b', title: 'L b', startedAt: NOW - 48 * H, state: 'manual', summary: true, recording: true });
    assert.equal(rows.find((r) => r.id === 'a').recording, false);
    assert.deepEqual(attendanceTally(rows), { came: 2, counted: 3 }, 'the open lesson I did not scan yet is not missed');
    mine.set('d', { status: 'present', pending: true });
    assert.equal(lessonRows(sessions, mine, NOW)[0].state, 'pending', 'a scan that waits to be sent');
    assert.deepEqual(attendanceTally(lessonRows(sessions, mine, NOW)), { came: 3, counted: 4 });
});

test('TC-CRS-4: an ended lesson whose record did not arrive yet counts as absent; an unknown open one does not count', () =>
{
    const rows = lessonRows([lesson('x', 30, true), lesson('y', 0.3, false)], new Map(), NOW);
    assert.deepEqual(rows.map((r) => r.state), ['now', 'absent']);
    assert.deepEqual(attendanceTally(rows), { came: 0, counted: 1 });
    assert.deepEqual(lessonRows([], new Map(), NOW), []);
    const javascript = lessonRows([lesson('z', 5, true, { recordingUrl: 'javascript:alert(1)' })], new Map(), NOW);
    assert.equal(javascript[0].recording, false, 'a link that is not a web link is not shown as a recording');
});

test('TC-CRS-5: the page a student lands on: the lesson while it needs him, then the course page', () =>
{
    assert.equal(landingPage(true, 'scan'), 'lesson', 'not registered: scan first');
    assert.equal(landingPage(true, 'mark'), 'lesson', 'the class photo waits for him');
    for (const step of ['wait', 'done', 'asked', 'refused', 'told'])
    {
        assert.equal(landingPage(true, step), 'course', step);
    }
    assert.equal(landingPage(false, 'scan'), 'course', 'no lesson now');
});

test('TC-CRS-6: an assignment is to do until I submit it, or until its deadline passed', () =>
{
    assert.equal(stillToDo({ dueAt: NOW + H }, null, NOW), true);
    assert.equal(stillToDo({ dueAt: NOW + H }, { email: 'me' }, NOW), false);
    assert.equal(stillToDo({ dueAt: NOW - H }, null, NOW), false, 'too late: not counted as to do');
    assert.equal(stillToDo({ due: '', dueAt: 0 }, null, NOW), true, 'no deadline');
});

test('TC-CRS-7: a review is kept only with a known kind, a readable check and clean counts', () =>
{
    const check = { requirements: [{ req: 'README', status: 'met', where: 'README.md' }], fix: ['tests'], quality: [], compare: '', next: [], summary: 'x' };
    const r = cleanReview({ kind: 'submitted', check: check, removed: { ids: 2, emails: -1, phones: 1.5, names: '3', extra: 9 } });
    assert.deepEqual(r.removed, { ids: 2, emails: 0, phones: 0, names: 3 });
    assert.equal(r.kind, 'submitted');
    assert.equal(r.check.requirements[0].status, 'met');
    assert.equal(cleanReview({ kind: 'grade', check: check }), null);
    assert.equal(cleanReview({ kind: 'draft', check: {} }), null, 'an empty check');
    assert.equal(cleanReview(null), null);
});

test('TC-CRS-8: the AI is told whether it reviews a submission or a draft, and why some details are missing', () =>
{
    const submitted = checkPrompt('Ex2', 'reqs', 'code [ID]', [], 'he', 'submitted')[0].content;
    const draft = checkPrompt('Ex2', 'reqs', 'code', [], 'he')[0].content;
    assert.match(submitted, /just SUBMITTED/);
    assert.match(draft, /BEFORE they submit/);
    assert.match(submitted, /\[ID\][\s\S]*do not count their absence/);
});

test('TC-CRS-9: a lesson takes attendance only while the lecturer has it open, and never after it ended', () =>
{
    assert.equal(takingAttendance({ endedAt: null, attendanceOpen: true }), true);
    assert.equal(takingAttendance({ endedAt: null, attendanceOpen: false }), false, 'closed again');
    assert.equal(takingAttendance({ endedAt: null }), false, 'a lesson starts with its join code only');
    assert.equal(takingAttendance({ endedAt: 5, attendanceOpen: true }), false, 'the lesson ended');
    assert.equal(takingAttendance({ endedAt: null, attendanceOpen: 'yes' }), false, 'only a real true opens it');
    assert.equal(takingAttendance(null), false);
});

test('TC-CRS-10: joined is the first time he opened the lesson; registering without opening it joins at that moment; the hand alone does not', () =>
{
    const joins = [{ email: 'dana@x.com', at: 1000 }, { email: 'gil@x.com', at: 3000 }, { email: 'dana@x.com', at: 9000 }];
    const attendance = [
        { email: 'dana@x.com', status: 'present', scannedAt: 5000 },     // opened at 1000, registered at 5000
        { email: 'tal@x.com', status: 'present', scannedAt: 6000 },      // registered without opening it first
        { email: 'avi@x.com', status: 'manual', scannedAt: 7000 }        // marked by hand, never opened it
    ];
    const at = joinTimes(joins, attendance);
    assert.equal(at.get('dana@x.com'), 1000, 'the first time counts');
    assert.equal(at.get('gil@x.com'), 3000, 'joined and did not register');
    assert.equal(at.get('tal@x.com'), 6000, 'joined at the moment he registered');
    assert.equal(at.has('avi@x.com'), false, 'the hand alone is not joining');
    assert.equal(at.size, 3);
    assert.equal(joinTimes([], []).size, 0);
    assert.equal(joinTimes(null, undefined).size, 0);
});
