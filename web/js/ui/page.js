// =====================================================================
//  page.js - what every signed-in page does first
// =====================================================================

import { getStore, demoMode, lanMode, modeSuffix } from '../data/store.js';
import { STORE_ERROR } from '../data/firebase-store.js';
import { applyLanguage, toggleLanguage, t } from './i18n.js';
import { el, watchConnection, ask, toast } from './dom.js';
import { rosterEntry } from '../core/staff.js';

const NOTIFY_LATER = 'smartclass-notify-later';      // "Not now" was pressed on this device

/**
 * Starts a page for one role: language, top bar, offline banner, and a
 * guard that sends anyone else back to the login page.
 * @param {string} role - 'lecturer' or 'student'
 * @returns {Promise<{store:object, user:object}>} resolved once the right user is signed in
 */
export function startPage(role)
{
    applyLanguage();
    watchConnection(t('offline'));
    const store = getStore();
    const suffix = modeSuffix();
    document.getElementById('lang').addEventListener('click', toggleLanguage);
    let leaving = false;
    document.getElementById('signout').addEventListener('click', async () =>
    {
        leaving = true;                 // what the server says to a page that is closing is not news
        await store.signOut();
        location.replace('index.html' + suffix);
    });
    showServerErrors(() => leaving);
    if (store.ready && typeof store.ready.catch === 'function')
    {
        // real mode: Google's code did not load (no internet, or blocked on this network)
        store.ready.catch(() => serverBanner(t('loginNoServer')));
    }
    if (demoMode())
    {
        document.getElementById('demo-banner').hidden = false;
        // "Start the demo over", on every page: whoever tries the site can always begin again.
        // (The button is missing in a page that the browser kept from before it existed.)
        const again = document.getElementById('demo-again');
        if (again)
        {
            again.onclick = async () =>
            {
                if (await ask(t('demoAgainAsk'), t('demoAgain'), t('cancel')))
                {
                    await store.resetDemo();
                    await store.signOut();          // the guard below then opens the sign-in page
                }
            };
        }
    }
    if (lanMode())
    {
        const banner = document.getElementById('demo-banner');
        banner.dataset.i18n = 'lanBanner';
        banner.textContent = t('lanBanner');
        banner.hidden = false;
    }
    // The service worker is registered by js/update.js, which every page loads first.
    // A page that the browser kept from before that script existed gets it here.
    if (!window.scUpdate)
    {
        const script = document.createElement('script');
        script.src = 'js/update.js';
        document.head.appendChild(script);
    }
    return new Promise((resolve) =>
    {
        let done = false;
        store.onAuth((user) =>
        {
            if (!user || user.role !== role)
            {
                location.replace('index.html' + suffix);
                return;
            }
            document.querySelector('.who').textContent = user.name + ' · ' + user.email;
            heroUser = user;
            setupSideSwitch(store, user, role, suffix);
            setupNotifications();
            setHero(null);
            if (!done)
            {
                done = true;
                resolve({ store: store, user: user });
            }
        });
    });
}

/**
 * One line on the home page, while the browser has not been asked yet (decision 67): "a notice
 * when a lesson starts?" with "Turn on" and "Not now" (kept on this device). After "allow", a
 * lesson that starts, attendance that opens, a request that waits (and more) also shows as a
 * notification of the device when the site is open behind other apps.
 */
function setupNotifications()
{
    const note = document.getElementById('notify-note');
    let later = false;
    try
    {
        later = localStorage.getItem(NOTIFY_LATER) === '1';
    }
    catch (e)
    {
        later = false;
    }
    if (!note || typeof Notification === 'undefined' || !window.isSecureContext)
    {
        return;
    }
    note.hidden = later || Notification.permission !== 'default';
    document.getElementById('notify-on').onclick = async () =>
    {
        let answer = 'denied';
        try
        {
            answer = await Notification.requestPermission();
        }
        catch (e)
        {
            answer = 'denied';
        }
        note.hidden = true;
        toast(t(answer === 'granted' ? 'notifyOnToast' : 'notifyOffToast'), answer === 'granted' ? '' : 'warn');
    };
    document.getElementById('notify-later').onclick = () =>
    {
        note.hidden = true;
        try
        {
            localStorage.setItem(NOTIFY_LATER, '1');
        }
        catch (e)
        {
            // a private window: the line comes back next time
        }
    };
}

