// Tests of several courses for one lecturer (decision 64) and of the requests with a note (decision 65): the pure logic (web/js/core/courses.js)
// and the wrapper that shows every page one course (web/js/data/course-scope.js), over a tiny
// store kept in memory. No browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAIN, COURSES, courseOf, coursesOf, inCourse, mergeRoster, pickCourse, courseColor, COURSE_COLORS } from '../js/core/courses.js';
import { scopeToCourse } from '../js/data/course-scope.js';
import { REQUESTS, cleanNote, askState, canAskAttendance, withPersonalDue, suggestedDue, lessonNotes, courseNotes, waitingFirst } from '../js/core/requests.js';
import { courseCards } from '../js/core/overview.js';

/**
 * A student of the class list.
 * @param {string} email - his e-mail
 * @param {string[]} [courses] - his courses (none = an entry from before there were courses)
 * @returns {object} the entry
 */
function student(email, courses)
{
    const e = { first: email.split('@')[0], last: 'X', id: '', email: email, group: '', staff: false };
    if (courses)
    {
        e.courses = courses;
    }
    return e;
}

/**
 * A store with the methods the wrapper calls, keeping everything in memory.
 * @param {object} [user] - the signed-in account
 * @returns {object} the store
 */
function memoryStore(user)
{
    const s = {
        kind: 'demo',
        user: user || { role: 'lecturer', email: 'l@x.org' },
        roster: [],
        sessions: [],
        assignments: [],
        schedules: {},
        courses: [],
        mainName: 'Intro',
        /**
         * The class list (copies).
         * @returns {Promise<object[]>} entries
         */
        async listRoster()
        {
            return this.roster.map((e) => Object.assign({}, e));
        },
        /**
         * Replaces the class list.
         * @param {object[]} entries - the new list
         */
        async saveRoster(entries)
        {
            this.roster = entries.map((e) => Object.assign({}, e));
        },
        /**
         * Opens a lesson, newest first.
         * @param {string} title - its name
         * @param {string} [course] - its course
         * @returns {Promise<string>} its id
         */
        async createSession(title, course = MAIN)
        {
            const id = 's' + this.sessions.length;
            this.sessions.unshift(Object.assign({ id: id, title: title }, course !== MAIN ? { course: course } : {}));
            return id;
        },
        /**
         * Gives the lessons once.
         * @param {function} cb - gets the list
         * @returns {function} stop (does nothing)
         */
        watchSessions(cb)
        {
            cb(this.sessions.slice());
            return () => {};
        },
        /**
         * Adds an assignment, newest first.
         * @param {object} a - title and course
         * @returns {Promise<string>} its id
         */
        async createAssignment(a)
        {
            const id = 'a' + this.assignments.length;
            this.assignments.unshift(Object.assign({ id: id, title: a.title }, a.course && a.course !== MAIN ? { course: a.course } : {}));
            return id;
        },
        /**
         * Gives the assignments once.
         * @param {function} cb - gets the list
         * @returns {function} stop (does nothing)
         */
        watchAssignments(cb)
        {
            cb(this.assignments.slice());
            return () => {};
        },
        /**
         * A course's weekly times.
         * @param {string} [course] - the course
         * @returns {Promise<object[]>} slots
         */
        async loadSchedule(course = MAIN)
        {
            return this.schedules[course] || [];
        },
        /**
         * Keeps a course's weekly times.
         * @param {object[]} slots - the times
         * @param {string} [course] - the course
         */
        async saveSchedule(slots, course = MAIN)
        {
            this.schedules[course] = slots;
        },
        /**
         * Gives the main course's name once.
         * @param {function} cb - gets {name}
         * @returns {function} stop (does nothing)
         */
        watchCourse(cb)
        {
            cb({ name: this.mainName });
            return () => {};
        },
        /**
         * Gives the other courses once.
         * @param {function} cb - gets the list
         * @returns {function} stop (does nothing)
         */
        watchCourseList(cb)
        {
            cb(this.courses.slice());
            return () => {};
        },
        /**
         * Gives one course's name once.
         * @param {string} cid - the course
         * @param {function} cb - gets {name}
         * @returns {function} stop (does nothing)
         */
        watchCourseName(cid, cb)
        {
            cb({ name: (this.courses.find((c) => c.id === cid) || { name: '' }).name });
            return () => {};
        },
        /**
         * Adds a course.
         * @param {string} name - its name
         * @returns {Promise<string>} its id
         */
        async createCourse(name)
        {
            const id = 'c' + (this.courses.length + 1);
            this.courses.push({ id: id, name: name });
            return id;
        },
        /**
         * Renames a course.
         * @param {string} cid - the course
         * @param {string} name - the new name
         */
        async renameCourse(cid, name)
        {
            this.courses.find((c) => c.id === cid).name = name;
        },
        /**
         * Renames the main course.
         * @param {object} c - {name}
         */
        async saveCourse(c)
        {
            this.mainName = c.name;
        },
        /**
         * Keeps the answer, for the test to read.
         * @param {object} req - the request
         * @param {boolean} ok - yes or no
         * @param {string} course - the course
         */
        async answerJoinRequest(req, ok, course)
        {
            this.answered = { req: req, ok: ok, course: course };
        },
        /**
         * A method the course scope does not have: it must reach the store itself.
         * @returns {string} a greeting
         */
        hello()
        {
            return 'hi ' + this.user.email;
        }
    };
    return s;
}

