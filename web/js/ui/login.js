// =====================================================================
//  login.js - the entry page: who are you?
// =====================================================================
// Decision (ours, 28 Nov 2026): nobody types a password into this site.
// Everybody signs in with the Google account of their own phone or PC: the
// email must be the one on the class list, so a student cannot enter
// "as a friend" without holding the friend's unlocked phone. The lecturer
// uses the same button; an account is a lecturer when its e-mail is on the
// "Lecturers" list (a lecturer adds it on the lecturer's page; the first one
// is made once by hand, see docs/SETUP_HE.md).
// After sign-in the role decides the page: lecturer.html or student.html.
// Since 29 Nov 2026 this real sign-in is what the site opens with; the demo
// without an account is one button below it.
// (The local test server has its own simple sign-in; see startLanLogin.)

import { getStore, demoMode, lanMode, modeSuffix, firebaseConfigured } from '../data/store.js';
import { authErrorKey, inAppBrowser } from '../core/signin.js';
import { joinStep } from '../core/staff.js';
import { SAMPLE_CLASS } from '../data/sample-class.js';
import { applyLanguage, toggleLanguage, t } from './i18n.js';
import { el, fill, ask } from './dom.js';
import { showJoinCode, onThisPc } from './join.js';
import { rememberJoined } from '../core/courses.js';

// the lesson's QR code says its course: keep it for the student's page (Maor, 30 Nov 2026)
rememberJoined(new URLSearchParams(location.search).get('course') || '');

const store = getStore();
const suffix = modeSuffix();

applyLanguage();
document.getElementById('lang').addEventListener('click', toggleLanguage);
// js/update.js (it keeps a page from staying mixed after an update) is loaded first by the
// page; a page that the browser kept from before that script existed gets it here.
if (!window.scUpdate)
{
    const script = document.createElement('script');
    script.src = 'js/update.js';
    document.head.appendChild(script);
}

const errorBox = document.getElementById('error');

/**
 * Shows an error under the title.
 * @param {string} text - message
 */
function showError(text)
{
    errorBox.textContent = text;
    errorBox.hidden = false;
}

store.onAuth((user) =>
{
    if (!user)
    {
        realReady();                // nobody is signed in: the Google button wakes
        return;
    }
    if (user.canStudent)
    {
        // the same account is lecturer and on the class list: ask which side to open
        const pick = document.getElementById('role-pick');
        pick.hidden = false;
        document.getElementById('real-login').hidden = true;
        const go = (as) =>
        {
            try
            {
                localStorage.setItem('smartclass-enter-as', as);
            }
            catch (e)
            {
                // private mode: the choice is not kept, the page still opens
            }
            location.replace((as === 'student' ? 'student.html' : 'lecturer.html') + suffix);
        };
        document.getElementById('as-lecturer').onclick = () => go('lecturer');
        document.getElementById('as-student').onclick = () => go('student');
        return;
    }
    if (user.role === 'lecturer')
    {
        location.replace('lecturer.html' + suffix);
    }
    else if (user.role === 'student')
    {
        location.replace('student.html' + suffix);
    }
    else if (user.role === 'no-server')
    {
        // the account is fine, the server did not answer: nobody is signed out for that
        realReady();
        showError(t('loginNoServer'));
    }
    else if (store.kind === 'firebase' && document.getElementById('join-box'))
    {
        showJoin(user);                     // not on the class list: ask the lecturer to join
    }
    else
    {
        showError(t('notOnListAs').replace('{email}', user.email));
        store.signOut();
    }
});

if (lanMode())
{
    startLanLogin();
    if (onThisPc())
    {
        showJoinCode(document.getElementById('join-qr'), document.getElementById('join-url')).then((ok) =>
        {
            document.getElementById('phone-join').hidden = !ok;
        });
    }
}
else if (demoMode())
{
    document.getElementById('demo-banner').hidden = false;
    // On this PC (Start Demo.bat) a phone cannot join; the card says what to run instead.
    // On the public site that card would only confuse.
    document.getElementById('phone-need-server').hidden = !onThisPc();
    document.getElementById('real-login').hidden = true;
    document.getElementById('demo-login').hidden = false;
    // the demo is a side door of the real site: one button goes back to the real sign-in
    const toReal = document.getElementById('to-real');
    if (toReal)
    {
        toReal.hidden = !firebaseConfigured() || onThisPc();
        toReal.addEventListener('click', () => location.assign('index.html'));
    }
    startDemoLogin();
}
else
{
    startRealLogin();
}

/**
 * The real sign-in: one button that opens Google's own window. The button sleeps until
 * the page knows that nobody is signed in (see realReady), and every step says in one
 * line what is happening, so nobody presses twice or waits at an empty page.
 */
function startRealLogin()
{
    // The page itself may be one that the browser kept from before these parts existed
    // (GitHub lets it keep a file for 10 minutes): then they are missing, and the button
    // must still work. So every new part is looked for, and the button sleeps only here.
    const button = document.getElementById('google');
    const inApp = document.getElementById('login-inapp');
    button.disabled = true;
    setWait('loginLoading');
    if (inApp)
    {
        inApp.hidden = !inAppBrowser(navigator.userAgent);
    }
    // Google's code did not load at all (no internet, or it is blocked on this network)
    store.ready.catch(() =>
    {
        setWait('');
        showError(t('loginNoServer'));
    });
    button.addEventListener('click', async () =>
    {
        errorBox.hidden = true;
        button.disabled = true;
        setWait('loginOpening');
        try
        {
            await store.signInGoogle();
            setWait('loginChecking');           // the role arrives in onAuth above, which opens the right page
        }
        catch (e)
        {
            const code = String(e.code || e.message || '');
            const key = authErrorKey(code);
            setWait('');
            button.disabled = false;
            showError(t(key) + (key === 'loginFailed' ? ' (' + code + ')' : ''));
        }
    });
}

