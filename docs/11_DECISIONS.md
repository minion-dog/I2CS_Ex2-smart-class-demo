# Decision log: SmartClass

Every decision that shaped the design: when, what, why, and what it costs us.
"Lecture" means a lecture of this course (date in brackets). Dates are 2026.

## 1. Decisions that stand

| # | Date | We decided | Why | What it costs |
|---|---|---|---|---|
| 1 | 8 Nov | A website. Nothing is installed. Plain HTML, CSS, JavaScript. | The assignment asks for "a simple smartphone app (web-based)". No framework to learn or to explain. | No notifications when the site is closed. |
| 2 | 8 Nov | A student is the Google account of his phone; the e-mail must be on the class list. | Lecture (28 Oct): not by device (people have several), not by a typed ID (one student can type 17). | A student whose Moodle e-mail is wrong needs the lecturer once (use case 6). |
| 3 | 28 Nov | Nobody types a password into the site, also not the lecturer. | A typed password can be given to a friend; the phone's own account cannot, without the unlocked phone. | The lecturer's account is marked as lecturer once, by hand, in the database. |
| 4 | 9 Nov | The code on the board **flickers**, so a photo of it shows nothing. | Our own test: a photo of a normal changing code, sent on at once, still registered. | The student scans inside the site, not with the phone's camera app. The flicker is not pleasant to look at, so it is on the board only for the attendance minute. |
| 5 | 9 Nov | Attendance is for students **in the room** only. No Zoom, no location. | Our test: the code cannot be read through Zoom; a number for Zoom students can be forwarded; location proves nothing indoors and asks for a permission. Lecture (11 Nov): Zoom students are out. | A student on Zoom is absent unless the lecturer adds him by hand. |
| 6 | 25 Nov | The code changes every 5 seconds; the current one and the one before it are accepted. | Our test: we filmed the code and sent the clip; it was dead on arrival. | A slow phone connection (over 10 seconds) must scan again. |
| 7 | 28 Nov | A scan needs a live connection. It never waits on the phone to be sent later. | Follows from 6. Found while writing use case 1: the phone said "registered, will be sent later" and the server refused it later. | With no internet: the student asks the lecturer (use case 5). |
| 8 | 25 Nov | The class photo is used to **count people**. No recognition of who is who. | Lecture (15 Nov): counting is easy; recognising faces is hard, annoying and against the rules. | The count does not say who is missing. Decision 9 covers that. |
| 9 | 25 Nov, kept 28 Nov | The **challenge runs in every lesson**: each registered student marks himself in the photo. | The lecturer's design (11 Nov) opens the challenge only on a mismatch. We keep it always: it is one tap, it runs while the lecturer teaches, and the lecturer does not have to start anything. A student who registered and left has no box to mark. | One more tap for every student in every lesson. |
| 10 | 28 Nov | The class photo is kept **one week** after the lesson and is then **deleted by itself**. Only four numbers stay. No picture is ever exported. The lecturer can delete it earlier. | Lecture (8 Nov): "I do not want to keep a collection of people's pictures"; (15 Nov): a database of faces is not allowed. A photo with a name on every box, kept all semester, is exactly that. One week is for appeals: a student who registered and could not mark himself in time, or who says "I was there", and the lecturer needs the photo to decide. | For one week the photo of a lesson exists. There is no server code on the free plan, so the lecturer's page does the deleting when it is opened. |
| 11 | 28 Nov | A mismatch is a difference of more than 3%. | Lecture (8 Nov): a count that is off by three per cent is fine. 50 against 51 must not raise a flag. | In a class under 17 students every difference is a mismatch. |
| 12 | 28 Nov | The computer flags; **a person decides**. | Lecture (11 Nov): the lecturer decides what to do with a mismatch, a box that two students want, a student with no box. | The lecturer has a little work in a lesson with a mismatch. |
| 13 | 25 Nov | A poll and a quiz are one feature: the correct answer and the time are optional. | The assignment asks for simple polls; one feature is less to explain than two. | The poll card has a few more buttons than a poll alone needs. |
| 14 | 28 Nov | Three ready questions start a poll with one tap; a poll closes by itself after 2 minutes. | Lecture (1 Nov): the lecturer starts a poll in seconds and it closes after about two minutes. | |
| 15 | 28 Nov | The lecturer can ask for comments only after the lesson, and gets them as Excel. | Lecture (11 Nov): maybe he does not want phones during the lesson; he reads the comments from a table. | The switch is a rule of the page, not of the database. |
| 16 | 28 Nov | A recorded lesson comes in as the **text file that Zoom saves**, not as a video. | Lecture (1 Nov): recorded lessons have a text transcript; summarise that. A text file is small, free and exact. | A lesson with no transcript needs a recording and the AI (slower). |
| 17 | 28 Nov | One file in, **two things out**: a summary for the students and a report for the lecturer. | Lectures (1 Nov, 11 Nov): first a summary; then "feature 4 is for the lecturer, to improve the lecturer", a short report, not 70 pages. | |
| 18 | 28 Nov | Pace and filler words are **counted with no AI**, with fixed limits. | The same file always gives the same numbers; they work with no AI; they can be tested. Checked on nine real lessons. | A fixed list of filler words; a word that is sometimes a real word was left out of it. |
| 19 | 28 Nov | No speaker's name is stored in a transcript. | A transcript names every student who spoke. The summary does not need names. | |
| 20 | 28 Nov | The homework check is the **student's** tool, before submitting. The lecturer only gives a PDF and a date. | Lecture (28 Oct, 1 Nov): a self-check before submitting, cheap, with no person in the loop; "so the grade does not surprise you". This is how an assignment is really given. | The checker's batch check of a list of repositories (lecture 11 Nov) is **not built**. See section 2. |
| 21 | 28 Nov | No grading table (rubric). The requirements are read from the assignment's own PDF. | Lecture (1 Nov): no lecturer has the energy to write a rubric. | A PDF that is a scanned picture has no text; the check then goes by the title. |
| 22 | 28 Nov | The class is compared through **one anonymous sentence** per student. | The assignment asks for a comparison with other students. A student must never see another student's work or name. | With fewer than two other sentences the comparison says it is limited. |
| 23 | 28 Nov | 5 checks per student per assignment per day, counted where the student cannot change it. | The AI is free but limited; five is enough to fix and check again. | |
| 24 | 28 Nov | The check never gives a grade and is never shown to the lecturer. | Lecture (28 Oct): not "do I get 87 or 88". A private check is used honestly. | The lecturer cannot see who checked. |
| 25 | 25 Nov | The AI is Google Gemini, free tier. The key is never typed by the lecturer, never in a student's browser, never on GitHub. | A lecturer should not need to know what a key is. A key in a public page can be read by anyone. | The full system needs our small AI Worker to be switched on. |
| 26 | 8 Nov | The database is Firebase's free plan, and its rules are the server. | No cost, no server to run. Lecture (8 Nov, 18 Nov): Firebase is a fine choice; "whatever works". | Every check must be written as a rule. |
| 27 | 9 Nov | The same pages also run on a small local server and in a demo mode. | We could test on real phones before the database existed, and a room with no internet has a plan B. | Three stores to keep the same. One interface keeps the pages unchanged. |
| 28 | 28 Nov | The Android app we started is out of the main line (branch `android-app`). | The assignment asks for a web app. The app doubled the code and added no requirement. Lecture (1 Nov): do not make code that is very, very big. | |
| 29 | 8 Nov | Hebrew first, with an English switch. | Our class speaks Hebrew. | |
| 30 | 29 Nov | **Registered means done.** After the scan the student may close the site. The class photo opens only while he still has to mark himself, and closes after every action. A request for a box does not hold him. | Our own test on a phone: after registering, the page kept the class photo open, a request for a box waited for an answer that did not come, and it was not clear whether one may leave. The registration is final at the scan; the rest can wait a week (decision 10). | A student may forget to mark himself. The lecturer sees "Not marked in photo" next to his name. |
| 31 | 29 Nov | The lecturer adds a student by hand from a **list of names**, with one tap. No e-mail is typed. It works after the lesson too. | Our test: marking by hand asked for the student's Moodle e-mail. A lecturer knows a name, not an e-mail. | In a very large class the list is long; a typed part of a name shortens it. |
| 32 | 29 Nov | **One lesson is open at a time.** Starting a lesson ends the one before it. A page that finds a lesson open for more than 20 minutes asks "the same lesson?". After 6 hours a lesson closes by itself. | Our test: a lesson that nobody ended stayed open, and a student of the morning lesson could not register in the afternoon ("already registered"). | A meeting longer than 6 hours must be started again. |
| 33 | 29 Nov | Every button has words. An action that cannot be taken back asks first (end the lesson, remove a registration, delete the photo). The lecturer's page follows the order of a lesson. | The system is for lecturers who are not used to phones. A button with only "✕" or "→" was read in two ways; the class photo was at the bottom of the page. | A few more presses on "OK". |
| 34 | 29 Nov | The demo works for **one person on one device**: a sample class registers, a sample photo, sample answers to a question; a practice lesson for a student; in a second window of the same browser one press registers. | The public demo keeps its data in each browser, so a phone cannot join a lesson that is open on a computer. A checker who opens the site alone saw empty pages. | Demo-only code in the demo store. The real stores do not have it: there a registration needs the code from the board. |
| 35 | 29 Nov | **One command runs every test suite and keeps a short report** (`npm run report`, kept in [docs/test-reports](test-reports/README.md)). GitHub runs it on every push. | The lecturer asked for it (28 Oct, 4 Nov): the tests run on every commit, the run time is measured, the report is short, old reports are kept and compared. We had five separate commands and wrote the results by hand. | The two browser suites add about two minutes to a run. A run on a PC needs Playwright for them; without it the report says which suites did not run. |

