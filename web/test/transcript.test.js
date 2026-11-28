// Tests for a recorded lesson's transcript (core/transcript.js). TC-TRN-1..9. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    TALK, TIP, toSeconds, clock, parseTranscript, talkStats, tipsFromStats, cuesToText, toPieces, parseCoach, trendRows, wordsOf
} from '../js/core/transcript.js';

// The shape Zoom gives next to a cloud recording ("Audio transcript", .vtt). Names and text are made up.
const ZOOM_VTT = [
    'WEBVTT',
    '',
    '1',
    '00:00:00.000 --> 00:00:20.000',
    'Dana Levi: שלום לכולם, היום נדבר על מיון. אה, מי זוכר מה זה מיון בועות?',
    '',
    '2',
    '00:00:20.000 --> 00:00:30.000',
    'Yossi Cohen: זה שמחליפים שכנים.',
    '',
    '3',
    '00:00:30.000 --> 00:02:00.000',
    'Dana Levi: נכון. כאילו, בכל מעבר האיבר הגדול עולה לסוף. בעצם זה הכול.',
    ''
].join('\r\n');

test('TC-TRN-1: a Zoom .vtt file: times, who spoke, and the text without the name', () =>
{
    const t = parseTranscript(ZOOM_VTT);
    assert.equal(t.timed, true);
    assert.equal(t.cues.length, 3);
    assert.deepEqual(t.cues.map((c) => c.who), ['Dana Levi', 'Yossi Cohen', 'Dana Levi']);
    assert.equal(t.cues[1].text, 'זה שמחליפים שכנים.');
    assert.equal(t.cues[0].start, 0);
    assert.equal(t.cues[2].end, 120);
});

test('TC-TRN-2: .srt (numbers, commas) and Teams voice tags are read the same way', () =>
{
    const srt = '1\n00:00:01,500 --> 00:00:04,000\nHello class\nsecond line\n\n2\n00:00:04,000 --> 00:00:09,250\nAny questions?\n';
    const a = parseTranscript(srt);
    assert.equal(a.cues.length, 2);
    assert.equal(a.cues[0].start, 1.5);
    assert.equal(a.cues[0].text, 'Hello class second line');
    assert.equal(a.cues[1].end, 9.25);
    assert.equal(a.cues[0].who, '', 'no names in this file');

    const teams = 'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\n<v Dana Levi>Welcome</v>\n\n00:00:05.000 --> 00:00:07.000\n<v Yossi Cohen>Thanks <c.loud>a lot</c></v>\n';
    const b = parseTranscript(teams);
    assert.deepEqual(b.cues.map((c) => [c.who, c.text]), [['Dana Levi', 'Welcome'], ['Yossi Cohen', 'Thanks a lot']]);
});

test('TC-TRN-3: Zoom saved captions, lines that start with a time, and plain text', () =>
{
    const saved = '[Dana Levi] 09:00:05\nGood morning\n\n[Yossi Cohen] 09:00:20\nHi\n[Dana Levi] 09:01:05\nLet us start\n';
    const a = parseTranscript(saved);
    assert.equal(a.timed, true);
    assert.deepEqual(a.cues.map((c) => c.who), ['Dana Levi', 'Yossi Cohen', 'Dana Levi']);
    assert.equal(a.cues[0].end, a.cues[1].start, 'a cue ends where the next one starts');
    assert.equal(talkStats(a.cues).minutes, 1, 'clock times of the day work too: only the difference counts');

    const marked = '# my notes\n[0:00:00] <Dana Levi> first part\n[0:00:45] second part\n[0:01:30] <Yossi Cohen> a question?\n';
    const b = parseTranscript(marked);
    assert.deepEqual(b.cues.map((c) => [c.start, c.who]), [[0, 'Dana Levi'], [45, 'Dana Levi'], [90, 'Yossi Cohen']]);

    const plain = parseTranscript('Just a paragraph of speech.\n\nAnother one, 10:30 was mentioned.\n');
    assert.equal(plain.timed, false);
    assert.equal(plain.cues.length, 2);
    assert.equal(talkStats(plain.cues).wpm, null, 'no times: no per-minute numbers');
    assert.deepEqual(parseTranscript('').cues, []);
});

