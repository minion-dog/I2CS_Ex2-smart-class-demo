// =====================================================================
//  homework.js - the student's assignments (phone first)
// =====================================================================
// Decision (ours, 28 Nov 2026): the AI check is the STUDENT's tool. Before
// submitting, the student lets the AI go over their work against the
// assignment sheet (the PDF the lecturer uploaded) and against what the
// rest of the class did (anonymous sentences only). They see what is met,
// partly done or missing, fix it, and only then submit. The check is
// private: it is kept on this device and never shown to the lecturer, who
// sees the submission itself, whether it was on time, and gives the grade.
//
// Each card: the deadline, open the PDF, GitHub link and/or files,
// "AI check before submitting", "Submit", and my submission's status.

import { el, fill, toast, when, notify } from './dom.js';
import { t, lang } from './i18n.js';
import { openPdf } from './pdf-open.js';
import { initAi, aiReady, aiSource, chat, AI } from '../ai/ai.js';
import { checkPrompt, submissionText } from '../ai/prompts.js';
import { fetchRepoFiles } from '../ai/github.js';
import { HW, STATUS, dueMs, lateBy, timeLeft, span, checksUsed, parseCheck, checkScore } from '../core/assignments.js';

/** Total size of the text files a student may attach (they are stored with the submission). */
const MAX_UPLOAD_BYTES = 500 * 1024;
/** Where the last check of an assignment is kept on this device. */
const CHECK_KEY = 'smartclass-check:';
/** How often the "time left" labels are refreshed. */
const TICK_MS = 60000;

/**
 * Starts the assignments tab.
 * @param {object} store - data layer
 * @param {{uid:string, email:string}} user - the signed-in student
 * @param {Element} list - where the cards go
 */
export function setupHomework(store, user, list)
{
    const cards = new Map();          // assignment id -> {json, node, stops[], tick}
    initAi(store).catch(() => false);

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
            }
            const made = { json: json, node: null, stops: [], tick: null };
            made.node = card(a, made, old ? old.node : null);
            cards.set(a.id, made);
        }
        fill(list, ...(assignments.length > 0 ? assignments.map((a) => cards.get(a.id).node)
            : [el('p', { class: 'att-empty', text: t('noAssignments') })]));
    });
    setInterval(() => cards.forEach((c) => c.tick && c.tick()), TICK_MS);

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
        const repo = el('input', { type: 'url', placeholder: 'https://github.com/…', 'aria-label': t('repoUrl') });
        if (before)
        {
            repo.value = before.querySelector('input[type=url]').value;
        }
        const files = el('input', { type: 'file', multiple: true, 'aria-label': t('files') });
        const left = el('span', { class: 'badge' });
        const quota = el('p', { class: 'hint' });
        const result = el('div', { class: 'check-out' });
        const mine = el('div');
        const checkBtn = el('button', { class: 'secondary', type: 'button', text: t('checkBtn') });
        const submitBtn = el('button', { type: 'button', text: t('submit') });
        checkBtn.onclick = () => runCheck(a, repo, files, result, checkBtn);
        submitBtn.onclick = () => submit(a, repo, files, submitBtn);

        const drawLeft = () =>
        {
            const state = timeLeft(a, Date.now());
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

        const saved = loadCheck(a.id);
        if (saved !== null)
        {
            drawCheck(result, saved.check, saved.at);
        }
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
            const late = lateBy(a, at);
            const by = span(late);
            fill(mine, el('div', { class: 'my-sub' }, [
                el('p', {}, [
                    el('span', { class: 'badge ' + (s.pending ? 'pending' : 'present'), text: t('submitted') }),
                    ' ',
                    late > 0 ? el('span', { class: 'badge over', text: t('lateBy').replace('{n}', by.n).replace('{unit}', t('unit_' + by.unit)) })
                        : (dueMs(a) > 0 ? el('span', { class: 'badge present', text: t('onTime') }) : null),
                    ' ' + when(at)
                ]),
                grade !== null ? el('p', {}, [el('b', { text: t('grade') + ': ' + s.grade })]) : null,
                s.feedback ? el('p', { text: t('feedback') + ': ' + s.feedback }) : null
            ]));
        }));

        const due = dueMs(a);
        return el('div', { class: 'card hw-card' }, [
            el('div', { class: 'row' }, [el('h2', { class: 'grow', text: a.title }), left]),
            el('p', { class: 'muted', text: due > 0 ? t('due') + ': ' + when(due) : t('noDue') }),
            a.pdf ? el('p', {}, [el('button', {
                class: 'secondary', type: 'button', text: t('openPdf'),
                onclick: () => openPdf(store, a).catch(() => toast(t('pdfBad'), 'error'))
            })]) : null,
            !a.pdf && a.requirements ? el('details', {}, [
                el('summary', { text: t('requirements') }), el('p', { style: 'white-space:pre-wrap', text: a.requirements })
            ]) : null,
            el('label', { text: t('repoUrl') }), repo,
            el('label', { text: t('files') }), files,
            el('div', { class: 'row hw-actions' }, [checkBtn, submitBtn]),
            quota,
            result,
            mine
        ]);
    }

    /**
     * Runs the AI check of the work in the form (not saved anywhere but this device).
     * @param {object} a - assignment
     * @param {HTMLInputElement} repo - URL field
     * @param {HTMLInputElement} filesInput - file picker
     * @param {Element} out - where the result goes
     * @param {HTMLButtonElement} button - the check button
     */
    async function runCheck(a, repo, filesInput, out, button)
    {
        if (!aiReady() && !await initAi(store))
        {
            toast(t('aiMissing'), 'warn');
            return;
        }
        const url = repo.value.trim();
        const picked = await readFiles(filesInput);
        if (picked === null)
        {
            return;
        }
        if (url === '' && picked.length === 0)
        {
            toast(t('checkNeedWork'), 'warn');
            return;
        }
        button.disabled = true;
        const say = (key) => fill(out, el('p', { class: 'hint working', role: 'status', text: t(key) }));
        try
        {
            say('checkReading');
            const work = url === '' ? picked : picked.concat(await fetchRepoFiles(url));
            if (work.length === 0)
            {
                throw new Error('empty-work');
            }
            if (aiSource() !== AI.SOURCE_PROXY)
            {
                await store.takeCheck(a.id);              // through the Worker, the Worker counts the check itself
            }
            say('checkThinking');
            const peers = await store.classDigest(a.id).catch(() => []);
            const answer = await chat(checkPrompt(a.title, a.requirements, submissionText(work), peers, lang()), { json: true, check: a.id });
            const check = parseCheck(answer);
            if (check === null)
            {
                throw new Error('unreadable');
            }
            saveCheck(a.id, check);
            drawCheck(out, check, Date.now());
            if (check.summary !== '')
            {
                store.saveDigest(a.id, check.summary).catch(() => {});   // my anonymous sentence, for the class comparison
            }
        }
        catch (e)
        {
            fill(out, el('p', { class: 'banner error', text: checkError(e) }));
        }
        button.disabled = false;
    }

    /**
     * Reads the form and submits.
     * @param {object} a - assignment
     * @param {HTMLInputElement} repo - URL field
     * @param {HTMLInputElement} filesInput - file picker
     * @param {HTMLButtonElement} button - the submit button
     */
    async function submit(a, repo, filesInput, button)
    {
        const picked = await readFiles(filesInput);
        if (picked === null)
        {
            return;
        }
        const url = repo.value.trim();
        if (url === '' && picked.length === 0)
        {
            toast(t('checkNeedWork'), 'warn');
            return;
        }
        if (url !== '' && !/^https?:\/\/.+/i.test(url))
        {
            toast(t('repoUrl') + ': https://…', 'warn');
            return;
        }
        button.disabled = true;
        try
        {
            await store.submit(a.id, { repoUrl: url, files: picked });
            toast('✓ ' + t('submitted'));
        }
        catch (e)
        {
            toast(t('error') + ': ' + e.message, 'error');
        }
        button.disabled = false;
    }

    /**
     * Keeps the last check of an assignment on this device.
     * @param {string} aid - assignment
     * @param {object} check - from parseCheck
     */
    function saveCheck(aid, check)
    {
        try
        {
            localStorage.setItem(CHECK_KEY + user.uid + ':' + aid, JSON.stringify({ at: Date.now(), check: check }));
        }
        catch (e)
        {
            // private window or full storage: the check is still shown now
        }
    }

    /**
     * Reads the last check of an assignment kept on this device.
     * @param {string} aid - assignment
     * @returns {{at:number, check:object}|null} the check, or null
     */
    function loadCheck(aid)
    {
        try
        {
            const raw = localStorage.getItem(CHECK_KEY + user.uid + ':' + aid);
            const saved = raw ? JSON.parse(raw) : null;
            return saved && saved.check && Array.isArray(saved.check.requirements) ? saved : null;
        }
        catch (e)
        {
            return null;
        }
    }
}

