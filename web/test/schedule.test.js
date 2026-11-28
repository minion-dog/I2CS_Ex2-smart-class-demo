// Tests of the timetable (web/js/core/schedule.js): lectures open by themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minutes, cleanSlots, slotNow, dueSlot, newlyOpened, LESSON, forgotten, openLesson, lessonsToEnd, askIfSame } from '../js/core/schedule.js';

const SLOTS = cleanSlots([
    { day: 3, start: '10:00', end: '12:00', title: 'Intro2SE' },
    { day: 3, start: '13:00', end: '12:00', title: 'bad: ends before it starts' },
    { day: 9, start: '10:00', end: '11:00', title: 'bad day' },
    { day: 1, start: '9:5', end: '11:00', title: 'bad time' }
]);
const at = (d, h, m) => new Date(2026, 10, 22 + d, h, m);      // 22 Nov 2026 is a Sunday (day 0)

test('TC-SCH-1: times are read and wrong slots are dropped', () =>
{
    assert.equal(minutes('10:30'), 630);
    assert.ok(Number.isNaN(minutes('25:00')));
    assert.equal(SLOTS.length, 1);
});

test('TC-SCH-2: the slot runs from 5 minutes before the start to the end, on its weekday only', () =>
{
    assert.equal(slotNow(SLOTS, at(3, 9, 54)), null);
    assert.equal(slotNow(SLOTS, at(3, 9, 55)).title, 'Intro2SE');
    assert.equal(slotNow(SLOTS, at(3, 11, 59)).title, 'Intro2SE');
    assert.equal(slotNow(SLOTS, at(3, 12, 0)), null);
    assert.equal(slotNow(SLOTS, at(2, 10, 30)), null);
});

test('TC-SCH-3: a lecture opens by itself once: not when one is open, not twice the same day', () =>
{
    const now = at(3, 10, 2);
    assert.equal(dueSlot(SLOTS, [], now).title, 'Intro2SE');
    assert.equal(dueSlot(SLOTS, [{ startedAt: now.getTime() - 60000, endedAt: null }], now), null);
    assert.equal(dueSlot(SLOTS, [{ startedAt: at(3, 10, 0).getTime(), endedAt: at(3, 10, 1).getTime() }], now), null, 'already ran (ended early)');
    assert.equal(dueSlot(SLOTS, [{ startedAt: at(-4, 10, 0).getTime(), endedAt: at(-4, 12, 0).getTime() }], now).title, 'Intro2SE', 'last week does not count');
});

test('TC-SCH-4: students are told about a lecture that just opened, once', () =>
{
    const known = new Set(['a']);
    assert.deepEqual(newlyOpened(known, [{ id: 'a', endedAt: null }, { id: 'b', endedAt: null }, { id: 'c', endedAt: 5 }]), ['b']);
});

test('TC-SCH-5: one lesson is open at a time; a second lesson the same day is the open one', () =>
{
    const H = 3600 * 1000;
    const now = new Date(2026, 10, 29, 14, 5).getTime();
    const morning = { id: 'm', startedAt: now - 4 * H, endedAt: null };          // 10:05, never ended
    const noon = { id: 'n', startedAt: now - 5 * 60000, endedAt: null };         // 14:00
    const ended = { id: 'e', startedAt: now - 30 * H, endedAt: now - 28 * H };
    assert.equal(openLesson([ended], now), null);
    assert.equal(openLesson([morning, ended], now).id, 'm');
    assert.equal(openLesson([morning, noon, ended], now).id, 'n', 'the newest open lesson');
    assert.deepEqual(lessonsToEnd([morning, noon, ended], now).map((s) => s.id), ['m'], 'the older open lesson is ended');
    assert.deepEqual(lessonsToEnd([noon, ended], now), []);
});

test('TC-SCH-6: a lesson left open is closed after 6 hours, and asked about after 20 minutes', () =>
{
    const H = 3600 * 1000;
    const now = new Date(2026, 10, 29, 20, 0).getTime();
    const old = { id: 'o', startedAt: now - (LESSON.MAX_HOURS * H + 1), endedAt: null };
    const fresh = { id: 'f', startedAt: now - 10 * 60000, endedAt: null };
    const while1 = { id: 'w', startedAt: now - 21 * 60000, endedAt: null };
    assert.equal(forgotten(old, now), true);
    assert.equal(forgotten(fresh, now), false);
    assert.equal(openLesson([old], now), null, 'a forgotten lesson is not the open one');
    assert.deepEqual(lessonsToEnd([old], now).map((s) => s.id), ['o']);
    assert.equal(askIfSame(fresh, now), false);
    assert.equal(askIfSame(while1, now), true);
    assert.equal(askIfSame({ startedAt: now - 5 * H, endedAt: now - 3 * H }, now), false, 'an ended lesson is not asked about');
});
