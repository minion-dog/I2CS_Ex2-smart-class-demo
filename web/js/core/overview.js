// =====================================================================
//  overview.js - the lecturer's courses at a glance (pure logic)
// =====================================================================
// Decision 86 (Maor, 30 Nov 2026): "the home page should contain all the courses; each course
// opens its lessons and lectures, and then the page we see now; each card has what is important
// for that course". One card per course, each with what tells the lecturer where he stands in it:
// a lesson open now, the students on its class list, the lessons held and the last one's date,
// the average share of the class that registered, and the assignments still open.

import { MAIN, courseOf, inCourse, courseColor } from './courses.js';
import { forgotten } from './schedule.js';
import { dueMs } from './assignments.js';

/** The newest lessons of a course whose requests and questions light its card (Maor, 30 Nov 2026). */
export const OVERVIEW = Object.freeze({ RECENT: 6 });

/**
 * The cards of the lecturer's courses.
 * @param {{id:string, name:string}[]} courses - every course of the site
 * @param {object[]} sessions - every lesson ({course, startedAt, endedAt, practice, headcount?})
 * @param {object[]} assignments - every assignment ({course, dueAt...})
 * @param {object[]} roster - the whole class list ({courses, staff})
 * @param {number} now - ms
 * @returns {{id:string, name:string, color:string, students:number, lessons:number, lastAt:?number,
 *            live:?object, attendance:?number, openTasks:number}[]} in the courses' order
 */
export function courseCards(courses, sessions, assignments, roster, now)
{
    return (courses || []).map((c) =>
    {
        const mine = (sessions || []).filter((s) => courseOf(s) === c.id && s.practice !== true);
        const held = mine.filter((s) => s.endedAt !== null || !forgotten(s, now));
        const live = mine.filter((s) => s.endedAt === null && !forgotten(s, now))
            .sort((a, b) => b.startedAt - a.startedAt)[0] || null;
        const students = (roster || []).filter((e) => !e.staff && inCourse(e, c.id)).length;
        // the share of the class that registered, over the ended lessons that kept their numbers
        // (a lesson with a class photo keeps "registered" as headcount.inPerson when it ends)
        const inPerson = (s) => (s.headcount && Number.isFinite(Number(s.headcount.inPerson)) ? Number(s.headcount.inPerson) : null);
        const counted = held.filter((s) => s.endedAt !== null && inPerson(s) !== null);
        const attendance = students > 0 && counted.length > 0
            ? Math.round(100 * counted.reduce((sum, s) => sum + Math.min(1, inPerson(s) / students), 0) / counted.length)
            : null;
        const openTasks = (assignments || []).filter((a) => courseOf(a) === c.id && dueMs(a) > now).length;
        const lastAt = held.reduce((m, s) => Math.max(m, Number(s.startedAt) || 0), 0) || null;
        // its newest lessons: the page follows their requests and questions for the card's notes
        const recent = mine.slice().sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0))
            .slice(0, OVERVIEW.RECENT).map((s) => s.id);
        return {
            id: c.id, name: c.name || '', color: courseColor(c.id === MAIN ? '' : c.id), students: students,
            lessons: held.length, lastAt: lastAt, live: live, attendance: attendance, openTasks: openTasks, recent: recent
        };
    });
}
