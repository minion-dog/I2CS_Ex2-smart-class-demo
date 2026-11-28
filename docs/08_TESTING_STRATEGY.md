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
| 6 | No picture of a person is kept after the lesson or leaves the system. | TC-FACE-11; TC-SRV-22; TC-ZIP-2; browser test |
| 7 | The numbers of a lesson (pace, filler words) are right and the same every time. | TC-TRN-1 … 9; nine real lessons |
| 8 | The homework check is private, anonymous towards classmates, limited to 5 a day, and never a grade. | TC-AI-5, 6; TC-HW-5, 6; TC-SRV-19; TC-WRK-5, 6; browser test |
| 9 | The AI key never reaches a student's browser or the repository. | TC-WRK-1 … 7; TC-SRV-11; TC-SW-2; a key scan before every commit |

## 2. The levels

| Level | What runs | How to run | Size |
|---|---|---|---|
| **Logic** | The pure functions of `web/js/core`, the prompts, the AI Worker. No browser, no network, no packages. | `npm test` | 91 tests, under 20 s |
| **Camera simulation** | Inside the logic tests: the code is "filmed" by a simulated phone at 30 pictures a second, with sensor noise, a shaking hand and a small far code. Attacks: one photo, joined photos (3 to 90), a burst of 3, a frozen picture. | `npm test` | 12 of the 91 |
| **Rules** | The local server's rules, one action at a time: who may do what, and what each user is sent. The same checks as `firestore.rules`. | `python -m unittest server/test_server.py` | 22 tests, about 1 s |
| **Automatic class** | 40 automatic students over real HTTP, all at once: sign in, register, mark themselves in the photo, comment, vote. Checks that everything is right and how long it took. | part of the rules tests (TC-SRV-23) | 240 requests in about 0.5 s |
| **Automatic lesson in a browser** | A lecturer and students in a real browser go through a whole lesson on the real pages: attendance, photo, challenge, end of lesson, sheet and Excel, comment, poll, recorded lesson, homework. The phone's camera is replaced by a moving picture of the board. | `npm run test:browser` (needs Playwright once) | 35 checks, about 40 s |
| **Planted bugs** | Eight bugs are planted one at a time in a copy of the project; a test must catch each. | `python tools/planted_bugs.py` | 8 of 8 caught |
| **Real phones** | The lecturer's computer and board, several phones, front and back rows. | By hand, checklist in section 6 | |
| **Real AI** | The real service with our private key, through our own pages. | By hand | |

Before every commit we run the first two commands. Each prints a short report (tests, pass, fail).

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

## 4. Bugs that the tests found

| Test | What it found | Fix |
|---|---|---|
| TC-SRV-23 (40 students) | The 6th phone that connected in the same moment was refused: the server let only 5 connections wait. | A waiting line of 128. |
| Browser lesson | A student's page left open since last week stayed on the old lesson, so a comment went to the wrong lesson. | The page moves to the lesson that just opened. |
| Use case 1, then the browser lesson | A scan with no internet said "registered, will be sent later" and was refused later. | A scan needs a live connection; the student is told at once. |
| Nine real lessons | Every real recording has one microphone and one name, so the tip "long time with no other speaker" was given for every lesson. | Speaker numbers only when two speakers are named. |
| Real phone, 9 Nov | A phone's night mode joined several pictures and read our first code. | The code was redesigned: every joined picture is grey (TC-QR-3, 4). |
| Reading the texts file | One text key was written twice, so a table title showed the wrong word. | TC-I18N-1 now fails when a key is written twice. |

## 5. Planted bugs

`python tools/planted_bugs.py` plants each bug in a copy and runs the tests (28 November 2026):

| Planted bug | Caught by |
|---|---|
| An old code is accepted for ever | TC-PL-4 |
| A second registration is allowed | TC-SRV-2, 8, 23 |
| A mismatch is noticed only above 30% | TC-FACE-8, TC-SH-5 |
| The speaker's real name is stored | TC-TRN-7 |
| The dark squares of the code keep one colour (a photo could read it) | TC-QR-3, 4, 9, 11 |
| Ending a lesson keeps the photo | TC-SRV-22 |
| A late submission counts as on time | TC-HW-2, TC-ZIP-2 |
| A student may read the lecturer's report | TC-SRV-21 |

