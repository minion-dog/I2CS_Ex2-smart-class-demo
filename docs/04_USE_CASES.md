# Use cases: SmartClass

Each use case is told in time order: who acts, what is needed before, the steps when all goes well,
what happens otherwise, and what is true at the end. The words (registered, box, mismatch, challenge)
are explained in the [SRS](03_SRS.md), section 1. Names in "quotes" are the buttons on the screen.

| # | Use case | Who |
|---|---|---|
| 1 | A student comes to the lesson and registers | Student |
| 2 | The lecturer takes attendance in the lesson | Lecturer |
| 3 | The challenge: a student marks himself in the class photo | Student |
| 4 | The lecturer makes the attendance report | Lecturer |
| 5 | "I was here": a student was not registered | Student, lecturer |
| 6 | A student's e-mail is not on the class list | Student, lecturer |
| 7 | A shy student writes a comment | Student, lecturer |
| 8 | The lecturer asks the class a question (poll) | Lecturer, students |
| 9 | The lecturer gets a summary and a report of a recorded lesson | Lecturer |
| 10 | The lecturer gives an assignment | Lecturer |
| 11 | A student checks his work before submitting, then submits | Student |
| 12 | Before the first lesson: the class list | Lecturer |

---

## 1. A student comes to the lesson and registers

- **Who:** a student. **Uses:** his phone (browser and camera); the code on the board.
- **Before:** he is on the class list; he signed in once with the Google account of his phone; a lesson is open.

**Steps**
1. He opens the site on his phone (the same link every week).
2. On the "Scan" page he presses "Start camera".
3. He points the phone at the code on the board. A frame lights up around the code.
4. After about 2 seconds the phone vibrates and says "You're in!".
5. His name appears on the lecturer's screen.

**Otherwise**
- 3a. He sits far from the board: the phone says "move closer or zoom in"; he presses + or spreads two fingers.
- 4a. He points at a **photo** of the code that a friend sent: nothing is read. He is not registered.
- 4b. The code changed while the phone was sending (more than 10 seconds): "The code is no longer valid (it changes every 5 seconds). Scan again."
- 4c. He already registered in this lesson: "You are already registered for this lesson." Nothing changes.
- 4d. His phone has no internet: "No internet connection, so the scan was not registered. Connect and scan again, or ask the lecturer to add you." → use case 5.
- 1a. The site says his account is not on the class list → use case 6.

**At the end:** the lesson has one registration for this student, with the time. He continues to use case 3 when the class photo is up.

## 2. The lecturer takes attendance in the lesson

- **Who:** the lecturer. **Uses:** the classroom computer and the board; a phone to take the photo.
- **Before:** the class list is loaded (use case 12). **Target:** under one minute.

**Steps**
1. On the classroom computer he presses "Start lesson", then "QR to projector". The code fills the board.
2. The students register (use case 1). The list "Who is here" fills.
3. On his phone, in the same page, he presses "Take a class photo" and photographs the class.
4. The system counts the people and draws a box on each. He looks, and presses "Save and show to students".
5. The screen shows: "✓ Registered 38 · in the photo 38. They match."
6. He taps the code to make it small again, and teaches. The students mark themselves in the photo (use case 3).
7. When the lesson is over he presses "End lesson". Attendance closes and the photo is deleted.

**Otherwise**
- 5a. **Mismatch:** "Mismatch: 38 registered, but only 32 were counted in the photo. Difference: 6." in red. In the list "Who is here" he sees who registered and did not mark himself in the photo. He asks them, and removes a registration with ✕ if needed.
- 5b. More people than registrations: "40 people in the photo, 38 registered. 2 did not scan yet." He reminds the class.
- 4a. The count missed a person or boxed a bag: he taps the person to add a box, or taps the box to remove it ("Undo" takes a tap back).
- 4b. The automatic count did not work (no internet): he taps each person to add a box, or goes on without a photo.
- 3a. Students came in late: he takes another photo. Everyone marks himself again on the new photo.
- 1a. The network drops for a moment: the code on the board stays and is replaced when the network is back.

**At the end:** the lesson keeps who registered and four numbers (registered, in the photo, marked themselves, said "not in the photo"). No photo is kept.

## 3. The challenge: a student marks himself in the class photo

- **Who:** a student. **Uses:** his phone.
- **Before:** he is registered in this lesson; the lecturer saved a class photo.

