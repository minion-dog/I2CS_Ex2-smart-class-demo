# Testing strategy: SmartClass

## 1. What must be proven

The design stands on a few promises. Each has tests that fail if the promise breaks.

| # | Promise | Proven by |
|---|---|---|
| 1 | A photo of the code registers nobody. | Camera simulation (TC-QR-2, 3, 4, 7, 8); browser test with a frozen camera picture |
| 2 | A student in the room is registered in seconds, also from the back and with a shaking hand. | Camera simulation (TC-QR-5, 6, 10, 11); browser test with a moving camera picture; real phones |
| 3 | A student registers once, with a code that is at most 10 seconds old, and only for himself. | TC-PL-4; TC-SRV-2, 3, 12 |
| 4 | Each user sees only what is his. | TC-SRV-4, 16, 19, 21; the rules file |
| 5 | A whole class can act in the same seconds. | TC-SRV-23: 40 automatic students |
| 6 | No picture of a person is kept after the appeal week (7 days) or leaves the system. | TC-FACE-11, 12; TC-SRV-22; TC-ZIP-2; browser test |
| 7 | The numbers of a lesson (pace, filler words) are right and the same every time. | TC-TRN-1 … 9; nine real lessons |
| 8 | The homework review is the student's only, anonymous towards classmates, limited to 5 a day, and never a grade. | TC-AI-5, 6; TC-HW-5, 6; TC-SRV-19, 24; TC-WRK-5, 6; the real store's story; browser tests |
| 9 | The AI key never reaches a student's browser or the repository. | TC-WRK-1 … 7, 9, 10, 11 (the Gemini key never goes to Groq or to Drive); TC-SRV-11; TC-SW-2; a key scan before every commit |
| 10 | A registered student is never held by the site, and registers again in the next lesson of the same day. | TC-FACE-13; TC-SCH-5, 6; browser test; the two-device day |
| 11 | The lecturer adds a student by his name, with no e-mail, also after the lesson. | browser test; the two-device day |
| 12 | The code on the projector is as high as the screen. | browser test (the code is measured) |
| 13 | The real store does what the pages ask, and Firebase's rules refuse every cheat: a friend's registration, an old code, a second face, a grade, a sixth AI check, a student who adds himself as a lecturer, a friend's AI review or PDF, a page-code link. | `web/test/rules/real-store.mjs`: 128 checks here, 236 on GitHub with Google's emulator |
| 14 | One phone registers one student per lesson; removing the student frees the phone; the lock never stops a scan when it cannot be asked. | TC-STF-4 … 7; the real store's story |
| 15 | A lecturer is whoever is on the lecturers list; a lecturer cannot remove himself; an address that Google did not verify is nobody. | TC-STF-1 … 3; TC-WRK-8; the real store's story |
| 16 | The live site's real mode works on several devices: sign-in, a request to join that opens the student's page by itself, a scan, one phone one student, the lesson's end. | `web/test/browser/real-mode.cjs` (18 checks) |
| 17 | The class photo is a pop-up that loses nothing when it is closed; a student lands on his course page once registered and is told when the photo waits for him; every lesson there has its recording link (web links only), summary, transcript and questions. | `web/test/browser/course.cjs` (31 checks); TC-CRS-1 … 7; the two-device day |
| 18 | No ID number, e-mail, phone number or name of the student reaches the AI, and he is told what was taken out (idea of Maayan Cohen). | TC-PRV-1 … 8 (300 random texts too); course.cjs reads every request the faked AI got |
| 19 | The AI's review of a submission is kept for the student, from any device, and nobody else reads it, the lecturer included. | the real store's story (emulator); TC-SRV-24; course.cjs (after a reload; the lecturer's page) |
| 20 | A lesson takes attendance only after "Take attendance": before it the join code lets the class in and nobody can register; "You are registered" pops up and goes home. | TC-CRS-9; lesson.cjs (the join code, the student in before attendance, the photo step, the pop-up) |
| 21 | A student who missed the code can ask, with a note, and only for himself; the lesson's card on the lecturer's home stays lit until he answers; yes marks him by hand. A yes to more time moves that student's deadline only. | TC-REQ-1 … 4; the real store's story (emulator: a student cannot answer his own request or read a friend's); course.cjs |
| 22 | A lecturer's course is his page's whole world: its lessons, assignments, class list and lecture times; saving one course's class list never changes another's; a student of one course does not get another course's lesson. | TC-MCR-1 … 3; TC-SCP-1 … 4; the real store's story; course.cjs |
| 23 | The lecturer can change any student's attendance in any lesson from the sheet; the box says what is so now, "was there" also answers a waiting request, "was not there" deletes a scan only when asked, and Esc changes nothing. | TC-SH-7; course.cjs (scene 9: a request answered from the sheet, a scan taken off, Esc, the student's own page); the accessibility check |
| 24 | Nothing personal reaches the AI: a submission (PDF, files, repository) and a lesson's transcript go without ID numbers, e-mails and phone numbers. | TC-PRV-1 …; TC-AI-9, 10; course.cjs (the AI's review) |
| 25 | A poll does not close before the class could answer: "everyone answered" counts the whole class list (decision 80; before it, only once attendance was taken and closed). | course.cjs (a poll before attendance stays open after the first answer) |
| 26 | The lecturer reaches every waiting request from the home tab, also during a live lesson; a student in several courses sees all of them on his home page. | course.cjs ("Waiting for you" and its count; two courses) |
| 27 | Every student of a lesson has three checkpoints: joined (once, as himself, the server's time, only while the lesson is open), registered, in the photo; the lecturer sees the whole class, and who joined and did not register. | lesson.cjs (attendance: the joined row and its time, both times after the scan, the rest of the class in view); real-store.mjs (the joins, and 6 refusals on Google's emulator) |
| 28 | A whole recorded lesson, video or audio, becomes a transcript: its sound in five-minute pieces cut in quiet moments, each under the AI's request limit, each with its time. | TC-AU-1..5; lesson.cjs (recorded lesson: a 5:40 video in two pieces, cut in its pause) |
| 29 | Only a comment's author edits or deletes it, and an edited comment says so; what the class asked reaches the lecturer's report at its minute, with no names and no private notes. | real-store.mjs (comments: 6 refusals on Google's emulator); lesson.cjs (comments; recorded lesson); TC-TL-1..3; TC-AI-11 |

## 2. The levels

| Level | What runs | How to run | Size |
|---|---|---|---|
| **Logic** | The pure functions of `web/js/core`, the prompts, the AI Worker. No browser, no network, no packages. | `npm test` | 181 tests, about 2 minutes (the colour camera films the yellow, the blue and the dark grey code, and the frame) |
| **Camera simulation** | Inside the logic tests: the code is "filmed" by a simulated phone at 30 pictures a second, with sensor noise, a shaking hand and a small far code. Attacks: one photo, joined photos (3 to 90), a burst of 3, a frozen picture. The gentle codes (yellow, blue, dark grey) and the frame are filmed by a camera that sees colour (light adds up, a phone that over-exposes the screen, colour at half the resolution, a hand that turns) and attacked in red, green, blue and brightness. | `npm test` | 24 of the 151 |
| **Rules** | The local server's rules, one action at a time: who may do what, and what each user is sent. The same checks as `firestore.rules`. | `python -m unittest server/test_server.py` | 23 tests, about 1 s |
| **The real store and Firebase's rules** | A whole lesson with ten Google accounts (two lecturers, four students, a visitor, an address that is not verified, two who ask to join) through the real store's own methods: the lecturers list, the class list, asking to join the class, the code and the scan, one phone per student, the class photo, comments and emojis, a question, the recorded lesson, homework with a PDF in pieces and five AI checks, the course page (the course's name, a recording link, a submission with a PDF, the AI's review kept for the student), the end of the lesson, a request to be marked and a request for more time, each with a note, an assignment changed after it is published (notes, a file in pieces), and a second course (its own lessons and lecture times; a student reads his own class-list entry only). Then what a cheater tries straight against the database. On GitHub it runs on **Google's own Firestore emulator with our `firestore.rules`**; on our computers on a pretend database in memory (`pretend-firestore.mjs`: Firestore's own limits, no rules), so the store's code runs on every commit. | `npm run test:real` (here); `npm run test:rules` (with the emulator: Java 21 and `firebase-tools`) | 169 checks here; the rest with the emulator |
| **Automatic class** | 40 automatic students over real HTTP, all at once: sign in, register, mark themselves in the photo, comment, vote. Checks that everything is right and how long it took. | part of the rules tests (TC-SRV-23) | 240 requests in about 0.5 s |
| **Automatic lesson in a browser** | A lecturer and students in a real browser go through whole lessons on the real pages: attendance, the big code, adding by hand, a new student who is not on the class list (added and taken out again), the photo (uploaded, taken by a computer camera, and the phone camera button), challenge, end of lesson, the appeal week, sheet and Excel, a second lesson on the same day (with the gentle flicker, read by the browser's real video path), the join code from the start of a lesson and "Take attendance" (the photo step, then the attendance code), the "You are registered" pop-up, comment, poll, recorded lesson, homework, a lesson left open, the demo alone, and the real sign-in page (Google's code is replaced by a few lines that act like it: the window closed, blocked, no connection, inside another app). The phone's camera is replaced by a moving picture of the board. | `npm run test:browser` (needs Playwright once) | 84 checks, about 1 minute |
| **Real mode in browsers** | The live site's real mode (the real store) on four devices: two lecturers' computers and a phone that two students use. Google's sign-in and database are replaced by stand-ins (`web/test/browser/fake-firebase/`); one pretend database in the test is shared by every device. The lecturer signs in, adds a lecturer by e-mail; a student who is not on the class list asks to join and is added with one press (his page goes on by itself); he scans the flickering code; a second account on the same phone is refused; removing the first frees the phone; a new student is added by hand; the lesson ends through the page's own question box. A planted broken lock makes two checks fail. | `npm run test:real-browser` | 19 checks, about 40 s |
| **Course page** | The changes of 29 and 30 Nov in a real browser: the class photo as a pop-up (closing keeps unsaved boxes, saving closes it, the button counts who marked); a student who lands on his course page after registering, the line that sends him to the photo and back; a lesson's recording link (a page-code link is refused), summary, transcript and a question; the course's name; an assignment with a file and a PDF: the AI's review of what was submitted, kept after a reload, never on the lecturer's page, and no ID, e-mail or phone in any request the faked AI got. Since 30 Nov: a student who missed the code asks to be marked, the lesson's card on the lecturer's home lights up, he approves; a request for more time gives that student his own deadline; a second course has its own lessons, and a student of the first course does not get its lesson. | `npm run test:course` | 48 checks, about 1 minute |
| **Two devices** | The lecturer's PC and two phones are separate browsers that share only the network, with the real local server over HTTPS: one day with two lessons, the class photo in its pop-up, the course page. | `npm run test:devices` | 19 checks, about 25 s |
| **Phone screen** | On screens 360 and 390 px wide, through the sign-in page, the lecturer's lesson with a full class, the photo, a question, every tab, and the student's pages: every control that is shown is whole on the screen with no sideways scroll, a tap in its middle reaches it, and a button is at least 30 px high. | `npm run test:reach` | 33 checks, about 1 minute |
| **Update** | One browser profile uses version A of the site; the server (https, "keep 10 minutes", like GitHub) switches to version B; the visitor refreshes. Three visitors: no service worker, yesterday's, today's. The page must work again by itself. | `npm run test:update` | 4 checks, about 20 s |
| **Accessibility** | axe-core (the open checker that browsers' own tools use) tests 20 screens, in the light and in the dark look, against the WCAG 2.0, 2.1 and 2.2 rules of levels A and AA that a program can check: the contrast of every text, the names of buttons and fields, roles, the page's language. The mouse stays where the last click left it, as a person's does. | `node tools/a11y_check.cjs` (needs axe-core once) | 34 screens, 0 violations |
| **Planted bugs** | Thirty-eight bugs are planted one at a time in a copy of the project; a test must catch each. | `python tools/planted_bugs.py` | 38 of 38 caught |
| **Real phones** | The lecturer's computer and board, several phones, front and back rows. | By hand, checklist in section 6 | |
| **Real AI** | The real service with our private key, through our own pages. | By hand | |

**One command runs them all: `npm run report`** ([tools/test_report.cjs](../tools/test_report.cjs)).
It runs the suites one after another (logic, server, the real store, browser lessons, two devices, real mode, course page, phone screen, update), measures the time of each, names the tests that failed
(so the place of a bug is known), counts the warnings that the tools printed, and adds one row to
[the test reports](test-reports/README.md). The old rows are kept, and the report says what changed
against the run before: more or fewer checks, a suite that started to fail, a suite that got slower.
We run it before every commit; `-- --quick` runs the first two suites in half a minute, `-- --all`
adds the planted bugs. GitHub runs the same command on every push
([the workflow](../.github/workflows/tests.yml)) and shows the report on the page of the run. A second
job on GitHub starts Google's Firestore emulator and runs the real store's story with our rules.

## 3. The automatic agents

The lecturer asked for agents that enter by the web, register and vote, and check load and correctness.

**40 students at once (TC-SRV-23).** Each automatic student signs in, registers with the code on the board,
marks his own box in the photo, writes a private comment and answers the poll. Then each tries to cheat:
register a second time, and take a classmate's box. Expected: 40 registrations, every box taken exactly once,
40 comments, 40 answers, every cheat refused.

**A lesson in a real browser (`web/test/browser/lesson.cjs`).** No real camera and no real AI are needed:

- The camera of the automatic student shows a room with the lesson's code, drawn by the site's own code (the one the lecturer's screen uses). The real scanner reads the real flicker.
- One student gets a **frozen** picture of the code, which is what a forwarded photo is. He must not be registered.
- One student scans with the internet cut off. He must be told that he is not registered.
- The AI's answers are faked: a good answer for the homework check, a broken one for the lesson report (the page must still show the numbers).
- The same student registers in a **second lesson on the same day**. A lesson is left open: after 30 minutes the page asks "the same lesson?", after 7 hours it is closed.
- The big code is **measured**: it must be as high as the screen.
- Both pages are **opened again in the middle of a lesson**: the lecturer's list and the student's status must be there at once.
- A finished question must **leave the phone by itself**.
- The demo alone: the sample class registers, marks itself in the sample photo and answers a question.

**One day on separate devices (`web/test/browser/two-devices.cjs`).** The test starts the real local server with an
empty database, and opens three browsers that share nothing: the lecturer's PC and two phones. The code that the
phone films is the one the PC really published to the server.

1. Lesson 1: student A films the code and is registered on the PC; he marks himself in the photo and the photo closes.
2. Student B is added by hand, by name. He asks for a box, is not held, and the lecturer approves it.
3. Lesson 2, the same day: A's phone moves to the new lesson and he registers again. He leaves the site and comes back: still registered.
4. After the lesson the lecturer accepts an appeal by hand, and B sees it on his phone.
5. The sheet has V and M in the right places for both lessons.

## 4. Bugs that the tests found

| Test | What it found | Fix |
|---|---|---|
| TC-SRV-23 (40 students) | The 6th phone that connected in the same moment was refused: the server let only 5 connections wait. | A waiting line of 128. |
| The accessibility check, 30 Nov | With the mouse over a tab, the tab turned dark violet and kept its dark writing (a contrast of 2.1:1; 3.1:1 in the dark look): the rule that darkens the main buttons under the mouse also caught the tabs, and the strong-code offer and the photo's zoom buttons. 8 violations on 24 screens. | That rule skips the tabs and the buttons with a look of their own; those have their own. 0 violations. |
| The accessibility check on the new screens, 30 Nov (afternoon) | In the dark look the lit note of a request had dark brown writing on the dark look's soft yellow (a contrast of 1.23:1): the lesson cards' notes had fixed colours, made for the light look. | The notes take the look's own pairs of colours, as the badges do. 0 violations on 34 screens. |
| Browser lesson | A student's page left open since last week stayed on the old lesson, so a comment went to the wrong lesson. | The page moves to the lesson that just opened. |
| Use case 1, then the browser lesson | A scan with no internet said "registered, will be sent later" and was refused later. | A scan needs a live connection; the student is told at once. |
| Nine real lessons | Every real recording has one microphone and one name, so the tip "long time with no other speaker" was given for every lesson. | Speaker numbers only when two speakers are named. |
| Real phone, 9 Nov | A phone's night mode joined several pictures and read our first code. | The code was redesigned: every joined picture is grey (TC-QR-3, 4). |
| Reading the texts file | One text key was written twice, so a table title showed the wrong word. | TC-I18N-1 now fails when a key is written twice. |
| Our own run on a phone, 28 Nov | After registering, the student was held inside the class photo; a request for a box waited with no answer; the second lesson of the day could not be registered for; adding by hand asked for an e-mail. | Decisions 30, 31, 32. The browser lesson and the two-device day now check each of them. |
| A script that walks the student's page, 28 Nov | The zoom buttons covered a corner of the class photo: a student who sat there could not tap himself. | The buttons moved under the photo. |
| Browser lesson, 29 Nov | The lecturer's page stopped on load: a list was used one line before it was created (twice, in two new features). | Created at the top of the page's code; the browser lesson fails on any page error. |
| Making the manual's pictures, 29 Nov | "Big code for the projector" was 210 px wide, since the new design. | Fixed; the browser lesson measures the code. |
| Looking at the page after a reload, 29 Nov | In demo mode a page that was opened again in the middle of a lesson showed an empty list (lecturer) or drew nothing until the next change (student). The demo store had caught the page's error and only wrote a warning, so no test saw it. | The pages start to watch the data last, when all of the page exists; the store now reports such an error; the browser lesson reloads both pages in the middle of a lesson. |
| The same look, 29 Nov | A question that had ended covered the whole phone for up to three hours, with only "✕" to leave. | The thank-you screen closes by itself after 8 seconds and is not shown to a student who comes later; the button says "Close". |
| **The live site, two minutes after we published, 29 Nov** | **No button worked** on the lecturer's page: start, end, the timer, save. GitHub lets a browser keep each file for 10 minutes; a browser that held files of the old version mixed them with the new ones, and the page's script stopped. All our tests start with a clean browser, so none saw it. | The service worker asks the server about every file on every load; a new version takes over at once; a page that started mixed loads itself again once (decision 37). A new suite, `npm run test:update`, plays exactly this: one browser, version A, then version B. It fails when any of the three parts is taken out. |
| Writing the real store's story, 29 Nov | A lecturer who entered as a student (to try the students' side) could not write a comment: the rule asked that "from the lecturer" equal "is a lecturer", and his comment, as a student, said no. A field with no value made Firestore refuse a whole write (the demo store and the local server keep JSON and never saw it). | The rule allows the lecturer's mark only to a lecturer, and a comment without it to anyone of the class. The real store leaves out fields with no value, as the other two stores do. |
| The live site in the Claude app's browser pane, 29 Nov | "End the lesson" did nothing, and said nothing: that browser blocks the browser's own pop-up ("are you sure?") and answers "no" by itself. Every button that asks first was dead there (remove, delete the photo, start the demo over); some in-app browsers on phones do the same. | The question is a box of the page itself (`ask()` in `web/js/ui/dom.js`). The browser suites now answer a browser pop-up "no", like that browser, and count it as an error; one check presses "Cancel" in the box and finds the lesson still open. |
| The real sign-in page with no connection to Google, 29 Nov | Every list on the page left an "unhandled" error behind, and the sign-in page said "Error: auth/…" for every failure. | The pages say in one sentence what happened and what to do; the real store's lists stop without an error when Google's code is missing, and the page says so once. |
| The same morning, on a phone | The "remove" button of a row in the attendance list was pushed out of a phone's screen. The demo had no way back: 43 sample students could only be removed one by one, and "reset" was on the sign-in page only. | On a narrow screen the hour gives its place to the button, long status words break into two lines, and the "remove" column stays at the screen's edge. In the demo one button takes the sample students out, and "start the demo over" is on every page. A new suite, `npm run test:reach`, checks on two phone widths that every shown control is whole on the screen and can be tapped. Its first run found the same button pushed out again after the class photo was saved, when the status words get longer. |
| The two-device day, 29 Nov (after the course page) | When the lecturer started the second lesson of the day, a student's phone moved to the course page as if he were registered. The demo store and the local server called a page's queries from a list taken before the pass, so a query that the page had just stopped (the old lesson's, stopped from inside another query) was called once more, and its answer was taken for the new lesson. Before the course page it only flashed "registered" for a moment. | A stopped query is never called again (`FakeStore.notify`), as with Firebase; and every answer of the photo step checks that it belongs to the lesson followed now. |
| The course page suite, 29 Nov | A demo e-mail with no ".com" (`dana@demo`) reached the faked AI: the e-mail pattern needs a domain ending. | The student's own address is taken out whatever its shape (TC-PRV-6). |
| The phone-screen suite, 29 Nov | Its rule skipped what is folded away in a closed `<details>`, but not the line of a `<details>` folded inside another closed one, so it reported them as covered. | The rule follows every closed `<details>` up the page. |

Every requirement with the tests that check it: the SRS's "Tested by" column, and, with the code and the demo, the [traceability matrix](12_TRACEABILITY.md).

## 5. Planted bugs

`python tools/planted_bugs.py` plants each bug in a copy and runs the tests (30 November 2026):

| Planted bug | Caught by |
|---|---|
| An old code is accepted for ever | TC-PL-4 |
| A second registration is allowed | TC-SRV-2, 8, 23 |
| A mismatch is noticed only above 30% | TC-FACE-8, TC-SH-5 |
| The speaker's real name is stored | TC-TRN-7 |
| The dark squares of the code keep one colour (a photo could read it) | TC-QR-3, 4, 9, 11 |
| Deleting the class photo leaves it in the data | TC-SRV-22 |
| A class photo is kept for ever | TC-FACE-12 |
| A late submission counts as on time | TC-HW-2, TC-ZIP-2 |
| A student may read the lecturer's report | TC-SRV-21 |
| A lesson that nobody ended stays open for ever | TC-SCH-6 |
| A student who asked for a box is held in the class photo | TC-FACE-13 |
| One phone registers two students in a lesson | TC-STF-6 |
| A lecturer can remove himself, and the list can be left empty | TC-STF-3 |
| A student's ID number reaches the AI | TC-PRV-4, 8 |
| A recording link may be page code (`javascript:`) | TC-CRS-2, 4 |
| The lecturer gets the students' AI reviews (local server) | TC-SRV-24 |
| A student who must scan lands on his course page | TC-CRS-5 |
| The scanner looks at brightness only (the yellow code is not read) | TC-QR-13, 14, 15, 16 |
| The scanner never leaves its first picture (an edge in brightness holds it) | TC-QR-14, 15 |
| The scanner never sees blue (the blue code is not read) | TC-QR-16 |
| The scanner never looks for the frame (a turning hand smears the code) | TC-FRM-4 |
| A comment that starts with = runs as a formula in the lecturer's Excel | TC-ZIP-4 |
| The board never offers the strong code when the gentle one is not read | TC-QR-18 |
| A student who missed most lessons is not listed as needing attention | TC-SH-6 |
| A private comment reaches the summary that every student reads | TC-AI-9 |
| The photo test shows one photo as if it were ten joined | TC-QR-19 |
| A student who leaves one course is taken off the whole class list | TC-MCR-2 |
| The lecturer sees the lessons of every course | TC-SCP-1 |
| A student who got more time is still late by the class's deadline | TC-REQ-3 |
| An answered request stays lit on the lecturer's home | TC-REQ-4 |
| The lecturer's "was not there" in the sheet marks the student present | TC-SH-7 |
| A recording is cut in the middle of a word (no quiet moment is looked for) | TC-AU-1 |
| A piece of a recording is too big for one request to the AI | TC-AU-1, 2, 3 |
| A student who registered without opening the lesson first is not counted as joined | TC-CRS-10 |
| A private note reaches the lesson's timeline and the lecturer's AI report | TC-TL-1, 2, 3 |
| A practice lesson counts as a lesson on the course's card | TC-OV-1 |
| A file bigger than 5 MB is added to an assignment | TC-UPD-4 |
| A student may write a note on an assignment (local server) | TC-SRV-25 |

## 6. Tests by class

The list of every module with its test numbers is in [06_CLASS_DIAGRAMS.md](06_CLASS_DIAGRAMS.md), section 4.
What the tests of the main classes show:

| Class or module | What its tests show |
|---|---|
| `FlickerSchedule` | A clean drawing of the code reads; one picture is random; joined pictures are grey. |
| `ChangeMap`, `ScanEngine` | A film of the code reads within 2 s, also shaking; a frozen picture gives nothing; a small far code is found and read after zoom. |
| `payload.js` | The text of the code; random tokens; current and previous accepted, older refused. |
| `faces.js` | Joining boxes of two finders; a tap hits the nearest box; one student per box; registered against counted with 3%; the appeal week and what is kept after it; the one next step of a student. |
| `sheet.js`, `xlsx.js` | A row per student, a column per lesson, the check rows; the Excel file opens and keeps Hebrew. |
| `quiz.js` | 2 to 6 answers; a poll has no correct answer; closes after two minutes; points; bars. |
| `transcript.js` | Zoom, Meet and Teams files; who spoke; pace and filler words; tips from fixed limits; no names in the stored text. |
| `assignments.js` | Deadline with a time; late by how much; 5 checks a day; reading the AI's answer safely. |
| `prompts.js` | What is sent to the AI: the assignment's text, anonymous classmates, no grade; work is data, not orders. |
| `schedule.js` | A lesson opens by itself at its time; one lesson is open at a time; a forgotten lesson is closed. |
| `FakeStore`, `LanStore` + `server.py` | Every rule: once, only mine, hidden codes, hidden answers, lecturer-only report, photo kept for the appeal week and then deleted. |
| `FirebaseStore` + `firestore.rules` | A whole lesson through the store's own methods, and every cheat straight against the database: on GitHub with Google's emulator and the rules, here on a pretend database (section 2). |
| `staff.js`, `signin.js` | Lecturers by e-mail (the same shape as the rules); the phone's own number; a scan is refused only when another student was shown on this phone; a sentence for every sign-in failure; another app's browser is recognised. |
| `worker/src/index.js` | The lecturer may ask anything; a student only a homework check, 5 a day; other sites and visitors are refused. |
| `privacy.js` | The ID check digit; ID numbers with and without a label, e-mails, phones and the student's name taken out; code words left alone; no valid ID left in 300 random texts. |
| `course.js` | The course's name; a recording link is a web link or nothing; my attendance in every lesson and the numbers on top; which page a student lands on; what is still to submit; a review is kept only when it is one; a lesson takes attendance only while the lecturer has it open. |
| `courses.js`, `course-scope.js` | Old data is the first course; saving one course's class list keeps the other courses' students; the course a page opens in; the lecturer sees and makes his course's lessons, assignments, class list, lecture times and name; a student sees all his courses; the local server keeps one course. |
| `assignment-updates.js` | A note is clean and never empty; a moved deadline is a note that cannot be rewritten; newest first, at most 50; "new" for two days; a file is not empty, at most 5 MB, at most 10; which files open in a tab. |
| `requests.js` | A note is one clean text; a request's state in words; "I was there" only for a student who is not registered and cannot scan now; more time moves that student's deadline only, and only later; a lesson's card lights requests until answered, questions and private notes when new. |

## 7. Results (30 November 2026)

| Suite | Result |
|---|---|
| Logic and camera simulation (`npm test`) | 181 of 181 |
| Rules and the automatic class (`unittest`) | 26 of 26 |
| The real store (a pretend database here) | 169 of 169 checks |
| The real store and Firebase's rules (Google's emulator, on GitHub) | 301 of 301 checks on the last push of 30 Nov (requests with a note 15, a second course 14, who joined a lesson 9, editing and deleting a comment 9, an assignment changed after it is published 19) |
| Automatic lesson in a browser | 107 of 107 checks |
| The class photo pop-up, the home pages, the AI's review, requests, more time, several courses, a notification, the summary tab, the sheet, an assignment changed after it is published | 88 of 88 checks |
| Every control can be reached on a phone-size screen | 33 of 33 checks |
| Update of the site in a browser that holds the old version | 4 of 4 checks |
| One day on two devices with the real local server | 19 of 19 checks |
| The real mode on four devices (Google replaced by stand-ins) | 19 of 19 checks |
| Planted bugs | 38 of 38 caught |
| Accessibility (axe-core 4.10.2, WCAG 2.0 to 2.2, A and AA) | 44 screens, 0 violations |
| Hebrew and English texts | the same 870 keys in both |

Measured:

| What | Result | Where |
|---|---|---|
| The scanner reads a filmed code | under 2 s; 3 s from far with zoom | camera simulation |
| The smallest code that is read | 10% of the picture's height (the grey camera); 15% of a 720p picture with the colour camera, which has real pixels | camera simulation |
| A photo, joined photos, a burst | never read | camera simulation |
| Standard code readers on 150 live pictures | 0 of 150 | checked while designing, with two well-known open readers |
| 40 students, 240 requests | about 0.5 s | TC-SRV-23 |
| Counting 43 people in a photo, in the browser | 2.7 s | the published site, 25 Nov |
| The numbers of a 76 to 94 minute lesson | 3 to 15 ms | nine real lessons |

**A gentler flicker: the first measurement (29 Nov, decision 36).** A second AI suggested white against
a light grey instead of black. `tools/flicker_measure.mjs` filmed each grey with the grey camera of the
logic tests. A cell is "runs read · median time"; a run is given 3 s near and 4 s from far.

| The seat | Black (the default) | Grey 128 (the switch) | Grey 158, #9E9E9E (the suggestion) |
|---|---|---|---|
| Near, a steady or a shaking hand | 12/12 · 0.8 s | 12/12 · 0.8 s | 12/12 · 0.8 s |
| Near, a noisy camera (twice the noise: a dim room) | 12/12 · 0.8 s | 12/12 · 1.0 s | 12/12 · 1.0 s |
| The code is 30%, 20% or 15% of the picture | 6/6 · 1.7 s | 6/6 · 1.7 s | 6/6 · 1.7 s |
| The code is 10% of the picture (the very back) | 6/6 · 1.7 s | 6/6 · 1.7 s | 5/6 · 3.6 s |
| 20% of the picture, a noisy camera | 6/6 · 1.7 s | 6/6 · 1.7 s | 0/6 |
| 15% of the picture, a noisy camera | 6/6 · 1.7 s | 0/6 | 0/6 |
| 10% of the picture, a noisy camera | 6/6 · 3.5 s | 0/6 | 0/6 |

So grey 128 became a switch and black stayed the default. Then real phones tried it (Maor and Noam,
29 Nov): the grey code was not read, and the flicker still hurt. The grey camera did not know why.

**The second measurement: a camera that sees colour (29 Nov, decision 51).** Maor's idea: a bright
colour the phone can find, read as black by the scanner. Yellow is almost as bright as white but has no
blue. The script now films with `web/test/color-camera.js`: light adds up in linear units, a phone in
a dark room over-exposes the bright screen (x4), colour is kept at half the resolution (as phones send
video), and there is noise per camera pixel. The real scan engine reads it (brightness and blue, it
chooses). A 720p camera; a cell is "runs read · median time", and where it was read.

| The seat | Black | Grey 128 (the first switch) | Yellow on white (the second) | Yellow on white, brightness only |
|---|---|---|---|---|
| Near, a steady hand | 12/12 · 0.8 s (brightness) | 12/12 · 0.8 s | 12/12 · 0.8 s (blue) | 0/12 |
| Near, a shaking hand | 12/12 · 0.8 s | 12/12 · 0.8 s | 12/12 · 0.9 s (blue) | 1/12 |
| Near, a shaking hand, a noisy camera (a dim room) | 12/12 · 0.8 s | 12/12 · 0.8 s | 12/12 · 0.8 s (blue) | 0/12 |
| 15% of the picture, a lit room | 5/6 · 1.7 s | 6/6 · 1.7 s | 6/6 · 1.7 s (blue) | 0/6 |
| 15% of the picture, a dark room: the screen over-exposed x4 | 5/6 · 1.7 s | **0/6** | **6/6 · 1.8 s** (blue) | 0/6 |
| 15%, over-exposed x4, a noisy camera | 5/6 · 1.7 s | **0/6** | **6/6 · 1.7 s** (blue) | 0/6 |
| 10% of the picture (the very back), any of these | 0/6 | 0/6 | 0/6 | 0/6 |

What we took from it:
- **Why the grey failed:** an over-exposed screen turns grey 128 almost white, so its flicker is gone.
  Yellow has no blue, so its blue stays dark like black: in the blue picture it reads as well as black.
- **Brightness alone cannot read yellow** (0 of 12 near): this is why the engine also looks at blue.
  For black the engine keeps reading in brightness, as before (the one black run of six not read
  from far is not read by brightness alone either: the same seed, not the new engine).
- **To the eye** (`node tools/flicker_measure.mjs eyes`, WCAG 2.3.1 counts a "flash" when the
  brightness changes by 10% of white or more and the darker side is below 0.80): black steps 100%,
  grey 128 steps 78%: both are flashes. Yellow against the dimmed white steps 0.1%, both sides at 0.93:
  not a flash. What is left is a change of colour, which the eye follows much less than brightness.
- **The limit:** this camera has real pixels, so a code that is 10% of a 720p picture (2.5 pixels a
  square) is read in no colour; the scanner asks the phone for 1080p, where 10% of the picture gets
  the pixels that 15% gets here, and the zoom (+) adds more. The camera does not know how a real
  projector shows yellow (some brighten white, which makes yellow look darker: a softer flicker than
  black, not none). Real phones in a real class decide; until then black stays the default.

**The third measurement: five pairs side by side (29 Nov, decision 51).** Yellow on white was still too
strong to the eye (Maor). Beige squares were his first idea for a softer colour, but a beige square keeps
some blue, and an over-exposed phone turns that blue white. A page ("Flicker Colour Picker") played five
pairs side by side, and `node tools/flicker_measure.mjs pairs` measured them: the colour camera, the real
engine, 6 runs a cell, read within 3 s near and 4 s from the back. Maor chose D: "yellow and pale yellow
almost blend in".

| Pair | To the eye: brightness step · colour jump | Near | Near, a dim room, a shaking hand | The back (15%) | The back, a dark room (over-exposed x4) | The back, dark, a noisy camera |
|---|---|---|---|---|---|---|
| A black on white | 100% (a flash) · none | 6/6 · 0.8 s | 6/6 · 0.8 s | 5/6 · 1.7 s | 5/6 · 1.7 s | 5/6 · 1.7 s |
| B yellow on white | 0.1% · 100% | 6/6 · 0.8 s | 6/6 · 1.0 s | 6/6 · 1.7 s | 6/6 · 1.8 s | 6/6 · 1.7 s |
| C yellow on cream | 0.2% · 58% | 6/6 · 0.8 s | 6/6 · 1.4 s | 6/6 · 1.7 s | 6/6 · 1.8 s | 6/6 · 1.7 s |
| **D yellow on pale yellow (chosen)** | 0.0% · 35% | 6/6 · 0.8 s | **4/6 · 1.8 s** | 6/6 · 1.8 s | 6/6 · 1.8 s | 6/6 · 1.7 s |
| E beige squares on white | 32% (a flash) · 60% | 6/6 · 0.8 s | 6/6 · 1.3 s | 6/6 · 1.7 s | **0/6** | **0/6** |

The colour jump is how much blue comes and goes, as a part of yellow on white. (Measured with the engine of
decision 51; decision 52 changed the engine: the fourth measurement.) What we took from it:
the softer the ground, the less blue changes, for the eye and for the camera alike, so the pale ground
pays where nothing is over-exposed: near, in a dim room, 4 of 6 within 3 s. In a dark room the phone
clips the ground's blue to white anyway, and what counts is that the squares have none: every yellow
pair reads there, the beige does not. If real phones struggle near, yellow on cream (C) is the step back.

**The fourth measurement: Maor's phone (29 Nov, decision 52).** On Maor's phone the pale yellow code
was read only from a narrow distance, and slowly; then "it got slower in the black and white too" (he
found our message of 25 Nov, when the second thread had made reading fast). Two causes:

- **The wall around the screen.** The bright screen against a darker wall makes an edge, and a shaking
  hand makes that edge change in brightness, so the brightness picture looked stronger and was chosen
  again and again while the code was in the blue one. The colour camera, near, a shaking hand, the
  wall in the picture, 12 runs of 3 s:

| The code | The engine Maor tested | Now |
|---|---|---|
| Black, a dim room (a noisy camera) | 12/12 · 0.8 s | 12/12 · 0.8 s |
| Black, a lit room | 12/12 · 0.8 s | 12/12 · 0.8 s |
| Pale yellow, a dim room | **8/12 · 1.8 s** | **12/12 · 1.0 s** |
| Pale yellow, a lit room | 12/12 · 0.8 s | 12/12 · 0.8 s |

  Now the blue picture is blue minus brightness (what all colours share cancels: noise, the room's
  light, the edge), blue is read first when its code is at least half as strong, and a picture that
  fails 3 reads in a row makes way for the other one (TC-QR-15).
- **The work per frame.** The blue picture was full-size and made for every frame: almost 3 times the
  work of 25 Nov, for the black code too. `node tools/scan_speed.cjs` films the board in Chromium with
  the processor 6 times slower (a mid-range phone) and the work on the page's own thread, where every
  bit of work counts (5 scans a cell, the median):

| The version | Black | The gentle code |
|---|---|---|
| 25 Nov (the second thread came; no yellow yet) | 2.6 s | – |
| Maor's test (two full-size pictures every frame) | **5.1 s** | **11.4 s** |
| Now | 2.6 s | 4.7 s |

  Now the blue picture is half the size (phones send colour at half the resolution: a quarter of the
  work), and it is made only when the camera sees strong yellow, so the black code costs what it cost
  on 25 Nov. The price of half the size, at the back of the room (the code 15% of the picture, 6 runs):
  with a 720p camera the pale code is read 0 of 6 (a full-size picture: 5 of 6); with 1080p, which the
  scanner asks the phone for, 6 of 6 (the dark room, over-exposed: 6 of 6). A phone that sends only
  720p needs the zoom (+) there. Reading the small picture enlarged did not help (tried). On the second thread the four versions read alike in this measurement
  (2.2 to 2.4 s): here the page also draws the board and sends fewer frames than a phone would, so the
  second thread was never the slowest part.
- **Tried and taken out:** letting a slow phone skip the frames that waited too long. Its own test
  showed that the code is read from every 2nd frame (15 a second) but not from every 3rd (0 of 4 in the
  camera simulation): between two pictures 0.1 s apart a dark square changes 3 times as often, and the
  difference from a light square fades. Skipping could stop the reading altogether.

**The fifth measurement: blue (29 Nov evening, decision 53).** A friend's idea, which Maor brought: blue
squares, and the scanner reads the colour picture "the other way around". Blue is the darkest colour of a
screen. The scanner now also keeps the blue picture turned around (brightness minus blue: blue is dark
there), made only when the camera sees strong blue. `node tools/flicker_measure.mjs pairs D F G H --1080`:
the colour camera, the site's scanner, 6 runs a cell, from the back with a 1080p camera (the scanner asks
phones for 1080p). Maor looked at the pairs on the "Flicker Colour Picker" page: "G so far look best for
the eyes".

