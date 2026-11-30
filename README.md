# SmartClass: one website for the lesson (Intro2SE Ex2)

**Team:** Maor Kron (214790719), Noam Yaakov Ohayon (214793739) · Ariel University · Introduction to Software Engineering · Ex2 "Vibe Coding & Deep Designing"

**Live site:** https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/ (real: sign in with Google; or the button "try it without an account") · **Repository:** https://github.com/minion-dog/I2CS_Ex2-smart-class-demo

[![tests](https://github.com/minion-dog/I2CS_Ex2-smart-class-demo/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/minion-dog/I2CS_Ex2-smart-class-demo/actions/workflows/tests.yml) every push runs all the test suites (Firebase's rules on Google's emulator included); the report of each run is on its page.

**From requirement to test:** every requirement of the [SRS](docs/03_SRS.md) names the test that proves it (its
"Tested by" column, e.g. A-39 → the real store's story and the browser lesson), every promise of the
[testing strategy](docs/08_TESTING_STRATEGY.md#1-what-must-be-proven) names its suite, and every decision
([decisions](docs/11_DECISIONS.md)) says why, and what it costs.

<img src="docs/manual/14b-count-at-top.png" width="640" alt="The lecturer's page in a lesson: four numbers (joined, registered, in the photo, by hand), the line 'registered 44 · in the photo 43. They match', who is in the lesson, the attendance code"> <img src="docs/manual/13-student-done.png" width="200" alt="A student's phone: you are registered, you may close the site">

## The problem

In a normal lesson, in a school or a university:

- Checking who is in the room takes time. A code on the board is photographed and sent to friends at home.
- A shy student does not ask. The lecturer does not know that half the class is lost.
- A quick question to the class needs another tool and five minutes.
- A recorded lesson is long, and nobody tells the lecturer how the lesson went.
- A student hands in homework without knowing if it answers what was asked.

## What it does

One website. It opens from a link on any phone or computer; nothing is installed.

| # | For the lesson | In one sentence |
|---|---|---|
| 1 | **Attendance** (the main feature) | Three checkpoints for every student: he **joined** (opened the lesson on his phone), he **registered** with a code on the board that a photo cannot copy, and he **marked himself in the class photo**, which also counts the people. The lecturer sees the whole class: "joined 39/44 · registered 38/44 · in the photo 32". In the attendance sheet a click on a student's lesson changes it: "was there" or "was not there". |
| 2 | **Comments** | A student writes a short note during or after the lesson, with a name or without; he can fix or delete his own. In the lesson summary, "what the class asked, by the minute" puts each question, with its 👍, at its minute. |
| 3 | **A question for the class** | One tap on "Did you understand?"; it opens on every phone and closes by itself after two minutes. After the lesson every question keeps its results (who understood what), and the AI says in one sentence what to explain again. |
| 4 | **Recorded lesson** | Its own tab, in three steps: the recording's link for the students; the transcript, **made from the lesson's recording itself** (a video or audio file of a whole lesson: the browser takes out the sound, cuts it into five-minute pieces and the AI transcribes each one with its time), from the text file Zoom saves, or from recording on the page, or **straight from the recording's link** (a Google Drive file or a direct link to the file); then a short summary for the students and a one-screen report for the lecturer. The student finds every lesson's recording, summary and transcript on his home page. The AI's summary is a draft that the lecturer reads, fixes and publishes before the students see it. |
| 5 | **Homework review** | Every submission gets the AI's review: what is met and what is missing, compared with the class. It is kept for the student only, and his ID number, e-mail, phone and name are taken out of the work before the AI reads it (an idea of Maayan Cohen, a classmate). No grade. The lecturer can **change an assignment after it is published**: its deadline (the class is told it moved), files, and notes to the class. |

A lesson has two steps: a plain **join code** lets the class in from the start (questions, quizzes), and
**"Take attendance"**, when the lecturer chooses, takes the class photo and then shows the flickering code.
When a student is registered, **"You are registered" pops up** and takes him to **his home page**: his
attendance in every lesson, the lessons with their recordings and summaries, and the assignments.

The lecturer's **home page** has its own tab: **"Waiting for you"** (every request of the recent lessons and
assignments in one list; a request to be marked is answered right there), "New lesson", and **one feed of his
lessons**: a card per lesson with **notes that light up** when something waits there (a student asked to be
marked, new questions, new private notes), and the newest question itself on the card; with several courses, each course's card shows its waiting requests and new questions. The lecturer also keeps
the course's **links** (the Zoom recordings, the WhatsApp group, his e-mail, Moodle) and the **syllabus**, which
the students find on their course page. While a lesson is live, **projector mode** keeps private notes,
requests and names off the board. A student who
missed the code asks **"I was there – mark me"** with a note, and asks for **more time** on an assignment the
same way; a yes marks him by hand, or gives him his own deadline. A lecturer may teach **several courses**:
his home tab starts with **a card per course** (a live lesson, students, lessons, average attendance, open assignments),
and a card opens that course's page; a student in several courses lands on **"All my courses"**; one account
can switch between the lecturer's and the student's side.
After one "Turn on" on the home page, a lesson that starts or a request that waits also shows as a notification
of the phone or computer while the site is open behind other apps.

The rule of every screen: **one clear next step**. A lecturer starts a lesson with one button and adds a
student by his name. A student is done after one scan and may close the site, or read his course page.
A phone whose camera cannot be used is not a dead end: the page says how to allow the camera on that phone,
and offers **"ask the lecturer to mark me"** right there.

## Scope

Who uses it: a lecturer (or teacher) and the students of his courses, in a physical lesson.

| In (we build it) | Out (we do not build it) |
|---|---|
| A website for the lecturer and for the students; nothing is installed | An app to install (an Android app we started is in the branch `android-app`) |
| Attendance for students who are **in the room** | Attendance for students on Zoom |
| Counting the people in a class photo | Recognising who is who by the face; a kept collection of pictures of people (a class photo is deleted one week after its lesson) |
| The attendance table on the screen and as an Excel file | Connecting to Moodle, Zoom or the university's systems (the assignment's guideline) |
| A transcript, a summary and a report from a whole recorded lesson (its video or audio file, any length the browser can open), from Zoom's text file, or from recording on the page | Transcribing in the background after the page is closed (the page must stay open while the pieces are transcribed) |
| A homework review for the **student**, on every submission and kept for him, with no grade, compared with the class; personal details taken out before the AI | A grade from the computer; a grading table (rubric); a batch check of a whole class's repositories for the checker |
| A link to each lesson's recording | Keeping video or audio files (the free plan has no file storage) |
| Several courses for a lecturer (a course bar); Hebrew with an English switch; free services only | Groups inside a course; anything that costs money; notices sent to the phone (an open page updates by itself) |

What success means, the steps on the way and the risks: [Scope of Work](docs/02_SOW.md).

## Try it in two minutes

Since 29 Nov 2026 the live site is **the real system**: everyone signs in with the Google account of
his phone, and one class is shared by every phone; its sign-in page has only that button. To look around
**without an account**, open **[the site without an account](https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/index.html?demo=1)**: the same pages,
with sample students, a sample photo and a sample lesson, and its data kept in your browser only.

| You want to see | Do |
|---|---|
| The real system | "Sign in with Google". An account is a lecturer when its e-mail is on the lecturers list (a lecturer adds it on the site: Class list → Lecturers); a student when it is on the class list. [Setup guide](docs/SETUP_HE.md), part 3 |
| The lecturer's side, alone (without an account) | "Enter as the lecturer" → "Start lesson" → "Sample students" → "A sample photo" → "Save and show to students" → "Did you understand?" |
| The student's side, alone | Choose a name → "Sign in" → "New practice lesson (no scanning)" → tap yourself in the photo |
| Both together | Two windows of the same browser. In the student's window: "Register for the open lesson with no scan" |
| Something else, from the beginning | "Remove the sample students" in the lesson, or "Start over" at the top of every page |
| Real phones that scan a real screen | The local server: double-click `Start LAN Server.bat` (needs Python 3). Steps: [setup guide](docs/SETUP_HE.md), part 2 |
| Your own copy of the real course (your Firebase project, AI) | [Setup guide](docs/SETUP_HE.md), part 3 |

A guided tour with 41 pictures: the [teacher's manual](docs/MANUAL_HE.md) (Hebrew).

<img src="docs/qr/smartclass-site-qr.png" alt="QR code to the SmartClass site" width="160">

## The idea: a code that a photo cannot copy

Every square of our code shows a random colour, 30 times a second. A **dark** square of the QR keeps
its colour for 8 steps; a **light** square changes every step. So **every single picture is random
dots, and every average of pictures is plain grey**: a photo, also a night-mode photo that joins
several pictures, shows nothing. Our scanner films for about a second and measures **how much each
point changes**: that map of changes is the QR. Only someone **in the room** can film it live, so a
scan means "in class"; no location is needed. The code itself is replaced every 5 seconds.

Around the code is a **still black frame** (Maor's idea, [decision 54](docs/11_DECISIONS.md)). It carries
nothing, but it shows the phone at once where the code is: the scanner finds it in every picture,
straightens the square inside it, and reads only there, so a hand that moves or turns no longer smears
the code.

| Measured | Result |
|---|---|
| One photo; a joined photo of 3 to 90 pictures; a burst of 3 | never readable |
| Standard QR readers on 150 live pictures | 0 of 150 |
| Our scanner, steady or shaking | reads in under 2 s |
| From far (a simulated 720p camera, with zoom) | readable at 10% of the picture's height |
| Through a Zoom call (a real test) | not readable |

In the presentation the class sees it: one frame of the board and ten frames joined like a long exposure,
made by the site from its own code, and a normal QR reader (dark-on-light and light-on-dark) finds no code in either
([decision 60](docs/11_DECISIONS.md); the same test runs on every push, TC-QR-19). Since 30 Nov it is slide 2, not a
button on the board: the board shows the code and what to do, nothing else. A registered student sees one line of
what was checked: his Google account, the live code, one phone per student.

<img src="docs/slides/photo-test-codes.png" width="520" alt="One photo of the code and ten photos joined: a normal QR reader found no code in either"> <img src="docs/manual/07a-registered-popup.png" width="170" alt="A student's phone: the 'You are registered' pop-up, with the lesson and the time">

## Documents (the Ex2 list)

| # | Task | Document |
|---|---|---|
| 1 | Repository, problem and scope | this page |
| 3 | Technical tools report (tested in real life) | [docs/01_TOOLS_REPORT.md](docs/01_TOOLS_REPORT.md) |
| 4 | Scope of Work | [docs/02_SOW.md](docs/02_SOW.md) |
| 5 | Software Requirements (SRS) | [docs/03_SRS.md](docs/03_SRS.md) |
| 6 | Use cases | [docs/04_USE_CASES.md](docs/04_USE_CASES.md) |
| 7 | Software components | [docs/05_COMPONENTS.md](docs/05_COMPONENTS.md) |
| 8 | Class diagrams and sequence diagrams | [docs/06_CLASS_DIAGRAMS.md](docs/06_CLASS_DIAGRAMS.md), [docs/07_SEQUENCE_DIAGRAMS.md](docs/07_SEQUENCE_DIAGRAMS.md) |
| 9 | Testing strategy | [docs/08_TESTING_STRATEGY.md](docs/08_TESTING_STRATEGY.md) |
| 10 | The web application | `web/` (the live link above), `server/`, `worker/` |
| 11 | Demo in class | [docs/10_DEMO_SCRIPT.md](docs/10_DEMO_SCRIPT.md); the five slides: [page](https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/docs/slides/), [PDF](docs/slides/SmartClass_slides.pdf) |
| 12 | Conclusion | [docs/09_CONCLUSION.md](docs/09_CONCLUSION.md) |
| | **Traceability:** every need of the sheet to its requirements, decisions, code, tests and minute of the demo | [docs/12_TRACEABILITY.md](docs/12_TRACEABILITY.md) |
| | Decision log: what we decided, why, and what it costs | [docs/11_DECISIONS.md](docs/11_DECISIONS.md) |
| | Teacher's manual, with pictures (Hebrew) | [docs/MANUAL_HE.md](docs/MANUAL_HE.md) |
| | Setup guide (Hebrew) | [docs/SETUP_HE.md](docs/SETUP_HE.md) |
| | Terms of use and privacy (what is kept, who sees it, no tracking cookies) | [web/terms.html](web/terms.html), linked under the sign-in button |
| | What the AI assistant did and how we checked it | [docs/AI_USAGE.md](docs/AI_USAGE.md) |
| | The look of the screens | [docs/DESIGN.md](docs/DESIGN.md) |
| | An outside review of the UX (30 Nov): 51 points, and what we did with each | [docs/UX_REVIEW.md](docs/UX_REVIEW.md) |

## How it is built

```
 lecturer page ──┐                        ┌── student page (phone)
                 ├──► pages (js/ui)  ◄────┤
                 │         │
                 │    logic (js/core): the code, the class photo, the sheet, polls, transcript numbers,
                 │         │           homework rules, courses, requests; no screen, no network
                 │         ▼
                 └──► one data interface, seen through one course ──► Firebase + rules  |  local server  |  demo

 AI (Google Gemini, free tier) ◄── AI Worker: holds the key; no browser ever sees it
```

- **Pages, logic and data are separate.** The logic is tested with no browser. The same pages run on
  three stores, so we tested on real phones before the cloud database existed.
- **No server of our own in the real course.** On the free plan [`firestore.rules`](firestore.rules)
  is the server: a student registers only himself, once, with a code that is at most 10 seconds old.
- **A person decides.** The computer counts and shows a mismatch; the lecturer decides what to do.
- **A scan needs a live connection.** Comments, answers and submissions written with no internet
  are kept on the phone and sent later; a scan is not, and the student is told at once.

More: [components](docs/05_COMPONENTS.md), [decisions](docs/11_DECISIONS.md).

## Tests

| Suite | Command | Result (30 Nov 2026) |
|---|---|---|
| Logic, with a simulated phone camera and photo attacks | `npm test` | 181 of 181 |
| Rules of the local server, with 40 automatic students at once | `cd server && python -m unittest` | 26 of 26 |
| **The real store and Firebase's rules:** a whole lesson with ten Google accounts, and every cheat straight against the database (since 30 Nov also requests with a note, a second course, who joined a lesson, and editing a comment), on Google's own Firestore emulator (GitHub runs it on every push) | `npm run test:rules` (here without the emulator: `npm run test:real`, 169 checks) | 308 checks on GitHub |
| Automatic lessons in a real browser (a lecturer and students; the join code and who joined, "Take attendance", the camera is a moving picture of the board; a lesson's video transcribed in pieces; the real sign-in page) | `npm run test:browser` | 109 of 109 checks |
| One day with two lessons on separate devices and the real local server | `npm run test:devices` | 19 of 19 checks |
| **The live site's real mode on four devices** (Google's sign-in and database replaced by stand-ins): sign-in, a request to join, a scan, one phone one student, the lesson's end | `npm run test:real-browser` | 19 of 19 checks |
| **The class photo pop-up, the student's home page, the AI's review** (no ID, e-mail or phone reaches the AI), **requests with a note, more time, several courses, a notification, the home tab, the summary tab, the sheet** | `npm run test:course` | 88 of 88 checks |
| Phone-size screens: every control that is shown can be reached | `npm run test:reach` | 33 of 33 checks |
| An update: a browser that holds the old version gets the new one | `npm run test:update` | 4 of 4 checks |
| Planted bugs: a test must catch each | `python tools/planted_bugs.py` | 38 of 38 caught |
| Accessibility: 22 screens in the light and the dark look, WCAG 2.2 A and AA rules (axe-core) | `node tools/a11y_check.cjs` | 44 screens, 0 violations |

**One command runs them and keeps a short report:** `npm run report` (add `-- --all` for the planted bugs).
It measures the time of each suite, names the tests that failed, and adds a row to
[docs/test-reports](docs/test-reports/README.md), so every run can be compared with the runs before it.
GitHub runs the same command on every push ([the workflow](.github/workflows/tests.yml)).

The browser suites need Playwright once: `npm i --no-save playwright && npx playwright install chromium`.
What each promise is proven by: [testing strategy](docs/08_TESTING_STRATEGY.md).

## Repository map

```
web/        the website (plain HTML, CSS, JavaScript)
            js/core  logic      js/data  the three stores      js/ui  pages      js/ai  the AI door
            test     logic tests, browser tests                demo   the sample class photo
server/     the local class server (Python standard library) and its tests
worker/     the AI Worker (Cloudflare): keeps the AI key away from every browser
tools/      test_report.cjs (runs every suite, keeps the report), planted_bugs.py,
            manual_screenshots.cjs (makes the pictures of the manual),
            flicker_measure.mjs (in which colours the board can flicker),
            scan_speed.cjs (how long a slow phone needs to read the code), make_qr.cjs
docs/       the documents above; docs/manual holds the manual's pictures, docs/test-reports the test reports,
            docs/slides the five slides of the demo, docs/qr the two plain QR pictures
.github/    the workflow that runs the tests on every push
firestore.rules, firebase.json
Start Demo.bat, Start LAN Server.bat, Setup AI Worker.bat   (double-click, Windows)
```

Branches: `main` is the work. `android-app` holds an Android app we started and left out
(the assignment asks for a web application).

## Limits

- **The real system is new (29 Nov).** It runs on Firebase with Google sign-in. Firebase's rules run on
  Google's emulator on every push (308 checks); a full class of real phones on it was not tried yet.
  After every change of `firestore.rules` they must be published by hand in the Firebase console (the
  rules of 30 Nov evening were published at 18:04, 19:06 and, for the course's links and syllabus, 21:50 that
  day, each checked against the file on GitHub). Since 30 Nov (afternoon) the AI runs through our
  Cloudflare Worker, which holds the Gemini key as a secret ([setup guide](docs/SETUP_HE.md), part 3): it
  refuses a request with no sign-in (401) and answered a signed-in lecturer from the live site (200, about
  8 seconds). That evening Google answered "high demand" to every request, so the Worker now asks other
  Gemini models when one is busy or silent, and Groq last (decision 90): on the live site a lesson summary
  came back in 23 s and a recording's text in 4.5 s from gemini-3.5-flash-lite.
- **A long recording is transcribed while the page is open.** The browser opens the video's sound (about 1 GB of
  memory for two hours) and sends one five-minute piece at a time (15-30 s each); closing the page stops it, and
  what was done is kept. A file the browser cannot open needs its sound saved alone (Zoom's "audio only" .m4a).
- **"Joined" is not proof of being in the room.** A student can open the lesson from home; the attendance code
  and the class photo are the proof, and the list shows who joined and did not register.
- **Projector mode is the lecturer's switch.** It is on by default during a live lesson; a lecturer who turns
  it off on the computer that is on the board shows the private notes to the class.
- **Courses share one site.** All lecturers of the site see all its courses, and the rules know who is a
  student of the site, not of a course (a student who knows another course's lesson id can read it).
- **The class list must hold the e-mail of the phone's Google account.** A student whose Moodle e-mail is
  another one presses "Ask to join the class", and the lecturer adds him with one press (or adds him by hand
  in the lesson: "A new student?").
- **One phone, one student is a light lock.** Clearing the browser's data or a private window gives a
  phone a new number. The class photo is the stronger check.
- **A student in the room can still help a friend** by showing him the code live on a video call
  that keeps the flicker. The friend then has no box to mark in the class photo, and the lecturer
  sees "registered 38 · in the photo 37".
- **The count of people is not exact.** Faces that look down are missed; the lecturer taps to add them.
  A difference of up to 3% is not a mismatch.
- **The flicker is not pleasant to look at.** It is on the board for the attendance minute only, and the
  lecturer can switch to a gentler one: black squares on a dark grey ground. The screen sends 3% of white's light,
  and the step is 6.5% of white, under the 10% of a flash by WCAG 2.3.1 ([decisions 55 and 56](docs/11_DECISIONS.md)). If
  few students register with it, a button under the code brings the strong code back (decision 57). Before it
  we tried grey on white (real phones did not read it: an over-exposed screen turns grey white), yellow on pale
  yellow and blue on a softer blue (decisions 51 and 53): on Maor's phone the two colours looked like one, because a
  phone's camera smooths small differences of colour; brightness is what it sees best. The scanner still reads
  them. Black stays the default until real phones in a real class read the gentle code.
- **One course, one lecturer.** The checker's batch check of a whole class's repositories is not built.
- **The AI's new requests** (28 Nov) were tested with faked answers; on the real AI only short ones were run (a summary and a recording, 30 Nov), not whole lessons.
