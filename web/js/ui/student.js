// =====================================================================
//  student.js - the student's website (phone first)
// =====================================================================
// Scan: camera -> the flickering code -> registered. From that moment the student is
// done and may close the site: the page says so in one line. The class photo opens only
// while he still has to mark himself in it, and closes by itself afterwards.
// Lecture: comments (public/private, anonymous or not), polls & quizzes, summary
// and transcript, also for past lectures.
// Assignments (homework.js): open the PDF, let the AI check the work before
// submitting, submit a GitHub link and/or text files, see the grade and feedback.

import { startPage, setHero } from './page.js';
import { el, fill, toast, when, setupTabs, notify } from './dom.js';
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

// ---------------------------------------------------------------------
//  CONSTANTS & FIELDS
// ---------------------------------------------------------------------

const OLD_CHOICE_MS = 5000;     // how long the previous (removed) choice stays shown, dashed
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
let lectureWatchers = [];
const myRecords = new Map();     // session id -> unsubscribe
// The lesson the scan page is about, and my state in it. viewOpen = the student opened the
// photo himself (to change his choice); acted = he did something in the photo on this visit.
const face = { sid: null, photo: null, record: null, taken: new Set(), stops: [], stopTaken: null, chosen: 0, request: null, placed: null,
    acted: false, viewOpen: false };
let scanning = false;            // the camera is on
let zoom = 1;                    // the scanner's zoom
const fingers = new Map();       // fingers on the scanner (pinch to zoom)
let pinchStart = null;
const seenOpen = new Set();
let firstSessions = true;
const followQuiz = setupQuizPlay(store, user, $('quiz-play'), $('quiz-reopen'));
const pickView = new FaceView($('face-pick-view'), { mode: 'pick', onPick: askIsThisYou, onPlace: placeMyBox });

// ---------------------------------------------------------------------
//  ENTRY
// ---------------------------------------------------------------------