test('TC-TRN-4: a sentence with a colon is not a person, but in a file written with names a one-time speaker is', () =>
{
    const t = parseTranscript('00:00:00.000 --> 00:00:05.000\nNote: bring a laptop\n\n00:00:05.000 --> 00:00:09.000\nWe start at 10:30: be on time\n\n00:00:09.000 --> 00:00:12.000\nand we end at noon\n');
    assert.deepEqual(t.cues.map((c) => c.who), ['', '', '']);
    assert.equal(t.cues[0].text, 'Note: bring a laptop');
    assert.equal(parseTranscript(ZOOM_VTT).cues[1].who, 'Yossi Cohen', 'spoke once, still a speaker (his name must not stay in the text)');
    assert.equal(toSeconds('1:02:03.5'), 3723.5);
    assert.equal(toSeconds('02:03'), 123);
    assert.equal(toSeconds('no time'), null);
    assert.equal(clock(3723), '1:02:03');
    assert.equal(clock(65), '1:05');
});

test('TC-TRN-5: the numbers of a lesson: minutes, pace, filler words, questions of the main speaker, share, turns', () =>
{
    const s = talkStats(parseTranscript(ZOOM_VTT).cues);
    assert.equal(s.minutes, 2);
    assert.equal(s.words, 13 + 3 + 11);
    assert.equal(s.wpm, Math.round(27 / 2));
    assert.equal(s.fillers, 2, 'אה, כאילו ("בעצם" is often a real word, so it is not counted)');
    assert.equal(s.fillersPerMin, 1);
    assert.deepEqual(s.topFillers, [{ word: 'אה', count: 1 }, { word: 'כאילו', count: 1 }]);
    assert.equal(s.questions, 1, 'only the main speaker\'s questions are counted');
    assert.equal(s.speakers, 2);
    assert.equal(s.mainShare, 0.89);
    assert.equal(s.otherTurns, 1);
    assert.equal(s.longestRunMin, 1.5, 'from 0:30 to 2:00 nobody else spoke');

    // a lesson recorded from the lecturer's laptop: every voice is under ONE name, so "who spoke" is unknown
    const oneMic = talkStats(parseTranscript('00:00:00.000 --> 00:02:00.000\nDana Levi: לא, לא, לא. זה נורא נורא חשוב, 5 5 פעמים.\n\n00:02:00.000 --> 00:04:00.000\nDana Levi: נמשיך.\n').cues);
    assert.equal(oneMic.speakers, 1);
    assert.equal(oneMic.mainShare, null);
    assert.equal(oneMic.longestRunMin, null, 'never "nobody else spoke for 90 minutes" from a one-microphone file');
    assert.equal(oneMic.repeats, 3, '"לא לא לא" = 2, "נורא נורא" = 1; numbers do not count');
    assert.equal(oneMic.repeatsPerMin, 0.8);
    assert.deepEqual(wordsOf('שלום, "עולם"! (test)'), ['שלום', 'עולם', 'test']);
});

test('TC-TRN-6: tips come from fixed limits: fast, many fillers (with the word), few questions, one long run', () =>
{
    const fast = tipsFromStats({ minutes: 60, wpm: TALK.FAST_WPM + 20, fillersPerMin: TALK.MANY_FILLERS + 1,
        topFillers: [{ word: 'כאילו', count: 300 }], questions: 2, longestRunMin: 45 });
    assert.deepEqual(fast.map((x) => x.code), [TIP.PACE_FAST, TIP.FILLERS, TIP.QUESTIONS_FEW, TIP.LONG_RUN]);
    assert.equal(fast[1].word, 'כאילו');
    assert.equal(fast[0].value, TALK.FAST_WPM + 20);

    const fine = tipsFromStats({ minutes: 60, wpm: 110, fillersPerMin: 1, topFillers: [], questions: 12, longestRunMin: 8 });
    assert.deepEqual(fine.map((x) => x.code), [TIP.PACE_OK, TIP.FILLERS_OK, TIP.QUESTIONS_OK]);

    const stuck = tipsFromStats({ minutes: 60, wpm: 110, fillersPerMin: 1, topFillers: [], repeatsPerMin: TALK.MANY_REPEATS, questions: 12, longestRunMin: null });
    assert.equal(stuck[0].code, TIP.REPEATS);

    const slow = tipsFromStats({ minutes: 30, wpm: TALK.SLOW_WPM - 1, fillersPerMin: 0, topFillers: [], questions: 3, longestRunMin: null });
    assert.equal(slow[0].code, TIP.PACE_SLOW);
    assert.deepEqual(tipsFromStats(talkStats(parseTranscript('only text').cues)).map((x) => x.code), [TIP.NO_TIMES]);
});

