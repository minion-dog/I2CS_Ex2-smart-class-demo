# Scope of Work: SmartClass

Ex2, Introduction to Software Engineering, Ariel University · Team: Maor Kron, Noam Yaakov Ohayon
Submission: 30 November 2026 · Demo in class: 15 December 2026 (moved from 8 December)

This page says what we build, what we do not build, and how we know it worked.
It is written for any reader; no programming knowledge is needed.

## 1. The problem

In a normal lesson, in a school or a university:

- Checking who is in the room takes time. A code on the board is photographed and sent to friends at home.
- A shy student does not ask. The lecturer does not know that half the class is lost.
- A quick question to the class ("did you understand?") needs another tool and five minutes.
- A recorded lesson is long. Students do not watch it again, and nobody tells the lecturer how the lesson went.
- A student hands in homework without knowing if it answers what was asked. The grade is a surprise.

## 2. What we build

**One website for the lesson.** It opens from a link on any phone or computer. Nothing is installed.
It does five things:

| # | For the lesson | In one sentence |
|---|---|---|
| 1 | **Attendance** | Students scan a code on the board; the lecturer takes one photo of the class; the system counts the people and shows "registered 38, in the photo 32". |
| 2 | **Comments** | A student writes a short note ("I did not understand") during or after the lesson, with a name or without. |
| 3 | **Polls** | The lecturer asks the class a question with one tap; it closes by itself after two minutes. |
| 4 | **Recorded lesson** | From the text file that Zoom saves with a recording: a short summary for the students and a one-screen report for the lecturer. |
| 5 | **Homework check** | Before submitting, a student asks: "does my work answer the assignment?" and gets a list of what is met and what is missing, compared with the class. |

Who uses it: a **lecturer** (or teacher) and the **students** of his courses, in a physical lesson.

## 3. In and out

| In (we build it) | Out (we do not build it) |
|---|---|
| A website for the lecturer and for the students | An app to install (we tried an Android app; it is kept in a side branch, not part of this work) |
| Attendance for students who are **in the room** | Attendance for students on Zoom |
| Counting the people in a class photo | Recognising who is who by the face; a kept collection of pictures of people (a class photo is deleted one week after its lesson) |
| The attendance table as an Excel file | Connecting to Moodle, Zoom or the university's systems |
| A summary and a report from a lesson's text file (or a short recording) | Working on long video files |
| A homework check for the **student**, with no grade | A grade from the computer; a grading table (rubric); a batch check of a whole class's repositories for the checker |
| Several courses for a lecturer, one at a time on his page (since 30 Nov) | Groups inside a course; rules that separate the courses' students |
| Hebrew, with an English switch | Other languages |
| Free services only | Anything that costs money; notifications when the site is closed |

## 4. What success means

The work succeeded if all of these happen in the demo in class:

