// =====================================================================
//  dom.js - small helpers for building the page safely
// =====================================================================
// WHY el() and never innerHTML with user text: a comment like
// "<img src=x onerror=...>" must show as text, not run as code (XSS).
// el() always puts text in with textContent.

/**
 * Creates an element.
 * @param {string} tag - e.g. 'div'
 * @param {object} [attrs] - attributes; 'class', 'text', 'on<event>' and 'dataset' are special
 * @param {(Node|string)[]} [children] - child nodes or text
 * @returns {HTMLElement} the element
 */
export function el(tag, attrs, children)
{
    const node = document.createElement(tag);
    const a = attrs || {};
    for (const key of Object.keys(a))
    {
        const v = a[key];
        if (v === null || v === undefined || v === false)
        {
            continue;
        }
        if (key === 'class')
        {
            node.className = v;
        }
        else if (key === 'text')
        {
            node.textContent = v;
        }
        else if (key === 'dataset')
        {
            Object.assign(node.dataset, v);
        }
        else if (key.startsWith('on') && typeof v === 'function')
        {
            node.addEventListener(key.slice(2), v);
        }
        else
        {
            node.setAttribute(key, v === true ? '' : String(v));
        }
    }
    for (const c of children || [])
    {
        if (c === null || c === undefined || c === false)
        {
            continue;
        }
        node.append(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
}

/**
 * Replaces all children of a node.
 * @param {Element} parent - container
 * @param {...(Node|string)} children - new content
 */
export function fill(parent, ...children)
{
    parent.replaceChildren(...children.filter((c) => c !== null && c !== undefined && c !== false));
}

/**
 * Asks a yes/no question INSIDE the page, before an action that cannot be taken back.
 * WHY not the browser's own confirm(): some browsers block it and answer "no" by
 * themselves (the browser pane of the Claude app, some in-app browsers on phones), so a
 * button such as "End the lesson" did nothing and said nothing (found 29 Nov 2026).
 * The question is a <dialog> of the page: the "yes" button says what it does, Esc or the
 * other button is "no".
 * @param {string} text - the question (a new line is kept)
 * @param {string} yes - the words of the button that does it, e.g. "End the lesson"
 * @param {string} no - the words of the button that does nothing, e.g. "Cancel"
 * @param {boolean} [deletes] - "yes" deletes something: it looks like a warning, not like the main button
 * @returns {Promise<boolean>} true when the user chose "yes"
 */
export function ask(text, yes, no, deletes)
{
    const dialog = document.createElement('dialog');
    if (typeof dialog.showModal !== 'function')
    {
        return Promise.resolve(window.confirm(text));      // a browser with no <dialog> (very old)
    }
    return new Promise((resolve) =>
    {
        let done = false;
        const answer = (value) =>
        {
            if (done)
            {
                return;
            }
            done = true;
            if (dialog.open)
            {
                dialog.close();
            }
            dialog.remove();
            resolve(value);
        };
        const yesButton = el('button', { class: 'ask-yes' + (deletes ? ' danger' : ''), type: 'button', text: yes, onclick: () => answer(true) });
        const noButton = el('button', { class: 'secondary ask-no', type: 'button', text: no, onclick: () => answer(false) });
        dialog.className = 'ask';
        dialog.setAttribute('aria-label', text);
        dialog.append(el('p', { class: 'ask-text', text: text }), el('div', { class: 'row ask-buttons' }, [yesButton, noButton]));
        dialog.addEventListener('cancel', (ev) =>
        {
            ev.preventDefault();
            answer(false);                                   // Esc
        });
        document.body.append(dialog);
        dialog.showModal();
        noButton.focus();                                    // Enter alone never does the action
    });
}

/**
 * Asks the person to pick one of a few answers, in a box of the page (like ask()): a title,
 * a line that says what is so now, one button per answer (the answer that is so now says
 * "now" and changes nothing), and a button that closes the box. First used by the sheet:
 * "was there" / "was not there" (30 Nov 2026).
 * @param {{title:string, text?:string, options:{value:string, text:string, now?:boolean, danger?:boolean}[], nowWord:string, close:string}} q - the box;
 *        an answer that deletes something has danger: it looks like a warning, not like the main button
 * @returns {Promise<?string>} the value of the answer, or null when nothing changes (closed, Esc, the answer of now)
 */
export function choose(q)
{
    const dialog = document.createElement('dialog');
    return new Promise((resolve) =>
    {
        let done = false;
        const answer = (value) =>
        {
            if (done)
            {
                return;
            }
            done = true;
            if (dialog.open)
            {
                dialog.close();
            }
            dialog.remove();
            resolve(value);
        };
        const options = q.options.map((o) => el('button', {
            type: 'button', class: 'choose-option' + (o.now ? ' now' : '') + (o.danger && !o.now ? ' danger' : ''), 'aria-pressed': String(Boolean(o.now)),
            'data-value': o.value, onclick: () => answer(o.now ? null : o.value)
        }, [o.text, o.now ? el('small', { text: ' · ' + q.nowWord }) : null]));
        const close = el('button', { type: 'button', class: 'secondary choose-close', text: q.close, onclick: () => answer(null) });
        dialog.className = 'choose';
        dialog.setAttribute('aria-label', q.title);
        dialog.append(
            el('p', { class: 'choose-title', text: q.title }),
            q.text ? el('p', { class: 'choose-text', text: q.text }) : null,
            el('div', { class: 'choose-options' }, options),
            el('div', { class: 'row choose-foot' }, [close]));
        dialog.addEventListener('cancel', (ev) =>
        {
            ev.preventDefault();
            answer(null);                                    // Esc
        });
        document.body.append(dialog);
        dialog.showModal();
        close.focus();                                       // Enter alone changes nothing, as in ask()
    });
}

/**
 * Shows a short message at the bottom of the screen.
 * @param {string} text - message
 * @param {string} [kind] - 'ok' | 'warn' | 'error'
 */
export function toast(text, kind)
{
    let box = document.getElementById('toast');
    if (!box)
    {
        box = el('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    }
    // over an open pop-up (the class photo) the line goes inside it: a pop-up covers the page
    const layer = Array.from(document.querySelectorAll('dialog[open]')).pop() || document.body;
    if (box.parentElement !== layer)
    {
        layer.append(box);
    }
    box.textContent = text;
    box.className = 'show ' + (kind || 'ok');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() =>
    {
        box.className = '';
    }, 4000);
}

/**
 * Formats a time stamp for lists.
 * @param {number} ms - epoch milliseconds
 * @returns {string} local date and time
 */
export function when(ms)
{
    if (!ms)
    {
        return '';
    }
    // wrapped in a left-to-right isolate (U+2066..U+2069), so "25.11, 16:24" keeps its order
    // inside Hebrew text instead of turning into ",25.11 16:24"
    return '\u2066' + new Date(ms).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'he-IL',
        { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '\u2069';
}

/**
 * Connects a tab bar: each [data-tab="name"] button shows the section #tab-name.
 * @param {Element} bar - the bar
 * @param {function(string):void} [onShow] - called with the name of the tab shown
 * @param {?string} [first] - the tab shown at the start: a name, the first tab when left out,
 *        or null for none yet (the page decides when its data arrives)
 * @returns {function(string):void} shows a tab, as if its button was pressed
 */
export function setupTabs(bar, onShow, first)
{
    const buttons = bar.querySelectorAll('[data-tab]');
    const show = (name) =>
    {
        for (const b of buttons)
        {
            const on = b.dataset.tab === name;
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            document.getElementById('tab-' + b.dataset.tab).hidden = !on;
        }
        if (onShow)
        {
            onShow(name);
        }
    };
    for (const b of buttons)
    {
        b.addEventListener('click', () => show(b.dataset.tab));
    }
    if (first !== null)
    {
        show(first || buttons[0].dataset.tab);
    }
    return show;
}

/**
 * Shows the online/offline banner and keeps it updated.
 * @param {string} offlineText - text while offline
 */
export function watchConnection(offlineText)
{
    const banner = el('div', { class: 'offline-banner', role: 'status', hidden: true, text: offlineText });
    document.body.prepend(banner);
    let serverOk = true;                      // local server mode: can the lecturer's PC be reached?
    const update = () =>
    {
        banner.hidden = navigator.onLine && serverOk;
    };
    window.addEventListener('smartclass-server', (ev) =>
    {
        serverOk = ev.detail;
        update();
    });
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
}

/**
 * Downloads bytes as a file.
 * @param {Uint8Array|string} data - content
 * @param {string} name - file name
 * @param {string} type - MIME type
 */
export function download(data, name, type)
{
    const url = URL.createObjectURL(new Blob([data], { type: type }));
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Shows an in-app notification: a toast and a short vibration (no push on the free plan).
 * @param {string} text - message
 */
export function notify(text)
{
    toast('🔔 ' + text);
    if (navigator.vibrate)
    {
        navigator.vibrate([60, 60, 60]);
    }
    systemNotice(text);
}

/**
 * A notification of the phone or the computer (decision 67, 30 Nov 2026: the "notice when the
 * lesson starts" of our first list). Shown only when the page is not on the screen (the toast is
 * enough when it is) and the user allowed notifications. It works while the site is open, also
 * in the background; a site that is closed gets nothing (that needs a push server).
 * @param {string} text - what happened
 * @returns {Promise<boolean>} true when a notification was shown
 */
export async function systemNotice(text)
{
    try
    {
        if (!document.hidden || typeof Notification === 'undefined' || Notification.permission !== 'granted')
        {
            return false;
        }
        const options = { body: text, icon: 'icon.svg', badge: 'icon.svg', tag: 'smartclass', renotify: true, data: { url: location.href } };
        const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
        if (reg && typeof reg.showNotification === 'function')
        {
            await reg.showNotification('SmartClass', options);
        }
        else
        {
            new Notification('SmartClass', options);       // a browser with no service worker
        }
        return true;
    }
    catch (e)
    {
        return false;                                       // never a reason for the page to fail
    }
}
