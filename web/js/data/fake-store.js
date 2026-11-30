// =====================================================================
//  fake-store.js - an in-browser stand-in for Firebase
// =====================================================================
// WHY: (1) the automated browser tests run without Firebase;
// (2) "demo mode" lets anyone try the whole flow on one computer with two
// tabs (lecturer tab + student tab) before the Firebase project exists.
// It has EXACTLY the same methods as firebase-store.js; the pages never
// know which one they got (Strategy pattern).
// State lives in localStorage and every change is broadcast to the other
// tabs, so a scan in the student tab shows up live in the lecturer tab.

import { newSessionId, isCurrentCode } from '../core/payload.js';
import { FACES, claimId, withIds } from '../core/faces.js';
import { QUIZ, splitKey, newQuizState } from '../core/quiz.js';
import { reactionId, cleanEmojis } from '../core/reactions.js';
import { HW, nextCounter } from '../core/assignments.js';
import { cleanCourseName, cleanRecordingUrl, cleanReview } from '../core/course.js';
import { putText, getText, clearTexts } from './blob-db.js';
import { MAIN, coursesOf } from '../core/courses.js';
import { makeNote, withNote, editedNotes, withoutNote, fileMeta, fileProblem } from '../core/assignment-updates.js';
import { cleanInfo } from '../core/course-info.js';

const KEY = 'smartclass-demo-v1';
const STATUS_PRESENT = 'present';       // scanned the flicker QR
const DEMO_AWAY = 1;                    // demo sample class: students who do not come
const DEMO_UNMARKED = 2;                // demo sample class: students who do not mark themselves in the photo
const DEMO_ANSWERS_AT_ONCE = 5;         // demo sample class: answers to a question arrive this many at a time
const DEMO_ANSWER_EVERY_MS = 800;
const DEMO_SILENT_EVERY = 6;            // demo sample class: about one student in six does not answer
const CHANNEL = 'smartclass-demo';
const LECTURER = Object.freeze({ uid: 'demo-lecturer', email: 'lecturer@demo', name: 'המרצה (ניסיון)' });

/** A Store backed by localStorage. */
export class FakeStore
{
    /**
     * Creates the store and loads the saved state.
     */
    constructor()
    {
        this.kind = 'demo';
        this.state = load();
        this.saved = localStorage.getItem(KEY);      // the text this copy was read from (see latest)
        this.listeners = new Set();
        this.user = null;
        this.authListeners = new Set();
        this.channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
        if (this.channel)
        {
            this.channel.onmessage = () => this.reloadAndNotify();
        }
        const saved = sessionStorage.getItem(KEY + '-user');
        if (saved)
        {
            this.user = JSON.parse(saved);
        }
    }

    // ------------------------------------------------------------ auth
    /**
     * Calls cb now and on every sign-in change.
     * @param {function(object|null):void} cb - receives {uid,email,name,role} or null
     * @returns {function():void} unsubscribe
     */
    onAuth(cb)
    {
        this.authListeners.add(cb);
        cb(this.user);
        return () => this.authListeners.delete(cb);
    }

    /**
     * Demo sign-in: 'lecturer' or a roster email.
     * @param {string} who - who to be
     * @returns {Promise<void>}
     */
    async signInAs(who)
    {
        if (who === 'lecturer')
        {
            this.user = Object.assign({ role: 'lecturer' }, LECTURER);
        }
        else
        {
            const email = who.trim().toLowerCase();
            const r = this.state.roster[email];
            if (!r)
            {
                throw new Error('not-on-list');
            }
            this.user = { uid: 'demo-' + email, email: email, name: r.first + ' ' + r.last, role: 'student', courses: coursesOf(r) };
            this.sampleStepsAside(email);
        }
        sessionStorage.setItem(KEY + '-user', JSON.stringify(this.user));
        this.fireAuth();
    }

    /** Google sign-in is not available in demo mode. */
    async signInGoogle()
    {
        throw new Error('demo-mode');
    }

    /** Email/password sign-in in demo mode = become the lecturer. */
    async signInLecturer()
    {
        await this.signInAs('lecturer');
    }

    /** Signs out. */
    async signOut()
    {
        this.user = null;
        sessionStorage.removeItem(KEY + '-user');
        this.fireAuth();
    }

    // ---------------------------------------------------------- roster
    /**
     * Replaces the class list.
     * @param {object[]} entries - from rosterFromRows
     */
    async saveRoster(entries)
    {
        this.latest();
        this.state.roster = {};
        for (const e of entries)
        {
            this.state.roster[e.email] = e;
        }
        this.commit();
    }

    /**
     * Returns the class list.
     * @returns {Promise<object[]>} entries sorted by last name
     */
    async listRoster()
    {
        return Object.values(this.state.roster).sort(byLastName);
    }

    // -------------------------------------------------------- sessions
    /**
     * Saves the weekly lecture times (lecturer).
     * @param {object[]} slots - clean slots
     * @param {string} [course] - the course (default: the first)
     */
    async saveSchedule(slots, course = MAIN)
    {
        this.latest();
        if (course === MAIN)
        {
            this.state.schedule = slots;
        }
        else
        {
            this.state.schedules = Object.assign({}, this.state.schedules, { [course]: slots });
        }
        this.commit();
    }

    /**
     * Reads the weekly lecture times.
     * @param {string} [course] - the course (default: the first)
     * @returns {Promise<object[]>} slots
     */
    async loadSchedule(course = MAIN)
    {
        const slots = course === MAIN ? this.state.schedule : (this.state.schedules || {})[course];
        return (slots || []).slice();
    }

    // ------------------------------------------------------------ the course
    /**
     * Saves the course's name (lecturer). Students see it on top of their course page.
     * @param {{name:string}} course - the name
     */
    async saveCourse(course)
    {
        this.latest();
        this.state.course = { name: cleanCourseName(course && course.name) };
        this.commit();
    }

    /**
     * Watches the course's name.
     * @param {function({name:string}):void} cb - receives {name} ('' when none was given)
     * @returns {function():void} unsubscribe
     */
    watchCourse(cb)
    {
        return this.watch(() => ({ name: (this.state.course && this.state.course.name) || '' }), cb);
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
        this.latest();
        this.state.courseInfo = Object.assign({}, this.state.courseInfo, { [course]: clean });
        this.commit();
    }

    /**
     * Watches a course's links and syllabus (decision 92).
     * @param {string} course - the course
     * @param {function({links:object[], syllabusUrl:string, syllabusText:string}):void} cb - receives them (empty when none)
     * @returns {function():void} unsubscribe
     */
    watchCourseInfo(course, cb)
    {
        return this.watch(() => Object.assign({ links: [], syllabusUrl: '', syllabusText: '' }, (this.state.courseInfo || {})[course || MAIN]), cb);
    }