| Pair | To the eye: light from the screen · brightness step · colour jump | Near | Near, a dim room, a shaking hand | The back (15%) | The back, a dark room (over-exposed x4) | The back, dark, a noisy camera |
|---|---|---|---|---|---|---|
| D yellow on pale yellow | 93% · 0.0% · 35% | 6/6 · 0.8 s | 6/6 · 2.0 s | 6/6 · 1.7 s | 6/6 · 1.7 s | 6/6 · 3.8 s |
| F blue on dark grey | 7% · 0.0% · 93% | 6/6 · 0.8 s | 6/6 · 0.8 s | 6/6 · 3.8 s | 6/6 · 2.0 s | 5/6 · 1.7 s |
| **G blue on soft blue (chosen)** | 7% · 0.0% · 36% | 6/6 · 0.8 s | **2/6 · 2.6 s** | 5/6 · 1.7 s | 6/6 · 3.7 s | **0/6** |
| H blue on black | 4% · 7.2% · 100% | 6/6 · 0.8 s | 6/6 · 1.4 s | 6/6 · 3.8 s | 6/6 · 3.7 s | 3/6 · 1.7 s |

Blue on white is a flash (a step of 93%), like black on white. What we took from it:
- **For the eye** every blue pair keeps the screen dark (4 to 7% of white's light, against 93% for
  yellow); none is a flash by WCAG 2.3.1 (H steps 7.2%, under the 10%).
