// =====================================================================
//  firebase-store.js - the real data layer (Firebase Auth + Firestore)
// =====================================================================
// Same methods as fake-store.js. Firestore's persistent local cache keeps
// working offline: a scan, comment or answer made without internet is saved
// on the device and sent automatically when the connection returns
// (decision Q6: "offline = save and send later").
// The security rules (firestore.rules) are what really protect the data;
// this file only calls Firestore the way the rules allow.
// Since 29 Nov 2026 this is the store the site opens with (real mode).

import { newSessionId } from '../core/payload.js';
import { claimId, withIds } from '../core/faces.js';
import { splitKey, toMs, newQuizState } from '../core/quiz.js';
import { reactionId, cleanEmojis } from '../core/reactions.js';
import { HW, splitParts, nextCounter, randomId } from '../core/assignments.js';
import { makeNote, withNote, editedNotes, withoutNote, fileMeta, fileProblem, filePartId } from '../core/assignment-updates.js';
import { cleanEmail, lecturerRows, phoneId, phoneState, rosterEntry } from '../core/staff.js';
import { cleanCourseName, cleanRecordingUrl, cleanReview } from '../core/course.js';
import { MAIN, coursesOf } from '../core/courses.js';
import { cleanInfo } from '../core/course-info.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
const BATCH_SIZE = 400;      // writes per batch (Firestore allows 500)
const MARK_WAIT_MS = 8000;   // a scan waits this long for the server; the code lives about 10 s
const PHONE_WAIT_MS = 1500;  // "is this phone free?" may take this long; after that the scan goes on without the answer
/** The name of the event a page listens to, to show what the server refused. */
export const STORE_ERROR = 'smartclass-store-error';

/**
 * The role this device chose for an account that is both lecturer and on the class list.
 * @returns {string} 'student', 'lecturer' or ''
 */
export function enterAs()
{
    try
    {
        return localStorage.getItem('smartclass-enter-as') || '';
    }
    catch (e)
    {
        return '';
    }
}

/**
 * The path of a document, a collection or a query, for an error message.
 * @param {object} target - what a live query watches
 * @returns {string} e.g. 'sessions/abc/attendance', or '' when it has no path
 */
function pathOf(target)
{
    try
    {
        return String(target.path || (target._query && target._query.path && target._query.path.canonicalString()) || '');
    }
    catch (e)
    {
        return '';
    }
}

/** A Store backed by Firebase. */
export class FirebaseStore
{
    /**
     * Connects to Firebase.
     * @param {object} config - the web config from the Firebase console
     */
    constructor(config)
    {
        this.kind = 'firebase';
        this.config = config;
        this.user = null;
        this.loaded = false;         // the SDK is here: a click can open Google's window at once
        this.ready = this.init();
    }

    /**
     * Loads the SDK modules and starts the offline cache.
     * @returns {Promise<void>}
     */
    async init()
    {
        const appMod = await import(SDK + 'firebase-app.js');
        this.fa = await import(SDK + 'firebase-auth.js');
        this.fs = await import(SDK + 'firebase-firestore.js');
        this.app = appMod.initializeApp(this.config);
        this.auth = this.fa.getAuth(this.app);
        this.db = this.fs.initializeFirestore(this.app, {
            localCache: this.fs.persistentLocalCache({ tabManager: this.fs.persistentMultipleTabManager() }),
            // A field with no value is left out, as the demo store and the local server do
            // (they save JSON). Without this, Firestore refuses the whole write.
            ignoreUndefinedProperties: true
        });
        this.loaded = true;
    }

    /**
     * Tells the page about something the server refused or could not do, so it can be
     * shown: a phone has no console to look at.
     * @param {string} where - what was being done, e.g. 'live sessions/abc/attendance'
     * @param {{code?:string, message?:string}} e - the error
     */
    report(where, e)
    {
        const code = e && (e.code || e.message) ? String(e.code || e.message) : 'error';
        console.warn(where + ':', code);
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function')
        {
            window.dispatchEvent(new CustomEvent(STORE_ERROR, { detail: { where: where, code: code } }));
        }
    }

    // ------------------------------------------------------------ auth
    /**
     * Calls cb now and on every sign-in change, with the role resolved.
     * @param {function(object|null):void} cb - receives {uid,email,name,role} or null
     * @returns {function():void} unsubscribe
     */
    onAuth(cb)
    {
        let unsub = null;
        let stopped = false;
        this.ready.then(() =>
        {
            if (stopped)
            {
                return;
            }
            unsub = this.fa.onAuthStateChanged(this.auth, async (u) =>
            {
                if (!u)
                {
                    this.user = null;
                    cb(null);
                    return;
                }
                this.user = await this.resolveRole(u);
                cb(this.user);
            });
        }, () => {});                // Google's code did not load: the page says so (store.ready)
        return () =>
        {
            stopped = true;
            if (unsub)
            {
                unsub();
            }
        };
    }

    /**
     * Signs in with Google (students and the lecturer alike). No password is typed
     * into our site: Google shows the accounts of this phone or PC.
     */
    async signInGoogle()
    {
        if (!this.loaded)
        {
            await this.ready;        // (a browser may block a window that opens long after the click)
        }
        const provider = new this.fa.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await this.fa.signInWithPopup(this.auth, provider);
    }

    /** Signs out. */
    async signOut()
    {
        await this.ready;
        await this.fa.signOut(this.auth);
    }

    /**
     * A fresh sign-in token of the current account, for the AI Worker
     * (the Worker asks Firestore with it whether this is the lecturer).
     * @returns {Promise<string>} Firebase ID token
     */
    async idToken()
    {
        await this.ready;
        if (!this.auth.currentUser)
        {
            throw new Error('not signed in');
        }
        return this.auth.currentUser.getIdToken();
    }

    /**
     * Reads the built-in AI key (config/ai.geminiKey). The security rules let only
     * the lecturer read it, so students and visitors never see it.
     * @returns {Promise<string>} the key, or '' when not set or not allowed
     */
    async loadAiKey()
    {
        await this.ready;
        if (!this.user || this.user.role !== 'lecturer')
        {
            return '';
        }
        const f = this.fs;
        try
        {
            const d = await f.getDoc(f.doc(this.db, 'config', 'ai'));
            return d.exists() ? String(d.data().geminiKey || '') : '';
        }
        catch (e)
        {
            return '';
        }
    }

    /**
     * Where a course's weekly lecture times are: the first course's in config/schedule (as
     * before there were courses), every other course's in schedules/{course}.
     * @param {string} [course] - the course
     * @returns {object} the document reference
     */
    scheduleDoc(course)
    {
        return course && course !== MAIN ? this.fs.doc(this.db, 'schedules', course) : this.fs.doc(this.db, 'config', 'schedule');
    }

    /**
     * Saves the weekly lecture times (lecturer).
     * @param {object[]} slots - clean slots
     * @param {string} [course] - the course (default: the first)
     */
    async saveSchedule(slots, course = MAIN)
    {
        await this.ready;
        await this.fs.setDoc(this.scheduleDoc(course), { slots: slots });
    }

    /**
     * Reads the weekly lecture times (lecturer).
     * @param {string} [course] - the course (default: the first)
     * @returns {Promise<object[]>} slots
     */
    async loadSchedule(course = MAIN)
    {
        await this.ready;
        try
        {
            const d = await this.fs.getDoc(this.scheduleDoc(course));
            return d.exists() ? d.data().slots || [] : [];
        }
        catch (e)
        {
            return [];
        }
    }

    // ------------------------------------------------------------ the course
    /**
     * Saves the course's name (lecturer): config/course, which every student of the class reads.
     * @param {{name:string}} course - the name
     */
    async saveCourse(course)
    {
        await this.ready;
        await this.fs.setDoc(this.fs.doc(this.db, 'config', 'course'), { name: cleanCourseName(course && course.name) });
    }

    /**
     * Watches the course's name.
     * @param {function({name:string}):void} cb - receives {name} ('' when none was given)
     * @returns {function():void} unsubscribe
     */
    watchCourse(cb)
    {
        return this.liveDoc((f) => f.doc(this.db, 'config', 'course'), (rows) => cb({ name: rows[0] && rows[0].name ? String(rows[0].name) : '' }));
    }

