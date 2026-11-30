// =====================================================================
//  comments.js - the comment feed (lecturer and student pages)
// =====================================================================
// Private comments are visible only to the lecturer and the author (the
// security rules enforce it); anonymous comments store no name at all.
// Public comments get emoji reactions (👍 "me too" and a few more): everyone,
// the lecturer too, sees how many of each, never who.
// The author edits or deletes his own comment (Maor, 30 Nov 2026: "if people made a mistake
// they can change it"); an edited comment says so. The local server has no edit.

import { el, fill, when, toast, ask } from './dom.js';
import { t } from './i18n.js';
import { REACTIONS, toggleEmoji, tally, byLikes } from '../core/reactions.js';

/**
 * Connects a feed, a text box and a send button to a session's comments.
 * @param {object} store - data layer
 * @param {object} user - signed-in user
 * @param {string} sid - session id
 * @param {{feed:Element, input:HTMLInputElement, send:HTMLButtonElement,
 *          visibility?:HTMLSelectElement, anonymous?:HTMLInputElement, top?:HTMLInputElement}} ui - elements
 *          (top: the lecturer's "most 👍 first", decision 61)
 * @returns {function():void} stop watching
 */
export function bindComments(store, user, sid, ui)
{
    const view = { comments: [], reactions: [], shown: 0, editing: null };
    const canEdit = typeof store.editComment === 'function';
    const draw = () =>
    {
        if (view.editing !== null)
        {
            return;                            // a comment is being edited: the feed waits, so nothing typed is lost
        }
        const grew = view.comments.length !== view.shown;
        view.shown = view.comments.length;
        const tallies = tally(view.reactions, user.uid);
        const top = ui.top ? ui.top.checked : false;
        render(ui.feed, top ? byLikes(view.comments, tallies) : view.comments, user, tallies, (cid, mine, key) =>
        {
            store.react(sid, cid, toggleEmoji(mine, key)).catch((e) => toast(t('error') + ': ' + e.message, 'error'));
        }, grew && !top, canEdit ? { edit: startEdit, remove: remove } : null);
    };
    const stopEdit = () =>
    {
        view.editing = null;
        draw();
    };
    /**
     * Turns my comment's text into a box with "Save" and "Cancel" (Esc cancels, Ctrl+Enter saves).
     * @param {object} c - the comment
     * @param {Element} p - its text on the page
     */
    const startEdit = (c, p) =>
    {
        if (view.editing !== null)
        {
            return;
        }
        view.editing = c.id;
        const box = el('textarea', { class: 'comment-edit', maxlength: '2000', dir: 'auto', rows: '3', 'aria-label': t('commentEdit') });
        box.value = c.text;
        const save = el('button', { class: 'small', type: 'button', text: t('commentSave') });
        save.onclick = async () =>
        {
            const text = box.value.trim();
            if (text === '')
            {
                box.focus();
                return;
            }
            save.disabled = true;
            try
            {
                if (text !== c.text)
                {
                    await store.editComment(sid, c.id, text.slice(0, 2000));
                }
                stopEdit();
            }
            catch (e)
            {
                save.disabled = false;
                toast(t('error') + ': ' + e.message, 'error');
            }
        };
        const cancel = el('button', { class: 'secondary small', type: 'button', text: t('cancel'), onclick: stopEdit });
        box.onkeydown = (ev) =>
        {
            if (ev.key === 'Escape')
            {
                stopEdit();
            }
            else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))
            {
                save.click();
            }
        };
        p.replaceWith(el('div', { class: 'comment-editor' }, [box, el('div', { class: 'row' }, [save, cancel])]));
        box.focus();
    };
    /**
     * Deletes my comment, after asking.
     * @param {object} c - the comment
     */
    const remove = async (c) =>
    {
        if (!await ask(t('commentDeleteAsk'), t('commentDelete'), t('cancel'), true))
        {
            return;
        }
        try
        {
            await store.deleteComment(sid, c.id);
        }
        catch (e)
        {
            toast(t('error') + ': ' + e.message, 'error');
        }
    };
    if (ui.top)
    {
        ui.top.onchange = () =>
        {
            draw();
            ui.feed.scrollTop = ui.top.checked ? 0 : ui.feed.scrollHeight;
        };
    }
    const stopComments = store.watchComments(sid, (list) =>
    {
        view.comments = list;
        draw();
    });
    const stopReactions = store.watchReactions(sid, (list) =>
    {
        view.reactions = list;
        draw();
    });
    const unsub = () =>
    {
        stopComments();
        stopReactions();
    };
    // The student's button says who will read it, at the moment he sends (red-team review, 30 Nov 2026:
    // the choice sat in a list under the field and stayed as last used, so a question went private by mistake).
    const sayWho = () =>
    {
        if (ui.visibility)
        {
            ui.send.textContent = t(ui.visibility.value === 'private' ? 'sendPrivate' : 'sendPublic');
        }
    };
    if (ui.visibility)
    {
        ui.visibility.setAttribute('aria-label', t('whoSees'));
        ui.visibility.addEventListener('change', sayWho);
        sayWho();
    }
    const send = async () =>
    {
        const text = ui.input.value.trim();
        if (text === '')
        {
            return;
        }
        ui.input.value = '';
        try
        {
            await store.addComment(sid, {
                text: text.slice(0, 2000),
                visibility: ui.visibility ? ui.visibility.value : 'public',
                anonymous: ui.anonymous ? ui.anonymous.checked : false
            });
        }
        catch (e)
        {
            if (ui.input.value === '')
            {
                ui.input.value = text;              // nothing is lost: the text is back in the field
            }
            toast(t('error') + ': ' + e.message, 'error');
        }
    };
    ui.send.onclick = send;
    ui.input.onkeydown = (ev) =>
    {
        if (ev.key === 'Enter')
        {
            send();
        }
    };
    return unsub;
}

