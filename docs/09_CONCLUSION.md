# Conclusion: SmartClass

## 1. What we built

One website for a physical lesson, with the five features of the assignment:

| Feature | What works |
|---|---|
| Attendance | A lesson in two steps: a plain join code from the start, and "Take attendance" when the lecturer chooses (one class photo, then a flickering code that a photo cannot copy); "registered 38 · in the photo 32"; "You are registered" pops up and takes the student home; each student marks himself and is never held by the site; the lecturer adds a student by his name, and a student who missed the code asks to be marked, with a note; an Excel sheet with a mismatch mark per lesson and "needs attention" under 70%, where a click on a student's lesson changes his attendance ("was there" / "was not there"); a phone that does not give its camera is told how to allow it and may ask the lecturer to mark it |
| Comments | With a name or without, for everyone or for the lecturer, during the lesson or only after it; 👍 "me too", and the lecturer can show the most 👍 first; an Excel file |
| Polls | One tap on a ready question; closes after two minutes; live counts on the board; after the lesson each question keeps its results, and the AI says in one sentence what to explain again |
| Recorded lesson | Zoom's text file in; a short summary for students that also answers the questions they wrote in the lesson, and a one-screen report for the lecturer out; pace and filler words counted with no AI; the recording's link on the students' course page; the lecturer reads and fixes the AI's summary before publishing it to the students |
| Homework | The lecturer gives a PDF and a date; every submission gets the AI's review, kept for the student only, with no grade, compared with the class without names; the student's ID, e-mail, phone and name are taken out before the AI reads the work; a student asks for more time with a note, and a yes gives him his own deadline; after publishing, the lecturer changes the name and the deadline (the class is told it moved), adds and removes files, and publishes notes to the class |
| The student's home page | Where he lands after the scan: his attendance in every lesson, each lesson's recording, summary, transcript and questions, and the assignments; all his courses together when he is in several (a chip shows one) |
| The lecturer's home page | A tab of its own: "Waiting for you" (every request, answered there), a new lesson, and one feed of his lessons, a card each, with notes that light up when something waits; a course bar for a lecturer of several courses; projector mode keeps private notes and requests off the board during a live lesson |

## 2. How we know it works

| Check | Result |
|---|---|
| Logic tests | 174 of 174 |
| Rules tests, including 40 automatic students at once | 25 of 25 |
| The real store and Firebase's rules on Google's own emulator (a whole lesson with ten accounts, every cheat, requests, a second course, who joined, editing a comment) | 301 checks on GitHub |
| The live site's real mode on four devices, Google replaced by stand-ins | 19 of 19 checks |
| Automatic lessons in a real browser (a lecturer and students, the camera replaced by a picture of the board) | 105 of 105 checks |
| One day with two lessons on separate devices and the real local server | 19 of 19 checks |
| The class photo pop-up, the home pages, the AI's review (no ID reaches the AI), requests, more time, several courses, the summary tab, the sheet | 83 of 83 checks |
| Every control on a phone-size screen can be reached | 33 of 33 checks |
| An update of the site in a browser that still holds the old version | 4 of 4 checks |
| Thirty-eight planted bugs | 38 of 38 caught |
| Accessibility check (axe-core, WCAG 2.2 A and AA), 22 screens in two looks | 44 screens, 0 violations |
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
| One code from the start of the lesson; a button on the board that showed what a photo of it gives; a live ticket on the phones (30 Nov, morning) | A join code from the start and the attendance code when the lecturer takes attendance; the photo test moved to the presentation; the live ticket taken out | Maor used the site at noon: joining and registering are two things; the board should show the code and what to do; the ticket "looks bad and does nothing that actually helps" |
| One course; a list of earlier lessons | Several courses (a Decorator over the store); a feed of lesson cards with lit notes; requests with a note | "A teacher can also teach more than one course"; the lecturer sees where something waits without opening every lesson |
| Attendance changed only inside its lesson ("+ Add by hand", "Remove") | Also from the sheet: a lesson's cell asks "was he there?" (decision 68) | Maor, 30 Nov: "as a teacher I should be able to change someone's status if he was there or no"; the sheet is where a lecturer looks at attendance |

The full list, with dates and costs: [decision log](11_DECISIONS.md).

## 4. Limits, said openly

