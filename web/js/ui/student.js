// =====================================================================
//  student.js - the student's website (phone first)
// =====================================================================
// Two pages (decision of Maor, 29 Nov 2026: "after the student successfully took the
// attendance there would be a page for him, the main class page"):
//   The lesson now: camera -> the flickering code -> registered. The class photo opens only
//     while he still has to mark himself in it, and closes by itself afterwards. Questions
//     to the lecturer (public/private, anonymous or not) and the quiz of the open lesson.
//   The course page: where he lands once he is registered, and whenever no lesson needs him:
//     his attendance in every lesson; each lesson with its recording link, AI summary,
//     transcript and questions; the assignments (homework.js): open the PDF, submit a link,
//     files or a PDF, read the AI's review of what he submitted, the grade and feedback.

import { startPage, setHero } from './page.js';
import { el, fill, toast, when, setupTabs, notify } from './dom.js';
import { STATUS } from '../core/sheet.js';
import { lessonRows, attendanceTally, landingPage, cleanRecordingUrl, takingAttendance } from '../core/course.js';
import { t } from './i18n.js';
import { AveragingScanner } from './scanner.js';
import { bindComments } from './comments.js';
import { decodePayload } from '../core/payload.js';
import { FACES, nextStep, requestedBox, photoOpen } from '../core/faces.js';
import { FaceView } from './faceview.js';
import { setupQuizPlay } from './quiz-play.js';
import { newlyOpened, openLesson, forgotten } from '../core/schedule.js';
import { setupHomework } from './homework.js';
import { canCommentNow } from '../core/sheet.js';
import { MAIN, courseOf, pickCourse, courseColor, coursesOf, joinedCourses, forgetJoined } from '../core/courses.js';
import { cleanLink, linkKind, LINK_ICONS, hasInfo } from '../core/course-info.js';
import { savedCourse, rememberCourse } from '../data/course-scope.js';
import { canAskAttendance } from '../core/requests.js';
import { cameraPath } from '../core/signin.js';
import { askBox } from './asks.js';

// ---------------------------------------------------------------------
//  CONSTANTS & FIELDS
// ---------------------------------------------------------------------

const OLD_CHOICE_MS = 5000;     // how long the previous (removed) choice stays shown, dashed
const FIRST_PAGE_MS = 2500;     // with no answer from the server by then, the course page is shown
const MAX_LESSONS = 60;         // lessons whose attendance the course page follows (a semester and more)
const ALL = '*';                // "all my courses" (course ids are letters and digits only)
const DEMO_CLASSMATES = 8;      // demo practice photo: boxes already chosen by classmates (green)
const DEMO_ANSWER_MS = 2500;    // demo practice: a box request is answered after this long (there is no lecturer)
const ZOOM_STEP = 0.5;          // one press on + or - of the scanner
/** The words of each step once the student is registered: [text key, colour, key of the "open the photo" button]. */
const STEP_LINE = Object.freeze({
    wait: ['stepWait', '', ''],
    mark: ['', '', ''],
    done: ['stepDone', 'ok', 'reopenChange'],
    asked: ['stepAsked', 'ok', 'reopenPhoto'],
    refused: ['stepRefused', 'warn', 'reopenPhoto'],
    told: ['stepTold', 'warn', 'reopenSearch']
});

const $ = (id) => document.getElementById(id);

const { store, user } = await startPage('student');
let sessions = [];
let scanner = null;
let liveWatchers = [];           // the open lesson's questions on "The lesson now"
let liveSid = null;
const myRecords = new Map();     // session id -> unsubscribe of my attendance record
const myRows = new Map();        // session id -> my attendance record (null = none)
const lessonCards = new Map();   // session id -> the lesson's card on the course page
let page = null;                 // the page shown: 'scan' (the lesson now) | 'course'
let pageChosen = false;          // the first page was chosen (when the lessons arrived)
const landed = new Set();        // lessons after whose registration this visit moved to the course page
// The lesson the scan page is about, and my state in it. viewOpen = the student opened the
// photo himself (to change his choice); acted = he did something in the photo on this visit.
const face = { sid: null, photo: null, record: null, taken: new Set(), stops: [], stopTaken: null, chosen: 0, request: null, placed: null,
    acted: false, viewOpen: false, known: false, step: '' };
let scanning = false;            // the camera is on
let noCamera = '';               // why the camera cannot be used in this lesson: 'blocked' | 'none' | '' (classmates' question, 30 Nov 2026)
let zoom = 1;                    // the scanner's zoom
const fingers = new Map();       // fingers on the scanner (pinch to zoom)
let pinchStart = null;
const seenOpen = new Set();
const seenAttendance = new Set();    // lessons whose "attendance is open" the student was told about (decision 63)
let myCourses = [];              // the courses this student is in, with their names (decision 64)
let chosen = MAIN;               // the course his home page shows (with several courses: ALL by default)
let pickedHere = false;          // he picked a course on this visit (else his home shows all of them)
let firstSessions = true;
const followQuiz = setupQuizPlay(store, user, $('quiz-play'), $('quiz-reopen'));

// He opened the QR code of a course he is not in: the lecturer is asked to add him; the course
// comes to his page only after "yes" (Maor, 30 Nov 2026)
for (const cid of joinedCourses())
{
    if (coursesOf(user).includes(cid))
    {
        forgetJoined(cid);
    }
    else if (typeof store.askToJoin === 'function')
    {
        store.askToJoin().then(() =>
        {
            forgetJoined(cid);
            toast(t('askedToJoinCourse'), 'ok');
        }, () => {});
    }
}
const pickView = new FaceView($('face-pick-view'), { mode: 'pick', onPick: askIsThisYou, onPlace: placeMyBox });

// ---------------------------------------------------------------------
//  ENTRY
// ---------------------------------------------------------------------

const showTab = setupTabs($('tabs'), (name) =>
{
    page = name;
    pageChosen = true;
    // where am I: the lesson now and the home page look different (Maor, 30 Nov 2026: "it confused me where exactly I am")
    document.body.dataset.page = name;
    $('hero-where').textContent = t(name === 'scan' ? 'whereLesson' : 'whereHome');
    if (name !== 'scan' && scanner)
    {
        stopCamera();
        setResult('', '');
    }
    drawCourseNote();
}, null);
// The first page is chosen when the lessons arrive; a server that does not answer gets the course page.
setTimeout(() =>
{
    if (!pageChosen)
    {
        showTab('course');
    }
}, FIRST_PAGE_MS);


// ---------------------------------------------------------------------
//  SCAN
// ---------------------------------------------------------------------

$('scan-start').onclick = async () =>
{
    setResult(t('scanning'), '');
    scanning = true;
    $('scanner').hidden = false;
    scanner = new AveragingScanner($('video'), onScanned, $('sees'), showGuide);
    showGuide({ rect: null, hint: 'search' });
    $('scan-read').hidden = true;
    zoom = 1;
    $('zoom-now').textContent = '1×';
    drawScan(false);
    try
    {
        await scanner.start();
        noCamera = '';
    }
    catch (e)
    {
        stopCamera();
        // "What if the phone does not give the camera?" (classmates, 30 Nov 2026): how to allow it on
        // this phone, and the way out: ask the lecturer to mark him (he also sees him as "joined")
        const none = e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError');
        noCamera = none ? 'none' : 'blocked';
        // A web page cannot open the phone's settings (browsers do not allow such a link). When the
        // browser may still ask (the question was closed, not answered "block"), the scan button asks
        // again; when the camera is blocked, the steps for this phone.
        let state = '';
        try
        {
            state = (await navigator.permissions.query({ name: 'camera' })).state;
        }
        catch (x)
        {
            state = '';
        }
        setResult(cameraHelp(none, state), 'error');
        drawScan(false);
    }
};

