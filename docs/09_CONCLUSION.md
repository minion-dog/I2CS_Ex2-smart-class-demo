# Conclusion: SmartClass

## 1. What we built

One website for a physical lesson, with the five features of the assignment:

| Feature | What works |
|---|---|
| Attendance | A flickering code that a photo cannot copy, with a button that shows the class what a photo of it gives (nothing); one class photo; "registered 38 · in the photo 32"; each student marks himself and is never held by the site; a live ticket on every registered phone (the lesson's colour and shape, a running clock) that the lecturer checks by eye with "Ticket check"; the lecturer adds a student by his name; an Excel sheet with a mismatch mark per lesson and "needs attention" under 70% |
| Comments | With a name or without, for everyone or for the lecturer, during the lesson or only after it; 👍 "me too", and the lecturer can show the most 👍 first; an Excel file |
| Polls | One tap on a ready question; closes after two minutes; live counts on the board |
| Recorded lesson | Zoom's text file in; a short summary for students that also answers the questions they wrote in the lesson, and a one-screen report for the lecturer out; pace and filler words counted with no AI; the recording's link on the students' course page |
| Homework | The lecturer gives a PDF and a date; every submission gets the AI's review, kept for the student only, with no grade, compared with the class without names; the student's ID, e-mail, phone and name are taken out before the AI reads the work |
| The student's course page | Where he lands after the scan: his attendance in every lesson, each lesson's recording, summary, transcript and questions, and the assignments |

## 2. How we know it works

| Check | Result |
|---|---|
| Logic tests | 141 of 141 |
| Rules tests, including 40 automatic students at once | 23 of 23 |
| The real store and Firebase's rules on Google's own emulator (a whole lesson with ten accounts, and every cheat) | 236 checks on GitHub |
| The live site's real mode on four devices, Google replaced by stand-ins | 18 of 18 checks |
| Automatic lessons in a real browser (a lecturer and students, the camera replaced by a picture of the board) | 82 of 82 checks |
| One day with two lessons on separate devices and the real local server | 19 of 19 checks |
| The class photo pop-up, the course page and the AI's review (no ID reaches the AI) | 31 of 31 checks |
| Every control on a phone-size screen can be reached | 33 of 33 checks |
| An update of the site in a browser that still holds the old version | 4 of 4 checks |
| Twenty-seven planted bugs | 27 of 27 caught |
| Accessibility check (axe-core, WCAG 2.2 A and AA), 12 screens in two looks | 24 screens, 0 violations |
| A photo, joined photos, a film sent to a friend | Never registered |
| Real phones | The scanner reads the code; a normal camera sees blur |

Details: [testing strategy](08_TESTING_STRATEGY.md).

## 3. What we planned and what we did

| We planned | We did | Why |
|---|---|---|
| A code that changes every 30 seconds | A code that flickers and changes every 5 seconds | Our own test: a photo of a changing code still registered a friend |
| "In class" by location, Zoom students by a number | Only students in the room; no location | Location proved nothing; a number can be forwarded; the code cannot be read through Zoom |
| The lecturer presses "review all" on the homework | The student checks his own work before submitting | We read all the lectures again on 28 Nov: the lecturer described a self-check, and an assignment is given as a PDF and a date |
| A summary of the lesson for students | A summary for students **and** a report for the lecturer | Lecture of 11 Nov: feature 4 is meant to improve the lecturer |
| The class photo kept with the lesson | Kept one week for appeals, then deleted by itself | No kept collection of people's pictures; an appeal still has something to look at |
| The student marks himself and waits on the photo page | "You are registered": done after the scan; the photo closes by itself | Our own test on a phone: it was not clear that one may leave |
| A public demo until the end; the lecturer made by hand in the database | From 29 Nov the live site is the real system (the demo is one button); lecturers are added by e-mail on the site; one phone registers one student per lesson | We began testing with real accounts and phones; the lock per device was another team's idea, done our way |
| "Mark by hand" with the student's e-mail | A list of names, one tap | A lecturer knows names |
| A website and an Android app | A website | Twice the code for no requirement |

The full list, with dates and costs: [decision log](11_DECISIONS.md).

## 4. Limits, said openly

- **A student in the room can still help a friend cheat** by showing him the code live on a video call that keeps the flicker. The friend then has no box to mark in the class photo, and the lecturer sees "registered 38 · in the photo 37".
- **The flicker is not pleasant to look at.** It is on the board for the attendance minute only, and the lecturer can switch to a gentler one: black squares on a dark grey ground, a step of 6.5% of white, so by WCAG 2.3.1 it is not a flash (decisions 55 and 56); if few students register with it, the board offers the strong code (decision 57). Before it: grey on white (decision 36), which real phones did not read, then yellow on pale yellow and blue on a softer blue (decisions 51 and 53), which Maor's phone saw as one flat colour: a phone's camera smooths small differences of colour, and sees brightness best. The gentle code was read by the simulated colour camera and by a real browser, not yet by real phones in a real class; until then black is the default. We did not test it with people who are sensitive to flicker; a student who should not look at it tells the lecturer and is added by hand.
- **The count of people is not exact.** Faces that look down are missed; the lecturer taps to add them. A difference of up to 3% is not a mismatch.
- **The real system is one day old.** Since 29 Nov the live site is the real system (Google sign-in, Firebase). Its rules run on Google's emulator on every push; a full class of real phones on it was not tried yet, and the AI still needs our one-time Worker step ([setup guide](SETUP_HE.md)).
- **One phone, one student is a light lock.** A cleared browser or a private window gives a phone a new number; the class photo is the stronger check.
- **The ticket check is by eye.** In a big hall the lecturer sees colours and raised phones, not every clock, and a phone does not show whose it is. It stores nothing, so it proves nothing later; the photo and the sheet do that.
- **The new AI requests of 28 Nov** (summary with chapter times, the lecturer's report, the student's check) were tested with faked answers and not yet with the real AI.
- **One course, one lecturer.** No groups, no several courses.
- **The checker's batch check** of a whole class's repositories was asked for in a lecture and is not built.

## 5. What we learned

- **Read what the client said, all of it.** On 28 Nov we read every lecture again and found that two of the five features were built for the wrong user. Fixing the documents first made the code change small.
- **Writing a use case finds bugs.** Writing "the student has no internet" showed that the phone said "registered" when it was not.
- **Test like a cheater and like a crowd.** A photo attack changed the code's design; 40 automatic students found a limit of 5 connections.
- **Less is easier to defend.** Removing the Android app and the lecturer's AI review made the project smaller and each part clearer.
- **Use it as the user would, on the user's device.** Every test passed, and still a student did not know whether he could leave, and a lecturer needed an e-mail to add a name. We found it only by using a phone like a student. Then we wrote tests for exactly that.
- **A test that starts clean does not test an update.** Every suite passed, on our computer and on GitHub, and two minutes after we published no button worked on the one browser that mattered: it still held files of the old version and mixed them with the new ones. All our tests began with an empty browser. Now one suite begins with yesterday's version in the browser, and the site repairs a mixed page by itself.
- **Make the pictures of the manual by a script.** The pictures showed that the "big code" was small. A picture taken by hand a month ago would not have.
- **Decide who decides.** The computer counts and flags; a person decides. This made the rules simple.
- **A defence nobody sees does not count in a demo.** The code was safe against a photo from the first week, but nothing on the screen showed it. One button that tries a normal QR reader on the board's own picture, in front of the class, says more than the tests behind it.
- **Read what the others built.** Reading 22 classmates' repositories gave us five ideas, each credited: the strong code offered when the gentle one is not read, the students' questions in the summary, "needs attention", the most 👍 first, and CSV cells that cannot run as formulas.
- **AI writes fast, so the checks are our job.** Every step the AI did is in [AI_USAGE.md](AI_USAGE.md), with how we checked it.

## 6. If we continue

1. Switch the real mode on and run one real lesson with our class (the two-device day passed on the local server; Firebase's own rules still need one live run).
2. Run the same homework check over a list of repositories, for the checker.
3. Groups (lecture and tutorial) in one course.
4. **"Find me", on the student's own phone only** (our idea of 29 Nov, not built). A student who cannot find himself in the class photo takes a picture of himself. His phone compares it with the faces in the photo and suggests a box; he confirms as today. The picture is deleted at once, and nothing leaves the phone, so no collection of faces exists anywhere. Why it is not in this version: the lecturer ruled out recognising faces (4, 11 and 15 Nov); faces in a class photo are small, so wrong suggestions are likely; and a student already has the zoom, "there is no box on me", and the lecturer's list of names.
5. **The lecturer sees the refused tries** (an idea of nilco142199-wq, a classmate): an old code (a photo), a second account on a phone. Each refused phone would write one line that only the lecturer reads; this needs a new rule in Firestore, so we left it for after the deadline.
6. **A surprise second check during the lesson** (SALDMAN, inonsh01): the code shows again at a moment the lecturer picks; who scanned before but not now "left early". The ticket check (decision 62) already lets the lecturer look at any moment, and stores nothing; a check that records who left needs a new rule in Firestore, like item 5.
