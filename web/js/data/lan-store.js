// =====================================================================
//  lan-store.js - the data layer for the local server (server/server.py)
// =====================================================================
// WHY: to test with real phones before Firebase exists. The lecturer's PC
// runs server.py; the PC and the phones open the site from it (?lan=1).
// The SERVER checks the rules (real code, one scan, distance) and sends each
// user only what they may see. This class keeps the same methods as the
// other two stores (Strategy pattern), so the pages do not change.
//
// It reuses the demo store's "views" (who sees which comments, quiz answers,
// ...) on the state the server sends, and replaces how changes are saved:
// every change is an action POSTed to the server. Offline (phone lost
// Wi-Fi), scans, comments, quiz answers and submissions wait in a queue on the
// phone, show as "waiting to send", and are sent when the server is back.

import { FakeStore } from './fake-store.js';
import { HW, splitParts } from '../core/assignments.js';
import { cleanCourseName, cleanRecordingUrl, cleanReview } from '../core/course.js';
import { cleanInfo } from '../core/course-info.js';

const POLL_MS = 1000;                       // how often to ask the server for news
const TOKEN_KEY = 'smartclass-lan-token';
const QUEUE_KEY = 'smartclass-lan-queue';
// What may wait on the phone and be sent later. A scan is not here: the code lives about
// 10 seconds, so a scan needs a live connection.
const OFFLINE_OK = new Set(['addComment', 'react', 'answerQuiz', 'submit']);

/** A Store backed by the local server. */
export class LanStore extends FakeStore
{
    /** Creates the store; resumes the sign-in of this tab if there is one. */
    constructor()
    {
        super();
        this.kind = 'lan';
        if (this.channel)
        {
            this.channel.close();
            this.channel = null;
        }
        this.state = { version: -1, roster: {}, sessions: {}, sub: {}, assignments: {} };
        this.user = null;
        this.token = sessionStorage.getItem(TOKEN_KEY);
        this.online = true;
        this.started = false;
        this.ready = this.token ? this.refresh() : Promise.resolve();
    }

    // ------------------------------------------------------------ auth
    /**
     * Calls cb once the first answer from the server is in, and on every change.
     * @param {function(object|null):void} cb - receives {uid,email,name,role} or null
     * @returns {function():void} unsubscribe
     */
    onAuth(cb)
    {
        this.authListeners.add(cb);
        this.ready.then(() => cb(this.user));
        return () => this.authListeners.delete(cb);
    }

    /**
     * Signs the lecturer in with the password the server printed.
     * @param {string} _email - not used (one lecturer per server)
     * @param {string} password - the password from the server window
     */
    async signInLecturer(_email, password)
    {
        await this.signIn({ role: 'lecturer', password: password });
    }

    /**
     * Signs a student in with an email that is on the class list.
     * @param {string} email - student email
     */
    async signInStudent(email)
    {
        await this.signIn({ email: email });
    }

    /** Signs out of this tab. */
    async signOut()
    {
        sessionStorage.removeItem(TOKEN_KEY);
        this.token = null;
        this.user = null;
        this.fireAuth();
    }

    // ---------------------------------------------------------- writes
    /** @override */
    async saveRoster(entries)
    {
        await this.act({ type: 'saveRoster', entries: entries });
    }

    /** @override */
    async createSession(title)
    {
        return this.act({ type: 'createSession', title: title });
    }

    /** @override */
    async updateSession(id, fields)
    {
        const clean = Object.assign({}, fields);
        if ('recordingUrl' in clean)
        {
            clean.recordingUrl = cleanRecordingUrl(clean.recordingUrl);
            if (clean.recordingUrl === null)
            {
                throw new Error('bad-link');
            }
        }
        await this.act({ type: 'updateSession', sid: id, fields: clean });
    }

    /** @override */
    async saveCourse(course)
    {
        await this.act({ type: 'saveCourse', name: cleanCourseName(course && course.name) });
    }

    /** @override The local server keeps one course. */
    async saveCourseInfo(info)
    {
        await this.act({ type: 'saveCourseInfo', info: cleanInfo(info) });
    }

    /** @override The data comes from the server, not from this browser's storage. */
    latest()
    {
    }

    /** @override */
    async endSession(id, headcount, photoUntil)
    {
        await this.act({ type: 'endSession', sid: id, headcount: headcount || null, photoUntil: photoUntil || null });
    }

