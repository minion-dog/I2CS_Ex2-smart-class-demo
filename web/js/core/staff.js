// =====================================================================
//  staff.js - who is a lecturer, and this phone's own number (pure logic)
// =====================================================================
// Decision (ours, 29 Nov 2026, the day the site stopped being a demo):
//   1. A lecturer is any Google account whose e-mail is on the "Lecturers"
//      list. A lecturer adds an e-mail to the list and removes it on the
//      lecturer's page; nobody opens the Firebase console for that. Only the
//      first lecturer is made by hand, once (docs/SETUP_HE.md).
//   2. One phone, one student per lesson. The phone keeps a random number of
//      its own; after a scan the lesson remembers "this phone = this student",
//      and a second account that scans from the same phone is refused.
//      The idea of a lock per device comes from another team of the course
//      (GitHub user Ran-python); the code here is ours.
//      What it does not stop: clearing the browser's data gives the phone a
//      new number. That is why it is an extra check next to the class photo,
//      not instead of it.

/** Tuning constants. */
export const STAFF = Object.freeze({
    PHONE_KEY: 'smartclass-phone',      // where the phone's number is kept (localStorage)
    PHONE_HEX: 32,                      // letters of the number (16 random bytes)
    EMAIL_MAX: 120
});

const EMAIL = /^[^@/\s]+@[^@/\s]+\.[^@/\s]+$/;      // the same shape the security rules accept
const PHONE = /^[0-9a-f]{32}$/;

/**
 * Cleans an e-mail that somebody typed: no spaces around it, lower case
 * (Google sign-in gives e-mails in lower case, and the rules compare in lower case).
 * @param {string} text - what was typed
 * @returns {string} the e-mail, or '' when it does not look like one
 */
export function cleanEmail(text)
{
    const email = String(text || '').trim().toLowerCase();
    return email.length <= STAFF.EMAIL_MAX && EMAIL.test(email) ? email : '';
}

/**
 * Splits a full name into the class list's first and last name: the first word, and the rest.
 * @param {string} full - e.g. "Dana Levi" or "דנה בת שבע לוי"
 * @returns {{first:string, last:string}} the two parts ('' when missing)
 */
export function splitName(full)
{
    const name = String(full || '').trim().replace(/\s+/g, ' ');
    const space = name.indexOf(' ');
    return space < 0 ? { first: name, last: '' } : { first: name.slice(0, space), last: name.slice(space + 1) };
}

/**
 * The class-list entry of a student that the lecturer adds by hand or from a request to join.
 * @param {string} name - the full name
 * @param {string} email - the e-mail of the student's Google account
 * @returns {{first:string, last:string, id:string, email:string, group:string, staff:boolean}} the entry
 */
export function rosterEntry(name, email)
{
    const parts = splitName(name);
    return { first: parts.first || cleanEmail(email).split('@')[0], last: parts.last, id: '', email: cleanEmail(email), group: '', staff: false };
}

/**
 * What the sign-in page shows to an account that is not on the class list, by its request.
 * @param {?{status:string}} request - the account's own request to join, or null
 * @returns {string} 'ask' (no request yet) | 'waiting' | 'added' | 'refused' (it may ask again)
 */
export function joinStep(request)
{
    if (!request)
    {
        return 'ask';
    }
    return { pending: 'waiting', ok: 'added', no: 'refused' }[request.status] || 'ask';
}

/**
 * Turns the documents of staff/ into the rows of the "Lecturers" list.
 * A document's name is an e-mail (added on the site) or an account's uid (made by hand
 * in the Firebase console). My own account may have both: it is shown once.
 * @param {{id:string, addedBy?:string, addedAt?:number|null}[]} docs - the documents
 * @param {{uid:string, email:string}} me - the signed-in lecturer
 * @returns {{id:string, email:string, addedBy:string, addedAt:number|null, me:boolean, canRemove:boolean}[]}
 *          rows: me first, then by e-mail; canRemove = the rules allow removing it on the site
 */
export function lecturerRows(docs, me)
{
    const rows = [];
    const mineByEmail = docs.some((d) => d.id === me.email);
    for (const d of docs)
    {
        const byEmail = d.id.includes('@');
        const mine = d.id === me.email || d.id === me.uid;
        if (d.id === me.uid && mineByEmail)
        {
            continue;                   // my account twice: the e-mail row is enough
        }
        rows.push({
            id: d.id,
            email: byEmail ? d.id : (mine ? me.email : ''),
            addedBy: d.addedBy || '',
            addedAt: typeof d.addedAt === 'number' ? d.addedAt : null,
            me: mine,
            canRemove: byEmail && !mine
        });
    }
    return rows.sort((a, b) => (a.me === b.me ? (a.email || a.id).localeCompare(b.email || b.id) : (a.me ? -1 : 1)));
}

/**
 * This phone's own number: read from the phone, or made now and kept.
 * @param {?{getItem:function(string):?string, setItem:function(string,string):void}} storage - localStorage, or null
 * @param {function(Uint8Array):void} fillRandom - crypto.getRandomValues
 * @returns {string} 32 hex letters; '' when the phone cannot keep a number (private window): then there is no lock
 */
export function phoneId(storage, fillRandom)
{
    if (!storage)
    {
        return '';
    }
    try
    {
        const kept = storage.getItem(STAFF.PHONE_KEY);
        if (kept && PHONE.test(kept))
        {
            return kept;
        }
        const bytes = new Uint8Array(STAFF.PHONE_HEX / 2);
        fillRandom(bytes);
        const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        storage.setItem(STAFF.PHONE_KEY, id);
        return storage.getItem(STAFF.PHONE_KEY) === id ? id : '';
    }
    catch (e)
    {
        return '';
    }
}

/**
 * Decides what the "is this phone free?" answer means for a scan. A scan is refused only
 * when the server SHOWED that another student holds this phone. No answer, an error, a
 * server that does not know the question: the scan goes on (the lock is an extra check
 * and must never be the reason that a student in the room cannot register).
 * @param {?{exists:boolean, uid?:string}} lock - the phone's document in this lesson; null = no answer
 * @param {string} myUid - the account that scans
 * @returns {string} 'used' (another student registered from this phone) | 'free' (write the lock after the scan)
 *          | 'mine' (my own lock is there) | 'unknown' (go on without the lock)
 */
export function phoneState(lock, myUid)
{
    if (lock === null || typeof lock !== 'object')
    {
        return 'unknown';
    }
    if (!lock.exists)
    {
        return 'free';
    }
    if (typeof lock.uid !== 'string' || lock.uid === '')
    {
        return 'unknown';
    }
    return lock.uid === myUid ? 'mine' : 'used';
}
