// =====================================================================
//  signin.js - what the sign-in page says when Google's window fails (pure logic)
// =====================================================================
// The real site signs everybody in with Google (no password is typed here).
// When that fails, the browser gives a code such as "auth/popup-blocked".
// A code means nothing to a student, so each known code gets a sentence that
// says what to do (the text keys are in ui/i18n.js).

/** Codes of Firebase Auth -> the text key the sign-in page shows. */
const AUTH_ERRORS = Object.freeze({
    'auth/popup-closed-by-user': 'loginClosed',
    'auth/cancelled-popup-request': 'loginClosed',
    'auth/user-cancelled': 'loginClosed',
    'auth/popup-blocked': 'loginBlocked',
    'auth/network-request-failed': 'loginNoServer',
    'auth/internal-error': 'loginNoServer',
    'auth/unauthorized-domain': 'loginDomain',
    'auth/operation-not-allowed': 'loginDomain',
    'auth/operation-not-supported-in-this-environment': 'loginInApp',
    'auth/web-storage-unsupported': 'loginInApp',
    'auth/too-many-requests': 'loginTooMany',
    'auth/user-disabled': 'loginDisabled'
});

/**
 * The text key for a failed sign-in.
 * @param {string} code - the error's code or message
 * @returns {string} a key of ui/i18n.js; 'loginFailed' for a code we do not know
 */
export function authErrorKey(code)
{
    const known = AUTH_ERRORS[String(code || '')];
    return known || 'loginFailed';
}

/**
 * Tells whether the page is open inside another app's own small browser (Instagram,
 * Facebook, TikTok, an Android app's WebView...). Google refuses to sign in there, so
 * the page asks the student to open the site in Chrome or Safari.
 * @param {string} userAgent - navigator.userAgent
 * @returns {boolean} true inside such a browser
 */
export function inAppBrowser(userAgent)
{
    const ua = String(userAgent || '');
    return /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|musical_ly|BytedanceWebview|TikTok|Snapchat|; wv\)/.test(ua);
}

/**
 * Which way to the camera's setting fits this phone (decision 88; Maor, 30 Nov 2026: "detect if it is an
 * iPhone or an Android and show only that"). A web page cannot open the settings itself, so the student
 * is told the way for his own phone only.
 * @param {string} userAgent - navigator.userAgent
 * @returns {string} 'app' (another app's browser: open the site in Chrome or Safari), 'iosApp' (Chrome or
 *          Firefox on an iPhone: the iPhone's own Settings), 'ios' (Safari), 'android', or 'other'
 */
export function cameraPath(userAgent)
{
    const ua = String(userAgent || '');
    if (inAppBrowser(ua))
    {
        return 'app';
    }
    if (/CriOS|FxiOS|EdgiOS/.test(ua))
    {
        return 'iosApp';
    }
    if (/iPhone|iPad|iPod/.test(ua))
    {
        return 'ios';
    }
    return /Android/.test(ua) ? 'android' : 'other';
}