/**
 * The last value a watch method gives.
 * @param {function(function):void} watch - e.g. (cb) => store.watchSessions(cb)
 * @returns {any} what it gave
 */
function seen(watch)
{
    let out;
    watch((v) =>
    {
        out = v;
    });
    return out;
}

test('TC-MCR-1: a lesson, an assignment or a student from before there were courses is in the first course', () =>
{
    assert.equal(courseOf({ title: 'old lesson' }), MAIN);
    assert.equal(courseOf({ course: 'c7' }), 'c7');
    assert.equal(courseOf({ course: '../x' }), MAIN);          // not an id: never a path
    assert.equal(courseOf(null), MAIN);
    assert.deepEqual(coursesOf(student('a@x.org')), [MAIN]);
    assert.deepEqual(coursesOf(student('a@x.org', ['c1', 'c1', 'bad id'])), ['c1']);
    assert.equal(inCourse(student('a@x.org', [MAIN, 'c1']), 'c1'), true);
    assert.equal(inCourse(student('a@x.org', ['c1']), MAIN), false);
    assert.equal(COURSES.ID.test('AbC123'), true);
});

test('TC-MCR-2: saving one course\'s class list never touches the other courses\' students', () =>
{
    const old = [student('only-main@x.org'), student('both@x.org', [MAIN, 'c1']), student('only-c1@x.org', ['c1']), student('leaves@x.org', ['c1'])];
    const fresh = [student('both@x.org'), student('only-c1@x.org'), student('new@x.org')];
    const { put, drop } = mergeRoster(old, fresh, 'c1');
    const byEmail = new Map(put.map((e) => [e.email, e]));
    assert.deepEqual(byEmail.get('both@x.org').courses, [MAIN, 'c1']);        // keeps the first course too
    assert.deepEqual(byEmail.get('new@x.org').courses, ['c1']);
    assert.deepEqual(drop, ['leaves@x.org']);                                 // in no course now
    assert.equal(byEmail.has('only-main@x.org'), false);                      // not written at all
    // a student who leaves c1 but is still in the first course only loses c1
    const second = mergeRoster([student('both@x.org', [MAIN, 'c1'])], [], 'c1');
    assert.deepEqual(second.put[0].courses, [MAIN]);
    assert.deepEqual(second.drop, []);
});

test('TC-MCR-3: the page opens in the course of the open lesson, else the last chosen, else the first', () =>
{
    const courses = [{ id: MAIN }, { id: 'c1' }, { id: 'c2' }];
    assert.equal(pickCourse(courses, 'c2', 'c1'), 'c1');
    assert.equal(pickCourse(courses, 'c2', ''), 'c2');
    assert.equal(pickCourse(courses, 'gone', ''), MAIN);
    assert.equal(pickCourse([], '', ''), MAIN);
});

test('TC-SCP-1: the lecturer sees and makes the lessons and assignments of his course only', async () =>
{
    const inner = memoryStore();
    inner.sessions = [{ id: 'old', title: 'from before courses' }];
    const store = scopeToCourse(inner, 'c1');
    await store.createSession('Lesson in c1');
    await store.createAssignment({ title: 'HW in c1' });
    assert.deepEqual(seen((cb) => store.watchSessions(cb)).map((s) => s.title), ['Lesson in c1']);
    assert.deepEqual(seen((cb) => store.watchAssignments(cb)).map((a) => a.title), ['HW in c1']);
    const first = scopeToCourse(inner, MAIN);
    assert.deepEqual(seen((cb) => first.watchSessions(cb)).map((s) => s.title), ['from before courses']);
    assert.deepEqual(seen((cb) => first.watchAssignments(cb)), []);
});