    /**
     * Watches the courses made on the site (all but the first).
     * @param {function({id:string, name:string}[]):void} cb - receives the courses, oldest first
     * @returns {function():void} unsubscribe
     */
    watchCourseList(cb)
    {
        return this.watch(() => (this.state.courses || []).map((c) => ({ id: c.id, name: c.name })), cb);
    }

    /**
     * Watches one course's name.
     * @param {string} cid - the course
     * @param {function({name:string}):void} cb - receives {name}
     * @returns {function():void} unsubscribe
     */
    watchCourseName(cid, cb)
    {
        return this.watch(() => ({ name: ((this.state.courses || []).find((c) => c.id === cid) || { name: '' }).name }), cb);
    }

    /**
     * Creates a course (lecturer).
     * @param {string} name - its name
     * @returns {Promise<string>} its id
     */
    async createCourse(name)
    {
        this.latest();
        const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        this.state.courses = (this.state.courses || []).concat([{ id: id, name: cleanCourseName(name), createdAt: Date.now() }]);
        this.commit();
        return id;
    }

    /**
     * Renames a course (lecturer).
     * @param {string} cid - the course
     * @param {string} name - the new name
     */
    async renameCourse(cid, name)
    {
        this.latest();
        const c = (this.state.courses || []).find((x) => x.id === cid);
        if (c)
        {
            c.name = cleanCourseName(name);
            this.commit();
        }
    }

    /**
     * Opens a lecture.
     * @param {string} title - shown in lists and in the sheet
     * @param {string} [course] - its course (default: the first)
     * @returns {Promise<string>} session id
     */
    async createSession(title, course = MAIN)
    {
        this.latest();
        const id = newSessionId();
        this.state.sessions[id] = {
            id: id, title: title, startedAt: Date.now(), endedAt: null,
            summary: null, headcount: null
        };
        if (course !== MAIN)
        {
            this.state.sessions[id].course = course;
        }
        this.state.sub[id] = { codes: {}, attendance: {}, comments: [], transcript: {} };
        this.commit();
        return id;
    }

    /**
     * Updates session fields (end time, summary, head count).
     * @param {string} id - session
     * @param {object} fields - fields to set
     */
    async updateSession(id, fields)
    {
        this.latest();
        const clean = Object.assign({}, fields);
        if ('recordingUrl' in clean)
        {
            clean.recordingUrl = cleanRecordingUrl(clean.recordingUrl);
            if (clean.recordingUrl === null)
            {
                throw new Error('bad-link');
            }
        }
        Object.assign(this.state.sessions[id], clean);
        this.commit();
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
        this.latest();
        const s = this.state.sessions[id];
        s.endedAt = Date.now();
        s.photoUntil = photoUntil || null;
        if (headcount)
        {
            s.headcount = headcount;
        }
        this.commit();
    }

    /**
     * Deletes a lesson's class photo (lecturer) with "who marked which box" and the box
     * requests; only the numbers stay.
     * @param {string} id - session
     * @param {?object} headcount - the final numbers (keptCount), or null to keep the saved ones
     */
    async forgetPhoto(id, headcount)
    {
        this.latest();
        const s = this.state.sessions[id];
        s.photoUntil = null;
        if (headcount)
        {
            s.headcount = headcount;
        }
        const sub = this.state.sub[id];
        delete sub.photo;
        delete sub.claims;
        delete sub.requests;
        this.commit();
    }

    /**
     * Watches all sessions, newest first.
     * @param {function(object[]):void} cb - receives the list
     * @returns {function():void} unsubscribe
     */
    watchSessions(cb)
    {
        return this.watch(() => Object.values(this.state.sessions).sort(newestFirst), cb);
    }

    // ------------------------------------------------------ attendance
    /**
     * Stores the current QR token (lecturer).
     * @param {string} sid - session
     * @param {string} token - random token
     */
    async publishCode(sid, token)
    {
        this.latest();
        this.state.sub[sid].codes[token] = { createdAt: Date.now() };
        this.commit();
    }


