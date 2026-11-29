// A stand-in for Google's firebase-app.js in the real-mode browser suite (real-mode.cjs).
export function initializeApp(config)
{
    return { options: config };
}