/**
 * What to do when the camera cannot be used, on this kind of phone.
 * @param {boolean} none - there is no camera (else the browser was not allowed it)
 * @param {string} state - the browser's answer about the camera: 'prompt' (it may ask again), 'denied', or ''
 * @returns {string} the words
 */
function cameraHelp(none, state)
{
    const kind = cameraPath(navigator.userAgent);
    if (none || kind === 'app')
    {
        return t(none ? 'camNoneHere' : 'camBlockedApp') + ' ' + t('camOrAsk');
    }
    // the way to the camera's setting, for this phone only (Maor, 30 Nov 2026: "detect if it is an
    // iPhone or an Android and show only that"); a web page cannot open the settings by itself
    const path = { iosApp: 'camPathIosApp', ios: 'camPathIos', android: 'camPathAndroid' }[kind] || 'camPathOther';
    const first = state === 'prompt' ? t('camAskAgain') : t('camBlocked');
    return (first + ' ' + t(path)).replace(/\{scan\}/g, t('startCamera')) + ' ' + t('camOrAsk');
}

/** Turns the camera off and brings the scan button back. */
function stopCamera()
{
    if (scanner)
    {
        scanner.stop();
    }
    scanning = false;
    $('scanner').hidden = true;
    drawScan(false);
}

/**
 * The "Google Lens"-style help: a box that lights up around the code and a hint.
 * @param {{rect:{x:number,y:number,w:number,h:number}|null, hint:string}} g - from the scanner
 */
function showGuide(g)
{
    const finder = $('finder');
    $('scan-guide').textContent = t('guide_' + g.hint);
    $('scan-guide').className = 'scan-guide ' + g.hint;
    $('frame').hidden = g.rect !== null;
    if (g.rect === null)
    {
        finder.hidden = true;
        return;
    }
    const pad = 0.04;                                   // a little room around the code
    finder.hidden = false;
    finder.className = 'finder ' + g.hint;
    finder.style.left = ((g.rect.x - pad) * 100) + '%';
    finder.style.top = ((g.rect.y - pad) * 100) + '%';
    finder.style.width = ((g.rect.w + 2 * pad) * 100) + '%';
    finder.style.height = ((g.rect.h + 2 * pad) * 100) + '%';
}

// Zoom for students at the back: the + / - buttons, or pinch with two fingers.

/**
 * Sets the camera zoom and shows it.
 * @param {number} f - wanted zoom factor
 */
function applyZoom(f)
{
    if (!scanner)
    {
        return;
    }
    zoom = Math.min(scanner.maxZoom(), Math.max(1, f));
    $('zoom-now').textContent = (Math.round(zoom * 10) / 10) + '×';
    scanner.setZoom(zoom);
}
$('zoom-in').onclick = () => applyZoom(zoom + ZOOM_STEP);
$('zoom-out').onclick = () => applyZoom(zoom - ZOOM_STEP);

$('scanner').addEventListener('pointerdown', (ev) =>
{
    fingers.set(ev.pointerId, ev);
    if (fingers.size === 2)
    {
        const [p1, p2] = [...fingers.values()];
        pinchStart = { d: Math.hypot(p1.clientX - p2.clientX, p1.clientY - p2.clientY), zoom: zoom };
    }
});
$('scanner').addEventListener('pointermove', (ev) =>
{
    if (!fingers.has(ev.pointerId))
    {
        return;
    }
    fingers.set(ev.pointerId, ev);
    if (fingers.size === 2 && pinchStart && pinchStart.d > 0)
    {
        const [p1, p2] = [...fingers.values()];
        const f = pinchStart.zoom * Math.hypot(p1.clientX - p2.clientX, p1.clientY - p2.clientY) / pinchStart.d;
        if (Math.abs(f - zoom) >= 0.1)
        {
            applyZoom(f);
        }
    }
});
for (const name of ['pointerup', 'pointercancel', 'pointerleave'])
{
    $('scanner').addEventListener(name, (ev) =>
    {
        fingers.delete(ev.pointerId);
        pinchStart = null;
    });
}

$('scan-stop').onclick = () =>
{
    stopCamera();
    setResult('', '');
};

/**
 * Handles a decoded QR text: the flicker QR can only be filmed live in the room,
 * so a scan = IN CLASS (decision: no location needed).
 * @param {string} text - QR content
 */
async function onScanned(text)
{
    stopCamera();
    const p = decodePayload(text);
    if (p === null)
    {
        // A QR was read, but it is not the attendance code: say which, and show what was read,
        // so a wrong QR (e.g. the site's link) is not mistaken for a broken scanner.
        const isLink = /^https?:\/\//i.test(String(text));
        setResult(isLink ? t('scanNotAttendance') : t('scanBad'), 'error');
        showRead(text);
        console.warn('scan: not an attendance code:', text);
        return;
    }
    if (navigator.vibrate)
    {
        navigator.vibrate(80);
    }
    if (store.kind === 'demo' && !sessions.some((x) => x.id === p.sessionId))
    {
        // demo mode keeps data in each browser: the lesson is open on another device, so
        // nothing can be saved there. Say so, and open a practice lesson on this device.
        await startPractice();
        setResult(t('scanReadDemo'), 'warn');
        return;
    }
    if (face.sid !== p.sessionId)
    {
        followFaces(p.sessionId);
    }
    await mark(() => store.markMe(p.sessionId, { token: p.token }));
}

/**
 * Demo only: a practice lesson in this browser with a sample class photo, so one person
 * with one phone can try the student's whole flow. A new practice lesson replaces the
 * old one, and there is no lecturer in it: a box request is answered by the demo.
 */
async function startPractice()
{
    const res = await fetch('demo/class-sample.json');
    const photo = await res.json();
    const sid = await store.demoPractice(t('demoPracticeTitle'), photo, DEMO_CLASSMATES);
    followFaces(sid);
}

if (store.kind === 'demo')
{
    $('demo-box').hidden = false;
    $('demo-practice').onclick = async () =>
    {
        setResult('', '');
        await startPractice();
    };
    $('demo-practice-end').onclick = async () =>
    {
        await store.demoEndPractice();
        setResult('', '');
    };
    $('demo-join').onclick = async () =>
    {
        const open = openLesson(sessions, Date.now());
        if (open !== null)
        {
            followFaces(open.id);
            await mark(() => store.demoJoin(open.id));
        }
    };
}

/**
 * Sends the scan and shows the answer. A scan needs a live connection (the code lives
 * about 10 seconds), so with no connection the student is told at once that he is NOT
 * registered, and what to do.
 * @param {function():Promise<string>} send - calls the store; resolves 'present'
 */
async function mark(send)
{
    try
    {
        if (!navigator.onLine)
        {
            throw new Error('offline');
        }
        await send();
        // "Registered!" until the page's own status box shows it (with the local server and
        // Firebase the record arrives a moment later); never both at once
        if (face.record === null)
        {
            setResult(t('scanOk'), 'ok');
        }
    }
    catch (e)
    {
        if (e.message === 'already')
        {
            setResult(t('scanAlready'), 'ok');      // registered before: nothing changes
            return;
        }
        if (face.record !== null)
        {
            return;                                 // registered meanwhile (added by hand): an old error must not stay on the page
        }
        if (e.message === 'offline')
        {
            setResult(t('scanOffline'), 'error');
            return;
        }
        if (e.message === 'phone-used')
        {
            // one phone, one student per lesson (the real site): this phone already
            // registered another student, so this scan was not registered
            setResult(t('scanPhoneUsed'), 'error');
            return;
        }
        // 'bad-code': the code is older than the current + previous one (5 s each), or it is
        // not a code of this lecture.
        setResult(e.message === 'bad-code' ? t('scanExpired') : t('scanBad') + ' (' + e.message + ')', 'error');
        console.warn('scan refused:', e.message);
    }
}