    /**
     * Marks the signed-in student (the same checks the security rules make).
     * @param {string} sid - session
     * @param {{token:string}} rec - scan of the flicker QR (= in class)
     * @returns {Promise<string>} 'present'
     */
    async markMe(sid, rec)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const code = sub ? sub.codes[rec.token] : null;
        if (!code || !isCurrentCode(code.createdAt, Date.now()))
        {
            throw new Error('bad-code');            // unknown, or older than the code before the current one
        }
        this.markWith(sub, STATUS_PRESENT, rec.token);
        return STATUS_PRESENT;
    }

    /**
     * Writes the signed-in student's record, once per lecture.
     * @param {object} sub - the session's data
     * @param {string} status - 'present'
     * @param {string} token - the scanned QR token
     */
    markWith(sub, status, token)
    {
        const email = this.user.email;
        if (sub.attendance[email])
        {
            throw new Error('already');
        }
        sub.attendance[email] = {
            email: email, uid: this.user.uid, name: this.user.name, status: status, token: token, scannedAt: Date.now()
        };
        this.commit();
    }

    // ----------------------------------------------------- class photo
    /**
     * Saves the class photo and its boxes (lecturer).
     * @param {string} sid - session
     * @param {{v:number, image:string, boxes:object[], aspect:number}} photo - photo
     */
    async savePhoto(sid, photo)
    {
        this.latest();
        const sub = this.state.sub[sid];
        sub.photo = { v: photo.v, image: photo.image, boxes: photo.boxes, aspect: photo.aspect, at: Date.now() };
        sub.claims = sub.claims || {};
        this.commit();
    }

    /**
     * Demo only: a practice lesson in this browser, so one person can try the student's
     * flow alone. The signed-in student is registered in it, a class photo is ready and
     * some classmates already marked their boxes. An older practice lesson is ended first,
     * so practice lessons never pile up.
     * @param {string} title - the lesson's title
     * @param {{image:string, boxes:object[], aspect:number}} photo - the sample class photo
     * @param {number} classmates - how many boxes are already taken
     * @returns {Promise<string>} the lesson's id
     */
    async demoPractice(title, photo, classmates)
    {
        await this.demoEndPractice();
        const me = this.user;
        const sid = await this.createSession(title);
        this.latest();
        this.state.sessions[sid].practice = true;
        const sub = this.state.sub[sid];
        const boxes = withIds(photo.boxes);
        sub.photo = { v: 1, image: photo.image, boxes: boxes, aspect: photo.aspect, at: Date.now() };
        sub.claims = {};
        const now = Date.now();
        sub.attendance[me.email] = { email: me.email, uid: me.uid, name: me.name, status: 'present', token: 'demo', scannedAt: now };
        const others = Object.values(this.state.roster).filter((r) => !r.staff && r.email !== me.email);
        const free = boxes.map((b) => b.id);
        for (const r of others.slice(0, classmates))
        {
            const id = free.splice(Math.floor(Math.random() * free.length), 1)[0];
            sub.claims[claimId(1, id)] = { uid: 'demo-' + r.email, v: 1 };
            sub.attendance[r.email] = { email: r.email, uid: 'demo-' + r.email, name: r.first + ' ' + r.last, status: 'present', token: 'demo', scannedAt: now, face: id, photoV: 1 };
        }
        this.commit();
        return sid;
    }

    /** Demo only: ends the practice lessons of this browser and forgets their sample photo. */
    async demoEndPractice()
    {
        this.latest();
        for (const s of Object.values(this.state.sessions))
        {
            if (s.practice === true && s.endedAt === null)
            {
                s.endedAt = Date.now();
                s.photoUntil = null;
                const sub = this.state.sub[s.id];
                delete sub.photo;
                delete sub.claims;
                delete sub.requests;
            }
        }
        this.commit();
    }

    /**
     * Demo only: a practice lesson has no lecturer, so the demo approves the signed-in
     * student's own box request (the same result as the lecturer's "Approve").
     * @param {string} sid - the practice lesson
     */
    async demoApproveRequest(sid)
    {
        this.latest();
        const session = this.state.sessions[sid];
        const sub = this.state.sub[sid];
        const mine = sub && sub.requests ? sub.requests[this.user.email] : null;
        if (!session || session.practice !== true || !mine || mine.status !== 'pending' || !sub.photo)
        {
            return;
        }
        await this.resolveBoxRequest(sid, mine, true, 'demo', null);
    }

    /**
     * Demo only: a person signs in under a name that the sample class used in an open
     * lesson. From now on the person acts for himself: the sample registration (and its
     * box in the photo) is removed, so he can register and mark himself.
     * @param {string} email - the student who signed in
     */
    sampleStepsAside(email)
    {
        this.latest();
        let changed = false;
        for (const lesson of Object.values(this.state.sessions))
        {
            const sub = this.state.sub[lesson.id];
            const rec = sub ? sub.attendance[email] : null;
            if (lesson.endedAt !== null || !rec || rec.sample !== true)
            {
                continue;
            }
            if (sub.claims && rec.face > 0)
            {
                delete sub.claims[claimId(rec.photoV, rec.face)];
            }
            delete sub.attendance[email];
            changed = true;
        }
        if (changed)
        {
            this.commit();
        }
    }

    /**
     * Demo only: sample students register in a lesson as if they scanned the code and,
     * when a class photo is shown, mark themselves in it, so one person can see the
     * lecturer's page with a full class. As in a real lesson, one student stays away
     * and two do not mark themselves.
     * @param {string} sid - the lesson
     * @param {boolean} add - true: register the students who are not registered yet
     * @returns {Promise<number>} how many registered (add), or how many marked themselves
     */
    async demoClass(sid, add)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const lesson = this.state.sessions[sid];
        if (!sub || !lesson || lesson.endedAt !== null)
        {
            return 0;
        }
        const now = Date.now();
        let added = 0;
        if (add)
        {
            const away = Object.values(this.state.roster).filter((r) => !r.staff && !sub.attendance[r.email]);
            for (const r of away.slice(0, Math.max(0, away.length - DEMO_AWAY)))
            {
                sub.attendance[r.email] = {
                    email: r.email, uid: 'demo-' + r.email, name: r.first + ' ' + r.last,
                    status: STATUS_PRESENT, token: 'demo', scannedAt: now - added * 700, sample: true
                };
                added++;
            }
        }
        let marked = 0;
        if (sub.photo)
        {
            const v = sub.photo.v;
            sub.claims = sub.claims || {};
            const free = sub.photo.boxes.map((b) => b.id).filter((id) => !sub.claims[claimId(v, id)]);
            // only the sample students: a person who signed in in another window marks himself
            const todo = Object.values(sub.attendance).filter((a) =>
                a.sample === true && a.status === STATUS_PRESENT && a.photoV !== v);
            for (const a of todo.slice(0, Math.max(0, todo.length - DEMO_UNMARKED)))
            {
                if (free.length === 0)
                {
                    break;
                }
                const id = free.splice(Math.floor(Math.random() * free.length), 1)[0];
                sub.claims[claimId(v, id)] = { uid: a.uid, v: v };
                a.face = id;
                a.photoV = v;
                marked++;
            }
        }
        if (added + marked > 0)
        {
            this.commit();
        }
        return add ? added : marked;
    }

    /**
     * Demo only: takes the sample students out of a lesson, with their marks in the class
     * photo, so one person can try something else in the same lesson. A person who signed
     * in (in another window) stays registered.
     * @param {string} sid - the lesson
     * @returns {Promise<number>} how many were removed
     */
    async demoClassClear(sid)
    {
        this.latest();
        const sub = this.state.sub[sid];
        if (!sub)
        {
            return 0;
        }
        let removed = 0;
        for (const [email, a] of Object.entries(sub.attendance))
        {
            if (a.sample !== true)
            {
                continue;
            }
            for (const [id, claim] of Object.entries(sub.claims || {}))
            {
                if (claim.uid === a.uid)
                {
                    delete sub.claims[id];
                }
            }
            delete sub.attendance[email];
            removed++;
        }
        if (removed > 0)
        {
            this.commit();
        }
        return removed;
    }

    /**
     * Demo only: the sample students answer the open question, a few at a time, so the
     * bars on the board grow as in a real lesson. Some of them do not answer.
     * @param {string} sid - the lesson
     * @param {string} qid - the quiz
     * @param {number} index - the open question
     * @param {number} options - how many answers the question has
     */
    demoAnswers(sid, qid, index, options)
    {
        const send = (rounds) =>
        {
            this.latest();
            const sub = this.state.sub[sid];
            const q = sub && sub.quizzes ? sub.quizzes[qid] : null;
            if (!q || q.state.phase !== 'question' || q.state.index !== index)
            {
                return;                                     // the question was closed meanwhile
            }
            const silent = (a) => a.email.length % DEMO_SILENT_EVERY === 0;
            const waiting = Object.values(sub.attendance).filter((a) =>
                a.sample === true && !silent(a) && !q.answers[a.uid + '_' + index]);
            for (const a of waiting.slice(0, DEMO_ANSWERS_AT_ONCE))
            {
                // each answer is chosen half as often as the one before it: a picture like a
                // real class ("yes" by most, "no" by a few), not a flat one
                let option = 0;
                while (option < options - 1 && Math.random() < 0.45)
                {
                    option++;
                }
                q.answers[a.uid + '_' + index] = { uid: a.uid, name: a.name, index: index, option: option, at: Date.now() };
            }
            if (waiting.length > 0)
            {
                this.commit();
            }
            if (waiting.length > DEMO_ANSWERS_AT_ONCE && rounds > 1)
            {
                setTimeout(() => send(rounds - 1), DEMO_ANSWER_EVERY_MS);
            }
        };
        setTimeout(() => send(12), DEMO_ANSWER_EVERY_MS);
    }

    /**
     * Demo only: registers the signed-in student in an open lesson of this browser with no
     * scan (a computer cannot film its own screen, so two windows of the demo use this).
     * The real stores have no such door: there a registration needs the code from the board.
     * @param {string} sid - the open lesson
     * @returns {Promise<string>} 'present'
     */
    async demoJoin(sid)
    {
        this.latest();
        const lesson = this.state.sessions[sid];
        if (!lesson || lesson.endedAt !== null)
        {
            throw new Error('bad-code');
        }
        this.markWith(this.state.sub[sid], STATUS_PRESENT, 'demo');
        return STATUS_PRESENT;
    }

    /**
     * Watches the class photo.
     * @param {string} sid - session
     * @param {function(object|null):void} cb - receives the photo or null
     * @returns {function():void} unsubscribe
     */
    watchPhoto(sid, cb)
    {
        return this.watch(() => (this.state.sub[sid] && this.state.sub[sid].photo) || null, cb);
    }

    /**
     * The student chooses their face (the same checks the rules make).
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {number} face - box id, or FACES.NOT_FOUND
     */
    async chooseFace(sid, v, face)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const me = sub.attendance[this.user.email];
        if (!me || !sub.photo || sub.photo.v !== v)
        {
            throw new Error('scan-first');
        }
        if (me.photoV === v && me.face === face)
        {
            return;                                       // the same face again: nothing to do
        }
        sub.claims = sub.claims || {};
        // changing my mind: my previous face is freed (one person = one face)
        const old = me.photoV === v && me.face > 0 ? claimId(v, me.face) : null;
        if (face > 0)
        {
            if (sub.claims[claimId(v, face)])
            {
                throw new Error('taken');
            }
            sub.claims[claimId(v, face)] = { uid: this.user.uid, v: v };
        }
        if (old !== null && sub.claims[old] && sub.claims[old].uid === this.user.uid)
        {
            delete sub.claims[old];
        }
        me.face = face;
        me.photoV = v;
        this.commit();
    }

    /**
     * Watches which boxes of a photo version are taken.
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {function(Set<number>):void} cb - receives ids
     * @returns {function():void} unsubscribe
     */
    watchTakenFaces(sid, v, cb)
    {
        return this.watch(() => Object.keys((this.state.sub[sid] && this.state.sub[sid].claims) || {})
            .filter((k) => k.startsWith(v + '_')).map((k) => Number(k.split('_')[1])), (ids) => cb(new Set(ids)));
    }

    /**
     * The student asks for a box where he tapped.
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {{x:number,y:number,w:number,h:number}} box - requested box
     */
    async requestBox(sid, v, box)
    {
        this.latest();
        const sub = this.state.sub[sid];
        if (!sub.attendance[this.user.email] || !sub.photo || sub.photo.v !== v)
        {
            throw new Error('scan-first');
        }
        sub.requests = sub.requests || {};
        const old = sub.requests[this.user.email];
        if (old && old.status === 'pending' && old.v === v)
        {
            throw new Error('already');
        }
        sub.requests[this.user.email] = {
            email: this.user.email, uid: this.user.uid, name: this.user.name, v: v,
            box: { x: box.x, y: box.y, w: box.w, h: box.h }, status: 'pending', reason: '', faceId: 0, at: Date.now()
        };
        this.commit();
    }

    /**
     * Watches box requests (lecturer: all; student: own).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives requests
     * @returns {function():void} unsubscribe
     */
    watchBoxRequests(sid, cb)
    {
        return this.watch(() =>
        {
            const all = Object.values((this.state.sub[sid] && this.state.sub[sid].requests) || {});
            return this.user && this.user.role === 'lecturer' ? all : all.filter((r) => this.user && r.email === this.user.email);
        }, cb);
    }

    /**
     * Accepts or refuses a requested box (lecturer).
     * @param {string} sid - session
     * @param {object} req - the request
     * @param {boolean} ok - accept
     * @param {string} reason - why
     * @param {object} photo - current photo
     */
    async resolveBoxRequest(sid, req, ok, reason, photo)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const r = sub.requests[req.email];
        if (!ok || req.v !== sub.photo.v)
        {
            Object.assign(r, { status: 'no', reason: reason });
            this.commit();
            return;
        }
        sub.photo.boxes = withIds(sub.photo.boxes.concat([req.box]));
        const id = sub.photo.boxes[sub.photo.boxes.length - 1].id;
        sub.claims = sub.claims || {};
        sub.claims[claimId(sub.photo.v, id)] = { uid: req.uid, v: sub.photo.v };
        Object.assign(sub.attendance[req.email], { face: id, photoV: sub.photo.v });
        Object.assign(r, { status: 'ok', reason: reason, faceId: id });
        this.commit();
    }

    /**
     * Frees a box chosen by mistake (lecturer).
     * @param {string} sid - session
     * @param {number} v - photo version
     * @param {number} face - box id
     * @param {string} email - the student
     */
    async freeFace(sid, v, face, email)
    {
        this.latest();
        const sub = this.state.sub[sid];
        delete (sub.claims || {})[claimId(v, face)];
        const r = sub.attendance[email];
        if (r)
        {
            r.face = null;
            r.photoV = null;
        }
        this.commit();
    }

    /**
     * Sets or clears a student's attendance by hand (lecturer).
     * @param {string} sid - session
     * @param {string} email - student
     * @param {string|null} status - 'present' | 'manual' | null to remove
     */
    async setAttendance(sid, email, status)
    {
        this.latest();
        const att = this.state.sub[sid].attendance;
        if (status === null)
        {
            delete att[email];
        }
        else
        {
            const old = att[email] || { email: email, name: email };
            att[email] = Object.assign({}, old, { status: status, scannedAt: Date.now() });
        }
        this.commit();
    }

    /**
     * Watches attendance of a session (lecturer: everyone; student: only themselves).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives records
     * @returns {function():void} unsubscribe
     */
    watchAttendance(sid, cb)
    {
        return this.watch(() => this.visibleAttendance(sid), cb);
    }

    /**
     * Loads attendance of many sessions for the spreadsheet.
     * @param {string[]} ids - session ids
     * @returns {Promise<Object<string, Object<string, object>>>} by session, then email
     */
    async loadAttendance(ids)
    {
        const out = {};
        for (const id of ids)
        {
            out[id] = Object.assign({}, (this.state.sub[id] || {}).attendance || {});
        }
        return out;
    }

    // -------------------------------------------------------- comments
    /**
     * Adds a comment.
     * @param {string} sid - session
     * @param {{text:string, visibility:string, anonymous:boolean}} c - comment
     */
    async addComment(sid, c)
    {
        this.latest();
        this.state.sub[sid].comments.push({
            id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            text: c.text, visibility: c.visibility, authorUid: this.user.uid,
            authorName: c.anonymous ? null : this.user.name,
            fromLecturer: this.user.role === 'lecturer', createdAt: Date.now()
        });
        this.commit();
    }

    /** @see FirebaseStore#editComment */
    async editComment(sid, cid, text)
    {
        this.latest();
        const c = ((this.state.sub[sid] || {}).comments || []).find((x) => x.id === cid);
        if (!c || c.authorUid !== this.user.uid)
        {
            throw new Error('not-yours');            // as the rules: only its author changes it
        }
        c.text = text;
        c.editedAt = Date.now();
        this.commit();
    }

    /** @see FirebaseStore#deleteComment */
    async deleteComment(sid, cid)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const c = ((sub || {}).comments || []).find((x) => x.id === cid);
        if (!c || (c.authorUid !== this.user.uid && this.user.role !== 'lecturer'))
        {
            throw new Error('not-yours');
        }
        sub.comments = sub.comments.filter((x) => x.id !== cid);
        this.commit();
    }

    /**
     * Watches the comments the signed-in user may see.
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives comments, oldest first
     * @returns {function():void} unsubscribe
     */
    watchComments(sid, cb)
    {
        return this.watch(() => this.visibleComments(sid), cb);
    }

    /**
     * Sets my emojis on a public comment (an empty list removes my reaction).
     * @param {string} sid - session
     * @param {string} cid - comment id
     * @param {string[]} emojis - emoji keys (core/reactions.js)
     */
    async react(sid, cid, emojis)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const c = sub.comments.find((x) => x.id === cid);
        if (!c || c.visibility !== 'public')
        {
            throw new Error('public comments only');
        }
        sub.reactions = sub.reactions || {};
        const id = reactionId(cid, this.user.uid);
        const clean = cleanEmojis(emojis);
        if (clean.length === 0)
        {
            delete sub.reactions[id];
        }
        else
        {
            sub.reactions[id] = { cid: cid, uid: this.user.uid, emojis: clean };
        }
        this.commit();
    }

    /**
     * Watches the emoji reactions of a lecture (only on public comments, so everyone may see them).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives {cid, uid, emojis} records
     * @returns {function():void} unsubscribe
     */
    watchReactions(sid, cb)
    {
        return this.watch(() => Object.values((this.state.sub[sid] && this.state.sub[sid].reactions) || {}), cb);
    }

    // -------------------------------------------------- live quiz (Kahoot style)
    /**
     * Creates a quiz (lecturer); the key is kept apart (students never get it).
     * @param {string} sid - session
     * @param {object} quiz - valid quiz
     * @returns {Promise<string>} quiz id
     */
    async createQuiz(sid, quiz)
    {
        this.latest();
        const sub = this.state.sub[sid];
        sub.quizzes = sub.quizzes || {};
        const qid = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const parts = splitKey(quiz);
        sub.quizzes[qid] = Object.assign(parts.public, { id: qid, state: newQuizState(), createdAt: Date.now(), answers: {} });
        sub.quizKeys = sub.quizKeys || {};
        sub.quizKeys[qid] = parts.key;
        this.commit();
        return qid;
    }

    /**
     * Watches the quizzes of a session, newest first (without answers).
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives quizzes
     * @returns {function():void} unsubscribe
     */
    watchQuizzes(sid, cb)
    {
        return this.watch(() => Object.values((this.state.sub[sid] && this.state.sub[sid].quizzes) || {})
            .map((q) => Object.assign({}, q, { answers: undefined }))
            .sort((a, b) => b.createdAt - a.createdAt), cb);
    }

    /**
     * Reads the answer key (lecturer).
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @returns {Promise<number[]>} key
     */
    async loadQuizKey(sid, qid)
    {
        return ((this.state.sub[sid].quizKeys || {})[qid] || []).slice();
    }

    /**
     * Moves the quiz on (lecturer).
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @param {object} state - new state ('now' = this moment)
     */
    async setQuizState(sid, qid, state)
    {
        this.latest();
        const st = Object.assign({}, state);
        if (st.startedAt === 'now')
        {
            st.startedAt = Date.now();
        }
        this.state.sub[sid].quizzes[qid].state = st;
        this.commit();
    }

    /**
     * Answers the current question (the same checks as the rules).
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @param {number} index - question
     * @param {number} option - answer
     */
    async answerQuiz(sid, qid, index, option)
    {
        this.latest();
        const q = this.state.sub[sid].quizzes[qid];
        const st = q.state;
        const id = this.user.uid + '_' + index;
        const seconds = q.questions[index].seconds;
        if (st.phase !== 'question' || st.index !== index || q.answers[id]
            || (seconds > 0 && Date.now() > st.startedAt + seconds * 1000 + QUIZ.GRACE_MS))
        {
            throw new Error('closed');
        }
        q.answers[id] = { uid: this.user.uid, name: this.user.name, index: index, option: option, at: Date.now() };
        this.commit();
    }

    /**
     * Watches answers (lecturer: all; student: own).
     * @param {string} sid - session
     * @param {string} qid - quiz
     * @param {function(object[]):void} cb - receives answers
     * @returns {function():void} unsubscribe
     */
    watchQuizAnswers(sid, qid, cb)
    {
        return this.watch(() =>
        {
            const q = this.state.sub[sid] && this.state.sub[sid].quizzes && this.state.sub[sid].quizzes[qid];
            const all = Object.values((q && q.answers) || {});
            return this.user && this.user.role === 'lecturer' ? all : all.filter((a) => this.user && a.uid === this.user.uid);
        }, cb);
    }

    // ------------------------------------------------------ transcript
    /**
     * Stores one transcript piece (lecturer).
     * @param {string} sid - session
     * @param {number} index - piece number, in order
     * @param {string} text - the text
     */
    async addTranscript(sid, index, text)
    {
        this.latest();
        this.state.sub[sid].transcript[index] = { index: index, text: text };
        this.commit();
    }

    /**
     * Watches the transcript pieces in order.
     * @param {string} sid - session
     * @param {function(object[]):void} cb - receives pieces
     * @returns {function():void} unsubscribe
     */
    watchTranscript(sid, cb)
    {
        return this.watch(() => Object.values((this.state.sub[sid] && this.state.sub[sid].transcript) || {}).sort(byIndex), cb);
    }

    /**
     * Removes the lesson's transcript (lecturer): a transcript file replaces what was there.
     * @param {string} sid - session
     */
    async clearTranscript(sid)
    {
        this.latest();
        this.state.sub[sid].transcript = {};
        this.commit();
    }

    // ------------------------------------- the lecturer's own lesson report
    /**
     * Stores the lecturer's report on a recorded lesson (numbers + AI tips). Lecturer only:
     * it is feedback for the lecturer, so students never get it.
     * @param {string} sid - session
     * @param {{stats:object, report:?object, at:number}} coach - the report
     */
    async saveCoach(sid, coach)
    {
        this.latest();
        this.state.sub[sid].coach = JSON.parse(JSON.stringify(coach));
        this.commit();
    }

    /**
     * Reads the lecturer's report of a lesson (lecturer).
     * @param {string} sid - session
     * @returns {Promise<?{stats:object, report:?object, at:number}>} the report, or null
     */
    async loadCoach(sid)
    {
        const sub = this.state.sub[sid];
        return sub && sub.coach && this.user && this.user.role === 'lecturer' ? JSON.parse(JSON.stringify(sub.coach)) : null;
    }

    // ----------------------------------------------------- assignments
    /**
     * Creates an assignment (lecturer): the PDF, its text for the AI, and the deadline.
     * @param {{title:string, requirements:string, due:string, dueAt:number,
     *          pdf:?{name:string, size:number, data:string}}} a - assignment; pdf.data is base64
     * @returns {Promise<string>} id
     */
    async createAssignment(a)
    {
        const id = 'a' + Date.now().toString(36);
        let pdf = null;
        if (a.pdf && a.pdf.data)
        {
            await putText(pdfKey(id), a.pdf.data);
            pdf = { name: a.pdf.name, size: a.pdf.size, parts: 1 };
        }
        this.latest();
        this.state.assignments[id] = {
            id: id, createdAt: Date.now(), title: a.title, requirements: a.requirements || '',
            due: a.due || '', dueAt: a.dueAt || 0, pdf: pdf, submissions: {}, checks: {}, digest: {}
        };
        if (a.course && a.course !== MAIN)
        {
            this.state.assignments[id].course = a.course;
        }
        this.commit();
        return id;
    }

    /**
     * Changes an assignment's deadline or title (lecturer).
     * @param {string} aid - assignment
     * @param {{title?:string, due?:string, dueAt?:number}} fields - new values
     */
    async updateAssignment(aid, fields)
    {
        this.latest();
        const a = this.state.assignments[aid];
        for (const k of ['title', 'due', 'dueAt'])
        {
            if (fields[k] !== undefined)
            {
                a[k] = fields[k];
            }
        }
        this.commit();
    }

    /**
     * Reads the assignment's PDF.
     * @param {string} aid - assignment
     * @returns {Promise<string|null>} the PDF as base64, or null when there is none
     */
    async assignmentPdf(aid)
    {
        return getText(pdfKey(aid));
    }

    // ------------------------------------- an assignment changes after it is published (decision 87)
    /**
     * The assignment the lecturer changes (as the rules: only a lecturer writes an assignment).
     * @param {string} aid - assignment
     * @returns {object} the assignment in the state
     */
    lecturersAssignment(aid)
    {
        const a = this.state.assignments[aid];
        if (!this.user || this.user.role !== 'lecturer')
        {
            throw new Error('lecturer-only');
        }
        if (!a)
        {
            throw new Error('no-assignment');
        }
        return a;
    }

    /** @see FirebaseStore#addAssignmentNote */
    async addAssignmentNote(aid, input)
    {
        this.latest();
        const a = this.lecturersAssignment(aid);
        const note = makeNote(input, Date.now(), 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
        a.notes = withNote(a.notes, note);
        this.commit();
        return note.id;
    }

    /** @see FirebaseStore#editAssignmentNote */
    async editAssignmentNote(aid, nid, text)
    {
        this.latest();
        const a = this.lecturersAssignment(aid);
        a.notes = editedNotes(a.notes, nid, text, Date.now());
        this.commit();
    }

    /** @see FirebaseStore#deleteAssignmentNote */
    async deleteAssignmentNote(aid, nid)
    {
        this.latest();
        const a = this.lecturersAssignment(aid);
        a.notes = withoutNote(a.notes, nid);
        this.commit();
    }

    /** @see FirebaseStore#addAssignmentFile */
    async addAssignmentFile(aid, file)
    {
        this.latest();
        const problem = fileProblem(file, (this.lecturersAssignment(aid).files || []).length);
        if (problem !== '')
        {
            throw new Error(problem);
        }
        const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        await putText(fileKey(aid, id), file.data);              // the content first: a file is never shown half-kept
        this.latest();
        const a = this.lecturersAssignment(aid);
        a.files = (a.files || []).concat([fileMeta(file, 1, Date.now(), id)]);
        this.commit();
        return id;
    }

    /** @see FirebaseStore#removeAssignmentFile */
    async removeAssignmentFile(aid, fid)
    {
        this.latest();
        const a = this.lecturersAssignment(aid);
        a.files = (a.files || []).filter((f) => f && f.id !== fid);
        this.commit();
        await putText(fileKey(aid, fid), '');
    }

    /** @see FirebaseStore#assignmentFile */
    async assignmentFile(aid, fid)
    {
        const a = this.state.assignments[aid];
        if (!a || !(a.files || []).some((f) => f && f.id === fid))
        {
            return null;
        }
        return (await getText(fileKey(aid, fid))) || null;
    }

    /**
     * Watches assignments, newest first.
     * @param {function(object[]):void} cb - receives the list
     * @returns {function():void} unsubscribe
     */
    watchAssignments(cb)
    {
        return this.watch(() => Object.values(this.state.assignments).map(publicAssignment).sort(newestCreated), cb);
    }

    /**
     * Submits or re-submits (student). Grade and feedback are kept.
     * @param {string} aid - assignment
     * @param {{repoUrl:string, files:{name:string,text:string}[]}} s - submission
     */
    async submit(aid, s)
    {
        let pdf = null;
        if (s.pdf && s.pdf.data)
        {
            await putText(subPdfKey(aid, this.user.email), s.pdf.data);
            pdf = { name: s.pdf.name, size: s.pdf.size, parts: 1 };
        }
        this.latest();
        const subs = this.state.assignments[aid].submissions;
        const old = subs[this.user.email] || {};
        const now = Date.now();
        subs[this.user.email] = Object.assign({}, old, {
            email: this.user.email, name: this.user.name, repoUrl: s.repoUrl, files: s.files, pdf: pdf, submittedAt: now, receivedAt: now
        });
        this.commit();
    }

    /**
     * Reads the PDF of a submission (the lecturer, or the student who sent it).
     * @param {string} aid - assignment
     * @param {string} email - the student
     * @returns {Promise<string|null>} the PDF as base64, or null when there is none
     */
    async submissionPdf(aid, email)
    {
        const sub = ((this.state.assignments[aid] || {}).submissions || {})[email];
        if (!sub || !sub.pdf || !this.user || (this.user.role !== 'lecturer' && this.user.email !== email))
        {
            return null;
        }
        return getText(subPdfKey(aid, email));
    }

    /**
     * Keeps the AI's review of the signed-in student's own work (decision 29 Nov 2026): the
     * student reads it again later, from any device; the lecturer never reads it.
     * @param {string} aid - assignment
     * @param {{kind:string, check:object, removed:object}} review - 'submitted' | 'draft', the check, what was taken out first
     */
    async saveReview(aid, review)
    {
        const clean = cleanReview(review);
        if (clean === null)
        {
            throw new Error('bad-review');
        }
        this.latest();
        const a = this.state.assignments[aid];
        a.reviews = a.reviews || {};
        a.reviews[this.user.email] = Object.assign(clean, { at: Date.now() });
        this.commit();
    }

    /**
     * Watches the signed-in student's review of one assignment.
     * @param {string} aid - assignment
     * @param {function(?object):void} cb - receives {kind, check, removed, at} or null
     * @returns {function():void} unsubscribe
     */
    watchReview(aid, cb)
    {
        return this.watch(() => (((this.state.assignments[aid] || {}).reviews || {})[this.user ? this.user.email : '']) || null, cb);
    }

    /**
     * Watches submissions (lecturer: all; student: own).
     * @param {string} aid - assignment
     * @param {function(object[]):void} cb - receives submissions
     * @returns {function():void} unsubscribe
     */
    watchSubmissions(aid, cb)
    {
        return this.watch(() => this.visibleSubmissions(aid), cb);
    }

    /**
     * Sets grade / feedback (lecturer).
     * @param {string} aid - assignment
     * @param {string} email - student
     * @param {object} fields - {grade?, feedback?}
     */
    async updateSubmission(aid, email, fields)
    {
        this.latest();
        Object.assign(this.state.assignments[aid].submissions[email], fields);
        this.commit();
    }

    /**
     * Counts one AI check of the signed-in student (at most HW.CHECKS_PER_DAY a day per assignment).
     * @param {string} aid - assignment
     * @returns {Promise<{day:number, n:number}>} the counter after this check
     * @throws {Error} 'check-limit' when today's checks are used up
     */
    async takeCheck(aid)
    {
        this.latest();
        const a = this.state.assignments[aid];
        a.checks = a.checks || {};
        const next = nextCounter(a.checks[this.user.email] || null, Date.now(), HW.CHECKS_PER_DAY);
        if (next === null)
        {
            throw new Error('check-limit');
        }
        a.checks[this.user.email] = next;
        this.commit();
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
        return this.watch(() => ((this.state.assignments[aid] || {}).checks || {})[this.user ? this.user.email : ''] || null, cb);
    }

    /**
     * The anonymous sentences about the OTHER students' work (for the comparison in a check).
     * @param {string} aid - assignment
     * @returns {Promise<string[]>} sentences, no names
     */
    async classDigest(aid)
    {
        const digest = (this.state.assignments[aid] || {}).digest || {};
        const me = this.user ? this.user.email : '';
        return Object.keys(digest).filter((k) => k !== me).map((k) => digest[k]).slice(0, HW.DIGEST_PEERS);
    }

    /**
     * Saves the anonymous sentence about the signed-in student's own work (replaces the old one).
     * @param {string} aid - assignment
     * @param {string} line - one or two neutral sentences, no names
     */
    async saveDigest(aid, line)
    {
        this.latest();
        const a = this.state.assignments[aid];
        a.digest = a.digest || {};
        a.digest[this.user.email] = String(line).slice(0, HW.DIGEST_CHARS);
        this.commit();
    }

    // ---------------------------------------------------- demo helpers
    /** Clears all demo data. */
    async resetDemo()
    {
        this.state = emptyState();
        await clearTexts();
        this.commit();
    }

    // ------------------------------------------------- LOW-LEVEL HELPERS
    // ------------------------------------- a student's request with a note (decision 65)
    /**
     * The request document of the signed-in student, made as Firebase makes it.
     * @param {string} note - his note
     * @returns {object} the request
     */
    newAsk(note)
    {
        return { email: this.user.email, uid: this.user.uid, name: this.user.name || this.user.email, note: note, status: 'pending', at: Date.now() };
    }

    /**
     * The requests the signed-in user may see: all for the lecturer, his own for a student.
     * @param {?Object<string, object>} all - by e-mail
     * @returns {object[]} requests
     */
    visibleAsks(all)
    {
        const list = Object.values(all || {});
        return this.user && this.user.role === 'lecturer' ? list : list.filter((r) => this.user && r.email === this.user.email);
    }

    /** @see FirebaseStore#askAttendance */
    async askAttendance(sid, note)
    {
        this.latest();
        const sub = this.state.sub[sid];
        const old = (sub.asks || {})[this.user.email];
        if (old && old.status === 'pending')
        {
            throw new Error('already');            // as the rules: a waiting request is not changed
        }
        sub.asks = Object.assign({}, sub.asks, { [this.user.email]: this.newAsk(note) });
        this.commit();
    }

    /** @see FirebaseStore#watchMyAsk */
    watchMyAsk(sid, cb)
    {
        return this.watch(() => ((this.state.sub[sid] || {}).asks || {})[this.user.email] || null, cb);
    }

    /** @see FirebaseStore#watchAsks */
    watchAsks(sid, cb)
    {
        return this.watch(() => this.visibleAsks((this.state.sub[sid] || {}).asks), cb);
    }

    /** @see FirebaseStore#joinLesson */
    async joinLesson(sid)
    {
        this.latest();
        const lesson = this.state.sessions[sid];
        const sub = this.state.sub[sid];
        if (!lesson || !sub || lesson.endedAt !== null)
        {
            throw new Error('closed');             // as the rules: only an open lesson
        }
        if ((sub.joins || {})[this.user.email])
        {
            return;                                // the first time counts: it is never changed
        }
        sub.joins = Object.assign({}, sub.joins, {
            [this.user.email]: { email: this.user.email, uid: this.user.uid, name: this.user.name || this.user.email, at: Date.now() }
        });
        this.commit();
    }

    /** @see FirebaseStore#watchJoins */
    watchJoins(sid, cb)
    {
        return this.watch(() =>
        {
            const all = Object.values((this.state.sub[sid] || {}).joins || {});
            return this.user && this.user.role === 'lecturer' ? all : all.filter((j) => this.user && j.email === this.user.email);
        }, cb);
    }

    /** @see FirebaseStore#answerAsk */
    async answerAsk(sid, req, ok)
    {
        this.latest();
        const sub = this.state.sub[sid];
        if (ok)
        {
            const old = sub.attendance[req.email] || { email: req.email, name: req.name || req.email };
            sub.attendance[req.email] = Object.assign({}, old, { status: 'manual', scannedAt: Date.now() });
        }
        sub.asks[req.email] = Object.assign({}, sub.asks[req.email], { status: ok ? 'ok' : 'no' });
        this.commit();
    }

    /** @see FirebaseStore#askExtension */
    async askExtension(aid, note)
    {
        this.latest();
        const a = this.state.assignments[aid];
        const old = (a.extensions || {})[this.user.email];
        if (old && old.status === 'pending')
        {
            throw new Error('already');
        }
        a.extensions = Object.assign({}, a.extensions, { [this.user.email]: this.newAsk(note) });
        this.commit();
    }

    /** @see FirebaseStore#watchMyExtension */
    watchMyExtension(aid, cb)
    {
        return this.watch(() => ((this.state.assignments[aid] || {}).extensions || {})[this.user.email] || null, cb);
    }

    /** @see FirebaseStore#watchExtensions */
    watchExtensions(aid, cb)
    {
        return this.watch(() => this.visibleAsks((this.state.assignments[aid] || {}).extensions), cb);
    }

    /** @see FirebaseStore#answerExtension */
    async answerExtension(aid, email, ok, until)
    {
        this.latest();
        const ext = this.state.assignments[aid].extensions;
        ext[email] = Object.assign({}, ext[email], ok ? { status: 'ok', until: Math.round(until) } : { status: 'no' });
        if (!ok)
        {
            delete ext[email].until;
        }
        this.commit();
    }

    /**
     * Registers a live query: compute() runs now and after every change.
     * @param {function():any} compute - builds the result
     * @param {function(any):void} cb - receives it
     * @returns {function():void} unsubscribe
     */
    watch(compute, cb)
    {
        const run = () =>
        {
            try
            {
                cb(clone(compute()));
            }
            catch (e)
            {
                // One page part that fails must not stop the others, but the failure must be
                // seen: it is thrown again outside this loop, so the browser (and the
                // automatic browser tests) report it as a page error.
                setTimeout(() =>
                {
                    throw e;
                }, 0);
            }
        };
        this.listeners.add(run);
        run();
        return () => this.listeners.delete(run);
    }

    /**
     * Before a change: start from what is saved now. Every tab keeps its own copy of the
     * data, and another tab may have saved a moment ago; changing an old copy and saving
     * it would wipe that tab's change. Reading, changing and saving happen with no wait
     * in between, so two tabs never overwrite each other.
     */
    latest()
    {
        const raw = localStorage.getItem(KEY);
        if (raw !== this.saved)
        {
            this.state = load();
            this.saved = raw;
        }
    }

    /** Saves the state, tells the other tabs and the local listeners. */
    commit()
    {
        this.saved = JSON.stringify(this.state);
        localStorage.setItem(KEY, this.saved);
        if (this.channel)
        {
            this.channel.postMessage('changed');
        }
        this.notify();
    }

    /** Reloads after another tab changed something. */
    reloadAndNotify()
    {
        this.latest();
        this.notify();
    }

    /**
     * Runs every live query. A query that a page stopped during this same pass (a page that
     * moves to another lesson stops the old lesson's queries from inside one of them) is not
     * run any more: a stopped query must never call its page again, as with Firebase.
     */
    notify()
    {
        for (const run of Array.from(this.listeners))
        {
            if (this.listeners.has(run))
            {
                run();
            }
        }
    }

    /** Tells the auth listeners. */
    fireAuth()
    {
        for (const cb of Array.from(this.authListeners))
        {
            cb(this.user);
        }
    }

    /**
     * Attendance the signed-in user may see.
     * @param {string} sid - session
     * @returns {object[]} records
     */
    visibleAttendance(sid)
    {
        const all = Object.values(((this.state.sub[sid] || {}).attendance) || {});
        if (this.user && this.user.role === 'lecturer')
        {
            return all;
        }
        return all.filter((r) => this.user && r.email === this.user.email);
    }

    /**
     * Comments the signed-in user may see (same rule as Firestore).
     * @param {string} sid - session
     * @returns {object[]} comments
     */
    visibleComments(sid)
    {
        const all = ((this.state.sub[sid] || {}).comments) || [];
        if (this.user && this.user.role === 'lecturer')
        {
            return all;
        }
        return all.filter((c) => c.visibility === 'public' || (this.user && c.authorUid === this.user.uid));
    }

    /**
     * Submissions the signed-in user may see.
     * @param {string} aid - assignment
     * @returns {object[]} submissions
     */
    visibleSubmissions(aid)
    {
        const all = Object.values((this.state.assignments[aid] || {}).submissions || {});
        if (this.user && this.user.role === 'lecturer')
        {
            return all;
        }
        return all.filter((s) => this.user && s.email === this.user.email);
    }
}

