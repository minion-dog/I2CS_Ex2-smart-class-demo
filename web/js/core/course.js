// =====================================================================
//  course.js - the student's course page (pure logic)
// =====================================================================
// Decision (Maor, 29 Nov 2026): after a student registered for the lesson, he lands on the
// page of his course: his attendance in every lesson, each lesson's recording, summary and
// transcript, and the assignments he has to do, where he submits and reads the AI's review.
// The page "The lesson now" keeps what belongs to the lesson in the room: the scan, the
// class photo step, questions to the lecturer, the quiz.
// Recordings: the free Firebase plan keeps no audio or video files, so a lesson keeps a LINK
// to its recording (Zoom, YouTube, Drive...) that the lecturer pastes, next to the AI summary
// and the transcript (Maor's choice, 29 Nov 2026).

import { parseCheck, dueMs } from './assignments.js';
import { openLesson } from './schedule.js';

/** Limits. */
export const COURSE = Object.freeze({
    NAME_MAX: 120,              // the course's name
    LINK_MAX: 500,              // a recording link
    KINDS: Object.freeze(['submitted', 'draft'])   // what the AI reviewed: what was submitted, or work not submitted
});

const LINK = /^https?:\/\/[^\s<>"']+$/i;

/**
 * Cleans the course's name that the lecturer typed.
 * @param {string} name - typed name
 * @returns {string} the name, one line, at most COURSE.NAME_MAX characters ('' = no name)
 */
export function cleanCourseName(name)
{
    return String(name === null || name === undefined ? '' : name).replace(/\s+/g, ' ').trim().slice(0, COURSE.NAME_MAX);
}

/**
 * Cleans a recording link. Only http(s) links are kept, so a link can never be page code
 * ("javascript:...") on the students' phones.
 * @param {string} url - the pasted link
 * @returns {?string} the link, '' to remove the link, or null when it is not a web link
 */
export function cleanRecordingUrl(url)
{
    const s = String(url === null || url === undefined ? '' : url).trim();
    if (s === '')
    {
        return '';
    }
    return s.length <= COURSE.LINK_MAX && LINK.test(s) ? s : null;
}

/**
 * Checks a review before it is kept: a known kind, a readable check, and the counts of what
 * was taken out of the work first.
 * @param {?{kind:string, check:object, removed:object}} review - from the page
 * @returns {?{kind:string, check:object, removed:{ids:number, emails:number, phones:number, names:number}}}
 *          the clean review, or null when it is not one
 */
export function cleanReview(review)
{
    if (!review || typeof review !== 'object' || !COURSE.KINDS.includes(review.kind))
    {
        return null;
    }
    const check = review.check && typeof review.check === 'object' ? parseCheck(JSON.stringify(review.check)) : null;
    if (check === null)
    {
        return null;
    }
    const removed = { ids: 0, emails: 0, phones: 0, names: 0 };
    for (const k of Object.keys(removed))
    {
        const n = review.removed ? Number(review.removed[k]) : 0;
        removed[k] = Number.isInteger(n) && n > 0 ? Math.min(n, 9999) : 0;
    }
    return { kind: review.kind, check: check, removed: removed };
}

/**
 * The rows of "The lessons" on the course page, newest first: each lesson with my attendance.
 * Practice lessons of the demo are not lessons of the course.
 * @param {object[]} sessions - all lessons
 * @param {Map<string, ?object>} mine - my attendance record per lesson id (missing = not known yet)
 * @param {number} now - ms
 * @returns {{id:string, title:string, startedAt:number, state:string, summary:boolean, recording:boolean}[]}
 *          state: 'now' (open, not registered) | 'present' | 'manual' | 'pending' | 'absent' | 'unknown'
 */
export function lessonRows(sessions, mine, now)
{
    const course = sessions.filter((s) => s.practice !== true);
    const open = openLesson(course, now);
    return course
        .slice().sort((a, b) => b.startedAt - a.startedAt)
        .map((s) =>
        {
            const rec = mine.has(s.id) ? mine.get(s.id) : undefined;
            let state = 'unknown';
            if (rec)
            {
                state = rec.pending ? 'pending' : (rec.status === 'manual' ? 'manual' : 'present');
            }
            else if (open !== null && open.id === s.id)
            {
                state = 'now';
            }
            else if (rec === null || s.endedAt !== null)
            {
                state = 'absent';
            }
            return {
                id: s.id,
                title: s.title,
                startedAt: s.startedAt,
                state: state,
                summary: typeof s.summary === 'string' && s.summary.trim() !== '',
                recording: typeof s.recordingUrl === 'string' && cleanRecordingUrl(s.recordingUrl) !== '' && cleanRecordingUrl(s.recordingUrl) !== null
            };
        });
}

/**
 * My attendance so far: lessons I came to, out of the lessons that count (ended ones, and
 * the open one once I registered: an open lesson I have not scanned yet is not missed).
 * @param {{state:string}[]} rows - from lessonRows
 * @returns {{came:number, counted:number}} the two numbers
 */
export function attendanceTally(rows)
{
    const counted = rows.filter((r) => r.state !== 'now' && r.state !== 'unknown');
    const came = counted.filter((r) => r.state === 'present' || r.state === 'manual' || r.state === 'pending').length;
    return { came: came, counted: counted.length };
}

/**
 * Which page a student lands on. During a lesson that still needs him (not registered yet,
 * or registered and not yet marked in the class photo): "The lesson now". Otherwise, and
 * right after he is done: his course page.
 * @param {boolean} lessonOpen - a lesson is open now
 * @param {string} step - from faces.nextStep for the open lesson ('scan' when not registered)
 * @returns {string} 'lesson' | 'course'
 */
export function landingPage(lessonOpen, step)
{
    return lessonOpen && (step === 'scan' || step === 'mark') ? 'lesson' : 'course';
}

/**
 * Whether an assignment is still to do for me: not submitted, and its deadline (if any)
 * has not passed.
 * @param {{due?:string, dueAt?:number}} a - assignment (see assignments.dueMs)
 * @param {?object} submission - my submission, or null
 * @param {number} now - ms
 * @returns {boolean} true when I still have to submit it
 */
export function stillToDo(a, submission, now)
{
    if (submission)
    {
        return false;
    }
    const due = dueMs(a);
    return !(due > 0) || due > now;
}

/**
 * Is the lesson taking attendance now? (decision 63, 30 Nov 2026) From the start a lesson's code
 * only lets the students in (questions, quizzes); the lecturer opens attendance when he chooses,
 * usually at the end: the class photo, then the flickering code, until he closes it.
 * @param {?{endedAt:?number, attendanceOpen?:boolean}} s - the lesson
 * @returns {boolean} true while its attendance code is on
 */
export function takingAttendance(s)
{
    return Boolean(s) && s.endedAt === null && s.attendanceOpen === true;
}

/**
 * When each student joined a lesson (decision 80, Maor, 30 Nov 2026): the first of the three
 * checkpoints (joined, registered, in the photo). Joined = the first time he opened the open lesson
 * on his phone, by the join code or from the site. A student who registered with the attendance
 * code without opening the lesson first joined at that moment; one marked by hand did not join by
 * himself, so the hand alone does not make him "joined".
 * @param {{email:string, at:number}[]} joins - who opened the lesson
 * @param {{email:string, status:string, scannedAt:?number}[]} attendance - the lesson's records
 * @returns {Map<string, number>} e-mail -> the time he joined
 */
export function joinTimes(joins, attendance)
{
    const at = new Map();
    for (const j of joins || [])
    {
        const ms = Number(j.at) || 0;
        if (j.email && ms > 0 && (!at.has(j.email) || ms < at.get(j.email)))
        {
            at.set(j.email, ms);
        }
    }
    for (const r of attendance || [])
    {
        if (r.status === 'present' && r.scannedAt && (!at.has(r.email) || r.scannedAt < at.get(r.email)))
        {
            at.set(r.email, r.scannedAt);
        }
    }
    return at;
}
