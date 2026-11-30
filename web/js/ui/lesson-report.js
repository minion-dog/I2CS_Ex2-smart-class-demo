// =====================================================================
//  lesson-report.js - the recorded lesson: transcript file, numbers, report
// =====================================================================
// The lecturer's side of "summary of a recorded lesson" (Ex2 feature 4):
//   1. upload the transcript file that Zoom / Meet / Teams give next to the
//      recording (.vtt, .srt, .txt); it replaces the lesson's transcript;
//   2. the numbers (minutes, pace, filler words) are counted at once, with
//      no AI (core/transcript.js);
//   3. "Report for the lecturer": a small report that only the lecturer
//      sees. With AI it also says what was unclear and what was promised
//      and not done; without AI it still shows the numbers and the tips.
// The summary for the students is made by the lecturer page as before.

import { el, fill, toast, ask } from './dom.js';
import { t, lang } from './i18n.js';
import { TALK, parseTranscript, talkStats, tipsFromStats, cuesToText, toPieces, parseCoach, trendRows } from '../core/transcript.js';
import { aiReady, chat } from '../ai/ai.js';
import { coachPrompt } from '../ai/prompts.js';

const SAMPLE_FILE = 'demo/lecture-sample.vtt';      // a made-up 3-minute lesson, for trying the page
const LIMIT = Object.freeze({ paceFast: TALK.FAST_WPM, paceSlow: TALK.SLOW_WPM });

/**
 * Wires the recorded-lesson card of the lecturer page.
 * @param {object} store - data layer (lecturer)
 * @param {function():?object} getCurrent - the lesson shown in the live view
 * @param {function():object[]} getSessions - all lessons (for "over the semester")
 * @param {object} n - the card's elements
 * @returns {{load:function(string):Promise<void>, show:function(string):void, reset:function():void}}
 *          load = a lesson was opened; show = its transcript text changed; reset = no lesson
 */
