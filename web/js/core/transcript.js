// =====================================================================
//  transcript.js - a recorded lesson's transcript (pure logic, unit tested)
// =====================================================================
// What the lecturer asked for (lectures of 1, 11 and 18 Nov 2026):
//   - the input is the TEXT TRANSCRIPT of a recorded lesson, the file that
//     Zoom / Meet / Teams give next to the recording (.vtt, .srt or .txt);
//   - the output is short: a summary, and "a small report" that helps the
//     lecturer improve the next lesson (simple statistics + a few tips).
//
// Decision (ours, 28 Nov 2026): the numbers are counted HERE, with no AI, so
// they are the same every time, can be tested, and work on a phone with no
// AI key. The AI only adds the parts a counter cannot see (what was unclear,
// what was promised and not done). The report is for the lecturer only.
//
// A cue = one line of speech: { start, end (seconds, null when the file has
// no times), who (speaker name, '' when unknown), text }.

/** Tuning constants (the limits are our choice; they are shown next to each tip). */
export const TALK = Object.freeze({
    // Words that fill time. Short on purpose: only words that are almost never content
    // ("כזה", "בעצם" and "like" were tried on nine real lectures and removed: often real words).
    FILLERS: ['אה', 'אהה', 'אמ', 'אממ', 'אהמ', 'כאילו', 'אוקיי', 'אוקי', 'סבבה', 'יעני',
        'um', 'uh', 'umm', 'uhh', 'er', 'okay', 'ok'],
    FAST_WPM: 150,              // above this the pace is called fast (nine real lectures: 107-125)
    SLOW_WPM: 80,               // below this the pace is called slow
    MANY_FILLERS: 3,            // filler words per minute that are worth a tip (real lectures: about 1)
    MANY_REPEATS: 3,            // "no, no, no": words said twice in a row, per minute, worth a tip
    REPEAT_MIN_LETTERS: 2,      // a repeated word must be at least this long
    QUESTION_EVERY_MIN: 10,     // fewer questions than one per this many minutes is worth a tip
    LONG_RUN_MIN: 20,           // minutes of one voice with no other speaker
    MIN_MINUTES: 1,             // shorter than this: no per-minute numbers
    SPEAKER_MIN_CUES: 2,        // "Name: text" counts as a speaker when the name opens this many cues...
    NAMED_FILE_SHARE: 0.6,      // ...or when at least this share of all cues open with a name (Zoom's files)
    SPEAKER_MAX_CHARS: 40,
    LAST_CUE_WORDS_PER_SEC: 2,  // length guess for the last cue of a file with start times only
    LAST_CUE_MAX_SEC: 60,
    PIECE_CHARS: 6000,          // stored transcript pieces (a Firestore document must stay small)
    TOP_FILLERS: 3,
    REPORT_ITEMS: 3,            // at most this many lines per part of the AI report
    REPORT_CHARS: 240,          // at most this many characters per line
    FILE_MAX_BYTES: 3 * 1024 * 1024
});

/** Tip codes of tipsFromStats (the page turns a code into a sentence). */
export const TIP = Object.freeze({
    PACE_FAST: 'paceFast',
    PACE_SLOW: 'paceSlow',
    PACE_OK: 'paceOk',
    FILLERS: 'fillers',
    FILLERS_OK: 'fillersOk',
    QUESTIONS_FEW: 'questionsFew',
    QUESTIONS_OK: 'questionsOk',
    REPEATS: 'repeats',
    LONG_RUN: 'longRun',
    NO_TIMES: 'noTimes'
});

