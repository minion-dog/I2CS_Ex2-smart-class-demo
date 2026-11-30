// =====================================================================
//  homework.js - the student's assignments (phone first)
// =====================================================================
// Decision (ours, 28 Nov 2026): the AI check is the STUDENT's tool. The student lets the
// AI go over their work against the assignment sheet (the PDF the lecturer uploaded) and
// against what the rest of the class did (anonymous sentences only), sees what is met,
// partly done or missing, and fixes it. The lecturer never sees it: the lecturer sees the
// submission itself, whether it was on time, and gives the grade.
// Decision (Maor, 29 Nov 2026): "in the assignment he can send and look at his review from
// the AI". Submitting runs the AI's review of exactly what was submitted, and the review is
// KEPT (assignments/{a}/reviews/{e-mail}), so the student reads it again later, on any of his
// devices; a resubmission before the deadline gets a new review. "AI check without
// submitting" reviews work that was not submitted yet. A submission may hold one PDF: its
// text goes to the AI, the PDF itself to the lecturer.
// Idea of Maayan Cohen (29 Nov 2026): before any work reaches the AI, the student's ID
// number, e-mail, phone and name are taken out of it (core/privacy.js), and the student is
// told what was taken out.
//
// Each card: the deadline, the lecturer's notes, open the PDF and the lecturer's files, GitHub
// link, files and/or a PDF, "Submit", "AI check without submitting", my submission's status, and
// the AI's review.
// Decision 87 (Maor, 30 Nov 2026): the lecturer changes an assignment after it is published: its
// notes to the class (newest first, "new" for two days, a notification when one comes while the
// page is open), a moved deadline ("📅 The deadline moved: from ... to ...") and the files he adds
// show on the card.

import { el, fill, toast, when, notify, ask } from './dom.js';
import { t, lang } from './i18n.js';
import { openPdf, openSubmissionPdf, openAssignmentFile } from './pdf-open.js';
import { assignmentNotes, assignmentFiles } from '../core/assignment-updates.js';
import { noteItem, sizeWords } from './asg-view.js';
import { initAi, aiReady, aiSource, chat, AI } from '../ai/ai.js';
import { checkPrompt, submissionText } from '../ai/prompts.js';
import { fetchRepoFiles } from '../ai/github.js';
import { HW, STATUS, dueMs, lateBy, timeLeft, span, checksUsed, parseCheck, checkScore, bytesToBase64 } from '../core/assignments.js';
import { stripPersonal, removedCount } from '../core/privacy.js';
import { stillToDo } from '../core/course.js';
import { withPersonalDue } from '../core/requests.js';
import { askBox } from './asks.js';

/** The files a submission may hold: a PDF, or code and text (read as text). */
const WORK_TYPES = '.pdf,application/pdf,text/*,.txt,.md,.java,.py,.c,.h,.cpp,.hpp,.cc,.cs,.js,.mjs,.cjs,.ts,.jsx,.tsx,.html,.css,.json,.xml,.kt,.kts,.swift,.go,.rs,.rb,.php,.sql,.sh,.ipynb,.gradle,.yml,.yaml,.csv';

/** Total size of the text files a student may attach (they are stored with the submission). */
const MAX_UPLOAD_BYTES = 500 * 1024;
/** The largest PDF a submission may hold (kept in pieces; the rules allow up to 3 MB). */
const MAX_PDF_BYTES = 2.5 * 1024 * 1024;
/** How much of a PDF's text goes to the AI. */
const PDF_TEXT_CHARS = 60000;
/** How often the "time left" labels are refreshed. */
const TICK_MS = 60000;

/**
 * Starts the assignments tab.
 * @param {object} store - data layer
 * @param {{uid:string, email:string}} user - the signed-in student
 * @param {Element} list - where the cards go
 * @param {{shows?:function(object):boolean, label?:function(object):string}} [options] - shows: which assignments
 *        the page shows now (a student in several courses picks one, or all of them; decision 64);
 *        label: the course's name on the card ('' = none: one course is shown)
 * @returns {{redraw:function():void}} redraw: show the cards again after "shows" changed
 */
