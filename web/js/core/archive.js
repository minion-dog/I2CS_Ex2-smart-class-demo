// =====================================================================
//  archive.js - "download everything" as one organised ZIP (pure logic)
// =====================================================================
// Our idea from the first SRS: one button that downloads all the lectures
// and all the assignments into an organised zip file. The page collects the
// data; this module decides the folders, the file names and the contents.
//
//   SmartClass-2026-11-25/
//     README.txt, class-list.csv, attendance.xlsx (added by the page)
//     lectures/01 2026-11-04 Intro/  attendance.csv (with "marked in photo"), photo-count.csv (numbers only)
//                                    comments.csv
//                                    polls-and-quizzes.csv (answer counts), quiz-<name>.csv (players)
//                                    transcript.txt summary.md lecturer-report.md
// The class photo is never exported (and is deleted when the lesson ends): no pictures of people are kept.
//     assignments/Ex2/  the lecturer's PDF, requirements.md (its text and the deadline),
//                       grades.csv (every student: on time / late / not submitted, grade)
//                       <email>/ link.txt feedback.md files/...
// The students' AI reviews are private (only each student reads his own), so they are not here.

import { scoreboard, answerCounts, isScored } from './quiz.js';
import { markedInPhoto, keptCount } from './faces.js';
import { dueMs, lateBy, notSubmitted, base64ToBytes } from './assignments.js';

/** Limits of names in the zip. */
export const ARCHIVE = Object.freeze({
    NAME_MAX: 60,
    BOM: '﻿',               // Excel opens UTF-8 CSV with Hebrew correctly only with this mark
    FORMULA_START: /^[=+\-@\t\r]/,       // Excel runs a cell that starts with one of these as a formula
    PLAIN_NUMBER: /^[+-]?\d+(\.\d+)?$/   // ...but a plain number such as -5 is safe and stays a number
});

/**
 * A safe file or folder name (no slashes, no control characters, not too long).
 * @param {string} name - any text
 * @returns {string} safe name ('_' when empty)
 */
export function safeName(name)
{
    const s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim()
        .replace(/^\.+/, '_').slice(0, ARCHIVE.NAME_MAX);
    return s || '_';
}

/**
 * CSV text for Excel (BOM, quotes where needed, CRLF).
 * @param {(string|number|null)[][]} rows - cells
 * @returns {string} csv
 */