/**
 * Shows, small, what the scanner read (only when it was not an attendance code).
 * @param {string} text - the decoded QR text
 */
function showRead(text)
{
    const box = $('scan-read');
    box.className = 'where';
    const s = String(text);
    fill(box, el('span', { class: 'muted', dir: 'ltr', text: t('scanRead') + ' ' + (s.length > 60 ? s.slice(0, 60) + '…' : s) }));
    box.hidden = false;
}

// ---------------------------------------------------------------------
//  THE CLASS PHOTO: mark yourself
// ---------------------------------------------------------------------
// Decision (ours, 25 Nov 2026): one class photo; each student taps his own box and
// confirms. One student per box. "I can't find myself" tells the lecturer at once.
// Decision (ours, 28 Nov 2026, after trying it on a phone): the registration is final at
// the scan. The photo opens only while the student has to mark himself and closes by
// itself after he marked, asked for a box or said he is not in it; nothing holds him.

/**
 * Follows the photo and my record of one lecture.
 * @param {string} sid - session
 */
function followFaces(sid)
{
    if (face.sid === sid)
    {
        return;
    }
    stopFaces();
    face.sid = sid;
    // every answer is checked to belong to the lesson followed now (an answer of the lesson
    // that was followed before must never be taken for this one)
    face.stops.push(store.watchPhoto(sid, (p) =>
    {
        if (face.sid !== sid)
        {
            return;
        }
        const isNew = p && (!face.photo || face.photo.v !== p.v);
        face.photo = p;
        if (isNew)
        {
            pickView.setPhoto(p.image, p.boxes, p.aspect);
            watchTaken();
            face.viewOpen = false;
        }
        drawScan(isNew);
    }));
    face.stops.push(store.watchAttendance(sid, (list) =>
    {
        if (face.sid !== sid)
        {
            return;
        }
        face.record = list[0] || null;
        face.known = true;                      // the server answered: registered or not
        drawScan(false);
    }));
    face.stops.push(store.watchBoxRequests(sid, (list) =>
    {
        if (face.sid !== sid)
        {
            return;
        }
        face.request = list[0] || null;
        drawScan(false);
    }));
    drawScan(false);
}

/** Watches which faces of the current photo are taken. */
function watchTaken()
{
    if (face.stopTaken)
    {
        face.stopTaken();
    }
    const sid = face.sid;
    face.stopTaken = store.watchTakenFaces(sid, face.photo.v, (ids) =>
    {
        if (face.sid !== sid)
        {
            return;
        }
        face.taken = ids;
        drawScan(false);
    });
}

/** Stops following a lecture. */
function stopFaces()
{
    for (const stop of face.stops)
    {
        stop();
    }
    if (face.stopTaken)
    {
        face.stopTaken();
    }
    Object.assign(face, { old: null, sid: null, photo: null, record: null, taken: new Set(), stops: [], stopTaken: null, chosen: 0, request: null, placed: null,
        acted: false, viewOpen: false, known: false, step: '' });
    $('face-confirm').hidden = true;
    $('place-confirm').hidden = true;
}


/**
 * Draws the scan page: ONE status and ONE next step.
 *   not registered -> the scan button (when a lesson is open);
 *   registered     -> "You are registered", and what is left, if anything.
 * @param {boolean} newPhoto - a class photo just arrived
 */
function drawScan(newPhoto)
{
    const lesson = sessions.find((x) => x.id === face.sid) || null;
    const open = openLesson(sessions, Date.now());
    const after = lesson !== null && lesson.endedAt !== null;      // the appeal week after the lesson
    const step = lesson === null ? 'scan' : nextStep(face.record, face.photo, face.request);
    // After the lesson the student is shown only what still needs him, or what he just did.
    const registered = step !== 'scan' && (!after || step === 'mark' || step === 'refused' || face.acted);
    const practice = open !== null && open.practice === true;
    // decision 63: in an open lesson the scan waits until the lecturer opens attendance
    const taking = open !== null && (practice || takingAttendance(open));
    const waiting = !registered && open !== null && !taking;
    // attendance was taken and closed while he was not there (late, or his phone died): say so, and
    // offer the request right here instead of "attendance will open" (red-team review, 30 Nov 2026)
    const missed = waiting && store.canAsk && canAskAttendance(open, face.sid === open.id ? face.record : null);
    // the camera cannot be used while attendance is open: he asks to be marked instead
    const camAsk = !registered && taking && open !== null && !practice && noCamera !== '' && store.canAsk
        && canAskAttendance(open, face.sid === open.id ? face.record : null, true);

    // ---- not registered: scan (or nothing to do)
    const canScan = !registered && !scanning && (taking || (open === null && store.kind === 'demo'));
    $('scan-title').textContent = t(registered ? 'myStateTitle' : missed ? 'attClosedTitle' : waiting ? 'lessonOpenTitle' : 'scanTitle');
    $('scan-hint').textContent = registered ? '' : t(missed ? 'attClosedHint' : waiting ? 'lessonOpenHint' : open !== null || store.kind === 'demo' ? 'scanHint' : 'scanNoLesson');
    $('scan-hint').hidden = registered;
    $('scan-ask').hidden = !(missed || camAsk);
    $('scan-ask').dataset.sid = missed || camAsk ? open.id : '';
    $('scan-ask').textContent = t(camAsk ? 'camAsk' : 'attClosedAsk');
    $('scan-start').hidden = !canScan;
    $('scan-stop').hidden = !scanning;
    $('demo-practice-end').hidden = !practice;
    if (store.kind === 'demo')
    {
        // The lecturer's lesson may be open in another window of this browser: one press
        // registers (a computer cannot film its own screen). Otherwise: a practice lesson.
        const real = open !== null && !practice;
        $('demo-box').hidden = real && registered;
        $('demo-hint').textContent = t(real ? 'demoJoinHint' : 'demoBoxHint');
        $('demo-join').hidden = !real || registered || !taking;
        $('demo-practice').hidden = real;
    }

    // ---- registered: the status line and the next step
    $('me-state').hidden = !registered;
    const [lineKey, lineKind, reopenKey] = STEP_LINE[registered ? step : 'mark'];
    const showLine = registered && lineKey !== '' && !(after && step === 'wait');
    $('next-step').hidden = !showLine;
    if (registered)
    {
        setResult('', '');
        $('scan-read').hidden = true;
        $('me-state-title').textContent = t('stateRegistered');
        const how = face.record.status === 'manual' ? t('stateByHand') : t('ticketAt') + ' ' + when(face.record.scannedAt);
        $('me-state-sub').textContent = lesson.title + ' · ' + how;
        if (showLine)
        {
            const reason = step === 'refused' && face.request && face.request.reason ? ' (' + face.request.reason + ')' : '';
            $('next-step').textContent = t(lineKey) + reason;
            $('next-step').className = 'next-step ' + lineKind;
        }
    }

    // ---- the class photo: open while he must mark himself, or when he opened it himself
    const photoShown = registered && face.photo !== null && (step === 'mark' || face.viewOpen);
    $('face-step').hidden = !photoShown;
    $('face-open').hidden = !(registered && face.photo !== null && reopenKey !== '');
    $('face-open').textContent = t(face.viewOpen ? 'closePhoto' : (reopenKey || 'reopenPhoto'));
    $('face-after').hidden = !(after && photoShown);
    if (!$('face-after').hidden)
    {
        $('face-after').textContent = t('photoAfter').replace('{title}', lesson.title).replace('{date}', when(lesson.photoUntil));
    }
    if (photoShown)
    {
        const mine = face.record.photoV === face.photo.v && face.record.face > 0 ? face.record.face : 0;
        $('face-title').textContent = t(step === 'mark' ? 'pickTitle' : 'pickTitleAgain');
        pickView.meLabel = t('meLabel');
        pickView.setTaken(face.taken, mine);
        // a marked student can only change his box; the two "I have no box" buttons are for the others
        $('face-none').hidden = step === 'done' || step === 'told';
        drawMyRequest(step);
    }
    if (newPhoto && registered && step === 'mark')
    {
        notify(t('newPhoto'));
    }
    face.step = registered ? step : '';
    choosePage(open, step);
    drawCourseNote();
}

