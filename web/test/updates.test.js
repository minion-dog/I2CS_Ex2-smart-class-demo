// Tests of an assignment that changes after it is published (web/js/core/assignment-updates.js;
// decision 87, Maor, 30 Nov 2026: "change the date and add files even if he already started, and
// add notes"). TC-UPD-1..4. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    UPDATES, cleanAssignmentNote, makeNote, withNote, editedNotes, withoutNote, assignmentNotes, isNewNote,
    fileProblem, fileMeta, assignmentFiles, filePartId, opensInTab, fileSize
} from '../js/core/assignment-updates.js';

const NOW = Date.UTC(2026, 10, 30, 18, 0);
const HOUR = 3600 * 1000;

test('TC-UPD-1 a note to the class: clean text, never empty; a moved deadline is a note of its own; newest first, at most 50', () =>
{
    assert.equal(cleanAssignmentNote('  In question 2,\r\nn > 0.  '), 'In question 2,\nn > 0.');
    assert.equal(cleanAssignmentNote(null), '');
    assert.equal(cleanAssignmentNote('x'.repeat(5000)).length, UPDATES.NOTE_MAX);
    const note = makeNote({ text: ' Use Java 17 ' }, NOW, 'n1');
    assert.deepEqual(note, { id: 'n1', kind: 'note', text: 'Use Java 17', at: NOW });
    assert.throws(() => makeNote({ text: '   ' }, NOW, 'n2'), /empty-note/);
    assert.throws(() => makeNote(null, NOW, 'n2'), /empty-note/);
    const moved = makeNote({ kind: 'due', from: NOW + 24 * HOUR, to: NOW + 72 * HOUR }, NOW + 1, 'n3');
    assert.deepEqual(moved, { id: 'n3', kind: 'due', from: NOW + 24 * HOUR, to: NOW + 72 * HOUR, at: NOW + 1 });
    assert.equal(makeNote({ kind: 'due', from: 0, to: NOW }, NOW, 'n4').from, 0, 'a deadline set where there was none');
    assert.throws(() => makeNote({ kind: 'due', from: NOW, to: NOW }, NOW, 'n5'), /same-due/);

    let notes = withNote(withNote(null, note), moved);
    assert.deepEqual(assignmentNotes({ notes: notes }).map((n) => n.id), ['n3', 'n1'], 'newest first');
    const junk = notes.concat([null, { id: 'x', kind: 'note', text: '', at: NOW }, { id: 'y', kind: 'due', at: NOW }, { kind: 'note', text: 'no id', at: NOW }]);
    assert.deepEqual(assignmentNotes({ notes: junk }).map((n) => n.id), ['n3', 'n1'], 'what is not a whole note is left out');
    assert.deepEqual(assignmentNotes({}), []);
    for (let i = 0; i < 60; i++)
    {
        notes = withNote(notes, makeNote({ text: 'note ' + i }, NOW + 10 + i, 'm' + i));
    }
    assert.equal(notes.length, UPDATES.NOTES_MAX, 'at most 50 notes are kept');
    assert.equal(notes[notes.length - 1].id, 'm59', 'the newest is kept');
    assert.ok(!notes.some((n) => n.id === 'n1'), 'the oldest went first');
});

test('TC-UPD-2 a note is changed or taken out; "the deadline moved" cannot be rewritten', () =>
{
    const notes = [makeNote({ text: 'Due on Sunday' }, NOW, 'n1'), makeNote({ kind: 'due', from: NOW, to: NOW + HOUR }, NOW, 'n2')];
    const changed = editedNotes(notes, 'n1', ' Due on Monday ', NOW + HOUR);
    assert.equal(changed[0].text, 'Due on Monday');
    assert.equal(changed[0].editedAt, NOW + HOUR);
    assert.equal(changed[0].at, NOW, 'it keeps its place in time');
    assert.equal(notes[0].text, 'Due on Sunday', 'the old list is not changed');
    assert.throws(() => editedNotes(notes, 'n2', 'tomorrow', NOW), /no-note/);
    assert.throws(() => editedNotes(notes, 'n9', 'x', NOW), /no-note/);
    assert.throws(() => editedNotes(notes, 'n1', ' ', NOW), /empty-note/);
    assert.deepEqual(withoutNote(notes, 'n1').map((n) => n.id), ['n2']);
    assert.deepEqual(withoutNote(null, 'n1'), []);
});

test('TC-UPD-3 a note is "new" for two days', () =>
{
    const note = makeNote({ text: 'x' }, NOW, 'n1');
    assert.ok(isNewNote(note, NOW + HOUR));
    assert.ok(isNewNote(note, NOW + 47 * HOUR));
    assert.ok(!isNewNote(note, NOW + 48 * HOUR));
    assert.ok(!isNewNote(null, NOW));
});

test('TC-UPD-4 files: not empty, at most 5 MB, at most 10; what is kept about each; shown in the order they were added', () =>
{
    assert.equal(fileProblem({ size: 1000 }, 0), '');
    assert.equal(fileProblem({ size: 0 }, 0), 'file-empty');
    assert.equal(fileProblem(null, 0), 'file-empty');
    assert.equal(fileProblem({ size: UPDATES.FILE_MAX_BYTES }, 0), '');
    assert.equal(fileProblem({ size: UPDATES.FILE_MAX_BYTES + 1 }, 0), 'file-too-big');
    assert.equal(fileProblem({ size: 10 }, UPDATES.FILES_MAX), 'too-many-files');

    const meta = fileMeta({ name: ' ../data/tests  input.txt ', size: 2048.4, type: 'text/plain' }, 1, NOW, 'f1');
    assert.deepEqual(meta, { id: 'f1', name: '.._data_tests input.txt', size: 2048, type: 'text/plain', parts: 1, at: NOW });
    assert.equal(fileMeta({ name: '', size: 5 }, 1, NOW, 'f2').name, 'file');
    assert.equal(fileMeta({ name: 'a.bin', size: 5 }, 1, NOW, 'f2').type, 'application/octet-stream');
    assert.equal(fileMeta({ name: 'x'.repeat(500), size: 5 }, 1, NOW, 'f2').name.length, UPDATES.NAME_MAX);

    const files = [fileMeta({ name: 'b.zip', size: 9 }, 1, NOW + 5, 'f2'), meta, { id: 'f3', name: 'no parts', parts: 0 }, null];
    assert.deepEqual(assignmentFiles({ files: files }).map((f) => f.id), ['f1', 'f2'], 'in order, and a file with no content is left out');
    assert.deepEqual(assignmentFiles({}), []);
    assert.equal(filePartId('f1', 3), 'f1_3');

    assert.ok(opensInTab({ type: 'application/pdf', name: 'sheet.pdf' }));
    assert.ok(opensInTab({ type: '', name: 'Sheet.PDF' }));
    assert.ok(opensInTab({ type: 'image/png', name: 'graph.png' }));
    assert.ok(!opensInTab({ type: 'application/zip', name: 'tests.zip' }), 'other files are downloaded');
    assert.ok(!opensInTab({ type: 'image/svg+xml', name: 'x.svg' }), 'an SVG may hold code: downloaded, not opened');

    assert.deepEqual(fileSize(1500), { n: 1, unit: 'KB' });
    assert.deepEqual(fileSize(100), { n: 1, unit: 'KB' });
    assert.deepEqual(fileSize(1.44 * 1024 * 1024), { n: 1.4, unit: 'MB' });
});