    /** @override */
    async forgetPhoto(id, headcount)
    {
        await this.act({ type: 'forgetPhoto', sid: id, headcount: headcount || null });
    }

    /** @override */
    async publishCode(sid, token)
    {
        await this.act({ type: 'publishCode', sid: sid, token: token });
    }

    /**
     * Marks the signed-in student as in class (he scanned the code). The server checks
     * the code; with no connection the scan is refused ('offline'), it never waits.
     * @param {string} sid - session
     * @param {{token:string}} rec - scan
     * @returns {Promise<string>} 'present'
     */
    async markMe(sid, rec)
    {
        this.notMarkedYet(sid);
        return this.act({ type: 'markMe', sid: sid, token: rec.token, at: Date.now() });
    }


    /**
     * Refuses a second mark before even asking the server.
     * @param {string} sid - session
     */
    notMarkedYet(sid)
    {
        if (((this.state.sub[sid] || {}).attendance || {})[this.user.email])
        {
            throw new Error('already');
        }
    }

    /** @override */
    async setAttendance(sid, email, status)
    {
        await this.act({ type: 'setAttendance', sid: sid, email: email, status: status });
    }

    /** @override */
    async savePhoto(sid, photo)
    {
        await this.act({ type: 'savePhoto', sid: sid, v: photo.v, image: photo.image, boxes: photo.boxes, aspect: photo.aspect });
    }

    /** @override */
    async chooseFace(sid, v, face)
    {
        await this.act({ type: 'chooseFace', sid: sid, v: v, face: face });
    }

    /** @override */
    async requestBox(sid, v, box)
    {
        await this.act({ type: 'requestBox', sid: sid, v: v, box: box });
    }

    /** @override */
    async resolveBoxRequest(sid, req, ok, reason, photo)
    {
        await this.act({ type: 'resolveBoxRequest', sid: sid, email: req.email, ok: ok, reason: reason });
    }

    /** @override */
    async freeFace(sid, v, face, email)
    {
        await this.act({ type: 'freeFace', sid: sid, v: v, face: face, email: email });
    }

    /** @override */
    async saveSchedule(slots)
    {
        await this.act({ type: 'saveSchedule', slots: slots });
    }

    /** @override */
    async createQuiz(sid, quiz)
    {
        return this.act({ type: 'createQuiz', sid: sid, quiz: quiz });
    }

    /** @override */
    async loadQuizKey(sid, qid)
    {
        return this.act({ type: 'quizKey', sid: sid, qid: qid });
    }

    /** @override */
    async setQuizState(sid, qid, state)
    {
        await this.act({ type: 'setQuizState', sid: sid, qid: qid, state: state });
    }

    /** @override */
    async answerQuiz(sid, qid, index, option)
    {
        await this.act({ type: 'answerQuiz', sid: sid, qid: qid, index: index, option: option });
    }

    /** @override */
    async addComment(sid, c)
    {
        await this.act({ type: 'addComment', sid: sid, text: c.text, visibility: c.visibility, anonymous: c.anonymous });
    }

    /** @override */
    async react(sid, cid, emojis)
    {
        await this.act({ type: 'react', sid: sid, cid: cid, emojis: emojis });
    }

    /** @override */
    async addTranscript(sid, index, text)
    {
        await this.act({ type: 'addTranscript', sid: sid, index: index, text: text });
    }

    /** @override */
    async clearTranscript(sid)
    {
        await this.act({ type: 'clearTranscript', sid: sid });
    }

    /** @override */
    async saveCoach(sid, coach)
    {
        await this.act({ type: 'saveCoach', sid: sid, coach: coach });
    }

    /**
     * Creates the assignment, then sends the PDF in pieces (a request is limited in size);
     * the PDF is kept beside the database, not in the state that is polled every second.
     * @override
     */
    async createAssignment(a)
    {
        const parts = a.pdf && a.pdf.data ? splitParts(a.pdf.data, HW.PART_CHARS) : [];
        const meta = parts.length > 0 ? { name: a.pdf.name, size: a.pdf.size, parts: parts.length } : null;
        const aid = await this.act({
            type: 'createAssignment',
            assignment: { title: a.title, requirements: a.requirements || '', due: a.due || '', dueAt: a.dueAt || 0, pdf: meta }
        });
        for (let i = 0; i < parts.length; i++)
        {
            await this.act({ type: 'pdfPart', aid: aid, index: i, data: parts[i] });
        }
        return aid;
    }