    /**
     * Watches the courses made on the site (all but the first, whose name is in config/course).
     * Quiet when the rules do not know courses yet: then there is only the first course.
     * @param {function({id:string, name:string}[]):void} cb - receives the courses, oldest first
     * @returns {function():void} unsubscribe
     */
    watchCourseList(cb)
    {
        return this.live((f) => f.collection(this.db, 'courses'),
            (rows) => cb(rows.map((r) => ({ id: r.id, name: String(r.name || ''), at: toMs(r.createdAt, 0) }))
                .sort((a, b) => a.at - b.at).map((r) => ({ id: r.id, name: r.name }))),
            () => cb([]));
    }

    /**
     * Keeps a course's links and syllabus (lecturer, decision 92).
     * @param {{links:object[], syllabusUrl:string, syllabusText:string}} info - from the form
     * @param {string} [course] - the course (default: the first)
     * @throws {Error} 'bad-link' (with .rows) when a link is not one
     */
    async saveCourseInfo(info, course = MAIN)
    {
        const clean = cleanInfo(info);
        await this.ready;
        await this.fs.setDoc(this.fs.doc(this.db, 'courseInfo', course || MAIN), Object.assign(clean, { updatedAt: Date.now() }));
    }

    /**
     * Watches a course's links and syllabus (decision 92).
     * @param {string} course - the course
     * @param {function({links:object[], syllabusUrl:string, syllabusText:string}):void} cb - receives them (empty when none)
     * @returns {function():void} unsubscribe
     */
    watchCourseInfo(course, cb)
    {
        const empty = () => ({ links: [], syllabusUrl: '', syllabusText: '' });
        return this.liveDoc((f) => f.doc(this.db, 'courseInfo', course || MAIN), (rows) =>
        {
            const d = rows[0] || {};
            cb({
                links: Array.isArray(d.links) ? d.links.filter((l) => l && typeof l.url === 'string') : [],
                syllabusUrl: typeof d.syllabusUrl === 'string' ? d.syllabusUrl : '',
                syllabusText: typeof d.syllabusText === 'string' ? d.syllabusText : ''
            });
        }, () => cb(empty()));
    }

    /**
     * Watches one course's name.
     * @param {string} cid - the course
     * @param {function({name:string}):void} cb - receives {name}
     * @returns {function():void} unsubscribe
     */
    watchCourseName(cid, cb)
    {
        return this.liveDoc((f) => f.doc(this.db, 'courses', cid), (rows) => cb({ name: rows[0] && rows[0].name ? String(rows[0].name) : '' }),
            () => cb({ name: '' }));
    }