export function csv(rows)
{
    const cell = (v) =>
    {
        const s = v === null || v === undefined ? '' : String(v);
        // A name, a comment or an answer that starts like a formula (=, +, -, @) would run when the
        // lecturer opens the file in Excel. It gets a ' in front, so Excel shows it as text.
        // A plain number such as -5 stays a number. (An idea of roneliyahu2001, a classmate.)
        if (typeof v === 'string' && ARCHIVE.FORMULA_START.test(s) && !ARCHIVE.PLAIN_NUMBER.test(s))
        {
            return '"\'' + s.replace(/"/g, '""') + '"';
        }
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return ARCHIVE.BOM + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Builds every file of the archive.
 * @param {object} d - collected data: {date, roster[], lectures[{session, attendance{}, comments[],
 *        quizzes[{title, questions, state, answers, key}], transcript[], photo}],
 *        assignments[{assignment, submissions[], pdf (base64 or null)}]}
 * @returns {{path:string, data:(string|Uint8Array)}[]} files (paths inside the zip)
 */
export function buildArchive(d)
{
    const root = 'SmartClass-' + d.date + '/';
    const files = [];
    const add = (path, data) => files.push({ path: root + path, data: data });
    add('README.txt', 'SmartClass export ' + d.date + '\r\n'
        + 'lectures/: one folder per lecture (attendance, photo count, comments, polls & quizzes, transcript, summary, lecturer report)\r\n'
        + 'assignments/: one folder per assignment (the PDF, grades with on time / late, each student\'s link, files, feedback)\r\n');
    add('class-list.csv', csv([['first', 'last', 'id', 'email', 'group', 'staff']].concat(
        d.roster.map((r) => [r.first, r.last, r.id, r.email, r.group, r.staff ? 'yes' : '']))));
    const sorted = d.lectures.slice().sort((a, b) => a.session.startedAt - b.session.startedAt);
    sorted.forEach((L, i) =>
    {
        const s = L.session;
        const dir = 'lectures/' + String(i + 1).padStart(2, '0') + ' ' + isoDate(s.startedAt) + ' ' + safeName(s.title) + '/';
        const att = Object.values(L.attendance || {});
        // while the lesson is open the photo exists; afterwards only its numbers do
        const kept = L.photo ? keptCount(L.photo, att, 0) : (s.headcount && s.headcount.v ? s.headcount : null);
        const version = kept ? kept.v : 0;
        add(dir + 'attendance.csv', csv([['email', 'name', 'status', 'time', 'marked in photo']].concat(
            att.map((r) => [r.email, r.name || '', r.status, isoTime(r.scannedAt), MARKED[markedInPhoto(r, version)]]))));
        if (kept)
        {
            add(dir + 'photo-count.csv', csv([['registered (scanned)', 'people in photo', 'marked themselves', 'said not in photo'],
                [kept.inPerson, kept.count, kept.confirmed, kept.notFound]]));
        }
        add(dir + 'comments.csv', csv([['time', 'visibility', 'from', 'text']].concat(
            (L.comments || []).map((c) => [isoTime(c.createdAt), c.visibility, c.fromLecturer ? 'lecturer' : (c.authorName || 'anonymous'), c.text]))));
        add(dir + 'polls-and-quizzes.csv', csv([['poll / quiz', 'question', 'answer', 'count', 'correct']].concat(
            (L.quizzes || []).flatMap((q) => q.questions.flatMap((x, i) => x.options.map((o, k) => [
                q.title, x.q, o, answerCounts(q.answers || [], i, x.options.length)[k], (q.key || [])[i] === k ? '✓' : ''
            ]))))));
        for (const q of L.quizzes || [])
        {
            if (isScored(q.key || []))
            {
                add(dir + 'quiz-' + safeName(q.title) + '.csv', quizCsv(q));     // players and points
            }
        }
        if ((L.transcript || []).length > 0)
        {
            add(dir + 'transcript.txt', L.transcript.slice().sort((a, b) => a.index - b.index).map((p) => p.text).join('\r\n\r\n'));
        }
        if (s.summary)
        {
            add(dir + 'summary.md', s.summary);
        }
        if (L.coach)
        {
            add(dir + 'lecturer-report.md', coachText(s.title, L.coach));
        }
    });
    for (const A of d.assignments)
    {
        const a = A.assignment;
        const dir = 'assignments/' + safeName(a.title) + '/';
        const due = dueMs(a);
        add(dir + 'requirements.md', '# ' + a.title + '\r\n\r\n' + (due > 0 ? 'Due: ' + isoTime(due) + '\r\n\r\n' : '') + (a.requirements || ''));
        if (A.pdf)
        {
            add(dir + pdfName(a), base64ToBytes(A.pdf));
        }
        const sentAt = (x) => x.receivedAt || x.submittedAt;         // the server's clock when there is one
        add(dir + 'grades.csv', csv([['email', 'name', 'submitted', 'on time', 'minutes late', 'grade', 'link']].concat(
            A.submissions.map((x) =>
            {
                const late = lateBy(a, sentAt(x));
                return [x.email, x.name || '', isoTime(sentAt(x)), due === 0 ? '' : (late > 0 ? 'late' : 'on time'),
                    late > 0 ? Math.ceil(late / 60000) : '', x.grade === undefined || x.grade === null ? '' : x.grade, x.repoUrl || ''];
            }),
            notSubmitted(d.roster, A.submissions).map((r) =>
                [r.email, ((r.first || '') + ' ' + (r.last || '')).trim(), '', 'not submitted', '', '', '']))));
        for (const x of A.submissions)
        {
            const sd = dir + safeName(x.email) + '/';
            if (x.repoUrl)
            {
                add(sd + 'link.txt', x.repoUrl);
            }
            if (x.feedback)
            {
                add(sd + 'feedback.md', x.feedback);
            }
            for (const f of x.files || [])
            {
                add(sd + 'files/' + safeName(f.name), String(f.text || ''));
            }
        }
    }
    return files;
}

/**
 * The file name of an assignment's PDF inside the zip.
 * @param {{title:string, pdf?:{name:string}}} a - assignment
 * @returns {string} a safe name that ends with .pdf
 */
function pdfName(a)
{
    const name = safeName((a.pdf && a.pdf.name) || a.title);
    return /\.pdf$/i.test(name) ? name : name + '.pdf';
}

/**
 * One quiz as a table: player, score, right answers, and each answer.
 * @param {object} q - {questions, state, answers, key}
 * @returns {string} csv
 */
function quizCsv(q)
{
    const n = q.questions.length;
    const starts = (q.state && q.state.starts) || [];
    const last = Math.min(n - 1, starts.length - 1);
    const board = scoreboard(q.answers || [], q.key || [], starts, q.questions.map((x) => x.seconds * 1000), last);
    const head = ['rank', 'name', 'score', 'right'].concat(q.questions.map((x, i) => 'Q' + (i + 1)));
    const rows = board.map((r) => [r.rank, r.name, r.score, r.right].concat(q.questions.map((x, i) =>
    {
        const a = (q.answers || []).find((y) => y.uid === r.uid && y.index === i);
        return a ? x.options[a.option] + (a.option === (q.key || [])[i] ? ' ✓' : '') : '';
    })));
    return csv([head].concat(rows));
}

/** The "marked in photo" column. */
const MARKED = Object.freeze({ yes: 'yes', 'not-found': 'not in photo', '': '' });

/**
 * The lecturer's report of a recorded lesson as text: the numbers, then the AI's part when there is one.
 * @param {string} title - the lesson's title
 * @param {{stats:?object, report:?object}} coach - as stored (ui/lesson-report.js)
 * @returns {string} markdown
 */
export function coachText(title, coach)
{
    const st = coach.stats || {};
    const show = (v) => (v === null || v === undefined ? '-' : String(v));
    const lines = ['# ' + title, '', '## Numbers',
        '- minutes: ' + show(st.minutes === null || st.minutes === undefined ? null : Math.round(st.minutes)),
        '- words per minute: ' + show(st.wpm),
        '- filler words per minute: ' + show(st.fillersPerMin),
        '- repeated words per minute: ' + show(st.repeatsPerMin),
        '- questions asked: ' + show(st.questions)];
    const r = coach.report;
    if (r)
    {
        if (r.summary)
        {
            lines.push('', '## Summary', r.summary);
        }
        for (const [key, head] of [['good', 'What went well'], ['improve', 'What to improve'], ['unclear', 'Unclear moments'],
            ['promises', 'Promised and not done'], ['language', 'Language']])
        {
            if (Array.isArray(r[key]) && r[key].length > 0)
            {
                lines.push('', '## ' + head, ...r[key].map((x) => '- ' + x));
            }
        }
    }
    return lines.join('\r\n') + '\r\n';
}

/**
 * yyyy-mm-dd of a time.
 * @param {number} ms - time
 * @returns {string} date
 */
function isoDate(ms)
{
    const d = new Date(ms || 0);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/**
 * yyyy-mm-dd hh:mm of a time ('' when missing).
 * @param {number} ms - time
 * @returns {string} date and time
 */
function isoTime(ms)
{
    if (!ms)
    {
        return '';
    }
    const d = new Date(ms);
    return isoDate(ms) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