- **A student in the room can still help a friend cheat** by showing him the code live on a video call that keeps the flicker. The friend then has no box to mark in the class photo, and the lecturer sees "registered 38 · in the photo 37".
- **The flicker is not pleasant to look at.** It is on the board for the attendance minute only, and the lecturer can switch to a gentler one: black squares on a dark grey ground, a step of 6.5% of white, so by WCAG 2.3.1 it is not a flash (decisions 55 and 56); if few students register with it, the board offers the strong code (decision 57). Before it: grey on white (decision 36), which real phones did not read, then yellow on pale yellow and blue on a softer blue (decisions 51 and 53), which Maor's phone saw as one flat colour: a phone's camera smooths small differences of colour, and sees brightness best. The gentle code was read by the simulated colour camera and by a real browser, not yet by real phones in a real class; until then black is the default. We did not test it with people who are sensitive to flicker; a student who should not look at it tells the lecturer and is added by hand.
- **The count of people is not exact.** Faces that look down are missed; the lecturer taps to add them. A difference of up to 3% is not a mismatch.
- **The real system is one day old.** Since 29 Nov the live site is the real system (Google sign-in, Firebase). Its rules run on Google's emulator on every push; a full class of real phones on it was not tried yet. The AI runs through our Cloudflare Worker since 30 Nov (afternoon): it refuses a request with no sign-in, and it answered a signed-in lecturer from the live site; a whole lesson's summary and a student's check were not yet run there ([setup guide](SETUP_HE.md)).
- **One phone, one student is a light lock.** A cleared browser or a private window gives a phone a new number; the class photo is the stronger check.
- **Rules are published by hand.** Every change of `firestore.rules` must be published in the Firebase console (the rules of 30 Nov were published that afternoon and evening, the last at 18:04, for who joined a lesson and editing a comment); the emulator on GitHub tests the file, not what is published.
- **The new AI requests of 28 Nov** (summary with chapter times, the lecturer's report, the student's check) were tested with faked answers; with the real AI only short ones went through. On 30 Nov Google's main model said "high demand" to every request, so the AI Worker now asks other models and Groq last (decision 90). A short summary (23 s) and a short recording (4.5 s) then worked on the live site; whole lessons are still to be run.
- **Courses share one site.** All lecturers see all courses, and the rules know a student of the site, not of a course. No groups inside a course.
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
- **A defence nobody sees does not count in a demo, and the board is not the place to explain it.** The code was safe against a photo from the first week, but nothing showed it. A test that tries a normal QR reader on the board's own picture says more than the tests behind it; after using the site, we moved it from the board to a slide: the screen the class looks at should show the code and what to do.
- **A new feature can be a step back.** The live ticket worked and was tested, and it was taken out the same day: it looked bad and did not help a real lecturer. A Decorator let us add courses without touching a page or a store.
- **Read what the others built.** Reading 22 classmates' repositories gave us five ideas, each credited: the strong code offered when the gentle one is not read, the students' questions in the summary, "needs attention", the most 👍 first, and CSV cells that cannot run as formulas.
- **AI writes fast, so the checks are our job.** Every step the AI did is in [AI_USAGE.md](AI_USAGE.md), with how we checked it.

## 6. If we continue

1. Switch the real mode on and run one real lesson with our class (the two-device day passed on the local server; Firebase's own rules still need one live run).
2. Run the same homework check over a list of repositories, for the checker.
3. Groups (lecture and tutorial) in one course.
4. **"Find me", on the student's own phone only** (our idea of 29 Nov, not built). A student who cannot find himself in the class photo takes a picture of himself. His phone compares it with the faces in the photo and suggests a box; he confirms as today. The picture is deleted at once, and nothing leaves the phone, so no collection of faces exists anywhere. Why it is not in this version: the lecturer ruled out recognising faces (4, 11 and 15 Nov); faces in a class photo are small, so wrong suggestions are likely; and a student already has the zoom, "there is no box on me", and the lecturer's list of names.
5. **The lecturer sees the refused tries** (an idea of nilco142199-wq, a classmate): an old code (a photo), a second account on a phone. Each refused phone would write one line that only the lecturer reads; this needs a new rule in Firestore, so we left it for after the deadline.
6. **A surprise second check during the lesson** (SALDMAN, inonsh01): the code shows again at a moment the lecturer picks; who scanned before but not now "left early". Taking attendance at the end (decision 63) already leaves out who left early; a check that records who left needs a new rule in Firestore, like item 5.
7. **Rules per course**: a student of one course should not read another course's lessons. It needs the course in every rule of a lesson.