/**
 * The page a student sees (decision of Maor, 29 Nov 2026). At the start: "The lesson now"
 * while an open lesson still needs him (not registered, or the class photo waits for him),
 * otherwise his course page. Later, once in a lesson: the moment he is registered and the
 * lesson needs nothing more, he moves to his course page by himself.
 * @param {?object} open - the open lesson, or null
 * @param {string} step - from nextStep for the followed lesson ('scan' when not registered)
 */
function choosePage(open, step)
{
    if (open === null || face.sid !== open.id || !face.known)
    {
        return;                                 // not known yet; with no open lesson the lessons' list decides
    }
    const want = landingPage(true, step);
    if (!pageChosen)
    {
        if (want === 'course')
        {
            landed.add(open.id);
        }
        showTab(want === 'lesson' ? 'scan' : 'course');
        return;
    }
    if (want === 'course' && !landed.has(open.id))
    {
        landed.add(open.id);
        if (page === 'scan')
        {
            showRegistered(open);
        }
    }
}

/**
 * "You are registered", as a pop-up that cannot be missed (Maor, 30 Nov 2026: on the same page "it
 * is easier to miss and say, did it work?"), with one button to the student's home page.
 * @param {object} lesson - the lesson he is registered in
 */
function showRegistered(lesson)
{
    // home = the course of the lesson he scanned, even when he was on "all my courses"
    // (Maor, 30 Nov 2026: "the QR code sends you straight to the course you are scanning now")
    chooseCourse(courseOf(lesson));
    const rec = myRows.get(lesson.id) || face.record;
    const at = rec && rec.scannedAt ? when(rec.scannedAt).split(', ').pop() : when(Date.now()).split(', ').pop();
    $('reg-done-line').textContent = t('regDoneLine').replace('{title}', lesson.title).replace('{time}', at);
    const box = $('reg-done');
    if (typeof box.showModal === 'function' && !box.open)
    {
        box.showModal();
    }
    else
    {
        goHome();
    }
}

/**
 * "I was there, mark me" from the lesson-now page: opens the lesson's card on the home page,
 * with its request box open.
 */
$('scan-ask').onclick = () =>
{
    const sid = $('scan-ask').dataset.sid;
    showTab('course');
    const card = lessonCards.get(sid);
    if (!card)
    {
        return;
    }
    card.node.open = true;
    card.node.scrollIntoView({ behavior: 'smooth', block: 'start' });
    let tries = 0;
    const press = setInterval(() =>
    {
        const go = card.node.querySelector('.ask-open');
        tries++;
        if (go || tries > 20)
        {
            clearInterval(press);
            if (go)
            {
                go.click();             // the note box opens, its field in focus
                const area = card.node.querySelector('.ask-box textarea');
                if (area && noCamera !== '' && area.value === '')
                {
                    area.value = t('camAskNote');       // he may change it
                }
            }
        }
    }, 100);
};

/**
 * Moves the page by itself (a lesson started, attendance opened), unless the student is typing:
 * then the message and the dot on the tab are enough (red-team review, 30 Nov 2026: the page
 * jumped away from a GitHub link being typed).
 * @param {string} tab - where the page goes
 */
function moveTo(tab)
{
    const f = document.activeElement;
    const typing = f && (f.tagName === 'TEXTAREA' || (f.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'file'].includes(f.type)))
        && String(f.value || '').trim() !== '';
    if (typing)
    {
        $('lesson-dot').hidden = tab !== 'scan';
        return;
    }
    showTab(tab);
}

/** From the pop-up to the home page (the course page), at its top. */
function goHome()
{
    const box = $('reg-done');
    if (box.open)
    {
        box.close();
    }
    showTab('course');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}
$('reg-done-go').onclick = goHome;
$('courses-menu-btn').onclick = () => $('courses-sheet').showModal();
$('courses-sheet-close').onclick = () => $('courses-sheet').close();
$('courses-sheet').addEventListener('click', (e) =>
{
    if (e.target === $('courses-sheet'))
    {
        $('courses-sheet').close();         // a tap outside the menu closes it
    }
});
$('reg-done').addEventListener('close', () =>
{
    if (page === 'scan')
    {
        showTab('course');              // closed with Esc: the same way home
    }
});

/** On the course page: one line and one button when the class photo waits for this student. */
function drawCourseNote()
{
    const waiting = face.step === 'mark' || face.step === 'refused';
    $('course-photo-note').hidden = !(waiting && page === 'course');
    $('lesson-dot').hidden = !(waiting && page !== 'scan');
}

