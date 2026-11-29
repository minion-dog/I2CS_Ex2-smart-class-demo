// Tests of "download everything" (web/js/core/archive.js) and the zip writer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeName, csv, buildArchive } from '../js/core/archive.js';
import { base64ToBytes } from '../js/core/assignments.js';
import { makeZip } from '../js/core/xlsx.js';
import { readZip } from './zip-helper.js';

const T0 = new Date(2026, 10, 4, 10, 5).getTime();

test('TC-ZIP-1: safe names and Excel-friendly CSV (Hebrew, commas, quotes)', () =>
{
    assert.equal(safeName('a/b:c*?'), 'a_b_c__');
    assert.equal(safeName('..secret'), '_secret');
    assert.equal(safeName(''), '_');
    const text = csv([['שם', 'הערה'], ['דנה', 'שלום, "עולם"']]);
    assert.ok(text.startsWith('﻿'));
    assert.ok(text.includes('"שלום, ""עולם"""'));
});

test('TC-ZIP-4: a name or a comment that starts like a formula is written as text, a number stays a number', () =>
{
    const line = csv([['=HYPERLINK("http://x.example","click")', '@SUM(A1)', '+1+1', '-2+3', '\tx', 'שלום', '-5', -5, 7.5, '']])
        .slice(1).replace(/\r\n$/, '');
    assert.equal(line, '"\'=HYPERLINK(""http://x.example"",""click"")","\'@SUM(A1)","\'+1+1","\'-2+3","\'\tx",שלום,-5,-5,7.5,');
    // a real comment from the archive: the lesson's comments file
    const sheet = csv([['time', 'visibility', 'from', 'text'], ['10:05', 'public', '=1+1', '-- no idea']]);
    assert.ok(sheet.includes('"\'=1+1","\'-- no idea"'), 'the author and the text cannot run');
});