- **For the phone** the rule of the yellow pairs holds: the more the two colours differ in blue, the
  better it reads. F differs most and reads everywhere; G, the softest, is the weakest: near in a dim
  room 2 of 6, and from the back of a dark room with a noisy camera 0 of 6.
- **The step back** is a ground a little less blue: (53, 53, 195) reads 4 of 6 and 1 of 6 in those two
  seats (near in a dim room, 12 runs: 10 of 12); (62, 62, 165) reads 12 of 12 near in a dim room. Real
  phones in a real room decide how far to step.

**The sixth measurement: the frame (29 Nov evening, decision 54; measured again with the final engine).**
Maor's idea after his phone test: a still frame around the code, so the scanner knows at once where the
code is and straightens every picture onto the same squares. Measured like the fifth measurement: the
colour camera of the tests (`web/test/color-camera.js`, which can draw the frame and turn the board) and the
site's scanner, the board with the frame against the same board without it.

Near, a hand that shakes and turns a little every picture (up to about 0.6°; "turning more": 1.1° and a
bigger shake), 8 runs a cell, with the frame / without it:

| Seat | Black | Yellow on pale yellow | Blue on soft blue | Black on dark grey |
|---|---|---|---|---|
| Near, lit | 8/8 · 0.9 s / 8/8 · 0.8 s | 8/8 · 0.9 s / 8/8 · 0.9 s | 8/8 · 0.9 s / 8/8 · 0.8 s | 8/8 · 0.9 s / 8/8 · 0.8 s |
| Near, a dim room | 8/8 · 0.9 s / 8/8 · 0.8 s | 8/8 · 0.9 s / 8/8 · 1.2 s | 8/8 · 0.9 s / 1/8 · 1.3 s | 8/8 · 0.9 s / 1/8 · 0.9 s |
| Turning more, lit | 8/8 · 0.9 s / 8/8 · 0.8 s | 8/8 · 0.9 s / 5/8 · 1.0 s | 8/8 · 0.9 s / 5/8 · 1.4 s | 8/8 · 0.9 s / 3/8 · 1.1 s |
| Turning more, a dim room | 8/8 · 0.9 s / 8/8 · 0.8 s | 8/8 · 0.9 s / 3/8 · 1.7 s | 8/8 · 1.0 s / 0/8 | 8/8 · 0.9 s / 0/8 |

