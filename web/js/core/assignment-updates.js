// =====================================================================
//  assignment-updates.js - an assignment changes after it is published (decision 87)
// =====================================================================
// Maor, 30 Nov 2026 (evening): "on assignments the lecturer should be able to change the date
// and add files even if he already started, and add notes and things like that". After an
// assignment is published, its "Update" panel lets the lecturer:
//   - change its name and its deadline; a moved deadline is told to the class as a note
//     ("📅 The deadline moved: from ... to ..."), so nobody misses it;
//   - add files (any kind, up to FILE_MAX_BYTES each, FILES_MAX of them) and remove them;
//   - publish notes to the class, and edit or delete them.
// Students see the notes, newest first, and the files on the assignment's card; a note is
// marked "new" for NEW_MS.
//
// Storage, on the assignment itself (every student of the site may read it; only the
// lecturer may write it, as before):
//   notes  [{id, kind: 'note', text, at, editedAt?} | {id, kind: 'due', from, to, at}]
//   files  [{id, name, size, type, parts, at}]
// A file's content is base64 text cut into pieces, like the assignment's PDF: in Firebase
// assignments/{a}/files/{id}_{i} (the lecturer writes, students read).

/** Limits. */
export const UPDATES = Object.freeze({
    NOTE_MAX: 2000,                     // letters in a note
    NOTES_MAX: 50,                      // notes on one assignment (the oldest go first)
    FILES_MAX: 10,                      // files on one assignment
    FILE_MAX_BYTES: 5 * 1024 * 1024,    // one file, as the assignment's PDF
    NAME_MAX: 200,                      // letters in a file's name
    TYPE_MAX: 100,                      // letters in a file's type
    NEW_MS: 2 * 24 * 3600 * 1000        // a note is "new" for two days
});

/**
 * A note as typed, ready to keep: line ends made one kind, trimmed, at most NOTE_MAX letters.
 * @param {*} text - what was typed
 * @returns {string} the note ('' when there is nothing in it)
 */
export function cleanAssignmentNote(text)
{
    return String(text === null || text === undefined ? '' : text).replace(/\r\n?/g, '\n').trim().slice(0, UPDATES.NOTE_MAX);
}

/**
 * A new note: the lecturer's own words, or "the deadline moved".
 * @param {{text?:string}|{kind:'due', from:number, to:number}} input - what the note says
 * @param {number} now - ms since 1970
 * @param {string} id - a new id
 * @returns {object} the note to keep
 * @throws {Error} 'empty-note' when a written note has no text; 'same-due' when the deadline did not move
 */
export function makeNote(input, now, id)
{
    if (input && input.kind === 'due')
    {
        const from = Math.max(0, Math.round(Number(input.from) || 0));
        const to = Math.max(0, Math.round(Number(input.to) || 0));
        if (from === to)
        {
            throw new Error('same-due');
        }
        return { id: id, kind: 'due', from: from, to: to, at: now };
    }
    const text = cleanAssignmentNote(input ? input.text : '');
    if (text === '')
    {
        throw new Error('empty-note');
    }
    return { id: id, kind: 'note', text: text, at: now };
}

/**
 * The list of notes with one more; at most NOTES_MAX are kept (the oldest go first).
 * @param {?object[]} notes - the notes kept now
 * @param {object} note - from makeNote
 * @returns {object[]} new list
 */
export function withNote(notes, note)
{
    return (Array.isArray(notes) ? notes : []).concat([note]).slice(-UPDATES.NOTES_MAX);
}

/**
 * The list of notes with one note's text changed. Only a written note can be changed;
 * "the deadline moved" says what happened.
 * @param {?object[]} notes - the notes kept now
 * @param {string} id - the note
 * @param {*} text - the new text
 * @param {number} now - ms since 1970
 * @returns {object[]} new list
 * @throws {Error} 'no-note' when there is no such written note; 'empty-note' when the text is empty
 */
export function editedNotes(notes, id, text, now)
{
    const list = Array.isArray(notes) ? notes : [];
    const clean = cleanAssignmentNote(text);
    if (!list.some((n) => n && n.id === id && n.kind === 'note'))
    {
        throw new Error('no-note');
    }
    if (clean === '')
    {
        throw new Error('empty-note');
    }
    return list.map((n) => (n && n.id === id ? Object.assign({}, n, { text: clean, editedAt: now }) : n));
}

