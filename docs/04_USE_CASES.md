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
| 11 | A student submits and reads the AI's review of what he submitted | Student |
| 12 | Before the first lesson: the class list | Lecturer |
| 13 | A student asks for more time for an assignment | Student, lecturer |
| 14 | The lecturer opens a second course | Lecturer |

---

## 1. A student comes to the lesson and registers

- **Who:** a student. **Uses:** his phone (browser and camera); the code on the board.
- **Before:** he is on the class list; he signed in once with the Google account of his phone; a lesson is open.

**Steps**
1. At the start of the lesson the board shows the lesson's **join code**. He opens it with his phone's own camera (or opens the site, the same link every week). "The lesson now" says that the lesson is open and that attendance opens when the lecturer asks; meanwhile he can write questions and answer the quizzes.
2. When the lecturer takes attendance, the phone says "Attendance is open: scan the code on the board" and shows "Scan the code". He presses it.
3. He points the phone at the flickering code on the board. A frame lights up around the code.
4. After about 2 seconds the phone vibrates and **"You are registered"** pops up, with the lesson's name and the time. He presses "To my home page" and sees his **home page**: the course's name, his attendance in every lesson, the lessons with their recordings, summaries and transcripts, and the assignments.
5. His name appears on the lecturer's screen. Under his attendance one line says what was checked: "✓ your Google account · ✓ the live code on the board (a photo would not work) · ✓ one phone, one student".
6. He is done and may close the site. When the class photo is up, his home page says so in one line with one button: "The class photo is waiting for you" → use case 3.

**Otherwise**
- 1a. No lesson is open: the page says "No lesson is open right now" and has no scan button.
- 2a. The lecturer has not opened attendance yet: there is no scan button; the page says that attendance opens when the lecturer asks.
- 2b. He came after attendance was closed, or was away on reserve duty → use case 5 (he asks to be marked, with a note).
- 1b. The site says his account is not on the class list → use case 6.
- 3a. He sits far from the board: the phone says "move closer or zoom in"; he presses + or spreads two fingers.
- 4a. He points at a **photo** of the code that a friend sent: nothing is read. He is not registered.
- 4b. The code changed while the phone was sending (more than 10 seconds): "The code is no longer valid (it changes every 5 seconds). Scan again."
- 4c. His phone has no internet: "No internet connection, so the scan was not registered. Connect and scan again, or ask the lecturer to add you." → use case 5.
- 2c. His phone does not give the camera (the browser was not allowed it, or the site opened inside WhatsApp): the page says how to allow it on his kind of phone, or, when the browser may still ask, to press "Scan the code" again and choose "Allow"; and offers "🙋 My camera does not work – ask the lecturer to mark me", with the note written for him. The lecturer answers it in the live lesson (yes = marked by hand), or presses "Mark present" on his row ("joined, not registered"). (decision 88)
- 4d. He is already registered (he scans from a second device): "You are already registered for this lesson." Nothing changes.
- 6a. A second lesson on the same day (a lecture, then a tutorial): it is a new lesson. His phone shows "Scan the code" again and he registers again. The registration of the first lesson stays.

**At the end:** the lesson has one registration for this student, with the time. Nothing holds him on the page. He goes on to use case 3 when the class photo is up.

## 2. The lecturer takes attendance in the lesson

- **Who:** the lecturer. **Uses:** the classroom computer and the board; a phone to take the photo.
- **Before:** the class list is loaded (use case 12). **Target:** under one minute.