    /**
     * Creates a course (lecturer).
     * @param {string} name - its name
     * @returns {Promise<string>} its id (letters and digits)
     */
    async createCourse(name)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(f.collection(this.db, 'courses'));
        await f.setDoc(ref, { name: cleanCourseName(name), createdAt: f.serverTimestamp(), by: this.user.email });
        return ref.id;
    }

    /**
     * Renames a course (lecturer).
     * @param {string} cid - the course
     * @param {string} name - the new name
     */
    async renameCourse(cid, name)
    {
        await this.ready;
        await this.fs.updateDoc(this.fs.doc(this.db, 'courses', cid), { name: cleanCourseName(name) });
    }

    /**
     * Finds out who a signed-in account is.
     * Lecturer = a document in staff/ named by the account's e-mail (added on the site)
     * or by its uid (made by hand in the console). Student = may read sessions (the rules
     * allow that only for emails on the class list).
     * @param {object} u - Firebase user
     * @returns {Promise<object>} {uid,email,name,role}
     */
    async resolveRole(u)
    {
        const f = this.fs;
        const email = (u.email || '').toLowerCase();
        const base = { uid: u.uid, email: email, name: u.displayName || email, role: 'unknown' };
        const has = async (id) =>
        {
            try
            {
                return id !== '' && (await f.getDoc(f.doc(this.db, 'staff', id))).exists();
            }
            catch (e)
            {
                return false;            // not allowed to ask = not this account's document
            }
        };
        const [byEmail, byUid] = await Promise.all([has(u.emailVerified ? email : ''), has(u.uid)]);
        if (byEmail || byUid)
        {
            base.role = 'lecturer';
            base.isLecturer = true;         // also on the student side: the top bar offers the way back
            try
            {
                // a lecturer whose email is also on the class list as a student may enter as a
                // student (to try both sides with one account); the choice is kept per device
                const listed = await f.getDoc(f.doc(this.db, 'roster', email));
                base.canStudent = listed.exists() && listed.data().staff !== true;
                base.courses = coursesOf(listed.exists() ? listed.data() : null);
                if (base.canStudent && enterAs() === 'student')
                {
                    base.role = 'student';
                    await f.setDoc(f.doc(this.db, 'users', u.uid),
                        { email: email, name: base.name, lastSeen: f.serverTimestamp() }, { merge: true });
                }
            }
            catch (e)
            {
                this.report('class list', e);
            }
            return base;
        }
        try
        {
            await f.getDocs(f.query(f.collection(this.db, 'sessions'), f.limit(1)));
            base.role = 'student';
            await f.setDoc(f.doc(this.db, 'users', u.uid),
                { email: email, name: base.name, lastSeen: f.serverTimestamp() }, { merge: true });
            base.courses = await this.myCourses(email);
        }
        catch (e)
        {
            // "not allowed" = not on the class list. Anything else (no connection, the server
            // is down) is not the account's fault and must not be shown as "not on the list".
            base.role = e.code === 'permission-denied' ? 'not-on-list' : 'no-server';
        }
        return base;
    }

    /**
     * The courses of a student (his own class-list entry; decision 64). Rules that do not
     * allow this read yet, or an entry from before there were courses, mean the first course.
     * @param {string} email - his e-mail
     * @returns {Promise<string[]>} course ids
     */
    async myCourses(email)
    {
        try
        {
            const me = await this.fs.getDoc(this.fs.doc(this.db, 'roster', email));
            return coursesOf(me.exists() ? me.data() : null);
        }
        catch (e)
        {
            return [MAIN];
        }
    }

    // ------------------------------------------------- asking to join the class
    /**
     * Asks the lecturer to add the signed-in account to the class list (an account that is
     * not on it). One request per account, named by its e-mail; after "no" it asks again.
     * @returns {Promise<string>} 'sent', or 'already' when a request is waiting
     */
    async askToJoin()
    {
        await this.ready;
        const f = this.fs;
        if (!this.user)
        {
            throw new Error('not signed in');
        }
        const ref = f.doc(this.db, 'joinRequests', this.user.email);
        const name = String(this.user.name || this.user.email).slice(0, 100);
        const old = await f.getDoc(ref);
        if (old.exists() && old.data().status === 'pending')
        {
            return 'already';
        }
        if (old.exists())
        {
            await f.updateDoc(ref, { status: 'pending', name: name, at: f.serverTimestamp() });
            return 'sent';
        }
        await f.setDoc(ref, { email: this.user.email, name: name, uid: this.user.uid, status: 'pending', at: f.serverTimestamp() });
        return 'sent';
    }

    /**
     * Watches the signed-in account's own request to join (the sign-in page).
     * @param {function(?object):void} cb - receives the request {status, ...} or null
     * @returns {function():void} unsubscribe
     */
    watchMyJoinRequest(cb)
    {
        return this.liveDoc((f) => f.doc(this.db, 'joinRequests', this.user.email), (rows) => cb(rows[0] || null));
    }

    /**
     * Watches the requests that wait for an answer (lecturer), oldest first.
     * @param {function(object[]):void} cb - receives {email, name, uid, at}
     * @returns {function():void} unsubscribe
     */
    watchJoinRequests(cb)
    {
        return this.live((f) => f.query(f.collection(this.db, 'joinRequests'), f.where('status', '==', 'pending')),
            (rows) => cb(rows.map((r) => Object.assign({}, r, { at: toMs(r.at, 0) })).sort((a, b) => a.at - b.at)));
    }

    /**
     * Answers a request to join (lecturer). "Add" puts the student on the class list and marks
     * the request "ok", in one write; the student's sign-in page then opens by itself.
     * @param {{email:string, name:string}} req - the request
     * @param {boolean} ok - add the student
     * @param {string} [course] - the course he is added to (a student already on the class list
     *                            of another course keeps his entry and gets this course too)
     */
    async answerJoinRequest(req, ok, course = MAIN)
    {
        await this.ready;
        const f = this.fs;
        const batch = f.writeBatch(this.db);
        if (ok)
        {
            const ref = f.doc(this.db, 'roster', req.email);
            const had = await f.getDoc(ref);
            if (had.exists())
            {
                const courses = coursesOf(had.data());
                batch.update(ref, { courses: courses.includes(course) ? courses : courses.concat([course]) });
            }
            else
            {
                batch.set(ref, Object.assign(rosterEntry(req.name, req.email), { courses: [course] }));
            }
        }
        batch.update(f.doc(this.db, 'joinRequests', req.email), { status: ok ? 'ok' : 'no' });
        await batch.commit();
    }

    /**
     * Asks the server again who the signed-in account is (after the lecturer added it).
     * @returns {Promise<?object>} the user with the new role, or null when nobody is signed in
     */
    async recheckRole()
    {
        await this.ready;
        if (!this.auth.currentUser)
        {
            return null;
        }
        this.user = await this.resolveRole(this.auth.currentUser);
        return this.user;
    }

    // ------------------------------------------------------- lecturers
    /**
     * The accounts that open the lecturer's page (lecturer).
     * @returns {Promise<object[]>} rows from lecturerRows: {id, email, addedBy, addedAt, me, canRemove}
     */
    async listLecturers()
    {
        await this.ready;
        const f = this.fs;
        const snap = await f.getDocs(f.collection(this.db, 'staff'));
        const docs = snap.docs.map((d) => ({ id: d.id, addedBy: d.data().addedBy, addedAt: toMs(d.data().addedAt, null) }));
        return lecturerRows(docs, this.user);
    }

    /**
     * Adds a Google account to the lecturers by its e-mail (lecturer). From its next
     * sign-in that account opens the lecturer's page.
     * @param {string} email - the account's e-mail
     * @throws {Error} 'bad-email' when it does not look like an e-mail, 'already' when it is on the list
     */
    async addLecturer(email)
    {
        await this.ready;
        const f = this.fs;
        const clean = cleanEmail(email);
        if (clean === '')
        {
            throw new Error('bad-email');
        }
        const ref = f.doc(this.db, 'staff', clean);
        if ((await f.getDoc(ref)).exists())
        {
            throw new Error('already');      // (the rules allow adding once, never changing)
        }
        await f.setDoc(ref, { email: clean, addedBy: this.user.email, addedAt: f.serverTimestamp() });
    }

    /**
     * Removes an account from the lecturers (lecturer). The rules refuse one's own
     * e-mail, so the list is never left empty.
     * @param {string} email - the account's e-mail
     */
    async removeLecturer(email)
    {
        await this.ready;
        await this.fs.deleteDoc(this.fs.doc(this.db, 'staff', email));
    }

    // ---------------------------------------------------------- roster
    /**
     * Replaces the class list (lecturer). Students no longer on the list are removed.
     * @param {object[]} entries - from rosterFromRows
     */
    async saveRoster(entries)
    {
        await this.ready;
        const f = this.fs;
        const old = await f.getDocs(f.collection(this.db, 'roster'));
        const keep = new Set();
        let batch = f.writeBatch(this.db);
        let n = 0;
        for (const e of entries)
        {
            keep.add(e.email);
            batch.set(f.doc(this.db, 'roster', e.email), e);
            n++;
            if (n % 400 === 0)
            {
                await batch.commit();
                batch = f.writeBatch(this.db);
            }
        }
        old.forEach((d) =>
        {
            if (!keep.has(d.id))
            {
                batch.delete(d.ref);
            }
        });
        await batch.commit();
    }

    /**
     * Returns the class list (lecturer).
     * @returns {Promise<object[]>} entries sorted by last name
     */
    async listRoster()
    {
        await this.ready;
        const f = this.fs;
        const snap = await f.getDocs(f.collection(this.db, 'roster'));
        const out = [];
        snap.forEach((d) => out.push(d.data()));
        return out.sort((a, b) => (a.last + ' ' + a.first).localeCompare(b.last + ' ' + b.first, 'he'));
    }

    // -------------------------------------------------------- sessions
    /**
     * Opens a lecture (lecturer).
     * @param {string} title - name
     * @param {string} [course] - its course (none = the first course, as before there were courses)
     * @returns {Promise<string>} session id
     */
    async createSession(title, course = MAIN)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'sessions', newSessionId());   // short id = short QR
        await f.setDoc(ref, {
            title: title, startedAt: Date.now(), endedAt: null,
            summary: null, headcount: null, course: course !== MAIN ? course : undefined
        });
        return ref.id;
    }

    /**
     * Updates session fields (lecturer).
     * @param {string} id - session
     * @param {object} fields - fields to set
     */
    async updateSession(id, fields)
    {
        await this.ready;
        const clean = Object.assign({}, fields);
        if ('recordingUrl' in clean)
        {
            clean.recordingUrl = cleanRecordingUrl(clean.recordingUrl);       // the rules accept http(s) only
            if (clean.recordingUrl === null)
            {
                throw new Error('bad-link');
            }
        }
        await this.fs.updateDoc(this.fs.doc(this.db, 'sessions', id), clean);
    }

    /**
     * Ends a lesson (lecturer): scanning closes. The class photo stays until photoUntil,
     * so students can still mark themselves and the lecturer can check an appeal.
     * @param {string} id - session
     * @param {?object} headcount - the numbers so far (keptCount), or null when no photo was taken
     * @param {?number} photoUntil - when the photo must be deleted (ms), or null when there is none
     */
    async endSession(id, headcount, photoUntil)
    {
        await this.ready;
        const fields = { endedAt: Date.now(), photoUntil: photoUntil || null };
        if (headcount)
        {
            fields.headcount = headcount;
        }
        await this.fs.updateDoc(this.fs.doc(this.db, 'sessions', id), fields);
    }

    /**
     * Deletes a lesson's class photo (lecturer) with "who marked which box" (claims) and
     * the box requests; only the numbers stay.
     * @param {string} id - session
     * @param {?object} headcount - the final numbers (keptCount), or null to keep the saved ones
     */
    async forgetPhoto(id, headcount)
    {
        await this.ready;
        const f = this.fs;
        const refs = [f.doc(this.db, 'sessions', id, 'photo', 'main')];
        for (const name of ['claims', 'requests'])
        {
            const snap = await f.getDocs(f.collection(this.db, 'sessions', id, name));
            snap.docs.forEach((d) => refs.push(d.ref));
        }
        for (let i = 0; i < refs.length; i += BATCH_SIZE)
        {
            const batch = f.writeBatch(this.db);
            refs.slice(i, i + BATCH_SIZE).forEach((ref) => batch.delete(ref));
            await batch.commit();
        }
        const fields = { photoUntil: null };
        if (headcount)
        {
            fields.headcount = headcount;
        }
        await f.updateDoc(f.doc(this.db, 'sessions', id), fields);
    }

    /**
     * Watches all sessions, newest first.
     * @param {function(object[]):void} cb - receives the list
     * @returns {function():void} unsubscribe
     */
    watchSessions(cb)
    {
        return this.live((f) => f.query(f.collection(this.db, 'sessions'), f.orderBy('startedAt', 'desc')), cb);
    }

    // ------------------------------------------------------ attendance
    /**
     * Stores the current secret QR token (lecturer).
     * @param {string} sid - session
     * @param {string} token - random token
     */
    async publishCode(sid, token)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'sessions', sid, 'codes', token), { createdAt: f.serverTimestamp() });   // the rules compare with the server's clock
    }


    /**
     * Asks whether this phone already registered ANOTHER student in this lesson
     * (one phone, one student per lesson; see core/staff.js). The answer is only an
     * extra check: when it does not come in time, the scan goes on without it.
     * @param {string} sid - session
     * @returns {Promise<{state:string, ref:?object}>} state from phoneState; ref = the phone's document
     */
    async askPhone(sid)
    {
        const f = this.fs;
        let id = '';
        try
        {
            id = phoneId(localStorage, (bytes) => crypto.getRandomValues(bytes));
        }
        catch (e)
        {
            id = '';                 // storage is blocked: no number, no lock
        }
        if (id === '')
        {
            return { state: 'unknown', ref: null };
        }
        const ref = f.doc(this.db, 'sessions', sid, 'devices', id);
        const ask = f.getDocFromServer(ref)
            .then((d) => phoneState({ exists: d.exists(), uid: d.exists() ? d.data().uid : '' }, this.user.uid))
            .catch(() => 'unknown');
        const late = new Promise((resolve) => setTimeout(() => resolve('unknown'), PHONE_WAIT_MS));
        return { state: await Promise.race([ask, late]), ref: ref };
    }

    /**
     * Marks the signed-in student as in class (he scanned the code). The rules accept the
     * record only while the code is the current one or the one before it, so a scan needs
     * a live connection: it cannot wait on the phone and be sent later.
     * @param {string} sid - session
     * @param {{token:string}} rec - scan
     * @returns {Promise<string>} 'present'
     * @throws {Error} 'already' (registered before), 'bad-code' (the rules refused the code),
     *         'offline' (no answer from the server in time),
     *         'phone-used' (another student already registered from this phone)
     */
    async markMe(sid, rec)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'sessions', sid, 'attendance', this.user.email);
        const [before, phone] = await Promise.all([f.getDoc(ref).catch(() => null), this.askPhone(sid)]);
        if (before && before.exists() && !before.metadata.hasPendingWrites)
        {
            throw new Error('already');
        }
        if (phone.state === 'used')
        {
            throw new Error('phone-used');
        }
        const write = f.setDoc(ref, {
            email: this.user.email, uid: this.user.uid, name: this.user.name, status: 'present',
            token: rec.token, scannedAt: Date.now()
        }).then(() => 'present');
        const late = new Promise((resolve) => setTimeout(() => resolve('late'), MARK_WAIT_MS));
        let answer;
        try
        {
            answer = await Promise.race([write, late]);
        }
        catch (e)
        {
            throw new Error(e.code === 'permission-denied' ? 'bad-code' : (e.code || e.message));
        }
        if (answer === 'late')
        {
            write.catch(() => {});              // answered later: the student's own record shows the truth
            throw new Error('offline');
        }
        if (phone.state === 'free')
        {
            // registered: from now this phone belongs to this student, for this lesson
            f.setDoc(phone.ref, { uid: this.user.uid, at: f.serverTimestamp() })
                .catch((e) => console.warn('phone lock:', e.code || e.message));
        }
        return answer;
    }

    // ----------------------------------------------------- class photo
    /**
     * Saves the class photo and its face boxes (lecturer). A new photo gets a
     * new version, so students choose again; editing boxes keeps the version.
     * @param {string} sid - session
     * @param {{v:number, image:string, boxes:object[], aspect:number}} photo - photo
     */
    async savePhoto(sid, photo)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'sessions', sid, 'photo', 'main'), {
            v: photo.v, image: photo.image, boxes: photo.boxes, aspect: photo.aspect, at: Date.now()
        });
    }

    /**
     * Watches the class photo.
     * @param {string} sid - session
     * @param {function(object|null):void} cb - receives the photo or null
     * @returns {function():void} unsubscribe
     */
    watchPhoto(sid, cb)
    {
        return this.liveDoc((f) => f.doc(this.db, 'sessions', sid, 'photo', 'main'), (list) => cb(list[0] || null));
    }

    /**
     * The student chooses their face (or says "not in the photo"). The claim
     * document id is version_box, so a second student cannot take the same box:
     * the rules refuse to create it again.
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {number} face - box id, or FACES.NOT_FOUND
     */
    async chooseFace(sid, v, face)
    {
        await this.ready;
        const f = this.fs;
        const batch = f.writeBatch(this.db);
        const mineRef = f.doc(this.db, 'sessions', sid, 'attendance', this.user.email);
        const me = (await f.getDoc(mineRef)).data() || {};
        if (me.photoV === v && me.face === face)
        {
            return;                                                   // the same face again
        }
        if (me.photoV === v && me.face > 0)
        {
            // changing my mind: free my previous face in the same write (one person = one face)
            batch.delete(f.doc(this.db, 'sessions', sid, 'claims', claimId(v, me.face)));
        }
        if (face > 0)
        {
            const claim = f.doc(this.db, 'sessions', sid, 'claims', claimId(v, face));
            if ((await f.getDoc(claim)).exists())
            {
                throw new Error('taken');
            }
            batch.set(claim, { uid: this.user.uid, v: v });
        }
        batch.update(mineRef, { face: face, photoV: v });
        try
        {
            await batch.commit();
        }
        catch (e)
        {
            throw new Error(e.code === 'permission-denied' ? 'taken' : e.message);
        }
    }

    /**
     * Watches which boxes of a photo version are taken (no names: students only see ids).
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {function(Set<number>):void} cb - receives taken box ids
     * @returns {function():void} unsubscribe
     */
    watchTakenFaces(sid, v, cb)
    {
        return this.live((f) => f.query(f.collection(this.db, 'sessions', sid, 'claims'), f.where('v', '==', v)),
            (list) => cb(new Set(list.map((c) => Number(String(c.id).split('_')[1])))));
    }

    /**
     * The student has no box (face hidden, or cut off at the edge): asks for a box
     * where he tapped. The lecturer's page checks it (Gemini) or the lecturer decides.
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {{x:number,y:number,w:number,h:number}} box - the requested box (fractions)
     */
    async requestBox(sid, v, box)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'sessions', sid, 'requests', this.user.email), {
            email: this.user.email, uid: this.user.uid, name: this.user.name, v: v,
            box: { x: box.x, y: box.y, w: box.w, h: box.h }, status: 'pending', reason: '', faceId: 0, at: Date.now()
        });
    }

    /**
     * Watches box requests (lecturer: all; student: own).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives requests
     * @returns {function():void} unsubscribe
     */
    watchBoxRequests(sid, cb)
    {
        if (this.user && this.user.role === 'lecturer')
        {
            return this.live((f) => f.collection(this.db, 'sessions', sid, 'requests'), cb);
        }
        return this.liveDoc((f) => f.doc(this.db, 'sessions', sid, 'requests', this.user.email), cb);
    }

    /**
     * Accepts or refuses a requested box (lecturer). Accepting adds the box to the photo
     * (same version, a new id) and gives it to the student, all in one write.
     * @param {string} sid - session
     * @param {object} req - the request {email, uid, v, box}
     * @param {boolean} ok - accept
     * @param {string} reason - why (Gemini's words or "lecturer")
     * @param {object} photo - the current photo {v, boxes}
     */
    async resolveBoxRequest(sid, req, ok, reason, photo)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'sessions', sid, 'requests', req.email);
        if (!ok || req.v !== photo.v)
        {
            await f.updateDoc(ref, { status: 'no', reason: reason });
            return;
        }
        const boxes = withIds(photo.boxes.concat([req.box]));
        const id = boxes[boxes.length - 1].id;
        const batch = f.writeBatch(this.db);
        batch.update(f.doc(this.db, 'sessions', sid, 'photo', 'main'), { boxes: boxes });
        batch.set(f.doc(this.db, 'sessions', sid, 'claims', claimId(photo.v, id)), { uid: req.uid, v: photo.v });
        batch.update(f.doc(this.db, 'sessions', sid, 'attendance', req.email), { face: id, photoV: photo.v });
        batch.update(ref, { status: 'ok', reason: reason, faceId: id });
        await batch.commit();
    }

    /**
     * Frees a box a student chose by mistake (lecturer).
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {number} face - box id
     * @param {string} email - the student who chose it
     */
    async freeFace(sid, v, face, email)
    {
        await this.ready;
        const f = this.fs;
        const batch = f.writeBatch(this.db);
        batch.delete(f.doc(this.db, 'sessions', sid, 'claims', claimId(v, face)));
        batch.update(f.doc(this.db, 'sessions', sid, 'attendance', email), { face: null, photoV: null });
        await batch.commit();
    }

    /**
     * Sets or clears a student's attendance by hand (lecturer).
     * @param {string} sid - session
     * @param {string} email - student
     * @param {string|null} status - new status, or null to remove
     */
    async setAttendance(sid, email, status)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'sessions', sid, 'attendance', email);
        if (status === null)
        {
            // removing a student also frees his phone: he can register again, and so can
            // the student whose scan it really was
            const batch = f.writeBatch(this.db);
            batch.delete(ref);
            try
            {
                const old = await f.getDoc(ref);
                const uid = old.exists() ? old.data().uid : '';
                if (uid)
                {
                    const phones = await f.getDocs(f.query(f.collection(this.db, 'sessions', sid, 'devices'), f.where('uid', '==', uid)));
                    phones.forEach((d) => batch.delete(d.ref));
                }
            }
            catch (e)
            {
                this.report('phones of ' + sid, e);
            }
            await batch.commit();
            return;
        }
        await f.setDoc(ref, { email: email, status: status, scannedAt: Date.now() }, { merge: true });
    }

    /**
     * Watches attendance (lecturer: everyone; student: own record, with a
     * `pending` flag while it waits to be sent).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives records
     * @returns {function():void} unsubscribe
     */
    watchAttendance(sid, cb)
    {
        if (this.user && this.user.role === 'lecturer')
        {
            return this.live((f) => f.collection(this.db, 'sessions', sid, 'attendance'), cb);
        }
        return this.liveDoc((f) => f.doc(this.db, 'sessions', sid, 'attendance', this.user.email), cb);
    }

    /**
     * Loads attendance of many sessions for the spreadsheet (lecturer).
     * @param {string[]} ids - session ids
     * @returns {Promise<Object<string, Object<string, object>>>} by session, then email
     */
    async loadAttendance(ids)
    {
        await this.ready;
        const f = this.fs;
        const out = {};
        for (const id of ids)
        {
            const snap = await f.getDocs(f.collection(this.db, 'sessions', id, 'attendance'));
            out[id] = {};
            snap.forEach((d) =>
            {
                out[id][d.id] = d.data();
            });
        }
        return out;
    }

    // -------------------------------------------------------- comments
    /**
     * Adds a comment (works offline).
     * @param {string} sid - session
     * @param {{text:string, visibility:string, anonymous:boolean}} c - comment
     */
    async addComment(sid, c)
    {
        await this.ready;
        const f = this.fs;
        f.addDoc(f.collection(this.db, 'sessions', sid, 'comments'), {
            text: c.text, visibility: c.visibility, authorUid: this.user.uid,
            authorName: c.anonymous ? null : this.user.name,
            fromLecturer: this.user.role === 'lecturer', createdAt: Date.now()
        }).catch((e) => this.report('comment', e));
    }

    /**
     * Changes the text of my own comment (Maor, 30 Nov 2026: a mistake can be fixed). The rules let
     * only its author change it, and only its text; the page shows it as "edited".
     * @param {string} sid - session
     * @param {string} cid - comment id
     * @param {string} text - the new text (1-2000 characters)
     */
    async editComment(sid, cid, text)
    {
        await this.ready;
        await this.fs.updateDoc(this.fs.doc(this.db, 'sessions', sid, 'comments', cid), { text: text, editedAt: Date.now() });
    }

    /**
     * Deletes my own comment (the lecturer may delete any). Its reactions stay unread.
     * @param {string} sid - session
     * @param {string} cid - comment id
     */
    async deleteComment(sid, cid)
    {
        await this.ready;
        await this.fs.deleteDoc(this.fs.doc(this.db, 'sessions', sid, 'comments', cid));
    }

    /**
     * Watches the comments the user may see. Students need two queries
     * (public + my own), because Firestore only runs queries the rules allow.
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives comments, oldest first
     * @returns {function():void} unsubscribe
     */
    watchComments(sid, cb)
    {
        const col = (f) => f.collection(this.db, 'sessions', sid, 'comments');
        if (this.user.role === 'lecturer')
        {
            return this.live((f) => f.query(col(f), f.orderBy('createdAt')), cb);
        }
        let pub = [];
        let mine = [];
        const emit = () =>
        {
            const byId = new Map();
            for (const c of pub.concat(mine))
            {
                byId.set(c.id, c);
            }
            cb(Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt));
        };
        const u1 = this.live((f) => f.query(col(f), f.where('visibility', '==', 'public')), (l) =>
        {
            pub = l;
            emit();
        });
        const u2 = this.live((f) => f.query(col(f), f.where('authorUid', '==', this.user.uid)), (l) =>
        {
            mine = l;
            emit();
        });
        return () =>
        {
            u1();
            u2();
        };
    }

    /**
     * Sets my emojis on a public comment (an empty list removes my reaction).
     * One document per comment and user, so each emoji counts once per person.
     * @param {string} sid - session
     * @param {string} cid - comment id
     * @param {string[]} emojis - emoji keys (core/reactions.js)
     */
    async react(sid, cid, emojis)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'sessions', sid, 'reactions', reactionId(cid, this.user.uid));
        const clean = cleanEmojis(emojis);
        const write = clean.length === 0 ? f.deleteDoc(ref) : f.setDoc(ref, { cid: cid, uid: this.user.uid, emojis: clean });
        write.catch((e) => this.report('reaction', e));
    }

    /**
     * Watches the emoji reactions of a lecture (only public comments have them).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives {cid, uid, emojis} records
     * @returns {function():void} unsubscribe
     */
    watchReactions(sid, cb)
    {
        return this.live((f) => f.collection(this.db, 'sessions', sid, 'reactions'), cb);
    }

    // -------------------------------------------------- live quiz (Kahoot style)
    /**
     * Creates a quiz (lecturer). The answer key goes to a lecturer-only document.
     * @param {string} sid - session
     * @param {{title:string, questions:object[]}} quiz - a valid quiz (with correct answers)
     * @returns {Promise<string>} quiz id
     */
    async createQuiz(sid, quiz)
    {
        await this.ready;
        const f = this.fs;
        const parts = splitKey(quiz);
        const ref = f.doc(f.collection(this.db, 'sessions', sid, 'quizzes'));
        const batch = f.writeBatch(this.db);
        batch.set(ref, Object.assign(parts.public, { state: newQuizState(), createdAt: Date.now() }));
        batch.set(f.doc(this.db, 'sessions', sid, 'quizzes', ref.id, 'secret', 'key'), { key: parts.key });
        await batch.commit();
        return ref.id;
    }

    /**
     * Watches the quizzes of a session, newest first.
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives quizzes
     * @returns {function():void} unsubscribe
     */
    watchQuizzes(sid, cb)
    {
        return this.live((f) => f.query(f.collection(this.db, 'sessions', sid, 'quizzes'), f.orderBy('createdAt', 'desc')), cb);
    }

    /**
     * Reads the answer key (lecturer).
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @returns {Promise<number[]>} correct option per question
     */
    async loadQuizKey(sid, qid)
    {
        await this.ready;
        const d = await this.fs.getDoc(this.fs.doc(this.db, 'sessions', sid, 'quizzes', qid, 'secret', 'key'));
        return d.exists() ? d.data().key : [];
    }

    /**
     * Moves the quiz on (lecturer): lobby -> question -> reveal -> board -> ... -> end.
     * startedAt 'now' = the server's clock (the rules time the answers with it).
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @param {object} state - the new state
     */
    async setQuizState(sid, qid, state)
    {
        await this.ready;
        const f = this.fs;
        const st = Object.assign({}, state);
        if (st.startedAt === 'now')
        {
            st.startedAt = f.serverTimestamp();
        }
        await f.updateDoc(f.doc(this.db, 'sessions', sid, 'quizzes', qid), { state: st });
    }

    /**
     * Answers the current question (student); once per question, timed by the server.
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @param {number} index - question
     * @param {number} option - chosen answer
     */
    async answerQuiz(sid, qid, index, option)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'sessions', sid, 'quizzes', qid, 'answers', this.user.uid + '_' + index), {
            uid: this.user.uid, name: this.user.name, index: index, option: option, at: f.serverTimestamp()
        });
    }

    /**
     * Watches answers (lecturer: everyone's; student: own), with `at` in ms.
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @param {function(object[]):void} cb - receives answers
     * @returns {function():void} unsubscribe
     */
    watchQuizAnswers(sid, qid, cb)
    {
        const col = (f) => f.collection(this.db, 'sessions', sid, 'quizzes', qid, 'answers');
        const fix = (list) => cb(list.map((a) => Object.assign({}, a, { at: toMs(a.at, Date.now()) })));
        if (this.user.role === 'lecturer')
        {
            return this.live(col, fix);
        }
        return this.live((f) => f.query(col(f), f.where('uid', '==', this.user.uid)), fix);
    }

    // ------------------------------------------------------ transcript
    /**
     * Stores one transcript piece (lecturer).
     * @param {string} sid - session
     * @param {number} index - piece number
     * @param {string} text - text
     */
    async addTranscript(sid, index, text)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'sessions', sid, 'transcript', String(index).padStart(5, '0')),
            { index: index, text: text });
    }

    /**
     * Watches the transcript in order.
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives pieces
     * @returns {function():void} unsubscribe
     */
    watchTranscript(sid, cb)
    {
        return this.live((f) => f.query(f.collection(this.db, 'sessions', sid, 'transcript'), f.orderBy('index')), cb);
    }

    /**
     * Removes the lesson's transcript (lecturer): a transcript file replaces what was there.
     * @param {string} sid - session
     */
    async clearTranscript(sid)
    {
        await this.ready;
        const f = this.fs;
        const snap = await f.getDocs(f.collection(this.db, 'sessions', sid, 'transcript'));
        let batch = f.writeBatch(this.db);
        let n = 0;
        for (const d of snap.docs)
        {
            batch.delete(d.ref);
            n++;
            if (n % BATCH_SIZE === 0)
            {
                await batch.commit();
                batch = f.writeBatch(this.db);
            }
        }
        if (n % BATCH_SIZE !== 0)
        {
            await batch.commit();
        }
    }

    // ------------------------------------- the lecturer's own lesson report
    /**
     * Stores the lecturer's report on a recorded lesson, in sessions/{s}/private/coach:
     * the rules let only the lecturer read it (it is feedback for the lecturer).
     * @param {string} sid - session
     * @param {{stats:object, report:?object, at:number}} coach - the report
     */
    async saveCoach(sid, coach)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'sessions', sid, 'private', 'coach'), JSON.parse(JSON.stringify(coach)));
    }

    /**
     * Reads the lecturer's report of a lesson (lecturer).
     * @param {string} sid - session
     * @returns {Promise<?{stats:object, report:?object, at:number}>} the report, or null
     */
    async loadCoach(sid)
    {
        await this.ready;
        const d = await this.fs.getDoc(this.fs.doc(this.db, 'sessions', sid, 'private', 'coach'));
        return d.exists() ? d.data() : null;
    }

    // ----------------------------------------------------- assignments
    /**
     * Creates an assignment (lecturer): the PDF, its text for the AI, and the deadline.
     * The PDF is saved first, in pieces (a Firestore document holds 1 MB at most), so
     * students never see an assignment whose file is still missing.
     * @param {{title:string, requirements:string, due:string, dueAt:number,
     *          pdf:?{name:string, size:number, data:string}}} a - assignment; pdf.data is base64
     * @returns {Promise<string>} id
     */
    async createAssignment(a)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(f.collection(this.db, 'assignments'));
        let pdf = null;
        if (a.pdf && a.pdf.data)
        {
            const parts = splitParts(a.pdf.data, HW.PART_CHARS);
            for (let i = 0; i < parts.length; i++)
            {
                await f.setDoc(f.doc(this.db, 'assignments', ref.id, 'pdf', String(i)), { index: i, data: parts[i] });
            }
            pdf = { name: a.pdf.name, size: a.pdf.size, parts: parts.length };
        }
        await f.setDoc(ref, {
            title: a.title, requirements: a.requirements || '', due: a.due || '', dueAt: a.dueAt || 0, pdf: pdf, createdAt: Date.now(),
            course: a.course && a.course !== MAIN ? a.course : undefined
        });
        return ref.id;
    }

    /**
     * Changes an assignment's deadline or title (lecturer).
     * @param {string} aid - assignment
     * @param {{title?:string, due?:string, dueAt?:number}} fields - new values
     */
    async updateAssignment(aid, fields)
    {
        await this.ready;
        await this.fs.updateDoc(this.fs.doc(this.db, 'assignments', aid), fields);
    }

    /**
     * Reads the assignment's PDF (its pieces, in order).
     * @param {string} aid - assignment
     * @returns {Promise<string|null>} the PDF as base64, or null when there is none
     */
    async assignmentPdf(aid)
    {
        await this.ready;
        const f = this.fs;
        const snap = await f.getDocs(f.query(f.collection(this.db, 'assignments', aid, 'pdf'), f.orderBy('index')));
        if (snap.empty)
        {
            return null;
        }
        return snap.docs.map((d) => d.data().data).join('');
    }

    // ------------------------------------- an assignment changes after it is published (decision 87)
    // The notes and the files' names are kept on the assignment itself (every student of the site
    // reads it, only a lecturer writes it); a file's content is kept in pieces in
    // assignments/{a}/files/{id}_{i}. One lecturer changes an assignment at a time: a change reads
    // the assignment and writes the new list (no transaction, as everywhere in this store).

    /**
     * Changes the notes of an assignment.
     * @param {string} aid - assignment
     * @param {function(object[]):object[]} change - the new list from the old one
     */
    async changeNotes(aid, change)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'assignments', aid);
        const snap = await f.getDoc(ref);
        if (!snap.exists())
        {
            throw new Error('no-assignment');
        }
        await f.updateDoc(ref, { notes: change(Array.isArray(snap.data().notes) ? snap.data().notes : []) });
    }

    /**
     * Publishes a note to the class on an assignment (lecturer); "the deadline moved" is one too.
     * @param {string} aid - assignment
     * @param {{text:string}|{kind:'due', from:number, to:number}} input - what the note says
     * @returns {Promise<string>} the note's id
     */
    async addAssignmentNote(aid, input)
    {
        const note = makeNote(input, Date.now(), 'n' + randomId().slice(0, 12));
        await this.changeNotes(aid, (notes) => withNote(notes, note));
        return note.id;
    }

    /**
     * Changes the text of a note (lecturer).
     * @param {string} aid - assignment
     * @param {string} nid - note
     * @param {string} text - the new text
     */
    async editAssignmentNote(aid, nid, text)
    {
        await this.changeNotes(aid, (notes) => editedNotes(notes, nid, text, Date.now()));
    }

    /**
     * Deletes a note (lecturer).
     * @param {string} aid - assignment
     * @param {string} nid - note
     */
    async deleteAssignmentNote(aid, nid)
    {
        await this.changeNotes(aid, (notes) => withoutNote(notes, nid));
    }

    /**
     * Adds a file to an assignment (lecturer). Its pieces are saved first, then its name on the
     * assignment, so a student never sees a file that is still missing.
     * @param {string} aid - assignment
     * @param {{name:string, size:number, type:string, data:string}} file - data is base64
     * @returns {Promise<string>} the file's id
     */
    async addAssignmentFile(aid, file)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'assignments', aid);
        const before = await f.getDoc(ref);
        const problem = fileProblem(file, before.exists() && Array.isArray(before.data().files) ? before.data().files.length : 0);
        if (problem !== '')
        {
            throw new Error(problem);
        }
        const id = 'f' + randomId().slice(0, 12);
        const parts = splitParts(file.data, HW.PART_CHARS);
        for (let i = 0; i < parts.length; i++)
        {
            await f.setDoc(f.doc(this.db, 'assignments', aid, 'files', filePartId(id, i)), { index: i, data: parts[i] });
        }
        const snap = await f.getDoc(ref);
        const files = snap.exists() && Array.isArray(snap.data().files) ? snap.data().files : [];
        await f.updateDoc(ref, { files: files.concat([fileMeta(file, parts.length, Date.now(), id)]) });
        return id;
    }

    /**
     * Takes a file off an assignment (lecturer): its name first, then its pieces.
     * @param {string} aid - assignment
     * @param {string} fid - file
     */
    async removeAssignmentFile(aid, fid)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'assignments', aid);
        const snap = await f.getDoc(ref);
        const files = snap.exists() && Array.isArray(snap.data().files) ? snap.data().files : [];
        const gone = files.find((x) => x && x.id === fid);
        await f.updateDoc(ref, { files: files.filter((x) => x && x.id !== fid) });
        for (let i = 0; gone && i < gone.parts; i++)
        {
            await f.deleteDoc(f.doc(this.db, 'assignments', aid, 'files', filePartId(fid, i)));
        }
    }

    /**
     * Reads a file of an assignment (its pieces, in order).
     * @param {string} aid - assignment
     * @param {string} fid - file
     * @returns {Promise<string|null>} the file as base64, or null when it is not there (or not whole)
     */
    async assignmentFile(aid, fid)
    {
        await this.ready;
        const f = this.fs;
        const snap = await f.getDoc(f.doc(this.db, 'assignments', aid));
        const meta = snap.exists() && Array.isArray(snap.data().files) ? snap.data().files.find((x) => x && x.id === fid) : null;
        if (!meta)
        {
            return null;
        }
        const parts = await Promise.all(Array.from({ length: meta.parts },
            (x, i) => f.getDoc(f.doc(this.db, 'assignments', aid, 'files', filePartId(fid, i)))));
        return parts.every((p) => p.exists()) ? parts.map((p) => p.data().data).join('') : null;
    }

    /**
     * Watches assignments, newest first.
     * @param {function(object[]):void} cb - receives the list
     * @returns {function():void} unsubscribe
     */
    watchAssignments(cb)
    {
        return this.live((f) => f.query(f.collection(this.db, 'assignments'), f.orderBy('createdAt', 'desc')), cb);
    }

    /**
     * Submits or re-submits (student). receivedAt is the SERVER's time (the rules insist),
     * so "on time" or "late" does not depend on the phone's clock.
     * @param {string} aid - assignment
     * @param {{repoUrl:string, files:{name:string,text:string}[]}} s - submission
     */
    async submit(aid, s)
    {
        await this.ready;
        const f = this.fs;
        const email = this.user.email;
        // a PDF goes first, in pieces (a document holds 1 MB at most); the submission then says
        // how many pieces are its own, so pieces left from an earlier, longer PDF are not read
        let pdf = null;
        if (s.pdf && s.pdf.data)
        {
            const parts = splitParts(s.pdf.data, HW.PART_CHARS);
            for (let i = 0; i < parts.length; i++)
            {
                await f.setDoc(f.doc(this.db, 'assignments', aid, 'submissions', email, 'pdf', String(i)), { index: i, data: parts[i] });
            }
            pdf = { name: String(s.pdf.name).slice(0, 200), size: s.pdf.size, parts: parts.length };
        }
        await f.setDoc(f.doc(this.db, 'assignments', aid, 'submissions', email), {
            email: email, name: this.user.name, repoUrl: s.repoUrl, files: s.files, pdf: pdf,
            submittedAt: Date.now(), receivedAt: f.serverTimestamp()
        }, { merge: true });
    }

    /**
     * Reads the PDF of a submission (the lecturer, or the student who sent it).
     * @param {string} aid - assignment
     * @param {string} email - the student
     * @returns {Promise<string|null>} the PDF as base64, or null when there is none
     */
    async submissionPdf(aid, email)
    {
        await this.ready;
        const f = this.fs;
        const sub = await f.getDoc(f.doc(this.db, 'assignments', aid, 'submissions', email));
        const meta = sub.exists() ? sub.data().pdf : null;
        if (!meta || !(meta.parts > 0))
        {
            return null;
        }
        const snap = await f.getDocs(f.query(f.collection(this.db, 'assignments', aid, 'submissions', email, 'pdf'), f.orderBy('index')));
        const parts = snap.docs.map((d) => d.data()).filter((d) => d.index < meta.parts);
        return parts.length === meta.parts ? parts.map((d) => d.data).join('') : null;
    }

    /**
     * Keeps the AI's review of the signed-in student's own work (decision 29 Nov 2026):
     * assignments/{a}/reviews/{e-mail}, which only that student can read (not the lecturer).
     * @param {string} aid - assignment
     * @param {{kind:string, check:object, removed:object}} review - 'submitted' | 'draft', the check, what was taken out first
     */
    async saveReview(aid, review)
    {
        await this.ready;
        const clean = cleanReview(review);
        if (clean === null)
        {
            throw new Error('bad-review');
        }
        const f = this.fs;
        await f.setDoc(f.doc(this.db, 'assignments', aid, 'reviews', this.user.email), Object.assign(clean, { at: f.serverTimestamp() }));
    }

    /**
     * Watches the signed-in student's review of one assignment.
     * @param {string} aid - assignment
     * @param {function(?object):void} cb - receives {kind, check, removed, at (ms)} or null
     * @returns {function():void} unsubscribe
     */
    watchReview(aid, cb)
    {
        return this.liveDoc((f) => f.doc(this.db, 'assignments', aid, 'reviews', this.user.email),
            (rows) => cb(rows[0] ? Object.assign({}, rows[0], { at: toMs(rows[0].at, Date.now()) }) : null));
    }

    /**
     * Watches submissions (lecturer: all; student: own).
     * @param {string} aid - assignment
     * @param {function(object[]):void} cb - receives submissions
     * @returns {function():void} unsubscribe
     */
    watchSubmissions(aid, cb)
    {
        const plain = (rows) => cb(rows.map((r) => Object.assign({}, r, { receivedAt: toMs(r.receivedAt, null) })));
        if (this.user.role === 'lecturer')
        {
            return this.live((f) => f.collection(this.db, 'assignments', aid, 'submissions'), plain);
        }
        return this.liveDoc((f) => f.doc(this.db, 'assignments', aid, 'submissions', this.user.email), plain);
    }

    /**
     * Sets grade / feedback (lecturer).
     * @param {string} aid - assignment
     * @param {string} email - student
     * @param {object} fields - {grade?, feedback?}
     */
    async updateSubmission(aid, email, fields)
    {
        await this.ready;
        await this.fs.updateDoc(this.fs.doc(this.db, 'assignments', aid, 'submissions', email), fields);
    }

    /**
     * Counts one AI check of the signed-in student. With the AI Worker this is done BY the
     * Worker (it will not call the AI otherwise); this method is for the other key sources.
     * The rules allow only "+1" steps up to the daily limit, so the counter cannot be cheated.
     * @param {string} aid - assignment
     * @returns {Promise<{day:number, n:number}>} the counter after this check
     * @throws {Error} 'check-limit' when today's checks are used up
     */
    async takeCheck(aid)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'assignments', aid, 'checks', this.user.uid);
        const old = await f.getDoc(ref);
        const next = nextCounter(old.exists() ? old.data() : null, Date.now(), HW.CHECKS_PER_DAY);
        if (next === null)
        {
            throw new Error('check-limit');
        }
        await f.setDoc(ref, next);
        return next;
    }

    /**
     * Watches the signed-in student's check counter of one assignment.
     * @param {string} aid - assignment
     * @param {function(?{day:number, n:number}):void} cb - receives the counter or null
     * @returns {function():void} unsubscribe
     */
    watchChecks(aid, cb)
    {
        return this.liveDoc((f) => f.doc(this.db, 'assignments', aid, 'checks', this.user.uid), (rows) => cb(rows[0] || null));
    }

    /**
     * The anonymous sentences about the OTHER students' work (for the comparison in a check).
     * A sentence is stored under a random id; only its owner knows which one is theirs.
     * @param {string} aid - assignment
     * @returns {Promise<string[]>} sentences, no names
     */
    async classDigest(aid)
    {
        await this.ready;
        const f = this.fs;
        const mine = await f.getDoc(f.doc(this.db, 'assignments', aid, 'mine', this.user.uid));
        const myId = mine.exists() ? mine.data().digestId : '';
        const snap = await f.getDocs(f.query(f.collection(this.db, 'assignments', aid, 'digest'), f.limit(HW.DIGEST_PEERS + 1)));
        return snap.docs.filter((d) => d.id !== myId).map((d) => String(d.data().line || '')).slice(0, HW.DIGEST_PEERS);
    }

    /**
     * Saves the anonymous sentence about the signed-in student's own work (replaces the old one).
     * mine/{uid} (private) remembers the random id of my sentence in digest/.
     * @param {string} aid - assignment
     * @param {string} line - one or two neutral sentences, no names
     */
    async saveDigest(aid, line)
    {
        await this.ready;
        const f = this.fs;
        const mineRef = f.doc(this.db, 'assignments', aid, 'mine', this.user.uid);
        const mine = await f.getDoc(mineRef);
        let id = mine.exists() ? mine.data().digestId : '';
        if (!id)
        {
            id = randomId();
            await f.setDoc(mineRef, { digestId: id });
        }
        await f.setDoc(f.doc(this.db, 'assignments', aid, 'digest', id), {
            line: String(line).slice(0, HW.DIGEST_CHARS), at: f.serverTimestamp()
        });
    }

    // ------------------------------------- a student's request with a note (decision 65)
    /**
     * Writes the signed-in student's request (his own document, waiting for an answer).
     * @param {string[]} path - where: ['sessions', sid, 'asks'] or ['assignments', aid, 'extensions']
     * @param {string} note - his note (cleanNote)
     */
    async ask(path, note)
    {
        await this.ready;
        const f = this.fs;
        await f.setDoc(f.doc(this.db, ...path, this.user.email), {
            email: this.user.email, uid: this.user.uid, name: String(this.user.name || this.user.email).slice(0, 100),
            note: note, status: 'pending', at: f.serverTimestamp()
        });
    }

    /**
     * Watches one request document (the student's own).
     * @param {string[]} path - as in ask()
     * @param {function(?object):void} cb - receives the request (at in ms) or null
     * @returns {function():void} unsubscribe
     */
    watchMine(path, cb)
    {
        // quiet when the rules do not know requests yet (they are published by hand): no request
        return this.liveDoc((f) => f.doc(this.db, ...path, this.user.email),
            (rows) => cb(rows[0] ? Object.assign({}, rows[0], { at: toMs(rows[0].at, Date.now()) }) : null), () => cb(null));
    }

    /**
     * Watches every request of a lesson or an assignment (lecturer).
     * @param {string[]} path - as in ask()
     * @param {function(object[]):void} cb - receives the requests (at in ms)
     * @returns {function():void} unsubscribe
     */
    watchAll(path, cb)
    {
        return this.live((f) => f.collection(this.db, ...path),
            (rows) => cb(rows.map((r) => Object.assign({}, r, { at: toMs(r.at, Date.now()) }))), () => cb([]));
    }

    /**
     * "I was in this lesson" (student), with a note for the lecturer.
     * @param {string} sid - the lesson
     * @param {string} note - why he is not registered
     */
    async askAttendance(sid, note)
    {
        await this.ask(['sessions', sid, 'asks'], note);
    }

    /**
     * Watches my own attendance request in a lesson (student).
     * @param {string} sid - the lesson
     * @param {function(?object):void} cb - receives it or null
     * @returns {function():void} unsubscribe
     */
    watchMyAsk(sid, cb)
    {
        return this.watchMine(['sessions', sid, 'asks'], cb);
    }

    /**
     * Watches a lesson's attendance requests (lecturer).
     * @param {string} sid - the lesson
     * @param {function(object[]):void} cb - receives them
     * @returns {function():void} unsubscribe
     */
    watchAsks(sid, cb)
    {
        return this.watchAll(['sessions', sid, 'asks'], cb);
    }

    /**
     * "I am in this lesson" (student; Maor, 30 Nov 2026): the first time he opened the open lesson on
     * his phone, by the join code or from the site. The first of a lesson's three checkpoints (joined,
     * registered with the attendance code, marked in the class photo). Written once: the rules let
     * nobody change it, so the time stays the time he came in.
     * @param {string} sid - the open lesson
     */
    async joinLesson(sid)
    {
        await this.ready;
        const f = this.fs;
        const ref = f.doc(this.db, 'sessions', sid, 'joins', this.user.email);
        if ((await f.getDoc(ref)).exists())
        {
            return;
        }
        await f.setDoc(ref, {
            email: this.user.email, uid: this.user.uid, name: String(this.user.name || this.user.email).slice(0, 100), at: f.serverTimestamp()
        });
    }

    /**
     * Watches who joined a lesson (lecturer).
     * @param {string} sid - the lesson
     * @param {function(object[]):void} cb - receives {email, uid, name, at (ms)}
     * @returns {function():void} unsubscribe
     */
    watchJoins(sid, cb)
    {
        // quiet until the rules know joins (they are published by hand): nobody joined
        return this.watchAll(['sessions', sid, 'joins'], cb);
    }

    /**
     * Answers an attendance request (lecturer): yes marks the student by hand, in one write
     * with the answer.
     * @param {string} sid - the lesson
     * @param {{email:string, name:string}} req - the request
     * @param {boolean} ok - mark him
     */
    async answerAsk(sid, req, ok)
    {
        await this.ready;
        const f = this.fs;
        const batch = f.writeBatch(this.db);
        if (ok)
        {
            batch.set(f.doc(this.db, 'sessions', sid, 'attendance', req.email),
                { email: req.email, name: req.name || req.email, status: 'manual', scannedAt: Date.now() }, { merge: true });
        }
        batch.update(f.doc(this.db, 'sessions', sid, 'asks', req.email), { status: ok ? 'ok' : 'no' });
        await batch.commit();
    }

    /**
     * "More time, please" for an assignment (student), with a note.
     * @param {string} aid - the assignment
     * @param {string} note - why
     */
    async askExtension(aid, note)
    {
        await this.ask(['assignments', aid, 'extensions'], note);
    }

    /**
     * Watches my own request for more time (student).
     * @param {string} aid - the assignment
     * @param {function(?object):void} cb - receives it or null
     * @returns {function():void} unsubscribe
     */
    watchMyExtension(aid, cb)
    {
        return this.watchMine(['assignments', aid, 'extensions'], cb);
    }

    /**
     * Watches an assignment's requests for more time (lecturer).
     * @param {string} aid - the assignment
     * @param {function(object[]):void} cb - receives them
     * @returns {function():void} unsubscribe
     */
    watchExtensions(aid, cb)
    {
        return this.watchAll(['assignments', aid, 'extensions'], cb);
    }

    /**
     * Answers a request for more time (lecturer): yes with the student's own new deadline.
     * @param {string} aid - the assignment
     * @param {string} email - the student
     * @param {boolean} ok - give more time
     * @param {number} [until] - the new deadline (ms), when ok
     */
    async answerExtension(aid, email, ok, until)
    {
        await this.ready;
        await this.fs.updateDoc(this.fs.doc(this.db, 'assignments', aid, 'extensions', email),
            ok ? { status: 'ok', until: Math.round(until) } : { status: 'no' });
    }

    // ------------------------------------------------- LOW-LEVEL HELPERS
    /**
     * Runs a live query and calls cb with plain objects (plus id and pending).
     * @param {function(object):object} build - receives the firestore module, returns a query
     * @param {function(object[]):void} cb - receives rows
     * @param {function(object):void} [onError] - instead of telling the page (a read that may be refused)
     * @returns {function():void} unsubscribe
     */
    live(build, cb, onError = null)
    {
        let unsub = null;
        let stopped = false;
        this.ready.then(() =>
        {
            if (stopped)
            {
                return;
            }
            unsub = this.fs.onSnapshot(build(this.fs), { includeMetadataChanges: true }, (snap) =>
            {
                const rows = [];
                snap.forEach((d) => rows.push(Object.assign({ id: d.id, pending: d.metadata.hasPendingWrites }, d.data())));
                cb(rows);
            }, (e) => (onError ? onError(e) : this.report('live ' + pathOf(build(this.fs)), e)));
        }, () => {});                // Google's code did not load: the page says so (store.ready)
        return () =>
        {
            stopped = true;
            if (unsub)
            {
                unsub();
            }
        };
    }

    /**
     * Like live(), for one document: cb gets [] or [row].
     * @param {function(object):object} build - returns a document reference
     * @param {function(object[]):void} cb - receives rows
     * @param {function(object):void} [onError] - instead of telling the page (a read that may be refused)
     * @returns {function():void} unsubscribe
     */
    liveDoc(build, cb, onError = null)
    {
        let unsub = null;
        let stopped = false;
        this.ready.then(() =>
        {
            if (stopped)
            {
                return;
            }
            unsub = this.fs.onSnapshot(build(this.fs), { includeMetadataChanges: true }, (d) =>
            {
                if (!d.exists())
                {
                    cb([]);
                    return;
                }
                cb([Object.assign({ id: d.id, pending: d.metadata.hasPendingWrites }, d.data())]);
            }, (e) => (onError ? onError(e) : this.report('live ' + pathOf(build(this.fs)), e)));
        }, () => {});                // Google's code did not load: the page says so (store.ready)
        return () =>
        {
            stopped = true;
            if (unsub)
            {
                unsub();
            }
        };
    }
}