test('TC-SCP-2: a course\'s class list, timetable and name are its own', async () =>
{
    const inner = memoryStore();
    inner.roster = [student('main@x.org'), student('both@x.org', [MAIN, 'c1'])];
    inner.courses = [{ id: 'c1', name: 'Algebra' }];
    const store = scopeToCourse(inner, 'c1');
    assert.deepEqual((await store.listRoster()).map((e) => e.email), ['both@x.org']);
    await store.saveRoster([student('new@x.org')]);           // both@ leaves c1, new@ joins it
    const all = new Map(inner.roster.map((e) => [e.email, e]));
    assert.deepEqual(all.get('both@x.org').courses, [MAIN]);
    assert.deepEqual(all.get('new@x.org').courses, ['c1']);
    assert.ok(all.has('main@x.org'));                          // the first course's student stays
    await store.saveSchedule([{ day: 1 }]);
    assert.deepEqual(inner.schedules.c1, [{ day: 1 }]);
    assert.equal(inner.schedules[MAIN], undefined);
    assert.equal(seen((cb) => store.watchCourse(cb)).name, 'Algebra');
    await store.saveCourse({ name: 'Linear Algebra' });
    assert.equal(inner.courses[0].name, 'Linear Algebra');
    assert.equal(inner.mainName, 'Intro');                     // the first course keeps its name
    await store.answerJoinRequest({ email: 'late@x.org', name: 'Late' }, true);
    assert.equal(inner.answered.course, 'c1');                  // a late student joins THIS course
});

test('TC-SCP-3: a student sees the lessons of all his courses, and only his courses\' names', () =>
{
    const inner = memoryStore({ role: 'student', email: 's@x.org', courses: [MAIN, 'c2'] });
    inner.sessions = [{ id: 'a', title: 'main lesson' }, { id: 'b', title: 'c1 lesson', course: 'c1' }, { id: 'c', title: 'c2 lesson', course: 'c2' }];
    inner.courses = [{ id: 'c1', name: 'Not mine' }, { id: 'c2', name: 'Mine' }];
    const store = scopeToCourse(inner, 'c1');                  // whatever the device kept
    assert.deepEqual(seen((cb) => store.watchSessions(cb)).map((s) => s.id), ['a', 'c']);
    assert.deepEqual(seen((cb) => store.watchCourses(cb)), [{ id: MAIN, name: 'Intro' }, { id: 'c2', name: 'Mine' }]);
});

test('TC-SCP-4: everything else reaches the store unchanged; the local server keeps one course', async () =>
{
    const inner = memoryStore();
    const store = scopeToCourse(inner, 'c1');
    assert.equal(store.hello(), 'hi l@x.org');                 // a method of the store, with its own this
    assert.equal(store.kind, 'demo');
    store.user = { role: 'lecturer', email: 'other@x.org' };   // written through to the store
    assert.equal(inner.user.email, 'other@x.org');
    assert.equal(store.canCourses, true);
    const lan = scopeToCourse(Object.assign(memoryStore(), { kind: 'lan' }), 'c1');
    assert.equal(lan.course, MAIN);
    assert.equal(lan.canCourses, false);
    await assert.rejects(lan.createCourse('x'), /one-course/);
    assert.equal(scopeToCourse(memoryStore(), '../bad').course, MAIN);
});

// ---- requests with a note (decision 65) ----

test('TC-REQ-1: a note is one trimmed text of at most ' + REQUESTS.NOTE_MAX + ' letters; the request\'s state is said in words', () =>
{
    assert.equal(cleanNote('  I was on reserve duty \r\n '), 'I was on reserve duty');
    assert.equal(cleanNote('x'.repeat(900)).length, REQUESTS.NOTE_MAX);
    assert.equal(cleanNote(null), '');
    assert.equal(askState(null), 'none');
    assert.equal(askState({ status: 'pending' }), 'waiting');
    assert.equal(askState({ status: 'ok' }), 'ok');
    assert.equal(askState({ status: 'no' }), 'no');
});

test('TC-REQ-2: "I was there" is offered only to a student who is not registered and cannot scan now', () =>
{
    const ended = { endedAt: 5, attendanceOpen: false };
    const scanning = { endedAt: null, attendanceOpen: true, attendanceOpenedAt: 3 };
    const closedAgain = { endedAt: null, attendanceOpen: false, attendanceOpenedAt: 3 };
    const notYet = { endedAt: null, attendanceOpen: false };
    assert.equal(canAskAttendance(ended, null), true);
    assert.equal(canAskAttendance(closedAgain, null), true);        // came after the code was closed
    assert.equal(canAskAttendance(scanning, null), false);          // he can scan himself now
    assert.equal(canAskAttendance(notYet, null), false);            // attendance was not taken yet: he will scan
    assert.equal(canAskAttendance(ended, { status: 'present' }), false);
    assert.equal(canAskAttendance(ended, { status: 'manual' }), false);
    assert.equal(canAskAttendance(ended, { status: 'absent' }), true);
    assert.equal(canAskAttendance(Object.assign({ practice: true }, ended), null), false);
    // the phone's camera cannot be used (not allowed, or none): he asks while attendance is open (30 Nov 2026)
    assert.equal(canAskAttendance(scanning, null, true), true);
    assert.equal(canAskAttendance(notYet, null, true), false, 'attendance is not open: nothing to ask yet');
    assert.equal(canAskAttendance(scanning, { status: 'present' }, true), false, 'registered: nothing to ask');
});