The back of the room (the code 15% of a 1080p picture, the scanner's zoom), 6 runs a cell, with the frame / without it:

| Seat | Black | Yellow on pale yellow | Blue on soft blue | Black on dark grey |
|---|---|---|---|---|
| Lit, a steady hand | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.3 s / 6/6 · 1.7 s |
| Lit, a turning hand | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.3 s / 6/6 · 1.7 s |
| A dark room (over-exposed x4) | 6/6 · 1.0 s / 6/6 · 1.7 s | 6/6 · 1.5 s / 6/6 · 1.7 s | 6/6 · 1.3 s / 5/6 · 1.9 s | 6/6 · 1.0 s / 6/6 · 1.7 s |
| Dark, a noisy camera | 6/6 · 1.0 s / 6/6 · 1.7 s | 5/6 · 1.3 s / 6/6 · 1.7 s | 6/6 · 1.3 s / 0/6 | 6/6 · 1.0 s / 6/6 · 1.7 s |

What we took from it:
- **The more the hand turns, the more the frame gives.** Without it a turning hand smears the soft codes
  (near in a dim room the blue and the dark grey read 1 of 8, and 0 of 8 when the hand turns more); with
  it, 8 of 8 in 0.9 to 1.0 s, as fast as black. Black needs no help.
- **From the back** the frame saves the second zoom: 1.0 s instead of 1.7 s, and the blue code in a dark
  room with a noisy camera reads 6 of 6 instead of 0 of 6. Once it cost a read: the yellow code there,
  5 of 6 against 6 of 6.
- **What the frame cannot fix:** a phone's camera that smooths a soft colour flicker away (the seventh
  measurement). The model's camera does not do that; Maor's phone did.

