// A stand-in for Google's firebase-auth.js in the real-mode browser suite (real-mode.cjs).
// A "device" (a browser context of the test) holds one Google account, as a phone does:
// localStorage 'fake-google-device-account'. "Sign in with Google" signs that account in;
// the sign-in is kept like Firebase keeps it (it survives a new page), in localStorage.
const DEVICE = 'fake-google-device-account';
const SIGNED_IN = 'fake-google-signed-in';
const listeners = new Set();

/**
 * The account that is signed in on this device, or null.
 * @returns {?object} {uid, email, emailVerified, displayName}
 */
function signedIn()
{
    try
    {
        const raw = localStorage.getItem(SIGNED_IN);
        return raw ? withToken(JSON.parse(raw)) : null;
    }
    catch (e)
    {
        return null;
    }
}

/**
 * Adds what the real user object has and the site uses.
 * @param {object} u - the account
 * @returns {object} the user
 */
function withToken(u)
{
    return Object.assign({ getIdToken: async () => 'fake-token-' + u.uid }, u);
}

const auth = { currentUser: signedIn() };

/** Tells every listener who is signed in now. */
function tell()
{
    for (const cb of listeners)
    {
        cb(auth.currentUser);
    }
}

export function getAuth()
{
    return auth;
}

export function onAuthStateChanged(a, cb)
{
    listeners.add(cb);
    setTimeout(() => cb(auth.currentUser), 20);
    return () => listeners.delete(cb);
}

export class GoogleAuthProvider
{
    setCustomParameters()
    {
    }
}

export async function signInWithPopup()
{
    await new Promise((r) => setTimeout(r, 50));            // Google's window opens and closes
    const raw = localStorage.getItem(DEVICE);
    if (!raw)
    {
        const e = new Error('Firebase: Error (auth/popup-closed-by-user).');
        e.code = 'auth/popup-closed-by-user';
        throw e;
    }
    localStorage.setItem(SIGNED_IN, raw);
    auth.currentUser = withToken(JSON.parse(raw));
    tell();
    return { user: auth.currentUser };
}

export async function signOut()
{
    localStorage.removeItem(SIGNED_IN);
    auth.currentUser = null;
    tell();
}