test('TC-TRN-7: the stored text never holds a name, and long text is cut into pieces without losing a line', () =>
{
    const text = cuesToText(parseTranscript(ZOOM_VTT).cues, 'דובר');
    assert.ok(!text.includes('Dana') && !text.includes('Yossi'), 'names are replaced');
    assert.ok(text.startsWith('[0:00] דובר 1: שלום לכולם'));
    assert.ok(text.includes('[0:20] דובר 2: זה שמחליפים שכנים.'));
    assert.ok(text.includes('[0:30] דובר 1: נכון.'));
    assert.equal(cuesToText(parseTranscript('one\ntwo').cues, 'Speaker'), 'one\ntwo');
    const again = talkStats(parseTranscript(text).cues);        // the stored text can be read back: same words and speakers
    assert.deepEqual([again.words, again.fillers, again.speakers, again.otherTurns], [27, 2, 2, 1]);

    const long = Array.from({ length: 50 }, (x, i) => 'line number ' + i + ' ' + 'x'.repeat(40)).join('\n');
    const pieces = toPieces(long, 200);
    assert.ok(pieces.length > 10);
    assert.ok(pieces.every((p) => p.length <= 200));
    assert.equal(pieces.join('\n'), long);
    assert.deepEqual(toPieces('a'.repeat(450), 200).map((p) => p.length), [200, 200, 50], 'one endless line is cut');
    assert.deepEqual(toPieces('', 200), []);
});

test('TC-TRN-8: the AI report is read from JSON and always stays small', () =>
{
    const answer = '```json\n' + JSON.stringify({
        summary: 'Sorting, then a demo.',
        good: ['Clear example', 'Good pace', 'Asked the class', 'A fourth line that must be dropped'],
        improve: 'Repeat the definition',
        unclear: [{ at: '12:30', what: 'Why bubble sort is quadratic' }],
        promises: [{ at: '40:10', text: 'A demo "in ten minutes" that never came' }],
        language: ['x'.repeat(1000)]
    }) + '\n```';
    const r = parseCoach(answer);
    assert.equal(r.summary, 'Sorting, then a demo.');
    assert.equal(r.good.length, TALK.REPORT_ITEMS);
    assert.deepEqual(r.improve, ['Repeat the definition']);
    assert.deepEqual(r.unclear, ['12:30 - Why bubble sort is quadratic']);
    assert.deepEqual(r.promises, ['40:10 - A demo "in ten minutes" that never came']);
    assert.equal(r.language[0].length, TALK.REPORT_CHARS);
    assert.equal(parseCoach('sorry, I cannot'), null);
    assert.equal(parseCoach('{"other":1}'), null);
    assert.equal(parseCoach('{broken'), null);
});

test('TC-TRN-9: the list over the semester: only lessons with a report, oldest first', () =>
{
    const sessions = [
        { id: 'c', title: 'Lesson 3', startedAt: 300 },
        { id: 'a', title: 'Lesson 1', startedAt: 100 },
        { id: 'b', title: 'Lesson 2', startedAt: 200 }
    ];
    const reports = { a: { stats: { wpm: 150, fillersPerMin: 6, questions: 2 } }, c: { stats: { wpm: 120, fillersPerMin: 3, questions: 9 } }, b: {} };
    assert.deepEqual(trendRows(sessions, reports), [
        { id: 'a', title: 'Lesson 1', wpm: 150, fillersPerMin: 6, questions: 2 },
        { id: 'c', title: 'Lesson 3', wpm: 120, fillersPerMin: 3, questions: 9 }
    ]);
    assert.deepEqual(trendRows(sessions, {}), []);
});
