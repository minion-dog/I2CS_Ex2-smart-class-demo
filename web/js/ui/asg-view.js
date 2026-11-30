// =====================================================================
//  asg-view.js - the notes and the files of an assignment, as both pages show them (decision 87)
// =====================================================================
// The lecturer's "Update" panel and the student's assignment card show the same lines: a note
// with its date ("edited" when it was), "the deadline moved: from ... to ...", and a file with
// its size. The words are made here once, so the two pages never say it differently.

import { el, when } from './dom.js';
import { t } from './i18n.js';
import { isNewNote, fileSize } from '../core/assignment-updates.js';

/**
 * What a note says.
 * @param {{kind:string, text?:string, from?:number, to?:number}} n - a note
 * @returns {string} the words, with 📅 for a moved deadline
 */
export function noteWords(n)
{
    if (n.kind !== 'due')
    {
        return n.text;
    }
    if (n.from === 0)
    {
        return '📅 ' + t('dueSetNote').replace('{to}', when(n.to));
    }
    if (n.to === 0)
    {
        return '📅 ' + t('dueRemovedNote');
    }
    return '📅 ' + t('dueMovedNote').replace('{from}', when(n.from)).replace('{to}', when(n.to));
}

/**
 * One note as a line of a list: "new" (for two days), the words, the date, the buttons.
 * @param {object} n - a note
 * @param {number} now - ms since 1970
 * @param {Element[]} [actions] - buttons at the end of the line (the lecturer's)
 * @returns {Element} li
 */
export function noteItem(n, now, actions)
{
    const fresh = isNewNote(n, now);
    return el('li', { class: 'asg-note' + (n.kind === 'due' ? ' due' : '') + (fresh ? ' new' : ''), 'data-note': n.id }, [
        el('div', { class: 'asg-note-body' }, [
            fresh ? el('span', { class: 'chip note-new', text: t('noteNew') }) : null,
            el('p', { class: 'asg-note-text', dir: n.kind === 'due' ? null : 'auto', text: noteWords(n) }),     // a note in English reads left to right
            el('small', { class: 'muted', text: when(n.at) + (n.editedAt ? ' · ' + t('commentEdited') : '') })
        ]),
        actions && actions.length > 0 ? el('div', { class: 'row asg-note-actions' }, actions) : null
    ]);
}

/**
 * A file's size in words: "120 KB", "1.4 MB".
 * @param {number} bytes - size
 * @returns {string} words
 */
export function sizeWords(bytes)
{
    const s = fileSize(bytes);
    return s.n + ' ' + s.unit;
}
