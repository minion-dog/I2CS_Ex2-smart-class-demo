// =====================================================================
//  course-scope.js - one course at a time, over any store (Decorator)
// =====================================================================
// Decision 64 (30 Nov 2026, Maor: "a teacher can also be a teacher to some courses, not just 1").
// The three stores (demo, local server, Firebase) keep working as they did; this wrapper sits
// in front of the one that was picked (store.js) and makes the pages see courses:
//   - the lecturer works in ONE course at a time (the one chosen on his page, kept on the
//     device): its lessons, its assignments, its class list, its timetable, its name;
//   - a student sees the lessons and assignments of every course he is on the class list of.
// Everything else goes to the store unchanged. Old data has no course: it is the course "main".

import { MAIN, COURSES, courseOf, coursesOf, inCourse, mergeRoster, joinedCourses } from '../core/courses.js';
import { courseCards } from '../core/overview.js';

const SAVED = 'smartclass-course';

/**
 * The course chosen last on this device.
 * @returns {string} its id ('' when none)
 */
export function savedCourse()
{
    try
    {
        const c = localStorage.getItem(SAVED) || '';
        return COURSES.ID.test(c) ? c : '';
    }
    catch (e)
    {
        return '';
    }
}

/**
 * Keeps the course chosen on this device (the page opens in it next time).
 * @param {string} cid - the course
 */
export function rememberCourse(cid)
{
    try
    {
        localStorage.setItem(SAVED, cid);
    }
    catch (e)
    {
        // a private window: the course is chosen again next time
    }
}

/**
 * Wraps a store so the pages see courses (the Decorator pattern: same methods, more behaviour).
 * @param {object} inner - the store that was picked (FakeStore, LanStore or FirebaseStore)
 * @param {string} [course] - the lecturer's course (default: the one kept on this device)
 * @returns {object} the same store, with the course added
 */
