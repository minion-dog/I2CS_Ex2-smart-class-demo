// =====================================================================
//  courses.js - several courses for one lecturer (decision 64)
// =====================================================================
// Maor, 30 Nov 2026: "a teacher can also be a teacher to some courses, not just 1". Every lesson
// and assignment belongs to a course, and every student on the class list says which courses he
// is in. The course that existed before (one per site) is the course "main": a lesson, an
// assignment or a student with no course belongs to it, so nothing old has to be rewritten.

/** The course of everything made before there were several. */
export const MAIN = 'main';

/** Limits of a course. */
export const COURSES = Object.freeze({
    ID: /^[0-9A-Za-z]{1,40}$/,     // an id is letters and digits only (it goes into addresses)
    MAX: 30                        // courses a student can be in
});

/**
 * The course a lesson or an assignment belongs to.
 * @param {?{course?:string}} item - a lesson or an assignment
 * @returns {string} its course's id ('main' for one made before there were courses)
 */
export function courseOf(item)
{
    const c = item && typeof item.course === 'string' ? item.course : '';
    return COURSES.ID.test(c) ? c : MAIN;
}

/**
 * The courses a student of the class list is in.
 * @param {?{courses?:string[]}} entry - his class-list entry
 * @returns {string[]} course ids (['main'] for an entry from before there were courses)
 */
/** Where a phone keeps the courses it joined by a lesson's QR code (Maor, 30 Nov 2026). */
const JOINED_KEY = 'smartclass-joined-courses';

/**
 * The courses this phone joined by scanning a lesson's QR code (kept in this browser).
 * @returns {string[]} course ids
 */
export function joinedCourses()
{
    try
    {
        const list = JSON.parse(localStorage.getItem(JOINED_KEY) || '[]');
        return Array.isArray(list) ? list.filter((c) => typeof c === 'string' && COURSES.ID.test(c)).slice(0, COURSES.MAX) : [];
    }
    catch (e)
    {
        return [];
    }
}

/**
 * Keeps the course of the lesson's QR code this phone opened (index.html?course=...), so the
 * student's page shows that course and its lesson, even when the class list has him in another one.
 * @param {string} cid - the course in the address
 */
export function rememberJoined(cid)
{
    if (typeof cid !== 'string' || !COURSES.ID.test(cid))
    {
        return;
    }
    try
    {
        const list = joinedCourses();
        if (!list.includes(cid))
        {
            localStorage.setItem(JOINED_KEY, JSON.stringify(list.concat([cid]).slice(-COURSES.MAX)));
        }
    }
    catch (e)
    {
        // no storage (a private window): the class list alone decides
    }
}

/**
 * Forgets a course this phone opened by a QR code (the lecturer was asked).
 * @param {string} cid - the course
 */
export function forgetJoined(cid)
{
    try
    {
        localStorage.setItem(JOINED_KEY, JSON.stringify(joinedCourses().filter((c) => c !== cid)));
    }
    catch (e)
    {
        // no storage: nothing was kept
    }
}

export function coursesOf(entry)
{
    const list = entry && Array.isArray(entry.courses) ? entry.courses.filter((c) => typeof c === 'string' && COURSES.ID.test(c)) : [];
    return list.length > 0 ? [...new Set(list)].slice(0, COURSES.MAX) : [MAIN];
}

/**
 * Is this student in the course?
 * @param {?{courses?:string[]}} entry - his class-list entry
 * @param {string} cid - the course
 * @returns {boolean} true when he is
 */
export function inCourse(entry, cid)
{
    return coursesOf(entry).includes(cid);
}

/**
 * Saving one course's class list must not touch the other courses' students. Works out what to
 * write: a student who stays or joins gets this course added to his courses; one who left this
 * course loses it, and his entry is deleted only when no course is left.
 * @param {object[]} old - every entry on the class list now
 * @param {object[]} fresh - the new list of THIS course (from rosterFromRows or by hand)
 * @param {string} cid - the course whose list it is
 * @returns {{put:object[], drop:string[]}} entries to write (whole) and e-mails to delete
 */
export function mergeRoster(old, fresh, cid)
{
    const before = new Map(old.map((e) => [e.email, e]));
    const now = new Set(fresh.map((e) => e.email));
    const put = [];
    const drop = [];
    for (const e of fresh)
    {
        const had = before.get(e.email);
        const courses = had ? coursesOf(had) : [];
        put.push(Object.assign({}, e, { courses: courses.includes(cid) ? courses : courses.concat([cid]) }));
    }
    for (const e of old)
    {
        if (now.has(e.email) || !inCourse(e, cid))
        {
            continue;                       // still here, or not in this course: left as it is
        }
        const rest = coursesOf(e).filter((c) => c !== cid);
        if (rest.length === 0)
        {
            drop.push(e.email);
        }
        else
        {
            put.push(Object.assign({}, e, { courses: rest }));
        }
    }
    return { put: put, drop: drop };
}

/**
 * The course a page shows first: the one chosen last on this device if it still exists,
 * otherwise the course of the open lesson, otherwise the first.
 * @param {{id:string}[]} courses - the courses this person has
 * @param {string} saved - the id chosen last on this device ('' when none)
 * @param {string} [openCourse] - the course of a lesson that is open now ('' when none)
 * @returns {string} a course id (MAIN when there are none)
 */
export function pickCourse(courses, saved, openCourse = '')
{
    const ids = courses.map((c) => c.id);
    if (openCourse && ids.includes(openCourse))
    {
        return openCourse;
    }
    if (saved && ids.includes(saved))
    {
        return saved;
    }
    return ids[0] || MAIN;
}

/**
 * The colours of the course band (Maor, 30 Nov 2026: "each class has a different colour, created
 * once at random, and stays; it could be the same, but rarely"). Twelve dark colours, each with
 * white text at 5:1 or more (checked by TC-MCR-5); the first course keeps the site's green.
 */
export const COURSE_COLORS = Object.freeze(['#0f7b6c', '#1f5fa8', '#6b46c1', '#a8326e', '#a24a17', '#2e7d32',
    '#0d6e8a', '#8b3f9e', '#9b2c2c', '#4b6420', '#3d5a80', '#7a5200']);

/**
 * A course's colour: chosen by its id, so it is random for a new course and the same on every
 * device and every day, with no storage.
 * @param {string} cid - the course
 * @returns {string} a colour from COURSE_COLORS
 */
export function courseColor(cid)
{
    if (!cid || cid === MAIN)
    {
        return COURSE_COLORS[0];
    }
    let h = 2166136261;                     // FNV-1a over the id's letters
    for (let i = 0; i < cid.length; i++)
    {
        h ^= cid.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return COURSE_COLORS[1 + (h % (COURSE_COLORS.length - 1))];
}