**The seventh measurement: Maor's videos, and a dark grey (29 Nov night, decision 55).** Maor filmed his
phone scanning the blue code (22:24 and 23:18). In the phone's own picture the two blues are one flat
blue, and the yellow code did the same: a phone's camera smooths out small differences of colour between
pictures, so a soft colour flicker gives the scanner almost nothing. In the second video the frame was
found (its corners were marked), and the inside still carried nothing. Brightness is what a phone sees
best, so the gentle code now differs in brightness, but only a little, at the dark end: black squares on
a dark grey. Three greys in the colour camera with the site's scanner and the frame on the board, 6 runs
a cell.

| Ground | To the eye: light from the screen · brightness step | Near, a hand that shakes and turns | Near, a dim room | The back (15%, 1080p) | The back, a dark room, a noisy camera |
|---|---|---|---|---|---|
| grey 64 | 3% · 5.1% | 5/6 · 1.0 s | 4/6 · 1.1 s | 3/6 · 1.5 s | 6/6 · 1.0 s |
| grey 68 | 3% · 5.8% | 5/6 · 0.9 s | 4/6 · 0.9 s | 3/6 · 1.5 s | 6/6 · 1.0 s |
| **grey 72 (chosen on 30 Nov, decision 56)** | 3% · 6.5% | **6/6 · 0.9 s** | **6/6 · 0.9 s** | **5/6 · 1.7 s** | **6/6 · 1.0 s** |
| grey 76 | 4% · 7.2% | 6/6 · 0.9 s | 6/6 · 0.9 s | 6/6 · 1.6 s | 6/6 · 1.0 s |
| grey 80 (chosen first) | 4% · 8.0% | 6/6 · 0.9 s | 6/6 · 0.9 s | 6/6 · 1.3 s | 6/6 · 1.0 s |
| grey 88 | 5% · 9.8% | 6/6 · 0.9 s | 6/6 · 0.9 s | 6/6 · 1.4 s | 6/6 · 1.0 s |