/**
 * The real site, an account that is not on the class list: it asks the lecturer to join.
 * The page then waits: when the lecturer adds it, the student's page opens by itself.
 * @param {{email:string}} user - the signed-in account
 */
function showJoin(user)
{
    showError(t('notOnListJoin').replace('{email}', user.email));
    document.getElementById('real-login').hidden = true;
    document.getElementById('join-box').hidden = false;
    document.getElementById('join-who').textContent = user.email;
    const ask = document.getElementById('join-ask');
    const status = document.getElementById('join-status');
    let opening = false;
    const stop = store.watchMyJoinRequest(async (request) =>
    {
        const step = joinStep(request);
        ask.hidden = step === 'waiting' || step === 'added';
        ask.textContent = t(step === 'refused' ? 'joinAskAgain' : 'joinAsk');
        status.textContent = t({ ask: 'joinAskHint', waiting: 'joinSent', added: 'joinAdded', refused: 'joinRefused' }[step]);
        status.className = 'hint join-status ' + step;
        if (step === 'added' && !opening)
        {
            opening = true;
            const now = await store.recheckRole();
            if (now && now.role === 'student')
            {
                location.replace('student.html' + suffix);
                return;
            }
            opening = false;
            status.textContent = t('joinNotYet');
        }
    });
    ask.onclick = async () =>
    {
        ask.disabled = true;
        try
        {
            await store.askToJoin();
        }
        catch (e)
        {
            showError(t('error') + ': ' + (e.code || e.message));
        }
        ask.disabled = false;
    };
    document.getElementById('join-other').onclick = async () =>
    {
        stop();
        await store.signOut();
        location.replace('index.html');       // the Google button again, for another account
    };
}

/**
 * Writes the one line under the Google button.
 * @param {string} key - a text key, or '' for no line
 */
function setWait(key)
{
    const wait = document.getElementById('login-wait');
    if (wait)
    {
        wait.textContent = key ? t(key) : '';
    }
}

/** Real mode: nobody is signed in, so the Google button can be pressed. */
function realReady()
{
    if (store.kind !== 'firebase')
    {
        return;
    }
    document.getElementById('google').disabled = false;
    setWait('');
}

/** The local-server sign-in: students type their email, the lecturer the password from the server window. */
function startLanLogin()
{
    const banner = document.getElementById('demo-banner');
    banner.dataset.i18n = 'lanBanner';
    banner.textContent = t('lanBanner');
    banner.hidden = false;
    document.getElementById('real-login').hidden = true;
    document.getElementById('lan-login').hidden = false;
    const go = async (fn) =>
    {
        errorBox.hidden = true;
        try
        {
            await fn();
        }
        catch (e)
        {
            const known = { 'not-on-list': t('notOnList'), 'wrong password': t('lanWrongPassword') };
            showError(known[e.message] || (t('error') + ': ' + e.message));
        }
    };
    document.getElementById('lan-student-form').addEventListener('submit', (ev) =>
    {
        ev.preventDefault();
        go(() => store.signInStudent(document.getElementById('lan-email').value));
    });
    document.getElementById('lan-lecturer-form').addEventListener('submit', (ev) =>
    {
        ev.preventDefault();
        go(() => store.signInLecturer('', document.getElementById('lan-pass').value));
    });
    document.getElementById('lan-load').addEventListener('click', () => go(async () =>
    {
        await store.signInLecturer('', document.getElementById('lan-pass').value);
        await store.saveRoster(SAMPLE_CLASS);
    }));
}

/** The demo sign-in: one button for the lecturer, a list of sample students, no typing. */
function startDemoLogin()
{
    refreshDemoStudents();
    document.getElementById('demo-lecturer').addEventListener('click', () => store.signInAs('lecturer'));
    document.getElementById('demo-student-go').addEventListener('click', async () =>
    {
        const email = document.getElementById('demo-student').value;
        try
        {
            await store.signInAs(email);
        }
        catch (e)
        {
            showError(t('notOnList'));
        }
    });
    document.getElementById('demo-reset').addEventListener('click', async () =>
    {
        // everything this browser saved goes: asked first, as on the lecturer's page (red-team review)
        if (!await ask(t('demoResetAsk'), t('demoResetYes'), t('cancel'), true))
        {
            return;
        }
        await store.resetDemo();
        refreshDemoStudents();
    });
}

/** Fills the demo student picker from the demo class list (the sample class, when there is none yet). */
async function refreshDemoStudents()
{
    let roster = await store.listRoster();
    // A first visit: nobody has to "load a class". A browser that still holds the older,
    // smaller sample class gets the current one (a class list somebody uploaded is kept).
    const olderSample = roster.length < SAMPLE_CLASS.length && roster.every((r) => String(r.email).endsWith('@demo'));
    if (!roster.some((r) => !r.staff) || olderSample)
    {
        await store.saveRoster(SAMPLE_CLASS);
        roster = await store.listRoster();
    }
    const select = document.getElementById('demo-student');
    const options = [];
    for (const r of roster)
    {
        if (!r.staff)
        {
            options.push(el('option', { value: r.email, text: r.first + ' ' + r.last }));
        }
    }
    fill(select, ...options);
}