/**
 * Loads the saved state or an empty one.
 * @returns {object} state
 */
function load()
{
    try
    {
        const raw = localStorage.getItem(KEY);
        if (raw)
        {
            return JSON.parse(raw);
        }
    }
    catch (e)
    {
        console.warn('demo state unreadable, starting empty');
    }
    return emptyState();
}

/**
 * Returns a fresh, empty state.
 * @returns {object} state
 */
function emptyState()
{
    return { roster: {}, sessions: {}, sub: {}, assignments: {} };
}

/**
 * Deep-copies plain data so callers cannot change the store by accident.
 * @param {any} v - data
 * @returns {any} copy
 */
function clone(v)
{
    return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

/**
 * Copies an assignment without what belongs to single students (submissions, check counters,
 * digest sentences).
 * @param {object} a - assignment
 * @returns {object} copy
 */
function publicAssignment(a)
{
    const c = Object.assign({}, a);
    delete c.submissions;
    delete c.checks;
    delete c.digest;
    delete c.reviews;
    delete c.extensions;          // the requests for more time are read one by one, as in Firebase
    return c;
}

/**
 * The key of a file the lecturer added to an assignment, in the demo file store (decision 87).
 * @param {string} aid - assignment
 * @param {string} fid - file
 * @returns {string} key
 */
function fileKey(aid, fid)
{
    return 'file:' + aid + ':' + fid;
}

/**
 * The key of an assignment's PDF in the demo file store.
 * @param {string} aid - assignment
 * @returns {string} key
 */
function pdfKey(aid)
{
    return 'pdf:' + aid;
}

/**
 * Where the PDF of a student's submission is kept in the demo.
 * @param {string} aid - assignment
 * @param {string} email - the student
 * @returns {string} key
 */
function subPdfKey(aid, email)
{
    return 'subpdf:' + aid + ':' + email;
}

/**
 * Sort helper: by last name, then first name.
 * @returns {number} order
 */
function byLastName(a, b)
{
    return (a.last + ' ' + a.first).localeCompare(b.last + ' ' + b.first, 'he');
}

/**
 * Sort helper: newest session first.
 * @returns {number} order
 */
function newestFirst(a, b)
{
    return b.startedAt - a.startedAt;
}

/**
 * Sort helper: newest created first.
 * @returns {number} order
 */
function newestCreated(a, b)
{
    return b.createdAt - a.createdAt;
}

/**
 * Sort helper: by transcript piece number.
 * @returns {number} order
 */
function byIndex(a, b)
{
    return a.index - b.index;
}