/**
 * Draws the comments, newest at the bottom; scrolls down only when a comment was added
 * (not when someone reacts, so the list does not jump while reading).
 * @param {Element} feed - container
 * @param {object[]} list - comments
 * @param {object} user - signed-in user
 * @param {Map<string, {counts:object, mine:string[]}>} reactions - by comment id
 * @param {function(string, string[], string):void} onReact - (comment id, my emojis, tapped key)
 * @param {boolean} scroll - scroll to the newest
 * @param {?{edit:function(object, Element):void, remove:function(object):void}} mine - edit and delete my own (null: not here)
 */
function render(feed, list, user, reactions, onReact, scroll, mine)
{
    const items = [];
    for (const c of list)
    {
        let who = c.authorName || t('anonymousName');
        if (c.fromLecturer)
        {
            who = t('lecturerName');
        }
        const classes = ['comment'];
        if (c.visibility === 'private')
        {
            classes.push('private');
        }
        if (c.fromLecturer)
        {
            classes.push('lecturer');
        }
        const meta = [el('span', { text: who }), el('span', { text: when(c.createdAt) })];
        if (c.visibility === 'private')
        {
            meta.push(el('span', { text: '🔒 ' + t('private') }));
        }
        if (c.pending)
        {
            meta.push(el('span', { class: 'badge pending', text: '⏳' }));
        }
        if (c.editedAt)
        {
            meta.push(el('span', { class: 'edited', text: '(' + t('commentEdited') + ')' }));
        }
        const text = el('p', { text: c.text, dir: 'auto' });
        if (c.authorUid === user.uid && mine && !c.pending)
        {
            const short = c.text.length > 40 ? c.text.slice(0, 40) + '…' : c.text;
            meta.push(el('span', { class: 'mine-actions' }, [
                el('button', { class: 'secondary small c-edit', type: 'button', text: t('commentEdit'), 'aria-label': t('commentEdit') + ': ' + short, onclick: () => mine.edit(c, text) }),
                el('button', { class: 'secondary small c-delete', type: 'button', text: t('commentDelete'), 'aria-label': t('commentDelete') + ': ' + short, onclick: () => mine.remove(c) })
            ]));
        }
        else if (c.authorUid === user.uid)
        {
            meta.push(el('span', { text: '·' }));
        }
        // a private note is hidden while the lecturer's page is in projector mode (on the board): this line takes its place
        items.push(el('div', { class: classes.join(' '), 'data-hidden': c.visibility === 'private' ? t('projectorHiddenNote') : null }, [
            el('div', { class: 'meta' }, meta),
            text,
            c.visibility === 'public' && !c.pending ? reactionRow(c.id, reactions.get(c.id), onReact) : null
        ]));
    }
    fill(feed, ...items);
    if (scroll)
    {
        feed.scrollTop = feed.scrollHeight;
    }
}

/**
 * The emoji buttons under a public comment: each shows its count; mine are highlighted.
 * @param {string} cid - comment id
 * @param {{counts:object, mine:string[]}|undefined} r - this comment's reactions
 * @param {function(string, string[], string):void} onReact - called on a tap
 * @returns {Element} the row
 */
function reactionRow(cid, r, onReact)
{
    const counts = r ? r.counts : {};
    const mine = r ? r.mine : [];
    return el('div', { class: 'reactions' }, REACTIONS.map((x) => el('button', {
        class: 'react' + (mine.includes(x.key) ? ' mine' : '') + (counts[x.key] ? ' used' : ''),
        type: 'button',
        title: t('react_' + x.key),
        'aria-label': t('react_' + x.key) + (counts[x.key] ? ' ' + counts[x.key] : ''),
        'aria-pressed': mine.includes(x.key) ? 'true' : 'false',
        text: x.emoji + (counts[x.key] ? ' ' + counts[x.key] : ''),
        onclick: () => onReact(cid, mine, x.key)
    })));
}
