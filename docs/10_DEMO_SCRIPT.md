# Demo in class: 5 minutes

Rule of the demo: **show first, talk while it runs.** One of us operates the computer, the other explains
what the class is seeing. Four slides only; the rest is the live system.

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
| 0:00 | **Slide 1:** the name, one line, a QR to the site | "SmartClass is one site for the lesson. We start with attendance, with you, now." |
| 0:15 | "Start lesson" → "Big code for the projector". The volunteers scan. Their phones say "You are registered" and move to their course page by themselves. Names appear in "Who registered". Then "What does a photo of the code show?": one frame and ten joined, "✗ A normal QR reader found no code" under each. | "The code flickers thirty times a second. Every single picture of it is random dots, so a photo sent to a friend at home shows nothing; here is a normal QR reader trying, now. The phone films it for a second and reads what changes. The code itself is replaced every five seconds." |
| 0:45 | On the phone: "The class photo" opens its pop-up → "Take a photo now" → the boxes → "Save and show to students"; the pop-up closes. The line "Registered 5 · in the photo 5. They match." appears large at the top of the board's page (or the mismatch in red). | "We count people; we do not recognise faces. The lecturer sees two numbers: who registered, and how many are really in the room." |
| 1:15 | On their course pages: "The class photo is waiting for you" → they tap themselves and are back on the course page. The button on the board counts who marked. | "Each student marks himself, one tap, and he is back on his course page: his attendance, every lesson's recording, summary and transcript, and the assignments. One student per box. The photo is kept one week for appeals and then deleted; only the numbers stay." |
| 1:35 | "Ticket check" among the shortcuts: the lesson's ticket, big on the board (for example a yellow star and a clock), and "Registered in this lesson: 5". The volunteers hold up their phones. | "And at any moment of the lesson: every registered phone shows today's colour and shape, and its clock runs. A screenshot stands still; one from last week has another colour. Nothing is saved: it is a check by eye." |
| 1:45 | A volunteer writes "I did not understand anything", anonymous. It appears on the board. | "For the student who will not raise a hand. The lecturer can also ask for comments only after the lesson, and gets them as Excel." |
| 2:10 | One tap on "Did you understand?". Buttons on the phones, bars on the board. | "One tap. It closes by itself after two minutes." |
| 2:40 | "Upload a transcript": the file of our 3-minute recording. Four numbers appear at once. Then "Summary for students", then "Report for the lecturer". | "This is the text file Zoom saves next to a recording. Pace and filler words are counted here, with no AI, so they are the same every time. The summary is for the students. The report is for the lecturer only: what was not clear, what he promised and did not do." |
| 3:30 | A student's course page: the assignment, our repository link, "Submit and get the AI review". The list: met, partly, missing, and the line of what was taken out before the AI read it. | "The lecturer only uploads a PDF and a date, as today. Every submission gets the AI's review, kept for the student only: what is missing, compared with the class with no names. Before the work reaches the AI, the student's ID number, e-mail, phone and name are taken out; that idea is Maayan Cohen's, from our class. Five a day, and never a grade." |
| 4:20 | "Attendance sheet": the rows, and under them registered / in the photo / mismatch. "Download XLSX". Then "End the lesson". | "This is what the lecturer keeps: an Excel sheet, and the lessons where the numbers did not match." |
| 4:40 | **Slide 2:** the block diagram. **Slide 3:** the numbers of the tests. **Slide 4:** QR to GitHub. | "One website, logic apart from the pages, three places for the data. 141 and 23 tests, forty automatic students, a whole day on separate devices, and Firebase's own rules run on Google's emulator on every push: 236 checks. Twenty-seven planted bugs caught. Everything is in the repository." |

Waiting for the AI (about 10 s for the summary, 25 s for the check) is talking time. If it takes longer, open the lesson "backup".

## 3. The four slides

The slides are one page in the repository: [docs/slides](slides/index.html), in Hebrew. On the live site:
`https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/docs/slides/` (the keys → and ←, or a presentation remote).
With no internet: [SmartClass_slides.pdf](slides/SmartClass_slides.pdf), the same four slides.

1. **SmartClass**: one line ("one site for the lesson: attendance, comments, polls, lesson report, homework check"), our names, a QR to the site.
2. **How it is built**: the block diagram of [05_COMPONENTS.md](05_COMPONENTS.md).
3. **How we know it works**: 141 + 23 tests · 40 automatic students · lessons in a real browser (82 checks) · the course page and the AI's review (31 checks) · one day on separate devices (19 checks) · the real store and Firebase's rules on Google's emulator (236 checks) · 27 planted bugs caught · a photo never registers.
4. **Questions**: a QR to the repository.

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
| Can a student hold up a friend's screenshot of a ticket? | Press "Ticket check": every registered phone shows the lesson's colour and shape, and a clock that runs. A screenshot stands still, and one from another lesson has another colour. Nothing is stored; it is a check by eye, like a ticket inspector's. |
| How do we know a photo does not work? | Press "What does a photo of the code show?" under the code: one frame and ten frames joined, and a normal QR reader finds no code in either, on the screen in front of everyone. |
| The flicker hurts the eyes. | It is on the board for the attendance minute only, and the lecturer has a "gentle flicker" switch: black squares on a dark grey ground instead of black and white. The screen sends 3% of white's light and the step is 6.5% of white, so it is not a flash (WCAG 2.3.1). If few students register with it after a minute, the board offers the strong code in one tap. Our first switch was grey on white: real phones did not read it, because a phone over-exposes a bright screen and the grey turns white. Then two soft colours (yellow, then blue): a real phone saw each pair as one flat colour, because its camera smooths small differences of colour. Brightness is what a phone sees best. A student who should not look at any flicker tells the lecturer and is added by hand. |
| No internet on my phone? | The phone says at once that the scan was not registered. The student tells the lecturer, who adds him by hand: a list of names, one tap. |
| Do I have to stay on the site after scanning? | No. "You are registered" is final. Marking yourself in the photo can wait, up to a week. |
| A second lesson on the same day? | It is a new lesson: the phone offers to scan again. One lesson is open at a time. |
| The lecturer forgot to end the lesson. | The page asks "the same lesson?" the next time it is opened, and closes a lesson that is open for six hours. |
| Why can the lecturer not run the homework check? | An assignment is given as a PDF and a date. The review is the student's: he gets it on every submission and may fix and submit again before the deadline, so the grade is not a surprise. Running it over a whole list for the checker is a next step; it is not built. |
| Does the AI see my ID number? | No. Before the work goes to the AI, ID numbers (checked by their check digit), e-mails, phone numbers and your name are taken out, and the page tells you what was taken out. Maayan Cohen's idea. |
| Where are the recordings? | Each lesson on the course page has the link the lecturer pasted (Zoom, YouTube, Drive), next to its AI summary and transcript. The free plan keeps no video, so the site keeps the link. |
| How does the comparison with the class work without showing my work? | Each check leaves one sentence about the work, with no name, under a random number. The next student's check reads those sentences only. |
| Where is the AI key? | Not in the site and not on GitHub. In a small service of ours that checks who is asking. |
| Does it cost money? | No. Every service is on a free plan. |
| What did the AI write and what did you do? | The AI wrote code and drafts. We decided, tested on phones, and changed the design when a test failed. The log is in the repository. |