$('course-photo-go').onclick = () =>
{
    showTab('scan');
    $('face-step').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

/** Done in the photo (marked, asked for a box, or not in it): back to the course page. */
function doneInPhoto()
{
    if (page === 'scan')
    {
        showTab('course');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

$('face-open').onclick = () =>
{
    face.viewOpen = !face.viewOpen;
    $('face-confirm').hidden = true;
    drawScan(false);
    if (face.viewOpen)
    {
        $('face-step').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
};

/**
 * Shows my own requested box on the photo, and its state under it.
 * @param {string} step - from nextStep
 */
function drawMyRequest(step)
{
    const r = face.request && face.photo && face.request.v === face.photo.v ? face.request : null;
    $('face-place').hidden = step === 'asked' || step === 'done';
    const old = face.old && face.old.until > Date.now() ? [Object.assign({ state: 'old', label: t('prevChoice') }, face.old.box)] : [];
    if (face.placed)
    {
        pickView.setExtra([Object.assign({ state: 'mine' }, face.placed)]);
    }
    else if (old.length > 0)
    {
        pickView.setExtra(old);
    }
    else if (r && r.status !== 'ok')
    {
        pickView.setExtra([Object.assign({ state: r.status }, r.box)]);
    }
    else
    {
        pickView.setExtra([]);
    }
    if (!pickView.placing)
    {
        $('place-status').textContent = step === 'asked' ? t('reqPending') : '';
    }
}

$('face-place').onclick = () =>
{
    $('face-confirm').hidden = true;
    pickView.select(0);
    pickView.setPlacing(true);
    $('place-status').textContent = t('placeHint');
};

/**
 * "No box on me": the student tapped where he sits; show the box and ask to send it.
 * @param {number} px - tap x (fraction)
 * @param {number} py - tap y (fraction)
 */
function placeMyBox(px, py)
{
    face.placed = requestedBox(pickView.boxes, px, py, face.photo.aspect);
    pickView.setPlacing(false);
    $('place-confirm').hidden = false;
    drawScan(false);
}

$('place-cancel').onclick = () =>
{
    face.placed = null;
    $('place-confirm').hidden = true;
    drawScan(false);
};

$('place-send').onclick = async () =>
{
    if (!face.placed || !face.photo)
    {
        return;
    }
    const sid = face.sid;
    try
    {
        await store.requestBox(sid, face.photo.v, face.placed);
        // the request waits for the lecturer; the student does not: the photo closes
        face.acted = true;
        face.viewOpen = false;
        doneInPhoto();
        const lesson = sessions.find((x) => x.id === sid);
        if (store.kind === 'demo' && lesson && lesson.practice)
        {
            // a practice lesson has no lecturer: the demo answers, so the flow can be seen to its end
            setTimeout(async () =>
            {
                await store.demoApproveRequest(sid);
                toast(t('demoApproved'), 'ok');
            }, DEMO_ANSWER_MS);
        }
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'warn');
    }
    face.placed = null;
    $('place-confirm').hidden = true;
    drawScan(false);
};

/**
 * A face was tapped: show it big and ask "is this you?".
 * @param {number} id - box id
 */
function askIsThisYou(id)
{
    face.chosen = id;
    pickView.select(id);
    $('face-change-note').hidden = !(pickView.mine > 0);
    const crop = pickView.crop(id, 280);
    fill($('face-crop'), crop);
    $('face-confirm').hidden = false;
    $('face-confirm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

$('face-no').onclick = () =>
{
    face.chosen = 0;
    pickView.select(0);
    $('face-confirm').hidden = true;
};

$('face-yes').onclick = () => choose(face.chosen);
$('face-none').onclick = () => choose(FACES.NOT_FOUND);

/**
 * Sends my choice.
 * @param {number} id - box id or FACES.NOT_FOUND
 */
async function choose(id)
{
    if (!face.photo || (id === 0))
    {
        return;
    }
    $('face-yes').disabled = true;
    const before = pickView.mine;
    try
    {
        await store.chooseFace(face.sid, face.photo.v, id);
        face.acted = true;
        face.viewOpen = false;                  // done: the photo closes by itself
        $('face-confirm').hidden = true;
        pickView.select(0);
        const oldBox = before > 0 && before !== id ? pickView.boxes.find((b) => b.id === before) : null;
        if (oldBox)
        {
            // when the photo is opened again, the old choice is shown for a few seconds (dashed)
            face.old = { box: oldBox, until: Date.now() + OLD_CHOICE_MS };
            toast(t('changed'), 'ok');
            setTimeout(() => drawScan(false), OLD_CHOICE_MS + 50);
        }
        else
        {
            // the page moves home by itself: say first that it worked (red-team review, 30 Nov 2026)
            toast(t(id > 0 ? 'markedInPhoto' : 'notInPhotoSent'), 'ok');
        }
        drawScan(false);
        doneInPhoto();
        if (navigator.vibrate)
        {
            navigator.vibrate(id > 0 ? [60, 40, 60] : 200);
        }
    }
    catch (e)
    {
        toast(e.message === 'taken' ? t('boxTaken') : t('error') + ': ' + e.message, 'warn');
        $('face-confirm').hidden = true;
        pickView.select(0);
    }
    finally
    {
        $('face-yes').disabled = false;
    }
}

/**
 * Shows the scan result.
 * @param {string} text - message
 * @param {string} kind - '', 'ok', 'warn', 'error'
 */
function setResult(text, kind)
{
    const box = $('scan-result');
    box.textContent = text;
    box.className = 'scan-result ' + kind;
}

// ---------------------------------------------------------------------
//  THE LESSON NOW: questions to the lecturer, and the quiz
// ---------------------------------------------------------------------

// The first of a lesson's three checkpoints (Maor, 30 Nov 2026): the student opened the open lesson
// on his phone, by the join code on the screen or straight from the site. Once per lesson; a failure
// (no connection, or the rules for it not published yet) is quiet and is tried again with the next
// change of the lessons: registering with the attendance code counts as joining anyway.
const joinedHere = new Set();

/**
 * Tells the lecturer's list that this student is in the open lesson.
 * @param {?object} open - the open lesson, or null
 */
function joinOpen(open)
{
    if (open === null || joinedHere.has(open.id) || typeof store.joinLesson !== 'function')
    {
        return;
    }
    joinedHere.add(open.id);
    store.joinLesson(open.id).catch(() => joinedHere.delete(open.id));
}

/**
 * Shows the open lesson's questions on "The lesson now" (nothing when no lesson is open).
 * @param {?string} sid - the open lesson, or null
 */
function bindLive(sid)
{
    if (sid !== liveSid)
    {
        for (const stop of liveWatchers)
        {
            stop();
        }
        liveWatchers = [];
        liveSid = sid;
        if (sid !== null)
        {
            liveWatchers.push(bindComments(store, user, sid, {
                feed: $('comment-feed'), input: $('comment-text'), send: $('comment-send'),
                visibility: $('comment-visibility'), anonymous: $('comment-anon')
            }));
        }
    }
    $('live-card').hidden = sid === null;
    const s = sessions.find((x) => x.id === sid);
    $('live-title').textContent = t('liveTitle') + (s ? ' · ' + s.title : '');
    lockComments(s, { input: $('comment-text'), send: $('comment-send'), visibility: $('comment-visibility'), anon: $('comment-anon'), later: $('comments-later') });
}

/**
 * Closes a comment box while the lecturer asked for "comments only after the lesson" (the
 * comments already written stay visible), and opens it when the lesson ends.
 * @param {?object} s - the lesson
 * @param {{input:Element, send:Element, visibility:Element, anon:Element, later:Element}} box - its controls
 */
function lockComments(s, box)
{
    const open = !s || canCommentNow(s);
    box.later.hidden = open;
    for (const k of ['input', 'send', 'visibility', 'anon'])
    {
        box[k].disabled = !open;
    }
}

// ---------------------------------------------------------------------
//  THE COURSE PAGE: my attendance, the lessons, the assignments
// ---------------------------------------------------------------------

/** Follows my attendance record in every lesson of the course (not the demo's practice lessons). */
function watchAllAttendance()
{
    const keep = new Set(sessions.filter((s) => s.practice !== true).slice(0, MAX_LESSONS).map((s) => s.id));
    for (const [id, stop] of myRecords)
    {
        if (!keep.has(id))
        {
            stop();
            myRecords.delete(id);
            myRows.delete(id);
        }
    }
    for (const id of keep)
    {
        if (!myRecords.has(id))
        {
            myRecords.set(id, store.watchAttendance(id, (list) =>
            {
                const before = myRows.has(id) ? myRows.get(id) : undefined;      // undefined: the first answer
                const now = list[0] || null;
                myRows.set(id, now);
                if (before !== undefined)
                {
                    announceMark(id, before, now);
                }
                drawCourse();
            }));
        }
    }
    drawCourse();
}

/**
 * Tells the student when the lecturer changed his attendance in a lesson (decision 68): marked
 * him present by hand (also a yes to his request), or took his registration off. His own scan
 * is not announced: the page already says "You are registered".
 * @param {string} sid - the lesson
 * @param {?object} before - his record before
 * @param {?object} now - his record now
 */
function announceMark(sid, before, now)
{
    const counts = (r) => Boolean(r && (r.status === STATUS.PRESENT || r.status === STATUS.MANUAL));
    if (counts(before) === counts(now) || (counts(now) && now.status !== STATUS.MANUAL))
    {
        return;
    }
    const lesson = sessions.find((s) => s.id === sid);
    notify(t(counts(now) ? 'markedByLecturer' : 'unmarkedByLecturer').replace('{title}', lesson ? lesson.title : ''));
}

/** Draws the course page: the numbers on top, then a card for every lesson, newest first. */
function drawCourse()
{
    drawMyCourseCards();
    const rows = lessonRows(sessions.filter(inView), myRows, Date.now());
    const tally = attendanceTally(rows);
    $('tile-att-v').textContent = tally.counted > 0 ? tally.came + '/' + tally.counted : '–';
    $('tile-lessons-n').textContent = rows.length;
    drawTicket(tally);
    for (const [id, c] of lessonCards)
    {
        if (!rows.some((r) => r.id === id))
        {
            stopCard(c);
            lessonCards.delete(id);
        }
    }
    const list = $('lesson-list');
    if (rows.length === 0)
    {
        fill(list, el('p', { class: 'att-empty', text: t('noLessonsYet') }));
        return;
    }
    const empty = list.querySelector('.att-empty');
    if (empty)
    {
        empty.remove();
    }
    rows.forEach((r, i) =>
    {
        let c = lessonCards.get(r.id);
        if (!c)
        {
            c = lessonCard(r.id);
            lessonCards.set(r.id, c);
        }
        drawLessonHead(c, r);
        if (c.node.open)
        {
            drawLessonInfo(c);
        }
        if (list.children[i] !== c.node)
        {
            list.insertBefore(c.node, list.children[i] || null);   // kept, with what is open in it
        }
    });
    while (list.children.length > rows.length)
    {
        list.lastElementChild.remove();
    }
}

/**
 * The card of one lesson: its line (name, date, my attendance) opens it; inside: the
 * recording, the summary, the transcript and the questions, read only when opened.
 * @param {string} sid - the lesson
 * @returns {object} the card's parts
 */
function lessonCard(sid)
{
    const head = el('summary', { class: 'lesson-head' });
    const info = el('div', { class: 'lesson-info' });
    const trText = el('div', { class: 'comment transcript-text' });
    const tr = el('details', { class: 'lesson-more' }, [el('summary', { text: t('transcriptOnly') }), trText]);
    const box = {
        feed: el('div', { class: 'feed' }),
        later: el('p', { class: 'hint', hidden: true, text: t('commentsLater') }),
        input: el('input', { type: 'text', placeholder: t('writeComment'), 'aria-label': t('writeComment') }),
        visibility: el('select', { class: 'grow', 'aria-label': t('whoSees') }, [
            el('option', { value: 'public', text: t('public') }), el('option', { value: 'private', text: t('private') })]),
        anon: el('input', { type: 'checkbox' }),
        send: el('button', { type: 'button', text: t('send') })
    };
    const questions = el('details', { class: 'lesson-more' }, [
        el('summary', { text: t('lessonQuestions') }),
        box.feed, box.later, box.input,
        el('div', { class: 'row' }, [box.visibility, el('label', { class: 'check' }, [box.anon, ' ', el('span', { text: t('anonymousHow') })]), box.send])
    ]);
    // "I was here, mark me" (decision 65): for a lesson he is not registered in
    const ask = askBox({
        label: t('askNoteLabel'), open: '🙋 ' + t('askAttOpen'), again: t('askAgain'), placeholder: t('askAttPlaceholder'),
        waiting: t('askAttWaiting'), no: t('askAttNo'), ok: () => t('askAttOk'),
        send: (note) => store.askAttendance(sid, note)
    });
    const node = el('details', { class: 'card lesson', 'data-sid': sid }, [head, el('div', { class: 'lesson-body' }, [ask.node, info, tr, questions])]);
    const c = { sid: sid, node: node, head: head, info: info, tr: tr, trText: trText, questions: questions, box: box, stopTr: null, stopQ: null, headKey: '',
        ask: ask, myAsk: null, stopAsk: null };
    node.addEventListener('toggle', () =>
    {
        if (node.open)
        {
            drawLessonInfo(c);
            if (store.canAsk && c.stopAsk === null)
            {
                c.stopAsk = store.watchMyAsk(sid, (r) =>
                {
                    c.myAsk = r;
                    drawAsk(c);
                });
            }
        }
        else if (c.stopAsk !== null)
        {
            c.stopAsk();
            c.stopAsk = null;
        }
    });
    tr.addEventListener('toggle', () =>
    {
        if (tr.open && c.stopTr === null)
        {
            c.stopTr = store.watchTranscript(sid, (pieces) =>
            {
                trText.textContent = pieces.length > 0 ? pieces.map((p) => p.text).join('\n') : t('noTranscript');
            });
        }
        else if (!tr.open && c.stopTr !== null)
        {
            c.stopTr();
            c.stopTr = null;
        }
    });
    questions.addEventListener('toggle', () =>
    {
        if (questions.open && c.stopQ === null)
        {
            c.stopQ = bindComments(store, user, sid, { feed: box.feed, input: box.input, send: box.send, visibility: box.visibility, anonymous: box.anon });
        }
        else if (!questions.open && c.stopQ !== null)
        {
            c.stopQ();
            c.stopQ = null;
        }
        lockComments(sessions.find((x) => x.id === sid), box);
    });
    return c;
}

/**
 * Stops what a lesson's card was reading.
 * @param {object} c - the card
 */
function stopCard(c)
{
    if (c.stopAsk)
    {
        c.stopAsk();
    }
    if (c.stopTr)
    {
        c.stopTr();
    }
    if (c.stopQ)
    {
        c.stopQ();
    }
}

/** The badge of my attendance in a lesson: [class, text key]. */
const ATTENDED = Object.freeze({
    now: ['open', 'lessonNowBadge'],
    present: ['present', 'inClass'],
    manual: ['manual', 'manual'],
    pending: ['pending', 'attPending'],
    absent: ['over', 'absent'],
    unknown: ['', 'attUnknown']
});

/**
 * The line of a lesson's card: its name and date, what it has (recording, summary), and
 * whether I was there.
 * @param {object} c - the card
 * @param {object} r - the lesson's row (lessonRows)
 */
function drawLessonHead(c, r)
{
    const s = sessions.find((x) => x.id === r.id);
    const course = s ? courseLabel(s) : '';
    const key = JSON.stringify([r, course]);
    if (key === c.headKey)
    {
        return;
    }
    c.headKey = key;
    const [cls, text] = ATTENDED[r.state];
    fill(c.head,
        el('span', { class: 'lesson-name grow' }, [el('b', { text: r.title }), el('small', { text: when(r.startedAt) })]),
        el('span', { class: 'lesson-chips' }, [
            course ? el('span', { class: 'chip course-tag', text: course }) : null,
            r.recording ? el('span', { class: 'chip', text: '▶ ' + t('chipRecording') }) : null,
            r.summary ? el('span', { class: 'chip', text: t('chipSummary') }) : null
        ]),
        el('span', { class: 'badge ' + cls, text: t(text) }));
}

/**
 * The inside of an opened lesson: the recording link and the summary (they change when the
 * lecturer adds them, so they are drawn again with the lessons).
 * @param {object} c - the card
 */
function drawLessonInfo(c)
{
    const s = sessions.find((x) => x.id === c.sid);
    if (!s)
    {
        return;
    }
    const url = cleanRecordingUrl(s.recordingUrl);
    const live = openLesson(sessions, Date.now());
    fill(c.info,
        live && live.id === s.id ? el('p', { class: 'banner' }, [
            el('span', { class: 'grow', text: t('lessonOpenNow') }),
            el('button', { class: 'small', type: 'button', text: t('toLessonNow'), onclick: () => showTab('scan') })
        ]) : null,
        el('h3', { text: t('recordingTitle') }),
        url ? el('p', {}, [el('a', { class: 'btn secondary rec-open', href: url, target: '_blank', rel: 'noopener noreferrer', text: '▶ ' + t('openRecording') })])
            : el('p', { class: 'muted', text: t('noRecording') }),
        el('h3', { text: t('summary') }),
        el('div', { class: 'comment' }, [el('p', { class: s.summary ? 'summary-text' : 'muted', dir: 'auto', text: s.summary || t('noSummary') })]));
    lockComments(s, c.box);
    drawAsk(c);
}

/**
 * The "I was here" box of a lesson's card: offered while I am not registered in it and cannot
 * scan into it now; after asking, where my request stands.
 * @param {object} c - the card
 */
function drawAsk(c)
{
    const s = sessions.find((x) => x.id === c.sid);
    const openNow = openLesson(sessions, Date.now());
    c.ask.draw(c.myAsk, Boolean(store.canAsk && s && canAskAttendance(s, myRows.get(c.sid) || null,
        noCamera !== '' && openNow !== null && openNow.id === c.sid)));
}

/**
 * The card under the course band: today's status, and a ring of how many lessons I came to
 * (an open lesson I have not scanned yet is not counted as missed).
 * @param {{came:number, counted:number}} tally - from attendanceTally
 */
function drawTicket(tally)
{
    $('me-count').textContent = tally.counted > 0 ? tally.came + '/' + tally.counted : '–';
    $('me-ring').style.setProperty('--p', tally.counted > 0 ? String(Math.round(tally.came * 100 / tally.counted)) : '0');
    const open = openLesson(sessions, Date.now());
    const mine = open ? myRows.get(open.id) : null;
    let state = 'none';
    if (open && mine)
    {
        state = mine.pending ? 'pending' : 'in';
    }
    else if (open)
    {
        state = 'out';
    }
    $('me-ticket').dataset.state = state;
    // what was checked, in one line (decision 60): the anti-cheat, visible to the student too
    $('me-trust').hidden = state !== 'in';
    if (state === 'in')
    {
        $('me-trust').textContent = t(mine.status === 'manual' ? 'trustByHand' : store.kind === 'demo' ? 'trustDemo' : 'trustScan');
    }
    // the lesson page says whether I am registered now; the ticket is my attendance so far
    $('me-title').textContent = t({ in: 'ticketNone', pending: 'ticketPending', out: 'ticketOut', none: 'ticketNone' }[state]);
    $('me-sub').textContent = tally.counted > 0 ? t('ticketRing').replace('{a}', tally.came).replace('{b}', tally.counted) : t('ticketEmpty');
}

// the three boxes on top of the course page: my attendance, the lessons, the assignments to do
{
    const go = (id) => $(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('tile-att').onclick = () => go('lessons-title');
    $('tile-lessons').onclick = () => go('lessons-title');
    $('tile-tasks').onclick = () => go('tasks-title');
    const countTasks = () =>
    {
        $('tile-tasks-n').textContent = $('assignment-list').querySelectorAll('.hw-card[data-todo="1"]').length;
    };
    new MutationObserver(countTasks).observe($('assignment-list'), { childList: true, subtree: true, attributes: true, attributeFilter: ['data-todo'] });
    countTasks();
}

// ---------------------------------------------------------------------
//  MY COURSES (decision 64): a student in several courses of the site picks one with a chip;
//  his course page shows that course's lessons and assignments. "The lesson now" is the open
//  lesson of any of his courses.
// ---------------------------------------------------------------------

/**
 * Is a lesson or an assignment in the course the course page shows?
 * @param {object} item - a lesson or an assignment
 * @returns {boolean} true when it is shown
 */
function inView(item)
{
    return myCourses.length < 2 || chosen === ALL || courseOf(item) === chosen;
}

/**
 * On "all my courses", the name of a lesson's or an assignment's course (shown on its card).
 * @param {object} item - a lesson or an assignment
 * @returns {string} the course's name, or '' when one course is shown
 */
function courseLabel(item)
{
    if (myCourses.length < 2 || chosen !== ALL)
    {
        return '';
    }
    const c = myCourses.find((x) => x.id === courseOf(item));
    return (c && c.name) || t(courseOf(item) === MAIN ? 'courseDefault' : 'courseUnnamed');
}

/**
 * Shows one of my courses on the course page.
 * @param {string} cid - the course
 */
function chooseCourse(cid)
{
    if (cid === chosen || (cid !== ALL && !myCourses.some((c) => c.id === cid)))
    {
        return;
    }
    chosen = cid;
    pickedHere = true;
    if (cid !== ALL)
    {
        rememberCourse(cid);
    }
    drawCourses();
    drawCourse();
    homework.redraw();
}

/** The chips of my courses (when there are several) and the chosen course's name on top. */
function drawCourses()
{
    const box = $('course-chips');
    box.hidden = myCourses.length < 1;
    box.setAttribute('aria-label', t('courseChipsLabel'));
    // the first chip is "all my courses": his home page collects every course (Maor, 30 Nov 2026: a student in
    // two courses was sent to the first one, "instead of a home page that collects all their courses")
    const chips = [{ id: ALL, name: t('courseAll') }].concat(myCourses);
    // a menu, not a row of chips (Maor, 30 Nov 2026: the "all courses" button was in an unclear place):
    // "home, all my courses" on top, and each course below it, in its colour
    fill(box, ...chips.map((c) => el('button', {
        type: 'button', class: 'course-chip' + (c.id === ALL ? ' home' : ' sub') + (c.id === chosen ? ' on' : ''),
        style: c.id === ALL ? '' : '--cc:' + courseColor(c.id), 'aria-pressed': String(c.id === chosen),
        text: c.name || t(c.id === MAIN ? 'courseDefault' : 'courseUnnamed'), onclick: () => chooseCourse(c.id)
    })));
    // the same menu slides up from the bottom bar: a tap opens that course's home
    $('courses-menu-btn').hidden = myCourses.length < 1;
    fill($('courses-sheet-list'), ...chips.map((c) => el('button', {
        type: 'button', class: 'course-chip' + (c.id === ALL ? ' home' : ' sub') + (c.id === chosen ? ' on' : ''),
        style: c.id === ALL ? '' : '--cc:' + courseColor(c.id), 'aria-pressed': String(c.id === chosen),
        text: c.name || t(c.id === MAIN ? 'courseDefault' : 'courseUnnamed'),
        onclick: () =>
        {
            $('courses-sheet').close();
            chooseCourse(c.id);
            showTab('course');
            window.scrollTo({ top: 0 });
        }
    })));
    const mine = myCourses.find((c) => c.id === chosen);
    $('course-name').textContent = chosen === ALL && myCourses.length > 0 ? t('courseAllTitle') : (mine && mine.name) || t('courseDefault');
    // the band in the course's colour, as on the lecturer's page; "all my courses" keeps the site's green
    document.documentElement.style.setProperty('--course-base', courseColor(chosen === ALL && myCourses.length > 0 ? MAIN : chosen));
    watchInfo();
}

/**
 * "All my courses" as a home page (Maor, 30 Nov 2026): a card per course, in its colour, with a lesson
 * that is on now, its lessons and his attendance in it; a tap opens that course. Shown only on "all my
 * courses" when he is in two courses or more.
 */
function drawMyCourseCards()
{
    const box = $('my-course-cards');
    const show = myCourses.length > 0 && chosen === ALL;
    box.hidden = !show;
    if (!show)
    {
        return;
    }
    const now = Date.now();
    const line = (icon, text, cls) => el('span', { class: 'cc-line' + (cls ? ' ' + cls : '') }, [el('span', { 'aria-hidden': 'true', text: icon }), el('span', { text: text })]);
    fill(box, ...myCourses.map((c) =>
    {
        const mine = sessions.filter((s) => courseOf(s) === c.id);
        const rows = lessonRows(mine, myRows, now);
        const tally = attendanceTally(rows);
        const live = openLesson(mine, now);
        const name = c.name || t(c.id === MAIN ? 'courseDefault' : 'courseUnnamed');
        return el('button', {
            type: 'button', class: 'course-card', style: '--cc:' + courseColor(c.id), 'aria-label': t('myCourseOpen') + ': ' + name,
            onclick: () =>
            {
                chooseCourse(c.id);
                $('course-name').focus({ preventScroll: true });
                window.scrollTo({ top: 0 });
            }
        }, [
            el('span', { class: 'cc-band' }, [el('span', { class: 'cc-name', dir: 'auto', text: name })]),
            el('span', { class: 'cc-body' }, [
                live ? line('🔴', t('myCourseLive') + (live.title ? ': ' + live.title : ''), 'cc-live') : null,
                line('📚', t('myCourseLessons').replace('{n}', rows.length)),
                line('✅', tally.counted > 0 ? t('myCourseAtt').replace('{came}', tally.came).replace('{all}', tally.counted) : t('myCourseNoAtt')),
                el('span', { class: 'cc-go', text: t('myCourseGo') + ' ›' })
            ])
        ]);
    }));
}

// ---------------------------------------------------------------------
//  THE COURSE'S LINKS AND SYLLABUS (decision 92)
// ---------------------------------------------------------------------
// The lecturer's links (the Zoom recordings, the WhatsApp group, his e-mail...) and the syllabus, on the
// page of one course ("all my courses" shows none: each course has its own).
let infoStop = null;
let infoCourse = null;

/** Follows the links and syllabus of the course in view. */
function watchInfo()
{
    const cid = chosen === ALL ? (myCourses.length === 1 ? myCourses[0].id : null) : chosen;
    if (cid === infoCourse)
    {
        return;
    }
    if (infoStop !== null)
    {
        infoStop();
        infoStop = null;
    }
    infoCourse = cid;
    $('course-info').hidden = true;
    if (cid !== null && typeof store.watchCourseInfo === 'function')
    {
        infoStop = store.watchCourseInfo(cid, drawInfo);
    }
}

/**
 * Shows the course's links and syllabus. Every link is checked again here (only https, mailto: and tel:
 * are opened), whatever is kept.
 * @param {{links:object[], syllabusUrl:string, syllabusText:string}} info - the kept information
 */
function drawInfo(info)
{
    const links = (info.links || []).map((l) => ({ label: String(l.label || ''), url: cleanLink(l.url) })).filter((l) => l.url !== null);
    const syl = info.syllabusUrl ? cleanLink(info.syllabusUrl) : null;
    const text = String(info.syllabusText || '');
    $('course-info').hidden = !hasInfo({ links: links, syllabusUrl: syl, syllabusText: text });
    fill($('info-links'), ...links.map((l) =>
    {
        const kind = linkKind(l.url);
        const web = /^https?:/.test(l.url);
        return el('a', Object.assign({ class: 'info-link', href: l.url }, web ? { target: '_blank', rel: 'noopener noreferrer' } : {}), [
            el('span', { 'aria-hidden': 'true', text: LINK_ICONS[kind] }), ' ' + (l.label || t('linkKind_' + kind))]);
    }));
    $('syllabus-box').hidden = syl === null && text === '';
    $('syllabus-link-line').hidden = syl === null;
    if (syl !== null)
    {
        $('syllabus-link').href = syl;
    }
    $('syllabus-more').hidden = text === '';
    $('syllabus-text').textContent = text;
}

const homework = setupHomework(store, user, $('assignment-list'), { shows: (a) => inView(a), label: (a) => courseLabel(a) });
store.watchCourses((list) =>
{
    myCourses = list;
    const open = openLesson(sessions, Date.now());
    if (list.length > 0)
    {
        // his home page first, even with one course (Maor, 30 Nov 2026: "even with one course he needs to see
        // the home page"), unless he picked a course on this visit
        chosen = pickedHere && (chosen === ALL || list.some((c) => c.id === chosen)) ? chosen : ALL;
    }
    else
    {
        chosen = pickCourse(list, savedCourse(), open ? courseOf(open) : '');
    }
    drawCourses();
    drawCourse();
    homework.redraw();
});

// ---------------------------------------------------------------------
//  ASSIGNMENTS (see homework.js: open the PDF, submit, the AI's review)
// ---------------------------------------------------------------------

// (set up with "my courses" above: the assignment list shows the chosen course only)

// ---------------------------------------------------------------------
//  START
// ---------------------------------------------------------------------
// The lessons are watched LAST, when every part of the page above exists. The demo store
// calls back at once, inside this call; watching earlier ran the first drawing before the
// rest of this file was ready, and the page then waited for the next change to show itself.

store.watchSessions((list) =>
{
    sessions = list;
    for (const id of newlyOpened(seenOpen, list))
    {
        seenOpen.add(id);
        if (!firstSessions)
        {
            const started = list.find((x) => x.id === id);
            if (!started.practice)
            {
                notify(t('lectureStarted') + ' ' + (started.title || ''));   // from our first SRS
                moveTo('scan');                 // a new lesson: the scan is on "The lesson now"
            }
            stopFaces();
        }
    }
    firstSessions = false;
    // the open lesson: the newest one that was not ended (a second lesson on the same day is
    // a new lesson with its own registration), and not one that was forgotten open for hours
    const open = openLesson(list, Date.now());
    if (open !== null && takingAttendance(open) && !seenAttendance.has(open.id))
    {
        seenAttendance.add(open.id);
        const mine = myRows.get(open.id);
        if (!mine)
        {
            notify(t('attNowOpen'));            // decision 63: the scan is open now
            moveTo('scan');
        }
    }
    followQuiz(open ? open.id : null);       // a quiz of the open lecture pops up by itself
    bindLive(open ? open.id : null);
    joinOpen(open);                          // ① joined: on the lecturer's list from now
    setHero(open ? open.title : null, open ? when(open.startedAt) + ' · ' + t('heroLive') : '');
    watchAllAttendance();
    if (!pageChosen && open === null)
    {
        showTab('course');                  // no lesson needs the student now: his course page
    }
    // The photo step follows the open lesson, or the last lesson whose photo is still kept
    // for appeals: a student who registered and could not mark himself can still do it.
    // (a lesson that was forgotten open for hours is not followed: nobody can scan into it,
    // and showing "you are registered" for it would hide that no lesson is open now)
    const shown = (x) => !forgotten(x, Date.now()) && photoOpen(x, Date.now());
    const followed = list.find((x) => x.id === face.sid);
    if (face.sid !== null && (!followed || !shown(followed)))
    {
        stopFaces();                    // that lesson's photo is gone
    }
    const target = open || list.find(shown) || null;
    if (target && face.sid !== target.id && (face.sid === null || open))
    {
        followFaces(target.id);         // a new lesson (also on the same day) starts clean
    }
    else
    {
        drawScan(false);                // the lesson may have just ended
    }
});