export function setupLessonReport(store, getCurrent, getSessions, n)
{
    // The stored report of the current lesson: {stats, report, at, fromFile, asked}.
    //   fromFile = the numbers were counted from an uploaded file (exact times); otherwise
    //              they are counted again from the stored text whenever it changes;
    //   asked    = the lecturer pressed "Report for the lecturer" (the report card is shown).
    let saved = null;
    let problem = '';              // why the last report on this page has no AI part: 'off' | 'failed' | 'unreadable' | ''
    let text = '';           // the current transcript text
    let loadedFor = null;    // the lesson `saved` belongs to

    n.upload.onchange = async (ev) =>
    {
        const file = ev.target.files[0];
        ev.target.value = '';
        if (file)
        {
            await takeFile(await file.text(), file.size);
        }
    };
    n.sample.onclick = async () =>
    {
        const answer = await fetch(SAMPLE_FILE);
        await takeFile(await answer.text(), 0);
    };
    n.make.onclick = makeReport;
    n.trendBox.addEventListener('toggle', () =>
    {
        if (n.trendBox.open)
        {
            drawTrend();
        }
    });

    /**
     * Takes a transcript file: checks it, stores it as the lesson's transcript, counts the numbers.
     * @param {string} raw - the file's text
     * @param {number} size - the file's size in bytes
     */
    async function takeFile(raw, size)
    {
        const current = getCurrent();
        if (current === null)
        {
            return;
        }
        if (size > TALK.FILE_MAX_BYTES)
        {
            toast(t('transcriptTooBig'), 'warn');
            return;
        }
        const parsed = parseTranscript(raw);
        const stats = talkStats(parsed.cues);
        if (stats.words === 0)
        {
            toast(t('transcriptBad'), 'warn');
            return;
        }
        if (text.trim() !== '' && !await ask(t('transcriptReplaceAsk'), t('askReplace'), t('cancel')))
        {
            return;
        }
        n.status.textContent = t('working');
        try
        {
            const pieces = toPieces(cuesToText(parsed.cues, t('speakerWord')));
            await store.clearTranscript(current.id);
            for (let i = 0; i < pieces.length; i++)
            {
                await store.addTranscript(current.id, i, pieces[i]);
            }
            saved = { stats: stats, report: null, at: Date.now(), fromFile: true, asked: false };
            loadedFor = current.id;
            await store.saveCoach(current.id, saved);
            n.status.textContent = stats.minutes === null
                ? t('transcriptLoadedNoTime').replace('{w}', stats.words)
                : t('transcriptLoaded').replace('{m}', Math.round(stats.minutes)).replace('{w}', stats.words);
            draw();
        }
        catch (e)
        {
            n.status.textContent = t('error') + ': ' + e.message;
        }
    }

    /** Builds the lecturer's report: the numbers always, the AI's part when AI is connected. */
    async function makeReport()
    {
        const current = getCurrent();
        if (current === null)
        {
            return;
        }
        if (text.trim() === '')
        {
            toast(t('coachNeedTranscript'), 'warn');
            return;
        }
        const fromFile = saved !== null && saved.fromFile === true;
        const stats = statsNow();
        let report = null;
        let aiError = '';
        n.status.textContent = t('working');
        problem = aiReady() ? '' : 'off';
        if (aiReady())
        {
            try
            {
                // what the class asked, by the minute (decision 84), next to the transcript
                const asked = typeof n.asked === 'function' ? n.asked() : [];
                const answer = await chat(coachPrompt(current.title, text, stats, lang(), asked), { json: true });
                report = parseCoach(answer);
                if (report === null)
                {
                    // the AI answered, but not a report that can be read (30 Nov 2026: the page said
                    // "not available here", which hid it); the start of the answer stays in this browser's console
                    problem = 'unreadable';
                    console.warn('[SmartClass] the lesson report from the AI could not be read:', String(answer).slice(0, 300));
                }
            }
            catch (e)
            {
                aiError = e.message;        // the AI is down or over its quota: the numbers are still a report
                problem = 'failed';
            }
        }
        try
        {
            saved = { stats: stats, report: report, at: Date.now(), fromFile: fromFile, asked: true };
            loadedFor = current.id;
            await store.saveCoach(current.id, saved);
            n.status.textContent = aiError === '' ? '✓' : t('error') + ': ' + aiError;
            draw();
            n.card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        catch (e)
        {
            n.status.textContent = t('error') + ': ' + e.message;
        }
    }

    /**
     * The numbers of the current lesson: the file's own when a file was loaded, else counted from the text.
     * @returns {?object} from talkStats, or null when there is no transcript
     */
    function statsNow()
    {
        if (saved !== null && saved.fromFile === true && saved.stats)
        {
            return saved.stats;
        }
        return text.trim() === '' ? null : talkStats(parseTranscript(text).cues);
    }

    /** Shows the numbers, the tips and the report of the current lesson. */
    function draw()
    {
        const stats = statsNow();
        n.talk.hidden = stats === null || stats.words === 0;
        if (!n.talk.hidden)
        {
            n.minutes.textContent = stats.minutes === null ? '–' : Math.round(stats.minutes);
            n.wpm.textContent = stats.wpm === null ? '–' : stats.wpm;
            n.fillers.textContent = stats.fillersPerMin === null ? '–' : stats.fillersPerMin;
            n.repeats.textContent = stats.repeatsPerMin === null || stats.repeatsPerMin === undefined ? '–' : stats.repeatsPerMin;
            fill(n.tips, ...tipsFromStats(stats).map((tip) => el('li', { text: tipText(tip) })));
        }
        const report = saved ? saved.report || null : null;
        n.card.hidden = !(saved !== null && saved.asked === true);
        if (n.card.hidden)
        {
            return;
        }
        const parts = [];
        if (report === null)
        {
            // what really happened when the report was asked for on this page; else the AI is not set up here
            parts.push(el('p', { class: 'hint', text: t(problem === 'unreadable' ? 'coachUnreadable' : problem === 'failed' ? 'coachAiFailed' : 'coachNoAi') }));
        }
        else
        {
            if (report.summary !== '')
            {
                parts.push(el('h4', { text: t('coachSummary') }), el('p', { text: report.summary }));
            }
            for (const [key, label] of [['good', 'coachGood'], ['improve', 'coachImprove'], ['unclear', 'coachUnclear'],
                ['promises', 'coachPromises'], ['language', 'coachLanguage']])
            {
                if (report[key].length > 0)
                {
                    parts.push(el('h4', { text: t(label) }), el('ul', { class: 'plain-list' }, report[key].map((line) => el('li', { text: line }))));
                }
            }
            if (parts.length === 0)
            {
                parts.push(el('p', { class: 'hint', text: t('coachEmpty') }));
            }
        }
        fill(n.box, ...parts);
    }

    /**
     * The sentence of one tip.
     * @param {{code:string, value:number|null, word:string}} tip - from tipsFromStats
     * @returns {string} text in the page's language
     */
    function tipText(tip)
    {
        return t('tip_' + tip.code)
            .replace('{n}', tip.value === null ? '' : tip.value)
            .replace('{word}', tip.word)
            .replace('{limit}', LIMIT[tip.code] === undefined ? '' : LIMIT[tip.code]);
    }

    /** "Over the semester": the numbers of every lesson that has a report, oldest first. */
    async function drawTrend()
    {
        const sessions = getSessions();
        const reports = {};
        await Promise.all(sessions.map(async (s) =>
        {
            const c = await store.loadCoach(s.id).catch(() => null);
            if (c)
            {
                reports[s.id] = c;
            }
        }));
        const rows = trendRows(sessions, reports);
        if (rows.length < 2)
        {
            fill(n.trend, el('p', { class: 'hint', text: t('coachTrendEmpty') }));
            return;
        }
        const show = (v) => (v === null || v === undefined ? '–' : String(v));
        fill(n.trend, el('table', { class: 'sheet' }, [
            el('thead', {}, [el('tr', {}, [el('th', { text: t('colLesson') }), el('th', { text: t('talkWpm') }),
                el('th', { text: t('talkFillers') })])]),
            el('tbody', {}, rows.map((r) => el('tr', {}, [el('td', { text: r.title }), el('td', { text: show(r.wpm) }),
                el('td', { text: show(r.fillersPerMin) })])))
        ]));
    }

    return {
        /**
         * A lesson was opened in the live view: read its stored report.
         * @param {string} sid - the lesson
         */
        async load(sid)
        {
            saved = null;
            loadedFor = sid;
            n.trendBox.open = false;
            const c = await store.loadCoach(sid).catch(() => null);
            if (loadedFor === sid)
            {
                saved = c;
                draw();
            }
        },
        /**
         * The lesson's transcript text changed (a live piece arrived, or a file was loaded).
         * @param {string} now - the whole transcript text
         */
        show(now)
        {
            text = now;
            draw();
        },
        /** No lesson is open. */
        reset()
        {
            saved = null;
            text = '';
            loadedFor = null;
            n.status.textContent = '';
            draw();
        }
    };
}
