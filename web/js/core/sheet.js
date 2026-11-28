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

/**
 * Builds the table.
 * @param {object[]} roster - entries from rosterFromRows (staff rows are left out)
 * @param {{id:string,title:string,startedAt:number,headcount?:?{count:number}}[]} sessions - the lectures
 * @param {Object<string, Object<string, {status:string}>>} attendance - by session id, then email
 * @returns {{header:string[], rows:(string|number)[][], summary:(string|number)[][]}} the table: rows = one
 *          per student; summary = the three check rows (registered, in the photo, check) under them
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
    return { header: header, rows: rows, summary: checkRows(ordered, attendance) };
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