/**
 * The list of notes without one.
 * @param {?object[]} notes - the notes kept now
 * @param {string} id - the note to take out
 * @returns {object[]} new list
 */
export function withoutNote(notes, id)
{
    return (Array.isArray(notes) ? notes : []).filter((n) => n && n.id !== id);
}

/**
 * The notes of an assignment to show, newest first. Anything that is not a whole note is left out.
 * @param {{notes?:object[]}} a - assignment
 * @returns {object[]} notes
 */
export function assignmentNotes(a)
{
    const list = a && Array.isArray(a.notes) ? a.notes : [];
    return list.filter((n) => n && typeof n.at === 'number' && typeof n.id === 'string'
        && ((n.kind === 'note' && typeof n.text === 'string' && n.text !== '')
            || (n.kind === 'due' && typeof n.from === 'number' && typeof n.to === 'number')))
        .slice()
        .sort((x, y) => y.at - x.at);
}

/**
 * Whether a note is new: written in the last NEW_MS.
 * @param {{at:number}} note - a note
 * @param {number} now - ms since 1970
 * @returns {boolean} new
 */
export function isNewNote(note, now)
{
    return Boolean(note) && now - note.at < UPDATES.NEW_MS;
}

/**
 * Whether a file may be added: not empty, not too big, and room for one more.
 * @param {{size:number}} file - the file picked
 * @param {number} count - files on the assignment now
 * @returns {string} '' when it may, else the reason: 'file-empty' | 'file-too-big' | 'too-many-files'
 */
export function fileProblem(file, count)
{
    if (!file || !(file.size > 0))
    {
        return 'file-empty';
    }
    if (file.size > UPDATES.FILE_MAX_BYTES)
    {
        return 'file-too-big';
    }
    if (count >= UPDATES.FILES_MAX)
    {
        return 'too-many-files';
    }
    return '';
}

/**
 * What is kept about a file on the assignment (its content is kept apart, in pieces).
 * @param {{name:string, size:number, type?:string}} file - the file
 * @param {number} parts - how many pieces its content was cut into
 * @param {number} now - ms since 1970
 * @param {string} id - a new id
 * @returns {{id:string, name:string, size:number, type:string, parts:number, at:number}} meta
 */
export function fileMeta(file, parts, now, id)
{
    const name = String(file && file.name ? file.name : '').replace(/[\\/]/g, '_').replace(/\s+/g, ' ').trim().slice(0, UPDATES.NAME_MAX) || 'file';
    const type = String(file && file.type ? file.type : '').trim().slice(0, UPDATES.TYPE_MAX) || 'application/octet-stream';
    return { id: id, name: name, size: Math.max(0, Math.round(Number(file && file.size) || 0)), type: type, parts: parts, at: now };
}

/**
 * The files of an assignment to show, in the order they were added.
 * @param {{files?:object[]}} a - assignment
 * @returns {object[]} files
 */
export function assignmentFiles(a)
{
    const list = a && Array.isArray(a.files) ? a.files : [];
    return list.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string' && f.parts > 0)
        .slice()
        .sort((x, y) => (x.at || 0) - (y.at || 0));
}

/**
 * The id of a file's piece.
 * @param {string} fid - the file
 * @param {number} i - the piece, from 0
 * @returns {string} id
 */
export function filePartId(fid, i)
{
    return fid + '_' + i;
}

/**
 * Whether a browser can show a file in a tab (else it is downloaded).
 * @param {{type:string, name:string}} file - the file
 * @returns {boolean} a PDF, a picture or plain text
 */
export function opensInTab(file)
{
    const type = String(file && file.type || '').toLowerCase();
    return type === 'application/pdf' || /^image\/(png|jpe?g|gif|webp)$/.test(type) || type === 'text/plain'
        || /\.pdf$/i.test(String(file && file.name || ''));
}

/**
 * A file's size in words' numbers.
 * @param {number} bytes - size
 * @returns {{n:number, unit:'KB'|'MB'}} e.g. {n: 1.4, unit: 'MB'}
 */
export function fileSize(bytes)
{
    const b = Math.max(0, Number(bytes) || 0);
    if (b >= 1024 * 1024)
    {
        return { n: Math.round(b / (1024 * 1024) * 10) / 10, unit: 'MB' };
    }
    return { n: Math.max(1, Math.round(b / 1024)), unit: 'KB' };
}