test('TC-ZIP-2: one folder per lecture and per assignment, with every part', () =>
{
    const files = buildArchive({
        date: '2026-11-25',
        roster: [{ first: 'Dana', last: 'Levi', id: '1', email: 'dana@x', group: '3' },
            { first: 'Omer', last: 'Bar', id: '2', email: 'omer@x', group: '3' },
            { first: 'Lea', last: 'Gold', id: '3', email: 'lea@x', group: '3' },
            { first: 'The', last: 'Lecturer', id: '', email: 'boss@x', group: '', staff: true }],
        lectures: [{
            session: { id: 's1', title: 'Intro / week 1', startedAt: T0, summary: '# Summary' },
            attendance: { 'dana@x': { email: 'dana@x', name: 'Dana', status: 'present', scannedAt: T0, face: 2, photoV: 1 } },
            comments: [{ createdAt: T0, visibility: 'public', authorName: null, text: 'Q?' }],
            quizzes: [{ title: 'Week 1', questions: [{ q: 'Q', options: ['a', 'b'], seconds: 20 }], key: [1],
                state: { starts: [0] }, answers: [{ uid: 'u', name: 'Dana', index: 0, option: 1, at: 0 }] }],
            transcript: [{ index: 1, text: 'part two' }, { index: 0, text: 'part one' }],
            photo: { v: 1, image: 'data:image/jpeg;base64,AAEC', boxes: [{ id: 2, x: 0.1, y: 0.2, w: 0.03, h: 0.04 }] },
            coach: { stats: { minutes: 3.2, wpm: 87, fillersPerMin: 3.8, repeatsPerMin: 0.3, questions: 2 },
                report: { summary: 'Bubble sort.', good: ['clear example'], improve: [], unclear: ['1:27 why squared'], promises: [], language: [] } }
        }, {
            // an ended lesson: its photo was deleted, only the numbers were kept
            session: { id: 's2', title: 'Week 2', startedAt: T0 + 7 * 86400000, endedAt: T0 + 7 * 86400000 + 5400000,
                headcount: { v: 2, count: 32, inPerson: 38, confirmed: 30, notFound: 1, at: 1 } },
            attendance: { 'dana@x': { email: 'dana@x', name: 'Dana', status: 'present', scannedAt: T0, face: 5, photoV: 2 },
                'omer@x': { email: 'omer@x', name: 'Omer', status: 'present', scannedAt: T0, face: -2, photoV: 2 },
                'lea@x': { email: 'lea@x', name: 'Lea', status: 'present', scannedAt: T0, face: 3, photoV: 1 } },
            comments: [], quizzes: [], transcript: [], photo: null, coach: null
        }],
        assignments: [{ assignment: { title: 'Ex2', requirements: 'Do it', dueAt: T0 + 3600000, pdf: { name: 'Ex 2 / sheet.pdf', size: 3, parts: 1 } },
            pdf: 'AAEC',
            submissions: [
                { email: 'dana@x', name: 'Dana', repoUrl: 'https://github.com/a/b', grade: 95, feedback: 'Well done',
                    submittedAt: T0, receivedAt: T0 + 60000, files: [{ name: '../Main.java', text: 'class Main {}' }] },
                // the phone's clock says "on time" (submittedAt), the server's clock (receivedAt) says 90 minutes late
                { email: 'omer@x', name: 'Omer', repoUrl: '', submittedAt: T0, receivedAt: T0 + 3600000 + 90 * 60000, files: [] }] }]
    });
    const paths = files.map((f) => f.path);
    const L = 'SmartClass-2026-11-25/lectures/01 2026-11-04 Intro _ week 1/';
    for (const p of ['attendance.csv', 'photo-count.csv', 'comments.csv', 'polls-and-quizzes.csv', 'quiz-Week 1.csv', 'transcript.txt', 'summary.md',
        'lecturer-report.md'])
    {
        assert.ok(paths.includes(L + p), 'missing ' + p);
    }
    // No pictures of people leave the system: not the photo, not who stands in which box.
    assert.ok(!paths.some((p) => /\.jpe?g$|faces/i.test(p)), 'the class photo and the boxes are never exported');
    assert.ok(!files.some((f) => typeof f.data === 'string' && f.data.includes('data:image')), 'no image data inside any text file');
    const A = 'SmartClass-2026-11-25/assignments/Ex2/';
    for (const p of ['requirements.md', 'Ex 2 _ sheet.pdf', 'grades.csv', 'dana@x/link.txt', 'dana@x/feedback.md', 'dana@x/files/__Main.java'])
    {
        assert.ok(paths.includes(A + p), 'missing ' + p);
    }
    assert.ok(!paths.some((p) => p.includes('review')), 'the students\' AI checks are private: not in the archive');
    const get = (p) => files.find((f) => f.path === p).data;
    assert.equal(get(L + 'transcript.txt'), 'part one\r\n\r\npart two', 'transcript in order');
    assert.match(get(L + 'attendance.csv'), /dana@x,Dana,present,2026-11-04 10:05,yes/, 'marked herself: yes (no box number)');
    assert.match(get(L + 'photo-count.csv'), /\r\n1,1,1,0\r\n/, 'open lesson: counted from the photo');
    const L2 = 'SmartClass-2026-11-25/lectures/02 2026-11-11 Week 2/';
    assert.match(get(L2 + 'photo-count.csv'), /\r\n38,32,30,1\r\n/, 'ended lesson: the numbers that were kept');
    const att2 = get(L2 + 'attendance.csv');
    assert.match(att2, /dana@x,Dana,present,[^,]*,yes/);
    assert.match(att2, /omer@x,Omer,present,[^,]*,not in photo/);
    assert.match(att2, /lea@x,Lea,present,[^,]*,\r\n/, 'marked only on an older photo: not counted');
    assert.match(get(L + 'lecturer-report.md'), /words per minute: 87[\s\S]*## Unclear moments\r\n- 1:27 why squared/);
    assert.match(get(L + 'quiz-Week 1.csv'), /1,Dana,1000,1,b ✓/);
    assert.match(get(L + 'polls-and-quizzes.csv'), /Week 1,Q,b,1,✓/);
    assert.deepEqual([...get(A + 'Ex 2 _ sheet.pdf')], [0, 1, 2], 'the lecturer\'s PDF, byte for byte');
    assert.match(get(A + 'requirements.md'), /Due: 2026-11-04 11:05/);
    const grades = get(A + 'grades.csv');
    assert.match(grades, /dana@x,Dana,2026-11-04 10:06,on time,,95,https:\/\/github.com\/a\/b/);
    assert.match(grades, /omer@x,Omer,2026-11-04 12:35,late,90,,/, 'late by the server\'s clock');
    assert.match(grades, /lea@x,Lea Gold,,not submitted,,,/, 'who did not submit is listed too');
    assert.ok(!grades.includes('boss@x'), 'the lecturer is not a student');
    assert.ok(paths.every((p) => !p.includes('..')), 'no ".." in any path');
});

test('TC-ZIP-3: the zip opens and keeps the files byte for byte', async () =>
{
    const zip = makeZip([{ path: 'a/שלום.txt', data: 'שלום' }, { path: 'b.bin', data: base64ToBytes('AAEC/w==') }]);
    const entries = await readZip(zip);
    assert.equal(new TextDecoder().decode(entries['a/שלום.txt']), 'שלום');
    assert.deepEqual([...entries['b.bin']], [0, 1, 2, 255]);
});