setupTabs($('tabs'), (name) =>
{
    if (name !== 'scan' && scanner)
    {
        scanner.stop();
        $('scanner').hidden = true;
    }
});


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
    }
    catch (e)
    {
        stopCamera();
        setResult(t('cameraDenied'), 'error');
    }
};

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
    face.stops.push(store.watchPhoto(sid, (p) =>
    {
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
        face.record = list[0] || null;
        drawScan(false);
    }));
    face.stops.push(store.watchBoxRequests(sid, (list) =>
    {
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
    face.stopTaken = store.watchTakenFaces(face.sid, face.photo.v, (ids) =>
    {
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
        acted: false, viewOpen: false });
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

    // ---- not registered: scan (or nothing to do)
    const canScan = !registered && !scanning && (open !== null || store.kind === 'demo');
    $('scan-title').textContent = t(registered ? 'myStateTitle' : 'scanTitle');
    $('scan-hint').textContent = registered ? '' : t(open !== null || store.kind === 'demo' ? 'scanHint' : 'scanNoLesson');
    $('scan-hint').hidden = registered;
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
        $('demo-join').hidden = !real || registered;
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
        drawScan(false);
        $('tab-scan').scrollIntoView({ behavior: 'smooth', block: 'start' });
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

/** Shows my attendance in the recent lectures (with "waiting to send"). */
function watchMyAttendance()
{
    const recent = sessions.slice(0, 5);
    const keep = new Set(recent.map((s) => s.id));
    for (const [id, stop] of myRecords)
    {
        if (!keep.has(id))
        {
            stop();
            myRecords.delete(id);
        }
    }
    const rows = new Map();
    const draw = () =>
    {
        const items = [];
        for (const s of recent)
        {
            const r = rows.get(s.id);
            let badge = el('span', { class: 'muted', text: s.endedAt === null ? '●' : t('absent') });
            if (r)
            {
                const label = { present: t('inClass'), manual: t('manual') }[r.status];
                badge = el('span', { class: 'badge ' + (r.pending ? 'pending' : r.status), text: r.pending ? '⏳ ' + label : label });
            }
            items.push(el('li', {}, [el('span', { class: 'grow', text: s.title }), el('span', { class: 'muted', text: when(s.startedAt) }), badge]));
        }
        fill($('my-attendance'), ...items);
        $('my-attendance-title').hidden = items.length === 0;
        drawTicket(recent, rows);
    };
    for (const s of recent)
    {
        if (!myRecords.has(s.id))
        {
            myRecords.set(s.id, store.watchAttendance(s.id, (list) =>
            {
                rows.set(s.id, list[0]);
                draw();
            }));
        }
    }
    draw();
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
//  LECTURE (comments, polls, summary)
// ---------------------------------------------------------------------

/** Fills the lecture picker (open lecture first). */
function fillSessionPicker()
{
    const pick = $('session-pick');
    const chosen = pick.value;
    fill(pick, el('option', { value: '', text: '—' }), ...sessions.map((s) =>
        el('option', { value: s.id, text: (s.endedAt === null ? '● ' : '') + s.title + ' · ' + when(s.startedAt) })));
    if (chosen)
    {
        pick.value = chosen;
    }
    else if (openLesson(sessions, Date.now()) !== null)
    {
        pick.value = openLesson(sessions, Date.now()).id;
        openLecture(pick.value);
    }
    const s = sessions.find((x) => x.id === pick.value);
    if (s)
    {
        showSummary(s.summary);
    }
    lockComments();                     // the lecturer may have switched live comments on or off
    const live = openLesson(sessions, Date.now());
    setHero(live ? live.title : null, live ? when(live.startedAt) + ' · ' + t('heroLive') : '');
}

$('session-pick').onchange = () => openLecture($('session-pick').value);

/**
 * Shows one lecture's comments, polls, summary and transcript.
 * @param {string} sid - session id
 */
function openLecture(sid)
{
    for (const stop of lectureWatchers)
    {
        stop();
    }
    lectureWatchers = [];
    $('lecture-body').hidden = sid === '';
    if (sid === '')
    {
        return;
    }
    lectureWatchers.push(bindComments(store, user, sid, {
        feed: $('comment-feed'), input: $('comment-text'), send: $('comment-send'),
        visibility: $('comment-visibility'), anonymous: $('comment-anon')
    }));
    lectureWatchers.push(store.watchTranscript(sid, (pieces) =>
    {
        $('transcript-box').textContent = pieces.map((p) => p.text).join('\n');
    }));
    const s = sessions.find((x) => x.id === sid);
    showSummary(s ? s.summary : null);
    lockComments();
}

/**
 * Closes the comment box while the lecturer asked for "comments only after the lesson"
 * (the comments already written stay visible), and opens it when the lesson ends.
 */
function lockComments()
{
    const s = sessions.find((x) => x.id === $('session-pick').value);
    const open = !s || canCommentNow(s);
    $('comments-later').hidden = open;
    for (const id of ['comment-text', 'comment-send', 'comment-visibility', 'comment-anon'])
    {
        $(id).disabled = !open;
    }
}

/**
 * Shows the summary of the chosen lecture.
 * @param {string|null} summary - text
 */
function showSummary(summary)
{
    fill($('summary-box'), el('p', { class: summary ? '' : 'muted', text: summary || t('noSummary') }));
}

// ---------------------------------------------------------------------
//  ASSIGNMENTS (see homework.js: open the PDF, AI check before submitting, submit)
// ---------------------------------------------------------------------

setupHomework(store, user, $('assignment-list'));

/**
 * The card under the course band: today's status and a ring of how many of
 * the recent lectures I attended (an open lecture I have not scanned yet is
 * not counted as missed).
 * @param {object[]} recent - recent sessions, newest first
 * @param {Map<string, object>} rows - my attendance record per session id
 */
function drawTicket(recent, rows)
{
    const counted = recent.filter((s) => s.endedAt !== null || rows.get(s.id));
    const came = counted.filter((s) => rows.get(s.id)).length;
    $('me-count').textContent = counted.length > 0 ? came + '/' + counted.length : '–';
    $('me-ring').style.setProperty('--p', counted.length > 0 ? String(Math.round(came * 100 / counted.length)) : '0');
    const open = openLesson(recent, Date.now());
    const mine = open ? rows.get(open.id) : null;
    const ticket = $('me-ticket');
    let state = 'none';
    if (open && mine)
    {
        state = mine.pending ? 'pending' : 'in';
    }
    else if (open)
    {
        state = 'out';
    }
    ticket.dataset.state = state;
    // The card below says whether I am registered now; the ticket is my attendance so far.
    $('me-title').textContent = t({ in: 'ticketNone', pending: 'ticketPending', out: 'ticketOut', none: 'ticketNone' }[state]);
    $('me-sub').textContent = counted.length > 0 ? t('ticketRing').replace('{a}', came).replace('{b}', counted.length) : t('ticketEmpty');
}

// the three small boxes on the lecture tab: questions, quiz, assignments
{
    const countKids = (id, out, selector) =>
    {
        const box = $(id);
        const update = () =>
        {
            $(out).textContent = box.querySelectorAll(selector).length;
        };
        new MutationObserver(update).observe(box, { childList: true });
        update();
    };
    countKids('comment-feed', 'tile-q-n', ':scope > *');
    countKids('assignment-list', 'tile-tasks-n', ':scope > .hw-card');
    const quizBtn = $('quiz-reopen');
    const quizState = () =>
    {
        $('tile-quiz-v').textContent = quizBtn.hidden ? '—' : t('quizOpenNow');
    };
    new MutationObserver(quizState).observe(quizBtn, { attributes: true, attributeFilter: ['hidden'] });
    quizState();
    $('tile-questions').onclick = () => $('comment-text').focus();
    $('tile-quiz').onclick = () =>
    {
        if (!quizBtn.hidden)
        {
            quizBtn.click();
        }
    };
    $('tile-tasks').onclick = () => document.querySelector('[data-tab="assignments"]').click();
}

// ---------------------------------------------------------------------
//  START
// ---------------------------------------------------------------------
// The lessons are watched LAST, when every part of the page above exists. The demo store
// calls back at once, inside this call; watching earlier ran the first drawing before the
// rest of this file was ready, and the page then waited for the next change to show itself.

store.watchSessions((list) =>
{
    sessions = list;
    fillSessionPicker();
    watchMyAttendance();
    for (const id of newlyOpened(seenOpen, list))
    {
        seenOpen.add(id);
        if (!firstSessions)
        {
            const started = list.find((x) => x.id === id);
            if (!started.practice)
            {
                notify(t('lectureStarted') + ' ' + (started.title || ''));   // from our first SRS
            }
            // a page left open since the last lesson moves to the new one, so a comment
            // written now belongs to today's lesson
            $('session-pick').value = id;
            openLecture(id);
            stopFaces();
        }
    }
    firstSessions = false;
    // the open lesson: the newest one that was not ended (a second lesson on the same day is
    // a new lesson with its own registration), and not one that was forgotten open for hours
    const open = openLesson(list, Date.now());
    followQuiz(open ? open.id : null);       // a quiz of the open lecture pops up by itself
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
