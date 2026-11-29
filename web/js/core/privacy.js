// =====================================================================
//  privacy.js - what is taken out of a student's work before the AI reads it (pure logic)
// =====================================================================
// Idea: Maayan Cohen, a classmate (29 Nov 2026): before a student's work goes to the AI,
// the student's ID number is stripped from it. Students write their ID on every submission
// (the first page of a PDF, the top of a code file, a README), and the AI does not need it.
//
// Taken out, each replaced by a short tag so the AI still sees that something was there:
//   - ID numbers: 9 digits that pass the Israeli ID check digit ("214790719", "21479071-9"),
//     and any 5 to 9 digits written right after a label: ת"ז, ת.ז., תעודת זהות, מספר סטודנט,
//     ID, I.D., Student ID ("ID: 12345678" is an ID even when its check digit is wrong);
//   - e-mail addresses;
//   - Israeli phone numbers (050-1234567, +972 50 123 4567, 03-1234567);
//   - the student's own name, each word of it, as a whole word, written as in the account.
// Nothing else in the work is changed: the code stays code. The page tells the student what
// was taken out, so it is clear what the AI did and did not see.

/** Tags and limits. */
export const PRIVACY = Object.freeze({
    ID_TAG: '[ID]',
    EMAIL_TAG: '[EMAIL]',
    PHONE_TAG: '[PHONE]',
    NAME_TAG: '[NAME]',
    MIN_NAME: 3                 // shorter words of a name are left (two letters would hit ordinary words)
});

// A word character in any language (Hebrew too), for "whole word" matching.
const NOT_WORD_BEFORE = '(?<![\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';
// The labels students write before an ID number. Hebrew quote marks come in many forms: " ״ ' ׳ .
// English labels are matched as written ("ID", "I.D.", "Student ID", "id number"): a lone
// lower-case "id" is a name in code ({ id: 12345 }), not a person's ID.
const ID_LABEL = '(?:ת\\s?["״\'׳.]?\\s?ז\\.?|תעודת\\s+זהות|מספר\\s+(?:סטודנט|זהות)|מס[\'׳.]?\\s*(?:סטודנט|זהות)'
    + '|(?<![\\p{L}\\p{N}_])(?:[Ss]tudent\\s*(?:ID|Id|id)|I\\.\\s?D\\.?|ID(?:\\s*(?:[Nn]umber|[Nn]o\\.?|#))?|[Ii]d\\s+(?:[Nn]umber|[Nn]o\\.?))(?![\\p{L}\\p{N}_]))';
// label, then ":" / "-" / "#" / spaces, then 5 to 9 digits (maybe with single spaces or dashes inside)
const LABELLED = new RegExp('(' + ID_LABEL + ')(\\s*[:：#\\-–]?\\s*)(\\d(?:[ \\-]?\\d){4,8})' + NOT_WORD_AFTER, 'gu');
const NINE = /(?<![\d\p{L}_])(\d{8})-?(\d)(?![\d\p{L}_])/gu;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE = /(?<![\d+])(?:\+972[\s-]?|0)(?:5\d|[2-489]|7\d)[\s-]?\d{3}[\s-]?\d{4}(?!\d)/g;

/**
 * Tells whether 5 to 9 digits are a valid Israeli ID number (the last digit is a check digit:
 * every second digit is doubled, the digits of the products are added, the sum ends in 0).
 * @param {string} digits - the number, digits only (a shorter number is padded with zeros in front)
 * @returns {boolean} true when the check digit fits
 */
export function israeliIdValid(digits)
{
    const s = String(digits);
    if (!/^\d{5,9}$/.test(s))
    {
        return false;
    }
    const nine = s.padStart(9, '0');
    if (/^0+$/.test(nine))
    {
        return false;
    }
    let sum = 0;
    for (let i = 0; i < 9; i++)
    {
        let d = Number(nine[i]) * ((i % 2) + 1);
        if (d > 9)
        {
            d -= 9;
        }
        sum += d;
    }
    return sum % 10 === 0;
}