## 6. Tests by class

The list of every module with its test numbers is in [06_CLASS_DIAGRAMS.md](06_CLASS_DIAGRAMS.md), section 4.
What the tests of the main classes show:

| Class or module | What its tests show |
|---|---|
| `FlickerSchedule` | A clean drawing of the code reads; one picture is random; joined pictures are grey. |
| `ChangeMap`, `ScanEngine` | A film of the code reads within 2 s, also shaking; a frozen picture gives nothing; a small far code is found and read after zoom. |
| `payload.js` | The text of the code; random tokens; current and previous accepted, older refused. |
| `faces.js` | Joining boxes of two finders; a tap hits the nearest box; one student per box; registered against counted with 3%; what is kept at the end. |
| `sheet.js`, `xlsx.js` | A row per student, a column per lesson, the check rows; the Excel file opens and keeps Hebrew. |
| `quiz.js` | 2 to 6 answers; a poll has no correct answer; closes after two minutes; points; bars. |
| `transcript.js` | Zoom, Meet and Teams files; who spoke; pace and filler words; tips from fixed limits; no names in the stored text. |
| `assignments.js` | Deadline with a time; late by how much; 5 checks a day; reading the AI's answer safely. |
| `prompts.js` | What is sent to the AI: the assignment's text, anonymous classmates, no grade; work is data, not orders. |
| `FakeStore`, `LanStore` + `server.py` | Every rule: once, only mine, hidden codes, hidden answers, lecturer-only report, photo deleted at the end. |
| `FirebaseStore` + `firestore.rules` | The same rules written for Firebase. Not run automatically: see section 8. |
| `worker/src/index.js` | The lecturer may ask anything; a student only a homework check, 5 a day; other sites and visitors are refused. |

## 7. Results (28 November 2026)

| Suite | Result |
|---|---|
| Logic and camera simulation (`npm test`) | 91 of 91 |
| Rules and the automatic class (`unittest`) | 22 of 22 |
| Automatic lesson in a browser | 35 of 35 checks |
| Planted bugs | 8 of 8 caught |
| Hebrew and English texts | the same 385 keys in both |

Measured:

| What | Result | Where |
|---|---|---|
| The scanner reads a filmed code | under 2 s; 3 s from far with zoom | camera simulation |
| The smallest code that is read | 10% of the picture's height | camera simulation |
| A photo, joined photos, a burst | never read | camera simulation |
| Standard code readers on 150 live pictures | 0 of 150 | checked while designing, with two well-known open readers |
| 40 students, 240 requests | about 0.5 s | TC-SRV-23 |
| Counting 43 people in a photo, in the browser | 2.7 s | the published site, 25 Nov |
| The numbers of a 76 to 94 minute lesson | 3 to 15 ms | nine real lessons |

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
- **Firebase's own rules.** They are the same checks as the local server's (tested), written in Firebase's language. They were not run automatically, and the copy that is published in the Firebase project is older than the one in this repository.
- **A full class of real phones on Firebase.** Tested so far: the demo mode, the local server, the automatic class.

**Checklist before the demo (real devices):**

| # | Do | Expect |
|---|---|---|
| 1 | With the real AI: upload the sample transcript, press both buttons; run one homework check | A summary, a report, a check; note the seconds |
| 2 | Open the site on 3 different phones | Loads, Hebrew, sign-in works |
| 3 | Start a lesson, "QR to projector", scan from the front row | Registered within 2 s |
| 4 | Scan from the last row with + | Registered within 5 s |
| 5 | Photograph the code with the normal camera, send it, scan the photo | Not registered |
| 6 | Take the class photo, fix one box, save; mark yourself on a phone | "Registered N · in the photo M"; "marked themselves" grows |
| 7 | End the lesson; open the sheet; download the Excel | The photo is gone; the check rows show; the file opens |
| 8 | One-tap poll; an anonymous comment | Opens on the phones; the comment has no name |
