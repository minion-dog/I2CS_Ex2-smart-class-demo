# Software Requirements (SRS): SmartClass

Version 4 · 29 November 2026 · Maor Kron, Noam Yaakov Ohayon
What is in and out of the work: [Scope of Work](02_SOW.md). Why we chose each thing: [decisions](11_DECISIONS.md).

## 1. Introduction

**Purpose.** SmartClass is one website for a physical lesson: attendance, comments, polls,
a summary and report of the recorded lesson, and a homework check before submitting.

**Users.** A *lecturer* (one per course) on a computer connected to the board, and *students* on their phones.

**Words we use**

| Word | Meaning |
|---|---|
| Lesson | One meeting of the class, opened and ended by the lecturer. |
| Class list | The students of the course, from the Moodle participants file: name and e-mail. |
| The code | The QR code on the board during attendance. It flickers, so a photo of it shows only dots. |
| Registered | A student who scanned the code in this lesson, or was added by the lecturer by hand. From that moment he is done and may close the site. |
| Class photo | One photo of the room that the lecturer takes during the lesson. |
| Box | A rectangle around one person in the class photo. |
| Mismatch | The number of registered students and the number of people in the photo differ by more than 3%. |
| Challenge | Every registered student marks himself in the class photo (one tap on his own box). |
| Appeal week | The 7 days after a lesson in which its class photo is still kept: a student can mark himself late, or ask the lecturer to add him ("I was there"). |
| Transcript file | The text file with times that Zoom, Meet and Teams save next to a recording (`.vtt`, `.srt`, `.txt`). |
| Check | The answer a student gets about his homework before submitting. It is not a grade. |

**Priority:** **C** critical (the demo fails without it) · **I** important · **M** medium · **N** nice to have.
**Tested by:** `TC-…` are automatic tests (`npm test`, `server/test_server.py`); "browser" is the automatic lesson in a real browser (`npm run test:browser`); "two devices" is the automatic day with two lessons on separate devices and the real local server (`npm run test:devices`); "phones" and "live run" are checks by hand on real phones and with the real AI. All are described in the [testing strategy](08_TESTING_STRATEGY.md).

## 2. The system in short

- A website (plain HTML, CSS, JavaScript). No installation.
- Sign-in with the Google account of the phone. The e-mail must be on the class list.
- Data: Firebase (free plan) with security rules; the live site opens with it (Google sign-in). The same pages also run on a small local server and in a demo mode with no server and no account (one button on the sign-in page).
- AI: Google Gemini (free tier). The key is never in a browser of a student and never on GitHub.
- Hebrew, right to left, with an English switch.

## 3. Requirements

### 3.1 Attendance (the main feature)