## 2. Asked for and not built

| What | Where it was asked | Why not |
|---|---|---|
| A batch check for the checker: a list of repository links in, a report per repository out | Lecture 11 Nov; the assignment says "students & teachers" | We chose one clear use: the student before submitting (decision 20). The same check could be run over a list later; it is not in this work. |
| Attendance of Zoom students | Lecture 4 Nov mentions it; lectures 28 Oct and 11 Nov put it out of scope | Decision 5. |
| Lecture and tutorial groups, several courses | Lecture 1 Nov | One course keeps the first version simple. The lesson's title says "lecture" or "tutorial". |
| Blurred faces in the shown photo | Lecture 1 Nov, optional | The photo is shown only to the students of that lesson and is deleted a week after it (decision 10). |

## 3. What we tried and changed

| Date | We had | We changed to | Because |
|---|---|---|---|
| 9 Nov | A code where each square is wrong 3 times out of 10 | The flickering code (decision 4) | A phone's night mode joined several pictures and read the code. |
| 9 Nov | Location within 1 km = in class | No location | It added a permission and proved nothing. |
| 9 Nov | Four digits under the code for Zoom students | Nothing for Zoom | Digits can be sent by WhatsApp. |
| 15 Nov | A code of 41×41 squares | 25×25 squares (capital letters and digits only) | From the back of the room the squares were too small. |
| 25 Nov | A separate AI service (Groq) and a key field in the settings | Gemini with a built-in private key | One service for text and speech; no key to type. |
| 25 Nov | Counting bodies with a general object finder | Finding people by their faces, in the browser | Bodies in rows hide each other; a student cannot find himself in a body box. |
| 25 Nov | The code changed every 30 seconds | Every 5 seconds | Sign-in is fast now; 30 seconds was time to send a film of it. |
| 28 Nov | The lecturer pressed "review all" and got an AI review of every submission | The student checks his own work (decision 20) | This is not how an assignment is given, and the lecturer described a self-check. |
| 28 Nov | The class photo stayed with the lesson and was in the ZIP | Never in the ZIP; deleted (decision 10) | A stored collection of people's pictures. |
| 28 Nov | The class photo was deleted the moment the lesson ended | Kept one week for appeals, then deleted (decision 10) | An appeal after the lesson had nothing to look at, and a student who could not mark himself in time had no second chance. |
| 28 Nov | A scan with no internet waited on the phone | Refused at once with a clear message (decision 7) | It was refused later anyway, and the student did not know. |
| 28 Nov | An Android app next to the website | Website only (decision 28) | Too much code for no requirement. |
| 29 Nov | After registering, the student stayed inside the class photo | One status line; the photo closes by itself (decision 30) | On a phone it was not clear that he was registered and could leave. |
| 29 Nov | "Mark by hand" needed the student's e-mail | A list of names, one tap (decision 31) | A lecturer does not know e-mails. |
| 29 Nov | Two lessons could be open together, and a forgotten lesson stayed open | One open lesson (decision 32) | The second lesson of the day could not be registered for. |
| 29 Nov | "QR to projector" showed a code 210 px wide | The code fills the screen, and a test measures it | A style rule of the new design capped its size. We found it when we made the pictures of the manual. |
| 29 Nov | A name on every box of the lecturer's photo | Colours with a legend; names after zooming in | 40 names covered the faces and each other. |
| 29 Nov | A question that ended stayed on the phone, full screen, until "✕" was pressed | It closes by itself after 8 seconds; a student who comes later does not get it | Decision 30: nothing holds the student. |
| 29 Nov | "Registered 38 · in the photo 32" was written in normal letters inside the photo card | The same line also stands large at the top of the lecturer's page | It is the answer of the whole attendance check. On the projector nobody scrolls down to it. |
