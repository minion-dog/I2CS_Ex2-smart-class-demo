// =====================================================================
//  sheet.js - the attendance spreadsheet (the sheet's main feature)
// =====================================================================
// One row per student, one column per lecture, a total at the end.
// V = in class (scanned), M = marked by the lecturer, empty = absent.
// Under the students, three rows per lecture for the lecturer's check
// (lecture of 28 Oct 2026: "38 registered and only 14 are seen in the
// photos"): registered, people counted in the photo, and a mismatch mark.

import { compareWithScans } from './faces.js';

/** Attendance statuses as stored in Firestore. */
export const STATUS = Object.freeze({ PRESENT: 'present', MANUAL: 'manual' });

const MARK = Object.freeze({ present: 'V', manual: 'M' });

/** The words of the check rows (the sheet is in Hebrew, like its column titles). */
export const CHECK = Object.freeze({ REGISTERED: 'נרשמו', IN_PHOTO: 'בתמונה', RESULT: 'בדיקה', OK: '✓', MISMATCH: 'אי התאמה' });

/** "Needs attention": a student who came to less than this share of the lessons (an idea of Tzoofe, a classmate). */
export const LOW = Object.freeze({
    SHARE: 0.7,         // under 70% of the lessons held
    MIN_LESSONS: 4      // before the fourth lesson nobody is listed: one missed lesson of three (67%) is not a pattern
});

/**
 * The students who came to less than 70% of the lessons so far, fewest first, for the line
 * above the lecturer's sheet. A lesson marked by hand counts as attended.
 * @param {{header:string[], rows:(string|number)[][]}} sheet - from buildAttendanceSheet
 * @returns {{name:string, attended:number, of:number}[]} the students, fewest lessons first
 */
export function lowAttendance(sheet)
{
    const lessons = sheet.header.length - 5;          // first name, last name, ID, e-mail, ..., total
    if (lessons < LOW.MIN_LESSONS)
    {
        return [];
    }
    return sheet.rows
        .map((r) => ({ name: (String(r[0]) + ' ' + String(r[1])).trim() || String(r[3]), attended: Number(r[r.length - 1]), of: lessons }))
        .filter((s) => s.attended < LOW.SHARE * lessons)
        .sort((a, b) => a.attended - b.attended || a.name.localeCompare(b.name, 'he'));
}

/**
 * Builds the table.
 * @param {object[]} roster - entries from rosterFromRows (staff rows are left out)
 * @param {{id:string,title:string,startedAt:number,headcount?:?{count:number}}[]} sessions - the lectures
 * @param {Object<string, Object<string, {status:string}>>} attendance - by session id, then email
 * @returns {{header:string[], rows:(string|number)[][], summary:(string|number)[][], lessons:string[]}} the table:
 *          rows = one per student; summary = the three check rows (registered, in the photo, check) under
 *          them; lessons = the id of the lesson of each lesson column, in the columns' order
 */
export function buildAttendanceSheet(roster, sessions, attendance)
{
    const ordered = sessions.slice().sort(byStart);
    const header = ['שם פרטי', 'שם משפחה', 'ת.ז.', 'דוא"ל'];
    for (const s of ordered)
    {
        header.push(s.title);
    }
    header.push('סה"כ');
    const rows = [];
    for (const st of roster)
    {
        if (st.staff)
        {
            continue;
        }
        const row = [st.first, st.last, st.id, st.email];
        let total = 0;
        for (const s of ordered)
        {
            const bySession = attendance[s.id] || {};
            const rec = bySession[st.email];
            if (rec && MARK[rec.status])
            {
                row.push(MARK[rec.status]);
                total++;
            }
            else
            {
                row.push('');
            }
        }
        row.push(total);
        rows.push(row);
    }
    return { header: header, rows: rows, summary: checkRows(ordered, attendance), lessons: ordered.map((s) => s.id) };
}

/**
 * What the lecturer's answer in the sheet writes (Maor, 30 Nov 2026: "as a teacher I should be
 * able to change someone's status if he was there or no"). "Was there" for a student with no
 * registration marks him by hand; "was not there" takes his registration off (a scan too); the
 * answer he already has changes nothing.
 * @param {?{status:string}} rec - the student's registration in that lesson, or null
 * @param {boolean} present - the lecturer's answer: he was there
 * @returns {{change:boolean, write:?string}} change = something to write; write = STATUS.MANUAL, or null to take it off
 */
export function attendanceChange(rec, present)
{
    const marked = Boolean(rec && MARK[rec.status]);
    if (marked === present)
    {
        return { change: false, write: null };
    }
    return { change: true, write: present ? STATUS.MANUAL : null };
}

/**
 * The lecturer's check per lecture: how many registered, how many people were counted in
 * the class photo, and whether the two fit (a lecture with no photo has no check).
 * @param {object[]} ordered - the lectures, in the sheet's order
 * @param {Object<string, Object<string, {status:string}>>} attendance - by session id, then email
 * @returns {(string|number)[][]} three rows, aligned with the sheet's columns
 */
function checkRows(ordered, attendance)
{
    const registered = ['', '', '', CHECK.REGISTERED];
    const inPhoto = ['', '', '', CHECK.IN_PHOTO];
    const result = ['', '', '', CHECK.RESULT];
    for (const s of ordered)
    {
        const n = Object.values(attendance[s.id] || {}).filter((r) => MARK[r.status]).length;
        const counted = s.headcount && typeof s.headcount.count === 'number' ? s.headcount.count : null;
        registered.push(n);
        inPhoto.push(counted === null ? '' : counted);
        result.push(counted === null ? '' : (compareWithScans(counted, n).suspicious ? CHECK.MISMATCH : CHECK.OK));
    }
    return [registered.concat(['']), inPhoto.concat(['']), result.concat([''])];
}

/**
 * The comments of one lesson as a sheet for the lecturer ("the lecturer gets an Excel with
 * the students' comments", lecture of 11 Nov 2026). Oldest first. An anonymous comment has
 * no name anywhere in the system, so the sheet says "anonymous".
 * @param {{createdAt:number, visibility:string, authorName?:string, fromLecturer?:boolean, text:string}[]} comments - the lesson's comments
 * @param {{time:string, from:string, visibility:string, text:string, anonymous:string, lecturer:string}} words - column titles and labels
 * @param {function(number):string} showTime - turns a time stamp into text
 * @returns {{header:string[], rows:string[][]}} the sheet
 */
export function commentsSheet(comments, words, showTime)
{
    const rows = comments.slice()
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
        .map((c) => [
            showTime(c.createdAt),
            c.fromLecturer ? words.lecturer : (c.authorName || words.anonymous),
            c.visibility,
            c.text
        ]);
    return { header: [words.time, words.from, words.visibility, words.text], rows: rows };
}

/**
 * May a student write a comment on this lesson right now?
 * Decision (after the lecture of 11 Nov 2026: "maybe he does not want you to play with the
 * phone... so he says, I want offline only"): the lecturer can switch live comments off for
 * a lesson; then students write only after the lesson has ended.
 * @param {?{endedAt:?number, commentsLive?:boolean}} session - the lesson
 * @returns {boolean} true when the comment box is open
 */
export function canCommentNow(session)
{
    if (!session)
    {
        return false;
    }
    return session.commentsLive !== false || session.endedAt !== null;
}

/**
 * Orders sessions by start time.
 * @param {{startedAt:number}} a - first
 * @param {{startedAt:number}} b - second
 * @returns {number} negative when a is first
 */
function byStart(a, b)
{
    return a.startedAt - b.startedAt;
}
