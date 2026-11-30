# Demo in class: 5 minutes

Rule of the demo: **show first, talk while it runs.** One of us operates the computer, the other explains
what the class is seeing. Five slides only; the rest is the live system.
The presentation is on 15 Dec 2026 (moved from 8 Dec).

## 1. Before the lesson

| When | Do |
|---|---|
| The day before | Run the whole script once on the real system with two phones. Time it. |
| The day before | Record the screen of that run: this is the backup video. |
| The day before | Prepare: a lesson called "backup" that already has a summary and a report; the assignment (PDF + date) already published; a 3-minute Zoom recording of us talking, with its transcript file on the desktop. |
| 10 minutes before | Open the site on the classroom computer, signed in as the lecturer. Open the lecturer page on a phone too (for the photo). |
| 10 minutes before | Five classmates open the site on their phones and sign in (slide 1 has the QR). |
| 10 minutes before | Check the board: brightness full, the code readable from the last row with +. |

## 2. The five minutes

| Time | On the screen | What we say while it runs |
|---|---|---|
| 0:00 | **Slide 1:** the name, one line, a QR to the site | "SmartClass is one site for the lesson. We start a lesson now, with you." |
| 0:15 | "Start lesson": the lesson's **join code** on the board. The volunteers open it with their phones' own cameras: they are in the lesson, not registered yet. A volunteer writes "I did not understand anything", anonymous: it appears on the board. One tap on "Did you understand?": buttons on the phones, bars on the board. | "A lesson has two steps. First the class joins, for questions and quizzes, with a plain QR any camera opens. The question is for the student who will not raise a hand; the poll is one tap and closes by itself." |
| 1:05 | "Take attendance": step 1, the class photo. On the phone: "Take a photo now" → the boxes → "Save and show to students". | "We count people; we do not recognise faces. The lecturer takes attendance when he chooses, usually at the end: whoever left early is not in the photo and never sees the code." |
| 1:30 | The flickering **attendance code**; "Big code for the projector", right under it. The volunteers scan: "You are registered" pops up on each phone, and its button takes them home. "Registered 5 · in the photo 5. They match." stands large on the board. "Back", "Close attendance". | "The code flickers thirty times a second. Every single picture of it is random dots; our scanner reads only what changes between many live pictures." |
| 2:00 | **Slide 2:** "A photo of the code registers nobody": one photo and ten joined, and a normal QR reader finds no code in either. | "So a photo sent to a friend at home shows nothing, and every registration is a student's own Google account, the live code, and one phone per student." |
| 2:15 | On their home pages: "The class photo is waiting for you" → they tap themselves. One volunteer, who "came after the code", opens the lesson's card: "I was there – ask to be marked", with a note. On the lecturer's "Home" tab, "Waiting for you" has it (and the lesson's card lights up "🙋 Attendance requests: 1") → "Approve", right there. | "Each student marks himself, one tap. A student who missed the code asks with a note instead of an e-mail; the lesson's card lights up until the lecturer answers. A person decides." |
| 2:55 | The "Lesson summary" tab, three steps: the recording's link; "Upload a transcript file" (our 3-minute recording's file): four numbers appear at once; then "Summary for students", then "Report for the lecturer". | "This is the text file Zoom saves next to a recording. Pace and filler words are counted here, with no AI. The summary is for the students; the report is for the lecturer only, and it is gentle: what went well first, then suggestions." |
| 3:40 | A student's home page: the assignment, our repository link, "Submit and get the AI review". The list: met, partly, missing, and the line of what was taken out before the AI read it. "Ask for more time" is on the same card. | "The lecturer only uploads a PDF and a date. Every submission gets the AI's review, kept for the student only. Before the work reaches the AI, the student's ID number, e-mail, phone and name are taken out; that idea is Maayan Cohen's, from our class. A student who needs more time asks with a note, and gets his own deadline." |
| 4:20 | "Attendance sheet": name, total, ✅ per lesson, and under them registered / in the photo / mismatch; "Find a student"; "Download for Excel". The course bar on top: "+ New course". Then back on "Live lesson": "End the lesson". | "This is what the lecturer keeps: an Excel sheet, and the lessons where the numbers did not match. A lecturer who teaches several courses switches here." |
| 4:40 | **Slide 3:** the block diagram. **Slide 4:** the numbers of the tests. **Slide 5:** QR to GitHub. | "One website, logic apart from the pages, three places for the data, seen through one course at a time. The tests run in one command, and Firebase's own rules run on Google's emulator on every push. Everything is in the repository." |

Waiting for the AI (about 10 s for the summary, 25 s for the check) is talking time. If it takes longer, open the lesson "backup".

## 3. The five slides

The slides are one page in the repository: [docs/slides](slides/index.html), in Hebrew. On the live site:
`https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/docs/slides/` (the keys → and ←, or a presentation remote).
With no internet: [SmartClass_slides.pdf](slides/SmartClass_slides.pdf), the same five slides.

