# The UX review of 30 Nov 2026 (red team)

On 30 Nov Maor asked for an outside look at the site: "check the site and check ideas to improve;
don't add them yet, ask; mostly UX, which can be changed without my approval". Two kinds of reviewer
read it, each without our conversation or our reasons:

- **Two local models on our own computer** (Gemma and Qwen through Ollama; nothing left the computer):
  the screens and the flow guide, as text. Their points were small (duplicate names in the "add by hand"
  list, a delete that looked like the main button, a student's own deadline missing on the lecturer's
  list), and all three were fixed the same day.
- **A fresh Claude agent** with no memory of the work: it ran the demo itself, at phone size (390 px,
  touch) and desktop size (1280 px), in Hebrew and English, light and dark, and listed **51 points and
  18 bigger ideas**, with screenshots.

Every point was checked before anything was changed ("verified" below means it was reproduced on the
demo; the reviewer marked the points it only read in the code). Small ones were fixed without asking;
the bigger ideas went to Maor as a numbered list, and he chose. What happened to each point:

| Mark | Meaning |
|---|---|
| ✅ | fixed on 30 Nov (the decision is in [11_DECISIONS.md](11_DECISIONS.md)) |
| 🗳 | a bigger idea: Maor's answer is written |
| ⏳ | valid, not done before the deadline |
| — | checked and not taken, with the reason |

## The lesson and attendance