| ID | The system shall… | Pri | Tested by |
|---|---|---|---|
| A-1 | start a lesson with one button and show its code on the lecturer's screen; with one more button, right under the code, show the code on the whole screen, as high as the screen, with a "Back" button. | C | browser (attendance: the code's size is measured) |
| A-2 | change the code every **5 seconds**; accept only the current code and the one before it (about 10 seconds). | C | TC-PL-4, TC-SRV-12 |
| A-3 | register **nobody** from a photo, a screenshot or a merged photo of the code. | C | TC-QR-2, 3, 4, 7, 8; browser (a photo registers nobody) |
| A-4 | read the code with the phone's camera within **2 seconds** when the phone is held steady or shaking, and within **3 seconds** from the back of the room with zoom. | C | TC-QR-5, 6, 10, 11; phones |
| A-5 | identify the student by the Google account he is signed in with; refuse an e-mail that is not on the class list; never ask for a password. | C | TC-SRV-7; rules |
| A-6 | register a student **once** per lesson; a second scan changes nothing. A second lesson on the same day is a new lesson with its own registration. | C | TC-SRV-2; TC-SCH-5; browser; two devices |
| A-7 | let the lecturer bring a class photo (more than once), by taking it now with the device's camera or by uploading a picture from the device, **count the people** in it, and show the count within **5 seconds**. It shall not recognise who a person is. | C | TC-FACE-1..4, 9; measured: 2.7 s for 43 people |
| A-8 | show on the lecturer's screen "registered N · in the photo M", large at the top of the page and next to the photo, and mark a mismatch in red. | C | TC-FACE-8; browser |
| A-9 | let the lecturer correct the count: tap a box to remove it, tap a person with no box to add one, undo. | I | TC-FACE-5, 6; browser |
| A-10 | run the challenge: each registered student sees the photo, taps his own box and confirms. One student per box. | C | TC-SRV-13, 23; TC-FACE-7; browser |
| A-11 | let a student change his choice, say "I am not in the photo" (the lecturer sees it at once), or mark where he sits when he has no box (a person decides; the AI helps when it is connected). | I | TC-SRV-14, 15; TC-FACE-10 |
| A-12 | keep the class photo for **7 days** after the lesson ends (the appeal week) and then **delete it by itself**, with who marked which box; let the lecturer delete it earlier. Only numbers stay. No picture is ever exported. | C | TC-FACE-11, 12; TC-SRV-22; TC-ZIP-2; browser |
| A-13 | show the attendance table (a row per student, a column per lesson, V = scanned, M = by hand, total) and under it, per lesson: registered, in the photo, mismatch. Above it, from the fourth lesson on, **who needs attention**: the students who came to less than 70% of the lessons, fewest first. Download it as an **Excel** file. | C | TC-SH-1, 2, 5, 6; TC-XL-1, 2; browser |
| A-14 | let the lecturer add a registration by hand by choosing the student's **name** from a list of the students who are not registered yet (a typed part of a name shortens the list; no e-mail is typed), also after the lesson; and remove a registration after a question. | C | TC-SRV-3; browser; two devices |
| A-15 | read the class list from the Moodle file (CSV or XLSX), and let the lecturer add or remove one student by hand (a wrong e-mail in Moodle). | I | TC-CL-1..3 |
| A-16 | show a frame around the code in the phone's camera with a hint ("move closer", "hold still"), and zoom with buttons or two fingers. | M | TC-GD-1..3; TC-QR-9 |
| A-17 | open a lesson by itself at the weekly times the lecturer typed (while the lecturer's page is open, up to 5 minutes early). | N | TC-SCH-1..4 |
| A-18 | download everything of the course as one ZIP file (no pictures of people); a cell that starts like a formula is written as text, so it cannot run in Excel. | N | TC-ZIP-1..4 |
| A-19 | tell a registered student in one line where he stands and what is left, and never hold him: after the scan, and after each action in the photo (marked himself, asked for a box, "I am not in the photo"), the photo closes and he may leave the site. | C | TC-FACE-13; browser; two devices |
| A-20 | keep **one lesson open** at a time: starting a lesson ends the one before it; a lecturer who opens the site on a lesson that is open for more than **20 minutes** is asked whether it is the same lesson; a lesson open for **6 hours** is closed by itself. | I | TC-SCH-5, 6; browser (a lesson left open) |
| A-21 | let the lecturer choose a **gentle flicker** for the code (black squares on a dark grey ground instead of black and white: a step of 6.5% of white, so no flash by WCAG 2.3.1, and a dark screen), kept on his computer; black and white unless he chooses. The scanner reads both by itself (the earlier blue and yellow codes too), also when the lecturer switches during a scan. A minute after the gentle code went on the board, if fewer than a third of the class registered, offer the strong code with one button under the code. | N | TC-QR-13, 14, 16, 17, 18; browser |
| A-27 | tell the registered student in one line what was checked (his Google account, the live code, one phone per student; "added by the lecturer" when added by hand). (The board's photo test, one frame and ten joined, is shown in the presentation since 30 Nov, decision 60.) | I | TC-QR-19; browser |
| A-22 | register **one student per phone in a lesson**: refuse a second account that scans from a phone that already registered another student in this lesson, and say why; free the phone when the lecturer removes the student; never refuse a scan because the check could not be made in 1.5 s. | I | TC-STF-4..7; the real store's story (emulator) |
| A-23 | let the lecturer add, in the lesson, a **new student who is not on the class list** by his name and the e-mail of his Google account: one press puts him on the class list and marks him present; he can be taken out of the lesson and off the list right there. | C | browser (attendance) |
| A-24 | let an account that is not on the class list **ask to join**; show the request to the lecturer on every tab with the name and e-mail from Google; one press adds the student to the class list, and the student's page goes on by itself; after a refusal the account may ask again. | I | TC-STF-8; the real store's story; real mode in browsers |
| A-25 | show the class photo to the lecturer as a **pop-up** opened by "The class photo": closing it keeps boxes that were not saved and says so on the button; saving closes it; while it is closed the button says how many in the photo marked themselves and counts the students who wait for a box. | I | browser (course page suite, two devices, phone screen) |
| A-26 | take a student to his **course page** as soon as he is registered and the lesson needs nothing more from him; open the site on "The lesson now" only while an open lesson still needs him (not registered, or the class photo waits for him); on the course page, say in one line with one button when the class photo waits for him. | C | TC-CRS-5; browser (course page suite, lessons, two devices) |
| A-29 | run a lesson in **two steps**: from its start a plain **join code** (any phone camera opens the site) lets the class in for questions and quizzes without registering; **"Take attendance"**, when the lecturer chooses, opens the class photo as step 1 (it may be skipped) and then the flickering attendance code, until "Close attendance". A scan registers only while attendance is open. | C | TC-CRS-9; browser (lessons: the join code, the student who is in before attendance, the photo step) |
| A-30 | tell a student that he is registered in a **pop-up** (the lesson and the time) whose button takes him to his home page. | I | browser (lessons, course page suite, two devices) |
| A-31 | let a student who is not registered in a lesson, and cannot scan into it (the lesson ended, or its attendance was taken and closed), **ask to be marked, with a note**; show the request to the lecturer in that lesson, with yes (marked by hand) or no; light the lesson's card on the lecturer's home page until he answers; tell the student where his request stands. | I | TC-REQ-1, 2, 4; the real store's story (emulator); browser (course page suite) |
| A-32 | let the lecturer **change any student's attendance in any lesson from the sheet**: a lesson's cell opens a box with what is so now (scanned at what time, marked by hand, or not marked) and "was there" (marked by hand; a waiting request of that student is answered yes in the same write) or "was not there" (the registration is deleted, a scan too, and the box says so before); the answer of now, Esc and "Close" change nothing. | I | TC-SH-7; browser (course page suite, scene 9); accessibility check |
| A-33 | give the lecturer a **home page of its own** (a tab): a line when a lesson is open, **"Waiting for you"** with the students' requests of the recent lessons and assignments (a request to be marked answered there), "New lesson" and the lesson cards; the tab shows how many requests wait. | I | browser (course page suite: the request in the list, the tab's count, a card opens the lesson's tab) |
| A-34 | keep **private notes, requests and names in messages off the board** while a lesson is live (projector mode, on by default, one button turns it off). | I | by hand on the demo (decision 71) |
| A-35 | show a student in several courses **all his courses on his home page**, each lesson and assignment with its course's name, and one course at a time on a chip. | I | browser (course page suite: two courses) |
| A-36 | before a **class-list file** is saved over a list, show what it adds, keeps and misses, and let the lecturer add and update, or replace. | I | TC-CL-4 |
| A-37 | on the screen, start the **sheet** with the name and the total, then the lessons newest first; let the lecturer **search** it by name, ID or e-mail; ✅ and ✍️ for the marks (the Excel file keeps its order and V / M). | I | browser (course page suite: the order and the search); TC-SH-1..7 |
| A-38 | show each course's band in its **own colour** (the same on every device, rarely shared by two courses), with readable text. | I | TC-MCR-4 |
| A-39 | keep **three checkpoints** for every student of a lesson: **joined** (the first time he opened the open lesson on his phone, by the join code or from the site; written once, as himself, with the server's time, only while the lesson is open), **registered** (the attendance code), **marked in the class photo**; a student who registered without joining joined at that moment (decision 80). | C | the real store's story (emulator: a friend's join, an early time, a changed time, reading others', a stranger, an ended lesson are refused); browser (attendance) |
| A-40 | show the lecturer **the whole class** in "Who is in the lesson": the registered with both times, then "joined, not registered" with "Mark present" on the row, then the rest of the class list, always in view; count joined and registered out of the class list. | I | browser (attendance: the joined row, the rest of the class in view, the two times) |
| A-41 | take the **class size from the class list** in the database: a timed question ends by itself only when the whole class answered. | I | browser (comments and poll) |
| A-42 | show a lecturer of two courses or more **a card per course** on his home tab (a lesson open now, its students, the lessons held and the last one, the average share registered, the open assignments); a card opens that course's page, and a way back (decision 86). | I | TC-OV-1; browser (course page suite: the cards, a reload, a card opens its course); the accessibility check |
| A-43 | when a student's phone **cannot use its camera** (the browser was not allowed it, the site opened inside another app, or there is none): tell him how to allow it on his kind of phone (Android, iPhone, an app's browser), and offer **"ask the lecturer to mark me"** right there, with its note written for him; the lecturer gets it in the live lesson and answers yes (marked by hand) or no (decision 88). | I | TC-REQ-2; browser (lessons) |

### 3.2 Comments

| ID | The system shall… | Pri | Tested by |
|---|---|---|---|
| C-1 | let a student write a text comment (up to 2,000 characters) on a lesson; keep it with its time; show it on the lecturer's screen within **3 seconds**. | C | browser (comments) |
| C-2 | let the student choose: everyone sees it, or only the lecturer; with his name, or anonymous. An anonymous comment stores no name. | C | TC-SRV-4; TC-SH-3; browser |
| C-3 | let the lecturer choose per lesson: comments during the lesson, or only after it. | I | TC-SH-4; browser |
| C-4 | accept comments on a lesson after it ended. | I | TC-SH-4 |
| C-5 | give the lecturer the lesson's comments as an **Excel** file: time, from, who sees, text. | I | TC-SH-3; browser |
| C-6 | keep a comment written with no internet on the phone and send it when the connection returns. | M | by hand, local server stopped and started again |
| C-7 | let students add an emoji (👍 "me too") to a public comment; show counts only. Let the lecturer show the comments with the most 👍 first. | N | TC-RX-1..4; TC-SRV-17 |
| C-8 | let the author **edit** his own comment (its text only, marked "edited") or **delete** it (asked first); nobody else's; the lecturer may delete any (decision 85). | I | the real store's story (emulator: another's comment, no time of change, public from private, the lecturer's mark, an empty text, another's delete are refused); browser (comments) |

### 3.3 Polls

| ID | The system shall… | Pri | Tested by |
|---|---|---|---|
| P-1 | start a poll with **one tap** on a ready question ("Did you understand?", "How is the pace?", "Shall we move on?"). | C | TC-QZ-7; browser (poll) |
| P-2 | let the lecturer type his own question with 2 to 6 answers. | C | TC-QZ-2 |
| P-3 | open the poll on every phone of the lesson; one answer per student. | C | TC-SRV-5, 23; browser |
| P-4 | close the poll by itself after **2 minutes** (or when the lecturer closes it) and show the count and the per cent of each answer. | C | TC-QZ-2, 7 |
| P-5 | show a poll's result on the board as counts only, no names. | I | TC-QZ-4; browser |
| P-6 | (quiz) let the lecturer mark a correct answer and a time, give points for a fast correct answer, and show the first five. The AI can write the questions. | N | TC-QZ-1, 3..6; TC-SRV-16 |

### 3.4 Recorded lesson

| ID | The system shall… | Pri | Tested by |
|---|---|---|---|
| R-1 | accept the transcript file of a recorded lesson (`.vtt`, `.srt`, `.txt`, up to 3 MB) from Zoom, Meet or Teams. | C | TC-TRN-1..4 |
| R-2 | show within **1 second**, with no AI: minutes, words per minute, filler words per minute, repeated words per minute, and up to 4 tips from fixed limits (fast: over 150 words a minute; slow: under 80; fillers: over 3 a minute). | C | TC-TRN-5, 6; measured: 3–15 ms on nine real lessons of 76–94 minutes |
| R-3 | write a **summary for the students** with the times of the chapters, short enough to read in two minutes; when the lesson has public comments, answer the students' questions from the lesson and list the ones it did not answer (no name, no private comment, no ID, e-mail or phone). The summary is a **draft** that the lecturer reads, may change, and **publishes**; only then do the students see it; he can change or hide it later (decision 89). | C | TC-AI-1, 9; live run with the real AI; course page (the draft, the lecturer's change, the published summary on the student's card) |
| R-4 | write a **report for the lecturer** on one screen, in a warm tone (what went well first; every point to improve as a suggestion, never as a failure): summary, what went well, what to improve, unclear moments (with the time), things promised and not done (with the time), language. At most 3 lines in each part. | C | TC-AI-8; TC-TRN-8 |
| R-5 | show the report to the lecturer only. | C | TC-SRV-21; rules; browser |
| R-6 | never store a speaker's name: the stored text says "Speaker 1", "Speaker 2". | I | TC-TRN-7; browser |
| R-7 | still show the numbers and the tips when the AI is not connected or fails. | I | browser (recorded lesson) |
| R-8 | show the pace and the filler words of every lesson of the semester in one table. | M | TC-TRN-9 |
| R-9 | when there is no transcript file: record in the browser, or take **the lesson's recording itself** (a video or an audio file of a whole lesson), take out its sound, cut it into pieces of about five minutes in quiet moments (each under the AI's request limit), and turn each piece into text with its time from the start; save each piece as it arrives, try a failed piece again, and let the lecturer stop and keep what was done (decision 81). Say what happened when it ends: the pieces done, those the AI refused with its own answer (never "✓" when nothing went through), "no sound" for a silent file; open the new transcript. The same from **the recording's link** of step 1 (decision 91): a Google Drive file shared with "anyone with the link" (through the AI Worker, lecturers only) or a direct link to the file; a Zoom or YouTube link, a private Drive file or a web page get the way around it in words. | C | TC-AU-1..5; TC-RLK-1, 2; TC-WRK-11; browser (recorded lesson: a lesson's video in two pieces, and from a direct link); live run with the real AI |
| R-10 | let the lecturer paste the **link of a lesson's recording** (http(s) only; anything else is refused with a reason) and show it to the students with the lesson. | C | TC-CRS-2, 4; TC-SRV-24; the real store's story (emulator); browser |
| R-11 | show the student, on his **course page**, every lesson of the course with his attendance in it (present, by hand, absent), its recording link, its summary, its transcript and its questions, and his attendance on top (lessons he came to, of the lessons that count). | C | TC-CRS-3, 4; browser (course page suite) |
| R-12 | keep the recorded lesson on its **own tab**, in three numbered steps (link, transcript, summary and report), for any lesson; say before a press that the summary and the report need the transcript. | I | browser (course page suite: the button waits and says why) |
| R-13 | send the AI the transcript without ID numbers, e-mails and phone numbers (summary, report and quiz). | I | TC-AI-10 |
| R-14 | show **what the class asked, by the minute**: each public question of a student at its time from the lesson's start, with the class's reactions, and the busiest five minutes; give it to the lecturer's report without names or personal details (decision 84). | I | TC-TL-1..3; TC-AI-11; browser (recorded lesson) |

### 3.5 Homework

| ID | The system shall… | Pri | Tested by |
|---|---|---|---|
| H-1 | let the lecturer give an assignment by uploading its **PDF** (up to 5 MB) and a deadline (date and time), and move the deadline later. | C | TC-HW-1, 2, 4; TC-SRV-18, 20; browser |
| H-2 | let a student, **before submitting**, give a public GitHub link and/or files and get a check: every requirement of the assignment as met / partly / missing and where; what to fix first; notes on quality; how the work compares with the class; next steps. | C | TC-AI-2..6; TC-HW-6; browser |
| H-3 | never give a grade in the check. | C | TC-AI-5 |
| H-4 | compare with the class using only one anonymous sentence per student; no name, e-mail or link of another student reaches the AI or the student. | C | TC-AI-5; TC-SRV-19; browser |
| H-5 | allow **5 checks** per student per assignment per day, counted where the student cannot change it. | I | TC-HW-5; TC-SRV-19; TC-WRK-5, 6 |
| H-6 | keep the AI's review **for the student**, readable by him on any of his devices; the lecturer cannot read it, and it is never in the course's ZIP file. | I | the real store's story (emulator); TC-SRV-24; TC-ZIP-2; browser (course page suite) |
| H-10 | run the AI's **review of what was submitted** right after a submission, and say whether a review is of a submission or of work not submitted yet. | C | TC-CRS-8; browser (course page suite) |
| H-11 | before a student's work reaches the AI, **take out his personal details**: ID numbers (9 digits with a valid check digit, and any number after an ID label), e-mails, phone numbers and his own name; tell the student what was taken out. (Idea: Maayan Cohen.) | C | TC-PRV-1..8; browser (no ID reaches the faked AI) |
| H-12 | accept **one PDF** (up to 2.5 MB) in a submission: its text goes to the AI review, the PDF itself to the lecturer, who opens it from the submission. | I | the real store's story; TC-SRV-24; browser |
| H-7 | accept a submission (link and/or text files, up to 500 KB and 20 files); take the time from the server's clock; show "on time" or "late by…"; allow submitting again. | C | TC-HW-2, 3; TC-SRV-6, 18 |
| H-8 | show the lecturer who submitted, when, who did not, and the link. | C | TC-HW-7; browser |
| H-9 | let the lecturer write a grade and a sentence of feedback that the student sees. | N | TC-SRV-18 |
| H-13 | let a student **ask for more time, with a note**; light the assignment's row for the lecturer until he answers; a yes gives that student **his own later deadline**, which "on time / late" then follows on the student's card and in the lecturer's list. | I | TC-REQ-3; the real store's story (emulator); browser (course page suite) |
| H-14 | let the lecturer **change an assignment after it is published**, on the spot in its row ("Update"): its name and deadline (a deadline that moved is told to the class as a note, "📅 The deadline moved: from … to …"), **files** of any kind (up to 5 MB each, up to 10) added and removed at any time, and **notes to the class** published, edited and deleted; show the student the notes, newest first, "new" for two days (a notification when one comes while his page is open), and the files (a PDF or a picture opens, anything else is downloaded with its name). Only the lecturer writes them (decision 87). | I | TC-UPD-1..4; TC-SRV-25, 26; the real store's story (emulator: a student adds no note and no file); browser (course page suite) |

### 3.6 General

| ID | The system shall… | Pri | Tested by |
|---|---|---|---|
| G-1 | work in the browser of any phone from the last five years, at a width of 360 px and up, with no installation. | C | browser at 390 px; phones |
| G-2 | show every text in Hebrew or in English, by one switch. | I | TC-I18N-1 |
| G-3 | let a student see or change only what is his: his registration, his comments, his answers, his submission. | C | TC-SRV-3, 4; rules |
| G-4 | keep the AI key out of every student's browser and out of the repository. | C | TC-WRK-1..7; TC-SRV-11; TC-SW-2 |
| G-5 | serve a class of **40 students** who act in the same seconds. | C | TC-SRV-23 (40 students, 240 requests, under 1 second) |
| G-6 | cost nothing: only free plans. | C | [tools report](01_TOOLS_REPORT.md) |
| G-7 | give every screen one clear next step, with words on every button; ask before an action that cannot be taken back (ending a lesson, removing a registration, deleting the photo). | I | browser; the pictures of the [manual](MANUAL_HE.md) |
| G-8 | let one person try the whole system alone (demo mode): a sample class that registers, a sample class photo, sample answers to a question, and a practice lesson for a student. The sample students leave a lesson in one press, and "start the demo over" is on every page. Demo data never leaves the browser. | N | browser (the demo alone) |
| G-9 | after an update of the site, give a browser that holds files of the old version one version only: a page that started mixed loads itself again, at most once, with no action from the user. | C | update suite |
| G-10 | make a lecturer of any Google account by its e-mail, from the lecturer's page (add and remove); never let a lecturer remove himself; accept an e-mail only when Google verified that the account owns it. | C | TC-STF-1..3; TC-WRK-8; the real store's story (emulator) |
| G-11 | open the real system by default (the sign-in page has only "Sign in with Google"; trying the site without an account is its own link, `index.html?demo=1`, decision 83); on a failed sign-in say in one sentence what happened and what to do (the window was closed or blocked, the page is inside another app, no connection, the site is not allowed). | I | TC-SGN-1, 2; browser (the real sign-in page) |
| G-12 | show on the page, in words, what the server refused or could not do (a phone has no console). | I | browser (the real sign-in page, no connection) |
| G-13 | ask "are you sure?" in a box of the page, never with the browser's own pop-up, so that a browser that blocks pop-ups still asks (and the action is still possible). | C | browser (a pop-up counts as an error; "Cancel" keeps the lesson) |
| G-14 | let the lecturer name the course once; show the name on top of every student's course page. | N | TC-CRS-1; TC-SRV-24; the real store's story (emulator); browser |
| G-15 | pass the WCAG 2.2 rules of levels A and AA that a program can check (the contrast of every text, the names of buttons and fields, roles, the page's language) on the main screens of the lecturer and the student, in the light and in the dark look. | I | `tools/a11y_check.cjs` |
| G-16 | let a lecturer teach **several courses**: his page works in one course at a time (its lessons, assignments, class list, timetable and name), shows which, and makes a new one; saving one course's class list never changes another's; a student in several courses picks the one his home page shows, and gets the open lesson of any of them. Everything from before is the first course. | I | TC-MCR-1..3; TC-SCP-1..4; the real store's story (emulator); browser (course page suite) |
| G-17 | open the lecturer's page on **one feed of his lessons**: a card per lesson, newest first, with lit notes for requests to answer, new questions and new private notes, and whether the summary is ready; one tap opens the lesson. | I | TC-REQ-4; browser (course page suite) |
| G-18 | let one account enter as a lecturer or as a student, with a switch in the top bar; a lecturer who is not on the class list is added to it first, after he agrees. | N | by hand on the real site |
| G-19 | after the user allowed it once (one line on the home page: "Turn on" or "Not now"), show a **notification of the device** when the page is not on the screen: a lesson started, attendance is open, a new class photo, a grade, a quiz; for the lecturer, a new request; a tap brings the site forward. | N | browser (course page suite: the lecturer's hidden page) |
| G-20 | keep the AI answering when its model is busy, over its free limit or silent: ask the next model, and Groq last; say which model answered (decision 90). | C | TC-WRK-9, TC-WRK-10; live on 30 Nov |
| G-21 | let the lecturer keep the course's links (the Zoom recordings, the WhatsApp group, an e-mail, a phone, Moodle; up to 12, each with a name) and its syllabus (a link and/or a text), and show them to the students on their course page; only https, mailto: and tel: links are kept or opened (decision 92). Show the newest question or private note itself on each lesson's card on the lecturer's home page, never on the projector, and on each course's card its waiting requests and new questions and notes. | C | TC-CIN-1, 2; TC-REQ-4, 5; TC-SRV-27; the real store's scene; course page (links, syllabus, the newest question on the card) |
| G-22 | say what is kept and the rules of use on a short page linked under the sign-in button ("by signing in you agree"), in Hebrew and English; set no advertising or tracking cookies (decision 93). | C | browser (the real sign-in page: the line, the page) |

## 4. What is stored

| What | Who can read it | Kept until |
|---|---|---|
| Class list (name, e-mail, ID number from Moodle) | Lecturer | The lecturer replaces it |
| Lesson: title, times, the numbers of the photo | Lecturer, students | Kept |
| The codes of a lesson | Lecturer only | Kept (they are useless after 10 seconds) |
| Registration: who, when, by scan or by hand, marked himself or not | Lecturer; a student sees his own | Kept |
| **Class photo, boxes, who marked which box** | Lecturer, students of the lesson | **7 days after the lesson, then deleted by itself** (the lecturer can delete it earlier) |
| Comments | Public: everyone. Private: the lecturer and the writer | Kept |
| Polls and answers | Lecturer; a student sees his own answer | Kept |
| Transcript (no names) and summary | Lecturer, students | Kept |
| A lesson's recording link (no video is kept by the site) | Lecturer, students | Kept |
| The course's name, the names of the other courses | Lecturer, students | The lecturer changes it |
| Which courses a student is in (on his class-list entry) | Lecturer; a student reads his own entry | The lecturer changes the list |
| A request with a note (to be marked in a lesson; more time for an assignment) and its answer | Lecturer; a student sees his own | Kept |
| The lecturer's report | Lecturer only | Kept |
| Assignment PDF, deadline | Lecturer, students | Kept |
| An assignment's notes to the class and the files added after publishing (decision 87) | Lecturer, students | The lecturer deletes them |
| Submission (link, files, one PDF), grade, feedback | Lecturer; a student sees his own | Kept |
| The AI's review of a student's work (the last one) | Only that student | Replaced by his next review |
| One anonymous sentence per student about his work | Students of the course, with no way to tell whose | Kept |

## 5. From our first list to this version

Our first list of requirements (3 November, eight parts, and our idea for a ninth) and where each part is now.
The reason for every change is in the [decision log](11_DECISIONS.md).

| Our first list said | Now | Requirement / decision |
|---|---|---|
| 1. A lesson starts by itself at its time; a notice when it starts | The lesson opens by itself at the time the lecturer typed. A student's open page moves to the new lesson by itself, and since 30 Nov the device shows a notification when the site is open behind other apps; a closed site gets none | A-17, G-19 |
| 2. The lecturer signs in with a name and a password; students with the university e-mail, only if on the list | Changed: nobody types a password; everybody signs in with the Google account of the device; only e-mails on the class list enter | A-5; decisions 2, 3 |
| 3. The lecturer sees the list, the code, comments as they come, who is present; marks a student by hand; adds and removes students | Kept. Marking by hand is by the student's name. "Who joined by Zoom" is out | A-14, A-15, C-1; decision 5 |
| 4. Comments: for everyone or for the lecturer only, with a name or without, also on past lessons; the lecturer can write too | Kept. Added: "only after the lesson", and an Excel file | C-1 … C-5 |
| 5. One scan per lesson; within about 500 m = present, farther = joined by Zoom | One scan per lesson kept. Location and Zoom are out | A-6; decision 5 |
| 6. With no internet the phone keeps the scan and the comments and sends them later | Kept for comments, answers and submissions. Changed for the scan: it needs a live connection, and the student is told at once | C-6; decision 7 |
| 7. Assignments with a link each; a GitHub link and files; an AI check of what is met and what is missing; the lecturer's grade and feedback, with a notice to the student | Kept. The AI check is the student's: a review of every submission, kept for him; personal details are taken out first | H-1 … H-12; decisions 20, 49, 50 |
| 8. The lecturer starts a poll; results as they come; students get it on the phone and vote | Kept. Added: one tap on a ready question; closes after two minutes | P-1 … P-5 |
| 9. (our idea) A Hebrew transcript and summary of a lesson | Kept, and a report for the lecturer was added; the student finds every lesson's summary, transcript and recording link on his course page | R-1 … R-11 |
| (our idea) Everything of the course in one ZIP file | Kept, with no pictures of people | A-18 |
| A mobile app for students | Changed: a website; the Android app we started is out | G-1; decision 28 |

## 6. From the assignment sheet to the requirements

The same, row by row, on to the decisions, the code, the tests and the demo: [traceability](12_TRACEABILITY.md).

| The sheet asks for | Requirements |
|---|---|
| 1. Automatic attendance and evaluation, online/offline spreadsheet | A-1 … A-43 (A-28 was taken out) |
| 2. Comments and suggestions, real time or offline | C-1 … C-7 |
| 3. On-the-spot polls (KISS) | P-1 … P-6 |
| 4. ML summary for the class video (Zoom, Meet, Classroom) | R-1 … R-11 |
| 5. Deep LLM review of homework, with comparison to other students | H-1 … H-14 |
| "It should work in this class, in a real demo" | G-1, G-5, G-7; [demo script](10_DEMO_SCRIPT.md) |
| "A simple smartphone app (web-based)" | G-1, §2 |
| "No need to integrate with Moodle, Zoom" | Scope of Work §3; A-15 reads a file, R-1 reads a file |