**Steps**
1. The class photo appears on his phone ("The class photo is up: mark yourself").
2. He zooms in with two fingers and taps the box on himself.
3. The phone shows his box enlarged and asks "Is this you?". He presses "Yes, that's me".
4. His box now says "Me". For his classmates the same box is green and cannot be chosen.

**Otherwise**
- 2a. His box is green (somebody else chose it), so he cannot choose it: he tells the lecturer. The lecturer taps the box, sees who chose it, and frees it. (Two students who tap the same free box in the same second: the second one is told "Someone already marked this box.")
- 2b. There is no box on him: he presses "No box on me – mark where I sit", taps his place and sends. The lecturer sees the request on the photo and presses "Approve" or "Reject". When the AI is connected it first says whether a person is seen there.
- 2c. He is not in the photo at all: he presses "I can't find myself". The lecturer sees his name at once and decides (another photo, or a talk after class).
- 3a. He chose a wrong box: he taps the right one. The phone warns that his first choice is removed, and removes it.
- 1a. The lecturer took a new photo: every student marks himself again.

**At the end:** his registration says that he marked himself. One student per box, one box per student. When the lesson ends the photo and the boxes are deleted.

## 4. The lecturer makes the attendance report

- **Who:** the lecturer. **Uses:** a computer.
- **Before:** at least one lesson took place. **When:** after a lesson, or any time in the semester.

**Steps**
1. He opens "Attendance sheet".
2. He sees a table: a row for each student, a column for each lesson (V = scanned, M = added by hand), and a total.
3. Under the students he sees, for each lesson: registered, in the photo, and "✓" or "Mismatch".
4. A lesson with a mismatch is written in red. He decides what to do about that lesson.
5. He presses "Download XLSX" and gets the same table as an Excel file.

**Otherwise**
- 3a. A lesson had no photo: the two lower rows are empty for that lesson.
- 5a. He wants everything (comments, polls, summaries, submissions): "Everything as ZIP".

**At the end:** the lecturer has the attendance of the whole course in one Excel file, and knows which lessons to look at.

## 5. "I was here": a student was not registered

- **Who:** a student and the lecturer.
- **Before:** the student was in the room and has no registration (no internet, a dead phone, came late, the scan failed).

**Steps**
1. The student tells the lecturer, in the lesson or after it.
2. The lecturer opens the lesson, starts typing the student's name in "Search a student", chooses him, and presses "Mark by hand".
3. The student appears in the list with "Manual". In the sheet he gets M.

**Otherwise**
- 2a. The lecturer does not agree: nothing is added.
- 2b. A student was registered by mistake: the lecturer presses ✕ on his row.

**At the end:** the sheet shows the truth as the lecturer decided it. A person decides, not the computer.

## 6. A student's e-mail is not on the class list

- **Who:** a student and the lecturer.
- **Before:** the student signs in with a Google account whose e-mail is not the one in Moodle (or Moodle has a mistake).

**Steps**
1. The site says: "This account is not on the class list", shows the e-mail he used, and says what to do.
2. He signs in with the e-mail that is in Moodle.

**Otherwise**
- 2a. The e-mail in Moodle is wrong: he shows the screen to the lecturer. The lecturer opens "Class list", "Add a student by hand", and types the right e-mail. The student signs in again.

**At the end:** the student is in, with one e-mail that is his own account.

## 7. A shy student writes a comment

- **Who:** a student; the lecturer reads. **Uses:** a phone.
- **Before:** the student is signed in; the lesson exists (open or ended).

**Steps**
1. On the "Lesson" page he writes: "I did not understand the last part".
2. He chooses who sees it (everyone, or only the lecturer) and ticks "Anonymous".
3. He presses "Send".
4. Within 3 seconds the comment is on the lecturer's screen, with its time and with no name.

**Otherwise**
- 1a. The lecturer asked for comments only after the lesson: the box is closed and says so. It opens when the lesson ends.
- 3a. No internet: the comment waits on the phone and is sent when the connection returns.
- 4a. Other students agree with a public comment: they tap 👍. Everyone sees how many, not who.
- 4b. After the lesson the lecturer presses "Download the comments (Excel)" and reads them at home.

**At the end:** the lecturer knows what was not understood. An anonymous comment has no name anywhere in the system.

## 8. The lecturer asks the class a question (poll)

- **Who:** the lecturer; the students answer.
- **Before:** a lesson is open.

