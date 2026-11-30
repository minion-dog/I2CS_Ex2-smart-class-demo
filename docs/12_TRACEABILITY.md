# Traceability: from the assignment sheet to the code, the tests and the demo

Every row follows one need from the assignment sheet to the decision that shaped it, the code that does it,
the tests that fail when it breaks, and the minute of the demo where it is shown. The requirement IDs are the
rows of the [SRS](03_SRS.md) (each SRS row also has its own "Tested by" cell); the decisions are in the
[decision log](11_DECISIONS.md); the code is under `web/js/` unless a path says otherwise; the demo minutes are
those of the [demo script](10_DEMO_SCRIPT.md). Test names: TC-… are logic and server tests ([testing
strategy](08_TESTING_STRATEGY.md)); "lessons", "course page", "two devices", "real mode", "phone" and "update" are
the browser suites; "emulator" is the real store's story with Firebase's rules on Google's emulator (GitHub runs
it on every push).

Written on 30 Nov 2026, on the advice of another AI that read the project ("add a traceability matrix and use it
to audit the repository"). What the audit found is in section 7.

## 1. Attendance (the sheet's item 1, the main feature)

| Need | Requirements | Design (decisions) | Code | Tests | Demo |
|---|---|---|---|---|---|
| A lesson in two steps: join first, attendance when the lecturer chooses | A-1, A-29, A-20 | 63, 32 | `ui/lecturer.js` (lesson band, "Take attendance"), `core/schedule.js`, `core/course.js` | TC-CRS-9, TC-SCH-1..6; lessons (the join code, a student in before attendance) | 0:15, 1:05 |
| A code that a photo cannot copy | A-2, A-3, A-4, A-16, A-21, A-27 | 4, 6, 51–57 | `core/noisyqr.js`, `core/payload.js`, `core/scan-engine.js`, `core/frame.js`, `core/guide.js`, `ui/qr-display.js`, `ui/scanner.js` | TC-QR-1..20, TC-FRM-1..5, TC-PL-4, TC-GD-1..3, TC-SRV-12; lessons (a photo registers nobody; the yellow code read through the camera) | 1:30, 2:00 (slide 2) |
| Who the student is, and only once | A-5, A-6, A-22 | 2, 3, 40 | `core/staff.js`, `core/signin.js`, `data/firebase-store.js`, `firestore.rules` | TC-SRV-2, 7; TC-STF-4..7; TC-SCH-5; emulator; two devices | 1:30 |
| Three checkpoints: joined, registered, in the photo | A-39, A-40, A-41 | 80 | `core/course.js` (`joinTimes`), `ui/lecturer.js` ("Who is in the lesson"), `ui/student.js` | TC-CRS-10; emulator (a friend's join, an early time, an ended lesson refused); lessons (the joined row, the whole class, both times) | 1:30 |
| Count the people in the class photo, and compare | A-7, A-8, A-9, A-11, A-12, A-25 | 8, 10, 11, 12, 46 | `core/faces.js`, `ai/facefind.js`, `ui/faceview.js` | TC-FACE-1..13, TC-SRV-13..15, 22; course page (the pop-up); lessons | 1:05, 1:30 |
| The challenge: each student marks himself in the photo | A-10, A-19 | 12, 30 | `core/faces.js`, `ui/student.js` | TC-SRV-13, 23; TC-FACE-7, 13; lessons; two devices | 2:15 |
| Exceptions: by hand, by name, a new student, a request with a note, a phone with no camera | A-14, A-23, A-24, A-31, A-43 | 31, 42, 44, 65, 88 | `ui/lecturer.js` (add by hand, requests), `core/requests.js`, `ui/asks.js`, `ui/student.js` | TC-SRV-3; TC-STF-8; TC-REQ-1, 2, 4; emulator; lessons (a refused camera and its request); course page (a request answered) | 2:15 |
| The attendance sheet: online and as Excel, "needs attention", changes from the sheet | A-13, A-32, A-37 | 59, 68, 75 | `core/sheet.js`, `core/xlsx.js`, `ui/export.js` | TC-SH-1..7, TC-XL-1, 2; course page (the order, the search, a cell changed) | 4:20 |
| The class list | A-15, A-36 | 76 | `core/classlist.js`, `core/staff.js` | TC-CL-1..4 | before the demo |
| Everything in one ZIP, with no pictures of people | A-18 | our idea (SRS §5); 10 | `core/archive.js`, `ui/export.js` | TC-ZIP-1..4 | not shown |
| Several courses, one at a time; "My courses" | A-35, A-38, A-42, G-16 | 64, 72, 79, 86 | `core/courses.js`, `data/course-scope.js`, `core/overview.js` | TC-MCR-1..4, TC-SCP-1..4, TC-OV-1; emulator; course page | 4:20 |
| The board is not a place for private things | A-34 | 71, 82 | `ui/lecturer.js` (projector mode) | by hand on the demo | all along |

## 2. Comments (item 2)

| Need | Requirements | Design (decisions) | Code | Tests | Demo |
|---|---|---|---|---|---|
| Write during or after the lesson; with a name or not; for everyone or for the lecturer | C-1, C-2, C-3, C-4 | 15 | `ui/comments.js`, `data/*-store.js`, `firestore.rules` | TC-SRV-4, TC-SH-3, 4; lessons (comments) | 0:15 |
| 👍 "me too", most 👍 first | C-7 | 61 | `core/reactions.js`, `ui/comments.js` | TC-RX-1..4, TC-SRV-17 | 0:15 |
| The author fixes or deletes his own | C-8 | 85 | `ui/comments.js`, `data/firebase-store.js`, `firestore.rules` | emulator (6 refusals); lessons | not shown |
| Comments as an Excel file | C-5 | 15 | `ui/export.js`, `core/xlsx.js` | TC-SH-3; lessons | not shown |
| A comment written with no internet is sent later | C-6 | 7 | Firestore's own queue; `data/lan-store.js` | by hand (the local server stopped and started) | not shown |

## 3. Polls (item 3)

| Need | Requirements | Design (decisions) | Code | Tests | Demo |
|---|---|---|---|---|---|
| One tap, on every phone, closes by itself, counts only | P-1 … P-5 | 13, 14, 74 | `core/quiz.js`, `ui/quiz-host.js`, `ui/quiz-play.js` | TC-QZ-1..8, TC-SRV-5, 16, 23; lessons (poll) | 0:15 |
| A quiz with a correct answer and points | P-6 | 13 | `core/quiz.js` | TC-QZ-1, 3..6; TC-SRV-16 | not shown |

## 4. The recorded lesson (item 4)

| Need | Requirements | Design (decisions) | Code | Tests | Demo |
|---|---|---|---|---|---|
| The transcript in: Zoom's file, or the lesson's whole recording, or the page records | R-1, R-9 | 16, 81 | `core/transcript.js`, `core/audio-pieces.js`, `ui/recorder.js` | TC-TRN-1..4, TC-AU-1..5; lessons (a video in two pieces; a silent file; every piece refused) | 2:55 |
| Numbers with no AI, and tips | R-2, R-7, R-8 | 18 | `core/transcript.js` | TC-TRN-5, 6, 9; lessons | 2:55 |
| A summary for the students, that answers their questions; published by the lecturer | R-3, R-13 | 17, 58, 89 | `ai/prompts.js`, `ui/lecturer.js` (the draft and "Publish to students") | TC-AI-1, 9, 10; course page (the draft, the change, the student sees the published one) | 2:55 |
| A report for the lecturer only | R-4, R-5, R-14 | 17, 84 | `ai/prompts.js`, `ui/lesson-report.js`, `core/timeline.js` | TC-AI-8, 11; TC-TRN-8; TC-TL-1..3; TC-SRV-21; lessons | 2:55 |
| No speaker's name is kept | R-6 | 19 | `core/transcript.js` | TC-TRN-7; lessons | not shown |
| The recording's link and the lesson on the student's course page | R-10, R-11, R-12 | 47, 48, 69 | `core/course.js`, `ui/student.js` | TC-CRS-2..4; TC-SRV-24; emulator; course page | 2:55 |

## 5. Homework (item 5)

| Need | Requirements | Design (decisions) | Code | Tests | Demo |
|---|---|---|---|---|---|
| The lecturer gives a PDF and a deadline, and changes the assignment later | H-1, H-14 | 20, 87 | `core/assignments.js`, `core/assignment-updates.js`, `ui/lecturer.js`, `ui/asg-view.js` | TC-HW-1, 2, 4; TC-UPD-1..4; TC-SRV-18, 20, 25, 26; emulator; course page | 3:40 |
| The AI's review of the work, compared with the class, no grade | H-2, H-3, H-4, H-10 | 20, 21, 22, 24, 49 | `ai/prompts.js`, `ai/github.js`, `ui/homework.js` | TC-AI-2..6, TC-HW-6, TC-CRS-8, TC-SRV-19; lessons; course page | 3:40 |
| 5 checks a day, counted where the student cannot change it | H-5 | 23 | `worker/src/index.js`, `firestore.rules` | TC-HW-5, TC-SRV-19, TC-WRK-5, 6; emulator | not shown |
| The review is the student's; personal details never reach the AI | H-6, H-11 | 24, 50 | `core/privacy.js`, `ui/homework.js` | TC-PRV-1..8; emulator; course page (no ID reaches the faked AI) | 3:40 |
| Submitting, on time or late, the PDF, the grade | H-7, H-8, H-9, H-12 | 20, 77 | `core/assignments.js`, `ui/homework.js`, `ui/pdf-open.js` | TC-HW-2, 3, 7; TC-SRV-6, 18; emulator; course page | 3:40 |
| More time, with a note | H-13 | 65 | `core/requests.js`, `ui/asks.js` | TC-REQ-3; emulator; course page | 3:40 |

## 6. For every feature (general)

| Need | Requirements | Design (decisions) | Code | Tests | Demo |
|---|---|---|---|---|---|
| A simple phone web app (KISS): one next step, words on every button, asks before what cannot be taken back | G-1, G-7, G-13 | 1, 33, 43 | `web/*.html`, `ui/dom.js` (`ask`, `choose`) | phone (every control reachable at 360 and 390 px); lessons (a pop-up is an error) | all along |
| Hebrew and English | G-2 | 29 | `ui/i18n.js` | TC-I18N-1 (the same keys in both) | slide 1 |
| Each sees and changes only what is his; the key is never in a browser | G-3, G-4, G-10 | 25, 26, 39 | `firestore.rules`, `worker/src/index.js`, `server/server.py` | emulator (301 checks, every cheat); TC-WRK-1..8; TC-SRV-3, 4, 11; TC-SW-2 | slide 3 |
| A class of 40 in the same seconds | G-5 | 27 | `server/server.py`, Firestore | TC-SRV-23 (40 students, 240 requests) | not shown |
| Free plans only | G-6 | 25, 26 | — | [tools report](01_TOOLS_REPORT.md) | slide 3 |
| Trying the site without an account | G-8, G-11 | 34, 83 | `data/fake-store.js`, `data/sample-class.js` | lessons (the demo alone) | before the demo |
| An update never leaves a page mixed | G-9 | 37 | `web/sw.js` | update | not shown |
| What the server refused is said on the page | G-12 | 38 | `ui/page.js` | lessons (the real sign-in page, no connection) | not shown |
| Accessibility | G-15 | 33 | every page | `tools/a11y_check.cjs` (WCAG 2.2 A and AA, 44 screens) | not shown |
| The lecturer's home, notifications, one account on both sides | G-17, G-18, G-19 | 65, 66, 67, 70 | `ui/lecturer.js`, `ui/page.js` | TC-REQ-4; course page | 2:15 |
| The AI keeps answering when Google's model is busy (Maor: "the AI just needs to work") | G-20 | 90 | `worker/src/index.js` (`askModels`, `groqTries`) | TC-WRK-9, TC-WRK-10; live on 30 Nov: summary 23 s, recording 4.5 s | 2:55 (the summary is made through it) |
| A recording transcribed straight from its link (Maor: "could also take from the link") | R-9 | 91 | `core/recording-link.js`, `ui/recorder.js` (`downloadRecording`), `worker/src/index.js` (`driveFile`) | TC-RLK-1, 2; TC-WRK-11; browser lesson (a direct link, a Zoom link); live: a private Drive file refused in words | 2:55 |
| The course's links and syllabus; the newest question on a lesson's card (Maor) | G-21 | 92 | `core/course-info.js`, `core/requests.js` (`lessonNotes`), `ui/lecturer.js`, `ui/student.js`, `firestore.rules` | TC-CIN-1, 2; TC-REQ-4; TC-SRV-27; real store; course page | by hand |

## 7. What the audit found

Building this table, row by row, against the code and the tests:

| Found | Done |
|---|---|
| The SRS's table "from the sheet to the requirements" still said A-1 … A-32 and H-1 … H-13 | A-1 … A-43, H-1 … H-14 |
| G-11 still described a demo button on the sign-in page (taken out by decision 83) | G-11 rewritten: the demo is its own link |
| The summary went to the students the moment the AI wrote it | Decision 89: a draft the lecturer reads, fixes and publishes (R-3) |
| A phone that does not give its camera had no way forward but the settings | Decision 88, A-43 |
| A recording's status said "✓" when every piece failed | The status says what happened, with the AI's own answer (R-9) |
| Covered by hand only, not by an automatic test: projector mode (A-34), a comment sent after the internet came back (C-6), one account on both sides on the real site (G-18) | Said in the SRS's "Tested by" cells and here; tried by us on the demo and the live site |
| Not yet run with the real AI on the live site: the summary and the report of a whole lesson (R-3, R-4) and a whole recording (R-9). On 30 Nov Google's main model answered every try with "high demand"; since decision 90 a short summary (23 s) and a short recording (4.5 s) went through on the live site, from another model | Noam tests the AI on known good and bad examples; the [conclusion](09_CONCLUSION.md) says it |