const ARROW = '-->';
const CLOCK = /(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/;
const BRACKET_NAME_TIME = /^\[([^\]]{2,40})\]\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*$/;       // Zoom's saved captions: [Name] 09:01:02
const LINE_TIME = /^\[?((?:\d{1,3}:)?\d{1,2}:\d{2})\]?[\s\-:]+(\S.*)$/;                  // [0:12:30] text  /  12:30 text
const VOICE_TAG = /<v(?:\.[^\s>]+)*\s+([^>]+)>/i;                                        // WebVTT: <v Name>text
const ANGLE_NAME = /^<([^<>\d][^<>]{1,39})>\s*/;                                         // <Name> text
const NUMBER_LABEL = /^(\S{2,20} \d{1,3}):\s*/;                                           // Speaker 2: text (what cuesToText writes)
const FILLER_SET = new Set(TALK.FILLERS);

/**
 * Turns a clock text into seconds.
 * @param {string} text - 'h:mm:ss', 'mm:ss', with or without '.mmm'
 * @returns {number|null} seconds, or null when it is not a time
 */
export function toSeconds(text)
{
    const m = CLOCK.exec(String(text || ''));
    if (m === null)
    {
        return null;
    }
    const h = m[1] === undefined ? 0 : Number(m[1]);
    const min = Number(m[2]);
    const s = Number(m[3]);
    const ms = m[4] === undefined ? 0 : Number(m[4].padEnd(3, '0'));
    if (s > 59 || (m[1] !== undefined && min > 59))
    {
        return null;
    }
    return h * 3600 + min * 60 + s + ms / 1000;
}

/**
 * Shows seconds as a clock.
 * @param {number} seconds - from the start of the recording
 * @returns {string} 'm:ss' or 'h:mm:ss'
 */
export function clock(seconds)
{
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
}

/**
 * Reads a transcript file. Knows WebVTT and SRT (Zoom, Meet, Teams, YouTube),
 * Zoom's saved-captions text, lines that start with a time, and plain text.
 * @param {string} raw - the file's text
 * @returns {{cues:{start:number|null,end:number|null,who:string,text:string}[], timed:boolean}} the cues, in order
 */
