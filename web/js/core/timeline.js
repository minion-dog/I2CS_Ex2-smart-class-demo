// =====================================================================
//  timeline.js - what the class asked, by the minute of the lesson
// =====================================================================
// Decision 84 (Maor, 30 Nov 2026): every public question of a student is placed at its minute from
// the lesson's start, with the class's reactions on it (👍 "me too", 🤔 ...). A reaction has no time
// of its own: it belongs to its question. The busiest five minutes show where the class got lost,
// and the lecturer's report reads the list next to the transcript's times. No names: the list
// keeps the question's words and the counts only (a private note is never in it).

import { clock } from './transcript.js';
import { REACTIONS } from './reactions.js';

/** Settings. */
export const TIMELINE = Object.freeze({
    WINDOW_MIN: 5,          // "the busiest five minutes"
    AI_ROWS: 30,            // at most this many questions go to the AI report
    AI_CHARS: 200           // and each one at most this long
});

/**
 * The students' public questions of a lesson, each at its time from the lesson's start.
 * @param {number} startedAt - when the lesson started (ms)
 * @param {object[]} comments - the lesson's comments ({id, text, visibility, fromLecturer, createdAt})
 * @param {?Map<string, {counts:object}>} tallies - the reactions of each comment (core/reactions.js tally)
 * @returns {{id:string, at:number, clock:string, text:string, counts:object, total:number}[]} by time
 */
export function lessonTimeline(startedAt, comments, tallies)
{
    const start = Number(startedAt) || 0;
    return (comments || [])
        .filter((c) => c && c.visibility === 'public' && c.fromLecturer !== true && typeof c.text === 'string' && c.text.trim() !== '')
        .map((c) =>
        {
            const at = Math.max(0, Math.round(((Number(c.createdAt) || start) - start) / 1000));
            const r = tallies ? tallies.get(c.id) : null;
            const counts = {};
            for (const x of REACTIONS)
            {
                const n = r && r.counts ? Number(r.counts[x.key]) || 0 : 0;
                if (n > 0)
                {
                    counts[x.key] = n;
                }
            }
            const total = Object.values(counts).reduce((a, b) => a + b, 0);
            return { id: c.id, at: at, clock: clock(at), text: c.text.trim(), counts: counts, total: total };
        })
        .sort((a, b) => a.at - b.at);
}

/**
 * The busiest stretch of the lesson: the WINDOW_MIN minutes with the most questions and reactions
 * (a question counts 1, and each reaction on it 1 more).
 * @param {{at:number, total:number}[]} rows - from lessonTimeline
 * @param {number} [windowMin] - the stretch's length in minutes
 * @returns {?{from:number, to:number, questions:number, reactions:number}} seconds from the start; null with no questions
 */
export function busiestStretch(rows, windowMin)
{
    const span = (windowMin || TIMELINE.WINDOW_MIN) * 60;
    let best = null;
    for (let i = 0; i < rows.length; i++)
    {
        let questions = 0;
        let reactions = 0;
        for (let j = i; j < rows.length && rows[j].at < rows[i].at + span; j++)
        {
            questions++;
            reactions += rows[j].total;
        }
        if (best === null || questions + reactions > best.questions + best.reactions)
        {
            best = { from: rows[i].at, to: rows[i].at + span, questions: questions, reactions: reactions };
        }
    }
    return best;
}

/**
 * One line per question for the lecturer's AI report: "[23:10] the question (👍 6, 🤔 2)".
 * @param {{clock:string, text:string, counts:object}[]} rows - from lessonTimeline
 * @returns {string[]} at most AI_ROWS lines, each question cut to AI_CHARS
 */
export function timelineLines(rows)
{
    return rows.slice(0, TIMELINE.AI_ROWS).map((r) =>
    {
        const marks = REACTIONS.filter((x) => r.counts[x.key]).map((x) => x.emoji + ' ' + r.counts[x.key]);
        const text = r.text.replace(/\s+/g, ' ').slice(0, TIMELINE.AI_CHARS);
        return '[' + r.clock + '] ' + text + (marks.length > 0 ? ' (' + marks.join(', ') + ')' : '');
    });
}
