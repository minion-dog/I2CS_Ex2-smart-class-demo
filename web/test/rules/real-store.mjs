// =====================================================================
//  real-store.mjs - the real store (Firebase) and the security rules, run for real
// =====================================================================
// Since 29 Nov 2026 the site opens in real mode. The pages are tested in the browser with
// the demo store and the local server; this suite tests what those cannot: the real
// store's own code (web/js/data/firebase-store.js) and the security rules
// (firestore.rules). It plays a whole lesson with several accounts, through the store's
// own methods, and it also tries what a cheater would try, straight against the database.
//
// Two ways to run it, the same story in both:
//
//   node web/test/rules/real-store.mjs
//       On any computer. The database is a pretend one in memory (pretend-firestore.mjs):
//       every method of the real store runs, so a typing mistake or a wrong field cannot
//       hide in it. It has NO rules, so the checks named "refused" are counted as "need
//       Google's emulator" and are not run.
//
//   npx firebase emulators:exec --only firestore --project demo-smartclass "node web/test/rules/real-store.mjs"
//       With Google's own Firestore emulator and our firestore.rules (GitHub does this on
//       every push; it needs Java 21 and the packages firebase, @firebase/rules-unit-testing,
//       firebase-tools). Every check runs, and "refused" means refused by the rules.
//
// What neither proves: Google's sign-in window itself, and real phones.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FirebaseStore } from '../../js/data/firebase-store.js';
import { FACES } from '../../js/core/faces.js';
import { HW } from '../../js/core/assignments.js';
import { STAFF } from '../../js/core/staff.js';
import { pretendFirestore } from './pretend-firestore.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const PROJECT = 'demo-smartclass';          // a "demo-" project never touches a real one
const WAIT_MS = 5000;                       // the longest a live list may take to show a change
const WEEK_MS = 7 * 24 * 3600 * 1000;

const results = [];
let scene = '';
let needEmulator = 0;

/**
 * Records one check.
 * @param {string} what - the promise that was checked
 * @param {boolean} ok - true when it holds
 * @param {string} [detail] - what happened instead
 */
function check(what, ok, detail)
{
    results.push({ scene: scene, what: what, ok: ok });
    if (!ok)
    {
        console.log('  FAILED: ' + scene + ': ' + what + (detail ? ' [' + detail + ']' : ''));
    }
}

/**
 * Something that must work. The check fails when it throws.
 * @param {string} what - the promise
 * @param {function():Promise<any>} fn - does it
 * @returns {Promise<any>} what fn gave, or undefined when it failed
 */
async function works(what, fn)
{
    try
    {
        const value = await fn();
        check(what, true);
        return value;
    }
    catch (e)
    {
        check(what, false, String(e && (e.code || e.message)));
        return undefined;
    }
}

/**
 * A value as JSON with the keys of every object in order: Firestore gives the fields of a
 * document back sorted by name, not in the order they were written.
 * @param {any} v - a value
 * @returns {string} JSON
 */
function canon(v)
{
    return JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
        ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
}

/**
 * Something that must give a certain value.
 * @param {string} what - the promise
 * @param {function():Promise<any>} fn - gives the value
 * @param {any} expected - compared as JSON, whatever the order of the keys
 */
async function gives(what, fn, expected)
{
    try
    {
        const value = await fn();
        const same = canon(value) === canon(expected);
        check(what, same, same ? '' : 'got ' + JSON.stringify(value));
    }
    catch (e)
    {
        check(what, false, String(e && (e.code || e.message)));
    }
}

/**
 * Something the store itself refuses, with its own message (both ways of running).
 * @param {string} what - the promise
 * @param {function():Promise<any>} fn - tries it
 * @param {string} message - the error's message
 */
async function stops(what, fn, message)
{
    try
    {
        await fn();
        check(what, false, 'it was not stopped');
    }
    catch (e)
    {
        check(what, e.message === message, 'stopped with "' + e.message + '"');
    }
}

/**
 * Something the SECURITY RULES must refuse. Only Google's emulator has rules, so in the
 * pretend database this is counted and not run.
 * @param {string} what - the promise
 * @param {function():Promise<any>} fn - tries it
 * @param {string} [message] - the store's own word for a refusal, when it has one (e.g. 'bad-code')
 */
async function refused(what, fn, message)
{
    if (!EMULATOR)
    {
        needEmulator++;
        return;
    }
    try
    {
        await fn();
        check('refused: ' + what, false, 'the rules allowed it');
    }
    catch (e)
    {
        const denied = e.code === 'permission-denied' || /permission|PERMISSION_DENIED|evaluation error/i.test(String(e.message));
        check('refused: ' + what, message ? e.message === message : denied, 'failed with "' + (e.code || e.message) + '"');
    }
}

/**
 * Waits for a live list to show what is expected.
 * @param {function(function(any):void):function():void} start - starts watching, returns "stop"
 * @param {function(any):boolean} done - true when the value is the expected one
 * @returns {Promise<{ok:boolean, value:any}>} ok, and the last value that was seen
 */
function seen(start, done)
{
    return new Promise((resolve) =>
    {
        let last;
        let stop = null;
        let over = false;
        const finish = (ok) =>
        {
            if (over)
            {
                return;
            }
            over = true;
            clearTimeout(timer);
            setTimeout(() => stop && stop(), 0);
            resolve({ ok: ok, value: last });
        };
        const timer = setTimeout(() => finish(false), WAIT_MS);
        stop = start((value) =>
        {
            last = value;
            if (!over && done(value))
            {
                finish(true);
            }
        });
    });
}

/** A phone's own storage (the phone's number lives there). */
const phones = new Map();

/**
 * Puts a phone in the hand of whoever acts next.
 * @param {string} name - which phone ('' = a computer that keeps nothing)
 */
function holdPhone(name)
{
    if (name !== '' && !phones.has(name))
    {
        const kept = new Map();
        phones.set(name, { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, String(v)), kept: kept });
    }
    Object.defineProperty(globalThis, 'localStorage', { value: name === '' ? undefined : phones.get(name), writable: true, configurable: true });
}

/**
 * Builds the world: the Firestore functions, a database per account, and an admin door.
 * @returns {Promise<object>} {f, dbOf(who), admin(fn), visitor(), close()}
 */
async function world()
{
    if (!EMULATOR)
    {
        const p = pretendFirestore();
        return { f: p.f, dbOf: () => p.db, admin: (fn) => fn(p.db), visitor: () => p.db, close: async () => {} };
    }
    const rut = await import('@firebase/rules-unit-testing');
    const f = await import('firebase/firestore');
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
    const env = await rut.initializeTestEnvironment({
        projectId: PROJECT,
        firestore: { rules: readFileSync(join(ROOT, 'firestore.rules'), 'utf8'), host: host, port: Number(port) }
    });
    await env.clearFirestore();
    const settings = { ignoreUndefinedProperties: true };            // as the real store sets it
    return {
        f: f,
        dbOf: (who) => env.authenticatedContext(who.uid, { email: who.mail, email_verified: who.verified !== false }).firestore(settings),
        admin: (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore(settings))),
        visitor: () => env.unauthenticatedContext().firestore(settings),
        close: () => env.cleanup()
    };
}

/**
 * One signed-in account with the REAL store around its database.
 * @param {object} w - the world
 * @param {{uid:string, mail:string, name:string, verified?:boolean}} who - the account, as Google gives it
 * @returns {object} a FirebaseStore (not connected through the browser's SDK), plus signIn() and troubles
 */
function account(w, who)
{
    const s = Object.create(FirebaseStore.prototype);
    Object.assign(s, { kind: 'firebase', fs: w.f, db: w.dbOf(who), ready: Promise.resolve(), loaded: true, user: null, troubles: [], who: who });
    s.report = (where, e) => s.troubles.push(where + ': ' + String(e && (e.code || e.message)));
    // the signed-in account, as Firebase Auth gives it (recheckRole asks for it)
    s.auth = { currentUser: { uid: who.uid, email: who.mail, emailVerified: who.verified !== false, displayName: who.name } };
    s.signIn = async () =>
    {
        s.user = await s.resolveRole(s.auth.currentUser);
        return s.user.role;
    };
    return s;
}

// The accounts. Google gives an e-mail as the user typed it once, so one has capital letters.
const FIRST = { uid: 'uidFirst', mail: 'First.Lecturer@Gmail.com', name: 'First Lecturer' };   // lecturer by a hand-made staff/{uid}
const NOAM = { uid: 'uidNoam', mail: 'noam@gmail.com', name: 'Noam' };                         // becomes a lecturer by e-mail
const DANA = { uid: 'uidDana', mail: 'dana@gmail.com', name: 'Dana Levi' };
const YOSSI = { uid: 'uidYossi', mail: 'yossi@gmail.com', name: 'Yossi Cohen' };
const TAL = { uid: 'uidTal', mail: 'tal@gmail.com', name: 'Tal Bar' };
const GIL = { uid: 'uidGil', mail: 'gil@gmail.com', name: 'Gil Ron' };                         // on the list, never comes
const VISITOR = { uid: 'uidVisitor', mail: 'visitor@gmail.com', name: 'A Visitor' };          // signed in, not on the list
const UNSURE = { uid: 'uidUnsure', mail: 'ziv@gmail.com', name: 'Ziv', verified: false };     // on the list, Google did not verify the address