/**
 * Reads the picked files as text.
 * @param {HTMLInputElement} input - file picker
 * @returns {Promise<{name:string, text:string}[]|null>} files, or null when they are too big (the user was told)
 */
async function readFiles(input)
{
    const out = [];
    let total = 0;
    for (const f of input.files)
    {
        total += f.size;
        if (total > MAX_UPLOAD_BYTES)
        {
            toast(t('filesTooBig'), 'warn');
            return null;
        }
        out.push({ name: f.name, text: await f.text() });
    }
    return out;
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
 * Shows a check: how many requirements are met, each requirement with its mark,
 * what to fix, quality notes, the comparison with the class and the next steps.
 * @param {Element} out - container
 * @param {object} check - from parseCheck
 * @param {number} at - when the check ran (ms)
 */
function drawCheck(out, check, at)
{
    const score = checkScore(check);
    const marks = { [STATUS.MET]: '✓', [STATUS.PARTLY]: '~', [STATUS.MISSING]: '✕' };
    const section = (title, body) => (body ? el('div', { class: 'check-part' }, [el('h3', { text: title }), body]) : null);
    const bullets = (items) => (items.length > 0 ? el('ul', {}, items.map((x) => el('li', { text: x }))) : null);
    fill(out, el('div', { class: 'check-box' }, [
        el('div', { class: 'row check-head' }, [
            el('b', { class: 'grow', text: t('checkTitle') }),
            score.total > 0 ? el('span', { class: 'check-score', text: t('checkScore').replace('{a}', score.met).replace('{b}', score.total) }) : null
        ]),
        el('p', { class: 'hint', text: when(at) + ' · ' + t('checkNotGrade') }),
        section(t('checkReqs'), check.requirements.length > 0 ? el('ul', { class: 'reqs' }, check.requirements.map((r) => el('li', { class: 'req ' + r.status }, [
            el('span', { class: 'req-mark', title: t('st_' + r.status), text: marks[r.status] + ' ' + t('st_' + r.status) }),
            el('span', { class: 'req-text' }, [el('b', { text: r.req }), r.where ? el('small', { text: r.where }) : null])
        ]))) : null),
        section(t('checkFix'), bullets(check.fix)),
        section(t('checkQuality'), bullets(check.quality)),
        section(t('checkClass'), check.compare ? el('p', { text: check.compare }) : null),
        section(t('checkNext'), check.next.length > 0 ? el('ol', {}, check.next.map((x) => el('li', { text: x }))) : null)
    ]));
}