export function parseTranscript(raw)
{
    const lines = String(raw || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
    let cues;
    if (lines.some((l) => l.includes(ARROW) && toSeconds(l) !== null))
    {
        cues = fromCueFile(lines);
    }
    else if (lines.some((l) => BRACKET_NAME_TIME.test(l.trim())))
    {
        cues = fromSavedCaptions(lines);
    }
    else
    {
        cues = fromTextLines(lines);
    }
    cues = cues.filter((c) => c.text !== '');
    nameSpeakers(cues);
    fillEnds(cues);
    return { cues: cues, timed: cues.length > 0 && cues.every((c) => c.start !== null) };
}

/**
 * Counts the simple numbers of a lesson.
 * @param {{start:number|null,end:number|null,who:string,text:string}[]} cues - from parseTranscript
 * Who spoke how much is counted only when the file names two speakers or more: a lesson
 * recorded from the lecturer's laptop puts every voice in the room under one name, so with
 * one name we cannot know (and must not say) that nobody else spoke.
 * @returns {{minutes:number|null, words:number, wpm:number|null, fillers:number, fillersPerMin:number|null,
 *            topFillers:{word:string,count:number}[], repeats:number, repeatsPerMin:number|null, questions:number,
 *            speakers:number, mainShare:number|null, otherTurns:number, longestRunMin:number|null}} the numbers
 */
export function talkStats(cues)
{
    const timed = cues.length > 0 && cues.every((c) => c.start !== null);
    let minutes = null;
    if (timed)
    {
        const first = Math.min(...cues.map((c) => c.start));
        const last = Math.max(...cues.map((c) => c.end === null ? c.start : c.end));
        minutes = (last - first) / 60;
    }
    const perSpeaker = new Map();
    const fillerCount = new Map();
    let words = 0;
    let fillers = 0;
    let repeats = 0;
    for (const c of cues)
    {
        const list = wordsOf(c.text);
        words += list.length;
        perSpeaker.set(c.who, (perSpeaker.get(c.who) || 0) + list.length);
        for (let i = 0; i < list.length; i++)
        {
            const w = list[i];
            if (FILLER_SET.has(w))
            {
                fillers++;
                fillerCount.set(w, (fillerCount.get(w) || 0) + 1);
            }
            else if (i > 0 && w === list[i - 1] && w.length >= TALK.REPEAT_MIN_LETTERS && !/^\d+$/.test(w))
            {
                repeats++;
            }
        }
    }
    const named = [...perSpeaker.keys()].filter((k) => k !== '');
    let main = '';
    for (const k of named)
    {
        if (main === '' || perSpeaker.get(k) > perSpeaker.get(main))
        {
            main = k;
        }
    }
    const known = named.length >= 2;
    const mainCues = known ? cues.filter((c) => c.who === main) : cues;
    const useRate = minutes !== null && minutes >= TALK.MIN_MINUTES;
    return {
        minutes: minutes === null ? null : round1(minutes),
        words: words,
        wpm: useRate ? Math.round(words / minutes) : null,
        fillers: fillers,
        fillersPerMin: useRate ? round1(fillers / minutes) : null,
        topFillers: [...fillerCount.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
            .slice(0, TALK.TOP_FILLERS).map((e) => ({ word: e[0], count: e[1] })),
        repeats: repeats,
        repeatsPerMin: useRate ? round1(repeats / minutes) : null,
        questions: mainCues.reduce((n, c) => n + (c.text.match(/\?/g) || []).length, 0),
        speakers: named.length,
        mainShare: known && words > 0 ? Math.round(perSpeaker.get(main) * 100 / words) / 100 : null,
        otherTurns: known ? countTurns(cues, main) : 0,
        longestRunMin: known && timed ? round1(longestRun(cues, main) / 60) : null
    };
}

/**
 * Turns the numbers into at most four tips (no AI: fixed limits, so the same
 * lesson always gets the same tips).
 * @param {object} s - from talkStats
 * @returns {{code:string, value:number|null, word:string}[]} tips; "ok" tips come last
 */
export function tipsFromStats(s)
{
    const todo = [];
    const fine = [];
    if (s.wpm === null)
    {
        todo.push({ code: TIP.NO_TIMES, value: null, word: '' });
    }
    else
    {
        if (s.wpm > TALK.FAST_WPM)
        {
            todo.push({ code: TIP.PACE_FAST, value: s.wpm, word: '' });
        }
        else if (s.wpm < TALK.SLOW_WPM)
        {
            todo.push({ code: TIP.PACE_SLOW, value: s.wpm, word: '' });
        }
        else
        {
            fine.push({ code: TIP.PACE_OK, value: s.wpm, word: '' });
        }
        if (s.fillersPerMin >= TALK.MANY_FILLERS)
        {
            todo.push({ code: TIP.FILLERS, value: s.fillersPerMin, word: s.topFillers.length > 0 ? s.topFillers[0].word : '' });
        }
        else
        {
            fine.push({ code: TIP.FILLERS_OK, value: s.fillersPerMin, word: '' });
        }
        if (s.repeatsPerMin !== null && s.repeatsPerMin !== undefined && s.repeatsPerMin >= TALK.MANY_REPEATS)
        {
            todo.push({ code: TIP.REPEATS, value: s.repeatsPerMin, word: '' });
        }
        if (s.questions < s.minutes / TALK.QUESTION_EVERY_MIN)
        {
            todo.push({ code: TIP.QUESTIONS_FEW, value: s.questions, word: '' });
        }
        else
        {
            fine.push({ code: TIP.QUESTIONS_OK, value: s.questions, word: '' });
        }
        if (s.longestRunMin !== null && s.longestRunMin >= TALK.LONG_RUN_MIN)
        {
            todo.push({ code: TIP.LONG_RUN, value: s.longestRunMin, word: '' });
        }
    }
    return todo.concat(fine).slice(0, 4);
}

/**
 * The transcript as text for people and for the AI: one line per cue,
 * "[12:30] Speaker 2: text" (the time only when the file had times).
 * Decision: NAMES ARE NEVER KEPT. A Zoom file names everyone who spoke; the
 * stored text (which students can read, and which is sent to the AI) says
 * "Speaker 1", "Speaker 2" instead, numbered in the order they first speak.
 * @param {object[]} cues - from parseTranscript
 * @param {string} speakerWord - the word for "Speaker" in the page's language
 * @returns {string} the text
 */
export function cuesToText(cues, speakerWord)
{
    const alias = new Map();
    const out = [];
    let last = null;
    for (const c of cues)
    {
        let line = c.start === null ? '' : '[' + clock(c.start) + '] ';
        if (c.who !== '' && c.who !== last)
        {
            if (!alias.has(c.who))
            {
                alias.set(c.who, alias.size + 1);
            }
            line += speakerWord + ' ' + alias.get(c.who) + ': ';
        }
        last = c.who;
        out.push(line + c.text);
    }
    return out.join('\n');
}

/**
 * Cuts a long text into pieces at line ends (for storing).
 * @param {string} text - the transcript text
 * @param {number} [size] - characters per piece
 * @returns {string[]} pieces, in order
 */
export function toPieces(text, size)
{
    const max = size || TALK.PIECE_CHARS;
    const out = [];
    let piece = '';
    for (const line of String(text || '').split('\n'))
    {
        let rest = line;
        while (rest.length > max)                       // one endless line: cut it hard
        {
            if (piece !== '')
            {
                out.push(piece);
                piece = '';
            }
            out.push(rest.slice(0, max));
            rest = rest.slice(max);
        }
        if (piece !== '' && piece.length + 1 + rest.length > max)
        {
            out.push(piece);
            piece = '';
        }
        piece = piece === '' ? rest : piece + '\n' + rest;
    }
    if (piece.trim() !== '')
    {
        out.push(piece);
    }
    return out;
}

/**
 * Reads the AI's report (JSON) into a clean, short object. The model may wrap the JSON in
 * a code fence or leave parts out; lines are cut so the report always stays "a small report".
 * @param {string} text - the model's answer
 * @returns {{summary:string, good:string[], improve:string[], unclear:string[], promises:string[], language:string[]}|null}
 *          the report, or null when nothing usable came back
 */
export function parseCoach(text)
{
    const raw = String(text || '');
    const from = raw.indexOf('{');
    const to = raw.lastIndexOf('}');
    if (from < 0 || to <= from)
    {
        return null;
    }
    let data;
    try
    {
        data = JSON.parse(raw.slice(from, to + 1));
    }
    catch (e)
    {
        return null;
    }
    if (!data || typeof data !== 'object')
    {
        return null;
    }
    const out = {
        summary: clip(data.summary, TALK.REPORT_CHARS * 3),
        good: lines(data.good),
        improve: lines(data.improve),
        unclear: lines(data.unclear),
        promises: lines(data.promises),
        language: lines(data.language)
    };
    const any = out.summary !== '' || out.good.length + out.improve.length + out.unclear.length + out.promises.length + out.language.length > 0;
    return any ? out : null;
}

/**
 * The numbers of earlier lessons, oldest first, for the "over the semester" list.
 * @param {{id:string, title:string, startedAt:number}[]} sessions - the lessons
 * @param {Object<string,{stats?:object}>} reports - lesson id -> stored report
 * @returns {{id:string, title:string, wpm:number|null, fillersPerMin:number|null, questions:number}[]} rows
 */
export function trendRows(sessions, reports)
{
    return sessions
        .filter((s) => reports[s.id] && reports[s.id].stats)
        .slice()
        .sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0))
        .map((s) =>
        {
            const st = reports[s.id].stats;
            return { id: s.id, title: s.title, wpm: st.wpm, fillersPerMin: st.fillersPerMin, questions: st.questions };
        });
}

