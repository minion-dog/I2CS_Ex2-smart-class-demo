// =====================================================================
//  lecturer.js - the lecturer's website
// =====================================================================
// Tabs: the lesson (the code, who registered, the class photo, a question for the class,
// comments, the recorded lesson: transcript + summary + the lecturer's report),
// attendance sheet, class list, assignments.
// One lesson is open at a time. Every screen has one clear next step: the page was
// reviewed on 28 Nov 2026 as a lecturer who is not used to phones would use it.
// The page only talks to the data layer (store) - never to Firebase
// directly - so the same page runs on real Firebase and in demo mode.

import { startPage, setHero } from './page.js';
import { el, fill, toast, when, setupTabs, download, ask, choose, notify } from './dom.js';
import { t, lang } from './i18n.js';
import { NoisyQrDisplay } from './qr-display.js';
import { greyLook, offerStrongCode } from '../core/noisyqr.js';
import { drawQr } from './join.js';
import { modeSuffix } from '../data/store.js';
import { rememberCourse } from '../data/course-scope.js';
import { MAIN, courseColor } from '../core/courses.js';
import { lessonNotes, courseNotes, waitingFirst, withPersonalDue, suggestedDue } from '../core/requests.js';
import { bindComments } from './comments.js';
import { LectureRecorder, transcribeRecording, downloadRecording } from './recorder.js';
import { clock } from '../core/transcript.js';
import { REACTIONS, tally } from '../core/reactions.js';
import { lessonTimeline, busiestStretch, timelineLines } from '../core/timeline.js';
import { encodePayload, newToken, CODE } from '../core/payload.js';
import { buildAttendanceSheet, lowAttendance, attendanceChange, LOW, STATUS, CHECK } from '../core/sheet.js';
import { parseCsv, rosterFromRows, importPlan, mergeImport } from '../core/classlist.js';
import { cleanEmail, rosterEntry } from '../core/staff.js';
import { writeXlsx, readXlsx } from '../core/xlsx.js';
import { initAi, aiReady, chat } from '../ai/ai.js';
import { summaryPrompt, lessonQuestions, plainText } from '../ai/prompts.js';
import { findFaces, checkRequest } from '../ai/facefind.js';
import { FaceView } from './faceview.js';
import { setupQuizHost } from './quiz-host.js';
import { setupLessonReport } from './lesson-report.js';
import { cleanSlots, dueSlot, openLesson, lessonsToEnd, askIfSame } from '../core/schedule.js';
import { exportEverything, exportComments, once } from './export.js';
import { FACES, claimsOf, photoStats, compareWithScans, storedSize, keptCount, registered, keepPhotoUntil, photosToForget } from '../core/faces.js';
import { HW, dueMs, dueFromInputs, dueInputs, lateBy, span, timeLeft, titleFromFile, bytesToBase64, notSubmitted } from '../core/assignments.js';
import { openPdf, openSubmissionPdf, openAssignmentFile } from './pdf-open.js';
import { UPDATES, assignmentNotes, assignmentFiles, fileProblem } from '../core/assignment-updates.js';
import { noteItem, sizeWords } from './asg-view.js';
import { cleanCourseName, cleanRecordingUrl, takingAttendance, joinTimes } from '../core/course.js';
import { INFO } from '../core/course-info.js';

// ---------------------------------------------------------------------
//  CONSTANTS & FIELDS
// ---------------------------------------------------------------------


const $ = (id) => document.getElementById(id);

/** A PDF with less text than this is probably a scan (the AI check then has only the title). */
const MIN_SHEET_CHARS = 40;
/** The time of day a new deadline starts with. */
const DEFAULT_DUE_TIME = '23:59';
/** Soft avatar colours, picked by the name so a student keeps one colour. */
const AVATAR_TINTS = ['#fde2d6', '#ddf0ea', '#e6e3fb', '#fff0c7', '#dcebfb', '#f7dce6'];

const { store, user } = await startPage('lecturer');
let sessions = [];
let roster = [];
let current = null;          // the session shown in the live view
let stopWatchers = [];       // unsubscribe functions of the live view
let rotateTimer = null;
let countdownTimer = null;
let recorder = null;
let attendanceNow = [];
let joinsNow = [];             // who opened the lesson on the screen on his phone: {email, name, at}
// Lessons this browser tab started or answered "the same lesson?" for. Kept for the tab's life
// (sessionStorage): switching the language reloads the page, and the question came back with
// "end it" as its main button (red-team review, 30 Nov 2026).
const SAME_KEY = 'smartclass-same';
const askedSame = new Set(readSame());
let startedHere = null;      // the lesson this page started itself (no question about it)
let photo = null;            // the saved class photo of the current session {v, image, boxes, aspect}
let draft = null;            // the photo being checked {image, aspect, newVersion}
let requests = [];           // students' "no box on me" requests
const aiChecks = new Map();  // request key -> 'checking' | Gemini's answer
const forgetting = new Set(); // lessons whose old photo is being deleted right now
const ending = new Set();     // lessons this page is ending right now (declared here: the first list of lessons arrives early)
const editView = new FaceView($('face-edit-view'), { mode: 'edit', onChange: (b) => { $('face-count').textContent = b.length; } });
const watchView = new FaceView($('face-watch-view'), { mode: 'watch', onBox: showBoxInfo });
const watchQuizzes = setupQuizHost(store, () => current,
    () => (current !== null && sumId === current.id ? $('transcript-box').textContent : '') || (current && current.summary) || '',
    // the class size comes from the class list in the database (Maor, 30 Nov 2026): a timed question ends
    // by itself only when the whole class answered, otherwise at its time or by the lecturer's button, so
    // a student who comes in late is never cut off (red-team review, 30 Nov 2026: with the number of the
    // registered, a poll before attendance closed on every phone after the first answer)
    () => (current !== null ? classSize() : 0),
    { blocks: $('quiz-blocks'), title: $('quiz-name'), add: $('quiz-add'), save: $('quiz-save'), now: $('quiz-now'), ai: $('quiz-ai'),
        topic: $('quiz-topic'), list: $('quiz-list'), stage: $('quiz-stage'), presets: $('quiz-presets') });
// The recorded lesson: transcript file, the numbers, and the lecturer's own report (ui/lesson-report.js).
const lessonReport = setupLessonReport(store, () => sumLesson(), () => sessions, {
    upload: $('tr-upload'), sample: $('tr-sample'), status: $('rec-status'), make: $('make-coach'),
    talk: $('talk-box'), minutes: $('talk-minutes'), wpm: $('talk-wpm'), fillers: $('talk-fillers'), repeats: $('talk-repeats'),
    tips: $('talk-tips'), card: $('coach-card'), box: $('coach-box'), trendBox: $('coach-trend-box'), trend: $('coach-trend'),
    asked: () => timelineLines(askedRows())
});
// Demo mode has no real class: a made-up recorded lesson, sample students and a sample photo,
// so one person can see every part of the page work.
const DEMO = store.kind === 'demo';
const DEMO_MARK_MS = 2500;   // demo: the sample students mark themselves this long after a photo is shown
$('tr-sample').hidden = !DEMO;
$('demo-class').hidden = !DEMO;
$('demo-photo').hidden = !DEMO;
const qr = new NoisyQrDisplay($('qr'), globalThis.qrcode);
const GENTLE_KEY = 'smartclass-gentle';     // '1' = this lecturer chose the gentle flicker
// The real site keeps a list of lecturers that a lecturer changes on this page. (The card
// is missing in a page that the browser kept from before it existed.)
const STAFF_ON = store.kind === 'firebase' && $('staff-card') !== null;
// ---------------------------------------------------------------------
//  THE COURSE (decision 64: a lecturer may teach several courses)
// ---------------------------------------------------------------------
// The page works in one course at a time: its lessons, assignments, class list and timetable.
// The bar on top says which course, and changes it; a change opens the page again in that
// course, so nothing on the page can still belong to the one before.
const COURSE_NEW = 'smartclass-course-new';     // a course was just made: say what comes next
const IN_COURSE = 'smartclass-in-course';       // this browser tab is inside this course's page (decision 86)
let courseCount = 1;                            // how many courses the lecturer has
$('course-bar').hidden = !store.canCourses;
// the band in the course's own colour (Maor, 30 Nov 2026): a lecturer of several courses sees at once which one this is
document.documentElement.style.setProperty('--course-base', courseColor(store.course));
store.watchCourses((list) =>
{
    if (!list.some((c) => c.id === store.course))
    {
        rememberCourse(MAIN);                   // a course this account does not have (another account's choice)
        location.reload();
        return;
    }
    const pick = $('course-pick');
    fill(pick, ...list.map((c) => el('option', { value: c.id, text: c.name || t(c.id === MAIN ? 'courseFirst' : 'courseUnnamed') })));
    pick.value = store.course;
    courseCount = list.length;
    drawHomeView();
});
$('course-pick').onchange = async () =>
{
    const to = $('course-pick').value;
    if (to === store.course)
    {
        return;
    }
    if (current !== null && current.endedAt === null && !await ask(t('courseSwitchLive'), t('courseSwitchYes'), t('cancel')))
    {
        $('course-pick').value = store.course;
        return;
    }
    rememberCourse(to);
    remember(IN_COURSE, to);                    // the page opens inside the course it was asked for
    location.reload();
};

// ---------------------------------------------------------------------
//  MY COURSES (decision 86, Maor, 30 Nov 2026: "the home page should contain all the courses; each
//  course opens its lessons and lectures, and then the page we see now")
// ---------------------------------------------------------------------
// With two courses or more the home tab starts with a card per course; a card opens that course's
// page (the page we had: what waits, a new lesson, the lesson cards) and "← All courses" comes back.
// This browser tab remembers which course's page it is in (sessionStorage; IN_COURSE is declared
// with the course bar, which tells how many courses there are).

/**
 * Keeps a value for this browser tab (nothing happens where storage is blocked).
 * @param {string} key - the name
 * @param {?string} value - the value (null removes it)
 */
function remember(key, value)
{
    try
    {
        if (value === null)
        {
            sessionStorage.removeItem(key);
        }
        else
        {
            sessionStorage.setItem(key, value);
        }
    }
    catch (e)
    {
        // private mode: the cards come first every time
    }
}

/** The home tab: the course cards, or the page of the course this tab is in. */
function drawHomeView()
{
    let inside = false;
    try
    {
        inside = sessionStorage.getItem(IN_COURSE) === store.course;
    }
    catch (e)
    {
        inside = true;
    }
    const several = store.canCourses && courseCount > 1;
    const cards = several && !inside;
    $('courses-home').hidden = !cards;
    $('no-session').hidden = cards;
    $('back-courses-line').hidden = !several || cards;
}

/**
 * Opens a course's page from its card: this page's course at once, another one by opening the page in it.
 * @param {string} id - the course
 */
function enterCourse(id)
{
    remember(IN_COURSE, id);
    if (id === store.course)
    {
        drawHomeView();
        window.scrollTo(0, 0);
        return;
    }
    $('course-pick').value = id;
    $('course-pick').onchange();                // asks first while a lesson is live, then opens the page there
}

$('back-courses').onclick = () =>
{
    remember(IN_COURSE, null);
    drawHomeView();
    $('courses-title').focus({ preventScroll: true });
};

/**
 * Draws one card per course: its name in its colour, and what matters in it.
 * @param {object[]} cards - core/overview.js courseCards
 */
function drawCourseCards(cards)
{
    lastCards = cards;
    followCardLessons(cards);
    const seen = seenTimes();
    const chip = (cls, icon, text) => el('span', { class: 'note-chip lit ' + cls }, [el('span', { 'aria-hidden': 'true', text: icon }), ' ' + text]);
    const line = (icon, text, cls) => el('span', { class: 'cc-line' + (cls ? ' ' + cls : '') }, [el('span', { 'aria-hidden': 'true', text: icon }), el('span', { text: text })]);
    fill($('course-cards'), ...cards.map((c) =>
    {
        // what waits in the course (Maor, 30 Nov 2026): requests first, then new questions and notes
        const n = courseNotes((c.recent || []).map((id) => Object.assign({ comments: [], asks: [] }, cardData.get(id), { seenAt: seen[id] || 0 })));
        const notes = el('span', { class: 'cc-notes' }, [
            n.waiting > 0 ? chip('ask', '🙋', t('feedWaiting').replace('{n}', n.waiting)) : null,
            n.newQuestions > 0 ? chip('q', '💬', t('ccNewQuestions').replace('{n}', n.newQuestions)) : null,
            n.newNotes > 0 ? chip('pn', '📝', t('ccNewNotes').replace('{n}', n.newNotes)) : null
        ]);
        return el('button', {
        type: 'button', class: 'course-card' + (c.id === store.course ? ' here' : '') + (n.waiting > 0 ? ' needs' : ''), style: '--cc:' + c.color,
        'aria-label': t('ovOpen') + ': ' + (c.name || t(c.id === MAIN ? 'courseFirst' : 'courseUnnamed')),
        onclick: () => enterCourse(c.id)
    }, [
        el('span', { class: 'cc-band' }, [
            el('span', { class: 'cc-name', dir: 'auto', text: c.name || t(c.id === MAIN ? 'courseFirst' : 'courseUnnamed') }),
            c.id === store.course ? el('span', { class: 'cc-here', text: t('ovHere') }) : null
        ]),
        el('span', { class: 'cc-body' }, [
            n.waiting + n.newQuestions + n.newNotes > 0 ? notes : null,
            c.live ? line('🔴', t('ovLive') + (c.live.title ? ': ' + c.live.title : ''), 'cc-live') : null,
            line('👥', t('ovStudents').replace('{n}', c.students)),
            line('📚', c.lessons > 0 ? t(c.lessons === 1 ? 'ovLessonsOne' : 'ovLessons').replace('{n}', c.lessons).replace('{date}', when(c.lastAt).split(', ')[0]) : t('ovNoLessons')),
            c.attendance !== null ? line('✅', t('ovAttendance').replace('{p}', c.attendance)) : null,
            line('📝', c.openTasks > 0 ? t(c.openTasks === 1 ? 'ovTasksOne' : 'ovTasks').replace('{n}', c.openTasks) : t('ovNoTasks'))
        ])
    ]);
    }));
}

let lastCards = null;                         // the course cards drawn last
const cardData = new Map();                   // lesson id -> {comments, asks, stops}: the cards' newest lessons
let cardsDrawing = false;

/**
 * Follows the requests and questions of every course's newest lessons (its card's notes), and stops
 * following the lessons that are no longer among them.
 * @param {object[]} cards - core/overview.js courseCards
 */
function followCardLessons(cards)
{
    const want = new Set(cards.flatMap((c) => c.recent || []));
    for (const [id, d] of cardData)
    {
        if (!want.has(id))
        {
            d.stops.forEach((stop) => stop());
            cardData.delete(id);
        }
    }
    for (const id of want)
    {
        if (cardData.has(id))
        {
            continue;
        }
        const d = { comments: [], asks: [], stops: [] };
        cardData.set(id, d);
        d.stops.push(store.watchComments(id, (list) =>
        {
            d.comments = list;
            drawCardsSoon();
        }));
        if (typeof store.watchAsks === 'function')
        {
            d.stops.push(store.watchAsks(id, (list) =>
            {
                d.asks = list;
                drawCardsSoon();
            }));
        }
    }
}

/** Draws the course cards again once, after the changes that arrive together. */
function drawCardsSoon()
{
    if (cardsDrawing || lastCards === null)
    {
        return;
    }
    cardsDrawing = true;
    Promise.resolve().then(() =>
    {
        cardsDrawing = false;
        drawCourseCards(lastCards);
    });
}

if (store.canCourses && typeof store.watchOverview === 'function')
{
    store.watchOverview(drawCourseCards);
}
$('course-new').onclick = () =>
{
    $('course-new-box').hidden = false;
    $('course-new').hidden = true;
    $('course-new-name').focus();
};
$('course-new-cancel').onclick = () =>
{
    $('course-new-box').hidden = true;
    $('course-new').hidden = false;
};
$('course-new-box').onsubmit = async (e) =>
{
    e.preventDefault();
    const name = cleanCourseName($('course-new-name').value);
    if (name === '')
    {
        toast(t('courseNeedName'), 'error');
        $('course-new-name').focus();
        return;
    }
    // the page moves to the new course: a live lesson of this one stays open, so say it first, as a
    // switch of course does (red-team review, 30 Nov 2026)
    if (current !== null && current.endedAt === null && !await ask(t('courseSwitchLive'), t('courseSwitchYes'), t('cancel')))
    {
        return;
    }
    $('course-new-make').disabled = true;
    try
    {
        const made = await store.createCourse(name);
        rememberCourse(made);
        remember(IN_COURSE, made);              // a new course opens on its own page
        sessionStorage.setItem(COURSE_NEW, '1');
        location.reload();
    }
    catch (err)
    {
        toast(t('error') + ': ' + err.message, 'error');
        $('course-new-make').disabled = false;
    }
};

// ---------------------------------------------------------------------
//  ENTRY
// ---------------------------------------------------------------------

const showTab = setupTabs($('tabs'), (name) =>
{
    document.body.dataset.tab = name;       // the band's lesson buttons belong to the lesson tab only
    if (name === 'summary')
    {
        drawSummaryTab();
    }
    if (name === 'sheet')
    {
        renderSheet();
    }
    if (name === 'roster')
    {
        renderRoster();
        renderLecturers();
    }
});
if (sessionStorage.getItem(COURSE_NEW) === '1')
{
    sessionStorage.removeItem(COURSE_NEW);
    toast(t('courseCreated'));
    $('tabs').querySelector('[data-tab="roster"]').click();     // a new course starts with its class list
}
$('session-title').value = defaultTitle();
// The built-in key: no settings for the lecturer. Where the AI is not connected yet
// (the public demo), the recording card says so instead of failing on a click.
initAi(store).catch(() => false).then((ready) =>
{
    $('ai-off').hidden = ready;
});
roster = await store.listRoster();

// ------------------------------------------------ timetable (our first SRS)
let slots = cleanSlots(await store.loadSchedule());
drawSchedule();
setInterval(autoStart, 30 * 1000);

/** Opens the lecture by itself when its time comes (this page must be open). */
async function autoStart()
{
    const slot = dueSlot(slots, sessions, new Date());
    if (slot === null || current !== null && current.endedAt === null)
    {
        return;
    }
    const title = slot.title || defaultTitle();
    const id = await store.createSession(title);
    openLive({ id: id, title: title, endedAt: null, startedAt: Date.now() });
    toast('🗓 ' + t('autoStarted'));
}

/** The timetable editor: one row per weekly lecture. */
function drawSchedule()
{
    fill($('schedule-rows'), ...slots.map((s) => scheduleRow(s)));
}

/**
 * One timetable row.
 * @param {{day:number, start:string, end:string, title:string}} s - slot
 * @returns {Element} row
 */
function scheduleRow(s)
{
    const days = t('days').split(',');
    const row = el('div', { class: 'row wrap sched-row' }, [
        el('select', { class: 'sd' }, days.map((d, i) => el('option', { value: String(i), selected: i === s.day, text: d }))),
        el('input', { type: 'time', class: 'ss', value: s.start }),
        el('input', { type: 'time', class: 'se', value: s.end }),
        el('input', { type: 'text', class: 'st grow', value: s.title, placeholder: t('sessionTitle') }),
        el('button', { type: 'button', class: 'secondary small', text: t('remove'), onclick: () => row.remove() })
    ]);
    return row;
}