export function setupHomework(store, user, list, options = {})
{
    const cards = new Map();          // assignment id -> {json, node, stops[], tick}
    const shows = options.shows || (() => true);
    const label = options.label || (() => '');
    let latest = [];                  // every assignment of the student's courses
    initAi(store).catch(() => false);

    /** Puts the cards of the shown assignments in the list. */
    const draw = () =>
    {
        const shown = latest.filter((a) => shows(a) && cards.has(a.id));
        for (const a of shown)
        {
            const tag = cards.get(a.id).node.querySelector('.course-tag');
            if (tag)
            {
                tag.textContent = label(a);         // "all my courses": each card says its course
                tag.hidden = tag.textContent === '';
            }
        }
        fill(list, ...(shown.length > 0 ? shown.map((a) => cards.get(a.id).node)
            : [el('p', { class: 'att-empty', text: t('noAssignments') })]));
    };

    // The demo and local stores call back on EVERY change of the data, also unrelated ones.
    // A card is rebuilt only when its own assignment changed, so a link being typed or a
    // check in progress is never wiped by, say, another student's comment.
    store.watchAssignments((assignments) =>
    {
        const keep = new Set(assignments.map((a) => a.id));
        for (const [id, c] of cards)
        {
            if (!keep.has(id))
            {
                c.stops.forEach((stop) => stop());
                cards.delete(id);
            }
        }
        for (const a of assignments)
        {
            const json = JSON.stringify(a);
            const old = cards.get(a.id);
            if (old && old.json === json)
            {
                continue;
            }
            if (old)
            {
                old.stops.forEach((stop) => stop());
                // a note that came while the page is open (decision 87): a moved deadline is one too
                const had = new Set(assignmentNotes(JSON.parse(old.json)).map((n) => n.id));
                if (assignmentNotes(a).some((n) => !had.has(n.id)))
                {
                    notify(t('newAsgNote') + ': ' + a.title);
                }
            }
            const made = { json: json, node: null, stops: [], tick: null };
            made.node = card(a, made, old ? old.node : null);
            cards.set(a.id, made);
        }
        latest = assignments;
        draw();
    });
    setInterval(() => cards.forEach((c) => c.tick && c.tick()), TICK_MS);
    const api = { redraw: draw };

    /**
     * Builds the card of one assignment.
     * @param {object} a - assignment
     * @param {{stops:function[], tick:?function}} slot - keeps the card's live listeners and its clock
     * @param {?Element} before - the card being replaced (its typed link is carried over)
     * @returns {Element} card
     */
    function card(a, slot, before)
    {
        const watchers = slot.stops;
        const repo = el('input', { type: 'url', dir: 'ltr', placeholder: 'https://github.com/…', 'aria-label': t('repoUrl') });
        if (before)
        {
            repo.value = before.querySelector('input[type=url]').value;
        }
        // a PDF or code / text files: a Word file or a picture would reach the AI as gibberish (red-team review)
        const files = el('input', { type: 'file', multiple: true, accept: WORK_TYPES, 'aria-label': t('files') });
        const left = el('span', { class: 'badge' });
        const quota = el('p', { class: 'hint' });
        const result = el('div', { class: 'check-out' });
        const mine = el('div');
        const checkBtn = el('button', { class: 'secondary', type: 'button', text: t('checkBtn') });
        const submitBtn = el('button', { type: 'button', text: t('submit') });
        const busy = { running: false };          // a review runs in this card: the kept one waits
        // the card itself, first: the live answers below already mark it "to do" or not
        const node = el('div', { class: 'card hw-card', 'data-todo': stillToDo(a, null, Date.now()) ? '1' : '0' });
        checkBtn.onclick = () => runCheck(a, repo, files, result, checkBtn, busy);
        submitBtn.onclick = () => submit(a, repo, files, submitBtn, result, checkBtn, busy, resubmitWarning);
        /**
         * The warning before a submission that replaces a graded one, or turns an on-time one late
         * (Maor, 30 Nov 2026, after the red-team review: the old grade stayed on the new work).
         * @returns {string} the text's key ('resubmitGraded' or 'resubmitLate'), '' when there is nothing to say
         */
        function resubmitWarning()
        {
            const mine = lastRows ? lastRows[0] : null;
            if (!mine)
            {
                return '';
            }
            if (mine.grade !== undefined && mine.grade !== null)
            {
                return 'resubmitGraded';
            }
            const wasOnTime = lateBy(personal(), mine.receivedAt || mine.submittedAt) === 0;
            return wasOnTime && lateBy(personal(), Date.now()) > 0 ? 'resubmitLate' : '';
        }
        // "more time, please" (decision 65): a yes gives this student his own deadline
        let ext = null;
        let lastRows = null;
        const personal = () => withPersonalDue(a, ext);
        const dueLine = el('p', { class: 'muted' });
        const drawDue = () =>
        {
            const due = dueMs(personal());
            dueLine.textContent = due > 0 ? t('due') + ': ' + when(due) + (personal().extended ? ' · ' + t('extYours') : '') : t('noDue');
        };
        const extBox = askBox({
            label: t('askNoteLabel'), open: '🙋 ' + t('extOpen'), again: t('askAgain'), placeholder: t('extPlaceholder'),
            waiting: t('extWaitingStudent'), no: t('extNo'), ok: (r) => t('extOk').replace('{date}', when(r.until)),
            send: (note) => store.askExtension(a.id, note)
        });
        const drawExt = () => extBox.draw(ext, Boolean(store.canAsk && dueMs(a) > 0 && !(lastRows && lastRows[0])));

        const drawLeft = () =>
        {
            const state = timeLeft(personal(), Date.now());
            left.className = 'badge ' + state.state;
            left.hidden = state.state === 'none';
            if (state.state === 'over')
            {
                left.textContent = t('dueOver');
            }
            else if (state.state !== 'none')
            {
                const s = span(state.ms);
                left.textContent = t('timeLeft').replace('{n}', s.n).replace('{unit}', t('unit_' + s.unit));
            }
        };
        drawLeft();
        slot.tick = drawLeft;

        // the AI's last review of my work, kept for me (from any of my devices)
        watchers.push(store.watchReview(a.id, (review) =>
        {
            if (!busy.running)
            {
                drawReview(result, review);
            }
        }));
        watchers.push(store.watchChecks(a.id, (counter) =>
        {
            const n = Math.max(0, HW.CHECKS_PER_DAY - checksUsed(counter, Date.now()));
            quota.textContent = t('checkHint') + ' ' + t('checksLeft').replace('{n}', n);
        }));

        let lastGrade;                        // undefined until the first answer: the grade at page load is not "new"
        watchers.push(store.watchSubmissions(a.id, (rows) =>
        {
            const s = rows[0];
            const grade = s && s.grade !== undefined && s.grade !== null ? String(s.grade) : null;
            if (lastGrade !== undefined && grade !== null && grade !== lastGrade)
            {
                notify(t('newGrade') + ': ' + a.title);           // the lecturer graded while the page is open
            }
            lastGrade = grade;
            lastRows = rows;
            drawMine();
            drawExt();
        }));
        if (store.canAsk)
        {
            watchers.push(store.watchMyExtension(a.id, (r) =>
            {
                ext = r;
                drawDue();
                drawLeft();
                drawMine();
                drawExt();
            }));
        }

        /** My submission: when it came, on time or late (by my own deadline), its PDF, grade and feedback. */
        function drawMine()
        {
            const s = lastRows ? lastRows[0] : null;
            const grade = s && s.grade !== undefined && s.grade !== null ? String(s.grade) : null;
            node.dataset.todo = stillToDo(personal(), s || null, Date.now()) ? '1' : '0';    // counted on top of the course page
            if (!s)
            {
                fill(mine);
                return;
            }
            if (!repo.value && s.repoUrl)
            {
                repo.value = s.repoUrl;
            }
            submitBtn.textContent = t('resubmit');
            const at = s.receivedAt || s.submittedAt;
            const late = lateBy(personal(), at);
            const by = span(late);
            fill(mine, el('div', { class: 'my-sub' }, [
                el('p', {}, [
                    el('span', { class: 'badge ' + (s.pending ? 'pending' : 'present'), text: t('submitted') }),
                    ' ',
                    late > 0 ? el('span', { class: 'badge over', text: t('lateBy').replace('{n}', by.n).replace('{unit}', t('unit_' + by.unit)) })
                        : (dueMs(personal()) > 0 ? el('span', { class: 'badge present', text: t('onTime') }) : null),
                    ' ' + when(at)
                ]),
                s.pdf ? el('p', {}, [el('button', {
                    class: 'secondary small', type: 'button', text: t('openMyPdf').replace('{name}', s.pdf.name || 'PDF'),
                    onclick: () => openSubmissionPdf(store, a.id, user.email, s.pdf.name).catch(() => toast(t('pdfBad'), 'error'))
                })]) : null,
                grade !== null ? el('p', {}, [el('b', { text: t('grade') + ': ' + s.grade })]) : null,
                s.feedback ? el('p', { text: t('feedback') + ': ' + s.feedback }) : null
            ]));
        }

        drawDue();
        drawExt();
        // what the lecturer added after publishing (decision 87): his notes, newest first, and his files
        const notes = assignmentNotes(a);
        const extra = assignmentFiles(a);
        const now = Date.now();
        [
            el('div', { class: 'row' }, [el('h2', { class: 'grow', text: a.title }), el('span', { class: 'chip course-tag', hidden: true }), left]),
            dueLine,
            extBox.node,
            notes.length > 0 ? el('div', { class: 'hw-notes' }, [
                el('h3', { text: '📝 ' + t('asgNotesStudent') }),
                el('ul', { class: 'list hw-note-list' }, notes.map((n) => noteItem(n, now)))
            ]) : null,
            a.pdf ? el('p', {}, [el('button', {
                class: 'secondary', type: 'button', text: t('openPdf'),
                onclick: () => openPdf(store, a).catch(() => toast(t('pdfBad'), 'error'))
            })]) : null,
            extra.length > 0 ? el('div', { class: 'hw-files' }, [
                el('h3', { text: '📎 ' + t('asgFilesStudent') }),
                el('ul', { class: 'list hw-file-list' }, extra.map((f) => el('li', {}, [
                    el('button', {
                        class: 'secondary small', type: 'button', text: '📎 ' + f.name,
                        onclick: () => openAssignmentFile(store, a.id, f).catch(() => toast(t('fileBad'), 'error'))
                    }),
                    el('small', { class: 'muted', dir: 'ltr', text: sizeWords(f.size) })
                ])))
            ]) : null,
            !a.pdf && a.requirements ? el('details', {}, [
                el('summary', { text: t('requirements') }), el('p', { style: 'white-space:pre-wrap', text: a.requirements })
            ]) : null,
            el('label', { text: t('repoUrl') }), repo,
            el('label', { text: t('files') }), files,
            el('div', { class: 'row hw-actions' }, [submitBtn, checkBtn]),
            el('p', { class: 'hint', text: t('privacyNote') }),
            quota,
            mine,
            result
        ].forEach((c) => c && node.append(c));
        return node;
    }

    /**
     * "AI check without submitting": reviews the work in the form, without submitting it.
     * @param {object} a - assignment
     * @param {HTMLInputElement} repo - URL field
     * @param {HTMLInputElement} filesInput - file picker
     * @param {Element} out - where the review goes
     * @param {HTMLButtonElement} button - the check button
     * @param {{running:boolean}} busy - the card's "a review is running"
     */
    async function runCheck(a, repo, filesInput, out, button, busy)
    {
        if (!aiReady() && !await initAi(store))
        {
            toast(t('aiMissing'), 'warn');
            return;
        }
        const url = repo.value.trim();
        const picked = await readWork(filesInput);
        if (picked === null)
        {
            return;
        }
        if (url === '' && picked.files.length === 0 && picked.pdf === null)
        {
            toast(t('checkNeedWork'), 'warn');
            return;
        }
        button.disabled = true;
        await review(a, url, picked, 'draft', out, busy);
        button.disabled = false;
    }

    /**
     * Reviews work with the AI and keeps the review for the student.
     * Before the work goes to the AI, the personal details are taken out of it (idea of
     * Maayan Cohen): ID numbers, e-mails, phone numbers and the student's name.
     * @param {object} a - assignment
     * @param {string} url - GitHub link, or ''
     * @param {{files:{name:string,text:string}[], pdf:?object}} picked - from readWork
     * @param {string} kind - 'submitted' (what was just submitted) | 'draft' (not submitted)
     * @param {Element} out - where the review goes
     * @param {{running:boolean}} busy - the card's "a review is running"
     */
    async function review(a, url, picked, kind, out, busy)
    {
        const say = (key) => fill(out, el('p', { class: 'hint working', role: 'status', text: t(key) }));
        busy.running = true;
        try
        {
            say('checkReading');
            let work = picked.files.slice();
            if (picked.pdf !== null)
            {
                work.push({ name: picked.pdf.name, text: await pdfAsText(picked.pdf) });
            }
            if (url !== '')
            {
                work = work.concat(await fetchRepoFiles(url));
            }
            if (work.length === 0)
            {
                throw new Error('empty-work');
            }
            if (aiSource() !== AI.SOURCE_PROXY)
            {
                await store.takeCheck(a.id);              // through the Worker, the Worker counts the check itself
            }
            say('checkThinking');
            const clean = stripPersonal(submissionText(work), { name: user.name, email: user.email });
            const peers = await store.classDigest(a.id).catch(() => []);
            const answer = await chat(checkPrompt(a.title, a.requirements, clean.text, peers, lang(), kind), { json: true, check: a.id });
            const check = parseCheck(answer);
            if (check === null)
            {
                throw new Error('unreadable');
            }
            const kept = { kind: kind, check: check, removed: clean.removed, at: Date.now() };
            drawReview(out, kept);
            try
            {
                await store.saveReview(a.id, kept);
            }
            catch (e)
            {
                console.warn('the review was shown but not kept:', e.message);
            }
            if (check.summary !== '')
            {
                store.saveDigest(a.id, check.summary).catch(() => {});   // my anonymous sentence, for the class comparison
            }
        }
        catch (e)
        {
            fill(out, el('p', { class: 'banner error', text: checkError(e) }));
        }
        busy.running = false;
    }

    /**
     * Reads the form, submits, and then lets the AI review exactly what was submitted.
     * @param {object} a - assignment
     * @param {HTMLInputElement} repo - URL field
     * @param {HTMLInputElement} filesInput - file picker
     * @param {HTMLButtonElement} button - the submit button
     * @param {Element} out - where the review goes
     * @param {HTMLButtonElement} checkButton - the other button (off while the review runs)
     * @param {{running:boolean}} busy - the card's "a review is running"
     * @param {function():string} [warning] - the key of what to ask before sending again ('' = nothing)
     */
    async function submit(a, repo, filesInput, button, out, checkButton, busy, warning)
    {
        const picked = await readWork(filesInput);
        if (picked === null)
        {
            return;
        }
        const url = repo.value.trim();
        if (url === '' && picked.files.length === 0 && picked.pdf === null)
        {
            toast(t('checkNeedWork'), 'warn');
            return;
        }
        if (url !== '' && !/^https?:\/\/.+/i.test(url))
        {
            toast(t('repoUrl') + ': https://…', 'warn');
            return;
        }
        const warn = warning ? warning() : '';
        if (warn !== '' && !await ask(t(warn), t('resubmitYes'), t('cancel')))
        {
            return;
        }
        button.disabled = true;
        checkButton.disabled = true;
        try
        {
            await store.submit(a.id, {
                repoUrl: url, files: picked.files,
                pdf: picked.pdf ? { name: picked.pdf.name, size: picked.pdf.size, data: picked.pdf.data } : null
            });
            toast('✓ ' + t('submitted'));
            filesInput.value = '';
            if (aiReady() || await initAi(store))
            {
                await review(a, url, picked, 'submitted', out, busy);
            }
            else
            {
                fill(out, el('p', { class: 'banner', text: t('reviewOff') }));
            }
        }
        catch (e)
        {
            toast(t('error') + ': ' + e.message, 'error');
        }
        button.disabled = false;
        checkButton.disabled = false;
    }
    return api;
}