// ------------------------------------------------------------ file formats

/**
 * WebVTT / SRT: a line with "-->" opens a cue; its text runs until an empty line.
 * @param {string[]} lines - the file
 * @returns {object[]} cues
 */
function fromCueFile(lines)
{
    const cues = [];
    let cue = null;
    for (const line of lines)
    {
        const s = line.trim();
        if (s.includes(ARROW))
        {
            const parts = s.split(ARROW);
            const start = toSeconds(parts[0]);
            if (start !== null)
            {
                cue = { start: start, end: toSeconds(parts[1]), who: '', text: '' };
                cues.push(cue);
                continue;
            }
        }
        if (s === '')
        {
            cue = null;
        }
        else if (cue !== null)
        {
            const voice = VOICE_TAG.exec(s);
            if (voice !== null && cue.who === '')
            {
                cue.who = voice[1].trim().slice(0, TALK.SPEAKER_MAX_CHARS);
            }
            const said = s.replace(/<[^>]*>/g, '').trim();
            cue.text = cue.text === '' ? said : cue.text + ' ' + said;
        }
    }
    return cues;
}

/**
 * Zoom's "saved captions" text: a "[Name] 09:01:02" line, then what was said.
 * @param {string[]} lines - the file
 * @returns {object[]} cues
 */