1. **Attendance takes under one minute:** the code is on the board, the students scan, the lecturer takes a photo, and the screen shows "registered N, in the photo M".
2. A **photo** of the code, sent to a friend, registers nobody.
3. The lecturer downloads the attendance table as an **Excel** file.
4. A comment written on a phone is on the lecturer's screen within **3 seconds**.
5. A poll starts with **one tap** and every phone in the room gets it.
6. A 3-minute lesson gets a summary that is read in under **two minutes**, and a report for the lecturer that fits **one screen**.
7. A student gets a check of his work in under **one minute**, with no grade.
8. **Every screen has one clear next step.** A lecturer starts a lesson with one button and adds a student by hand by his name, with no typing of e-mails. A student is done after one scan and may close the site.
9. A teacher who never saw the system runs a lesson using only the [teacher's manual](MANUAL_HE.md).

Minimum for a pass: items 1 to 3 (attendance is the main feature). Items 4 to 9 are what makes it a full tool.

## 5. What we hand in

| What | Where |
|---|---|
| The working website | https://minion-dog.github.io/I2CS_Ex2-smart-class-demo/ and the folder `web/` |
| The requirements (SRS) | [03_SRS.md](03_SRS.md) |
| The use cases | [04_USE_CASES.md](04_USE_CASES.md) |
| The design: components, classes, sequences | [05_COMPONENTS.md](05_COMPONENTS.md), [06_CLASS_DIAGRAMS.md](06_CLASS_DIAGRAMS.md), [07_SEQUENCE_DIAGRAMS.md](07_SEQUENCE_DIAGRAMS.md) |
| The tools we tested | [01_TOOLS_REPORT.md](01_TOOLS_REPORT.md) |
| How we test | [08_TESTING_STRATEGY.md](08_TESTING_STRATEGY.md) |
| Our decisions and the reasons | [11_DECISIONS.md](11_DECISIONS.md) |
| A manual for the teacher, with pictures | [MANUAL_HE.md](MANUAL_HE.md) |
| The demo plan and the conclusion | [10_DEMO_SCRIPT.md](10_DEMO_SCRIPT.md), [09_CONCLUSION.md](09_CONCLUSION.md) |

## 6. Steps on the way

| Date | Step | State |
|---|---|---|
| 8 Nov | First requirements; first website | Done |
| 9 Nov | Test on real phones: a normal code can be photographed, so the code was redesigned | Done |
| 15 Nov | Reading the code from the back of the room; first version of the documents | Done |
| 25 Nov | Class photo, polls, the AI service | Done |
| 28 Nov | All lectures read again; features 4 and 5 corrected; documents rewritten | Done |
| 29 Nov | Both pages reviewed as a first-time lecturer and student would use them; one day with two lessons run on separate devices; the live site became the real system; the gentle code tested on our phones, and the frame around the code | Done |
| 30 Nov | 22 classmates' repositories read, five ideas taken with credit; the anti-cheat made visible on the board; the gentle code made darker | Done |
| 30 Nov | The live ticket on every registered phone, and the lecturer's "Ticket check" on the board (decision 62) | Done, then taken out the same day |
| 30 Nov | After using the site: a lesson in two steps (join code, then "Take attendance"), "You are registered" as a pop-up, the photo test moved to the slides (decision 63); several courses (decision 64); the lecturer's home as a feed of lesson cards with lit notes, and requests with a note for attendance and more time (decision 65); one account on both sides (decision 66) | Done |
| 30 Nov | Submission | |
| 15 Dec | Demo in class | |

## 7. Rules we keep

- **No face recognition, and no kept collection of pictures of people.** The photo is used to count. It is kept for one week after the lesson, so that a student can appeal ("I was there"), and is then deleted by itself; only the numbers stay.
- **A student is done after the scan.** The site never holds him: marking himself in the photo can wait, up to a week.
- **A person decides, not the computer.** The system counts and shows a mismatch; the lecturer decides what to do about it.
- **A student is identified by the account of his own phone** (the e-mail on the class list). Nobody types a password into the site.
- **The computer never grades.** The homework check says what is missing; the lecturer gives the grade.
- **A student's homework check is private.** The lecturer does not see it.
- **The lecturer's report is private.** Students do not see it.
- **No cost.** Every service we use is free.

## 8. Risks

| Risk | How likely | How bad | What we do about it |
|---|---|---|---|
| A phone does not read the code in the real room (glare on the board, an old camera, a far seat) | Medium | High: no registration for that student | "Full screen" in the code card's corner; + on the phone; and the lecturer adds the student by his name in one tap. A second AI that reviewed our design named this as our weakest point (29 Nov) |
| No internet in the classroom | Low | High: nothing works | The local server on the lecturer's laptop (plan B), tested with separate devices |
| The AI service is slow or down in the demo | Medium | Medium: no summary, no check | The numbers and tips of a lesson need no AI; a lesson prepared in advance; the limit of the free tier is 5 checks a student a day |
| The count of people is wrong (faces looking down, a bag) | High | Low | The lecturer fixes boxes by tapping; a difference of up to 3% is not a mismatch; a person decides |
| A student cheats with a live video call | Low | Low | He has no box in the class photo, and the count is one short |
| The real mode (Firebase) is switched on too late to try with the class | Medium | High for the demo | The setup guide lists the three steps; the full day was run on the local server; the [demo script](10_DEMO_SCRIPT.md) has a plan B (the local server on our laptop) and a screen recording that we make the day before |
| A lecturer finds the screens hard | Medium | High: he will not use it | One clear next step on every screen; words on every button; the manual with pictures; both pages were walked through as a first-time user |

## 9. What already exists

| Tool | What it does | What is missing for our lesson |
|---|---|---|
| Moodle attendance | A list the lecturer fills, or a code | A code can be photographed and sent; no check against the room |
| Kahoot, Mentimeter | Polls and quizzes | A separate site and account; no link to attendance or to the lesson |
| Zoom's summary | A summary of a recorded meeting | Nothing for the lecturer about how the lesson went |
| GitHub Classroom | Collects homework and runs tests | Tests must be written for every assignment; no reading of the requirements |

SmartClass puts the five things in one place, and adds the one thing none of them has: the count of people in the room next to the count of registrations.
