// Service worker: keeps the site's own files on the phone, so the student
// page opens even with no internet (the data itself is cached by Firestore).
// One missing file in this list makes the whole install fail, so a test
// (web/test/sw.test.js) checks the list against the real files.
// The PDF reader (vendor/pdfjs, 1.8 MB) is NOT in the list: only the lecturer
// uses it, when uploading an assignment; it is cached the first time it is used.
const CACHE = 'smartclass-v71';
const FILES = [
    'index.html', 'student.html', 'lecturer.html', 'css/app.css', 'css/themes.css', 'css/doodles.svg', 'js/theme.js', 'js/update.js', 'vendor/fonts/rubik-hebrew-400.woff2', 'vendor/fonts/rubik-hebrew-600.woff2', 'vendor/fonts/rubik-hebrew-800.woff2', 'vendor/fonts/rubik-latin-400.woff2', 'vendor/fonts/rubik-latin-600.woff2', 'vendor/fonts/rubik-latin-800.woff2', 'vendor/fonts/secular-one-hebrew-400.woff2', 'vendor/fonts/secular-one-latin-400.woff2', 'vendor/fonts/heebo-hebrew-300.woff2', 'vendor/fonts/heebo-hebrew-400.woff2', 'vendor/fonts/heebo-hebrew-500.woff2', 'vendor/fonts/heebo-hebrew-700.woff2', 'vendor/fonts/heebo-latin-300.woff2', 'vendor/fonts/heebo-latin-400.woff2', 'vendor/fonts/heebo-latin-500.woff2', 'vendor/fonts/heebo-latin-700.woff2',  'vendor/fonts/plex-sans-hebrew-hebrew-400.woff2', 'vendor/fonts/plex-sans-hebrew-hebrew-500.woff2', 'vendor/fonts/plex-sans-hebrew-hebrew-600.woff2', 'vendor/fonts/plex-sans-hebrew-hebrew-700.woff2', 'vendor/fonts/plex-sans-hebrew-latin-400.woff2', 'vendor/fonts/plex-sans-hebrew-latin-500.woff2', 'vendor/fonts/plex-sans-hebrew-latin-600.woff2', 'vendor/fonts/plex-sans-hebrew-latin-700.woff2', 'vendor/fonts/plex-mono-latin-500.woff2', 'manifest.webmanifest', 'icon.svg',
    'vendor/jsQR.js', 'vendor/qrcode.js',
    'js/firebase-config.js', 'js/data/store.js', 'js/data/fake-store.js', 'js/data/firebase-store.js', 'js/data/lan-store.js', 'js/data/sample-class.js', 'js/data/course-scope.js',
    'js/core/noisyqr.js', 'js/core/faces.js', 'js/core/guide.js', 'js/core/reactions.js', 'demo/class-sample.jpg', 'demo/class-sample.json', 'js/core/scan-engine.js', 'js/core/frame.js', 'js/ui/scan-worker.js', 'js/core/quiz.js', 'js/core/schedule.js', 'js/core/archive.js', 'js/core/payload.js', 'js/core/sheet.js', 'js/core/classlist.js', 'js/core/staff.js', 'js/core/signin.js', 'js/core/course.js', 'js/core/courses.js', 'js/core/requests.js', 'js/core/privacy.js', 'js/core/xlsx.js', 'js/core/assignments.js', 'js/core/transcript.js', 'js/core/audio-pieces.js', 'js/core/timeline.js', 'js/core/overview.js', 'js/core/assignment-updates.js', 'js/core/recording-link.js', 'js/core/course-info.js', 'terms.html', 'demo/lecture-sample.vtt', 'js/data/blob-db.js',
    'js/ui/i18n.js', 'js/ui/dom.js', 'js/ui/page.js', 'js/ui/login.js', 'js/ui/student.js', 'js/ui/lecturer.js',
    'js/ui/scanner.js', 'js/ui/join.js', 'js/ui/qr-display.js', 'js/ui/comments.js', 'js/ui/homework.js', 'js/ui/pdf-open.js', 'js/ui/asg-view.js', 'js/ui/pdf-text.js', 'js/ui/recorder.js', 'js/ui/faceview.js', 'js/ui/quiz-host.js', 'js/ui/quiz-play.js', 'js/ui/export.js', 'js/ui/lesson-report.js', 'js/ui/asks.js',     'js/ai/ai.js', 'js/ai/gemini.js', 'js/ai/prompts.js', 'js/ai/github.js', 'js/ai/facefind.js', 'js/ai-config.js'
];

// WHY "reload" and "no-cache" below: GitHub lets a browser keep each file for 10 minutes
// without asking the server. Right after an update that mixed old files with new ones, and
// the pages stopped working (29 Nov 2026). So every file is asked about on every load (an
// unchanged file costs a tiny "not modified" answer), and a new service worker takes over
// at once instead of waiting for every tab to close. js/update.js then loads the page again.
self.addEventListener('install', (ev) =>
{
    self.skipWaiting();
    ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (ev) =>
{
    ev.waitUntil(caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()));
});

// Network first (so updates arrive), the cache when offline.
// A tap on a notification (decision 67) brings the site's open tab forward, or opens it.
self.addEventListener('notificationclick', (ev) =>
{
    ev.notification.close();
    const url = (ev.notification.data && ev.notification.data.url) || './';
    ev.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) =>
    {
        const open = tabs.find((c) => c.url.split('?')[0] === url.split('?')[0]) || tabs[0];
        return open ? open.focus() : self.clients.openWindow(url);
    }));
});

self.addEventListener('fetch', (ev) =>
{
    const url = new URL(ev.request.url);
    if (ev.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/'))
    {
        return;
    }
    ev.respondWith(fetch(ev.request, { cache: 'no-cache' }).then((res) =>
    {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(ev.request, copy));
        return res;
    }).catch(() => caches.match(ev.request)));
});