    /** @override */
    async updateAssignment(aid, fields)
    {
        await this.act({ type: 'updateAssignment', aid: aid, fields: fields });
    }

    /** @override */
    async assignmentPdf(aid)
    {
        const res = await fetch('/api/pdf?aid=' + encodeURIComponent(aid), { headers: { Authorization: 'Bearer ' + this.token } });
        if (!res.ok)
        {
            return null;
        }
        const data = await res.json();
        return Array.isArray(data.parts) && data.parts.length > 0 ? data.parts.join('') : null;
    }

    // ------------------------------------- an assignment changes after it is published (decision 87)
    /** @override */
    async addAssignmentNote(aid, input)
    {
        const note = input && input.kind === 'due' ? { kind: 'due', from: input.from, to: input.to } : { text: input ? input.text : '' };
        return this.act({ type: 'addNote', aid: aid, note: note });
    }

    /** @override */
    async editAssignmentNote(aid, nid, text)
    {
        await this.act({ type: 'editNote', aid: aid, nid: nid, text: text });
    }

    /** @override */
    async deleteAssignmentNote(aid, nid)
    {
        await this.act({ type: 'deleteNote', aid: aid, nid: nid });
    }

    /**
     * Adds a file: its name first, then its pieces; the server shows it once it is whole.
     * @override
     */
    async addAssignmentFile(aid, file)
    {
        const parts = splitParts(file.data, HW.PART_CHARS);
        const fid = await this.act({ type: 'addFile', aid: aid, file: { name: file.name, size: file.size, type: file.type || '', parts: parts.length } });
        for (let i = 0; i < parts.length; i++)
        {
            await this.act({ type: 'filePart', aid: aid, fid: fid, index: i, data: parts[i] });
        }
        return fid;
    }

    /** @override */
    async removeAssignmentFile(aid, fid)
    {
        await this.act({ type: 'removeFile', aid: aid, fid: fid });
    }

    /** @override */
    async assignmentFile(aid, fid)
    {
        const res = await fetch('/api/file?aid=' + encodeURIComponent(aid) + '&fid=' + encodeURIComponent(fid),
            { headers: { Authorization: 'Bearer ' + this.token } });
        if (!res.ok)
        {
            return null;
        }
        const data = await res.json();
        return Array.isArray(data.parts) && data.parts.length > 0 ? data.parts.join('') : null;
    }

    /** @override */
    async takeCheck(aid)
    {
        return this.act({ type: 'takeCheck', aid: aid });
    }

    /** @override */
    async saveDigest(aid, line)
    {
        await this.act({ type: 'saveDigest', aid: aid, line: line });
    }

    /**
     * Submits; a PDF is sent first, in pieces, and the submission then says how many are its own.
     * (A PDF needs the connection: it is too big to wait on the phone.)
     * @override
     */
    async submit(aid, s)
    {
        const parts = s.pdf && s.pdf.data ? splitParts(s.pdf.data, HW.PART_CHARS) : [];
        for (let i = 0; i < parts.length; i++)
        {
            await this.act({ type: 'subPdfPart', aid: aid, index: i, data: parts[i] });
        }
        const pdf = parts.length > 0 ? { name: String(s.pdf.name).slice(0, 200), size: s.pdf.size, parts: parts.length } : null;
        await this.act({ type: 'submit', aid: aid, repoUrl: s.repoUrl, files: s.files, pdf: pdf });
    }

    /** @override */
    async submissionPdf(aid, email)
    {
        const res = await fetch('/api/subpdf?aid=' + encodeURIComponent(aid) + '&email=' + encodeURIComponent(email),
            { headers: { Authorization: 'Bearer ' + this.token } });
        if (!res.ok)
        {
            return null;
        }
        const data = await res.json();
        return Array.isArray(data.parts) && data.parts.length > 0 ? data.parts.join('') : null;
    }

    /** @override */
    async saveReview(aid, review)
    {
        const clean = cleanReview(review);
        if (clean === null)
        {
            throw new Error('bad-review');
        }
        await this.act({ type: 'saveReview', aid: aid, review: clean });
    }

    /** @override */
    async updateSubmission(aid, email, fields)
    {
        await this.act({ type: 'updateSubmission', aid: aid, email: email, fields: fields });
    }

    /** @override */
    async resetDemo()
    {
        await this.act({ type: 'resetDemo' });
    }

