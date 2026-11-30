// =====================================================================
//  requests.js - a student asks, with a note; the lecturer answers (decision 65)
// =====================================================================
// Maor, 30 Nov 2026: "yes both for attendance and assignment". Two kinds of request:
//   - attendance: "I was in the lesson but missed the code" (came after it, reserve duty...):
//     the lecturer reads the note and says yes (he is marked by hand) or no;
//   - more time for an assignment: the lecturer says yes with a new deadline for this student
//     only, or no.
// A request waits on the lesson's card or the assignment's card of the lecturer, lit, until
// he answers it; it never goes to the home page of anybody else.

import { dueMs } from './assignments.js';

/** Limits of a request. */
export const REQUESTS = Object.freeze({
    NOTE_MAX: 500,              // letters in the note (the rules allow the same)
    EXTEND_DAYS: 3,             // the new deadline the lecturer's form starts with: the old one + 3 days
    DAY_MS: 24 * 3600 * 1000
});

/**
 * The student's note, ready to send: trimmed, at most NOTE_MAX letters.
 * @param {*} text - what was typed
 * @returns {string} the note ('' when there is nothing in it)
 */
export function cleanNote(text)
{
    return String(text === null || text === undefined ? '' : text).replace(/\r\n?/g, '\n').trim().slice(0, REQUESTS.NOTE_MAX);
}

/**
 * Where a request stands, for the student.
 * @param {?{status:string}} req - his request, or null
 * @returns {string} 'none' (he may ask) | 'waiting' | 'ok' | 'no' (he may ask again)
 */
export function askState(req)
{
    if (!req)
    {
        return 'none';
    }
    return { pending: 'waiting', ok: 'ok', no: 'no' }[req.status] || 'none';
}

/**
 * May the student ask to be marked in a lesson? Only when he is not registered in it and
 * cannot register by himself: the lesson ended, or its attendance was taken and is closed now
 * (before the lecturer takes attendance he will scan like everyone; while it is open he scans).
 * @param {?{endedAt:?number, attendanceOpen?:boolean, attendanceOpenedAt?:number, practice?:boolean}} lesson - the lesson
 * @param {?{status:string}} myRow - his attendance record in it, or null
 * @param {boolean} [noCamera] - the phone's camera cannot be used here (the browser was not allowed it, or there is
 *        none): he may ask while attendance is open (classmates' question, 30 Nov 2026)
 * @returns {boolean} true when the "I was there" request is offered
 */
export function canAskAttendance(lesson, myRow, noCamera)
{
    if (!lesson || lesson.practice === true)
    {
        return false;
    }
    if (myRow && ['present', 'manual', 'pending'].includes(myRow.status))
    {
        return false;
    }
    if (lesson.endedAt !== null && lesson.endedAt !== undefined)
    {
        return true;
    }
    if (noCamera === true && lesson.attendanceOpen === true)
    {
        return true;          // his phone's camera cannot be used (not allowed, or none): he asks instead of scanning
    }
    return lesson.attendanceOpen !== true && Number(lesson.attendanceOpenedAt) > 0;
}

/**
 * The assignment as this student sees it: with the deadline the lecturer gave him, when he
 * said yes to more time (a later deadline only; the rest of the class keeps the old one).
 * @param {object} a - the assignment
 * @param {?{status:string, until?:number}} ext - his request for more time, or null
 * @returns {object} the same assignment, or a copy with his own deadline (dueAt)
 */
export function withPersonalDue(a, ext)
{
    if (!a || !ext || ext.status !== 'ok' || typeof ext.until !== 'number' || ext.until <= dueMs(a))
    {
        return a;
    }
    return Object.assign({}, a, { dueAt: ext.until, extended: true });
}

/**
 * The deadline the lecturer's "yes" form starts with: the old deadline plus EXTEND_DAYS
 * (or from now, when the old one has passed long ago or there is none).
 * @param {object} a - the assignment
 * @param {number} now - ms
 * @returns {number} ms
 */
export function suggestedDue(a, now)
{
    const base = Math.max(dueMs(a) || 0, now);
    return base + REQUESTS.EXTEND_DAYS * REQUESTS.DAY_MS;
}

/** The letters of the newest note shown on a lesson's card on the lecturer's home page. */
const LATEST_CHARS = 90;

/**
 * The lit notes of a lesson's card on the lecturer's home page.
 * @param {object[]} comments - the lesson's comments (watchComments)
 * @param {object[]} asks - its attendance requests (watchAsks)
 * @param {number} seenAt - when the lecturer last opened the lesson (ms; 0 = never)
 * @returns {{waiting:number, questions:number, notes:number, newQuestions:boolean, newNotes:boolean,
 *          latest:?{text:string, question:boolean, isNew:boolean}}} waiting = requests to answer; questions = public
 *          comments of students; notes = private ones; latest = the newest one a student wrote (null when none)
 */
export function lessonNotes(comments, asks, seenAt)
{
    const students = comments.filter((c) => c && c.fromLecturer !== true);
    const pub = students.filter((c) => c.visibility === 'public');
    const priv = students.filter((c) => c.visibility !== 'public');
    const newer = (list) => list.some((c) => (Number(c.createdAt) || 0) > seenAt);
    // the newest thing a student wrote, shown on the card itself (Maor, 30 Nov 2026: "if someone asked
    // something the teacher sees it from the home page too, if he missed it")
    const last = students.filter((c) => String(c.text || '').trim() !== '')
        .reduce((a, c) => (a === null || (Number(c.createdAt) || 0) > (Number(a.createdAt) || 0) ? c : a), null);
    return {
        waiting: asks.filter((r) => r && r.status === 'pending').length,
        questions: pub.length,
        notes: priv.length,
        newQuestions: newer(pub),
        newNotes: newer(priv),
        latest: last === null ? null : {
            text: String(last.text).trim().replace(/\s+/g, ' ').slice(0, LATEST_CHARS),
            question: last.visibility === 'public',
            isNew: (Number(last.createdAt) || 0) > seenAt
        }
    };
}

/**
 * The notes of a course's card on the lecturer's home page (Maor, 30 Nov 2026: "he sees there is a new
 * question or request, the request is more important, and he goes into the course to see in which
 * lesson"): the requests that wait, and the questions and private notes that are new since each lesson
 * was last opened, over the course's newest lessons.
 * @param {{comments:object[], asks:object[], seenAt:number}[]} lessons - each lesson's comments, requests and when it was opened
 * @returns {{waiting:number, newQuestions:number, newNotes:number}} the counts
 */
export function courseNotes(lessons)
{
    let waiting = 0;
    let newQuestions = 0;
    let newNotes = 0;
    for (const l of lessons || [])
    {
        waiting += (l.asks || []).filter((r) => r && r.status === 'pending').length;
        for (const c of (l.comments || []).filter((x) => x && x.fromLecturer !== true && (Number(x.createdAt) || 0) > (l.seenAt || 0)))
        {
            if (c.visibility === 'public')
            {
                newQuestions++;
            }
            else
            {
                newNotes++;
            }
        }
    }
    return { waiting: waiting, newQuestions: newQuestions, newNotes: newNotes };
}

/**
 * The requests that wait for the lecturer, oldest first (the one who waited longest is first).
 * @param {object[]} list - requests {status, at}
 * @returns {object[]} the waiting ones
 */
export function waitingFirst(list)
{
    return list.filter((r) => r && r.status === 'pending').sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
}