/**
 * Reads the picked files: text files as text, and at most one PDF (kept whole for the
 * lecturer; its text is read only when the AI reviews it).
 * @param {HTMLInputElement} input - file picker
 * @returns {Promise<{files:{name:string, text:string}[], pdf:?{name:string, size:number, data:string, bytes:Uint8Array}}|null>}
 *          the work, or null when it is too big or has two PDFs (the user was told)
 */
async function readWork(input)
{
    const files = [];
    let pdf = null;
    let total = 0;
    for (const f of input.files)
    {
        if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf')
        {
            if (pdf !== null)
            {
                toast(t('onePdf'), 'warn');
                return null;
            }
            if (f.size > MAX_PDF_BYTES)
            {
                toast(t('subPdfTooBig'), 'warn');
                return null;
            }
            const bytes = new Uint8Array(await f.arrayBuffer());
            pdf = { name: f.name, size: f.size, data: bytesToBase64(bytes), bytes: bytes };
            continue;
        }
        total += f.size;
        if (total > MAX_UPLOAD_BYTES)
        {
            toast(t('filesTooBig'), 'warn');
            return null;
        }
        files.push({ name: f.name, text: await f.text() });
    }
    return { files: files, pdf: pdf };
}

/**
 * The text of a submitted PDF, for the AI (pdf.js is loaded only now: it is large).
 * @param {{bytes:Uint8Array}} pdf - from readWork
 * @returns {Promise<string>} the text, or a note when the PDF has no text (a scan)
 */