What we took from it:
- **Grey 80** reads in every seat, nearly as fast as the black code (from the back 1.3 s against 1.0 s), and its step (8% of white) is under the
  10% that WCAG 2.3.1 counts as a flash. Grey 88 reads the same but is almost a flash; greys 64 and 68 are
  too weak near in a dim room and from the back.
- **Maor's phone read grey 80 "quite well", and he asked for darker** (30 Nov): grey 72 keeps 6 of 6 near
  and in a dark room, and loses one run of six at the back. `?grey=76` (or any grey from 48 to 88) on the
  lecturer's page tries another grey on real phones without a new version (decision 56).
- **It leans on the frame.** Without the frame, near in a dim room with a turning hand, the dark grey code
  read 1 of 8 (the sixth measurement): its step is small, so a smeared picture loses it. With the frame,
  8 of 8.
- **It is still a flicker of brightness**, smaller and darker than black and white: a person who is
  sensitive to flicker may still feel it. Real phones in a real room decide; the step back is a lighter
  grey (76, 80), and the board offers the strong code when few register (decision 57).

## 8. Checks by hand, and what is not covered

| Check | When | Result |
|---|---|---|
| Real phones in front of a screen | 9 Nov | A normal camera sees only blur; our scanner reads when close. From far it needed zoom, so zoom buttons, pinch and bigger squares were added. |
| The code through a Zoom call | 9 Nov | Not readable. This is why attendance is only for the room. |
| A film of the code sent to a friend | 25 Nov | The code changed before the film arrived. |
| The real AI: a summary of a Hebrew lesson | 25 Nov | 8.6 s |
| The real AI: reading a real course repository (25 files) and checking it | 25 Nov | 24 s |
| The real AI: finding 43 people in the sample photo | 25 Nov | 43 of 43, 12 s (the browser's own finder: 43 of 43, 2.7 s) |
| The lecturer's class photos (kept private, never in the repository) | 25 Nov | 30, 42 and 39 people boxed, almost no wrong boxes; faces looking down were missed, which the lecturer's tap fixes |

**Not covered, said openly:**

- **The new texts for the AI (28 Nov).** The requests for the summary, the lecturer's report and the student's check changed on 28 Nov. Their shape is tested (TC-AI-1, 5, 8) and the pages are tested with faked answers. They were not yet run again with the real AI. This is step 1 of the checklist below.
- **The rules of 30 Nov (courses, requests; in the evening who joined a lesson and editing a comment) on the real project.** They are tested on Google's emulator on every push and were published by hand in the Firebase console on 30 Nov at 15:05, 17:36 and 18:04 (each time the console's text checked against the file on GitHub by its SHA-256); on the real project they were not yet run by a script, only by using the site.
- **Transcribing a recording on the live site (30 Nov).** Maor's two tries failed: the Worker's log showed Google's AI answering every piece of sound with a server error (5xx), six times; text requests went through. The page now says the AI's own answer; why Google refuses the sound is not known yet. The pipeline itself (opening the sound, the pieces, the times, a refused piece, a silent file) is tested in the browser with a pretend AI.
- **Google's sign-in window itself, and real phones on Firebase.** The real store and the rules run on Google's emulator on every push; Google's window, the real project's published rules (they must be published by hand after every change of `firestore.rules`) and real phones are tested by us by hand, from 29 Nov.
- **Time-outs under load.** The two-device day's sign-in on the local server waited 30 s three times: on 29 Nov, on 30 Nov at night while colour-camera measurements ran on the same machine, and on 30 Nov in the morning while an accessibility check and two browser suites ran beside the full report; run again alone, 19 of 19 each time (both rows are in [the test reports](test-reports/README.md)). The local server's code had not changed; we keep watching it in the reports. On 30 Nov the course page's check of the photo button failed once on GitHub, on one of the two runs of the same version: it read the button before the saved photo had arrived. The page now updates the button at once, and the test waits for the count (up to 10 s).