**Steps**
1. On the classroom computer he opens the site: his **home page**, with "A new lesson" (today's date is already written) and the cards of his lessons. He presses "Start lesson".
2. The lesson's **join code** appears: the students open the lesson with their phones' cameras, for questions and quizzes. He teaches.
3. When he wants attendance (the page suggests the end of the lesson) he presses **"Take attendance"**. Step 1, the class photo, opens: on his phone, in the same page, he presses "Take a photo now" and photographs the class. (On a computer the same button shows the computer's camera in the page; "Upload a photo from this device" takes a picture that was already taken.)
4. The system counts the people and draws a box on each. He looks, and presses "Save and show to students".
5. The flickering **attendance code** appears. He presses "Full screen", in the top corner of the code card: the code fills the screen.
6. The students register (use case 1). The list "Who is in the lesson" shows the whole class: who joined (opened the lesson), who registered, who is in the photo; the numbers "Joined" and "Registered" climb: "39/40", "38/40". The screen shows: "✓ Registered 38 · in the photo 38. They match."
7. He presses "Back" on the big code, and "Close attendance". The students mark themselves in the photo (use case 3). A green box is a student who marked himself; a yellow box is not marked yet.
8. When the lesson is over he presses "End the lesson" and answers "OK" to "End the lesson? After that nobody can register for it." Registration closes.

**Otherwise**
- 6a. **Mismatch:** "Mismatch: 38 registered, but only 32 were counted in the photo. Difference: 6." in red. In the list he sees who registered and has "Not marked in photo". He asks them, and presses "✗ Not there" on a registration if needed (the page asks first).
- 6b. More people than registrations: "40 people in the photo, 38 registered. 2 did not scan yet." He reminds the class.
- 5a. The count missed a person or boxed a bag: he taps the person to add a box, or taps the box to remove it ("Undo" takes a tap back).
- 5b. The automatic count did not work (no internet): he taps each person to add a box, or goes on without a photo.
- 3a. No photo this time: in step 1 he presses "No photo: show the attendance code".
- 4a. Students came in late: he takes another photo. Everyone marks himself again on the new photo.
- 2a. The network drops for a moment: the code on the board stays and is replaced when the network is back.
- 2c. He chose the gentle flicker and after a minute fewer than a third registered: under the code a button says so and brings back the strong (black and white) code in one tap.
- 8a. He forgot to end the lesson. When he opens the site later and the lesson is open for more than 20 minutes, the page asks: "The lesson ... is open since 10:00. Is this the same lesson?" with "Yes, go on" and "No. End it and start a new lesson". A lesson that is open for 6 hours is closed by itself.
- 1a. A lesson is already open when he opens the site: he sees it, not the "A new lesson" page. Two lessons are never open together; starting a lesson ends the one before it.

**At the end:** the lesson keeps who registered. The class photo is kept for one week for appeals (use case 5) and is then deleted by itself; four numbers stay (registered, in the photo, marked themselves, said "not in the photo"). The lecturer can press "Delete the photo now" earlier.

## 3. The challenge: a student marks himself in the class photo

- **Who:** a student. **Uses:** his phone.
- **Before:** he is registered in this lesson; the lecturer saved a class photo.

**Steps**
1. The class photo opens on his phone under "One thing left: mark yourself in the class photo".
2. He zooms in with + or two fingers and taps the box on himself.
3. The phone shows his box enlarged and asks "Is this you?". He presses "Yes, that's me".
4. The photo closes by itself. The page says "✓ You marked yourself in the photo. You are done; you may close the site."
5. For his classmates the same box is now green and cannot be chosen.

**Otherwise**
- 2a. His box is green (somebody else chose it), so he cannot choose it: he tells the lecturer. The lecturer taps the box, sees who chose it, and frees it. (Two students who tap the same free box in the same second: the second one is told "Someone already marked this box.")
- 2b. There is no box on him: he presses "No box on me – mark where I sit", taps his place and sends. The photo closes and the page says "Your request was sent to the lecturer. You are already registered; there is no need to wait for the answer." The lecturer sees the request on the photo and presses "Approve" or "Reject". When the AI is connected it first says whether a person is seen there.
- 2c. He is not in the photo at all: he presses "I can't find myself". The photo closes and the page says "The lecturer was told you could not find yourself in the photo. You are registered; the lecturer decides."
- 4a. He chose a wrong box: he presses "I chose wrongly, choose again", the photo opens, and he taps the right box. His first choice is removed.
- 1a. The lecturer took a new photo: every student marks himself again.
- 1b. He did not mark himself in the lesson: for one week after the lesson the photo still opens on his phone ("The lesson ... has ended. You can still mark yourself in the photo until ...").

**At the end:** his registration says that he marked himself. One student per box, one box per student. The photo never holds him: after every action it closes and one line says where he stands. One week after the lesson the photo and the boxes are deleted.

## 4. The lecturer makes the attendance report

- **Who:** the lecturer. **Uses:** a computer.
- **Before:** at least one lesson took place. **When:** after a lesson, or any time in the semester.

**Steps**
1. He opens "Attendance sheet".
2. He sees a table: a row for each student, a column for each lesson (V = scanned, M = added by hand), and a total.
3. Under the students he sees, for each lesson: registered, in the photo, and "✓" or "Mismatch". From the fourth lesson, above the table: "Needs attention": the students who came to less than 70% of the lessons, fewest first.
4. A lesson with a mismatch is written in red. He decides what to do about that lesson.
5. He presses "Download XLSX" and gets the same table as an Excel file.

**Otherwise**
- 3a. A lesson had no photo: the two lower rows are empty for that lesson.
- 4a. **He corrects a student** (decision 68): he clicks the student's cell in that lesson's column. A small box shows the student and the lesson, what is so now ("Scanned the code at 10:15" / "Marked present by hand" / "Not marked present in this lesson"), and two answers: "✓ Was there" and "✗ Was not there"; the answer of now says "now". "Was there" marks him by hand (M), and answers his waiting "I was there" too (use case 5); "Was not there" deletes the registration, a scan too. The count under the lesson and the student's own page change at once. "Close" or Esc change nothing.
- 5a. He wants everything (comments, polls, summaries, submissions): "Everything as ZIP".

**At the end:** the lecturer has the attendance of the whole course in one Excel file, and knows which lessons to look at.

## 5. "I was here": a student was not registered

- **Who:** a student and the lecturer.
- **Before:** the student has no registration in a lesson (no internet, a dead phone, came after the code, was away on reserve duty, the scan failed).

**Steps**
1. On his home page the student opens the lesson's card and presses **"I was there – ask to be marked"**.
2. He writes a short note ("I came after the code") and presses "Send to the lecturer". The card says "Request sent. Waiting for the lecturer."
3. On the lecturer's home tab, "Waiting for you" lists the request with its note (the tab shows "1"), and the lesson's card lights up: "🙋 Attendance requests: 1".
4. The lecturer presses "Approve" right there, also during another live lesson; or he opens the lesson, where under "Asked to be marked present" he reads the student's name, the time and the note, and presses "Approve".
5. The student is registered "by hand": he appears in the list with "Manual", in the sheet he gets M, and his card says "The lecturer marked you present." The light on the lesson's card goes out.

**Otherwise**
- 1a. The student tells the lecturer in person instead: the lecturer opens the lesson and presses "+ Add by hand"; a list of the students who are not registered opens; he types a part of the name and presses "Add". No e-mail is typed.
- 1b. With "+ Add by hand", every student is already registered: the list says so.
- 1c. He cannot ask now because attendance is open and he can still scan: the card has no "ask" button; he scans (use case 1).
- 1d. He opens the site in the lesson after attendance was taken and closed: "The lesson now" says "Attendance for this lesson was already taken" and has the button "🙋 I was there – ask to be marked", which opens step 1 on his home page.
- 4d. The lesson is live and on the board: projector mode hides the requests on the lesson's page; the lecturer answers them on the home tab.
- 4a. The lecturer wants to check first: for one week after the lesson the class photo is still on the lesson's page, with the boxes and who marked which. After a week only the numbers are there.
- 4b. The lecturer does not agree: he presses "Decline". Nothing is added; the student's card says "The lecturer did not approve the request." and he may ask again.
- 5a. A student was registered by mistake: the lecturer presses "Remove registration" on his row in the lesson and confirms, or clicks his cell in the sheet and answers "✗ Was not there" (use case 4, 4a).
- 4c. The lecturer marks the student from the sheet instead (use case 4, 4a): his waiting request is answered "yes" by the same click.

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
- 4a. Other students agree with a public comment: they tap 👍. Everyone sees how many, not who. The lecturer ticks "Most 👍 first": the question the class shares most stands on top.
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
- 1a. He wants his own question: he opens "My own question, or a quiz", types the question and 2 to 6 answers, and presses "Ask now".
- 3a. A student taps again: nothing changes. One answer per student.
- 5a. He does not want to wait: "Close and show results".
- 1b. He wants a quiz: he marks the correct answer and a time. Students get points; the board shows the first five.

**At the end:** the lecturer saw the answer of the class in seconds. The result is kept with the lesson.

## 9. The lecturer gets a summary and a report of a recorded lesson

- **Who:** the lecturer. **Uses:** a computer; the transcript file that Zoom saved next to the recording.
- **Before:** the lesson exists in SmartClass.

**Steps**
1. He opens the "Lesson summary" tab (the lesson that is open on the lesson tab is chosen; any other is in the list on top). In step 2 he presses "Upload a transcript file" and chooses the file.
2. At once he sees four numbers: minutes, words per minute, filler words per minute, repeated words per minute, and up to four tips ("Fast pace: 162 words per minute").
3. He presses "Summary for students". A short summary with the times of the chapters appears; when students wrote public questions in the lesson, it answers them from the lesson and lists the ones the lesson did not answer (no names). It is a **draft**: he reads it, fixes what he wants and presses "Publish to students"; then the students see it on the lesson's card (decision 89).
4. He presses "Report for the lecturer". On one screen he reads: what the lesson covered, what worked well, what to improve next time, what was not clear (with the time), what was promised and not done, language.
5. In "Over the semester" he sees the pace and the filler words of all his lessons, one line per lesson.

**Otherwise**
- 3b. A line of the published summary is wrong: "Edit", fix it, "Save the change"; or "Hide from students" (asked first). A draft he does not want: "Discard the draft".
- 1a. There is no transcript file: he presses "Record and transcribe here" during the lesson, or "Transcribe an audio file" with a short clip. The AI turns it into text.
- 3a. He pressed nothing in step 2 and only pasted the recording's link (step 1): the two buttons of step 3 wait, and the line above them says that the summary is made from the transcript, and that the link is for the students.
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
- 2a. He moves the deadline: "Update" → the date → "Save". Students who were late by the old time are now on time, and every student's card says "📅 The deadline moved: from … to …".
- 3a. After publishing he adds a file (data for the tests, a corrected sheet) or a note to the class ("in question 2 you may assume n > 0"): "Update" → "Add a file" or "Publish the note". The students see it on the assignment's card, the note marked "new" for two days; he can edit or delete a note and remove a file. (decision 87)
- 1a. The file is a scan with no text: the site says the students can open it, but the check will go by the title only.
- 4a. He writes a grade and a sentence of feedback: the student sees them.

**At the end:** the assignment is given the way it is given today: a PDF and a date. There is no AI on the lecturer's side.

## 11. A student submits and reads the AI's review of what he submitted

- **Who:** a student. **Uses:** a phone or a computer; his public GitHub repository, his files, or one PDF.
- **Before:** the lecturer published the assignment; the deadline has not passed.

**Steps**
1. On his course page he opens the assignment and pastes the link to his repository (and/or picks files, or one PDF).
2. He presses "Submit and get the AI review". The site shows "Submitted · On time".
3. Before the work goes to the AI, his ID numbers, e-mails, phone numbers and name are taken out of it (an idea of Maayan Cohen, a classmate).
4. In under a minute he gets the review of what he submitted: each requirement of the assignment marked Met, Partly or Missing, and where it was seen; what to fix (he may submit again until the deadline); notes on quality; how his work compares with the class; next steps; and a line saying what was taken out before the AI read it.
5. The review is kept for him: he reads it again later, on any of his devices.

**Otherwise**
- 2a. His repository is private: "The link is not a public GitHub repository. You can upload files instead."
- 2b. He wants a review before submitting: "AI check without submitting" reviews the work in the form; nothing is submitted.
- 2c. He submits after the deadline: "Late by 3 hours". The time is the server's, not the phone's.
- 2d. He submits again: the new submission replaces the old one, with the new time, and gets a new review.
- 4a. Few classmates checked so far: the comparison says that it is limited for now.
- 4b. He used his 5 reviews of today for this assignment: "No checks left today. Try again tomorrow." The submission itself is kept.
- 4c. The AI is not set up on this site: "Submitted ✓. The AI review does not work on this site yet."

**At the end:** the lecturer sees the submission, its time and its PDF. The review is the student's: the lecturer never sees it, and it is not a grade. Other students were compared only through one sentence each, with no names.

## 12. Before the first lesson: the class list

- **Who:** the lecturer. **Uses:** the participants file from Moodle (CSV or XLSX).

**Steps**
1. He signs in with his Google account and opens "Class list".
2. He chooses the Moodle file. The list shows the students and their e-mails.
3. Later in the semester he chooses a newer file: before anything is saved, the site says how many students and staff the file has, how many are new, and who is on the list and not in the file; he picks "Add and update (everyone else stays)" or "Replace the whole list".

**Otherwise**
- 2a. A student joins the course later: "Add a student by hand".
- 2b. A student left: "Remove" on his row.

**At the end:** only students on the list can sign in.

## 13. A student asks for more time for an assignment

- **Who:** a student and the lecturer.
- **Before:** the assignment has a deadline; the student has not submitted it.

**Steps**
1. On his home page, on the assignment's card, the student presses **"Ask for more time"**.
2. He writes a short note ("I was on reserve duty this week") and presses "Send to the lecturer". The card says "Your request for more time was sent. Waiting for the lecturer."
3. On the lecturer's "Assignments" tab, the assignment's row lights up: "🙋 More-time requests: 1". He presses it.
4. He reads the note. The new deadline is already filled in (the class's deadline + 3 days); he can change it. He presses "Approve with this date".
5. The student's card shows "You got more time, until …" and "Deadline: … · your own deadline". A submission until then is "On time", on his card and in the lecturer's list. The rest of the class keeps the class's deadline.

**Otherwise**
- 4a. The lecturer says no: "Decline". The card says "The lecturer did not give more time." and the student may ask again.
- 4b. The date chosen is not later than the class's deadline: the page says so, and nothing is saved.

**At the end:** one student has his own deadline; "late" is measured by it.

## 14. The lecturer opens a second course

- **Who:** the lecturer.
- **Before:** he teaches more than one course on the site.

**Steps**
1. On top of his page, the bar says "Course: Intro to Software Engineering". He presses **"+ New course"**, types "Linear Algebra" and presses "Create course".
2. The page opens again in the new course, on its "Class list" tab: "Course created. Next: its class list (here)." He loads the Moodle file of that course (use case 12).
3. Its lessons, assignments, attendance sheet and lecture times are its own. A student of the first course does not get its lessons.
4. To go back, he picks the first course in the bar; the page opens again in it, with its own lessons.

**Otherwise**
- 1a. A lesson is open when he changes the course: the page asks first; the lesson stays open.
- 3a. A student is in both courses: his home page opens on "All my courses", with the lessons and assignments of both, each with its course's name; a chip shows one course; "The lesson now" is the open lesson of any of them.
- 1b. A lesson is open when he makes the new course: the page asks first, as in 1a.
- 2a. Each course's band has its own colour, so the lecturer sees at once which course the page is in.

**At the end:** each course has its own lessons, assignments and class list; a student who is in both keeps one entry, with both courses.