const entry = (who, first, last, staff) => ({ first: first, last: last, id: '', email: who.mail.toLowerCase(), group: staff ? '' : '1', staff: Boolean(staff) });
const BOXES = [{ id: 1, x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, { id: 2, x: 0.3, y: 0.1, w: 0.1, h: 0.1 }, { id: 3, x: 0.5, y: 0.1, w: 0.1, h: 0.1 }];
const QUESTION = { phase: 'question', correct: -1, starts: [], top: [], scores: {}, counts: [], scored: true };

/** The whole story. */
async function main()
{
    const w = await world();
    const f = w.f;
    console.log('# the real store, with ' + (EMULATOR ? "Google's Firestore emulator and firestore.rules" : 'a pretend Firestore in memory (no rules)'));
    const first = account(w, FIRST);
    const noam = account(w, NOAM);
    const dana = account(w, DANA);
    const yossi = account(w, YOSSI);
    const tal = account(w, TAL);
    const gil = account(w, GIL);
    const visitor = account(w, VISITOR);
    const unsure = account(w, UNSURE);
    const raw = (who, ...path) => f.doc(who.db, ...path);
    const adminGet = async (...path) =>
    {
        let out = null;
        await w.admin(async (db) =>
        {
            const d = await f.getDoc(f.doc(db, ...path));
            out = d.exists() ? d.data() : null;
        });
        return out;
    };
    const adminSet = (path, fields) => w.admin((db) => f.setDoc(f.doc(db, ...path), fields));
    const until = async (fn) =>
    {
        const end = Date.now() + WAIT_MS;
        while (Date.now() < end)
        {
            if (await fn())
            {
                return true;
            }
            await new Promise((r) => setTimeout(r, 100));
        }
        return false;
    };
    holdPhone('');

    // ------------------------------------------------------------------ who is who
    scene = 'who is who';
    await adminSet(['staff', FIRST.uid], { note: 'made by hand in the console' });
    await gives('the account with a hand-made staff document is a lecturer', () => first.signIn(), 'lecturer');
    await refused('a signed-in visitor reads the lessons', () => f.getDocs(f.collection(visitor.db, 'sessions')));
    if (EMULATOR)
    {
        await gives('an account that is not on the class list is told so', () => visitor.signIn(), 'not-on-list');
    }
    await works('the lecturer saves the class list', () => first.saveRoster([
        entry(DANA, 'Dana', 'Levi'), entry(YOSSI, 'Yossi', 'Cohen'), entry(TAL, 'Tal', 'Bar'), entry(GIL, 'Gil', 'Ron'),
        entry(UNSURE, 'Ziv', 'Paz'), entry(FIRST, 'First', 'Lecturer')]));
    await gives('the class list comes back, sorted by family name', async () => (await first.listRoster()).map((r) => r.last),
        ['Bar', 'Cohen', 'Lecturer', 'Levi', 'Paz', 'Ron']);
    await gives('an account on the class list is a student', () => dana.signIn(), 'student');
    await yossi.signIn();
    await tal.signIn();
    await gil.signIn();
    if (EMULATOR)
    {
        await gives('an address that Google did not verify is not a student, even when it is on the list', () => unsure.signIn(), 'not-on-list');
    }
    await gives('a lecturer who is also on the list as a student may enter as a student', async () => (await first.signIn(), first.user.canStudent), true);
    await refused('a student reads the class list', () => f.getDocs(f.collection(dana.db, 'roster')));
    await refused('a student reads the lecturers list', () => f.getDocs(f.collection(dana.db, 'staff')));
    await refused('a student reads another account\'s staff document', () => f.getDoc(raw(dana, 'staff', FIRST.uid)));
    await refused('a student adds himself to the class list of another course... to the roster', () => f.setDoc(raw(dana, 'roster', 'friend@gmail.com'), entry({ mail: 'friend@gmail.com' }, 'A', 'Friend')));
    await refused('nobody signed in reads anything', () => f.getDocs(f.collection(w.visitor(), 'sessions')));

    // ------------------------------------------------------------------ lecturers by e-mail
    scene = 'lecturers by e-mail';
    await works('a lecturer adds a Google account to the lecturers by its e-mail (typed with capitals and spaces)', () => first.addLecturer('  Noam@Gmail.com '));
    await gives('that account is a lecturer from its next sign-in', () => noam.signIn(), 'lecturer');
    await stops('adding the same e-mail again says "already"', () => first.addLecturer('noam@gmail.com'), 'already');
    await stops('what is not an e-mail is not added', () => first.addLecturer('noam at gmail'), 'bad-email');
    await gives('the first lecturer sees the list: himself first, then the others; only others can be removed',
        async () => (await first.listLecturers()).map((r) => [r.email, r.me, r.canRemove]),
        [['first.lecturer@gmail.com', true, false], ['noam@gmail.com', false, true]]);
    await gives('the added lecturer sees himself first, and the hand-made account without an e-mail',
        async () => (await noam.listLecturers()).map((r) => [r.email || r.id, r.me, r.canRemove]),
        [['noam@gmail.com', true, false], [FIRST.uid, false, false]]);
    await works('a lecturer who was added by e-mail adds another one', () => noam.addLecturer('ta@gmail.com'));
    await refused('a student adds himself to the lecturers', () => dana.addLecturer(DANA.mail));
    await refused('a lecturer removes himself (the list must never be left empty)', () => noam.removeLecturer('noam@gmail.com'));
    await refused('a lecturer document whose name has capital letters', () => f.setDoc(raw(first, 'staff', 'Big@Gmail.com'),
        { email: 'Big@Gmail.com', addedBy: 'first.lecturer@gmail.com', addedAt: f.serverTimestamp() }));
    await refused('a lecturer document whose name is not an e-mail', () => f.setDoc(raw(first, 'staff', 'uidSomebody'),
        { email: 'uidSomebody', addedBy: 'first.lecturer@gmail.com', addedAt: f.serverTimestamp() }));
    await refused('a lecturer document that names somebody else as the one who added it', () => f.setDoc(raw(first, 'staff', 'x@gmail.com'),
        { email: 'x@gmail.com', addedBy: 'noam@gmail.com', addedAt: f.serverTimestamp() }));
    await refused('changing a lecturer document', () => f.updateDoc(raw(first, 'staff', 'ta@gmail.com'), { addedBy: 'x' }));
    await works('a lecturer removes another lecturer', () => first.removeLecturer('ta@gmail.com'));
    await refused('removing the hand-made document from the site', () => f.deleteDoc(raw(noam, 'staff', FIRST.uid)));
    await adminSet(['staff', 'ziv@gmail.com'], { email: 'ziv@gmail.com' });
    if (EMULATOR)
    {
        await gives('an unverified address is not a lecturer, even when it is on the lecturers list', () => unsure.signIn(), 'not-on-list');
        await works('the first lecturer removes the e-mail lecturer', () => first.removeLecturer('noam@gmail.com'));
        await gives('a removed lecturer is not a lecturer at the next sign-in', () => noam.signIn(), 'not-on-list');
        await works('and is added back', () => first.addLecturer('noam@gmail.com'));
        await gives('and is a lecturer again', () => noam.signIn(), 'lecturer');
    }
    await w.admin((db) => f.deleteDoc(f.doc(db, 'staff', 'ziv@gmail.com')));

    // ------------------------------------------------------------------ asking to join the class
    scene = 'asking to join the class';
    const newcomer = account(w, { uid: 'uidNew', mail: 'New.Student@Gmail.com', name: 'Avi New' });
    newcomer.user = { uid: 'uidNew', email: 'new.student@gmail.com', name: 'Avi New', role: 'not-on-list' };
    const late = account(w, { uid: 'uidLate', mail: 'late@gmail.com', name: 'Late Comer' });
    late.user = { uid: 'uidLate', email: 'late@gmail.com', name: 'Late Comer', role: 'not-on-list' };
    await gives('an account that is not on the class list asks to join', () => newcomer.askToJoin(), 'sent');
    await gives('asking again while the request waits changes nothing', () => newcomer.askToJoin(), 'already');
    await gives('another account asks too', () => late.askToJoin(), 'sent');
    const ownRequest = await seen((cb) => newcomer.watchMyJoinRequest(cb), (r) => r !== null && r.status === 'pending');
    check('the account sees its own request waiting', ownRequest.ok && newcomer.troubles.length === 0, newcomer.troubles.join('; '));
    const waiting = await seen((cb) => first.watchJoinRequests(cb), (rows) => rows.length === 2);
    check('the lecturer sees both requests, with the names Google gave', waiting.ok
        && waiting.value.map((r) => r.name).sort().join() === 'Avi New,Late Comer' && waiting.value.every((r) => typeof r.at === 'number'));
    await refused('an account asks to join in another\'s name', () => f.setDoc(raw(visitor, 'joinRequests', 'someone@gmail.com'),
        { email: 'someone@gmail.com', name: 'X', uid: VISITOR.uid, status: 'pending', at: f.serverTimestamp() }));
    await refused('an account marks its own request "ok"', () => f.updateDoc(raw(newcomer, 'joinRequests', 'new.student@gmail.com'), { status: 'ok' }));
    await refused('an account reads the other requests', () => f.getDocs(f.collection(newcomer.db, 'joinRequests')));
    await refused('a student of the class answers a request', () => f.updateDoc(raw(dana, 'joinRequests', 'late@gmail.com'), { status: 'ok' }));
    await refused('an address that Google did not verify asks to join', () => f.setDoc(raw(unsure, 'joinRequests', 'ziv@gmail.com'),
        { email: 'ziv@gmail.com', name: 'Ziv', uid: UNSURE.uid, status: 'pending', at: f.serverTimestamp() }));
    if (waiting.ok)
    {
        const req = waiting.value.find((r) => r.email === 'new.student@gmail.com');
        await works('the lecturer adds the first one with one press', () => first.answerJoinRequest(req, true));
        check('he is on the class list, with his name split in two', ((await adminGet('roster', 'new.student@gmail.com')) || {}).last === 'New'
            && ((await adminGet('roster', 'new.student@gmail.com')) || {}).staff === false);
        const added = await seen((cb) => newcomer.watchMyJoinRequest(cb), (r) => r !== null && r.status === 'ok');
        check('his own page sees "added"', added.ok);
        if (EMULATOR)
        {
            await gives('and from now on he is a student', async () => (await newcomer.recheckRole()).role, 'student');
        }
        await works('the lecturer says no to the second', () => first.answerJoinRequest(waiting.value.find((r) => r.email === 'late@gmail.com'), false));
        check('the second is not on the class list', (await adminGet('roster', 'late@gmail.com')) === null);
        await gives('after "no" the account may ask again', () => late.askToJoin(), 'sent');
        const again = await seen((cb) => first.watchJoinRequests(cb), (rows) => rows.length === 1 && rows[0].email === 'late@gmail.com');
        check('the lecturer sees it waiting again, alone', again.ok);
        await works('and this time adds him', () => first.answerJoinRequest(again.value[0], true));
    }

    // ------------------------------------------------------------------ a lesson: the code and the scan
    scene = 'the code and the scan';
    const sid = await works('the lecturer opens a lesson', () => first.createSession('Lesson 1'));
    await refused('a student opens a lesson', () => dana.createSession('Fake lesson'));
    await works('the lecturer shows a code', () => first.publishCode(sid, 'CODE1'));
    await refused('a student reads the codes', () => f.getDocs(f.collection(dana.db, 'sessions', sid, 'codes')));
    await refused('a student reads one code', () => f.getDoc(raw(dana, 'sessions', sid, 'codes', 'CODE1')));
    await refused('a student shows a code of his own', () => dana.publishCode(sid, 'MINE'));
    await refused('a code with a time that is not the server\'s', () => f.setDoc(raw(first, 'sessions', sid, 'codes', 'OLDTIME'), { createdAt: f.Timestamp.fromMillis(Date.now() - 3600000) }));
    // ① joined (Maor, 30 Nov 2026): a student who opens the lesson on his phone, once, as himself
    await works('a student who opens the lesson is on its list as "joined"', () => gil.joinLesson(sid));
    await works('opening it again changes nothing: the first time counts', () => gil.joinLesson(sid));
    const joined = await seen((cb) => first.watchJoins(sid, cb), (rows) => rows.length === 1 && rows[0].email === GIL.mail);
    check('the lecturer sees who joined, with the server\'s time', joined.ok && typeof joined.value[0].at === 'number'
        && Math.abs(joined.value[0].at - Date.now()) < 120000, JSON.stringify(joined.value));
    await refused('a student says that a friend joined', () => f.setDoc(raw(tal, 'sessions', sid, 'joins', DANA.mail),
        { email: DANA.mail, uid: TAL.uid, name: 'x', at: f.serverTimestamp() }));
    await refused('a student joins with a time of his own (an hour early)', () => f.setDoc(raw(tal, 'sessions', sid, 'joins', TAL.mail),
        { email: TAL.mail, uid: TAL.uid, name: TAL.name, at: f.Timestamp.fromMillis(Date.now() - 3600000) }));
    await refused('a student changes the time he joined', () => f.updateDoc(raw(gil, 'sessions', sid, 'joins', GIL.mail), { at: f.serverTimestamp() }));
    await refused('a student reads who else joined', () => f.getDocs(f.collection(dana.db, 'sessions', sid, 'joins')));
    await refused('an account that is not on the class list joins', () => visitor.joinLesson(sid));
    holdPhone('dana-phone');
    await gives('a student who scanned the code is registered', () => dana.markMe(sid, { token: 'CODE1' }), 'present');
    await stops('scanning again says "already"', () => dana.markMe(sid, { token: 'CODE1' }), 'already');
    const danaPhone = phones.get('dana-phone').kept.get(STAFF.PHONE_KEY);
    check('the phone got its own number', /^[0-9a-f]{32}$/.test(String(danaPhone)), String(danaPhone));
    check('after the scan the lesson remembers: this phone = this student',
        await until(async () => ((await adminGet('sessions', sid, 'devices', danaPhone)) || {}).uid === DANA.uid));
    await stops('ONE PHONE, ONE STUDENT: another account that scans from the same phone is refused', () => yossi.markMe(sid, { token: 'CODE1' }), 'phone-used');
    check('and nothing was registered for it', (await adminGet('sessions', sid, 'attendance', YOSSI.mail)) === null);
    holdPhone('yossi-phone');
    await works('the lecturer shows the next code', () => first.publishCode(sid, 'CODE2'));
    await gives('from his own phone the second student is registered', () => yossi.markMe(sid, { token: 'CODE2' }), 'present');
    holdPhone('tal-phone');
    await refused('a code that the lecturer never showed', () => tal.markMe(sid, { token: 'NEVER' }), 'bad-code');
    await w.admin((db) => f.setDoc(f.doc(db, 'sessions', sid, 'codes', 'OLD'), { createdAt: f.Timestamp.fromMillis(Date.now() - 60000) }));
    await refused('a code from a minute ago (a photo of the board sent to a friend)', () => tal.markMe(sid, { token: 'OLD' }), 'bad-code');
    const good = { email: TAL.mail, uid: TAL.uid, name: TAL.name, status: 'present', token: 'CODE2', scannedAt: Date.now() };
    await refused('a student registers a friend', () => f.setDoc(raw(tal, 'sessions', sid, 'attendance', GIL.mail), Object.assign({}, good, { email: GIL.mail })));
    await refused('a student registers himself "by hand"', () => f.setDoc(raw(tal, 'sessions', sid, 'attendance', TAL.mail), Object.assign({}, good, { status: 'manual' })));
    await refused('a student registers with another account\'s uid', () => f.setDoc(raw(tal, 'sessions', sid, 'attendance', TAL.mail), Object.assign({}, good, { uid: GIL.uid })));
    await refused('a student registers with a field of his own', () => f.setDoc(raw(tal, 'sessions', sid, 'attendance', TAL.mail), Object.assign({}, good, { face: 1 })));
    await refused('an account that is not on the list scans a good code', () => visitor.markMe(sid, { token: 'CODE2' }), 'bad-code');
    const list = await seen((cb) => first.watchAttendance(sid, cb), (rows) => rows.length === 2);
    check('the lecturer sees who registered', list.ok && list.value.map((r) => r.email).sort().join() === [DANA.mail, YOSSI.mail].join(), JSON.stringify(list.value));
    const mine = await seen((cb) => dana.watchAttendance(sid, cb), (rows) => rows.length === 1);
    check('a student sees his own record', mine.ok && mine.value[0].status === 'present' && mine.value[0].pending === false);
    await refused('a student reads the whole attendance', () => f.getDocs(f.collection(dana.db, 'sessions', sid, 'attendance')));
    await refused('a student reads a friend\'s record', () => f.getDoc(raw(dana, 'sessions', sid, 'attendance', YOSSI.mail)));
    await refused('a student changes his own record (the time, the status)', () => f.updateDoc(raw(dana, 'sessions', sid, 'attendance', DANA.mail), { status: 'manual' }));
    await refused('a student removes his own record', () => f.deleteDoc(raw(dana, 'sessions', sid, 'attendance', DANA.mail)));
    await works('the lecturer adds a student by hand', () => first.setAttendance(sid, TAL.mail, 'manual'));
    const talSees = await seen((cb) => tal.watchAttendance(sid, cb), (rows) => rows.length === 1 && rows[0].status === 'manual');
    check('the student sees that he was added by hand', talSees.ok);

    // ------------------------------------------------------------------ the phone lock, more
    scene = 'one phone, one student';
    await refused('a student changes the phone\'s document', () => f.updateDoc(raw(yossi, 'sessions', sid, 'devices', danaPhone), { uid: YOSSI.uid }));
    await refused('a student removes the phone\'s document', () => f.deleteDoc(raw(yossi, 'sessions', sid, 'devices', danaPhone)));
    await refused('a student locks a phone in another student\'s name', () => f.setDoc(raw(yossi, 'sessions', sid, 'devices', 'a'.repeat(32)), { uid: DANA.uid, at: f.serverTimestamp() }));
    await refused('a student who is not registered in the lesson locks a phone', () => f.setDoc(raw(gil, 'sessions', sid, 'devices', 'b'.repeat(32)), { uid: GIL.uid, at: f.serverTimestamp() }));
    await refused('a phone document with a name that is not a phone number', () => f.setDoc(raw(yossi, 'sessions', sid, 'devices', 'my-phone'), { uid: YOSSI.uid, at: f.serverTimestamp() }));
    await refused('a student lists the phones of the lesson', () => f.getDocs(f.collection(dana.db, 'sessions', sid, 'devices')));
    await works('the lecturer removes a student from the lesson', () => first.setAttendance(sid, DANA.mail, null));
    check('removing the student freed his phone', await until(async () => (await adminGet('sessions', sid, 'devices', danaPhone)) === null));
    check('and his record is gone', (await adminGet('sessions', sid, 'attendance', DANA.mail)) === null);
    holdPhone('dana-phone');
    await works('the lecturer shows a new code', () => first.publishCode(sid, 'CODE3'));
    await gives('the removed student registers again from the same phone', () => dana.markMe(sid, { token: 'CODE3' }), 'present');
    holdPhone('');
    await works('a browser that keeps no number (a private window) still registers; it only has no lock', async () =>
    {
        await first.setAttendance(sid, TAL.mail, null);
        await first.publishCode(sid, 'CODE4');
        return tal.markMe(sid, { token: 'CODE4' });
    });

    // ------------------------------------------------------------------ the class photo
    scene = 'the class photo';
    await works('the lecturer saves the class photo with three faces', () => first.savePhoto(sid, { v: 1, image: 'data:image/jpeg;base64,AAAA', boxes: BOXES, aspect: 1.5 }));
    await refused('a student changes the class photo', () => f.updateDoc(raw(dana, 'sessions', sid, 'photo', 'main'), { boxes: [] }));
    const photoSeen = await seen((cb) => dana.watchPhoto(sid, cb), (p) => p !== null && p.v === 1);
    check('students see the photo', photoSeen.ok && photoSeen.value.boxes.length === 3);
    await works('a student marks his face', () => dana.chooseFace(sid, 1, 1));
    check('the face is his, and his record says so', ((await adminGet('sessions', sid, 'claims', '1_1')) || {}).uid === DANA.uid
        && ((await adminGet('sessions', sid, 'attendance', DANA.mail)) || {}).face === 1);
    await stops('a second student cannot take the same face', () => yossi.chooseFace(sid, 1, 1), 'taken');
    await refused('taking a face without saying so in one\'s own record', () => f.setDoc(raw(yossi, 'sessions', sid, 'claims', '1_2'), { uid: YOSSI.uid, v: 1 }));
    await refused('saying "face 2 is mine" in the record without taking the face', () => f.updateDoc(raw(yossi, 'sessions', sid, 'attendance', YOSSI.mail), { face: 2, photoV: 1 }));
    await refused('taking a face in another student\'s name', () =>
    {
        const batch = f.writeBatch(yossi.db);
        batch.set(raw(yossi, 'sessions', sid, 'claims', '1_2'), { uid: DANA.uid, v: 1 });
        batch.update(raw(yossi, 'sessions', sid, 'attendance', YOSSI.mail), { face: 2, photoV: 1 });
        return batch.commit();
    });
    await refused('holding two faces (a new one without giving back the old one)', () =>
    {
        const batch = f.writeBatch(dana.db);
        batch.set(raw(dana, 'sessions', sid, 'claims', '1_3'), { uid: DANA.uid, v: 1 });
        batch.update(raw(dana, 'sessions', sid, 'attendance', DANA.mail), { face: 3, photoV: 1 });
        return batch.commit();
    });
    await refused('freeing another student\'s face', () => f.deleteDoc(raw(yossi, 'sessions', sid, 'claims', '1_1')));
    await works('a student changes his choice: the old face is freed in the same step', () => dana.chooseFace(sid, 1, 2));
    check('face 1 is free and face 2 is his', (await adminGet('sessions', sid, 'claims', '1_1')) === null
        && ((await adminGet('sessions', sid, 'claims', '1_2')) || {}).uid === DANA.uid);
    await works('now the second student takes face 1', () => yossi.chooseFace(sid, 1, 1));
    const taken = await seen((cb) => tal.watchTakenFaces(sid, 1, cb), (ids) => ids.size === 2);
    check('everybody sees which faces are taken (numbers only)', taken.ok && taken.value.has(1) && taken.value.has(2));
    await works('a student says "I am not in the photo"', () => tal.chooseFace(sid, 1, FACES.NOT_FOUND));
    await works('and asks for a box where he sits', () => tal.requestBox(sid, 1, { x: 0.7, y: 0.5, w: 0.1, h: 0.1 }));
    await refused('a second request while the first one waits', () => tal.requestBox(sid, 1, { x: 0.2, y: 0.2, w: 0.1, h: 0.1 }));
    await refused('a request that is already "accepted"', () => f.setDoc(raw(yossi, 'sessions', sid, 'requests', YOSSI.mail),
        { email: YOSSI.mail, uid: YOSSI.uid, name: 'Y', v: 1, box: BOXES[0], status: 'ok', reason: '', faceId: 3, at: 1 }));
    await refused('a student who is not registered asks for a box', () => gil.requestBox(sid, 1, { x: 0.2, y: 0.2, w: 0.1, h: 0.1 }));
    const asked = await seen((cb) => first.watchBoxRequests(sid, cb), (rows) => rows.length === 1 && rows[0].status === 'pending');
    check('the lecturer sees the request', asked.ok);
    const ownAsk = await seen((cb) => tal.watchBoxRequests(sid, cb), (rows) => rows.length === 1);
    check('the student sees his own request', ownAsk.ok && tal.troubles.length === 0, tal.troubles.join('; '));
    if (asked.ok)
    {
        const photoNow = await adminGet('sessions', sid, 'photo', 'main');
        await works('the lecturer accepts: the box joins the photo and belongs to the student', () => first.resolveBoxRequest(sid, asked.value[0], true, 'lecturer', photoNow));
        const after = await adminGet('sessions', sid, 'photo', 'main');
        const record = await adminGet('sessions', sid, 'attendance', TAL.mail);
        check('the photo has four boxes and the student\'s record names the new one', after.boxes.length === 4 && record.face === 4 && record.photoV === 1
            && ((await adminGet('sessions', sid, 'requests', TAL.mail)) || {}).status === 'ok', JSON.stringify(record));
        await works('the lecturer frees a box that was marked by mistake', () => first.freeFace(sid, 1, 4, TAL.mail));
        await works('the student chooses again after his box was freed', () => tal.chooseFace(sid, 1, 3));
    }
    await works('a new photo is a new version', () => first.savePhoto(sid, { v: 2, image: 'data:image/jpeg;base64,BBBB', boxes: BOXES, aspect: 1.5 }));
    await works('everybody marks again in the new photo', () => dana.chooseFace(sid, 2, 1));
    await refused('marking in the old version of the photo', () =>
    {
        const batch = f.writeBatch(yossi.db);
        batch.set(raw(yossi, 'sessions', sid, 'claims', '1_3'), { uid: YOSSI.uid, v: 1 });
        batch.update(raw(yossi, 'sessions', sid, 'attendance', YOSSI.mail), { face: 3, photoV: 1 });
        return batch.commit();
    });

    // ------------------------------------------------------------------ comments and emojis
    scene = 'comments';
    const tick = () => new Promise((r) => setTimeout(r, 15));      // a comment's time is the page's clock: keep them apart
    await dana.addComment(sid, { text: 'A public question', visibility: 'public', anonymous: false });
    await tick();
    await dana.addComment(sid, { text: 'A private note', visibility: 'private', anonymous: true });
    await tick();
    await first.addComment(sid, { text: 'The answer', visibility: 'public', anonymous: false });
    await tick();
    const all = await seen((cb) => first.watchComments(sid, cb), (rows) => rows.length === 3);
    check('the lecturer sees every comment, in order', all.ok && all.value.map((c) => c.text).join('|') === 'A public question|A private note|The answer', JSON.stringify((all.value || []).map((c) => c.text)));
    check('an anonymous comment keeps no name; the lecturer\'s comment is marked', all.ok && all.value[1].authorName === null && all.value[2].fromLecturer === true && all.value[0].fromLecturer === false);
    const others = await seen((cb) => yossi.watchComments(sid, cb), (rows) => rows.length === 2);
    check('another student sees the public comments only', others.ok && !others.value.some((c) => c.visibility === 'private') && yossi.troubles.length === 0, yossi.troubles.join('; '));
    const own = await seen((cb) => dana.watchComments(sid, cb), (rows) => rows.length === 3);
    check('the writer sees his own private note too', own.ok && dana.troubles.length === 0, dana.troubles.join('; '));
    // a lecturer who entered as a student (to try the students' side) writes as a student
    const asStudent = account(w, FIRST);
    asStudent.user = { uid: FIRST.uid, email: FIRST.mail.toLowerCase(), name: FIRST.name, role: 'student' };
    await asStudent.addComment(sid, { text: 'From the lecturer, as a student', visibility: 'public', anonymous: false });
    const four = await seen((cb) => first.watchComments(sid, cb), (rows) => rows.length === 4);
    check('a lecturer who entered as a student can write a comment (as a student)', four.ok && asStudent.troubles.length === 0, asStudent.troubles.join('; '));
    const question = all.ok ? all.value[0].id : 'none';
    const note = all.ok ? all.value[1].id : 'none';
    const comment = { text: 'x', visibility: 'public', authorUid: YOSSI.uid, authorName: 'Y', createdAt: 1, fromLecturer: false };
    await refused('a student\'s comment with the lecturer\'s mark', () => f.addDoc(f.collection(yossi.db, 'sessions', sid, 'comments'), Object.assign({}, comment, { fromLecturer: true })));
    await refused('a comment in another student\'s name', () => f.addDoc(f.collection(yossi.db, 'sessions', sid, 'comments'), Object.assign({}, comment, { authorUid: DANA.uid })));
    await refused('a comment longer than 2000 letters', () => f.addDoc(f.collection(yossi.db, 'sessions', sid, 'comments'), Object.assign({}, comment, { text: 'x'.repeat(2001) })));
    await refused('a student reads another student\'s private note', () => f.getDoc(raw(yossi, 'sessions', sid, 'comments', note)));
    await refused('a student removes another student\'s comment', () => f.deleteDoc(raw(yossi, 'sessions', sid, 'comments', question)));
    await refused('a student changes another student\'s comment', () => f.updateDoc(raw(yossi, 'sessions', sid, 'comments', question), { text: 'changed', editedAt: Date.now() }));
    await refused('the author changes his comment without its time of change', () => f.updateDoc(raw(dana, 'sessions', sid, 'comments', question), { text: 'changed' }));
    await refused('the author makes his private note public', () => f.updateDoc(raw(dana, 'sessions', sid, 'comments', note), { visibility: 'public', editedAt: Date.now() }));
    await refused('the author puts the lecturer\'s mark on his comment', () => f.updateDoc(raw(dana, 'sessions', sid, 'comments', question), { fromLecturer: true, editedAt: Date.now() }));
    await refused('the author empties his comment', () => f.updateDoc(raw(dana, 'sessions', sid, 'comments', question), { text: '', editedAt: Date.now() }));
    await yossi.react(sid, question, ['like', 'wow', 'not-an-emoji']);
    const emojis = await seen((cb) => first.watchReactions(sid, cb), (rows) => rows.length === 1);
    check('an emoji on a public comment is counted once per student', emojis.ok && emojis.value[0].emojis.join() === 'like,wow' && yossi.troubles.length === 0, yossi.troubles.join('; '));
    await yossi.react(sid, question, []);
    const none = await seen((cb) => first.watchReactions(sid, cb), (rows) => rows.length === 0);
    check('taking the emoji back removes it', none.ok);
    await refused('an emoji on a private note', () => f.setDoc(raw(yossi, 'sessions', sid, 'reactions', note + '_' + YOSSI.uid), { cid: note, uid: YOSSI.uid, emojis: ['like'] }));
    await refused('an emoji in another student\'s name', () => f.setDoc(raw(yossi, 'sessions', sid, 'reactions', question + '_' + DANA.uid), { cid: question, uid: DANA.uid, emojis: ['like'] }));
    // the author fixes or deletes his own comment (Maor, 30 Nov 2026)
    await works('the author fixes his comment', () => dana.editComment(sid, question, 'A public question, fixed'));
    const fixed = await seen((cb) => first.watchComments(sid, cb), (rows) => rows.some((c) => c.id === question && c.text === 'A public question, fixed'));
    check('everyone sees the fixed text, marked as edited', fixed.ok && typeof fixed.value.find((c) => c.id === question).editedAt === 'number');
    await tick();
    await dana.addComment(sid, { text: 'Sent by mistake', visibility: 'public', anonymous: false });
    const withMistake = await seen((cb) => first.watchComments(sid, cb), (rows) => rows.some((c) => c.text === 'Sent by mistake'));
    const mistake = withMistake.ok ? withMistake.value.find((c) => c.text === 'Sent by mistake').id : 'none';
    await refused('another student deletes it', () => yossi.deleteComment(sid, mistake));
    await works('the author deletes it', () => dana.deleteComment(sid, mistake));
    const gone = await seen((cb) => first.watchComments(sid, cb), (rows) => !rows.some((c) => c.text === 'Sent by mistake') && rows.length === 4);
    check('it is gone for everyone, the other comments stay', gone.ok);

    // ------------------------------------------------------------------ a question for the class
    scene = 'a question for the class';
    const quiz = { title: 'Quiz', questions: [{ q: '2 + 2?', options: ['3', '4', '5'], correct: 1, seconds: 20 }, { q: 'Did you understand?', options: ['Yes', 'No'], correct: -1, seconds: 0 }] };
    const qid = await works('the lecturer makes a quiz with one question and one poll', () => first.createQuiz(sid, quiz));
    await gives('the answer key is kept apart, for the lecturer', () => first.loadQuizKey(sid, qid), [1, -1]);
    await refused('a student reads the answer key', () => f.getDoc(raw(dana, 'sessions', sid, 'quizzes', qid, 'secret', 'key')));
    const shown = await seen((cb) => dana.watchQuizzes(sid, cb), (rows) => rows.length === 1);
    check('students see the quiz, without the correct answers', shown.ok && shown.value[0].questions[0].correct === undefined && dana.troubles.length === 0, dana.troubles.join('; '));
    await refused('answering before the question is open', () => dana.answerQuiz(sid, qid, 0, 1));
    await works('the lecturer opens question 1 (the server\'s clock starts)', () => first.setQuizState(sid, qid, Object.assign({}, QUESTION, { index: 0, startedAt: 'now' })));
    await works('a student answers', () => dana.answerQuiz(sid, qid, 0, 1));
    await refused('answering the same question twice', () => dana.answerQuiz(sid, qid, 0, 2));
    await refused('an answer that is not one of the options', () => yossi.answerQuiz(sid, qid, 0, 7));
    await refused('answering a question that is not the open one', () => yossi.answerQuiz(sid, qid, 1, 0));
    await refused('an answer in another student\'s name', () => f.setDoc(raw(yossi, 'sessions', sid, 'quizzes', qid, 'answers', DANA.uid + '_0'),
        { uid: DANA.uid, name: 'D', index: 0, option: 0, at: f.serverTimestamp() }));
    const myAnswers = await seen((cb) => dana.watchQuizAnswers(sid, qid, cb), (rows) => rows.length === 1 && typeof rows[0].at === 'number');
    check('a student sees his own answer, with its time', myAnswers.ok && dana.troubles.length === 0, dana.troubles.join('; '));
    const allAnswers = await seen((cb) => first.watchQuizAnswers(sid, qid, cb), (rows) => rows.length === 1);
    check('the lecturer sees the answers', allAnswers.ok);
    await refused('a student reads the others\' answers', () => f.getDocs(f.collection(yossi.db, 'sessions', sid, 'quizzes', qid, 'answers')));
    await works('the lecturer closes the question and shows the result', () => first.setQuizState(sid, qid, Object.assign({}, QUESTION, { phase: 'reveal', index: 0, startedAt: null, correct: 1, counts: [0, 1, 0] })));
    await refused('answering after the question was closed', () => yossi.answerQuiz(sid, qid, 0, 1));
    await works('the lecturer opens the poll (no time limit)', () => first.setQuizState(sid, qid, Object.assign({}, QUESTION, { index: 1, startedAt: 'now' })));
    await works('a student answers the poll', () => yossi.answerQuiz(sid, qid, 1, 0));
    await refused('a student moves the quiz on', () => dana.setQuizState(sid, qid, Object.assign({}, QUESTION, { phase: 'end', index: 1, startedAt: null })));

    // ------------------------------------------------------------------ the recorded lesson
    scene = 'the recorded lesson';
    await works('the lecturer saves two pieces of the transcript', async () =>
    {
        await first.addTranscript(sid, 0, 'First piece.');
        await first.addTranscript(sid, 1, 'Second piece.');
    });
    const pieces = await seen((cb) => dana.watchTranscript(sid, cb), (rows) => rows.length === 2);
    check('students read the transcript in order', pieces.ok && pieces.value.map((p) => p.text).join(' ') === 'First piece. Second piece.');
    await refused('a student writes into the transcript', () => dana.addTranscript(sid, 2, 'I was here'));
    const coach = { stats: { words: 120, minutes: 1.5, wpm: null, topFillers: [{ word: 'כאילו', count: 3 }] }, report: null, at: 1764400000000, fromFile: true, asked: false };
    await works('the lecturer saves his own report of the lesson', () => first.saveCoach(sid, coach));
    await gives('and reads it back as it was', () => first.loadCoach(sid), coach);
    await refused('a student reads the lecturer\'s own report', () => dana.loadCoach(sid));
    await works('the lecturer saves the summary and closes live comments', () => first.updateSession(sid, { summary: 'The summary.', commentsLive: false }));
    await refused('a student changes the lesson', () => dana.updateSession(sid, { title: 'Hacked' }));
    await works('the lecturer replaces the transcript (the old pieces are removed)', () => first.clearTranscript(sid));
    check('the transcript is empty again', (await seen((cb) => dana.watchTranscript(sid, cb), (rows) => rows.length === 0)).ok);

    // ------------------------------------------------------------------ homework
    scene = 'homework';
    const sheet = 'A'.repeat(HW.PART_CHARS * 2 + 1234);              // a PDF bigger than one document can hold
    const aid = await works('the lecturer publishes an assignment with its PDF', () => first.createAssignment(
        { title: 'Homework 1', requirements: 'Write a function.', due: '2026-12-06', dueAt: Date.now() + WEEK_MS, pdf: { name: 'hw1.pdf', size: sheet.length, data: sheet } }));
    await refused('a student publishes an assignment', () => dana.createAssignment({ title: 'Mine', requirements: '', due: '', dueAt: 0, pdf: null }));
    const listed = await seen((cb) => dana.watchAssignments(cb), (rows) => rows.length === 1);
    check('students see the assignment; its PDF is in three pieces', listed.ok && listed.value[0].pdf.parts === 3 && dana.troubles.length === 0, dana.troubles.join('; '));
    await gives('a student opens the PDF, whole', async () => (await dana.assignmentPdf(aid)) === sheet, true);
    await works('the lecturer moves the deadline', () => first.updateAssignment(aid, { due: '2026-12-07', dueAt: Date.now() + WEEK_MS + 86400000 }));
    await works('a student submits a link and a file', () => dana.submit(aid, { repoUrl: 'https://github.com/dana/hw1', files: [{ name: 'main.py', text: 'print(4)' }] }));
    await works('and submits again (the newer one replaces it)', () => dana.submit(aid, { repoUrl: 'https://github.com/dana/hw1', files: [{ name: 'main.py', text: 'print(2 + 2)' }] }));
    const sub = await seen((cb) => dana.watchSubmissions(aid, cb), (rows) => rows.length === 1 && typeof rows[0].receivedAt === 'number');
    check('the student sees his submission with the server\'s time', sub.ok && sub.value[0].files[0].text === 'print(2 + 2)' && dana.troubles.length === 0, dana.troubles.join('; '));
    await refused('a link that is not http(s)', () => yossi.submit(aid, { repoUrl: 'javascript:alert(1)', files: [] }));
    await refused('a student gives himself a grade', () => f.updateDoc(raw(dana, 'assignments', aid, 'submissions', DANA.mail), { grade: 100 }));
    await refused('a student sets the time of his submission himself', () => f.updateDoc(raw(dana, 'assignments', aid, 'submissions', DANA.mail), { receivedAt: f.Timestamp.fromMillis(1) }));
    await refused('a student reads a friend\'s submission', () => f.getDoc(raw(yossi, 'assignments', aid, 'submissions', DANA.mail)));
    await refused('a student submits in a friend\'s name', () => f.setDoc(raw(yossi, 'assignments', aid, 'submissions', DANA.mail),
        { email: DANA.mail, name: 'D', repoUrl: '', files: [], submittedAt: 1, receivedAt: f.serverTimestamp() }));
    await works('the lecturer gives a grade and feedback', () => first.updateSubmission(aid, DANA.mail, { grade: 92, feedback: 'Good work.' }));
    const graded = await seen((cb) => first.watchSubmissions(aid, cb), (rows) => rows.length === 1 && rows[0].grade === 92);
    check('the lecturer sees the submissions and the grade', graded.ok);
    for (let i = 1; i <= HW.CHECKS_PER_DAY; i++)
    {
        await gives('AI check ' + i + ' of ' + HW.CHECKS_PER_DAY + ' today is counted', async () => (await dana.takeCheck(aid)).n, i);
    }
    await stops('the next check today is stopped', () => dana.takeCheck(aid), 'check-limit');
    const day = Math.floor(Date.now() / 86400000);
    await refused('a sixth check, written straight into the counter', () => f.setDoc(raw(dana, 'assignments', aid, 'checks', DANA.uid), { day: day, n: 6 }));
    await refused('a counter that goes back', () => f.setDoc(raw(dana, 'assignments', aid, 'checks', DANA.uid), { day: day, n: 1 }));
    await refused('a counter that starts at 3', () => f.setDoc(raw(yossi, 'assignments', aid, 'checks', YOSSI.uid), { day: day, n: 3 }));
    await refused('another student\'s counter', () => f.setDoc(raw(yossi, 'assignments', aid, 'checks', DANA.uid), { day: day, n: 1 }));
    await refused('a counter for an assignment that does not exist', () => f.setDoc(raw(yossi, 'assignments', 'nothing', 'checks', YOSSI.uid), { day: day, n: 1 }));
    await works('two students leave an anonymous sentence about their work', async () =>
    {
        await dana.saveDigest(aid, 'Dana solved it with a loop.');
        await yossi.saveDigest(aid, 'Yossi used recursion.');
        await dana.saveDigest(aid, 'Dana solved it with a loop and tests.');
    });
    await gives('a check compares with the OTHER students\' sentences only', () => dana.classDigest(aid), ['Yossi used recursion.']);
    const danaLine = ((await adminGet('assignments', aid, 'mine', DANA.uid)) || {}).digestId || 'none';
    await refused('changing another student\'s sentence', () => f.setDoc(raw(yossi, 'assignments', aid, 'digest', danaLine), { line: 'changed', at: f.serverTimestamp() }));
    await refused('reading which sentence belongs to whom', () => f.getDoc(raw(yossi, 'assignments', aid, 'mine', DANA.uid)));
    await refused('a student removes an assignment', () => f.deleteDoc(raw(dana, 'assignments', aid)));

    // ------------------------------------------------------------------ an assignment changed after it is published (decision 87)
    scene = 'an assignment changed after it is published';
    const n1 = await works('the lecturer publishes a note to the class', () => first.addAssignmentNote(aid, { text: ' Use Java 17 ' }));
    const n2 = await works('a moved deadline is a note of its own', () => first.addAssignmentNote(aid, { kind: 'due', from: 1000, to: 2000 }));
    const noted = await seen((cb) => dana.watchAssignments(cb), (rows) => rows.length === 1 && Array.isArray(rows[0].notes) && rows[0].notes.length === 2);
    check('a student sees both notes', noted.ok && noted.value[0].notes[0].text === 'Use Java 17' && noted.value[0].notes[1].kind === 'due'
        && dana.troubles.length === 0, dana.troubles.join('; '));
    await works('the lecturer edits his note', () => first.editAssignmentNote(aid, n1, 'Use Java 21'));
    await stops('"the deadline moved" is not rewritten', () => first.editAssignmentNote(aid, n2, 'tomorrow'), 'no-note');
    const edited = await seen((cb) => dana.watchAssignments(cb), (rows) => rows.length === 1 && (rows[0].notes || [])[0].text === 'Use Java 21');
    check('a student sees the edited note, marked edited', edited.ok && typeof edited.value[0].notes[0].editedAt === 'number');
    await refused('a student adds a note to the assignment', () => dana.addAssignmentNote(aid, { text: 'My own note' }));
    await refused('a student empties the notes', () => f.updateDoc(raw(dana, 'assignments', aid), { notes: [] }));
    const twoPieces = 'B'.repeat(HW.PART_CHARS + 10);
    const fid = await works('the lecturer adds a file (two pieces) after publishing', () => first.addAssignmentFile(aid,
        { name: 'tests.zip', size: 5000, type: 'application/zip', data: twoPieces }));
    const filed = await seen((cb) => dana.watchAssignments(cb), (rows) => rows.length === 1 && Array.isArray(rows[0].files) && rows[0].files.length === 1);
    check('a student sees the file, its name and its two pieces', filed.ok && filed.value[0].files[0].name === 'tests.zip' && filed.value[0].files[0].parts === 2);
    await gives('a student opens the file, whole', async () => (await dana.assignmentFile(aid, fid)) === twoPieces, true);
    await refused('a student adds a file of his own', () => dana.addAssignmentFile(aid, { name: 'x.txt', size: 4, type: 'text/plain', data: 'AAAA' }));
    await refused('a student writes a piece of the lecturer\'s file', () => f.setDoc(raw(dana, 'assignments', aid, 'files', fid + '_0'), { index: 0, data: 'AAAA' }));
    await refused('a student removes a piece of the lecturer\'s file', () => f.deleteDoc(raw(dana, 'assignments', aid, 'files', fid + '_0')));
    await refused('a piece with more than its index and data', () => f.setDoc(raw(first, 'assignments', aid, 'files', 'other_0'), { index: 0, data: 'AAAA', note: 'x' }));
    await works('the lecturer deletes his note', () => first.deleteAssignmentNote(aid, n1));
    await works('the lecturer removes the file', () => first.removeAssignmentFile(aid, fid));
    await gives('the file is gone for the student, and its pieces too', async () => [await dana.assignmentFile(aid, fid), await adminGet('assignments', aid, 'files', fid + '_0')], [null, null]);
    await gives('one note is left: the moved deadline', async () => ((await adminGet('assignments', aid)) || {}).notes.map((n) => n.kind), ['due']);

    // ------------------------------------------------------------------ the course's links and syllabus (decision 92)
    scene = 'the course\'s links and syllabus';
    await works('the lecturer keeps the course\'s links and syllabus', () => first.saveCourseInfo({
        links: [{ label: 'Zoom recordings', url: 'https://ariel-ac-il.zoom.us/rec/x' }, { label: '', url: 'lecturer@ariel.ac.il' }],
        syllabusUrl: 'https://moodle.ariel.ac.il/syllabus.pdf', syllabusText: 'Week 1: Git' }));
    const info = await seen((cb) => dana.watchCourseInfo('main', cb), (i) => i.links.length === 2);
    check('a student sees the links (an e-mail became mailto:) and the syllabus', info.ok && info.value.links[1].url === 'mailto:lecturer@ariel.ac.il'
        && info.value.syllabusText === 'Week 1: Git' && dana.troubles.length === 0, dana.troubles.join('; '));
    await stops('the store stops a link that is not one', () => first.saveCourseInfo({ links: [{ label: 'x', url: 'javascript:alert(1)' }] }), 'bad-link');
    await refused('a student changes the links', () => f.setDoc(raw(dana, 'courseInfo', 'main'), { links: [], syllabusUrl: '', syllabusText: '' }));
    await refused('a visitor reads the links', () => f.getDoc(raw(visitor, 'courseInfo', 'main')));
    await refused('more than twelve links', () => f.setDoc(raw(first, 'courseInfo', 'main'),
        { links: Array.from({ length: 13 }, () => ({ label: '', url: 'https://a.b' })), syllabusUrl: '', syllabusText: '' }));
    await refused('a course-information document with another field', () => f.setDoc(raw(first, 'courseInfo', 'main'),
        { links: [], syllabusUrl: '', syllabusText: '', key: 'y' }));

    // ------------------------------------------------------------------ the course page (29 Nov 2026)
    scene = 'the course page';
    await works('the lecturer names the course', () => first.saveCourse({ name: '  Intro to   Software Engineering ' }));
    const named = await seen((cb) => dana.watchCourse(cb), (c) => c.name === 'Intro to Software Engineering');
    check('a student sees the course\'s name, cleaned', named.ok && dana.troubles.length === 0, dana.troubles.join('; '));
    await refused('a visitor reads the course\'s name', () => f.getDoc(raw(visitor, 'config', 'course')));
    await refused('a student renames the course', () => f.setDoc(raw(dana, 'config', 'course'), { name: 'Mine' }));
    await refused('a course document with more than a name', () => f.setDoc(raw(first, 'config', 'course'), { name: 'x', key: 'y' }));
    const zoom = 'https://ariel-ac-il.zoom.us/rec/share/lesson-1';
    await works('the lecturer pastes the lesson\'s recording link', () => first.updateSession(sid, { recordingUrl: zoom }));
    const linked = await seen((cb) => dana.watchSessions(cb), (rows) => rows.length === 1 && rows[0].recordingUrl === zoom);
    check('students see the recording link with the lesson', linked.ok);
    await stops('the store stops a link that is not a web address', () => first.updateSession(sid, { recordingUrl: 'javascript:alert(1)' }), 'bad-link');
    await refused('a page-code link written straight into the lesson', () => f.updateDoc(raw(first, 'sessions', sid), { recordingUrl: 'javascript:alert(1)' }));
    const pdfData = 'JVBERi0x' + 'A'.repeat(HW.PART_CHARS + 1000);          // a PDF that needs two pieces
    await works('a student submits a PDF with a link', () => dana.submit(aid, { repoUrl: 'https://github.com/dana/hw1', files: [], pdf: { name: 'hw1.pdf', size: 600000, data: pdfData } }));
    const withPdf = await seen((cb) => dana.watchSubmissions(aid, cb), (rows) => rows.length === 1 && rows[0].pdf && rows[0].pdf.parts === 2);
    check('the submission says the PDF is in two pieces', withPdf.ok);
    await gives('the lecturer opens the student\'s PDF, whole', async () => (await first.submissionPdf(aid, DANA.mail)) === pdfData, true);
    await gives('the student opens his own PDF', async () => (await dana.submissionPdf(aid, DANA.mail)) === pdfData, true);
    await refused('a student reads a friend\'s PDF', () => f.getDoc(raw(yossi, 'assignments', aid, 'submissions', DANA.mail, 'pdf', '0')));
    await refused('a student writes a piece of a friend\'s PDF', () => f.setDoc(raw(yossi, 'assignments', aid, 'submissions', DANA.mail, 'pdf', '0'), { index: 0, data: 'x' }));
    await refused('a seventh piece', () => f.setDoc(raw(dana, 'assignments', aid, 'submissions', DANA.mail, 'pdf', '6'), { index: 6, data: 'x' }));
    await refused('a submission that says its PDF is bigger than allowed', () => f.updateDoc(raw(dana, 'assignments', aid, 'submissions', DANA.mail),
        { pdf: { name: 'big.pdf', size: 9000000, parts: 2 }, receivedAt: f.serverTimestamp() }));
    const review = {
        kind: 'submitted',
        check: { requirements: [{ req: 'A README', status: 'met', where: 'README.md' }], fix: ['Add tests.'], quality: [], compare: '', next: ['Write a test.'], summary: 'A loop.' },
        removed: { ids: 2, emails: 1, phones: 0, names: 2 }
    };
    await works('the student keeps the AI\'s review of what he submitted', () => dana.saveReview(aid, review));
    const back = await seen((cb) => dana.watchReview(aid, cb), (r) => r !== null && r.kind === 'submitted' && typeof r.at === 'number');
    check('he reads it again, with what was taken out of his work first', back.ok && back.value.removed.ids === 2 && back.value.check.fix[0] === 'Add tests.' && dana.troubles.length === 0,
        dana.troubles.join('; '));
    await refused('the lecturer reads a student\'s AI review', () => f.getDoc(raw(first, 'assignments', aid, 'reviews', DANA.mail)));
    await refused('a student reads a friend\'s AI review', () => f.getDoc(raw(yossi, 'assignments', aid, 'reviews', DANA.mail)));
    await refused('a student writes a review into a friend\'s place', () => f.setDoc(raw(yossi, 'assignments', aid, 'reviews', DANA.mail),
        { kind: 'draft', check: {}, removed: { ids: 0, emails: 0, phones: 0, names: 0 }, at: f.serverTimestamp() }));
    await stops('the store stops a review of an unknown kind', () => dana.saveReview(aid, Object.assign({}, review, { kind: 'grade' })), 'bad-review');
    await refused('a review of an unknown kind, straight into the database', () => f.setDoc(raw(dana, 'assignments', aid, 'reviews', DANA.mail),
        { kind: 'grade', check: {}, removed: { ids: 0, emails: 0, phones: 0, names: 0 }, at: f.serverTimestamp() }));

    // ------------------------------------------------------------------ the end of the lesson
    scene = 'the end of the lesson';
    const numbers = { v: 2, count: 3, inPerson: 3, confirmed: 1, notFound: 0, at: Date.now() };
    await works('the lecturer ends the lesson; the photo is kept a week for appeals', () => first.endSession(sid, numbers, Date.now() + WEEK_MS));
    const ended = await seen((cb) => dana.watchSessions(cb), (rows) => rows.length === 1 && rows[0].endedAt !== null);
    check('students see that the lesson ended, and its numbers', ended.ok && ended.value[0].headcount.count === 3 && ended.value[0].summary === 'The summary.');
    await refused('nobody joins a lesson that ended', () => tal.joinLesson(sid));
    await works('the lecturer deletes the photo now; only the numbers stay', () => first.forgetPhoto(sid, numbers));
    check('the photo, who marked which face and the box requests are gone', (await adminGet('sessions', sid, 'photo', 'main')) === null
        && (await adminGet('sessions', sid, 'claims', '2_1')) === null && (await adminGet('sessions', sid, 'requests', TAL.mail)) === null
        && ((await adminGet('sessions', sid)) || {}).photoUntil === null);
    await refused('removing a lesson', () => f.deleteDoc(raw(first, 'sessions', sid)));
    const slots = [{ day: 0, start: '10:00', minutes: 90, title: 'Intro2SE' }];
    await works('the lecturer saves the weekly lecture times', () => first.saveSchedule(slots));
    await gives('and reads them back', () => first.loadSchedule(), slots);
    await refused('a student reads the lecture times', () => f.getDoc(raw(dana, 'config', 'schedule')));
    await adminSet(['config', 'ai'], { geminiKey: 'A-PRETEND-KEY' });
    await refused('a student reads the AI key document', () => f.getDoc(raw(dana, 'config', 'ai')));
    await refused('a lecturer changes the AI key document from the site', () => f.setDoc(raw(first, 'config', 'ai'), { geminiKey: 'x' }));
    await gives('the store gives a student no AI key', () => dana.loadAiKey(), '');
    const second = await works('a second lesson on the same day is a new lesson', () => noam.createSession('Lesson 2'));
    check('the lecturer who was added by e-mail runs a lesson like the first one', typeof second === 'string' && second !== sid);
    // ------------------------------------------------------------------ requests with a note (decision 65)
    scene = 'requests with a note';
    await works('a student who missed the code asks to be marked, with a note', () => gil.askAttendance(sid, 'I came after the code'));
    await refused('a second request while the first one waits', () => gil.askAttendance(sid, 'again'));
    await refused('a student answers his own request', () => f.updateDoc(raw(gil, 'sessions', sid, 'asks', GIL.mail), { status: 'ok' }));
    await refused('a student reads a friend\'s request', () => f.getDoc(raw(yossi, 'sessions', sid, 'asks', GIL.mail)));
    await refused('a student writes a request in a friend\'s name', () => f.setDoc(raw(yossi, 'sessions', sid, 'asks', DANA.mail),
        { email: DANA.mail, uid: YOSSI.uid, name: 'Dana', note: 'x', status: 'pending', at: f.serverTimestamp() }));
    const askedMark = await seen((cb) => first.watchAsks(sid, cb), (rows) => rows.length === 1 && rows[0].status === 'pending' && rows[0].note === 'I came after the code');
    check('the lecturer sees the request with its note', askedMark.ok);
    await works('the lecturer says yes', () => first.answerAsk(sid, askedMark.value[0], true));
    check('yes marks the student by hand, with the answer', ((await adminGet('sessions', sid, 'attendance', GIL.mail)) || {}).status === 'manual'
        && ((await adminGet('sessions', sid, 'asks', GIL.mail)) || {}).status === 'ok');
    const mineAsk = await seen((cb) => gil.watchMyAsk(sid, cb), (r) => r !== null && r.status === 'ok');
    check('the student sees the answer', mineAsk.ok);
    await works('a student asks for more time for an assignment', () => dana.askExtension(aid, 'Reserve duty this week'));
    await refused('a student gives himself more time', () => f.updateDoc(raw(dana, 'assignments', aid, 'extensions', DANA.mail), { status: 'ok', until: Date.now() + WEEK_MS }));
    const later = Date.now() + WEEK_MS;
    const ext = await seen((cb) => first.watchExtensions(aid, cb), (rows) => rows.length === 1 && rows[0].status === 'pending');
    check('the lecturer sees the request for more time', ext.ok);
    await works('the lecturer says yes, with a new deadline for this student', () => first.answerExtension(aid, DANA.mail, true, later));
    const mineExt = await seen((cb) => dana.watchMyExtension(aid, cb), (r) => r !== null && r.status === 'ok' && r.until === later);
    check('the student sees his own new deadline', mineExt.ok);
    await refused('a new deadline that is not a number', () => f.updateDoc(raw(first, 'assignments', aid, 'extensions', DANA.mail), { status: 'ok', until: 'soon' }));

    // ------------------------------------------------------------------ several courses (decision 64)
    scene = 'several courses';
    const cid = await works('the lecturer makes a second course', () => first.createCourse('  Linear   Algebra '));
    const coursesListed = await seen((cb) => first.watchCourseList(cb), (rows) => rows.some((c) => c.id === cid && c.name === 'Linear Algebra'));
    check('it is on the list of courses, its name cleaned', coursesListed.ok);
    const named2 = await seen((cb) => dana.watchCourseName(cid, cb), (c) => c.name === 'Linear Algebra');
    check('a student reads the names of the courses', named2.ok);
    await refused('a student makes a course', () => f.setDoc(raw(dana, 'courses', 'mine1'), { name: 'Mine', createdAt: f.serverTimestamp(), by: DANA.mail }));
    await refused('a course document with more than a name', () => f.setDoc(raw(first, 'courses', cid), { name: 'x', key: 'y' }));
    const algebra = await works('a lesson opens in the second course', () => first.createSession('Algebra 1', cid));
    check('the lesson says its course; a lesson of the first course says none', ((await adminGet('sessions', algebra)) || {}).course === cid
        && !('course' in ((await adminGet('sessions', sid)) || {})));
    await works('the lecturer saves the second course\'s lecture times', () => first.saveSchedule([{ day: 2, start: '12:00', minutes: 90, title: 'Algebra' }], cid));
    await gives('they are its own: the first course keeps its times', async () => (await first.loadSchedule(cid)).length === 1 && (await first.loadSchedule()).length === 1, true);
    await gives('a student on the list from before courses is in the first course', () => dana.myCourses(DANA.mail), ['main']);
    await works('a student reads his own class-list entry', () => f.getDoc(raw(dana, 'roster', DANA.mail)));
    await refused('a student reads a friend\'s class-list entry (it has his ID)', () => f.getDoc(raw(dana, 'roster', YOSSI.mail)));
    await refused('a student reads the lecture times of a course', () => f.getDoc(raw(dana, 'schedules', cid)));
    const trouble = [first, noam, dana, yossi, tal, gil].flatMap((a) => a.troubles.map((t) => a.who.name + ': ' + t));
    check('the server refused nothing that a page does by itself', trouble.length === 0, trouble.slice(0, 4).join('; '));
    await w.close();
}

main().catch((e) =>
{
    results.push({ scene: scene, what: 'the run stopped', ok: false });
    console.log('  FAILED: ' + scene + ': the run stopped [' + String(e && (e.stack || e.message)).split('\n').slice(0, 3).join(' | ') + ']');
}).finally(() =>
{
    const failed = results.filter((r) => !r.ok).length;
    for (const s of [...new Set(results.map((r) => r.scene))])
    {
        const part = results.filter((r) => r.scene === s);
        console.log((part.every((r) => r.ok) ? 'ok   ' : 'FAIL ') + s + ' (' + part.filter((r) => r.ok).length + '/' + part.length + ')');
    }
    if (needEmulator > 0)
    {
        console.log('# ' + needEmulator + ' more checks ("the rules refuse...") need Google\'s emulator; GitHub runs them on every push');
    }
    console.log('# real-store checks ' + results.length + ' · pass ' + (results.length - failed) + ' · fail ' + failed);
    process.exit(failed === 0 ? 0 : 1);
});