1. **SmartClass**: one line ("one site for the lesson: attendance, comments, polls, lesson report, homework check"), our names, a QR to the site.
2. **A photo of the code registers nobody**: one photo and ten joined, and a normal QR reader finds no code in either; why the code flickers; what a registration is; the gentle flicker. (Until 30 Nov this was on the board's page; Maor: "add that to the presentation, not to the web itself".)
3. **How it is built**: the block diagram of [05_COMPONENTS.md](05_COMPONENTS.md).
4. **How we know it works**: 156 + 23 tests · 40 automatic students · lessons in a real browser (85 checks) · the home pages, the AI's review, requests and courses (66 checks) · one day on separate devices (19 checks) · the real store and Firebase's rules on Google's emulator (264 checks) · 30 planted bugs caught · a photo never registers.
5. **Questions**: a QR to the repository.

## 4. If something fails

| Problem | Do |
|---|---|
| No internet in the room | Double-click "Start LAN Server" on the laptop, phones on the laptop's hotspot (plan B). |
| A phone does not read from the back | Press +, or come two rows closer. |
| The AI is slow or down | The numbers and the tips still show. Open the lesson "backup" for the summary and the report. |
| Nothing works | Play the backup video and explain over it. |

## 5. Questions we expect

| Question | Short answer |
|---|---|
| Why not a normal QR, as you said in class? | We tried it: a photo sent on at once still registered a friend. The flicker costs the student one more tap and closes that door. |
| A student scans and leaves? | He has no box to mark in the photo, and the count is one short: "registered 38 · in the photo 37". The lecturer chooses when to take the photo. |
| A friend shows the code on a video call? | Video calls lose most of the flicker (our Zoom test: not readable). If it works, the friend at home still has no box in the photo. |
| Why does every student mark himself in every lesson? You said only on a mismatch. | A count says how many, not who. One tap while the lecturer teaches, and the lecturer starts nothing. It is our decision; the cost is that tap. |
| Do you keep our pictures? | For one week only, for appeals ("I was there"); then the photo is deleted by itself and four numbers stay. The lecturer can delete it at once. It is never exported. |
| Is that face recognition? | No. The finder draws boxes on people so they can be counted. It does not know who anybody is; each student says which box is his. |
| How do we know a photo does not work? | Slide 2: one frame and ten frames joined, made by the site from its own code, and a normal QR reader (trying dark-on-light and light-on-dark) finds no code in either. The same test runs on every push (TC-QR-19). |
| I came after the code / I was on reserve duty. | Open the lesson's card on your home page: "I was there – ask to be marked", with a note. The lecturer sees it lit on his home page and approves it. |
| I need more time for an assignment. | "Ask for more time" on the assignment's card, with a note. A yes gives you your own deadline; the rest of the class keeps theirs. |
| Can a lecturer teach two courses? | Yes: the course bar on top of his page, "+ New course". Each course has its own lessons, assignments and class list; a student in both picks the course with a chip. |
| The flicker hurts the eyes. | It is on the board for the attendance minute only, and the lecturer has a "gentle flicker" switch: black squares on a dark grey ground instead of black and white. The screen sends 3% of white's light and the step is 6.5% of white, so it is not a flash (WCAG 2.3.1). If few students register with it after a minute, the board offers the strong code in one tap. Our first switch was grey on white: real phones did not read it, because a phone over-exposes a bright screen and the grey turns white. Then two soft colours (yellow, then blue): a real phone saw each pair as one flat colour, because its camera smooths small differences of colour. Brightness is what a phone sees best. A student who should not look at any flicker tells the lecturer and is added by hand. |
| No internet on my phone? | The phone says at once that the scan was not registered. The student tells the lecturer, who adds him by hand: a list of names, one tap. |
| Do I have to stay on the site after scanning? | No. "You are registered" is final. Marking yourself in the photo can wait, up to a week. |
| The lecturer made a mistake, or a student was there without scanning? | In the attendance sheet he clicks that student's cell in that lesson: a small box says what is so now and asks "was there" or "was not there". "Was there" also answers the student's waiting "I was there" (decision 68). |
| A second lesson on the same day? | It is a new lesson: the phone offers to scan again. One lesson is open at a time. |
| The lecturer forgot to end the lesson. | The page asks "the same lesson?" the next time it is opened, and closes a lesson that is open for six hours. |
| Why can the lecturer not run the homework check? | An assignment is given as a PDF and a date. The review is the student's: he gets it on every submission and may fix and submit again before the deadline, so the grade is not a surprise. Running it over a whole list for the checker is a next step; it is not built. |
| Does the AI see my ID number? | No. Before the work goes to the AI, ID numbers (checked by their check digit), e-mails, phone numbers and your name are taken out, and the page tells you what was taken out. Maayan Cohen's idea. |
| Where are the recordings? | Each lesson on the course page has the link the lecturer pasted (Zoom, YouTube, Drive), next to its AI summary and transcript. The free plan keeps no video, so the site keeps the link. |
| How does the comparison with the class work without showing my work? | Each check leaves one sentence about the work, with no name, under a random number. The next student's check reads those sentences only. |
| Where is the AI key? | Not in the site and not on GitHub. In a small service of ours that checks who is asking. |
| Does it cost money? | No. Every service is on a free plan. |
| What did the AI write and what did you do? | The AI wrote code and drafts. We decided, tested on phones, and changed the design when a test failed. The log is in the repository. |