/**
 * Takes the personal details out of a text before it goes to the AI.
 * @param {string} text - the student's work (code, README, the text of a PDF)
 * @param {?{name?:string, email?:string}} me - the student (his name and e-mail are taken out too)
 * @returns {{text:string, removed:{ids:number, emails:number, phones:number, names:number}}}
 *          the clean text, and how many of each were taken out
 */
export function stripPersonal(text, me)
{
    const removed = { ids: 0, emails: 0, phones: 0, names: 0 };
    let out = String(text === null || text === undefined ? '' : text);

    // e-mails first: an address may hold digits that look like an ID, or the name. The
    // student's own address goes whatever its shape (a school address may have no ".com")
    const own = me && typeof me.email === 'string' ? me.email.trim() : '';
    if (own.includes('@'))
    {
        out = out.replace(new RegExp(escapeRe(own), 'gi'), () =>
        {
            removed.emails++;
            return PRIVACY.EMAIL_TAG;
        });
    }
    out = out.replace(EMAIL, () =>
    {
        removed.emails++;
        return PRIVACY.EMAIL_TAG;
    });
    // a number right after an ID label: always an ID, whatever its check digit
    out = out.replace(LABELLED, (all, label, gap, number) =>
    {
        const digits = number.replace(/[ \-]/g, '');
        if (digits.length < 5 || digits.length > 9)
        {
            return all;
        }
        removed.ids++;
        return label + gap + PRIVACY.ID_TAG;
    });
    // nine digits that pass the check digit, anywhere ("21479071-9" too)
    out = out.replace(NINE, (all, first, last) =>
    {
        if (!israeliIdValid(first + last))
        {
            return all;
        }
        removed.ids++;
        return PRIVACY.ID_TAG;
    });
    out = out.replace(PHONE, () =>
    {
        removed.phones++;
        return PRIVACY.PHONE_TAG;
    });
    for (const word of nameWords(me))
    {
        const re = new RegExp(NOT_WORD_BEFORE + escapeRe(word) + NOT_WORD_AFTER, 'gu');
        out = out.replace(re, () =>
        {
            removed.names++;
            return PRIVACY.NAME_TAG;
        });
    }
    return { text: out, removed: removed };
}

/**
 * How many details were taken out, in all.
 * @param {{ids:number, emails:number, phones:number, names:number}} removed - from stripPersonal
 * @returns {number} the total
 */
export function removedCount(removed)
{
    if (!removed)
    {
        return 0;
    }
    return (removed.ids || 0) + (removed.emails || 0) + (removed.phones || 0) + (removed.names || 0);
}

/**
 * Adds up what was taken out of several texts.
 * @param {{ids:number, emails:number, phones:number, names:number}[]} list - from stripPersonal
 * @returns {{ids:number, emails:number, phones:number, names:number}} the sums
 */
export function addRemoved(list)
{
    const sum = { ids: 0, emails: 0, phones: 0, names: 0 };
    for (const r of list)
    {
        for (const k of Object.keys(sum))
        {
            sum[k] += r && r[k] ? r[k] : 0;
        }
    }
    return sum;
}

/**
 * The words of the student's name that are taken out: as written in the account, and long
 * enough not to hit ordinary words. The part of the e-mail before "@" is one of them too
 * (an address is taken out whole anyway; this catches "dana.levi" written alone).
 * @param {?{name?:string, email?:string}} me - the student
 * @returns {string[]} words, longest first
 */
function nameWords(me)
{
    const words = new Set();
    const name = me && typeof me.name === 'string' ? me.name : '';
    for (const w of name.split(/[\s,.()\-]+/u))
    {
        if (w.length >= PRIVACY.MIN_NAME)
        {
            words.add(w);
        }
    }
    const email = me && typeof me.email === 'string' ? me.email : '';
    const local = email.includes('@') ? email.split('@')[0] : '';
    if (local.length >= PRIVACY.MIN_NAME + 2)
    {
        words.add(local);
    }
    return Array.from(words).sort((a, b) => b.length - a.length);
}

/**
 * Escapes a text for use inside a regular expression.
 * @param {string} s - text
 * @returns {string} escaped text
 */
function escapeRe(s)
{
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