function fromSavedCaptions(lines)
{
    const cues = [];
    let cue = null;
    for (const line of lines)
    {
        const s = line.trim();
        const head = BRACKET_NAME_TIME.exec(s);
        if (head !== null)
        {
            cue = { start: toSeconds(head[2]), end: null, who: head[1].trim(), text: '' };
            cues.push(cue);
        }
        else if (s !== '' && cue !== null)
        {
            cue.text = cue.text === '' ? s : cue.text + ' ' + s;
        }
    }
    return cues;
}

/**
 * Plain text: each line is a cue; a time at the start of the line is its start.
 * @param {string[]} lines - the file
 * @returns {object[]} cues
 */
function fromTextLines(lines)
{
    const cues = [];
    for (const line of lines)
    {
        const s = line.trim();
        if (s === '' || s.startsWith('#') || s.toUpperCase() === 'WEBVTT')
        {
            continue;
        }
        const m = LINE_TIME.exec(s);
        const start = m === null ? null : toSeconds(m[1]);
        cues.push({ start: start, end: null, who: '', text: start === null ? s : m[2].trim() });
    }
    if (cues.some((c) => c.start === null))
    {
        for (const c of cues)                 // a file with times only on some lines has no usable clock
        {
            c.start = null;
        }
    }
    return cues;
}

/**
 * Finds "Name: text" and "<Name> text" speakers. A name counts when it opens several
 * cues, or when the whole file is written with names (Zoom), so a lone sentence like
 * "Note: remember..." is not taken for a person, but a student who spoke once is.
 * A cue with no name belongs to the speaker before it.
 * @param {object[]} cues - changed in place
 */
function nameSpeakers(cues)
{
    const seen = new Map();
    const found = cues.map((c) =>
    {
        if (c.who !== '')
        {
            return null;
        }
        const angle = ANGLE_NAME.exec(c.text) || NUMBER_LABEL.exec(c.text);
        if (angle !== null)
        {
            return { name: angle[1].trim(), rest: c.text.slice(angle[0].length), sure: true };
        }
        const colon = c.text.indexOf(':');
        if (colon > 1 && colon <= TALK.SPEAKER_MAX_CHARS && !/\d/.test(c.text.slice(0, colon)) && c.text.slice(0, colon).split(/\s+/).length <= 4)
        {
            const name = c.text.slice(0, colon).trim();
            seen.set(name, (seen.get(name) || 0) + 1);
            return { name: name, rest: c.text.slice(colon + 1).trim(), sure: false };
        }
        return null;
    });
    // A file where most cues open with "Name:" is written that way on purpose (Zoom):
    // there every name counts, also of someone who spoke once.
    const colonCues = found.filter((f) => f !== null && !f.sure).length;
    const namedFile = cues.length > 0 && colonCues / cues.length >= TALK.NAMED_FILE_SHARE;
    let last = '';
    for (let i = 0; i < cues.length; i++)
    {
        const c = cues[i];
        const f = found[i];
        if (f !== null && (f.sure || namedFile || seen.get(f.name) >= TALK.SPEAKER_MIN_CUES))
        {
            c.who = f.name;
            c.text = f.rest;
        }
        if (c.who === '')
        {
            c.who = last;
        }
        last = c.who;
    }
    if (cues.some((c) => c.who !== '') && cues.some((c) => c.who === ''))
    {
        const first = cues.find((c) => c.who !== '').who;     // lines before the first name: the same person kept talking
        for (const c of cues)
        {
            if (c.who !== '')
            {
                break;
            }
            c.who = first;
        }
    }
}