export function scopeToCourse(inner, course = savedCourse() || MAIN)
{
    // the local server keeps one course (its data lives in one file on the lecturer's computer)
    const canCourses = inner.kind !== 'lan' && typeof inner.createCourse === 'function';
    const isStudent = () => Boolean(inner.user && inner.user.role === 'student');
    /** The courses whose lessons and assignments this page shows. */
    // a student's courses: his class list's, and the ones he opened by a lesson's QR code on this phone
    const shown = () => (isStudent() ? [...new Set(coursesOf(inner.user).concat(joinedCourses()))] : [scope.course]);
    const mine = (item) => shown().includes(courseOf(item));
    const scope = {
        course: canCourses && COURSES.ID.test(course) ? course : MAIN,
        canCourses: canCourses,
        // requests with a note (decision 65) need the requests on the server: not the local one
        canAsk: inner.kind !== 'lan' && typeof inner.askAttendance === 'function',

        /**
         * The courses this person has: all of them for a lecturer, his own for a student.
         * The first course ("main") keeps its name in the old place (config/course).
         * @param {function({id:string, name:string}[]):void} cb - receives the courses
         * @returns {function():void} unsubscribe
         */
        watchCourses(cb)
        {
            let mainName = null;            // null = not here yet: the list is sent once both parts came
            let others = typeof inner.watchCourseList === 'function' ? null : [];
            const send = () =>
            {
                if (mainName === null || others === null)
                {
                    return;
                }
                const all = [{ id: MAIN, name: mainName }].concat(others.filter((c) => c.id !== MAIN));
                cb(isStudent() ? all.filter((c) => shown().includes(c.id)) : all);
            };
            const stopMain = inner.watchCourse((c) =>
            {
                mainName = c.name;
                send();
            });
            const stopOthers = others === null
                ? inner.watchCourseList((list) =>
                {
                    others = list;
                    send();
                })
                : () => {};
            return () =>
            {
                stopMain();
                stopOthers();
            };
        },

        /**
         * Watches the name of the course this page works in.
         * @param {function({name:string}):void} cb - receives {name}
         * @param {string} [cid] - another course (default: this page's)
         * @returns {function():void} unsubscribe
         */
        watchCourse(cb, cid = scope.course)
        {
            return cid === MAIN ? inner.watchCourse(cb) : inner.watchCourseName(cid, cb);
        },

        /**
         * Renames the course this page works in (lecturer).
         * @param {{name:string}} c - the new name
         */
        async saveCourse(c)
        {
            return scope.course === MAIN ? inner.saveCourse(c) : inner.renameCourse(scope.course, c.name);
        },

        /**
         * This course's class list (lecturer).
         * @returns {Promise<object[]>} its students, sorted as the store sorts them
         */
        async listRoster()
        {
            return (await inner.listRoster()).filter((e) => inCourse(e, scope.course));
        },

        /**
         * Replaces THIS course's class list; the students of the other courses stay as they are,
         * and a student who is in another course too only loses this one.
         * @param {object[]} entries - the new list of this course
         */
        async saveRoster(entries)
        {
            const old = await inner.listRoster();
            const { put, drop } = mergeRoster(old, entries, scope.course);
            const fresh = new Map(put.map((e) => [e.email, e]));
            const gone = new Set(drop);
            const all = old.filter((e) => !fresh.has(e.email) && !gone.has(e.email)).concat(put);
            return inner.saveRoster(all);
        },

        /**
         * Adds a student who asked to join to THIS course (lecturer).
         * @param {{email:string, name:string}} req - the request
         * @param {boolean} ok - add him
         */
        async answerJoinRequest(req, ok)
        {
            return inner.answerJoinRequest(req, ok, scope.course);    // the store keeps his other courses
        },

        /**
         * Opens a lesson in this course (lecturer).
         * @param {string} title - its name
         * @returns {Promise<string>} its id
         */
        async createSession(title)
        {
            return inner.createSession(title, scope.course);
        },

        /**
         * Watches the lessons of the shown courses, as the store orders them.
         * @param {function(object[]):void} cb - receives the list
         * @returns {function():void} unsubscribe
         */
        watchSessions(cb)
        {
            return inner.watchSessions((list) => cb(list.filter(mine)));
        },

        /**
         * Creates an assignment in this course (lecturer).
         * @param {object} a - the assignment
         * @returns {Promise<string>} its id
         */
        async createAssignment(a)
        {
            return inner.createAssignment(Object.assign({}, a, { course: scope.course }));
        },

        /**
         * Watches the assignments of the shown courses.
         * @param {function(object[]):void} cb - receives the list
         * @returns {function():void} unsubscribe
         */
        watchAssignments(cb)
        {
            return inner.watchAssignments((list) => cb(list.filter(mine)));
        },

        /**
         * This course's weekly lecture times (lecturer).
         * @returns {Promise<object[]>} slots
         */
        async loadSchedule()
        {
            return inner.loadSchedule(scope.course);
        },

        /**
         * Saves this course's weekly lecture times (lecturer).
         * @param {object[]} slots - clean slots
         */
        async saveSchedule(slots)
        {
            return inner.saveSchedule(slots, scope.course);
        },

        /**
         * Creates a course (lecturer).
         * @param {string} name - its name
         * @returns {Promise<string>} its id
         */
        async createCourse(name)
        {
            return inner.createCourse(name);
        },

        /**
         * The lecturer's courses at a glance (decision 86): every course with what matters in it,
         * from every lesson, assignment and class-list entry of the site (not only this page's course).
         * @param {function(object[]):void} cb - receives the cards of core/overview.js courseCards
         * @returns {function():void} unsubscribe
         */
        watchOverview(cb)
        {
            let courses = null;
            let lessons = null;
            let tasks = null;
            let roster = null;
            const send = () =>
            {
                if (courses !== null && lessons !== null && tasks !== null && roster !== null)
                {
                    cb(courseCards(courses, lessons, tasks, roster, Date.now()));
                }
            };
            inner.listRoster().then((r) =>
            {
                roster = r;
                send();
            }, () =>
            {
                roster = [];
                send();
            });
            const stops = [
                scope.watchCourses((list) =>
                {
                    courses = list;
                    send();
                }),
                inner.watchSessions((list) =>
                {
                    lessons = list;
                    send();
                }),
                inner.watchAssignments((list) =>
                {
                    tasks = list;
                    send();
                })
            ];
            return () => stops.forEach((stop) => stop());
        }
    };
    if (!canCourses)
    {
        scope.createCourse = async () =>
        {
            throw new Error('one-course');       // the local server has one course
        };
    }
    return new Proxy(inner, {
        /**
         * A method of the course scope when it has one, else the store's own (bound to the store).
         * @param {object} target - the store
         * @param {string|symbol} prop - the name asked for
         * @returns {*} the value
         */
        get(target, prop)
        {
            if (Object.prototype.hasOwnProperty.call(scope, prop))
            {
                return scope[prop];
            }
            const v = Reflect.get(target, prop, target);
            return typeof v === 'function' ? v.bind(target) : v;
        },
        /**
         * Writes to the course scope when it has the name, else to the store.
         * @param {object} target - the store
         * @param {string|symbol} prop - the name
         * @param {*} value - the new value
         * @returns {boolean} true (the write is done)
         */
        set(target, prop, value)
        {
            if (Object.prototype.hasOwnProperty.call(scope, prop))
            {
                scope[prop] = value;
            }
            else
            {
                target[prop] = value;
            }
            return true;
        },
        /**
         * "name in store" is true for the course scope's names and the store's.
         * @param {object} target - the store
         * @param {string|symbol} prop - the name
         * @returns {boolean} whether either has it
         */
        has(target, prop)
        {
            return Object.prototype.hasOwnProperty.call(scope, prop) || prop in target;
        }
    });
}
