// =====================================================================
//  asks.js - a request with a note, on the student's side (decision 65)
// =====================================================================
// One small box, used on a lesson's card ("I was here, mark me") and on an assignment's card
// ("more time, please"): a button that opens a note, then where the request stands, in words
// (waiting / yes / no), so the student never wonders whether it arrived.

import { el, fill, toast } from './dom.js';
import { t } from './i18n.js';
import { REQUESTS, cleanNote, askState } from '../core/requests.js';

/**
 * Builds the box.
 * @param {{label:string, open:string, again:string, placeholder:string, send:function(string):Promise<void>,
 *          waiting:string, no:string, ok:function(object):string}} o - its words, and how to send the note
 * @returns {{node:Element, draw:function(?object, boolean):void}} draw(request, mayAsk) shows where it stands
 */
export function askBox(o)
{
    const node = el('div', { class: 'ask-box', hidden: true });
    const note = el('textarea', { rows: 3, maxlength: REQUESTS.NOTE_MAX, placeholder: o.placeholder, 'aria-label': o.label });
    const send = el('button', { type: 'button', class: 'small', text: t('askSend') });
    const cancel = el('button', { type: 'button', class: 'secondary small', text: t('cancel') });
    let req = null;
    let may = false;
    let writing = false;
    let shown = '';

    const draw = () =>
    {
        const state = askState(req);
        const key = JSON.stringify([state, may, writing, req && req.note, req && req.until]);
        if (key === shown)
        {
            return;                     // the same: a note being typed is never wiped
        }
        shown = key;
        const parts = [];
        if (state === 'waiting')
        {
            parts.push(el('p', { class: 'ask-state waiting', role: 'status', text: '⏳ ' + o.waiting }),
                el('p', { class: 'ask-note', dir: 'auto', text: '“' + req.note + '”' }));
        }
        else if (state === 'ok')
        {
            parts.push(el('p', { class: 'ask-state ok', role: 'status', text: '✓ ' + o.ok(req) }));
        }
        else if (state === 'no')
        {
            parts.push(el('p', { class: 'ask-state no', role: 'status', text: o.no }));
        }
        if ((state === 'none' || state === 'no') && may)
        {
            if (writing)
            {
                parts.push(el('label', { class: 'ask-label', text: o.label }), note, el('div', { class: 'row' }, [send, cancel]));
            }
            else
            {
                parts.push(el('button', {
                    type: 'button', class: 'secondary small ask-open', text: state === 'no' ? o.again : o.open,
                    onclick: () =>
                    {
                        writing = true;
                        draw();
                        note.focus();
                    }
                }));
            }
        }
        fill(node, ...parts);
        node.hidden = parts.length === 0;
    };

    send.onclick = async () =>
    {
        const text = cleanNote(note.value);
        if (text === '')
        {
            toast(t('askNeedNote'), 'warn');
            note.focus();
            return;
        }
        send.disabled = true;
        try
        {
            await o.send(text);
            writing = false;
            note.value = '';
            toast('✓ ' + t('askSentToast'));
        }
        catch (e)
        {
            toast(t('error') + ': ' + e.message, 'error');
        }
        send.disabled = false;
        draw();
    };
    cancel.onclick = () =>
    {
        writing = false;
        draw();
    };
    return {
        node: node,
        draw: (request, mayAsk) =>
        {
            req = request;
            may = mayAsk;
            draw();
        }
    };
}
