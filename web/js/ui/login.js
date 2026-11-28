// =====================================================================
//  login.js - the entry page: who are you?
// =====================================================================
// Decision (ours, 28 Nov 2026): nobody types a password into this site.
// Everybody signs in with the Google account of their own phone or PC: the
// email must be the one on the Moodle class list, so a student cannot enter
// "as a friend" without holding the friend's unlocked phone. The lecturer
// uses the same button; an account is the lecturer when it has a staff
// document in Firebase (made once by hand, see docs/SETUP_HE.md).
// After sign-in the role decides the page: lecturer.html or student.html.
// (The local test server has its own simple sign-in; see startLanLogin.)

import { getStore, demoMode, lanMode, modeSuffix } from '../data/store.js';
import { SAMPLE_CLASS } from '../data/sample-class.js';
import { applyLanguage, toggleLanguage, t } from './i18n.js';
import { el, fill } from './dom.js';
import { showJoinCode, onThisPc } from './join.js';

const store = getStore();
const suffix = modeSuffix();

applyLanguage();
document.getElementById('lang').addEventListener('click', toggleLanguage);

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
    else
    {
        showError(t('notOnList') + ' (' + user.email + ')');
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
    startDemoLogin();
}
else
{
    document.getElementById('google').addEventListener('click', async () =>
    {
        try
        {
            await store.signInGoogle();
        }
        catch (e)
        {
            showError(t('error') + ': ' + (e.code || e.message));
        }
    });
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
