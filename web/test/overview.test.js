// Tests of the lecturer's courses at a glance (web/js/core/overview.js; decision 86, Maor, 30 Nov
// 2026): one card per course with what matters in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseCards } from '../js/core/overview.js';
import { MAIN, courseColor } from '../js/core/courses.js';

const NOW = Date.UTC(2026, 10, 30, 12, 0);
const DAY = 24 * 3600 * 1000;

test('TC-OV-1 each course\'s card: a live lesson, its students, the lessons held and the last one, the average share registered, the open assignments', () =>
{
    const courses = [{ id: MAIN, name: 'Algorithms 1' }, { id: 'data2', name: 'Data structures' }];
    const sessions = [
        { id: 'a1', startedAt: NOW - 7 * DAY, endedAt: NOW - 7 * DAY + 3600000, headcount: { inPerson: 30 } },
        { id: 'a2', startedAt: NOW - 2 * DAY, endedAt: NOW - 2 * DAY + 3600000, headcount: { inPerson: 20 } },
        { id: 'a3', startedAt: NOW - 600000, endedAt: null },                                     // open now
        { id: 'p1', startedAt: NOW - DAY, endedAt: NOW - DAY + 60000, practice: true },          // a practice lesson is not a lesson
        { id: 'b1', course: 'data2', startedAt: NOW - 3 * DAY, endedAt: NOW - 3 * DAY + 3600000 },   // no photo: no numbers kept
        { id: 'b2', course: 'data2', startedAt: NOW - 30 * 3600000, endedAt: null }            // forgotten open for hours
    ];
    const assignments = [
        { id: 't1', dueAt: NOW + DAY }, { id: 't2', dueAt: NOW - DAY }, { id: 't3', course: 'data2', dueAt: NOW + 2 * DAY }
    ];
    const roster = []
        .concat(Array.from({ length: 40 }, (x, i) => ({ email: 's' + i + '@x.com', staff: false })))     // the first course (no list of courses)
        .concat(Array.from({ length: 10 }, (x, i) => ({ email: 'd' + i + '@x.com', staff: false, courses: ['data2'] })))
        .concat([{ email: 'both@x.com', staff: false, courses: [MAIN, 'data2'] }, { email: 'ta@x.com', staff: true, courses: [MAIN] }]);
    const [a, b] = courseCards(courses, sessions, assignments, roster, NOW);
    assert.equal(a.name, 'Algorithms 1');
    assert.equal(a.color, courseColor(MAIN));
    assert.equal(a.live.id, 'a3', 'the lesson open now');
    assert.equal(a.students, 41, 'the staff are not students');
    assert.equal(a.lessons, 3, 'the practice lesson does not count');
    assert.equal(a.lastAt, NOW - 600000);
    assert.equal(a.attendance, Math.round(100 * (30 / 41 + 20 / 41) / 2), 'the average share of the class that registered');
    assert.equal(a.openTasks, 1, 'an assignment whose date passed is not open');
    assert.equal(b.live, null, 'a lesson forgotten open for hours is not live');
    assert.equal(b.lessons, 1);
    assert.equal(b.students, 11);
    assert.equal(b.attendance, null, 'no lesson kept its numbers');
    assert.equal(b.openTasks, 1);
    assert.deepEqual(courseCards([], sessions, assignments, roster, NOW), []);
});