    /** Nothing to save locally: the server is the database. */
    commit()
    {
        this.notify();
    }

    // ------------------------------------------------- LOW-LEVEL HELPERS
    /**
     * Signs in and starts polling.
     * @param {object} body - sign-in request
     */
    async signIn(body)
    {
        const res = await fetch('/api/signin', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        const data = await res.json();
        if (!res.ok)
        {
            throw new Error(data.error || 'sign-in failed');
        }
        this.token = data.token;
        sessionStorage.setItem(TOKEN_KEY, data.token);
        this.user = data.user;
        await this.refresh();
        this.fireAuth();
    }

    /**
     * Sends one action. Offline-capable actions are queued when the server
     * cannot be reached; other actions fail with a clear error.
     * @param {object} action - the action
     * @returns {Promise<any>} the server's result
     */
    async act(action)
    {
        let res;
        try
        {
            res = await this.post(action);
        }
        catch (e)
        {
            if (OFFLINE_OK.has(action.type))
            {
                this.enqueue(action);
                return null;
            }
            throw new Error('offline');
        }
        const data = await res.json();
        if (!res.ok)
        {
            throw new Error(data.error || 'error');
        }
        this.accept(data.state);
        return data.result;
    }

    /**
     * POSTs an action with the sign-in token.
     * @param {object} action - the action
     * @returns {Promise<Response>} the response (throws when the server is unreachable)
     */
    post(action)
    {
        return fetch('/api/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.token },
            body: JSON.stringify(action)
        });
    }

    /** Asks the server for the latest state; signs out when the token is no longer valid. */
    async refresh()
    {
        try
        {
            const res = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + this.token } });
            if (res.status === 401)
            {
                await this.signOut();
                return;
            }
            const data = await res.json();
            this.user = data.user;
            this.setOnline(true);
            this.accept(data.state);
            await this.flush();
        }
        catch (e)
        {
            this.setOnline(false);
        }
        if (!this.started)
        {
            this.started = true;
            setInterval(() =>
            {
                if (this.token)
                {
                    this.refresh();
                }
            }, POLL_MS);
        }
    }

    /**
     * Tells the page (offline banner) whether the server answers.
     * @param {boolean} ok - true when the server answered
     */
    setOnline(ok)
    {
        if (ok !== this.online)
        {
            this.online = ok;
            window.dispatchEvent(new CustomEvent('smartclass-server', { detail: ok }));
        }
    }

    /**
     * Takes a new state from the server and shows the queued changes on top of it.
     * @param {object} state - the user's view from the server
     */
    accept(state)
    {
        const queue = readQueue();
        if (state.version === this.state.version && queue.length === 0 && !this.dirty)
        {
            return;                              // nothing new: do not redraw the page every second
        }
        this.dirty = queue.length > 0;
        this.state = state;
        for (const a of queue)
        {
            this.showPending(a);
        }
        this.notify();
    }

    /**
     * Remembers an action to send later and shows it as "waiting to send".
     * @param {object} action - the action
     */
    enqueue(action)
    {
        const q = readQueue();
        q.push(action);
        localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
        this.showPending(action);
        this.dirty = true;
        this.notify();
    }

    /** Sends the queued actions, in order, when the server answers again. */
    async flush()
    {
        const q = readQueue();
        if (q.length === 0)
        {
            return;
        }
        const left = [];
        for (const a of q)
        {
            try
            {
                const res = await this.post(a);
                const data = await res.json();
                if (res.ok)
                {
                    this.state = data.state;
                }
                // a refused action (e.g. "already") is dropped: the server's answer is final
            }
            catch (e)
            {
                left.push(a);
            }
        }
        localStorage.setItem(QUEUE_KEY, JSON.stringify(left));
        this.accept(this.state);
    }

    /**
     * Shows a queued action in the local state with pending: true.
     * @param {object} a - the action
     */
    showPending(a)
    {
        const sub = this.state.sub[a.sid];
        if (a.type === 'addComment' && sub)
        {
            sub.comments.push({
                id: 'pending-' + sub.comments.length, text: a.text, visibility: a.visibility, authorUid: this.user.uid,
                authorName: a.anonymous ? null : this.user.name, fromLecturer: false, createdAt: Date.now(), pending: true
            });
        }
    }
}

/**
 * Reads the queue of unsent actions.
 * @returns {object[]} actions
 */
function readQueue()
{
    try
    {
        return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    }
    catch (e)
    {
        return [];
    }
}
