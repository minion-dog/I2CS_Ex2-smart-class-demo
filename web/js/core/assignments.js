// =====================================================================
//  assignments.js - homework rules (pure logic, unit tested)
// =====================================================================
// Decision (ours, 28 Nov 2026): an assignment is given the way a lecturer
// really gives one: upload the PDF and set the deadline (it can be moved
// later). The AI check belongs to the STUDENT, before submitting, so nobody
// hands in half-done work; the lecturer only sees submissions, on time or
// late, and gives the grade. Ideas seen in classmates' projects and liked by
// us: editable deadline and "late by" (KfirZus), a private check before
// submitting (Tzoofe), the review goes to the student (shiral2571-alt).
//
// Storage:
//   assignment  { title, requirements (the PDF's text, for the AI), dueAt (ms, 0 = none),
//                 due ('YYYY-MM-DD', for old data and the Android app), pdf {name, size, parts} }
//   pdf parts   base64 text cut into pieces (a Firestore document holds 1 MB at most)
//   checks      { day, n } per student and assignment: AI checks used today
//   digest      one anonymous sentence per student ("what this work contains"),
//               written by the AI during a check; the next student's check compares with them

/** Limits. */
export const HW = Object.freeze({
    PDF_MAX_BYTES: 5 * 1024 * 1024,     // the assignment sheet
    PART_CHARS: 700000,                 // base64 characters per stored piece (under Firestore's 1 MB)
    REQUIREMENTS_CHARS: 60000,          // text of the sheet kept for the AI
    CHECKS_PER_DAY: 5,                  // AI checks per student, per assignment, per day
    DIGEST_CHARS: 400,                  // one anonymous sentence about a submission
    DIGEST_PEERS: 20,                   // how many other sentences a check compares with
    SOON_MS: 24 * 3600 * 1000,          // "due soon" = the last day
    DAY_MS: 24 * 3600 * 1000
});

/** Answers of the AI check per requirement. */
export const STATUS = Object.freeze({ MET: 'met', PARTLY: 'partly', MISSING: 'missing' });

const STATUSES = new Set([STATUS.MET, STATUS.PARTLY, STATUS.MISSING]);

/**
 * The deadline in milliseconds. New assignments keep dueAt; old ones (and the
 * Android form) keep only a date, which counts until the end of that day.
 * @param {{dueAt?:number, due?:string}} a - assignment
 * @returns {number} ms since 1970, or 0 when there is no deadline
 */
export function dueMs(a)
{
    if (a && typeof a.dueAt === 'number' && a.dueAt > 0)
    {
        return a.dueAt;
    }
    return dueFromInputs(a ? a.due : '', '23:59');
}

/**
 * Turns the form's date and time into a deadline (local time).
 * @param {string} date - 'YYYY-MM-DD' ('' = no deadline)
 * @param {string} time - 'HH:MM' ('' = 23:59)
 * @returns {number} ms since 1970, or 0
 */
export function dueFromInputs(date, time)
{
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || '').trim());
    if (!d)
    {
        return 0;
    }
    const t = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim());
    const hours = t ? Number(t[1]) : 23;
    const minutes = t ? Number(t[2]) : 59;
    const ms = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), hours, minutes, 0, 0).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

/**
 * The form values of a deadline (to edit it).
 * @param {number} ms - deadline, 0 = none
 * @returns {{date:string, time:string}} 'YYYY-MM-DD' and 'HH:MM' in local time
 */
export function dueInputs(ms)
{
    if (!ms)
    {
        return { date: '', time: '' };
    }
    const d = new Date(ms);
    const two = (n) => String(n).padStart(2, '0');
    return {
        date: d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()),
        time: two(d.getHours()) + ':' + two(d.getMinutes())
    };
}

/**
 * How late a submission is.
 * @param {object} a - assignment
 * @param {number} submittedAt - ms
 * @returns {number} ms after the deadline; 0 = on time or no deadline
 */
export function lateBy(a, submittedAt)
{
    const due = dueMs(a);
    if (due === 0 || !submittedAt || submittedAt <= due)
    {
        return 0;
    }
    return submittedAt - due;
}

/**
 * Where "now" is relative to the deadline.
 * @param {object} a - assignment
 * @param {number} now - ms
 * @returns {{state:string, ms:number}} state: 'none' | 'open' | 'soon' (last day) | 'over'; ms left or passed
 */
export function timeLeft(a, now)
{
    const due = dueMs(a);
    if (due === 0)
    {
        return { state: 'none', ms: 0 };
    }
    if (now > due)
    {
        return { state: 'over', ms: now - due };
    }
    return { state: due - now <= HW.SOON_MS ? 'soon' : 'open', ms: due - now };
}

/**
 * A length of time as one rounded number and a unit, for labels like "late by 3 hours".
 * @param {number} ms - length
 * @returns {{n:number, unit:string}} unit: 'minutes' | 'hours' | 'days'
 */
export function span(ms)
{
    const minutes = Math.max(1, Math.round(ms / 60000));
    if (minutes < 60)
    {
        return { n: minutes, unit: 'minutes' };
    }
    const hours = Math.round(minutes / 60);
    if (hours < 48)
    {
        return { n: hours, unit: 'hours' };
    }
    return { n: Math.round(hours / 24), unit: 'days' };
}

/**
 * A title from the PDF's file name: no extension, separators become spaces.
 * @param {string} name - e.g. "Ex2_smart-class.pdf"
 * @returns {string} e.g. "Ex2 smart-class"
 */