async function pdfAsText(pdf)
{
    try
    {
        const { pdfText } = await import('./pdf-text.js');
        const read = await pdfText(pdf.bytes.buffer, PDF_TEXT_CHARS);
        return read.text.trim() !== '' ? read.text : '(this PDF has no text that can be read: it is probably a scan)';
    }
    catch (e)
    {
        return '(this PDF could not be read)';
    }
}

/**
 * A message the student can act on, for an error of the check.
 * @param {Error} e - what went wrong
 * @returns {string} text
 */
function checkError(e)
{
    const m = String(e && e.message ? e.message : e);
    if (m.includes('check-limit'))
    {
        return t('checkLimit');
    }
    if (m === 'not-github' || m === 'GitHub 404')
    {
        return t('notGithub');
    }
    if (m === 'GitHub 403' || m === 'GitHub 429')
    {
        return t('githubLimit');
    }
    if (m === 'empty-work')
    {
        return t('checkEmpty');
    }
    if (m === 'unreadable')
    {
        return t('checkUnreadable');
    }
    if (m === 'no-key')
    {
        return t('aiMissing');
    }
    return t('error') + ': ' + m;
}

/**
 * The line that tells the student what was taken out of his work before the AI read it.
 * @param {?{ids:number, emails:number, phones:number, names:number}} removed - counts
 * @returns {string} the line
 */