**Checklist before the demo (real devices):**

| # | Do | Expect |
|---|---|---|
| 1 | With the real AI: upload the sample transcript, press both buttons; run one homework check | A summary, a report, a check; note the seconds |
| 2 | Open the site on 3 different phones | Loads, Hebrew, sign-in works |
| 3 | Start a lesson; open the join code with a phone's own camera; then "Take attendance" → "No photo", "Full screen", scan from the front row | The join code opens the site in the lesson (no registration yet); after the scan, "You are registered" pops up and its button goes home |
| 4 | Scan from the last row with + | Registered within 5 s |
| 5 | Photograph the code with the normal camera, send it, scan the photo | Not registered |
| 6 | Take the class photo, fix one box, save; mark yourself on a phone | "Registered N · in the photo M"; "marked themselves" grows |
| 7 | End the lesson; open the sheet; download the Excel | The page says until when the photo is kept; the check rows show; the file opens |
| 7a | Start a second lesson on the same day; scan again with the same phone | Registered in the second lesson too |
| 7b | On a phone that did not scan: open the lesson's card, "I was there – ask to be marked" with a note; on the lecturer's home, open the lit card and approve | The card lights up on the lecturer's home; after the approval the student is "by hand" and his card says so |
| 7c | "+ New course", start a lesson in it; a student of the first course opens the site | The student gets no new lesson; back in the first course its lessons are all there |
| 8 | One-tap poll; an anonymous comment | Opens on the phones; the comment has no name |