/**
 * One account can be the lecturer and a student (30 Nov 2026: "so we can be both"). The top bar
 * of a lecturer has "Student side"; the student side of such an account has "Lecturer side".
 * A lecturer who is not on the class list yet is added to it first, after he agrees (the student
 * side reads and writes as a student, which the rules allow only for the class list). The choice
 * is kept on this device, as on the sign-in page.
 * @param {object} store - the data store
 * @param {object} user - the signed-in user
 * @param {string} role - the page's side: 'lecturer' or 'student'
 * @param {string} suffix - the mode's part of the address
 */
function setupSideSwitch(store, user, role, suffix)
{
    const button = document.getElementById('switch-side');
    const isLecturer = role === 'lecturer' || user.isLecturer === true;
    if (!button || store.kind !== 'firebase' || !isLecturer)
    {
        return;
    }
    const to = role === 'lecturer' ? 'student' : 'lecturer';
    button.textContent = t(to === 'student' ? 'switchToStudent' : 'switchToLecturer');
    button.hidden = false;
    button.onclick = async () =>
    {
        if (to === 'student' && !user.canStudent)
        {
            if (!await ask(t('switchAddMe'), t('switchAddYes'), t('cancel')))
            {
                return;
            }
            button.disabled = true;
            try
            {
                const now = await store.listRoster();
                await store.saveRoster(now.filter((r) => r.email !== user.email).concat([rosterEntry(user.name, user.email)]));
            }
            catch (e)
            {
                button.disabled = false;
                serverBanner(t('error') + ': ' + e.message);
                return;
            }
        }
        try
        {
            localStorage.setItem('smartclass-enter-as', to);
        }
        catch (e)
        {
            // private mode: the choice holds for this visit only
        }
        location.replace((to === 'student' ? 'student.html' : 'lecturer.html') + suffix);
    };
}

/**
 * Real mode: what the server refused, or could not do, is written on the page. A phone
 * has no console to look at, and "nothing happens" tells nobody what went wrong. Each
 * kind of trouble is shown once, in a line that stays until it is closed, so it can be
 * read (or photographed and sent to whoever looks after the site).
 * @param {function():boolean} leaving - true while the user is signing out
 */
function showServerErrors(leaving)
{
    const told = new Set();
    window.addEventListener(STORE_ERROR, (ev) =>
    {
        const d = ev.detail || {};
        const what = String(d.code || '') + ' · ' + String(d.where || '');
        if (leaving() || told.has(what))
        {
            return;
        }
        told.add(what);
        serverBanner(t(d.code === 'permission-denied' ? 'serverRefused' : 'serverTrouble') + ' (' + what + ')');
    });
}

/**
 * A line at the top of the page that stays until it is closed.
 * @param {string} text - what to say
 */
function serverBanner(text)
{
    const main = document.querySelector('main');
    if (!main)
    {
        return;
    }
    const line = el('div', { class: 'banner error server-line', role: 'alert' }, [
        el('span', { text: text }),
        el('button', { class: 'secondary small', type: 'button', text: t('close'), onclick: () => line.remove() })
    ]);
    main.prepend(line);
}

let heroUser = null;

/**
 * Fills the coloured band at the top of the page: a greeting by the time of
 * day, the open lecture's title (or "no open lecture") and one detail line.
 * @param {?string} title - the open lecture's title, null when none is open
 * @param {string} [sub] - a detail line (date, room, "live now")
 */
export function setHero(title, sub)
{
    const hi = document.getElementById('hero-hi');
    if (!hi)
    {
        return;
    }
    const hour = new Date().getHours();
    const part = hour >= 5 && hour < 12 ? 'greetMorning' : hour < 17 && hour >= 12 ? 'greetNoon' : hour >= 17 && hour < 22 ? 'greetEvening' : 'greetNight';
    const first = heroUser && heroUser.name ? heroUser.name.split(' ')[0] : '';
    hi.textContent = t(part) + (first ? ', ' + first : '');
    document.getElementById('hero-title').textContent = title || t('heroIdle');
    // with no lesson, the line under the title says what this user does next
    const idle = heroUser && heroUser.role === 'lecturer' ? 'heroIdleLecturer' : 'heroIdleSub';
    document.getElementById('hero-sub').textContent = sub || (title ? '' : t(idle));
}