$('schedule-add').onclick = () => $('schedule-rows').append(scheduleRow({ day: new Date().getDay(), start: '10:00', end: '12:00', title: '' }));
$('schedule-save').onclick = async () =>
{
    slots = cleanSlots([...document.querySelectorAll('.sched-row')].map((r) => ({
        day: r.querySelector('.sd').value, start: r.querySelector('.ss').value, end: r.querySelector('.se').value, title: r.querySelector('.st').value
    })));
    await store.saveSchedule(slots);
    drawSchedule();
    toast('✓ ' + t('scheduleSaved'));
};


/**
 * Two lessons are never open together, and a lesson nobody ended does not stay open for
 * days: this page ends an older open lesson and a lesson open for too long (core/schedule.js).
 * @param {object[]} list - all lessons
 */
async function endLeftOpen(list)
{
    for (const s of lessonsToEnd(list, Date.now()))
    {
        if (ending.has(s.id))
        {
            continue;
        }
        ending.add(s.id);
        try
        {
            await endLesson(s);
            toast(t('autoEnded').replace('{title}', s.title));
        }
        catch (e)
        {
            console.warn('lesson not ended yet:', e.message);
        }
        ending.delete(s.id);
    }
}

/**
 * Ends a lesson: scanning closes. Decision (ours, 28 Nov 2026): the class photo stays for
 * the appeal time (a student who could not mark himself, "I was here") and is then deleted
 * with "who marked which box"; only the numbers stay (core/faces.js).
 * @param {object} s - the lesson (the one on the screen, or one that was left open)
 * @returns {Promise<{endedAt:number, photoUntil:?number, headcount:?object}>} what was saved
 */
async function endLesson(s)
{
    const now = Date.now();
    const onScreen = current !== null && current.id === s.id;
    let p = photo;
    let list = attendanceNow;
    if (!onScreen)
    {
        const [old, all] = await Promise.all([photoOnce(s.id), store.loadAttendance([s.id])]);
        p = old;
        list = Object.values(all[s.id] || {});
    }
    const kept = p !== null ? keptCount(p, list, now) : null;
    const until = p !== null ? keepPhotoUntil(now) : null;
    await store.endSession(s.id, kept, until);
    return { endedAt: now, photoUntil: until, headcount: kept };
}

// ---------------------------------------------------------------------
//  LIVE LECTURE
// ---------------------------------------------------------------------

$('start-session').onclick = () => startLesson($('session-title').value.trim() || defaultTitle());

/**
 * Starts a new lesson and shows it. A lesson that is still open is ended first.
 * @param {string} title - the lesson's name
 */
