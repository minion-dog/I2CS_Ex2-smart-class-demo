// =====================================================================
//  schedule.js - lectures start by themselves at the set times
// =====================================================================
// From our first SRS (v1): "a session starts automatically at the lecture
// times, and a notification is sent when the lecture starts". The lecturer
// types the weekly times once (no Moodle connection). The lecturer's page on
// the classroom computer opens the lecture when its time comes; students'
// phones show "the lecture started".

/** Timetable settings. */
export const SCHEDULE = Object.freeze({
    EARLY_MIN: 5,              // open the lecture up to 5 minutes before it starts
    MAX_SLOTS: 20,
    TIME: /^([01]\d|2[0-3]):([0-5]\d)$/
});

/**
 * Minutes since midnight of "HH:MM".
 * @param {string} hhmm - time
 * @returns {number} minutes, or NaN when the text is not a time
 */
export function minutes(hhmm)
{
    const m = SCHEDULE.TIME.exec(String(hhmm || '').trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/**
 * Keeps only correct slots: a weekday 0-6 (Sunday = 0), a start before the end.
 * @param {{day:number, start:string, end:string, title:string}[]} slots - typed by the lecturer
 * @returns {{day:number, start:string, end:string, title:string}[]} clean slots
 */
export function cleanSlots(slots)
{
    return (slots || [])
        .map((s) => ({ day: Number(s.day), start: String(s.start || '').trim(), end: String(s.end || '').trim(), title: String(s.title || '').trim().slice(0, 120) }))
        .filter((s) => Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 && minutes(s.start) < minutes(s.end))
        .slice(0, SCHEDULE.MAX_SLOTS);
}

/**
 * The slot that should be running now, if any.
 * @param {object[]} slots - clean slots
 * @param {Date} now - local time
 * @returns {object|null} the slot
 */
export function slotNow(slots, now)
{
    const day = now.getDay();
    const m = now.getHours() * 60 + now.getMinutes();
    return slots.find((s) => s.day === day && m >= minutes(s.start) - SCHEDULE.EARLY_MIN && m < minutes(s.end)) || null;
}

/**
 * Decides whether to open a lecture by itself now.
 * @param {object[]} slots - clean slots
 * @param {{startedAt:number, endedAt:number|null}[]} sessions - existing lectures
 * @param {Date} now - local time
 * @returns {object|null} the slot to open, or null (nothing due, a lecture is open, or this slot already ran today)
 */
export function dueSlot(slots, sessions, now)
{
    const slot = slotNow(slots, now);
    if (slot === null || sessions.some((s) => s.endedAt === null))
    {
        return null;
    }
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    const slotStart = from.getTime() + (minutes(slot.start) - SCHEDULE.EARLY_MIN) * 60000;
    const ranToday = sessions.some((s) => s.startedAt >= slotStart);
    return ranToday ? null : slot;
}

/**
 * Tells which lectures were opened since the last look (for "the lecture started").
 * @param {Set<string>} known - open lecture ids already seen
 * @param {{id:string, endedAt:number|null}[]} sessions - lectures now
 * @returns {string[]} ids of newly opened lectures
 */
export function newlyOpened(known, sessions)
{
    return sessions.filter((s) => s.endedAt === null && !known.has(s.id)).map((s) => s.id);
}

/** How long a lesson can stay open. */
export const LESSON = Object.freeze({
    MAX_HOURS: 6,              // open longer than this = the lecturer forgot to end it
    ASK_AFTER_MIN: 20          // a page that finds a lesson open this long asks "the same lesson?"
});

/**
 * Tells whether a lesson was left open by mistake (nobody pressed "End the lesson").
 * @param {{startedAt:number, endedAt:number|null}} s - lesson
 * @param {number} now - ms
 * @returns {boolean} true when it is open for more than LESSON.MAX_HOURS
 */
export function forgotten(s, now)
{
    return s.endedAt === null && now - s.startedAt > LESSON.MAX_HOURS * 3600 * 1000;
}

/**
 * The lesson that is open now: the newest one that was not ended and not forgotten.
 * A second lesson on the same day is a new lesson with its own registration.
 * @param {{startedAt:number, endedAt:number|null}[]} sessions - all lessons
 * @param {number} now - ms
 * @returns {?object} the open lesson, or null
 */
export function openLesson(sessions, now)
{
    const open = sessions.filter((s) => s.endedAt === null && !forgotten(s, now));
    open.sort((a, b) => b.startedAt - a.startedAt);
    return open[0] || null;
}

/**
 * The lessons the lecturer's page must end by itself: forgotten ones, and every open
 * lesson except the newest (two lessons are never open together).
 * @param {{id:string, startedAt:number, endedAt:number|null}[]} sessions - all lessons
 * @param {number} now - ms
 * @returns {object[]} lessons to end
 */
export function lessonsToEnd(sessions, now)
{
    const keep = openLesson(sessions, now);
    return sessions.filter((s) => s.endedAt === null && (keep === null || s.id !== keep.id));
}

/**
 * A lecturer who opens the site and finds a lesson open for a while is asked whether it
 * is still the same lesson (a lecture at 10:00 that was not ended, and a tutorial at 14:00).
 * @param {{startedAt:number, endedAt:number|null}} s - the open lesson
 * @param {number} now - ms
 * @returns {boolean} true when the question should be shown
 */
export function askIfSame(s, now)
{
    return s.endedAt === null && now - s.startedAt > LESSON.ASK_AFTER_MIN * 60 * 1000;
}