export function titleFromFile(name)
{
    return String(name || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/**
 * Cuts a long text into pieces.
 * @param {string} text - e.g. a PDF as base64
 * @param {number} size - characters per piece
 * @returns {string[]} pieces, in order
 */
export function splitParts(text, size)
{
    const out = [];
    for (let i = 0; i < text.length; i += size)
    {
        out.push(text.slice(i, i + size));
    }
    return out;
}

/**
 * Bytes to base64 (in pieces, so a big file does not overflow the call stack).
 * @param {Uint8Array} bytes - file content
 * @returns {string} base64
 */
export function bytesToBase64(bytes)
{
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step)
    {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(binary);
}

/**
 * Base64 to bytes.
 * @param {string} base64 - text
 * @returns {Uint8Array} bytes
 */
export function base64ToBytes(base64)
{
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++)
    {
        out[i] = binary.charCodeAt(i);
    }
    return out;
}

/**
 * The day number used for the daily limit (UTC, the same on every device and on the server).
 * @param {number} ms - time
 * @returns {number} days since 1970
 */
export function dayNumber(ms)
{
    return Math.floor(ms / HW.DAY_MS);
}

/**
 * AI checks already used today.
 * @param {{day:number, n:number}|null} counter - the stored counter
 * @param {number} now - ms
 * @returns {number} used today
 */
export function checksUsed(counter, now)
{
    if (!counter || counter.day !== dayNumber(now))
    {
        return 0;
    }
    return Number(counter.n) || 0;
}

/**
 * The counter after one more check, or null when today's limit is reached.
 * @param {{day:number, n:number}|null} counter - the stored counter
 * @param {number} now - ms
 * @param {number} limit - checks per day
 * @returns {{day:number, n:number}|null} the next counter
 */
export function nextCounter(counter, now, limit)
{
    const used = checksUsed(counter, now);
    if (used >= limit)
    {
        return null;
    }
    return { day: dayNumber(now), n: used + 1 };
}

/**
 * Reads the AI check's JSON answer into a clean object. The model may wrap the JSON in a
 * code fence or leave fields out; anything that is not usable becomes empty.
 * @param {string} text - the model's answer
 * @returns {{requirements:{req:string,status:string,where:string}[], fix:string[], quality:string[],
 *            compare:string, next:string[], summary:string}|null} the check, or null when unreadable
 */
export function parseCheck(text)
{
    const raw = String(text || '');
    const from = raw.indexOf('{');
    const to = raw.lastIndexOf('}');
    if (from < 0 || to <= from)
    {
        return null;
    }
    let data;
    try
    {
        data = JSON.parse(raw.slice(from, to + 1));
    }
    catch (e)
    {
        return null;
    }
    if (!data || typeof data !== 'object')
    {
        return null;
    }
    const requirements = list(data.requirements, 40).map((r) =>
    {
        const item = r && typeof r === 'object' ? r : { req: r };
        const status = String(item.status || '').toLowerCase();
        return {
            req: clip(item.req, 300),
            status: STATUSES.has(status) ? status : STATUS.PARTLY,
            where: clip(item.where, 200)
        };
    }).filter((r) => r.req !== '');
    const out = {
        requirements: requirements,
        fix: strings(data.fix, 12, 400),
        quality: strings(data.quality, 8, 400),
        compare: clip(data.class !== undefined ? data.class : data.compare, 900),
        next: strings(data.next, 5, 400),
        summary: clip(data.summary, HW.DIGEST_CHARS)
    };
    if (out.requirements.length === 0 && out.fix.length === 0 && out.quality.length === 0 && out.compare === '')
    {
        return null;
    }
    return out;
}

/**
 * Counts how many requirements are met (for the "8 of 11" line; it is not a grade).
 * @param {{requirements:{status:string}[]}} check - from parseCheck
 * @returns {{met:number, partly:number, missing:number, total:number}} counts
 */
export function checkScore(check)
{
    const out = { met: 0, partly: 0, missing: 0, total: 0 };
    for (const r of check.requirements)
    {
        out[r.status]++;
        out.total++;
    }
    return out;
}

/**
 * Students on the class list who did not submit yet.
 * @param {{email:string}[]} roster - the class list
 * @param {{email:string}[]} submissions - submissions of one assignment
 * @returns {object[]} roster entries with no submission
 */
export function notSubmitted(roster, submissions)
{
    const done = new Set(submissions.map((s) => s.email));
    return roster.filter((r) => !r.staff && !done.has(r.email));
}

/**
 * A random id for an anonymous digest line (not linked to the account).
 * @returns {string} 32 hex characters
 */
export function randomId()
{
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Makes a short clean string.
 * @param {any} v - value
 * @param {number} max - characters kept
 * @returns {string} text
 */
function clip(v, max)
{
    if (v === undefined || v === null || typeof v === 'object')
    {
        return '';
    }
    return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Makes an array out of anything.
 * @param {any} v - value
 * @param {number} max - items kept
 * @returns {any[]} array
 */
function list(v, max)
{
    return Array.isArray(v) ? v.slice(0, max) : [];
}

/**
 * Makes a list of short clean strings.
 * @param {any} v - value
 * @param {number} max - items kept
 * @param {number} chars - characters kept per item
 * @returns {string[]} strings
 */
function strings(v, max, chars)
{
    return list(v, max).map((s) => clip(s, chars)).filter((s) => s !== '');
}