| # | The point | Sev. | What we did |
|---|---|---|---|
| 1 | A poll before attendance closed on every phone after the first answer ("everyone answered" counted the registered students, 0 until attendance is taken at the end) | high | ✅ the class size counts only once attendance was taken and closed; the lobby shows no "0 students" (decision 78) |
| 2 | A late student was told "attendance will open" after it was taken and closed, with nothing to press | high | ✅ "attendance was already taken" and the request button on the same page (decision 78) |
| 3 | While attendance is open, nothing on the board leads a newcomer into the site | high | 🗳 "a code that any camera opens": Maor, "it kills the point" (the code must not be a link) |
| 4 | "Take attendance" is below the fold; "End the lesson" is the most visible button | high | ✅ "Take attendance" is also the band's first button, in white (until attendance is open); the band's buttons only on the lesson tab |
| 5 | After a language switch, "the same lesson?" came back with "end it" as its main button, and no question | high | ✅ the tab remembers its answer; "Yes, go on" is the main button; ending asks first (decision 78) |
| 6 | After the photo step the message says "the code is on the board", while it is small | med | ✅ the message says to press "Big code for the projector", and the button scrolls into view |
| 7 | The "Shortcuts" card repeats what is right below it | med | ✅ the card is gone (also Maor's own note); the photo button moved next to the list (decision 69) |
| 8 | A new photo silently cancels every student's mark | med | ✅ it asks first, with how many marked (decision 78) |
| 9 | A photo taken on the lecturer's phone does not move the laptop's step on | med | ⏳ |
| 10 | No "it worked" after "Yes, that's me" | high | ✅ a message before the page goes home (decision 78) |
| 11 | Two different "you are registered" confirmations | low | ⏳ |
| 12 | The student page jumps tabs by itself, also while he types | med | ✅ it does not move while a field with text has the focus; the dot on the tab says it instead |
| 13 | During a live lesson, other lessons' requests cannot be reached | med | ✅ the home tab with "Waiting for you" (decision 70) |
| 14 | Before attendance the board shows "0/44" in big digits | med | 🗳 "in the lesson now: N": Maor, "sure"; it needs a rules change, after the deadline |
| 15 | "Who registered" has no search | med | ✅ as a search in the sheet (Maor: "we can add a search there") (decision 75) |
| 16 | The row's "✗ Not there" reads as a status | med | ✅ "Remove registration", the student's name in its label; the question in neutral words |
| 17 | A new course during a live lesson hides that lesson with no word | med | ✅ it asks first, as a switch of course does |
| 18 | The band with "End the lesson" is on every tab | med | ✅ the band's buttons only on the lesson tab |
| 19 | The first tab is home and lesson at once | low | ✅ two tabs, "Home" and "Live lesson" (decision 70) |
| 20 | Texts from before the two-step attendance | med | ✅ the start hint, the student's empty page, the recorded lesson's hint |

## Privacy on the projected screen

| # | The point | Sev. | What we did |
|---|---|---|---|
| 21 | A private note shows on the board with the student's name; so do requests and their notes, and messages with names | high | ✅ projector mode, on by default during a live lesson (decision 71) |
| 22 | The lecturer's private report sits on the live page | med | ✅ the recorded lesson has its own tab (decision 69) |
| 23 | Who sees a comment is chosen after typing, and stays chosen | med | ✅ the send button says who reads it ("Send to everyone" / "Send to the lecturer only"); "Anonymous (the lecturer does not see who wrote it either)"; a failed send puts the text back |

## The class photo

| # | The point | Sev. | What we did |
|---|---|---|---|
| 24 | On a phone the face boxes are 7–27 px | high | 🗳 "open it zoomed": Maor, "no, you can zoom in yourself" |
| 25 | The photo editor: the count "43אנשים" with no space, "Close" next to the title | med | ✅ both; a fixed footer is ⏳ |
| 26 | "I can't find myself" promised a message the lecturer never got | low | ✅ the line now says what happens (the lecturer sees it next to the photo) |

## The sheet and the class list

| # | The point | Sev. | What we did |
|---|---|---|---|
| 27 | A class-list file silently replaced the list | high | ✅ a preview, then "add and update" or "replace" (decision 76) |
| 28 | On a phone the marks are behind the ID and the e-mail; Hebrew headers in English | med | ✅ name, total, lessons first; the headers in the page's language (decision 75) |
| 29 | The cell's box: "· now" reads as "mark now"; no undo | med | ✅ "· current state"; 🗳 undo: Maor, "not necessary" |
| 30 | Technical words: "Download XLSX", "Everything as ZIP", "staff" | low | ✅ "Download for Excel", "Download everything (ZIP)"; "staff" left |
| 31 | The course's name is edited on another tab | low | ⏳ |

## Polls and quizzes

| # | The point | Sev. | What we did |
|---|---|---|---|
| 32 | Two "close" buttons on the poll screen | med | ✅ the corner's button says "Exit without results" during a question and "Exit" after it |
| 33 | The quiz builder's errors in English; "1 questions" | med | ✅ Hebrew errors; "one question" |
| 34 | "Sent" shows before the answer is sent | low | ✅ "Sending…" until it arrived; with no connection it says so and the answer can be sent again |

## The recorded lesson and the AI

| # | The point | Sev. | What we did |
|---|---|---|---|
| 35 | With the AI off, its buttons still look ready; a developer's path in the text | med | ✅ the path is gone; the summary's buttons say what they need (decision 69) |
| 36 | Two uploads with near names; "Summary" with no transcript said "no summary yet" | low | ✅ "Upload a transcript file" / "Transcribe an audio file"; step 3 says it needs the transcript (also Maor's own note) |

## Assignments

| # | The point | Sev. | What we did |
|---|---|---|---|
| 37 | A resubmission keeps the old grade, and can turn on-time into late | high | ✅ asked first; "Resubmitted after the grade" for the lecturer (decision 77) |
| 38 | Any file type accepted; the GitHub field right-to-left | med | ✅ a PDF or code files; the field left-to-right |
| 39 | A grade saved with no word, and no error when it fails | med | ✅ "The grade was saved", or the error |

## The student's page, words, accessibility, phone

| # | The point | Sev. | What we did |
|---|---|---|---|
| 40 | The student's attendance shown two or three times | low | ⏳ |
| 41 | The flow guide's labels differ from the screen | med | ✅ in the manual ("לקחת נוכחות", "להציג את קוד הנוכחות"); the guide is redrawn from the screens |
| 42 | Hebrew mixes persons and genders | med | ⏳ partly (the new texts are neutral) |
| 43 | English: "Signed in at", "is open since", "Good night" | low | ✅ "Registered at", "has been open since", "Good evening" |
| 44 | "1 questions", monospace Hebrew in lists | low | ✅ "one question"; the sheet's names in the page's font |
| 45 | The photo's boxes cannot be reached by keyboard | med | ⏳ |
| 46 | Small tap targets; English accessible names | low | ✅ partly (the new controls are 40–44 px and named in the page's language) |
| 47 | Messages cover the phone's tab bar | low | ✅ they sit above it |
| 48 | The course bar takes two rows on a phone | low | ⏳ |
| 49 | The demo's reset deletes with no question | low | ✅ it asks first |
| 50 | Real sign-in texts ("the phone's Google account" on a PC) | low | ✅ "Sign in to SmartClass", "your Google account"; the domain error is plain words for users |
| 51 | The gentle flicker is still offered | med | — kept as an option, off by default (decisions 55–57); Maor decides after a real class |

## The bigger ideas, and Maor's answers

| # | Idea | Answer |
|---|---|---|
| 1 | Projector mode | ✅ built (decision 71), and "hide the IDs from the AI": already built (decision 50), now also for the transcript |
| 2 | The lecturer's phone as a remote | "ok": after the deadline |
| 3 | A code that any camera opens | "no, it kills the point" |
| 4 | "In the lesson now: N" | ✅ widened by Maor into three checkpoints and the whole class (decision 80): "joined" is the first; its rules block is published by hand |
| 5 | One requests inbox | ✅ "Waiting for you" on the home tab (decision 70) |
| 6 | A class-list import with a preview | ✅ (decision 76) |
| 7 | Versions of a resubmission | ✅ as a question and a flag (decision 77) |
| 8 | A quiz bank per course | "with too much it would be a pain to find, people would build a new one anyway": not built |
| 9 | The photo opens zoomed | "no" |
| 10 | Undo and a history of attendance changes | "not necessary": a search instead (decision 75) |
| 11 | The sheet on the screen: name, total, lessons first | ✅ (decision 75), and "a separate home page to control and see everything" (decision 70) |
| 12 | A summary from a YouTube link | no answer yet |
| 13 | Rename the first tab | ✅ by the home tab (decision 70) |

Maor's own idea from the same talk, for later: "find me": the student's camera looks for his face in
the class photo and points him to his box, with nothing saved. Not built: it is face recognition
(biometric), and the faces in a class photo are small.

## Maor's notes on the evening of 30 Nov

| Note | What we did |
|---|---|
| "Projector mode doesn't change much; it should be beside the user mail" | The switch is in the top bar, next to the e-mail it hides (decision 82) |
| "Full screen" and "Take attendance" side by side "seem to do similar jobs" | "Full screen" is in the code card's top corner; under the code only the lesson's step (decision 82) |
| Those who scanned the first QR and did not register should be seen; "3 checkpoints so it is harder to cheat" | Joined, registered, in the photo, for the whole class list (decision 80) |
| "The class size needs to be based on the database" | The class list; a poll ends by itself only when the whole class answered (decision 80) |
| An AI's comparison of the course's repositories: the summary relied on a transcript; a real recording could not be used | A whole lesson's video or audio is transcribed in five-minute pieces of sound (decision 81) |