async function startLesson(title)
{
    $('start-session').disabled = true;
    try
    {
        for (const s of sessions.filter((x) => x.endedAt === null))
        {
            await endLesson(s);
        }
        const id = await store.createSession(title);     // no location: attendance is the live scan
        startedHere = id;
        rememberSame(id);
        openLive({ id: id, title: title, endedAt: null, startedAt: Date.now() });
        showTab('live');
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    $('start-session').disabled = false;
}

$('end-session').onclick = async () =>
{
    if (current === null || current.endedAt !== null)
    {
        return;
    }
    const lesson = current;
    if (!await ask(t('endAsk').replace('{title}', lesson.title), t('endSession'), t('cancel'))
        || current === null || current.id !== lesson.id || current.endedAt !== null)
    {
        return;                         // "no", or meanwhile the screen moved to another lesson or this one ended
    }
    if (recorder)
    {
        recorder.stop();
        recorder = null;
    }
    $('end-session').disabled = true;
    try
    {
        const saved = await endLesson(current);
        current = Object.assign({}, current, { endedAt: saved.endedAt, photoUntil: saved.photoUntil }, saved.headcount ? { headcount: saved.headcount } : {});
        showEnded();
        showKept();
        toast(t('lessonEndedToast'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    $('end-session').disabled = false;
};

/** The lesson on the screen has ended: no code, no scanning; the rest stays to read and to finish. */
function showEnded()
{
    stopQr();
    showHeroFor(current);
    $('still-open').hidden = true;
    draft = null;
    $('face-edit').hidden = true;
    $('face-live').hidden = photo === null;
    $('face-status').textContent = '';
    drawPhotoButton();
}

/**
 * The top band of a lesson: its name, when, and the buttons that fit (an open lesson:
 * the big code and "End"; an ended lesson: back to the list).
 * @param {object} s - lesson
 */
function showHeroFor(s)
{
    const isOpen = s.endedAt === null;
    setHero(s.title, when(s.startedAt) + ' · ' + t(isOpen ? 'heroLive' : 'lessonEnded'));
    $('hero-actions').hidden = false;
    $('end-session').hidden = !isOpen;
    $('fullscreen').hidden = !isOpen;
    $('close-view').hidden = isOpen;
    $('qr-wrap').closest('.qr-card').hidden = !isOpen;
    $('live').classList.toggle('ended', !isOpen);
    drawProjector();
    $('demo-class').hidden = !(DEMO && isOpen);
}

$('close-view').onclick = () =>
{
    closeLive();
    $('session-title').value = defaultTitle();
    showTab('home');
};
// the live tab with no lesson on it: the way home, where a lesson starts
$('no-lesson-home').onclick = () =>
{
    showTab('home');
    $('session-title').focus();
};
// the home page during a lesson: one button to it
$('home-live-go').onclick = () =>
{
    const live = openLesson(sessions, Date.now());
    if (live !== null && (current === null || current.id !== live.id))
    {
        openLive(live);
    }
    showTab('live');
};

// Projector mode (Maor, 30 Nov 2026, from the red-team review: a student's private note showed on the board
// with her name). On by default; while a lesson is live it hides the private notes, the requests (they hold
// personal notes) and the e-mail on top, and messages about a request leave out the name.
const PROJECTOR_KEY = 'smartclass-projector';      // '0' = this lecturer turned it off on this device
let projector = true;
try
{
    projector = localStorage.getItem(PROJECTOR_KEY) !== '0';
}
catch (e)
{
    // private mode: on, as by default
}

/** Projector mode on the page: only while the lesson on the screen is live. */
function drawProjector()
{
    const live = current !== null && current.endedAt === null;
    document.body.classList.toggle('projector', projector && live);
    $('projector-btn').hidden = !live;
    $('projector-btn').setAttribute('aria-pressed', String(projector));
    $('projector-lock').textContent = projector ? '🔒' : '🔓';
    $('projector-text').textContent = t(projector ? 'projectorOn' : 'projectorOff');
    $('projector-btn').title = t('projectorWhat');     // what it hides, on hover
}

$('projector-btn').onclick = () =>
{
    projector = !projector;
    try
    {
        localStorage.setItem(PROJECTOR_KEY, projector ? '1' : '0');
    }
    catch (e)
    {
        // kept for this page only
    }
    drawProjector();
};

/**
 * A request's message: with the student's name, or without it while the board may show the page.
 * @param {string} text - the message with the name
 * @returns {string} what is shown
 */
function onBoard(text)
{
    return document.body.classList.contains('projector') ? t('projectorToast') : text;
}

/** The class photo opens from the head of "who registered" (the shortcuts card is gone, 30 Nov 2026). */
$('act-photo').onclick = openPhoto;

/**
 * The code on the whole screen, for the projector; "Back", a click anywhere or Esc brings the
 * page back. The browser's own full screen is used where it exists, so the address bar
 * does not take room from the code; the page's own layer is under it either way.
 */
function toggleBigCode()
{
    const wrap = $('qr-wrap');
    const big = !wrap.classList.contains('full');
    wrap.classList.toggle('full', big);
    if (big && wrap.requestFullscreen)
    {
        wrap.requestFullscreen().catch(() => {});
    }
    if (!big && document.fullscreenElement)
    {
        document.exitFullscreen().catch(() => {});
    }
}
$('fullscreen').onclick = toggleBigCode;
$('qr-wrap').onclick = toggleBigCode;
$('qr-back').addEventListener('click', (e) =>
{
    e.stopPropagation();        // the code's own click would toggle it twice
    if ($('qr-wrap').classList.contains('full'))
    {
        toggleBigCode();
    }
});
// ------------------------------------------------- the lesson's code: join, then attendance (decision 63)
// From the start the board shows a plain QR with the site's address: any phone camera opens the
// site, and the student is in the lesson (questions, quizzes) without being registered. Attendance
// is a step the lecturer takes when he chooses, usually at the end of the lesson ("Take
// attendance"): the class photo first (it can be skipped), then the flickering code, which the
// site's scanner reads, until "Close attendance". So whoever leaves early is not in the photo and
// never sees the code.
let attendanceStep = false;     // the photo pop-up was opened by "Take attendance": saving it shows the code
let joinDrawn = '';             // the address drawn in the join code

/**
 * The address the join code holds: the site's sign-in page in this mode (the local server
 * gives the address that phones on its Wi-Fi reach).
 * @returns {Promise<string>} the address
 */
async function joinAddress()
{
    if (store.kind === 'lan')
    {
        try
        {
            return (await (await fetch('/api/info')).json()).urls.phones;
        }
        catch (e)
        {
            // the server did not say: the address of this page is the best guess
        }
    }
    // the QR code says which course it is for: a student opens that course's lesson (Maor, 30 Nov 2026)
    const address = new URL('index.html' + modeSuffix(), location.href);
    address.searchParams.set('course', store.course || 'main');
    return address.href;
}

/** Draws the lesson's code card: the join code, or the attendance code while attendance is open. */
async function drawCodeCard()
{
    const open = current !== null && current.endedAt === null;
    const taking = open && takingAttendance(current);
    $('qr-title').textContent = t(taking ? 'entryCode' : 'joinCodeTitle');
    $('qr-step').textContent = t(taking ? 'attCodeLine' : 'joinCodeLine');
    $('join-code').hidden = taking;
    $('qr').hidden = !taking;
    $('qr-timer').hidden = !taking;
    $('att-open').hidden = taking;
    $('att-when').hidden = taking;
    $('att-close').hidden = !taking;
    $('hero-att').hidden = !open || taking;     // the same step, in the band (until attendance is open)
    $('qr-gentle-box').hidden = !taking;
    if (taking && rotateTimer === null)
    {
        startQr();
    }
    if (!taking && rotateTimer !== null)
    {
        stopQr();
    }
    if (open && !taking)
    {
        const address = await joinAddress();
        if (address !== joinDrawn)
        {
            drawQr($('join-code'), address);
            joinDrawn = address;
        }
    }
}

/**
 * Opens or closes the lesson's attendance (the flickering code), on every device of the lecturer.
 * @param {boolean} on - true to open it
 */
async function setAttendance(on)
{
    if (current === null || current.endedAt !== null)
    {
        return;
    }
    const sid = current.id;
    // when attendance was first opened: after it closes, a student who missed it may ask (decision 65)
    const fields = on ? { attendanceOpen: true, attendanceOpenedAt: current.attendanceOpenedAt || Date.now() } : { attendanceOpen: false };
    try
    {
        await store.updateSession(sid, fields);
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
        return;
    }
    if (current !== null && current.id === sid)
    {
        current = Object.assign({}, current, fields);
        drawCodeCard();
        toast(t(on ? 'attOpenedToast' : 'attClosedToast'));
        if (on)
        {
            $('fullscreen').scrollIntoView({ behavior: 'smooth', block: 'nearest' });    // its button in sight
        }
    }
}

/** The line on top of the class photo when it is step 1 of "Take attendance". */
function drawAttStep()
{
    $('att-step').hidden = !attendanceStep;
    $('att-skip').textContent = t(photo !== null ? 'attShowCode' : 'attSkip');
}

$('att-open').onclick = () =>
{
    attendanceStep = true;
    drawAttStep();
    openPhoto();
};
$('att-skip').onclick = async () =>
{
    attendanceStep = false;
    closePhoto();
    await setAttendance(true);
};
$('att-close').onclick = () => setAttendance(false);
$('hero-att').onclick = () => $('att-open').click();

document.addEventListener('fullscreenchange', () =>
{
    if (!document.fullscreenElement)
    {
        $('qr-wrap').classList.remove('full');      // left with Esc
    }
});

/**
 * The gentle look: black on a dark grey, unless the address asks for another to compare on real
 * phones: ?gentle=blue or ?gentle=yellow (the earlier looks), or ?grey=NN (black on grey NN, 48 to 88).
 */
const GENTLE_PARAMS = new URLSearchParams(location.search);
const GENTLE_LOOK = GENTLE_PARAMS.has('grey') ? greyLook(Number(GENTLE_PARAMS.get('grey')))
    : ['dark', 'blue', 'yellow'].includes(GENTLE_PARAMS.get('gentle')) ? GENTLE_PARAMS.get('gentle') : 'dark';

/**
 * The gentle flicker: black on a dark grey instead of black and white (decision 55): a small step of
 * brightness at the dark end, which phones read like black. The lecturer's choice is kept on this
 * computer. Off unless chosen, until real phones in a real class have read it. For comparing looks on
 * real phones, ?gentle=blue or ?gentle=yellow in the address shows the earlier gentle looks.
 * @param {boolean} on - true for the gentle colours
 */
function showGentle(on)
{
    qr.setGentle(on, GENTLE_LOOK);
    $('qr-gentle').checked = on;
    gentleOnAt = on ? Date.now() : null;
    checkStrongOffer();
}


let gentleOnAt = null;          // when the gentle look was turned on (null: it is off)
let codeShownAt = null;         // when the open lesson's code started to show (null: no code)

/**
 * Offers the strong code when the gentle one is not read (decision 57; an idea of nitay12, a
 * classmate, whose sound code moves to a surer band when tries fail). A minute after the gentle code
 * went on the board, if fewer than a third of the class registered, a button under the code turns
 * it back to black and white. The lecturer decides; nothing switches by itself.
 */
function checkStrongOffer()
{
    const since = gentleOnAt === null || codeShownAt === null ? null : Math.max(gentleOnAt, codeShownAt);
    const students = roster.filter((r) => !r.staff).length;
    const offer = offerStrongCode(since, Date.now(), registered(attendanceNow), students);
    $('qr-strong').hidden = !offer;
    $('qr-wrap').classList.toggle('offer', offer);
}
$('qr-strong').addEventListener('click', (e) =>
{
    e.stopPropagation();         // a tap on the board makes it small again; this button only switches
    try
    {
        localStorage.setItem(GENTLE_KEY, '0');
    }
    catch (err)
    {
        // private mode: the choice holds until the page is closed
    }
    showGentle(false);
    toast(t('qrStrongDone'));
});
$('qr-gentle').addEventListener('change', () =>
{
    const on = $('qr-gentle').checked;
    try
    {
        localStorage.setItem(GENTLE_KEY, on ? '1' : '0');
    }
    catch (e)
    {
        // private mode: the choice holds until the page is closed
    }
    showGentle(on);
});
try
{
    showGentle(localStorage.getItem(GENTLE_KEY) === '1');
}
catch (e)
{
    showGentle(false);
}

// the question for the class: the list of what was asked shows only when there is something in it
new MutationObserver(() =>
{
    $('quiz-asked').hidden = $('quiz-list').children.length === 0;
}).observe($('quiz-list'), { childList: true });

/**
 * The lessons this tab already answered "the same lesson?" for (or started).
 * @returns {string[]} lesson ids
 */
function readSame()
{
    try
    {
        const list = JSON.parse(sessionStorage.getItem(SAME_KEY) || '[]');
        return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
    }
    catch (e)
    {
        return [];
    }
}

/**
 * Remembers that this tab answered "the same lesson?" for a lesson (or started it).
 * @param {string} sid - the lesson
 */
function rememberSame(sid)
{
    askedSame.add(sid);
    try
    {
        sessionStorage.setItem(SAME_KEY, JSON.stringify([...askedSame].slice(-20)));
    }
    catch (e)
    {
        // private mode: the question may come back after a reload, nothing worse
    }
}

// "The same lesson?": asked when the page finds a lesson that is open for a while
$('still-yes').onclick = () =>
{
    rememberSame(current.id);
    $('still-open').hidden = true;
};
$('still-new').onclick = async () =>
{
    const old = current;
    if (!await ask(t('stillNewAsk').replace('{title}', old.title), t('stillNewYes'), t('cancel'), true)
        || current === null || current.id !== old.id)
    {
        return;
    }
    $('still-new').disabled = true;
    try
    {
        await endLesson(old);
        closeLive();
        $('session-title').value = defaultTitle();
        showTab('home');
        $('session-title').focus();
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    $('still-new').disabled = false;
};

/**
 * Shows a session in the live view (open: with the QR; ended: read-only).
 * @param {object} s - session
 */
function openLive(s)
{
    closeLive();
    current = s;
    $('no-lesson').hidden = true;
    $('live').hidden = false;
    $('live-title').textContent = s.title + ' · ' + when(s.startedAt);
    const isOpen = s.endedAt === null;
    showHeroFor(s);
    const ask = isOpen && s.id !== startedHere && !askedSame.has(s.id) && askIfSame(s, Date.now());
    $('still-open').hidden = !ask;
    $('still-text').textContent = ask ? t('stillText').replace('{title}', s.title).replace('{time}', when(s.startedAt).split(', ').pop()) : '';
    showManual(false);
    drawCodeCard();
    stopWatchers.push(store.watchAttendance(s.id, renderAttendance));
    // the first checkpoint: who opened this lesson on his phone (the local server has none)
    joinsNow = [];
    if (typeof store.watchJoins === 'function')
    {
        stopWatchers.push(store.watchJoins(s.id, (list) =>
        {
            joinsNow = list;
            drawAttendanceRows();
        }));
    }
    stopWatchers.push(bindComments(store, user, s.id, {
        feed: $('comment-feed'), input: $('comment-text'), send: $('comment-send'), top: $('comments-top')
    }));
    $('comments-live').checked = s.commentsLive !== false;
    showSumLesson(s.id);                // the summary tab follows the lesson that is opened
    markSeen(s.id);
    $('asks-card').hidden = true;
    if (store.canAsk)
    {
        stopWatchers.push(store.watchAsks(s.id, drawAsks));
    }
    showKept();
    stopWatchers.push(store.watchPhoto(s.id, showPhoto));
    stopWatchers.push(watchQuizzes(s.id));
    stopWatchers.push(store.watchBoxRequests(s.id, (list) =>
    {
        requests = list;
        tellNewRequests(list);
        drawRequests();
        autoCheckRequests();
    }));
}

/** Leaves the live view. */
function closeLive()
{
    if (current !== null)
    {
        markSeen(current.id);                // what came while it was on the screen was seen
    }
    stopQr();
    for (const stop of stopWatchers)
    {
        stop();
    }
    stopWatchers = [];
    current = null;
    drawProjector();
    $('live').hidden = true;
    $('no-lesson').hidden = false;
    $('hero-actions').hidden = true;
    $('still-open').hidden = true;
    setHero(null);
    photo = null;
    draft = null;
    requests = [];
    seenRequests.clear();
    requestsKnown = false;
    closePhoto();
    $('face-edit').hidden = true;
    $('face-live').hidden = true;
    $('face-status').textContent = '';
    drawPhotoButton();
}

/** Shows a new secret code every 5 s (decision 25 Nov: current + previous accepted = 10 s). */
function startQr()
{
    const sid = current.id;
    const rotate = async () =>
    {
        if (!current || current.id !== sid)
        {
            return;                          // the lecture was closed meanwhile
        }
        const token = newToken();
        try
        {
            await store.publishCode(current.id, token);
        }
        catch (e)
        {
            setTimeout(rotate, 3000);        // the server is not reachable: keep the old code, try again soon
            return;
        }
        qr.setText(encodePayload(current.id, token));
        rotate.at = Date.now();
    };
    // the timer first: publishing a code tells the page's own watchers at once (the demo's store),
    // and they must see that the code is already running
    rotateTimer = setInterval(rotate, CODE.ROTATE_MS);
    codeShownAt = Date.now();
    qr.start();
    rotate();
    countdownTimer = setInterval(() =>
    {
        const left = Math.max(0, Math.ceil((CODE.ROTATE_MS - (Date.now() - rotate.at)) / 1000));
        $('qr-timer').textContent = '⟳ ' + left;
        checkStrongOffer();
    }, 500);
}

/** Stops the QR animation and the timers. */
function stopQr()
{
    clearInterval(rotateTimer);
    rotateTimer = null;
    clearInterval(countdownTimer);
    codeShownAt = null;
    checkStrongOffer();
    qr.stop();
    $('qr-wrap').classList.remove('full');
    if (document.fullscreenElement === $('qr-wrap'))
    {
        document.exitFullscreen().catch(() => {});
    }
}

/**
 * Draws the live attendance list and the counters.
 * @param {object[]} list - attendance records
 */
function renderAttendance(list)
{
    attendanceNow = list;
    updatePhotoStats();
}

/**
 * The class size: the students of the class list in the database (the staff are not counted).
 * @returns {number} students
 */
function classSize()
{
    return roster.filter((r) => !r.staff).length;
}

/**
 * One row of "who is in the lesson": the name and the three checkpoints.
 * @param {string} name - shown name
 * @param {?number} joined - when he joined (null = not)
 * @param {?number} registered - when he registered (null = not)
 * @param {boolean} onPhoto - marked himself in the class photo
 * @param {{kind:string, label:string}} badge - the state
 * @param {Element} action - the row's button
 * @param {string} [cls] - the row's class
 * @returns {Element} row
 */
function classRow(name, joined, registered, onPhoto, badge, action, cls)
{
    let hash = 0;
    for (const ch of name)
    {
        hash = (hash * 31 + ch.charCodeAt(0)) % 997;
    }
    const time = (ms) => (ms ? when(ms).split(', ').pop() : '—');
    return el('tr', { class: cls || '' }, [
        el('td', {}, [el('span', { class: 'who-cell' }, [
            el('span', { class: 'av', text: name.trim().charAt(0) || '?', style: 'background:' + AVATAR_TINTS[hash % AVATAR_TINTS.length] }),
            el('span', { text: name })
        ])]),
        el('td', { class: 'mono muted', text: time(joined) }),
        el('td', { class: 'mono muted', text: time(registered) }),
        el('td', { class: onPhoto ? 'ok-text' : 'muted', text: onPhoto ? '✓' : '—' }),
        el('td', {}, [el('span', { class: 'badge ' + badge.kind, text: badge.label })]),
        el('td', {}, [action])
    ]);
}

/**
 * "Mark present" on a row of someone who did not register: the lecturer's hand, from the real list.
 * @param {string} email - the student
 * @param {string} name - shown name
 * @returns {Element} button
 */
function markHereButton(email, name)
{
    return el('button', {
        class: 'secondary small', text: t('markHere'), 'aria-label': t('markHere') + ': ' + name,
        onclick: () => addByHand({ email: email, first: name, last: '' })
    });
}

/**
 * Draws "who is in the lesson" and the four numbers: the whole class with its three checkpoints
 * (Maor, 30 Nov 2026): ① joined, ② registered with the attendance code, ③ marked in the class photo.
 * Registered students come first (newest first), then those who joined and did not register (out
 * of the room, or late for the code), then the rest of the class list (Maor, 30 Nov 2026: the whole
 * class in view, with no button to show or hide it).
 * A student who scanned but has not chosen a face on the current photo is "waiting for the photo".
 */
function drawAttendanceRows()
{
    const counts = { present: 0, manual: 0 };
    const rows = [];
    const joinedAt = joinTimes(joinsNow, attendanceNow);     // ① joined (core/course.js)
    const here = new Set(attendanceNow.map((r) => r.email));
    const sorted = attendanceNow.slice().sort((a, b) => (b.scannedAt || 0) - (a.scannedAt || 0));
    for (const r of sorted)
    {
        counts[r.status] = (counts[r.status] || 0) + 1;
        const name = displayName(r.email);
        const onPhoto = photo !== null && r.photoV === photo.v && r.face && r.face !== FACES.NOT_FOUND;
        let kind = r.status;
        let label = { present: t('inClass'), manual: t('manual') }[r.status];
        if (r.status === STATUS.PRESENT && photo !== null && !onPhoto)
        {
            kind = 'pending';
            label = t('waitingPhoto');
        }
        rows.push(classRow(name, joinedAt.get(r.email) || null, r.scannedAt || null, onPhoto, { kind: kind, label: label },
            el('button', {
                class: 'secondary small', text: t('markAbsent'), 'aria-label': t('markAbsent') + ': ' + name,
                onclick: async () =>
                {
                    const sid = current.id;
                    if (await ask(t('removeAttAsk').replace('{name}', name), t('markAbsent'), t('cancel'), true))
                    {
                        store.setAttendance(sid, r.email, null);
                    }
                }
            }), 'att-row'));
    }
    // joined and did not register: he opened the lesson, and the attendance code did not reach him
    const joinedOnly = joinsNow.filter((j) => !here.has(j.email)).sort((a, b) => (b.at || 0) - (a.at || 0));
    for (const j of joinedOnly)
    {
        const onList = roster.some((x) => x.email === j.email);
        const name = onList ? displayName(j.email) : (j.name || j.email);
        rows.push(classRow(name, j.at || null, null, false, { kind: 'joined', label: t('joinedOnly') }, markHereButton(j.email, name), 'joined-row'));
    }
    // the rest of the class list, always in view: the whole class can be seen
    const joinedSet = new Set(joinsNow.map((j) => j.email));
    const rest = roster.filter((x) => !x.staff && !here.has(x.email) && !joinedSet.has(x.email))
        .sort((a, b) => (a.first + ' ' + a.last).localeCompare(b.first + ' ' + b.last, 'he'));
    for (const x of rest)
    {
        const name = (x.first + ' ' + x.last).trim() || x.email;
        rows.push(classRow(name, null, null, false, { kind: 'absent', label: t('notJoined') }, markHereButton(x.email, name), 'rest-row'));
    }
    fill($('attendance-list'), ...rows);
    $('att-empty').hidden = sorted.length + joinedOnly.length > 0;
    // "registered 38/40" and "joined 39/40": out of the class list in the database
    const students = classSize();
    const of = students > 0 ? '/' + students : '';
    $('n-joined').textContent = joinedAt.size + of;
    $('n-present').textContent = registered(attendanceNow) + of;
    $('n-manual').textContent = counts.manual;
    $('demo-class').textContent = t(attendanceNow.some((r) => r.sample === true) ? 'demoClassOff' : 'demoClass');
    drawManual();
}

// -------------------------------------------------------- adding a student by hand
// Decision (ours, 28 Nov 2026): no typing of e-mails. The lecturer opens a list of the
// students who are not registered yet, may type a part of a name, and taps "Add".
// It works after the lesson too: this is how an appeal ("I was there") is accepted.

$('manual-open').onclick = () => showManual($('manual-box').hidden);
// A name that is not on the list may be a new student: what the lecturer types in the search
// goes into the "new student" form below, until he types the name there himself.
let nameFromSearch = false;
$('manual-search').oninput = () =>
{
    drawManual();
    const typed = $('manual-search').value.trim();
    const none = $('manual-list').children.length === 0;
    if ($('ns-name') && (nameFromSearch || $('ns-name').value === ''))
    {
        $('ns-name').value = none ? typed : '';
        nameFromSearch = none && typed !== '';
    }
};
if ($('ns-name'))
{
    $('ns-name').addEventListener('input', () =>
    {
        nameFromSearch = false;            // typed in the form itself: the search leaves it alone
    });
}

/**
 * Opens or closes the "add by hand" list.
 * @param {boolean} open - true to show it
 */
function showManual(open)
{
    $('manual-box').hidden = !open;
    $('manual-open').textContent = t(open ? 'manualClose' : 'markByHand');
    $('manual-open').setAttribute('aria-expanded', String(open));
    if (open)
    {
        $('manual-search').value = '';
        drawManual();
        $('manual-search').focus({ preventScroll: true });
    }
}

/** Draws the students who are not registered for this lesson, filtered by the typed part of a name. */
function drawManual()
{
    if ($('manual-box').hidden || current === null)
    {
        return;
    }
    const students = roster.filter((r) => !r.staff);
    const here = new Set(attendanceNow.map((r) => r.email));
    const waiting = students.filter((r) => !here.has(r.email));
    const typed = $('manual-search').value.trim().toLowerCase();
    const shown = waiting.filter((r) => typed === '' || (r.first + ' ' + r.last + ' ' + r.first).toLowerCase().includes(typed))
        .sort((a, b) => (a.first + ' ' + a.last).localeCompare(b.first + ' ' + b.last, 'he'));
    // two students with the same name (two "David Cohen"s): the e-mail tells them apart (review of 30 Nov)
    const full = (r) => (r.first + ' ' + r.last).trim();
    const twice = new Set(students.map(full).filter((n, i, all) => all.indexOf(n) !== i));
    fill($('manual-list'), ...shown.map((r) => el('li', {}, [
        el('span', { class: 'grow' }, [full(r), twice.has(full(r)) ? el('small', { class: 'muted', dir: 'ltr', text: ' · ' + r.email }) : null]),
        el('button', { class: 'small', text: t('add'), 'aria-label': t('add') + ': ' + full(r) + (twice.has(full(r)) ? ' (' + r.email + ')' : ''), onclick: () => addByHand(r) })
    ])));
    let empty = '';
    if (students.length === 0)
    {
        empty = t('manualNoRoster');
    }
    else if (waiting.length === 0)
    {
        empty = t('manualAll');
    }
    else if (shown.length === 0)
    {
        empty = t('manualNoMatch');
    }
    $('manual-empty').textContent = empty;
    $('manual-empty').hidden = empty === '';
    $('manual-search').hidden = waiting.length === 0;
}

/**
 * Registers one student by hand in the lesson on the screen.
 * @param {{first:string, last:string, email:string}} r - the student, from the class list
 */
async function addByHand(r)
{
    try
    {
        await store.setAttendance(current.id, r.email, STATUS.MANUAL);
        toast(t('manualAdded').replace('{name}', r.first + ' ' + r.last));
        $('manual-search').value = '';
        drawManual();
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
}

// -------------------------------------------------------- a new student
// Decision (ours, 29 Nov 2026, the first day of the real site): a student who is not on the
// class list (he joined the course late, or Moodle has another e-mail of his) is added by
// the lecturer right in the lesson: his name and the e-mail of his Google account (the
// sign-in page shows it on his screen). He is put on the class list and marked present.
// Taking the list from Moodle by itself would need Moodle's permission; we do not.

/**
 * Puts one student on the class list. The list is read again first, so a change that
 * another lecturer made a moment ago is not lost.
 * @param {{first:string, last:string, id:string, email:string, group:string, staff:boolean}} entry - the student
 */
async function addToRoster(entry)
{
    const now = await store.listRoster();
    await store.saveRoster(now.filter((r) => r.email !== entry.email).concat([entry]));
    roster = await store.listRoster();
}

/** "Add to the class and mark present": the form at the bottom of the "add by hand" list. */
async function addNewStudent()
{
    const name = $('ns-name').value.trim().replace(/\s+/g, ' ');
    const email = cleanEmail($('ns-email').value);
    if (name === '' || email === '' || current === null)
    {
        $('ns-status').textContent = t('newStudentNeed');
        return;
    }
    $('ns-add').disabled = true;
    try
    {
        const known = roster.find((r) => r.email === email && !r.staff);
        if (!known)
        {
            await addToRoster(rosterEntry(name, email));
        }
        await store.setAttendance(current.id, email, STATUS.MANUAL);
        $('ns-status').textContent = t(known ? 'newStudentKnown' : 'newStudentAdded')
            .replace('{name}', known ? known.first + ' ' + known.last : name);
        $('ns-name').value = '';
        $('ns-email').value = '';
        $('manual-search').value = '';
        nameFromSearch = false;
        drawAttendanceRows();
    }
    catch (e)
    {
        $('ns-status').textContent = t('error') + ': ' + (e.code || e.message);
    }
    $('ns-add').disabled = false;
}

if ($('ns-add'))
{
    $('ns-add').onclick = addNewStudent;
    $('ns-email').addEventListener('keydown', (ev) =>
    {
        if (ev.key === 'Enter')
        {
            addNewStudent();
        }
    });
}

// -------------------------------------------------------- requests to join the class
// The real site: an account that is not on the class list asks to join from the sign-in
// page. The request shows here at once, on every tab; "Add to the class" puts the student on
// the class list, and his sign-in page opens the student's page by itself.

/**
 * Draws the waiting requests (the card is hidden when there are none).
 * @param {object[]} list - {email, name, at}
 */
function drawJoinRequests(list)
{
    $('join-card').hidden = list.length === 0;
    fill($('join-list'), ...list.map((r) => el('li', {}, [
        el('span', { class: 'grow join-name' }, [el('b', { text: r.name || r.email }), el('br'), el('span', { class: 'muted', dir: 'ltr', text: r.email })]),
        el('button', { class: 'small', text: t('joinAdd'), onclick: (ev) => answerJoin(r, true, ev.currentTarget) }),
        el('button', { class: 'secondary small', text: t('joinRefuse'), onclick: (ev) => answerJoin(r, false, ev.currentTarget) })
    ])));
}

/**
 * Adds a student who asked to join, or says no.
 * @param {{email:string, name:string}} r - the request
 * @param {boolean} ok - add
 * @param {HTMLButtonElement} button - the button pressed
 */
async function answerJoin(r, ok, button)
{
    button.disabled = true;
    try
    {
        await store.answerJoinRequest(r, ok);
        if (ok)
        {
            roster = await store.listRoster();
            drawAttendanceRows();
            toast(t('joinAddedLecturer').replace('{name}', r.name || r.email));
        }
    }
    catch (e)
    {
        button.disabled = false;
        toast(t('error') + ': ' + (e.code || e.message), 'error');
    }
}

if (typeof store.watchJoinRequests === 'function' && $('join-card'))
{
    store.watchJoinRequests(drawJoinRequests);
}

// -------------------------------------------------------- demo: a sample class
// Demo mode has no students: one press registers sample students as if they scanned, and
// after a class photo is shown they mark themselves in it. Only the demo store can do this.
$('demo-class').onclick = async () =>
{
    if (current === null)
    {
        return;
    }
    // the button says what it will do: with sample students in the lesson it takes them out
    if (attendanceNow.some((r) => r.sample === true))
    {
        const out = await store.demoClassClear(current.id);
        toast(t('demoClassCleared').replace('{n}', out));
        return;
    }
    const n = await store.demoClass(current.id, true);
    toast(t('demoClassDone').replace('{n}', n));
};

$('demo-photo').onclick = async () =>
{
    if (current === null || current.endedAt !== null)
    {
        return;
    }
    try
    {
        const sample = await (await fetch('demo/class-sample.json')).json();
        draft = { image: sample.image, aspect: sample.aspect, newVersion: true };
        drawPhotoButton();
        editView.setPhoto(sample.image, sample.boxes, sample.aspect);
        $('face-count').textContent = editView.boxes.length;
        $('face-live').hidden = true;
        $('face-edit').hidden = false;
        $('face-status').textContent = '';
        $('face-edit').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
};

// -------------------------------------------------------- comments
// The lecturer decides whether students may write during the lesson, or only after it
// (lecture of 11 Nov 2026: "maybe he does not want you to play with the phone").
$('comments-live').onchange = async () =>
{
    if (current === null)
    {
        return;
    }
    const live = $('comments-live').checked;
    try
    {
        await store.updateSession(current.id, { commentsLive: live });
        current.commentsLive = live;
        toast(t(live ? 'commentsLiveOn' : 'commentsLiveOff'));
    }
    catch (e)
    {
        $('comments-live').checked = !live;
        toast(t('error') + ': ' + e.message, 'error');
    }
};

$('comments-xlsx').onclick = async () =>
{
    if (current !== null)
    {
        const n = await exportComments(store, current);
        toast(t('commentsSaved').replace('{n}', n));
    }
};

// -------------------------------------------------------- the lesson summary tab
// The recorded lesson has its own tab (Noam's review, 30 Nov 2026): a lesson picker on top, then
// three steps. The tab shows the lesson that was opened last on the lesson tab, or the one the
// lecturer picks here; picking here does not touch the lesson on the board.
let sumId = null;               // the lesson the summary tab shows
let sumStops = [];              // its watchers (the transcript)
let sumText = '';               // its transcript, as shown

/**
 * The lesson the summary tab shows, fresh from the list.
 * @returns {?object} lesson, or null
 */
function sumLesson()
{
    if (sumId === null)
    {
        return null;
    }
    return sessions.find((s) => s.id === sumId) || (current !== null && current.id === sumId ? current : null);
}

/**
 * Shows a lesson in the summary tab: its transcript, numbers, summary, report and link.
 * @param {?string} sid - the lesson (null: none)
 */
function showSumLesson(sid)
{
    if (sid === sumId && sumStops.length > 0)
    {
        return;
    }
    for (const stop of sumStops)
    {
        stop();
    }
    sumStops = [];
    sumId = sid;
    sumText = '';
    $('transcript-box').textContent = '';
    lessonReport.reset();
    const s = sumLesson();
    if (s === null)
    {
        drawSummaryTab();
        return;
    }
    sumStops.push(store.watchTranscript(s.id, renderTranscript));
    // what the class asked, by the minute (decision 84): the lesson's comments and their reactions
    sumAsked = { comments: [], reactions: [] };
    drawTimeline();
    sumStops.push(store.watchComments(s.id, (list) =>
    {
        sumAsked.comments = list;
        drawTimeline();
    }));
    sumStops.push(store.watchReactions(s.id, (list) =>
    {
        sumAsked.reactions = list;
        drawTimeline();
    }));
    lessonReport.load(s.id);
    sumEditing = false;
    drawSummaryBox(true);
    $('rec-link').value = s.recordingUrl || '';
    $('rec-link-status').textContent = t('recLinkHint');
    $('rec-link-status').className = 'hint';
    $('rec-status').textContent = '';
    drawSummaryTab();
}

let sumPicked = '';              // what the picker was drawn from (it is drawn again only when the lessons change)
let sumAsked = { comments: [], reactions: [] };     // the summary tab's lesson: its comments and their reactions

/**
 * The summary tab's lesson: what the class asked, at its minute, with the class's reactions.
 * @returns {object[]} rows of core/timeline.js lessonTimeline
 */
function askedRows()
{
    const s = sumLesson();
    return s === null ? [] : lessonTimeline(s.startedAt, sumAsked.comments, tally(sumAsked.reactions, user.uid));
}

/** Draws "what the class asked, by the minute" and its busiest five minutes. */
function drawTimeline()
{
    const rows = askedRows();
    const busy = busiestStretch(rows);
    $('timeline-busy').textContent = busy === null ? t('timelineNone')
        : t('timelineBusy').replace('{from}', clock(busy.from)).replace('{to}', clock(busy.to))
            .replace('{q}', busy.questions).replace('{r}', busy.reactions);
    fill($('timeline-list'), ...rows.map((r) => el('li', { class: r.total > 0 ? 'hot' : '' }, [
        el('span', { class: 'mono', dir: 'ltr', text: r.clock }),
        el('span', { class: 'grow', dir: 'auto', text: r.text }),
        el('span', { class: 'marks', text: REACTIONS.filter((x) => r.counts[x.key]).map((x) => x.emoji + ' ' + r.counts[x.key]).join('  ') })
    ])));
}

/** The picker and the card of the summary tab. */
function drawSummaryTab()
{
    const first = current || sessions[0];
    if (sumLesson() === null && first && first.id !== sumId)
    {
        showSumLesson(first.id);        // the lesson open on the lesson tab, else the newest
        return;
    }
    const s = sumLesson();
    const pick = $('sum-lesson');
    const options = sessions.map((x) => [x.id, x.title + ' · ' + when(x.startedAt) + (x.endedAt === null ? ' · ' + t('lessonNowBadge') : '')]);
    const key = JSON.stringify(options);
    if (key !== sumPicked)
    {
        sumPicked = key;
        fill(pick, ...options.map(([id, text]) => el('option', { value: id, text: text })));
    }
    pick.value = s ? s.id : '';
    pick.hidden = sessions.length === 0;
    pick.previousElementSibling.hidden = sessions.length === 0;
    $('sum-none').hidden = sessions.length > 0;
    $('rec-card').hidden = s === null;
    if (s === null)
    {
        return;
    }
    const isOpen = s.endedAt === null;
    // recording in the browser is for the lesson that is on now; a recording already going on can always be stopped
    $('rec-start').hidden = recorder !== null || !isOpen;
    $('rec-stop').hidden = recorder === null;
    drawSumNeed();
}

/** The lessons changed: the picker's names, and the shown lesson's summary. */
function refreshSummaryTab()
{
    const s = sumLesson();
    if (s !== null)
    {
        drawSummaryBox();                 // a draft or a change being typed stays as it is
    }
    if (!$('tab-summary').hidden)
    {
        drawSummaryTab();
    }
}

$('sum-lesson').onchange = () =>
{
    showSumLesson($('sum-lesson').value || null);
};

/** Step 3 says what it needs: the summary and the report are made from the transcript. */
function drawSumNeed()
{
    const has = sumText.trim() !== '';
    $('make-summary').disabled = !has;
    $('make-coach').disabled = !has;
    $('sum-need').textContent = t(has ? 'sumReady' : 'sumNeedTranscript');
    $('sum-need').className = has ? 'hint' : 'hint warn-text';
}

$('rec-start').onclick = async () =>
{
    const s = sumLesson();
    if (!requireAi() || s === null)
    {
        return;
    }
    try
    {
        recorder = new LectureRecorder(store, s.id, (msg) =>
        {
            $('rec-status').textContent = '● ' + msg;
        });
        await recorder.start();
        $('rec-start').hidden = true;
        $('rec-stop').hidden = false;
        $('rec-status').textContent = '●';
    }
    catch (e)
    {
        recorder = null;
        // the browser did not let the page use the microphone, or there is none (30 Nov 2026:
        // "Error: Permission dismissed" said nothing to the lecturer)
        const refused = e && (e.name === 'NotAllowedError' || /permission/i.test(String(e.message)));
        const none = e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError');
        toast(refused ? t('micBlocked') : none ? t('micNone') : t('error') + ': ' + e.message, 'error');
    }
};

$('rec-stop').onclick = () =>
{
    if (recorder)
    {
        recorder.stop();
        recorder = null;
    }
    $('rec-stop').hidden = true;
    $('rec-status').textContent = '';
    drawSummaryTab();
};

// A whole recorded lesson, video or audio (Maor, 30 Nov 2026): the sound is cut into pieces of about
// five minutes and each one is transcribed with its time; the transcript grows on the screen, and
// "Stop" keeps what was done.
let recUploadStop = false;
$('rec-upload-stop').onclick = () =>
{
    recUploadStop = true;
    $('rec-upload-stop').disabled = true;
    $('rec-status').textContent = t('recUploadStopping');
};

$('rec-upload').onchange = async (ev) =>
{
    const file = ev.target.files[0];
    ev.target.value = '';
    const s = sumLesson();
    if (!file || !requireAi() || s === null)
    {
        return;
    }
    await transcribeWhole(s, async () => file);
};

// "Transcribe from the link" (decision 91, Maor, 30 Nov 2026): the recording the students get, straight
// from its link (a Google Drive file, or a direct link to the file); a Zoom or YouTube link is answered
// with the way around it.
$('rec-from-link').onclick = async () =>
{
    const s = sumLesson();
    const url = cleanRecordingUrl($('rec-link').value) || (s && s.recordingUrl) || '';
    if (s === null)
    {
        return;
    }
    if (url === '')
    {
        $('rec-status').textContent = t('recLinkNeeded');
        $('rec-link').focus();
        return;
    }
    if (!requireAi())
    {
        return;
    }
    const token = typeof store.idToken === 'function' ? () => store.idToken() : null;
    await transcribeWhole(s, () => downloadRecording(url, token, (got, all) =>
    {
        const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
        $('rec-status').textContent = t('recDownloading').replace('{got}', mb(got)) + (all > 0 ? ' / ' + mb(all) + ' MB' : ' MB');
    }));
};

/**
 * Transcribes a whole recorded lesson: the sound is cut into pieces of about five minutes and each is
 * transcribed with its time; the transcript grows on the screen and "Stop" keeps what was done.
 * @param {object} s - the lesson
 * @param {function():Promise<File>} getFile - the recording (a chosen file, or one downloaded from its link)
 * @returns {Promise<void>}
 */
async function transcribeWhole(s, getFile)
{
    recUploadStop = false;
    $('rec-upload').disabled = true;
    $('rec-from-link').disabled = true;
    $('rec-upload-box').classList.add('disabled');
    $('rec-upload-stop').disabled = false;
    $('rec-upload-stop').hidden = false;
    $('rec-status').textContent = t('recOpening');
    try
    {
        const file = await getFile();
        if (recUploadStop)
        {
            $('rec-status').textContent = t('recUploadStopped');
            return;
        }
        $('rec-status').textContent = t('recOpening');
        const r = await transcribeRecording(store, s.id, file, (n, all, seconds) =>
        {
            // seconds = 0: the browser could not open the sound, and the small file goes whole
            $('rec-status').textContent = seconds > 0 ? t('recPieces').replace('{n}', n).replace('{all}', all).replace('{time}', clock(seconds)) : t('working');
        }, () => recUploadStop);
        // what happened, in words that do not hide a failure (Maor, 30 Nov 2026: "✓ transcribed" was
        // shown when nothing went through, and the reason was a guess)
        const why = r.error ? ' ' + t('recWhy').replace('{why}', r.error) : '';
        if (r.failed > 0 && r.saved === 0)
        {
            $('rec-status').textContent = t('recAllFailed').replace('{all}', r.pieces) + why;
        }
        else if (r.failed > 0)
        {
            $('rec-status').textContent = t('recSomeFailed').replace('{n}', r.failed).replace('{all}', r.pieces) + why;
        }
        else if (r.saved === 0 && r.done === r.pieces)
        {
            $('rec-status').textContent = t(r.silent === r.pieces ? 'recNoSound' : 'recNoWords');
        }
        else
        {
            $('rec-status').textContent = t(recUploadStop && r.done < r.pieces ? 'recUploadStopped' : 'recTranscribed');
        }
        if (r.saved > 0)
        {
            $('transcript-box').closest('details').open = true;          // the new transcript is in view
            $('transcript-box').closest('details').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
    catch (e)
    {
        const link = /^link-([a-z-]+)(?: (\d+))?$/.exec(e.message);
        if (e.message === 'cannot-open')
        {
            $('rec-status').textContent = t('recCannotOpen');
        }
        else if (link !== null)
        {
            $('rec-status').textContent = t(LINK_WORDS[link[1]] || 'recLinkGetFailed').replace('{status}', link[2] || '');
        }
        else
        {
            $('rec-status').textContent = t('error') + ': ' + e.message;
        }
    }
    finally
    {
        $('rec-upload').disabled = false;
        $('rec-from-link').disabled = false;
        $('rec-upload-box').classList.remove('disabled');
        $('rec-upload-stop').hidden = true;
    }
}

/** What each refusal of "transcribe from the link" says (decision 91). */
const LINK_WORDS = Object.freeze({
    'none': 'recLinkBad',
    'zoom': 'recLinkZoom',
    'youtube': 'recLinkYoutube',
    'drive-off': 'recLinkDriveOff',
    'drive-private': 'recLinkDrivePrivate',
    'no-download': 'recLinkNoDownload',
    'not-file': 'recLinkNotFile',
    'failed': 'recLinkGetFailed'
});

$('make-summary').onclick = async () =>
{
    const s = sumLesson();
    if (s === null)
    {
        return;
    }
    const text = $('transcript-box').textContent.trim();
    if (text === '')
    {
        drawSumNeed();                  // the line above the button says what is missing
        return;
    }
    if (!requireAi())
    {
        return;
    }
    $('rec-status').textContent = t('working');
    $('sum-need').textContent = t('working');
    try
    {
        // the students' public questions of this lesson go with the transcript (decision 58, an idea of
        // amiramAs, a classmate): the summary answers them, or lists the ones the lesson did not answer
        const comments = (await once((cb) => store.watchComments(s.id, cb))) || [];
        const summary = await chat(summaryPrompt(s.title, text, lang(), lessonQuestions(comments)));
        // a draft: the students see it only after "Publish to students" (decision 89)
        sumDraft = { sid: s.id, text: plainText(summary) };
        sumEditing = false;
        drawSummaryBox(true);
        $('rec-status').textContent = '✓';
        $('sum-need').textContent = t('sumMade');
        $('sum-need').className = 'hint ok-text';
        $('sum-edit').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    catch (e)
    {
        $('rec-status').textContent = t('error') + ': ' + e.message;
        drawSumNeed();
    }
};

// The lesson's recording for the students (29 Nov 2026): the link of the recording, pasted
// here, shows with the lesson on every student's course page, next to the summary.
$('rec-link-save').onclick = async () =>
{
    const lesson = sumLesson();
    if (lesson === null)
    {
        return;
    }
    const url = cleanRecordingUrl($('rec-link').value);
    const say = (key, kind) =>
    {
        $('rec-link-status').textContent = t(key);
        $('rec-link-status').className = kind === 'bad' ? 'warn-text' : 'hint ok-text';
    };
    if (url === null)
    {
        say('recLinkBad', 'bad');
        $('rec-link').focus();
        return;
    }
    $('rec-link-save').disabled = true;
    try
    {
        await store.updateSession(lesson.id, { recordingUrl: url });
        lesson.recordingUrl = url;
        $('rec-link').value = url;
        say(url === '' ? 'recLinkRemoved' : 'recLinkSaved', 'ok');
    }
    catch (e)
    {
        say('recLinkFailed', 'bad');
    }
    $('rec-link-save').disabled = false;
};
$('rec-link').onkeydown = (ev) =>
{
    if (ev.key === 'Enter')
    {
        $('rec-link-save').click();
    }
};

/**
 * Shows the transcript pieces of the summary tab's lesson.
 * @param {object[]} pieces - in order
 */
function renderTranscript(pieces)
{
    sumText = pieces.map((p) => p.text).join('\n');
    $('transcript-box').textContent = sumText;
    lessonReport.show(sumText);
    drawSumNeed();
}

// ---------------------------------------------------------------------
//  The summary is the lecturer's before it is the students' (decision 89)
// ---------------------------------------------------------------------
// Maor, 30 Nov 2026 (after another AI's advice: "let the lecturer edit and approve the summary before
// students see it"): "yes, I think that's important". The AI's summary comes back as a draft in a box
// that the lecturer can change; "Publish to students" puts it on the lesson's card. A published
// summary can be changed ("Edit", "Save the change") or hidden from the students again.

let sumDraft = null;            // {sid, text}: the AI's summary, not published yet (kept while the page is open)
let sumEditing = false;         // the published summary is being changed

/**
 * Shows the summary step: the draft to fix and publish, the published summary, or "no summary yet".
 * @param {boolean} [fresh] - put the text into the box again (a new draft, or "Edit" was pressed)
 */
function drawSummaryBox(fresh)
{
    const s = sumLesson();
    const published = s && s.summary ? String(s.summary) : '';
    const draft = s !== null && sumDraft !== null && sumDraft.sid === s.id;
    const editing = draft || (sumEditing && published !== '');
    $('summary-box').hidden = editing;
    if (!editing)
    {
        fill($('summary-box'), published ? el('p', { dir: 'auto', text: published }) : el('p', { class: 'muted', text: t('noSummary') }));
    }
    $('sum-edit').hidden = !editing;
    if (editing && fresh === true)
    {
        $('sum-edit').value = draft ? sumDraft.text : published;
    }
    const state = draft ? t('sumDraftState') : editing ? t('sumEditState') : published ? t('sumPublishedState') : '';
    $('sum-state').textContent = state;
    $('sum-state').hidden = state === '';
    $('sum-state').className = draft ? 'hint warn-text' : 'hint';
    $('sum-actions').hidden = !editing && published === '';
    $('sum-publish').textContent = t(draft ? 'sumPublish' : editing ? 'sumSaveChange' : 'sumEdit');
    $('sum-publish').className = editing ? '' : 'secondary';
    $('sum-discard').hidden = !editing;
    $('sum-discard').textContent = t(draft ? 'sumDiscard' : 'cancel');
    $('sum-hide').hidden = editing || published === '';
}

$('sum-edit').oninput = () =>
{
    const s = sumLesson();
    if (s !== null && sumDraft !== null && sumDraft.sid === s.id)
    {
        sumDraft.text = $('sum-edit').value;            // the draft keeps the lecturer's changes
    }
};

$('sum-publish').onclick = async () =>
{
    const s = sumLesson();
    if (s === null)
    {
        return;
    }
    const draft = sumDraft !== null && sumDraft.sid === s.id;
    if (!draft && !sumEditing)
    {
        sumEditing = true;                                    // "Edit": the published summary into the box
        drawSummaryBox(true);
        $('sum-edit').focus();
        return;
    }
    const text = $('sum-edit').value.trim();
    if (text === '')
    {
        $('sum-edit').focus();
        return;
    }
    $('sum-publish').disabled = true;
    try
    {
        await store.updateSession(s.id, { summary: text });
        s.summary = text;
        sumDraft = draft ? null : sumDraft;
        sumEditing = false;
        drawSummaryBox();
        toast('✓ ' + t(draft ? 'sumPublished' : 'sumChanged'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    $('sum-publish').disabled = false;
};

$('sum-discard').onclick = () =>
{
    const s = sumLesson();
    if (s !== null && sumDraft !== null && sumDraft.sid === s.id)
    {
        sumDraft = null;                                      // "Discard the draft": the students never saw it
    }
    sumEditing = false;
    drawSummaryBox();
};

$('sum-hide').onclick = async () =>
{
    const s = sumLesson();
    if (s === null || !await ask(t('sumHideAsk'), t('sumHide'), t('cancel'), true))
    {
        return;
    }
    try
    {
        await store.updateSession(s.id, { summary: '' });
        s.summary = '';
        drawSummaryBox();
        toast('✓ ' + t('sumHidden'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
};

// -------------------------------------------------------- class photo
// Decision (ours, 25 Nov 2026): one photo, a box on every face, the lecturer
// fixes the boxes, then each student taps their own face after scanning.
// Two ways to bring the photo, and each button does what it says on every device (29 Nov 2026):
//   "take a photo now": a phone opens its own camera (the full-size photo finds small faces
//                       best); a computer shows its camera inside the page, with one button.
//   "upload a photo":   a picture that is already on the device. It also works where the
//                       browser may not use the camera.
// Before, one button said "photo" and opened a file window on a computer.
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent));       // an iPad says it is a Mac
const CAMERA_WISH = { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } };
const SHOT_QUALITY = 0.92;
let camera = null;              // the computer's camera while its picture is shown

// Decision (Maor, 29 Nov 2026, after the first lesson on the real site): the class photo is a
// pop-up, not a section of the page - "it's a pop up, easier and more convenient". "The class
// photo" on the live tab opens it; "Close" or Esc closes it. Closing keeps everything: boxes
// that were not saved yet stay in the editor, and the button says so. While it is closed, the
// line on the button says how the class is doing in the photo, and its count shows how many
// students wait for a box; a new request also says so at the bottom of the page.
const seenRequests = new Set();     // box requests the lecturer was already told about
let requestsKnown = false;          // the first list of a lesson's requests is not "new"

/** Opens the class photo. */
function openPhoto()
{
    const box = $('photo-dialog');
    if (box.open)
    {
        return;
    }
    if (typeof box.showModal === 'function')
    {
        box.showModal();
    }
    else
    {
        box.setAttribute('open', '');           // a browser with no <dialog>: shown in place
    }
    $('photo-close').focus();
}

/** Closes the class photo; the computer's camera goes off with it. */
function closePhoto()
{
    const box = $('photo-dialog');
    if (box.open && typeof box.close === 'function')
    {
        box.close();                            // the "close" event below does the rest
        return;
    }
    box.removeAttribute('open');
    closeCamera();
    drawPhotoButton();
}
$('photo-close').onclick = closePhoto;
$('photo-dialog').addEventListener('close', () =>
{
    closeCamera();
    drawPhotoButton();
    attendanceStep = false;             // closed without going on: the lesson stays in its join step
    drawAttStep();
});

/** The line under "The class photo" and its count: what the photo needs from the lecturer now. */
function drawPhotoButton()
{
    const v = photo ? photo.v : -1;
    const waiting = current === null ? 0 : requests.filter((r) => r.v === v && r.status === 'pending').length;
    $('photo-badge').hidden = waiting === 0;
    $('photo-badge').textContent = t('photoBadge').replace('{n}', waiting);
    let text = t('actPhotoSub');
    let warn = false;
    if (current !== null && draft !== null)
    {
        text = t('photoBtnDraft');              // boxes being checked and not saved: nobody can mark yet
        warn = true;
    }
    else if (current !== null && photo !== null)
    {
        const st = photoStats(photo.boxes, attendanceNow, photo.v);
        text = t('photoBtnLive').replace('{c}', st.confirmed).replace('{f}', st.faces);
    }
    else if (current !== null && current.endedAt === null)
    {
        text = t('photoBtnNone');
    }
    $('act-photo-sub').textContent = text;
    $('act-photo-sub').classList.toggle('warn-text', warn);
}

/**
 * Tells the lecturer about a new box request while the photo is closed (the first list of a
 * lesson is what was there before the page opened, so it is not announced).
 * @param {object[]} list - the lesson's box requests
 */
function tellNewRequests(list)
{
    const fresh = list.filter((r) => r.status === 'pending' && !seenRequests.has(r.email + '@' + r.at));
    for (const r of list)
    {
        seenRequests.add(r.email + '@' + r.at);
    }
    if (!requestsKnown)
    {
        requestsKnown = true;
        return;
    }
    if (fresh.length > 0 && !$('photo-dialog').open)
    {
        toast(onBoard(t('photoReqToast').replace('{name}', displayName(fresh[0].email))), 'warn');
    }
}

$('photo').onchange = (ev) => takePhoto(ev);
// (a page that the browser kept from before these buttons existed does not have them)
if ($('photo-file') && $('photo-now') && $('cam-box'))
{
    $('photo-file').onchange = (ev) => takePhoto(ev);
    $('photo-now').onclick = photoNow;
    $('photo-again').onclick = photoNow;
    $('cam-cancel').onclick = closeCamera;
    $('cam-shoot').onclick = shoot;
    window.addEventListener('pagehide', closeCamera);
}

/** "Take a photo now": the phone's own camera, or the computer's camera inside the page. */
async function photoNow()
{
    if (current === null || current.endedAt !== null)
    {
        return;
    }
    if (PHONE)
    {
        $('photo').click();
        return;
    }
    closeCamera();
    try
    {
        camera = await navigator.mediaDevices.getUserMedia({ video: CAMERA_WISH, audio: false });
    }
    catch (e)
    {
        // no camera on this computer, or the browser was not allowed to use it
        $('face-status').textContent = t('camNone');
        return;
    }
    $('face-status').textContent = '';
    $('cam-video').srcObject = camera;
    $('cam-box').hidden = false;
    await $('cam-video').play().catch(() => {});
    $('cam-box').scrollIntoView({ block: 'center' });
}

/** Takes the picture that the computer's camera shows now. */
async function shoot()
{
    const video = $('cam-video');
    if (camera === null || video.videoWidth === 0)
    {
        return;
    }
    const canvas = el('canvas', { width: video.videoWidth, height: video.videoHeight });
    canvas.getContext('2d').drawImage(video, 0, 0);
    closeCamera();
    const shot = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', SHOT_QUALITY));
    await usePhoto(shot);
}

/** Switches the computer's camera off and hides its picture. */
function closeCamera()
{
    if (camera !== null)
    {
        for (const track of camera.getTracks())
        {
            track.stop();
        }
        camera = null;
    }
    if ($('cam-box'))
    {
        $('cam-video').srcObject = null;
        $('cam-box').hidden = true;
    }
}

/**
 * A photo was chosen in a file field (the phone's camera, or a picture from the device).
 * @param {Event} ev - change of a file input
 */
async function takePhoto(ev)
{
    const file = ev.target.files[0];
    ev.target.value = '';
    await usePhoto(file);
}

/**
 * Reads a new photo, finds the faces and opens the box editor.
 * @param {?Blob} file - the photo
 */
async function usePhoto(file)
{
    if (!file || current === null || current.endedAt !== null)
    {
        return;
    }
    $('face-status').textContent = t('findingFaces');
    $('face-live').hidden = true;
    try
    {
        const { canvas, full, dataUrl } = await shrink(file);
        draft = { image: dataUrl, aspect: canvas.width / canvas.height, newVersion: true };
        drawPhotoButton();
        editView.setPhoto(dataUrl, [], draft.aspect);
        $('face-count').textContent = '…';
        $('face-edit').hidden = false;
        const found = await findFaces(full, dataUrl.split(',')[1], (p) => { $('face-status').textContent = t('findingFaces') + ' ' + p; });
        editView.setPhoto(dataUrl, found.boxes, draft.aspect);
        $('face-count').textContent = editView.boxes.length;
        $('face-status').textContent = t('foundWith') + ': ' + found.used.join(' + ');
    }
    catch (e)
    {
        $('face-status').textContent = t('autoFailed') + ' (' + e.message + ')';
        $('face-count').textContent = editView.boxes.length;
    }
}

$('face-undo').onclick = () => editView.undo();

$('face-reedit').onclick = () =>
{
    if (photo === null)
    {
        return;
    }
    draft = { image: photo.image, aspect: photo.aspect, newVersion: false };   // same version: choices stay
    drawPhotoButton();
    editView.setPhoto(photo.image, photo.boxes, photo.aspect);
    $('face-count').textContent = photo.boxes.length;
    $('face-live').hidden = true;
    $('face-edit').hidden = false;
};

$('face-save').onclick = async () =>
{
    if (draft === null || current === null)
    {
        return;
    }
    // a new photo asks everyone to mark again: say how many marked the old one (red-team review, 30 Nov 2026)
    const marked = draft.newVersion && photo !== null ? photoStats(photo.boxes, attendanceNow, photo.v).confirmed : 0;
    if (marked > 0 && !await ask(t('photoNewAsk').replace('{n}', marked), t('photoNewYes'), t('cancel'), true))
    {
        return;
    }
    $('face-save').disabled = true;
    try
    {
        const v = draft.newVersion ? (photo ? photo.v : 0) + 1 : photo.v;
        await store.savePhoto(current.id, { v: v, image: draft.image, boxes: editView.boxes, aspect: draft.aspect });
        await store.updateSession(current.id, { headcount: keptCount({ v: v, boxes: editView.boxes }, attendanceNow, Date.now()) });
        draft = null;
        drawPhotoButton();                  // "not saved" goes away at once; the count follows when the photo arrives
        $('face-edit').hidden = true;
        $('face-status').textContent = '';
        const goOn = attendanceStep;        // "Take attendance": the photo was step 1, the code is step 2
        closePhoto();                       // done: back to the lesson; the button now shows who marked
        toast(t('photoSaved'));
        if (goOn)
        {
            await setAttendance(true);
        }
        if (DEMO)
        {
            const sid = current.id;
            setTimeout(async () =>
            {
                if (await store.demoClass(sid, false) > 0)
                {
                    toast(t('demoClassMarked'));
                }
            }, DEMO_MARK_MS);
        }
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    finally
    {
        $('face-save').disabled = false;
    }
};

/**
 * The photo card of a lesson that ended. While the photo is still kept (the appeal time):
 * no new photo and no box editing, a line that says until when it is kept, and a button
 * to delete it now. After it was deleted: the numbers that were kept.
 */
function showKept()
{
    const ended = current !== null && current.endedAt !== null;
    if (ended)
    {
        closeCamera();
    }
    $('photo-take').hidden = ended;
    $('face-reedit').hidden = ended;
    $('photo-kept').hidden = !ended;
    $('photo-forget').hidden = !(ended && photo !== null);
    if (!ended)
    {
        return;
    }
    if (photo !== null)
    {
        $('photo-kept').textContent = t('photoUntil').replace('{date}', current.photoUntil ? when(current.photoUntil) : '');
        $('photo-kept').className = 'head-compare hint';
        return;
    }
    const kept = current.headcount && typeof current.headcount.count === 'number' ? current.headcount : null;
    if (kept === null)
    {
        $('photo-kept').textContent = t('photoNone');
        $('photo-kept').className = 'head-compare hint';
        return;
    }
    const cmp = compareWithScans(kept.count, kept.inPerson);
    const line = { match: 'headMatch', moreScans: 'headMoreScans', morePeople: 'headMorePeople' }[cmp.state];
    $('photo-kept').textContent = t(line).replace('{a}', kept.inPerson).replace('{b}', kept.count).replace('{d}', cmp.diff)
        + ' ' + t('photoKept').replace('{n}', kept.confirmed || 0);
    $('photo-kept').className = 'head-compare ' + (cmp.suspicious ? 'banner error' : (cmp.state === 'match' ? 'ok-text' : 'hint'));
}

$('photo-forget').onclick = async () =>
{
    if (current === null || photo === null)
    {
        return;
    }
    const lesson = current;
    if (!await ask(t('photoForgetAsk'), t('photoForget'), t('cancel'), true) || current === null || current.id !== lesson.id || photo === null)
    {
        return;
    }
    await store.forgetPhoto(current.id, keptCount(photo, attendanceNow, Date.now()));
    current = Object.assign({}, current, { photoUntil: null });
};

/**
 * Deletes the class photos whose appeal time has passed. There is no server code on the
 * free plan, so the lecturer's page does it whenever the list of lessons arrives.
 * @param {object[]} list - all lessons
 */
async function forgetOldPhotos(list)
{
    for (const id of photosToForget(list, Date.now()))
    {
        if (forgetting.has(id))
        {
            continue;
        }
        forgetting.add(id);
        try
        {
            const [old, attendance] = await Promise.all([photoOnce(id), store.loadAttendance([id])]);
            await store.forgetPhoto(id, old ? keptCount(old, Object.values(attendance[id] || {}), Date.now()) : null);
        }
        catch (e)
        {
            console.warn('old photo not deleted yet:', e.message);
        }
        forgetting.delete(id);
    }
}

/**
 * Reads a lesson's class photo once.
 * @param {string} sid - the lesson
 * @returns {Promise<?object>} the photo, or null when there is none
 */
function photoOnce(sid)
{
    return new Promise((resolve) =>
    {
        let stop = null;
        let done = false;
        stop = store.watchPhoto(sid, (p) =>
        {
            if (!done)
            {
                done = true;
                resolve(p);
                setTimeout(() => stop && stop(), 0);
            }
        });
    });
}

/**
 * Shows the saved photo with who chose which face.
 * @param {object|null} p - photo or null
 */
function showPhoto(p)
{
    photo = p;
    showKept();
    if (p === null)
    {
        $('face-live').hidden = true;
        return;
    }
    if (draft === null)
    {
        $('face-live').hidden = false;
    }
    if (watchView.img.src !== p.image)
    {
        watchView.setPhoto(p.image, p.boxes, p.aspect);
    }
    updatePhotoStats();
    drawRequests();
    autoCheckRequests();
}

/** Counters, names on the boxes and the "not in the photo" list. */
function updatePhotoStats()
{
    drawAttendanceRows();
    $('head-top').hidden = photo === null;
    if (photo === null)
    {
        $('n-head').textContent = '–';
        $('k-confirmed').textContent = '–';
        $('k-waiting').textContent = '';
        drawPhotoButton();
        return;
    }
    const st = photoStats(photo.boxes, attendanceNow, photo.v);
    $('n-head').textContent = st.faces;
    $('k-confirmed').textContent = st.confirmed;
    $('k-waiting').textContent = st.waiting > 0 ? t('kpiWaitingN').replace('{n}', st.waiting) : '';
    $('f-faces').textContent = st.faces;
    $('f-confirmed').textContent = st.confirmed;
    $('f-waiting').textContent = st.waiting;
    $('f-notfound').textContent = st.notFound;
    const labels = new Map();
    for (const [id, email] of claimsOf(attendanceNow, photo.v))
    {
        labels.set(id, displayName(email));
    }
    watchView.setLabels(labels);
    // The lecturer's check: students registered as in class against people counted in the photo.
    const scans = registered(attendanceNow);
    const cmp = compareWithScans(st.faces, scans);
    const line = { match: 'headMatch', moreScans: 'headMoreScans', morePeople: 'headMorePeople' }[cmp.state];
    // the same line twice: in the photo card, and at the top of the page, where the class
    // sees it on the board without scrolling ("registered 38, in the photo 32")
    for (const id of ['head-compare', 'head-top'])
    {
        $(id).textContent = t(line).replace('{a}', scans).replace('{b}', st.faces).replace('{d}', cmp.diff);
        $(id).className = 'head-compare ' + (cmp.suspicious ? 'banner error' : (cmp.state === 'match' ? 'ok-text' : 'hint'));
    }
    const missing = attendanceNow.filter((r) => r.photoV === photo.v && r.face === FACES.NOT_FOUND);
    fill($('not-found-list'), ...missing.map((r) => el('li', {}, [el('span', { class: 'grow', text: '⚠ ' + displayName(r.email) })])));
    $('not-found-box').hidden = missing.length === 0;
    drawPhotoButton();
}

/** The students' box requests: on the photo (dashed) and as a list with Approve / Reject. */
function drawRequests()
{
    const v = photo ? photo.v : -1;
    const open = requests.filter((r) => r.v === v && r.status !== 'ok');
    watchView.setExtra(open.map((r) => Object.assign({ label: displayName(r.email), state: r.status }, r.box)));
    $('req-box').hidden = open.length === 0;
    fill($('req-list'), ...open.map((r) =>
    {
        const check = aiChecks.get(r.email + '@' + r.at);
        let state = r.status === 'no' ? (r.reason || t('reject')) : '';
        if (check === 'checking')
        {
            state = t('aiChecking');
        }
        return el('li', {}, [
            el('span', { class: 'grow', text: displayName(r.email) }),
            el('span', { class: 'muted', text: state }),
            el('button', { class: 'small', text: t('approve'), onclick: () => store.resolveBoxRequest(current.id, r, true, 'lecturer', photo) }),
            el('button', { class: 'secondary small', text: t('reject'), onclick: () => store.resolveBoxRequest(current.id, r, false, 'lecturer', photo) })
        ]);
    }));
    drawPhotoButton();
}

/**
 * Decision (ours, 25 Nov 2026): Gemini checks a box a student placed himself. A person
 * there -> the box is added and given to the student; no person -> refused, and the
 * lecturer can still approve it. Without AI the lecturer decides.
 */
async function autoCheckRequests()
{
    if (!aiReady() || photo === null || !watchView.img.complete)
    {
        return;
    }
    for (const r of requests)
    {
        const key = r.email + '@' + r.at;
        if (r.status !== 'pending' || r.v !== photo.v || aiChecks.has(key))
        {
            continue;
        }
        aiChecks.set(key, 'checking');
        drawRequests();
        try
        {
            const answer = await checkRequest(watchView.img, r.box);
            aiChecks.set(key, answer);
            if (answer !== null)
            {
                await store.resolveBoxRequest(current.id, r, answer.person, (answer.person ? t('aiYes') : t('aiNo')) + ': ' + answer.reason, photo);
            }
        }
        catch (e)
        {
            aiChecks.set(key, null);              // left to the lecturer
        }
        drawRequests();
    }
}

/**
 * Tapping a box in the live photo: who chose it, and a button to free it.
 * @param {number} id - box id
 */
function showBoxInfo(id)
{
    const email = photo ? claimsOf(attendanceNow, photo.v).get(id) : null;
    if (!email)
    {
        $('box-info').hidden = true;
        return;
    }
    $('box-name').textContent = '#' + id + ' · ' + displayName(email);
    $('box-free').onclick = async () =>
    {
        await store.freeFace(current.id, photo.v, id, email);
        $('box-info').hidden = true;
    };
    $('box-info').hidden = false;
}

/**
 * Scales the photo down for storing (Firestore keeps documents under 1 MB); the faces are
 * searched in the full-size photo, where faces at the back still have enough pixels.
 * @param {File} file - the photo
 * @returns {Promise<{canvas:HTMLCanvasElement, full:HTMLCanvasElement, dataUrl:string}>} the photo
 */
async function shrink(file)
{
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const size = storedSize(bmp.width, bmp.height);
    const canvas = el('canvas', { width: size.w, height: size.h });
    canvas.getContext('2d').drawImage(bmp, 0, 0, size.w, size.h);
    const k = Math.min(1, FACES.DETECT_MAX_SIDE / Math.max(bmp.width, bmp.height));
    const full = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    full.getContext('2d').drawImage(bmp, 0, 0, full.width, full.height);
    let q = FACES.PHOTO_QUALITY;
    let dataUrl = canvas.toDataURL('image/jpeg', q);
    while (dataUrl.length > 900_000 && q > 0.35)
    {
        q -= 0.1;
        dataUrl = canvas.toDataURL('image/jpeg', q);
    }
    return { canvas: canvas, full: full, dataUrl: dataUrl };
}

// ---------------------------------------------------------------------
//  ATTENDANCE SHEET
// ---------------------------------------------------------------------

let lastSheet = null;
let lastAttendance = {};                       // what the sheet on the screen was built from: lesson id -> e-mail -> record
const SHEET_FIRST = 4;                         // first name, last name, ID, e-mail; then a column per lesson, then the total

/** Builds the sheet from all sessions and shows it. Each lesson's cell is a button: was he there? */
async function renderSheet()
{
    roster = await store.listRoster();
    const attendance = await store.loadAttendance(sessions.map((s) => s.id));
    lastAttendance = attendance;
    lastSheet = buildAttendanceSheet(roster, sessions, attendance);
    // On the screen (the Excel file keeps its own order, for Moodle): the name, the total, the lessons
    // newest first, then the ID and the e-mail (Maor, 30 Nov 2026, after the red-team review: on a
    // phone, and with many lessons, the marks were off the screen behind the ID and the e-mail)
    const n = lastSheet.lessons.length;
    const order = [...Array(n).keys()].reverse();
    const head = el('tr', {}, [
        el('th', { text: t('colName') }), el('th', { text: t('sheetTotal') }),
        ...order.map((k) => el('th', { class: 'lesson', 'data-sid': lastSheet.lessons[k], text: String(lastSheet.header[SHEET_FIRST + k]) })),
        el('th', { text: t('studentId') }), el('th', { text: t('email') })
    ]);
    const rows = lastSheet.rows.map((r) => el('tr', { 'data-find': [r[0], r[1], r[2], r[3]].join(' ').toLowerCase() }, [
        el('td', { class: 'name', text: (String(r[0]) + ' ' + String(r[1])).trim() || String(r[3]) }),
        el('td', { class: 'total', text: String(r[SHEET_FIRST + n]) }),
        ...order.map((k) =>
        {
            const mark = String(r[SHEET_FIRST + k]);
            return el('td', { class: 'cell ' + mark }, [sheetCell(r, lastSheet.lessons[k], mark)]);
        }),
        el('td', { class: 'mono', text: String(r[2]) }),
        el('td', { class: 'mono', text: String(r[3]) })
    ]));
    // under the students: registered / people in the photo / check, per lecture (the label is the file's 4th column)
    const label = { [CHECK.REGISTERED]: t('sheetRegistered'), [CHECK.IN_PHOTO]: t('sheetInPhoto'), [CHECK.RESULT]: t('sheetCheck') };
    const check = lastSheet.summary.map((r) => el('tr', {}, [
        el('td', { class: 'name', text: label[r[3]] || String(r[3]) }),
        el('td', {}),
        ...order.map((k) =>
        {
            const c = r[SHEET_FIRST + k];
            return el('td', { class: c === CHECK.MISMATCH ? 'mismatch' : '', 'data-sid': lastSheet.lessons[k],
                text: c === CHECK.MISMATCH ? t('sheetMismatch') : String(c) });
        }),
        el('td', {}), el('td', {})
    ]));
    fill($('sheet-table'), el('thead', {}, [head]), el('tbody', {}, rows), el('tfoot', {}, check));
    findInSheet();
    // "needs attention" above the table (an idea of Tzoofe, a classmate): from the fourth lesson on
    const low = lowAttendance(lastSheet);
    $('sheet-low').hidden = n < LOW.MIN_LESSONS || lastSheet.rows.length === 0;
    $('sheet-low').classList.toggle('warn', low.length > 0);
    $('sheet-low').textContent = low.length === 0 ? t('lowNone')
        : t('lowAttendance').replace('{list}', low.map((s) => s.name + ' ' + s.attended + '/' + s.of).join(' · '));
}

/** The search over the sheet (Maor, 30 Nov 2026): a name, an ID or an e-mail; the rest of the rows hide. */
function findInSheet()
{
    const words = $('sheet-find').value.trim().toLowerCase();
    let shown = 0;
    for (const tr of $('sheet-table').querySelectorAll('tbody tr'))
    {
        tr.hidden = words !== '' && !tr.dataset.find.includes(words);
        shown += tr.hidden ? 0 : 1;
    }
    $('sheet-found').textContent = words === '' ? '' : t('sheetFound').replace('{n}', shown);
}
$('sheet-find').addEventListener('input', findInSheet);

/**
 * One lesson's cell of the sheet: V, M or empty, as a button that asks "was he there?".
 * @param {(string|number)[]} row - the student's row of the sheet
 * @param {string} sid - the lesson of this column
 * @param {string} mark - 'V', 'M' or ''
 * @returns {HTMLElement} the button
 */
function sheetCell(row, sid, mark)
{
    const email = String(row[3]);
    const name = (String(row[0]) + ' ' + String(row[1])).trim() || email;
    const lesson = sessions.find((s) => s.id === sid);
    const state = { V: 'present', M: 'manual' }[mark] || 'absent';
    return el('button', {
        type: 'button', class: 'sheet-cell', 'data-sid': sid, 'data-email': email, 'data-state': state,
        'aria-label': name + ' · ' + (lesson ? lesson.title : '') + ': ' + t({ present: 'cellIsScanned', manual: 'cellIsManual', absent: 'cellIsAbsent' }[state]),
        title: t('cellChange'),
        onclick: () => editCell(name, sid, email)
    }, [SHEET_MARK[mark] || '·']);
}

/** On the screen a sign instead of a letter (Noam, 30 Nov: "instead of V an emoji"); the Excel file keeps V and M. */
const SHEET_MARK = Object.freeze({ V: '✅', M: '✍️' });

/**
 * The lecturer's answer for one student in one lesson (Maor, 30 Nov 2026: "as a teacher I
 * should be able to change someone's status if he was there or no"): a box with what is so
 * now and two answers. "Was there" marks him by hand, and answers his waiting "I was there"
 * with the same write; "was not there" takes his registration off, a scan too.
 * @param {string} name - the student's name
 * @param {string} sid - the lesson
 * @param {string} email - the student
 */
async function editCell(name, sid, email)
{
    const lesson = sessions.find((s) => s.id === sid);
    const title = lesson ? lesson.title : '';
    const rec = (lastAttendance[sid] || {})[email] || null;
    const marked = !attendanceChange(rec, true).change;
    let now = t('cellNone');
    if (rec && rec.status === STATUS.PRESENT)
    {
        now = t('cellScanned').replace('{time}', rec.scannedAt ? when(rec.scannedAt) : '');
    }
    else if (rec && rec.status === STATUS.MANUAL)
    {
        now = t('cellManual');
    }
    const picked = await choose({
        title: name + ' · ' + title + (lesson ? ' (' + when(lesson.startedAt) + ')' : ''),
        text: now,
        options: [
            { value: 'present', text: t('cellPresent'), now: marked },
            { value: 'absent', text: t('cellAbsent'), now: !marked, danger: marked }      // it deletes a registration: no main-button look
        ],
        nowWord: t('cellNow'),
        close: t('close')
    });
    if (picked === null)
    {
        return;
    }
    const change = attendanceChange(rec, picked === 'present');
    if (!change.change)
    {
        return;
    }
    try
    {
        const asked = change.write === STATUS.MANUAL ? await waitingAsk(sid, email) : null;
        if (asked)
        {
            await store.answerAsk(sid, asked, true);         // his "I was there" is answered by the same mark
        }
        else
        {
            await store.setAttendance(sid, email, change.write);
        }
        toast(t(change.write === null ? 'cellMarkedAbsent' : 'cellMarkedPresent').replace('{name}', name).replace('{lesson}', title));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
        return;
    }
    await renderSheet();
    const again = Array.from(document.querySelectorAll('#sheet-table .sheet-cell'))
        .find((b) => b.dataset.sid === sid && b.dataset.email === email);
    if (again)
    {
        again.classList.add('changed');
        again.focus({ preventScroll: true });
    }
}

/**
 * The student's request "I was there" that waits in a lesson, if any: from the home page's
 * cards when the lesson has one, otherwise one look at the lesson's requests.
 * @param {string} sid - the lesson
 * @param {string} email - the student
 * @returns {Promise<?object>} the waiting request, or null
 */
async function waitingAsk(sid, email)
{
    if (!store.canAsk)
    {
        return null;
    }
    const known = feedData.get(sid);
    const list = known ? known.asks : await firstAnswer((cb) => store.watchAsks(sid, cb));
    return (list || []).find((r) => r.email === email && r.status === 'pending') || null;
}

/**
 * The first answer of a watch; then the watch stops. After 3 seconds with no answer: [].
 * @param {function(function(*):void):function():void} watch - starts the watch, returns its stop
 * @returns {Promise<*>} the first answer
 */
function firstAnswer(watch)
{
    return new Promise((resolve) =>
    {
        let stop = null;
        let done = false;
        const finish = (value) =>
        {
            if (done)
            {
                return;
            }
            done = true;
            resolve(value);
            setTimeout(() => stop && stop(), 0);     // a store may answer before watch() returned its stop
        };
        stop = watch(finish);
        setTimeout(() => finish([]), 3000);
    });
}

$('sheet-refresh').onclick = renderSheet;
$('sheet-xlsx').onclick = async () =>
{
    if (lastSheet === null)
    {
        await renderSheet();
    }
    const bytes = writeXlsx('נוכחות', [lastSheet.header].concat(lastSheet.rows, lastSheet.summary));
    download(bytes, 'attendance-' + new Date().toISOString().slice(0, 10) + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
};

// ---------------------------------------------------------------------
//  CLASS LIST
// ---------------------------------------------------------------------

// The course's name (29 Nov 2026): typed once, shown on top of every student's course page.
store.watchCourse((c) =>
{
    if (document.activeElement !== $('course-name'))
    {
        $('course-name').value = c.name;
    }
});
$('course-save').onclick = async () =>
{
    const name = cleanCourseName($('course-name').value);
    $('course-save').disabled = true;
    try
    {
        await store.saveCourse({ name: name });
        $('course-name').value = name;
        $('course-status').textContent = t(name === '' ? 'courseCleared' : 'courseSaved');
        $('course-status').className = 'hint ok-text';
        $('course-home').classList.remove('secondary');           // saved: the next step is the course's home
    }
    catch (e)
    {
        $('course-status').textContent = t('error') + ': ' + e.message;
        $('course-status').className = 'warn-text';
    }
    $('course-save').disabled = false;
};

$('course-home').onclick = () =>
{
    $('course-home').classList.add('secondary');
    showTab('home');
    window.scrollTo({ top: 0 });
};

$('roster-file').onchange = async (ev) =>
{
    const file = ev.target.files[0];
    ev.target.value = '';               // the same file can be picked again after "cancel"
    if (!file)
    {
        return;
    }
    try
    {
        let rows;
        if (/\.xlsx$/i.test(file.name))
        {
            rows = await readXlsx(new Uint8Array(await file.arrayBuffer()));
        }
        else
        {
            rows = parseCsv(await file.text());
        }
        const fresh = rosterFromRows(rows);
        const old = await store.listRoster();
        const plan = importPlan(old, fresh);
        // what the file changes, before anything is saved; "add and update" keeps everyone else
        // (a student missing from the file keeps his place and his attendance in the sheet)
        const names = (list) => list.slice(0, 5).map((e) => (e.first + ' ' + e.last).trim() || e.email).join(', ') + (list.length > 5 ? '…' : '');
        const picked = old.length === 0 ? 'replace' : await choose({
            title: t('importTitle').replace('{file}', file.name),
            text: t('importSummary').replace('{s}', plan.students).replace('{t}', plan.staff).replace('{a}', plan.added.length)
                .replace('{k}', plan.kept.length) + (plan.missing.length > 0 ? ' ' + t('importMissing').replace('{n}', plan.missing.length).replace('{names}', names(plan.missing)) : ''),
            options: [
                { value: 'merge', text: t('importMerge') },
                { value: 'replace', text: t('importReplace').replace('{n}', plan.missing.length), danger: plan.missing.length > 0 }
            ],
            nowWord: '',
            close: t('cancel')
        });
        if (picked === null)
        {
            return;
        }
        const entries = picked === 'merge' ? mergeImport(old, fresh) : fresh;
        await store.saveRoster(entries);
        roster = entries;
        drawAttendanceRows();
        renderRoster();
        toast('✓ ' + t('importDone').replace('{a}', plan.added.length).replace('{n}', entries.filter((e) => !e.staff).length));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
};

/** Shows the class list. */
async function renderRoster()
{
    roster = await store.listRoster();
    const students = roster.filter((r) => !r.staff);
    $('roster-status').textContent = students.length + ' ' + t('rosterCount') + ' · ' + (roster.length - students.length) + ' ' + t('staff');
    fill($('roster-list'), ...roster.map((r) => el('li', {}, [
        el('span', { class: 'grow', text: r.first + ' ' + r.last }),
        el('span', { class: 'muted', text: r.email }),
        r.staff ? el('span', { class: 'badge manual', text: t('staff') }) : null,
        el('button', { class: 'secondary small', text: t('remove'), onclick: () => removeFromRoster(r.email) })
    ])));
}

/**
 * Removes one student from the class list (from our first SRS).
 * @param {string} email - student
 */
async function removeFromRoster(email)
{
    if (!await ask(t('removeAsk') + '\n' + email, t('remove'), t('cancel'), true))
    {
        return;
    }
    const now = await store.listRoster();               // read again: another lecturer may have changed it
    await store.saveRoster(now.filter((r) => r.email !== email));
    await renderRoster();
    drawAttendanceRows();
}

$('ra-add').onclick = async () =>
{
    const email = cleanEmail($('ra-email').value);
    if (email === '' || $('ra-first').value.trim() === '')
    {
        toast(t('newStudentNeed'), 'warn');
        return;
    }
    const entry = { first: $('ra-first').value.trim(), last: $('ra-last').value.trim(), id: $('ra-id').value.trim(), email: email, group: '', staff: false };
    await addToRoster(entry);
    for (const id of ['ra-first', 'ra-last', 'ra-id', 'ra-email'])
    {
        $(id).value = '';
    }
    await renderRoster();
    drawAttendanceRows();
};

// ---------------------------------------------------------------------
//  LECTURERS (the real site only)
// ---------------------------------------------------------------------
// Decision (ours, 29 Nov 2026): a lecturer is any Google account whose e-mail is on this
// list. A lecturer adds an e-mail and removes it right here; the security rules refuse
// removing one's own, so the list is never left empty (core/staff.js, firestore.rules).

/** Shows who opens the lecturer's page. */
async function renderLecturers()
{
    if (!STAFF_ON)
    {
        return;
    }
    $('staff-card').hidden = false;
    let rows;
    try
    {
        rows = await store.listLecturers();
    }
    catch (e)
    {
        $('staff-status').textContent = t('error') + ': ' + (e.code || e.message);
        return;
    }
    fill($('staff-list'), ...rows.map((r) => el('li', {}, [
        el('span', { class: 'grow', text: r.email || r.id }),
        r.me ? el('span', { class: 'badge present', text: t('staffMe') }) : null,
        r.email === '' ? el('span', { class: 'muted', text: t('staffByHand') }) : null,
        r.canRemove && r.addedBy ? el('span', { class: 'muted', dir: 'ltr', text: when(r.addedAt) }) : null,
        r.canRemove ? el('button', { class: 'secondary small', text: t('remove'), onclick: () => removeLecturer(r.email) }) : null
    ])));
}

/** Adds the typed e-mail to the lecturers. */
async function addLecturer()
{
    const email = cleanEmail($('staff-email').value);
    if (email === '')
    {
        $('staff-status').textContent = t('staffBadEmail');
        return;
    }
    $('staff-add').disabled = true;
    try
    {
        await store.addLecturer(email);
        $('staff-email').value = '';
        $('staff-status').textContent = t('staffAdded').replace('{email}', email);
    }
    catch (e)
    {
        $('staff-status').textContent = e.message === 'already' ? t('staffAlready').replace('{email}', email)
            : t('error') + ': ' + (e.code || e.message);
    }
    $('staff-add').disabled = false;
    await renderLecturers();
}

/**
 * Removes an account from the lecturers, after asking.
 * @param {string} email - the account
 */
async function removeLecturer(email)
{
    if (!await ask(t('staffRemoveAsk') + '\n' + email, t('remove'), t('cancel'), true))
    {
        return;
    }
    try
    {
        await store.removeLecturer(email);
        $('staff-status').textContent = t('staffRemoved').replace('{email}', email);
    }
    catch (e)
    {
        $('staff-status').textContent = t('error') + ': ' + (e.code || e.message);
    }
    await renderLecturers();
}

if (STAFF_ON)
{
    $('staff-add').onclick = addLecturer;
    $('staff-email').addEventListener('keydown', (ev) =>
    {
        if (ev.key === 'Enter')
        {
            addLecturer();
        }
    });
}

$('export-zip').onclick = async () =>
{
    $('export-zip').disabled = true;
    toast(t('exporting'));
    try
    {
        await exportEverything(store, sessions, roster);
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    finally
    {
        $('export-zip').disabled = false;
    }
};

// ---------------------------------------------------------------------
//  ASSIGNMENTS
// ---------------------------------------------------------------------
// Decision (28 Nov 2026): the lecturer gives an assignment the way it is
// really given: upload the PDF, set the deadline (it can be moved later).
// There is no AI on this side: the AI check is the student's tool, before
// submitting. Here the lecturer sees who submitted, on time or late, and
// gives the grade and feedback.

let assignments = [];
let currentAssignment = null;
let stopSubs = null;
let submissions = [];
let chosenPdf = null;            // {name, size, data (base64), text} of the file picked in the form

let assignmentsJson = '';
let submissionsJson = '';
const extData = new Map();      // assignment id -> {list, stop}: the requests for more time (decision 65)


$('a-pdf').onchange = async (ev) =>
{
    const file = ev.target.files[0];
    chosenPdf = null;
    $('a-drop').classList.remove('ready');
    if (!file)
    {
        return;
    }
    if (file.size > HW.PDF_MAX_BYTES)
    {
        ev.target.value = '';
        toast(t('pdfTooBig'), 'warn');
        return;
    }
    $('a-pdf-name').textContent = file.name;
    $('a-pdf-info').textContent = t('pdfReading');
    try
    {
        const buffer = await file.arrayBuffer();
        const { pdfText } = await import('./pdf-text.js');
        const read = await pdfText(buffer, HW.REQUIREMENTS_CHARS);
        chosenPdf = { name: file.name, size: file.size, data: bytesToBase64(new Uint8Array(buffer)), text: read.text };
        $('a-drop').classList.add('ready');
        $('a-pdf-info').textContent = t('pdfPages').replace('{n}', read.pages).replace('{kb}', Math.max(1, Math.round(file.size / 1024)));
        if (read.text.length < MIN_SHEET_CHARS)
        {
            toast(t('pdfNoText'), 'warn');
        }
        if ($('a-title').value.trim() === '')
        {
            $('a-title').value = titleFromFile(file.name);
        }
    }
    catch (e)
    {
        ev.target.value = '';
        $('a-pdf-name').textContent = t('choosePdf');
        $('a-pdf-info').textContent = t('choosePdfHint');
        toast(t('pdfBad'), 'error');
    }
};

$('a-create').onclick = async () =>
{
    if (chosenPdf === null)
    {
        toast(t('needPdf'), 'warn');
        return;
    }
    const title = $('a-title').value.trim() || titleFromFile(chosenPdf.name);
    const dueAt = dueFromInputs($('a-due').value, $('a-due-time').value);
    $('a-create').disabled = true;
    $('a-status').textContent = t('publishing');
    try
    {
        await store.createAssignment({
            title: title, requirements: chosenPdf.text, due: $('a-due').value, dueAt: dueAt,
            pdf: { name: chosenPdf.name, size: chosenPdf.size, data: chosenPdf.data }
        });
        chosenPdf = null;
        $('a-pdf').value = '';
        $('a-title').value = '';
        $('a-due').value = '';
        $('a-due-time').value = DEFAULT_DUE_TIME;
        $('a-drop').classList.remove('ready');
        $('a-pdf-name').textContent = t('choosePdf');
        $('a-pdf-info').textContent = t('choosePdfHint');
        $('a-status').textContent = '';
        toast('✓ ' + t('published'));
    }
    catch (e)
    {
        $('a-status').textContent = t('error') + ': ' + e.message;
    }
    $('a-create').disabled = false;
};

/**
 * The list of assignments. The "Update" panels are kept between redraws (decision 87), so a
 * note or a name being typed stays, and the place being typed in keeps the keyboard.
 */
function drawAssignmentList()
{
    const active = document.activeElement;
    const keep = active && active.closest && active.closest('#a-list .a-panel') ? active : null;
    const range = keep && typeof keep.selectionStart === 'number' ? [keep.selectionStart, keep.selectionEnd] : null;
    fill($('a-list'), ...assignments.map(assignmentRow));
    if (keep && document.contains(keep) && document.activeElement !== keep)
    {
        keep.focus();
        if (range)
        {
            keep.setSelectionRange(range[0], range[1]);
        }
    }
}

/**
 * One assignment in the list: title, deadline, what was added to it, open the PDF, "Update"
 * (name and deadline, files, notes to the class: decision 87), see submissions.
 * @param {object} a - assignment
 * @returns {Element} row
 */
function assignmentRow(a)
{
    const due = dueMs(a);
    const p = panelOf(a);
    const open = currentAssignment !== null && currentAssignment.id === a.id;
    const waiting = waitingFirst(extsOf(a.id)).length;
    const nFiles = assignmentFiles(a).length;
    const nNotes = assignmentNotes(a).length;
    const added = [
        nFiles > 0 ? '📎 ' + (nFiles === 1 ? t('asgFilesOne') : t('asgFilesN').replace('{n}', nFiles)) : '',
        nNotes > 0 ? '📝 ' + (nNotes === 1 ? t('asgNotesOne') : t('asgNotesN').replace('{n}', nNotes)) : ''
    ].filter((x) => x !== '').join(' · ');
    const update = el('button', {
        class: 'secondary small a-update', type: 'button', 'aria-expanded': String(!p.node.hidden), text: '✏️ ' + t('asgUpdate'),
        onclick: () =>
        {
            p.node.hidden = !p.node.hidden;
            update.setAttribute('aria-expanded', String(!p.node.hidden));
            if (!p.node.hidden)
            {
                p.title.focus();
            }
        }
    });
    return el('div', { class: 'a-item' + (open ? ' open' : ''), 'data-aid': a.id }, [
        el('div', { class: 'row' }, [
            el('b', { class: 'grow', text: a.title }),
            waiting > 0 ? el('button', {
                type: 'button', class: 'note-chip ask lit', onclick: () => openAssignment(a)
            }, [el('span', { 'aria-hidden': 'true', text: '🙋' }), ' ' + t('extWaiting').replace('{n}', waiting)]) : null,
            el('span', { class: 'badge ' + (due === 0 ? '' : timeLeft(a, Date.now()).state), text: due === 0 ? t('noDue') : when(due) })
        ]),
        added !== '' ? el('p', { class: 'a-added muted', text: added }) : null,
        el('div', { class: 'row a-actions' }, [
            a.pdf ? el('button', { class: 'secondary small', text: 'PDF', title: t('openPdf'), onclick: () => showPdf(a) }) : null,
            update,
            el('button', { class: 'small', text: t('submissions'), onclick: () => openAssignment(a) })
        ]),
        p.node
    ]);
}

// ---------------------------------------------------------------------
//  An assignment changes after it is published (decision 87)
// ---------------------------------------------------------------------
// Maor, 30 Nov 2026 (evening): "the lecturer should be able to change the date and add files
// even if he already started, and add notes and things like that". The "Update" panel of an
// assignment: its name and deadline (a moved deadline is told to the class as a note), its
// files, and notes to the class (published, edited, deleted). Students see all of it on the
// assignment's card.

const panels = new Map();          // assignment id -> its "Update" panel, kept between redraws

/** The words of a problem with a file. */
const FILE_PROBLEM = { 'file-empty': 'fileEmpty', 'file-too-big': 'fileTooBig', 'too-many-files': 'tooManyFiles' };

/**
 * The "Update" panel of an assignment, made once and refreshed with the assignment's news.
 * @param {object} a - assignment
 * @returns {object} the panel: node, its fields, and the assignment it shows
 */
function panelOf(a)
{
    let p = panels.get(a.id);
    if (!p)
    {
        p = makePanel(a.id);
        panels.set(a.id, p);
    }
    refreshPanel(p, a);
    return p;
}

/**
 * Makes the "Update" panel of an assignment (hidden until "Update" is pressed).
 * @param {string} aid - assignment
 * @returns {object} the panel
 */
function makePanel(aid)
{
    const p = { aid: aid, a: null, dirty: false, editing: null };
    const touched = () =>
    {
        p.dirty = true;
    };
    p.title = el('input', { type: 'text', maxlength: 200, 'aria-label': t('assignmentTitle'), oninput: touched });
    p.date = el('input', { type: 'date', 'aria-label': t('due'), oninput: touched });
    p.time = el('input', { type: 'time', 'aria-label': t('dueTime'), oninput: touched });
    p.save = el('button', { class: 'small', type: 'button', text: t('save'), onclick: () => saveNameAndDue(p) });
    p.files = el('ul', { class: 'list a-files' });
    p.fileInput = el('input', { type: 'file', multiple: true, hidden: true, onchange: (ev) => addFiles(p, ev.target) });
    p.notes = el('ul', { class: 'list a-notes' });
    p.note = el('textarea', { rows: 3, maxlength: UPDATES.NOTE_MAX, placeholder: t('asgNotePlaceholder'), 'aria-label': t('asgNotes'),
        onkeydown: (ev) =>
        {
            if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))
            {
                ev.preventDefault();
                publishNote(p);
            }
            else if (ev.key === 'Escape' && p.editing !== null)
            {
                stopEditingNote(p);
            }
        } });
    p.publish = el('button', { class: 'small a-note-publish', type: 'button', text: t('asgNotePublish'), onclick: () => publishNote(p) });
    p.cancel = el('button', { class: 'secondary small', type: 'button', text: t('cancel'), hidden: true, onclick: () => stopEditingNote(p) });
    p.node = el('div', { class: 'a-panel', hidden: true }, [
        el('p', { class: 'hint', text: t('asgUpdateHint') }),
        el('h4', { text: t('asgNameDue') }),
        p.title,
        el('div', { class: 'row due-edit' }, [p.date, p.time, p.save]),
        el('h4', { text: '📎 ' + t('asgFiles') }),
        p.files,
        el('div', { class: 'row wrap a-file-add' }, [
            el('label', { class: 'btn secondary small' }, ['📎 ' + t('asgAddFile'), p.fileInput]),
            el('small', { class: 'muted', text: t('asgFileHint') })
        ]),
        el('h4', { text: '📝 ' + t('asgNotes') }),
        p.note,
        el('div', { class: 'row' }, [p.publish, p.cancel]),
        p.notes
    ]);
    return p;
}

/**
 * Shows the assignment's name, deadline, files and notes in its panel. A name or a deadline
 * being typed is not replaced, nor a note being written.
 * @param {object} p - the panel
 * @param {object} a - the assignment, as it is now
 */
function refreshPanel(p, a)
{
    p.a = a;
    if (!p.dirty)
    {
        const inputs = dueInputs(dueMs(a));
        p.title.value = a.title;
        p.date.value = inputs.date;
        p.time.value = inputs.time || DEFAULT_DUE_TIME;
    }
    const files = assignmentFiles(a);
    fill(p.files, ...(files.length > 0 ? files.map((f) => el('li', { class: 'a-file' }, [
        el('button', {
            class: 'secondary small a-file-open', type: 'button', text: '📎 ' + f.name,
            onclick: () => openAssignmentFile(store, a.id, f).catch(() => toast(t('fileBad'), 'error'))
        }),
        el('small', { class: 'muted grow', dir: 'ltr', text: sizeWords(f.size) + ' · ' + when(f.at) }),
        el('button', { class: 'danger small', type: 'button', text: t('asgFileRemove'), 'aria-label': t('asgFileRemove') + ': ' + f.name, onclick: () => removeFile(p, f) })
    ])) : [el('li', { class: 'muted', text: t('asgNoFiles') })]));
    const notes = assignmentNotes(a);
    if (p.editing !== null && !notes.some((n) => n.id === p.editing))
    {
        stopEditingNote(p);                       // the note being changed was deleted
    }
    const now = Date.now();
    fill(p.notes, ...(notes.length > 0 ? notes.map((n) => noteItem(n, now, [
        n.kind === 'note' ? el('button', { class: 'secondary small', type: 'button', text: t('commentEdit'), onclick: () => editNote(p, n) }) : null,
        el('button', { class: 'danger small', type: 'button', text: t('commentDelete'), onclick: () => deleteNote(p, n) })
    ].filter((b) => b !== null))) : [el('li', { class: 'muted', text: t('asgNoNotes') })]));
}

/**
 * Saves the name and the deadline; a deadline that moved is told to the class as a note.
 * @param {object} p - the panel
 */
async function saveNameAndDue(p)
{
    const a = p.a;
    const from = dueMs(a);
    const to = dueFromInputs(p.date.value, p.time.value);
    const title = p.title.value.trim().slice(0, 200) || a.title;
    p.save.disabled = true;
    try
    {
        await store.updateAssignment(a.id, { title: title, due: p.date.value, dueAt: to });
        p.dirty = false;
        if (to !== from)
        {
            await store.addAssignmentNote(a.id, { kind: 'due', from: from, to: to });
            toast('✓ ' + t('asgDueToldClass'));
        }
        else
        {
            toast('✓ ' + t('asgSaved'));
        }
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    p.save.disabled = false;
}

/**
 * Adds the files picked to the assignment, one after the other.
 * @param {object} p - the panel
 * @param {HTMLInputElement} input - the file picker
 */
async function addFiles(p, input)
{
    const picked = Array.from(input.files || []);
    input.value = '';
    let count = assignmentFiles(p.a).length;
    for (const file of picked)
    {
        const problem = fileProblem(file, count);
        if (problem !== '')
        {
            toast(t(FILE_PROBLEM[problem]) + ': ' + file.name, 'warn');
            continue;
        }
        toast(t('asgFileAdding').replace('{name}', file.name));
        try
        {
            const data = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
            await store.addAssignmentFile(p.aid, { name: file.name, size: file.size, type: file.type, data: data });
            count++;
            toast('✓ ' + t('asgFileAdded').replace('{name}', file.name));
        }
        catch (e)
        {
            toast(t(FILE_PROBLEM[e.message] || 'error') + ': ' + file.name, 'error');
        }
    }
}

/**
 * Takes a file off the assignment, after asking.
 * @param {object} p - the panel
 * @param {{id:string, name:string}} f - the file
 */
async function removeFile(p, f)
{
    if (!await ask(t('asgFileRemoveAsk').replace('{name}', f.name), t('asgFileRemove'), t('cancel'), true))
    {
        return;
    }
    try
    {
        await store.removeAssignmentFile(p.aid, f.id);
        toast('✓ ' + t('asgFileRemoved'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
}

/**
 * Publishes the note written in the panel, or saves the change of the note being edited.
 * @param {object} p - the panel
 */
async function publishNote(p)
{
    const text = p.note.value.trim();
    if (text === '')
    {
        p.note.focus();
        return;
    }
    p.publish.disabled = true;
    try
    {
        if (p.editing !== null)
        {
            await store.editAssignmentNote(p.aid, p.editing, text);
            toast('✓ ' + t('asgNoteSaved'));
        }
        else
        {
            await store.addAssignmentNote(p.aid, { text: text });
            toast('✓ ' + t('asgNotePublished'));
        }
        stopEditingNote(p);
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
    p.publish.disabled = false;
}

/**
 * Puts a note into the box to be changed ("Save the change", "Cancel").
 * @param {object} p - the panel
 * @param {{id:string, text:string}} n - the note
 */
function editNote(p, n)
{
    p.editing = n.id;
    p.note.value = n.text;
    p.publish.textContent = t('asgNoteSaveEdit');
    p.cancel.hidden = false;
    p.note.focus();
}

/**
 * Empties the note box and leaves editing.
 * @param {object} p - the panel
 */
function stopEditingNote(p)
{
    p.editing = null;
    p.note.value = '';
    p.publish.textContent = t('asgNotePublish');
    p.cancel.hidden = true;
}

/**
 * Deletes a note, after asking.
 * @param {object} p - the panel
 * @param {{id:string}} n - the note
 */
async function deleteNote(p, n)
{
    if (!await ask(t('asgNoteDeleteAsk'), t('commentDelete'), t('cancel'), true))
    {
        return;
    }
    try
    {
        await store.deleteAssignmentNote(p.aid, n.id);
        toast('✓ ' + t('asgNoteDeleted'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
}

/**
 * Opens an assignment's PDF in a new tab.
 * @param {object} a - assignment
 */
async function showPdf(a)
{
    try
    {
        await openPdf(store, a);
    }
    catch (e)
    {
        toast(t('pdfBad'), 'error');
    }
}

/**
 * Shows the submissions of one assignment.
 * @param {object} a - assignment
 */
function openAssignment(a)
{
    currentAssignment = a;
    $('a-subs-card').hidden = false;
    drawAssignmentList();
    if (stopSubs)
    {
        stopSubs();
    }
    submissionsJson = '';
    stopSubs = store.watchSubmissions(a.id, (list) =>
    {
        const json = JSON.stringify(list);
        if (json === submissionsJson)
        {
            return;
        }
        submissionsJson = json;
        submissions = list;
        drawSubmissions();
    });
    drawExtensions();
    $('a-subs-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/**
 * The requests for more time of an assignment (followed from the list of assignments).
 * @param {string} aid - the assignment
 * @returns {object[]} its requests
 */
function extsOf(aid)
{
    const d = extData.get(aid);
    return d ? d.list : [];
}

/**
 * A student's request for more time, when there is one.
 * @param {string} aid - the assignment
 * @param {string} email - the student
 * @returns {?object} the request
 */
function extOf(aid, email)
{
    return extsOf(aid).find((r) => r.email === email) || null;
}

/** Follows the requests for more time of every assignment of the list (lit on its row). */
function followExtensions()
{
    if (!store.canAsk)
    {
        return;
    }
    const keep = new Set(assignments.map((a) => a.id));
    for (const [aid, d] of extData)
    {
        if (!keep.has(aid))
        {
            d.stop();
            extData.delete(aid);
        }
    }
    for (const a of assignments)
    {
        if (!extData.has(a.id))
        {
            const d = { list: [], json: '[]', stop: () => {}, first: true };
            extData.set(a.id, d);
            d.stop = store.watchExtensions(a.id, (list) =>
            {
                announceRequests(list, 'ext', a.title, d.first);
                d.first = false;
                const json = JSON.stringify(list);
                if (json === d.json)
                {
                    return;
                }
                d.json = json;
                d.list = list;
                drawInbox();
                drawAssignmentList();
                if (currentAssignment !== null && currentAssignment.id === a.id)
                {
                    drawExtensions();
                    drawSubmissions();               // "late" now follows his own deadline
                }
            });
        }
    }
}

/** The open assignment's requests for more time: yes with a new deadline for this student, or no. */
function drawExtensions()
{
    const a = currentAssignment;
    const list = a ? extsOf(a.id) : [];
    const waiting = waitingFirst(list);
    const done = list.filter((r) => r.status !== 'pending');
    $('ext-box').hidden = list.length === 0;
    $('ext-box').classList.toggle('lit', waiting.length > 0);
    fill($('ext-list'), ...waiting.map((r) =>
    {
        const start = dueInputs(suggestedDue(a, Date.now()));
        const date = el('input', { type: 'date', value: start.date, 'aria-label': t('extNewDue') });
        const time = el('input', { type: 'time', value: start.time || DEFAULT_DUE_TIME, 'aria-label': t('dueTime') });
        return el('li', { class: 'ask-item' }, [
            el('div', { class: 'grow' }, [
                el('b', { text: displayName(r.email) !== r.email ? displayName(r.email) : r.name || r.email }),
                el('small', { class: 'muted', text: ' · ' + when(r.at) }),
                el('p', { class: 'ask-note', dir: 'auto', text: '“' + r.note + '”' }),
                el('div', { class: 'row ext-due' }, [el('label', { class: 'check', text: t('extNewDue') }), date, time])
            ]),
            el('div', { class: 'row ask-actions' }, [
                el('button', {
                    type: 'button', class: 'small', text: t('extApprove'),
                    onclick: () => answerExtension(r, true, dueFromInputs(date.value, time.value))
                }),
                el('button', { type: 'button', class: 'secondary small', text: t('askDecline'), onclick: () => answerExtension(r, false) })
            ])
        ]);
    }), ...done.map((r) => el('li', { class: 'ask-item done' }, [
        el('span', { class: 'grow', text: displayName(r.email) !== r.email ? displayName(r.email) : r.name || r.email }),
        el('span', {
            class: 'badge ' + (r.status === 'ok' ? 'manual' : 'over'),
            text: r.status === 'ok' ? t('extGiven').replace('{date}', when(r.until)) : t('askDeclined')
        })
    ])));
}

/**
 * Answers a request for more time.
 * @param {object} r - the request
 * @param {boolean} ok - give more time
 * @param {number} [until] - the student's new deadline (ms)
 */
async function answerExtension(r, ok, until)
{
    const a = currentAssignment;
    if (a === null)
    {
        return;
    }
    if (ok && !(until > dueMs(a)))
    {
        toast(t('extLater'), 'warn');            // more time = a later deadline than the class's
        return;
    }
    try
    {
        await store.answerExtension(a.id, r.email, ok, until);
        toast(ok ? '✓ ' + t('extGivenToast') : t('askDeclinedToast'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
}

/** Draws the submissions card: the count, each submission, and who did not submit yet. */
function drawSubmissions()
{
    const a = currentAssignment;
    const students = roster.filter((r) => !r.staff);
    $('a-current').textContent = t('submissions') + ' · ' + a.title;
    $('a-count').textContent = t('submittedCount').replace('{a}', submissions.length).replace('{b}', students.length);
    const sorted = submissions.slice().sort((x, y) => sentAt(y) - sentAt(x));
    fill($('a-subs'), ...(sorted.length > 0 ? sorted.map(submissionCard) : [el('p', { class: 'att-empty', text: t('noSubmissions') })]));
    const missing = notSubmitted(roster, submissions);
    $('a-missing-box').hidden = missing.length === 0;
    $('a-missing-title').textContent = t('notSubmittedYet').replace('{n}', missing.length);
    $('a-missing').textContent = missing.map((r) => r.first + ' ' + r.last).join(' · ');
}

/**
 * When a submission arrived: the server's time when known, the phone's otherwise.
 * @param {object} s - submission
 * @returns {number} ms
 */
function sentAt(s)
{
    return s.receivedAt || s.submittedAt || 0;
}

/**
 * "On time" or "late by 3 hours" for a submission.
 * @param {object} a - assignment
 * @param {object} s - submission
 * @returns {Element} badge
 */
function timingBadge(a, s)
{
    const late = lateBy(withPersonalDue(a, extOf(a.id, s.email)), sentAt(s));      // his own deadline, if he got more time
    if (late === 0)
    {
        return el('span', { class: 'badge present', text: t('onTime') });
    }
    const by = span(late);
    return el('span', { class: 'badge over', text: t('lateBy').replace('{n}', by.n).replace('{unit}', t('unit_' + by.unit)) });
}

/**
 * "His own deadline: 06.12, 23:59" next to a submission of a student who got more time, so
 * a submission after the class's date that says "on time" explains itself (review of 30 Nov).
 * @param {object} a - assignment
 * @param {string} email - the student
 * @returns {?Element} the badge, or null
 */
function ownDeadline(a, email)
{
    const mine = withPersonalDue(a, extOf(a.id, email));
    if (!mine.extended)
    {
        return null;
    }
    return el('span', { class: 'badge manual', text: t('ownDue') + ': ' + when(dueMs(mine)) });
}

/**
 * Builds the card of one submission: when, link and files, grade and feedback.
 * @param {object} s - submission
 * @returns {Element} card
 */
function submissionCard(s)
{
    const grade = el('input', { type: 'number', min: 0, max: 100, value: s.grade !== undefined && s.grade !== null ? s.grade : '', 'aria-label': t('grade') });
    const feedback = el('textarea', { rows: 2, 'aria-label': t('feedback') });
    feedback.value = s.feedback || '';
    const names = (s.files || []).map((f) => f.name).join(', ');
    return el('div', { class: 'comment sub' }, [
        el('div', { class: 'meta' }, [
            el('b', { text: displayName(s.email) }),
            timingBadge(currentAssignment, s),
            ownDeadline(currentAssignment, s.email),
            // sent again after the grade: the grade below belongs to the earlier work (30 Nov 2026)
            s.gradedAt && sentAt(s) > s.gradedAt ? el('span', { class: 'badge over', text: t('resubmittedAfterGrade') }) : null,
            el('span', { text: when(sentAt(s)) })
        ]),
        safeLink(s.repoUrl),
        names ? el('p', { class: 'muted', text: names }) : null,
        s.pdf ? el('p', {}, [el('button', {
            class: 'secondary small', type: 'button', text: t('openSubPdf').replace('{name}', s.pdf.name || 'PDF'),
            onclick: () => openSubmissionPdf(store, currentAssignment.id, s.email, s.pdf.name).catch(() => toast(t('pdfBad'), 'error'))
        })]) : null,
        el('div', { class: 'row' }, [el('label', { class: 'check', text: t('grade') }), grade]),
        el('label', { text: t('feedback') }),
        feedback,
        el('p', {}, [el('button', {
            class: 'small', text: t('save'),
            onclick: async () =>
            {
                try
                {
                    await store.updateSubmission(currentAssignment.id, s.email, {
                        grade: grade.value === '' ? null : Number(grade.value), feedback: feedback.value.trim(),
                        gradedAt: grade.value === '' ? null : Date.now()
                    });
                    toast('✓ ' + t('gradeSaved'));
                }
                catch (e)
                {
                    toast(t('error') + ': ' + e.message, 'error');      // never a "saved" that was not
                }
            }
        })])
    ]);
}

// ---------------------------------------------------------------------
//  LOW-LEVEL HELPERS
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
//  HOME: ONE FEED OF THE LESSONS (decision 65)
// ---------------------------------------------------------------------
// Maor, 30 Nov 2026: "in the home page he sees the cards of the lessons and there he sees a
// note that lights up". The newest lessons are cards; each card has a note for what waits in
// it: requests to answer (lit until answered), students' questions and private notes (lit when
// new since the lecturer last opened the lesson), and whether the summary is ready.
const FEED_MAX = 12;                         // lessons with cards (older ones: a plain list)
const SEEN_KEY = 'smartclass-seen';          // lesson id -> when the lecturer last opened it (ms)
const feedData = new Map();                  // lesson id -> {comments, asks, stops}
let feedDrawing = false;
const heardRequests = new Set();             // requests this page already knew: only a new one is announced

/**
 * Announces the requests that arrived since the list was last seen (decision 67): a toast, and
 * a notification when the page is behind other apps. The first list of a lesson only fills the set.
 * @param {object[]} list - requests {email, name, status, at}
 * @param {string} where - 'ask' (to be marked) or 'ext' (more time)
 * @param {string} title - the lesson's or the assignment's name
 * @param {boolean} first - the first list of this lesson or assignment
 */
function announceRequests(list, where, title, first)
{
    for (const r of list.filter((x) => x.status === 'pending'))
    {
        const key = where + '/' + title + '/' + r.email + '/' + r.at;
        if (!heardRequests.has(key))
        {
            heardRequests.add(key);
            if (!first)
            {
                const name = roster.some((x) => x.email === r.email) ? displayName(r.email) : r.name || r.email;
                notify(onBoard(t(where === 'ask' ? 'notifyAsk' : 'notifyExt').replace('{name}', name).replace('{title}', title)));
            }
        }
    }
}

/**
 * When the lecturer last opened each lesson on this device.
 * @returns {Object<string, number>} lesson id -> ms
 */
function seenTimes()
{
    try
    {
        return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {};
    }
    catch (e)
    {
        return {};
    }
}

/**
 * Remembers that the lecturer looked at a lesson now (its notes are no longer new).
 * @param {string} sid - the lesson
 */
function markSeen(sid)
{
    try
    {
        const all = seenTimes();
        all[sid] = Date.now();
        localStorage.setItem(SEEN_KEY, JSON.stringify(all));
    }
    catch (e)
    {
        // a private window: the notes just stay lit
    }
    drawFeedSoon();
    drawCardsSoon();
}

/** Draws the feed once, after the changes that arrive together (the demo store calls back many times). */
function drawFeedSoon()
{
    if (feedDrawing)
    {
        return;
    }
    feedDrawing = true;
    Promise.resolve().then(() =>
    {
        feedDrawing = false;
        drawFeed();
    });
}

/** Follows the comments and requests of the lessons that have cards; stops for the others. */
function renderPastSessions()
{
    const withCards = sessions.slice(0, FEED_MAX);
    const keep = new Set(withCards.map((s) => s.id));
    for (const [sid, d] of feedData)
    {
        if (!keep.has(sid))
        {
            d.stops.forEach((stop) => stop());
            feedData.delete(sid);
        }
    }
    for (const s of withCards)
    {
        if (!feedData.has(s.id))
        {
            const d = { comments: [], asks: [], stops: [] };
            feedData.set(s.id, d);
            d.stops.push(store.watchComments(s.id, (list) =>
            {
                d.comments = list;
                drawFeedSoon();
            }));
            if (store.canAsk)
            {
                let first = true;
                d.stops.push(store.watchAsks(s.id, (list) =>
                {
                    d.asks = list;
                    announceRequests(list, 'ask', s.title, first);
                    first = false;
                    drawFeedSoon();
                }));
            }
        }
    }
    drawFeedSoon();
}

/**
 * Everything that waits for the lecturer, on the home page (Maor, 30 Nov 2026: one place to
 * see and answer it, also while a lesson is live): the requests to be marked of the recent
 * lessons (answered right here), and the requests for more time (opened in their assignment,
 * where the new date is chosen). The home tab shows how many wait.
 */
function drawInbox()
{
    const items = [];
    for (const s of sessions.slice(0, FEED_MAX))
    {
        const d = feedData.get(s.id);
        for (const r of d ? d.asks.filter((x) => x.status === 'pending') : [])
        {
            items.push({ at: r.at || 0, node: el('li', { class: 'inbox-item' }, [
                el('span', { class: 'grow' }, [
                    el('b', { text: '🙋 ' + displayName(r.email) }), ' · ', el('span', { text: t('inboxAsk').replace('{title}', s.title) }),
                    r.note ? el('span', { class: 'ask-note', dir: 'auto', text: '“' + r.note + '”' }) : null
                ]),
                el('span', { class: 'row ask-actions' }, [
                    el('button', { type: 'button', class: 'small', text: t('askApprove'), onclick: () => answerAsk(r, true, s.id) }),
                    el('button', { type: 'button', class: 'secondary small', text: t('askDecline'), onclick: () => answerAsk(r, false, s.id) })
                ])
            ]) });
        }
    }
    for (const a of assignments)
    {
        const d = extData.get(a.id);
        for (const r of d ? d.list.filter((x) => x.status === 'pending') : [])
        {
            items.push({ at: r.at || 0, node: el('li', { class: 'inbox-item' }, [
                el('span', { class: 'grow' }, [
                    el('b', { text: '⏳ ' + displayName(r.email) }), ' · ', el('span', { text: t('inboxExt').replace('{title}', a.title) }),
                    r.note ? el('span', { class: 'ask-note', dir: 'auto', text: '“' + r.note + '”' }) : null
                ]),
                el('button', { type: 'button', class: 'secondary small', text: t('inboxOpen'), onclick: () =>
                {
                    showTab('assignments');
                    openAssignment(a);
                } })
            ]) });
        }
    }
    items.sort((x, y) => x.at - y.at);              // the one waiting longest first
    $('inbox-card').hidden = items.length === 0;
    fill($('inbox-list'), ...items.map((x) => x.node));
    $('home-count').hidden = items.length === 0;
    $('home-count').textContent = String(items.length);
    $('home-count').setAttribute('aria-label', t('inboxCount').replace('{n}', items.length));
}

/** The home page: a card per lesson (newest first) with its lit notes, then the older lessons. */
function drawFeed()
{
    $('past-box').hidden = sessions.length === 0;
    const seen = seenTimes();
    const live = openLesson(sessions, Date.now());
    // a lesson is open: the home page says so, with the way to it; a new lesson waits until it ends
    $('home-live').hidden = live === null;
    $('home-live-text').textContent = live === null ? '' : t('homeLive').replace('{title}', live.title);
    $('new-lesson-card').hidden = live !== null;
    drawInbox();
    fill($('past-sessions'), ...sessions.slice(0, FEED_MAX).map((s) =>
    {
        const d = feedData.get(s.id) || { comments: [], asks: [] };
        const n = lessonNotes(d.comments, d.asks, seen[s.id] || 0);
        const chip = (cls, lit, icon, text) => el('span', { class: 'note-chip ' + cls + (lit ? ' lit' : '') }, [
            el('span', { 'aria-hidden': 'true', text: icon }), ' ' + text]);
        const isLive = live !== null && live.id === s.id;
        return el('button', {
            type: 'button', class: 'feed-card' + (isLive ? ' live' : '') + (n.waiting > 0 ? ' needs' : ''), 'data-sid': s.id,
            onclick: () =>
            {
                openLive(sessions.find((x) => x.id === s.id) || s);
                showTab('live');
            }
        }, [
            el('span', { class: 'feed-top' }, [
                el('span', { class: 'feed-name' }, [el('b', { text: s.title }), el('small', { text: when(s.startedAt) })]),
                isLive ? el('span', { class: 'badge open', text: t('lessonNowBadge') }) : null
            ]),
            el('span', { class: 'feed-notes' }, [
                n.waiting > 0 ? chip('ask', true, '🙋', t('feedWaiting').replace('{n}', n.waiting)) : null,
                n.questions > 0 ? chip('q', n.newQuestions, '💬', t('feedQuestions').replace('{n}', n.questions)) : null,
                n.notes > 0 ? chip('pn', n.newNotes, '📝', t('feedNotes').replace('{n}', n.notes)) : null,
                s.summary ? chip('sum', false, '✨', t('feedSummary')) : null,
                n.waiting + n.questions + n.notes === 0 && !s.summary ? el('span', { class: 'muted feed-quiet', text: t('feedQuiet') }) : null
            ]),
            // the newest question or note itself, so a missed one is seen from here (never on the projector)
            n.latest === null ? null : el('span', { class: 'feed-latest' + (n.latest.isNew ? ' lit' : '') }, [
                el('span', { 'aria-hidden': 'true', text: n.latest.question ? '💬 ' : '📝 ' }),
                el('span', { class: 'sr-only', text: t(n.latest.question ? 'feedLatestQ' : 'feedLatestN') + ': ' }),
                el('bdi', { text: '"' + n.latest.text + '"' })            // its own direction: an English question in a Hebrew page
            ]),
            el('span', { class: 'feed-go', 'aria-hidden': 'true', text: t('openLesson') + ' ›' })
        ]);
    }));
    const older = sessions.slice(FEED_MAX);
    $('older-box').hidden = older.length === 0;
    fill($('older-sessions'), ...older.map((s) => el('li', {}, [
        el('span', { class: 'grow', text: s.title }),
        el('span', { class: 'muted', text: when(s.startedAt) }),
        el('button', { class: 'secondary small', text: t('openLesson'), onclick: () =>
        {
            openLive(s);
            showTab('live');
        } })
    ])));
}

/**
 * The open lesson's requests to be marked: the waiting ones first, each with its note and
 * yes / no; the answered ones below, with the answer.
 * @param {object[]} list - the lesson's requests (watchAsks)
 */
function drawAsks(list)
{
    const waiting = waitingFirst(list);
    const done = list.filter((r) => r.status !== 'pending');
    $('asks-card').hidden = list.length === 0;
    $('asks-card').classList.toggle('lit', waiting.length > 0);
    const who = (r) => (roster.some((x) => x.email === r.email) ? displayName(r.email) : r.name || r.email);
    fill($('ask-list'), ...waiting.map((r) => el('li', { class: 'ask-item' }, [
        el('div', { class: 'grow' }, [
            el('b', { text: who(r) }), el('small', { class: 'muted', text: ' · ' + when(r.at) }),
            el('p', { class: 'ask-note', dir: 'auto', text: '“' + r.note + '”' })
        ]),
        el('div', { class: 'row ask-actions' }, [
            el('button', { type: 'button', class: 'small', text: t('askApprove'), onclick: () => answerAsk(r, true) }),
            el('button', { type: 'button', class: 'secondary small', text: t('askDecline'), onclick: () => answerAsk(r, false) })
        ])
    ])), ...done.map((r) => el('li', { class: 'ask-item done' }, [
        el('span', { class: 'grow', text: who(r) }),
        el('span', { class: 'badge ' + (r.status === 'ok' ? 'manual' : 'over'), text: t(r.status === 'ok' ? 'askApproved' : 'askDeclined') })
    ])));
}

/**
 * Answers a request to be marked: yes marks the student by hand (in one write with the answer).
 * @param {object} r - the request
 * @param {boolean} ok - mark him
 */
async function answerAsk(r, ok, sid = current === null ? null : current.id)
{
    if (sid === null)
    {
        return;
    }
    try
    {
        await store.answerAsk(sid, r, ok);
        toast(ok ? '✓ ' + t('askApprovedToast') : t('askDeclinedToast'));
    }
    catch (e)
    {
        toast(t('error') + ': ' + e.message, 'error');
    }
}

/**
 * Makes a link only for http(s) URLs: a student could type "javascript:..." as the
 * repository link, and that must never become clickable code on the lecturer's page.
 * @param {string} url - submitted link
 * @returns {Element|null} a paragraph with the link (or plain text), or null when empty
 */
function safeLink(url)
{
    if (!url)
    {
        return null;
    }
    if (!/^https?:\/\//i.test(url))
    {
        return el('p', { class: 'muted', text: url });
    }
    return el('p', {}, [el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: url })]);
}

/**
 * Returns "first last" for an email on the list, or the email itself.
 * @param {string} email - student email
 * @returns {string} name
 */
function displayName(email)
{
    const r = roster.find((x) => x.email === email);
    return r ? r.first + ' ' + r.last : email;
}

/**
 * Returns a default lecture title with today's date.
 * @returns {string} title
 */
function defaultTitle()
{
    return (lang() === 'en' ? 'Lesson ' : 'שיעור ') + new Date().toLocaleDateString(lang() === 'en' ? 'en-GB' : 'he-IL');
}

// ---------------------------------------------------------------------
//  THE COURSE'S LINKS AND SYLLABUS (decision 92)
// ---------------------------------------------------------------------
// Maor, 30 Nov 2026: "a link to the Zoom recordings, and other links, like WhatsApp, mail etc., and a
// syllabus spot". A row per link (a name and the link, e-mail or phone), the syllabus's link and its
// text; "Save" keeps them for the students' course page. A change made on another device fills the
// form only while this one has no unsaved typing.
let infoDirty = false;

/**
 * One row of the links form.
 * @param {{label:string, url:string}} link - its name and link ('' for a new row)
 * @returns {HTMLElement} the row
 */
function infoRow(link)
{
    const row = el('div', { class: 'row info-row' });
    const label = el('input', { type: 'text', class: 'info-label', maxlength: String(INFO.LABEL_MAX), placeholder: t('infoLabel'), 'aria-label': t('infoLabel') });
    const url = el('input', { type: 'text', class: 'grow info-url', dir: 'ltr', autocomplete: 'off', placeholder: t('infoUrl'), 'aria-label': t('infoUrl') });
    label.value = link.label || '';
    url.value = (link.url || '').replace(/^mailto:/, '');
    label.oninput = () => (infoDirty = true);
    url.oninput = () => (infoDirty = true);
    const remove = el('button', { type: 'button', class: 'secondary small', text: '✕', 'aria-label': t('infoRemove'), title: t('infoRemove'), onclick: () =>
    {
        row.remove();
        infoDirty = true;
        $('info-add').disabled = $('info-rows').children.length >= INFO.LINKS_MAX;
    } });
    fill(row, label, url, remove);
    return row;
}

/**
 * Fills the form from what is kept (unless the lecturer is typing).
 * @param {{links:object[], syllabusUrl:string, syllabusText:string}} info - the kept information
 */
function drawInfo(info)
{
    $('info-count').textContent = info.links.length > 0 ? '· ' + t('infoCount').replace('{n}', info.links.length) : '';
    if (infoDirty)
    {
        return;
    }
    fill($('info-rows'), ...(info.links.length > 0 ? info.links : [{ label: '', url: '' }]).map(infoRow));
    $('info-add').disabled = $('info-rows').children.length >= INFO.LINKS_MAX;
    $('syl-url').value = info.syllabusUrl || '';
    $('syl-text').value = info.syllabusText || '';
}

if (typeof store.watchCourseInfo === 'function')
{
    store.watchCourseInfo(store.course, drawInfo);
}
$('syl-url').oninput = () => (infoDirty = true);
$('syl-text').oninput = () => (infoDirty = true);
$('info-add').onclick = () =>
{
    $('info-rows').appendChild(infoRow({ label: '', url: '' }));
    $('info-add').disabled = $('info-rows').children.length >= INFO.LINKS_MAX;
    $('info-rows').lastChild.querySelector('.info-label').focus();
};
$('info-save').onclick = async () =>
{
    const rows = [...$('info-rows').querySelectorAll('.info-row')];
    rows.forEach((r) => r.classList.remove('bad'));
    $('syl-url').classList.remove('bad');
    $('info-save').disabled = true;
    try
    {
        await store.saveCourseInfo({
            links: rows.map((r) => ({ label: r.querySelector('.info-label').value, url: r.querySelector('.info-url').value })),
            syllabusUrl: $('syl-url').value, syllabusText: $('syl-text').value
        }, store.course);
        infoDirty = false;
        $('info-status').textContent = t('infoSaved');
        $('info-status').className = 'hint grow ok-text';
    }
    catch (e)
    {
        if (e.message === 'bad-link')
        {
            (e.rows || []).forEach((i) => rows[i] && rows[i].classList.add('bad'));
            $('syl-url').classList.toggle('bad', e.syllabus === true);
            $('info-status').textContent = t('infoBad');
            const first = (e.rows || []).length > 0 ? rows[e.rows[0]].querySelector('.info-url') : $('syl-url');
            first.focus();
        }
        else
        {
            $('info-status').textContent = t('error') + ': ' + e.message;
        }
        $('info-status').className = 'hint grow warn-text';
    }
    finally
    {
        $('info-save').disabled = false;
    }
};

/**
 * Checks that the built-in AI is set up; otherwise says so (no key to type).
 * @returns {boolean} true when AI can be used
 */
function requireAi()
{
    if (!aiReady())
    {
        toast(t('aiMissing'), 'warn');
        return false;
    }
    return true;
}

// ---------------------------------------------------------------------
//  START
// ---------------------------------------------------------------------
// The lessons and the assignments are watched LAST, when every part of the page above
// exists. The demo store calls back at once, inside this call; watching earlier ran the
// first drawing before the rest of this file was ready (a page reloaded in the middle of
// a lesson then showed an empty list).

let landed = false;              // the first list of lessons arrived (the page chose its first tab)
store.watchSessions((all) =>
{
    // a practice lesson belongs to a student trying the demo on this device: not the lecturer's
    const list = all.filter((s) => !s.practice);
    sessions = list;
    renderPastSessions();
    refreshSummaryTab();
    forgetOldPhotos(list);
    endLeftOpen(list);
    const open = openLesson(list, Date.now());
    const first = !landed;
    landed = true;
    if (current === null && open)
    {
        openLive(open);
        if (first)
        {
            showTab('live');            // the page was opened during a lesson: the lesson first
        }
    }
    else if (current !== null)
    {
        const fresh = list.find((s) => s.id === current.id);
        if (fresh)
        {
            const justEnded = current.endedAt === null && fresh.endedAt !== null;
            current = fresh;
            drawCodeCard();
            if (justEnded)
            {
                showEnded();            // ended from another device, or by itself
            }
            showKept();
        }
    }
});

// The demo and local stores call back on every change of the data; the lists are redrawn
// only when they really changed, so a deadline or a grade being typed is not wiped.
store.watchAssignments((list) =>
{
    const json = JSON.stringify(list);
    if (json === assignmentsJson)
    {
        return;
    }
    assignmentsJson = json;
    assignments = list;
    followExtensions();
    $('a-empty').hidden = list.length > 0;
    drawAssignmentList();
    if (currentAssignment !== null)
    {
        const again = list.find((a) => a.id === currentAssignment.id);
        if (again)
        {
            currentAssignment = again;               // the deadline may have moved: redraw on time / late
            drawSubmissions();
        }
    }
});