**Steps**
1. The lecturer presses one of the ready questions: "Did you understand?".
2. The question opens on every phone, with big buttons, and on the board.
3. Each student taps one answer.
4. The board shows how many chose each answer, as it happens.
5. After 2 minutes the poll closes by itself. The phones show the result.

**Otherwise**
- 1a. He wants his own question: he types the question and 2 to 6 answers and presses "Ask now".
- 3a. A student taps again: nothing changes. One answer per student.
- 5a. He does not want to wait: "Close and show results".
- 1b. He wants a quiz: he marks the correct answer and a time. Students get points; the board shows the first five.

**At the end:** the lecturer saw the answer of the class in seconds. The result is kept with the lesson.

## 9. The lecturer gets a summary and a report of a recorded lesson

- **Who:** the lecturer. **Uses:** a computer; the transcript file that Zoom saved next to the recording.
- **Before:** the lesson exists in SmartClass.

**Steps**
1. In the lesson he presses "Upload a transcript (Zoom / Meet)" and chooses the file.
2. At once he sees four numbers: minutes, words per minute, filler words per minute, repeated words per minute, and up to four tips ("Fast pace: 162 words per minute").
3. He presses "Summary for students". A short summary with the times of the chapters appears. The students see it in the lesson's page.
4. He presses "Report for the lecturer". On one screen he reads: what the lesson covered, what worked well, what to improve next time, what was not clear (with the time), what was promised and not done, language.
5. In "Over the semester" he sees the pace and the filler words of all his lessons, one line per lesson.

**Otherwise**
- 1a. There is no transcript file: he presses "Start recording" in the lesson, or "Upload a recording" with a short clip. The AI turns it into text.
- 1b. The lesson already has a transcript: the site asks before replacing it.
- 4a. The AI is not connected or fails: the numbers and the tips are still shown; the report says which part is missing.
- 1c. The file is not a transcript: "No text was found in the file. Use a VTT, SRT or TXT file."

**At the end:** students have a summary to read in two minutes. The lecturer has a private report; students cannot see it. No speaker's name is stored: the text says "Speaker 1", "Speaker 2".

## 10. The lecturer gives an assignment

- **Who:** the lecturer. **Uses:** a computer; the PDF of the assignment.

**Steps**
1. In "Assignments" he chooses the PDF file. The name of the file becomes the title.
2. He sets the deadline (date and time) and presses "Publish to students".
3. Students see the assignment, the deadline and the time left.
4. Later he presses "Submissions": who submitted, on time or late, and who did not yet.

**Otherwise**
- 2a. He extends the deadline: "Change deadline". Students who were late by the old time are now on time.
- 1a. The file is a scan with no text: the site says the students can open it, but the check will go by the title only.
- 4a. He writes a grade and a sentence of feedback: the student sees them.

**At the end:** the assignment is given the way it is given today: a PDF and a date. There is no AI on the lecturer's side.

## 11. A student checks his work before submitting, then submits

- **Who:** a student. **Uses:** a phone or a computer; his public GitHub repository, or his files.
- **Before:** the lecturer published the assignment; the deadline has not passed.

**Steps**
1. He opens the assignment and pastes the link to his repository.
2. He presses "AI check before submitting".
3. In under a minute he gets: each requirement of the assignment marked Met, Partly or Missing, and where it was seen; what to fix first; notes on quality; how his work compares with the class; next steps.
4. He fixes his work and checks again.
5. He presses "Submit". The site shows "Submitted · On time".

**Otherwise**
- 2a. His repository is private: "The link is not a public GitHub repository. You can upload files instead."
- 3a. Few classmates checked so far: the comparison says that it is limited for now.
- 4a. He used his 5 checks of today for this assignment: "No checks left today. Try again tomorrow."
- 5a. He submits after the deadline: "Late by 3 hours". The time is the server's, not the phone's.
- 5b. He submits again: the new submission replaces the old one, with the new time.

**At the end:** the lecturer sees the submission and its time. The check itself stays on the student's device: the lecturer never sees it, and it is not a grade. Other students were compared only through one sentence each, with no names.

## 12. Before the first lesson: the class list

- **Who:** the lecturer. **Uses:** the participants file from Moodle (CSV or XLSX).

**Steps**
1. He signs in with his Google account and opens "Class list".
2. He chooses the Moodle file. The list shows the students and their e-mails.

**Otherwise**
- 2a. A student joins the course later: "Add a student by hand".
- 2b. A student left: "Remove" on his row.

**At the end:** only students on the list can sign in.