test('TC-REQ-3: more time moves the deadline of that student only, and only later', () =>
{
    const a = { id: 'a1', dueAt: 1000 };
    assert.equal(withPersonalDue(a, null), a);
    assert.equal(withPersonalDue(a, { status: 'pending', until: 5000 }), a);
    assert.equal(withPersonalDue(a, { status: 'ok', until: 500 }), a);          // never earlier
    const mine = withPersonalDue(a, { status: 'ok', until: 5000 });
    assert.equal(mine.dueAt, 5000);
    assert.equal(mine.extended, true);
    assert.equal(a.dueAt, 1000);                                                 // the class keeps its deadline
    assert.equal(suggestedDue(a, 0), 1000 + REQUESTS.EXTEND_DAYS * REQUESTS.DAY_MS);
    assert.equal(suggestedDue({ dueAt: 1000 }, 9e12), 9e12 + REQUESTS.EXTEND_DAYS * REQUESTS.DAY_MS);
});

test('TC-REQ-4: a lesson\'s card lights its notes: requests until answered, questions and private notes when new', () =>
{
    const comments = [
        { visibility: 'public', createdAt: 100 }, { visibility: 'public', createdAt: 300 },
        { visibility: 'private', createdAt: 50 }, { visibility: 'public', fromLecturer: true, createdAt: 900 }
    ];
    const asks = [{ status: 'pending', at: 20 }, { status: 'ok', at: 10 }, { status: 'pending', at: 5 }];
    const n = lessonNotes(comments, asks, 200);
    const { latest, ...counts } = n;
    assert.deepEqual(counts, { waiting: 2, questions: 2, notes: 1, newQuestions: true, newNotes: false });
    assert.equal(latest, null, 'no text: nothing to show on the card');
    assert.equal(lessonNotes(comments, [], 1000).newQuestions, false);           // the lecturer's own comment is not "new"
    assert.deepEqual(waitingFirst(asks).map((r) => r.at), [5, 20]);              // who waited longest is first
    // the newest thing a student wrote is on the card itself (Maor, 30 Nov 2026), the lecturer's own is not
    const said = [
        { visibility: 'public', createdAt: 100, text: 'Why O(n log n)?' },
        { visibility: 'private', createdAt: 400, text: '  I did not   understand\nthe proof ' },
        { visibility: 'public', fromLecturer: true, createdAt: 900, text: 'Good question' }
    ];
    assert.deepEqual(lessonNotes(said, [], 200).latest, { text: 'I did not understand the proof', question: false, isNew: true });
    assert.equal(lessonNotes(said, [], 500).latest.isNew, false);
    assert.equal(lessonNotes([{ visibility: 'public', createdAt: 1, text: 'x'.repeat(300) }], [], 0).latest.text.length, 90);
});

test('TC-REQ-5: a course\'s card counts what waits in its newest lessons: requests, and questions and notes new since each was opened', () =>
{
    const lessons = [
        { asks: [{ status: 'pending' }, { status: 'ok' }], comments: [{ visibility: 'public', createdAt: 50 }], seenAt: 100 },
        { asks: [], comments: [{ visibility: 'public', createdAt: 300 }, { visibility: 'public', createdAt: 400 },
            { visibility: 'private', createdAt: 500 }, { visibility: 'public', fromLecturer: true, createdAt: 600 }], seenAt: 200 },
        { asks: [{ status: 'pending' }], comments: [], seenAt: 0 }
    ];
    assert.deepEqual(courseNotes(lessons), { waiting: 2, newQuestions: 2, newNotes: 1 });
    assert.deepEqual(courseNotes([]), { waiting: 0, newQuestions: 0, newNotes: 0 });
    const cards = courseCards([{ id: 'main', name: 'A' }], [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: 's' + i, startedAt: i, endedAt: i + 1 })), [], [], 100);
    assert.deepEqual(cards[0].recent, ['s7', 's6', 's5', 's4', 's3', 's2'], 'the six newest lessons, newest first');
});

test('TC-MCR-4: every course has its own colour, the same every time; white text stays readable on each', () =>
{
    assert.equal(courseColor('main'), '#0f7b6c', 'the first course keeps the site\'s green');
    assert.equal(courseColor('k3x9'), courseColor('k3x9'), 'the same course, the same colour');
    const ids = Array.from({ length: 40 }, (_, i) => 'c' + (i * 7919).toString(36));
    assert.ok(new Set(ids.map(courseColor)).size >= 8, 'forty courses use most of the colours');
    const lum = (hex) =>
    {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const c of COURSE_COLORS)
    {
        assert.ok((1.05) / (lum(c) + 0.05) >= 5, c + ' with white text');
    }
});
