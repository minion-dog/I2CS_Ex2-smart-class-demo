// Tests of the live ticket (decision 62): the colour and shape of a lesson, and its clock.
// Run: node --test web/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessonTicket, ticketClock, TICKET } from '../js/core/ticket.js';
import { newSessionId } from '../js/core/payload.js';
import { keysOf } from '../js/ui/i18n.js';

/**
 * The contrast of two colours (WCAG 2): 1 (none) to 21 (black on white).
 * @param {string} a - '#rrggbb'
 * @param {string} b - '#rrggbb'
 * @returns {number} the ratio
 */
function contrast(a, b)
{
    const light = (hex) =>
    {
        const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

test('TC-TK-1: a lesson has one ticket on every device; lessons spread over all 64 colour-and-shape pairs', () =>
{
    const sid = newSessionId();
    assert.deepEqual(lessonTicket(sid), lessonTicket(String(sid)), 'the board and every phone work out the same ticket');
    assert.deepEqual(lessonTicket('smwltc5it'), lessonTicket('smwltc5it'), 'a lesson id of an older version too');
    // 6400 lessons: every pair is used, none much more than its share (100 each)
    const count = new Map();
    for (let i = 0; i < 6400; i++)
    {
        const tk = lessonTicket(newSessionId());
        const key = tk.colour.key + '/' + tk.shape;
        count.set(key, (count.get(key) || 0) + 1);
    }
    assert.equal(count.size, TICKET.COLOURS.length * TICKET.SHAPES.length);
    assert.ok(Math.max(...count.values()) < 150 && Math.min(...count.values()) > 50, 'spread evenly');
    // two lessons in a row (ids one letter apart) almost never share a ticket
    const ids = Array.from({ length: 200 }, () => newSessionId());
    const same = ids.filter((id) =>
    {
        const next = id.slice(0, -1) + (id.endsWith('Z') ? 'Y' : 'Z');
        const a = lessonTicket(id);
        const b = lessonTicket(next);
        return a.colour.key === b.colour.key && a.shape === b.shape;
    });
    assert.ok(same.length <= 12, 'ids that differ in one letter give other tickets (' + same.length + ' of 200 the same)');
});

test('TC-TK-2: eight colours with readable writing on each, eight shapes, and a name for each in both languages', () =>
{
    assert.equal(TICKET.COLOURS.length, 8);
    assert.equal(TICKET.SHAPES.length, 8);
    assert.equal(new Set(TICKET.COLOURS.map((c) => c.key)).size, 8, 'no colour twice');
    assert.equal(new Set(TICKET.COLOURS.map((c) => c.hex)).size, 8);
    assert.equal(new Set(TICKET.SHAPES).size, 8, 'no shape twice');
    for (const c of TICKET.COLOURS)
    {
        assert.ok(contrast(c.hex, c.ink) >= 4.5, c.key + ': the writing on it is readable (WCAG AA)');
    }
    const word = (key) => 'tk' + key.charAt(0).toUpperCase() + key.slice(1);
    for (const code of ['he', 'en'])
    {
        const keys = keysOf(code);
        for (const key of TICKET.COLOURS.map((c) => c.key).concat(TICKET.SHAPES))
        {
            assert.ok(keys.includes(word(key)), code + ': ' + word(key));
        }
        assert.ok(keys.includes('tkName') && keys.includes('passLine') && keys.includes('ticketCheckLine'));
    }
});

test('TC-TK-3: the ticket\'s clock shows hours, minutes and seconds, two digits each', () =>
{
    assert.equal(ticketClock(new Date(2026, 10, 30, 9, 5, 7)), '09:05:07');
    assert.equal(ticketClock(new Date(2026, 10, 30, 23, 59, 59)), '23:59:59');
    assert.equal(ticketClock(new Date(2026, 10, 30, 0, 0, 0)), '00:00:00');
    assert.ok(TICKET.TICK_MS <= 500, 'looked at often enough that a second is not skipped on the screen');
});