/**
 * Gives every cue an end: the file's own, or the next cue's start, or a guess for the last one.
 * @param {object[]} cues - changed in place
 */
function fillEnds(cues)
{
    for (let i = 0; i < cues.length; i++)
    {
        const c = cues[i];
        if (c.start === null || c.end !== null)
        {
            continue;
        }
        if (i + 1 < cues.length && cues[i + 1].start !== null && cues[i + 1].start >= c.start)
        {
            c.end = cues[i + 1].start;
        }
        else
        {
            c.end = c.start + Math.min(TALK.LAST_CUE_MAX_SEC, wordsOf(c.text).length / TALK.LAST_CUE_WORDS_PER_SEC);
        }
    }
}

// ------------------------------------------------------------ small helpers

/**
 * The words of a text, lower case, with the punctuation around them removed.
 * @param {string} text - speech
 * @returns {string[]} words
 */
export function wordsOf(text)
{
    const out = [];
    for (const raw of String(text || '').toLowerCase().split(/\s+/))
    {
        const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (w !== '')
        {
            out.push(w);
        }
    }
    return out;
}

/**
 * How many times somebody other than the main speaker took the floor.
 * @param {object[]} cues - in order
 * @param {string} main - the main speaker
 * @returns {number} turns
 */
function countTurns(cues, main)
{
    let turns = 0;
    let last = main;
    for (const c of cues)
    {
        if (c.who !== main && c.who !== last)
        {
            turns++;
        }
        last = c.who;
    }
    return turns;
}

/**
 * The longest time with no other speaker.
 * @param {object[]} cues - timed, in order
 * @param {string} main - the main speaker
 * @returns {number} seconds
 */
function longestRun(cues, main)
{
    let best = 0;
    let from = null;
    let to = null;
    for (const c of cues)
    {
        if (c.who === main)
        {
            from = from === null ? c.start : from;
            to = c.end === null ? c.start : c.end;
            best = Math.max(best, to - from);
        }
        else
        {
            from = null;
        }
    }
    return best;
}

/**
 * A list of short lines from the AI's answer.
 * @param {*} value - what the model sent
 * @returns {string[]} at most REPORT_ITEMS lines
 */
function lines(value)
{
    const list = Array.isArray(value) ? value : (value ? [value] : []);
    const out = [];
    for (const item of list)
    {
        const text = item && typeof item === 'object'
            ? [item.at, item.what !== undefined ? item.what : item.text].filter((p) => p !== undefined && p !== null && String(p).trim() !== '').join(' - ')
            : item;
        const s = clip(text, TALK.REPORT_CHARS);
        if (s !== '' && out.length < TALK.REPORT_ITEMS)
        {
            out.push(s);
        }
    }
    return out;
}

/**
 * A trimmed text of limited length.
 * @param {*} value - anything
 * @param {number} max - characters
 * @returns {string} text
 */
function clip(value, max)
{
    if (value === undefined || value === null || typeof value === 'object')
    {
        return '';
    }
    return String(value).trim().slice(0, max);
}

/**
 * Rounds to one digit after the point.
 * @param {number} n - number
 * @returns {number} rounded
 */
function round1(n)
{
    return Math.round(n * 10) / 10;
}
