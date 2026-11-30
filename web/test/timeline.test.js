// Tests of the lesson's timeline (web/js/core/timeline.js; decision 84, Maor, 30 Nov 2026): the
// students' public questions at their minute of the lesson, with the class's reactions, the
// busiest five minutes, and the lines the lecturer's AI report reads (no names, no private notes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIMELINE, lessonTimeline, busiestStretch, timelineLines } from '../js/core/timeline.js';
import { tally } from '../js/core/reactions.js';

const START = Date.UTC(2026, 10, 30, 8, 15);
const MIN = 60 * 1000;

/**
 * A comment of the lesson.
 * @param {string} id - its id
 * @param {number} minute - minutes after the start
 * @param {string} text - its words
 * @param {object} [more] - other fields
 * @returns {object} the comment
 */
function comment(id, minute, text, more)
{
    return Object.assign({ id: id, text: text, visibility: 'public', fromLecturer: false, authorName: 'Dana Levi', authorUid: 'u-' + id, createdAt: START + minute * MIN }, more);
}

const COMMENTS = [
    comment('c3', 31, 'Why is it n squared?'),
    comment('c1', 2, 'Can you zoom in on the board?'),
    comment('c2', 23.5, 'I did not understand the inner loop'),
    comment('p1', 24, 'My grandmother is in hospital', { visibility: 'private' }),
    comment('l1', 25, 'The answer: two loops', { fromLecturer: true }),
    comment('c4', 26, '   ')
];
const REACTIONS = [
    { cid: 'c2', uid: 'a', emojis: ['like', 'think'] },
    { cid: 'c2', uid: 'b', emojis: ['like'] },
    { cid: 'c2', uid: 'c', emojis: ['like'] },
    { cid: 'c3', uid: 'a', emojis: ['like'] }
];

test('TC-TL-1 the students\' public questions are placed at their minute, with the class\'s reactions; no private note, no lecturer, no empty one', () =>
{
    const rows = lessonTimeline(START, COMMENTS, tally(REACTIONS, 'me'));
    assert.deepEqual(rows.map((r) => r.id), ['c1', 'c2', 'c3'], 'by time, the public questions of students only');
    assert.deepEqual(rows.map((r) => r.clock), ['2:00', '23:30', '31:00']);
    assert.deepEqual(rows[1].counts, { like: 3, think: 1 });
    assert.equal(rows[1].total, 4);
    assert.equal(rows[0].total, 0);
    assert.equal(JSON.stringify(rows).includes('Dana'), false, 'no name in the timeline');
    assert.deepEqual(lessonTimeline(START, [], null), []);
    assert.equal(lessonTimeline(START, [comment('early', -3, 'Before the start')], null)[0].at, 0, 'a question before the start counts at 0:00');
});

test('TC-TL-2 the busiest five minutes are where the questions and the reactions gather', () =>
{
    const rows = lessonTimeline(START, COMMENTS.concat([comment('c5', 27, 'Again the inner loop?')]), tally(REACTIONS, 'me'));
    const busy = busiestStretch(rows);
    assert.equal(busy.from, 23.5 * 60, 'it starts at the question of 23:30');
    assert.equal(busy.to, busy.from + TIMELINE.WINDOW_MIN * 60);
    assert.equal(busy.questions, 2, '23:30 and 27:00 (31:00 is out of the five minutes)');
    assert.equal(busy.reactions, 4);
    assert.equal(busiestStretch([]), null);
});

test('TC-TL-3 the AI report reads one short line per question, with its time and its reactions, and nothing else', () =>
{
    const rows = lessonTimeline(START, COMMENTS, tally(REACTIONS, 'me'));
    const lines = timelineLines(rows);
    assert.deepEqual(lines, ['[2:00] Can you zoom in on the board?', '[23:30] I did not understand the inner loop (👍 3, 🤔 1)', '[31:00] Why is it n squared? (👍 1)']);
    const many = Array.from({ length: 50 }, (x, i) => comment('m' + i, i, 'q'.repeat(500)));
    const cut = timelineLines(lessonTimeline(START, many, null));
    assert.equal(cut.length, TIMELINE.AI_ROWS);
    assert.ok(cut.every((l) => l.length <= TIMELINE.AI_CHARS + 12), 'each question is cut short');
});
