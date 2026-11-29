// =====================================================================
//  firebase-config.js - which Firebase project the real site talks to
// =====================================================================
// Firebase console -> Project settings -> Your apps -> Web app -> Config.
// These values are not secret (every website that uses Firebase shows
// them); the security rules (firestore.rules) are what protect the data.
// The AI key is a different thing and is never in this repository.
//
// Since 29 Nov 2026 the site opens in REAL mode: sign-in with Google and one
// class shared by every phone. The demo without an account is still there,
// from the link on the sign-in page (index.html?demo=1).
// To run your own copy: paste your project's config here. While apiKey
// starts with PASTE, the site runs in demo mode only.

export const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCUjW9QQQhMUw7OJtBicyG2sn48dftFoJ4',
    authDomain: 'oop-ex2.firebaseapp.com',
    projectId: 'oop-ex2',
    storageBucket: 'oop-ex2.firebasestorage.app',
    messagingSenderId: '190294678279',
    appId: '1:190294678279:web:74de0417d54deb539883a2'
};