export function removedLine(removed)
{
    if (removedCount(removed) === 0)
    {
        return t('removedNone');
    }
    const parts = [];
    for (const [k, key] of [['ids', 'removedIds'], ['emails', 'removedEmails'], ['phones', 'removedPhones'], ['names', 'removedNames']])
    {
        if (removed[k] > 0)
        {
            parts.push(t(key).replace('{n}', removed[k]));
        }
    }
    return t('removedBefore') + ' ' + parts.join(', ');
}

/**
 * Shows the AI's review: of what was submitted or of work not submitted, when, what was
 * taken out of the work first, how many requirements are met, each requirement with its
 * mark, what to fix, quality notes, the comparison with the class and the next steps.
 * @param {Element} out - container
 * @param {?{kind:string, check:object, removed:object, at:number}} review - the review, or null for none
 */
function drawReview(out, review)
{
    if (!review || !review.check || !Array.isArray(review.check.requirements))
    {
        fill(out);
        return;
    }
    const check = review.check;
    const score = checkScore(check);
    const marks = { [STATUS.MET]: '✓', [STATUS.PARTLY]: '~', [STATUS.MISSING]: '✕' };
    const section = (title, body) => (body ? el('div', { class: 'check-part' }, [el('h3', { text: title }), body]) : null);
    const bullets = (items) => (items.length > 0 ? el('ul', {}, items.map((x) => el('li', { text: x }))) : null);
    const what = t(review.kind === 'submitted' ? 'reviewOfSubmission' : 'reviewOfDraft').replace('{date}', when(review.at));
    fill(out, el('div', { class: 'check-box', 'data-kind': review.kind }, [
        el('div', { class: 'row check-head' }, [
            el('b', { class: 'grow', text: t('checkTitle') }),
            score.total > 0 ? el('span', { class: 'check-score', text: t('checkScore').replace('{a}', score.met).replace('{b}', score.total) }) : null
        ]),
        el('p', { class: 'hint review-what', text: what + ' · ' + t('checkNotGrade') }),
        el('p', { class: 'hint review-removed', text: '🔒 ' + removedLine(review.removed) }),
        section(t('checkReqs'), check.requirements.length > 0 ? el('ul', { class: 'reqs' }, check.requirements.map((r) => el('li', { class: 'req ' + r.status }, [
            el('span', { class: 'req-mark', title: t('st_' + r.status), text: marks[r.status] + ' ' + t('st_' + r.status) }),
            el('span', { class: 'req-text' }, [el('b', { text: r.req }), r.where ? el('small', { text: r.where }) : null])
        ]))) : null),
        section(t(review.kind === 'submitted' ? 'checkFixAfter' : 'checkFix'), bullets(check.fix)),
        section(t('checkQuality'), bullets(check.quality)),
        section(t('checkClass'), check.compare ? el('p', { text: check.compare }) : null),
        section(t('checkNext'), check.next.length > 0 ? el('ol', {}, check.next.map((x) => el('li', { text: x }))) : null)
    ]));
}
