# Main components: SmartClass

One website with two pages (lecturer, student). The pages hold no rules: they call the **logic**
(pure functions, tested with no browser) and the **data layer** (one interface, three stores).

```mermaid
flowchart TB
    subgraph SITE["The website (web/) - plain HTML, CSS, JavaScript"]
        direction TB
        PAGES["<b>Pages</b> (js/ui)<br/>sign-in · lecturer · student"]
        LOGIC["<b>Logic</b> (js/core) - no screen, no network<br/>the code · class photo · sheet + Excel<br/>polls · transcript numbers · homework rules · ZIP<br/>course page · courses · requests · personal details out"]
        AI["<b>AI door</b> (js/ai)<br/>one place that calls the AI<br/>prompts · GitHub reader · people finder"]
        DATA["<b>Data layer</b> (js/data) - one interface<br/>FirebaseStore · LanStore · FakeStore<br/>seen through one course (CourseScope)"]
        PAGES --> LOGIC
        PAGES --> AI
        PAGES --> DATA
        AI --> LOGIC
        DATA --> LOGIC
    end
    subgraph OURS["Small services we wrote"]
        WORKER["<b>AI Worker</b> (worker/)<br/>holds the AI key"]
        LAN["<b>Local server</b> (server/)<br/>plan B: no internet in class"]
    end
    subgraph FREE["Free services we use"]
        FB[("Firebase<br/>sign-in + database + rules")]
        GEM["Google Gemini<br/>text + speech"]
        GH["GitHub<br/>public repositories"]
        MP["MediaPipe model<br/>finds people in a photo"]
    end
    DATA --> FB
    DATA --> LAN
    AI --> WORKER
    WORKER --> GEM
    WORKER -. "who is asking?" .-> FB
    AI --> GH
    AI --> MP
```

## 1. The components

| Component | What it is responsible for | In | Out | Files |
|---|---|---|---|---|
| **Pages** | What the user sees and taps. No rules of their own. | taps, camera frames, files | calls to the logic and the data layer | `web/*.html`, `web/js/ui/` |
| **The code** | What each square of the code shows in each moment, and how a film of it is read. A photo gives nothing. | text of the code; camera frames (the engine looks at their brightness, and at their blue both ways: yellow is dark in one, blue in the other) | squares to draw; the text read | `core/noisyqr.js`, `core/payload.js`, `core/scan-engine.js`, `core/frame.js`, `core/guide.js` |
| **Class photo** | Boxes on people, registered against counted, who may take which box, the one next step of a student, how long the photo is kept (a week) and what stays after it (numbers only). | boxes, registrations | counts, mismatch, the student's next step | `core/faces.js` |
| **Lesson times** | A lesson opens by itself at its weekly time; one lesson is open at a time; a lesson that nobody ended is closed after 6 hours. | the timetable, the lessons, the clock | the lesson to open, the lessons to end | `core/schedule.js` |
| **Sheet + Excel** | The attendance table, the check rows, the comments table; what the lecturer's "was there / was not there" in a cell writes (decision 68); writing `.xlsx` and `.zip` with no library. | class list, lessons, registrations | rows; file bytes | `core/sheet.js`, `core/xlsx.js`, `core/archive.js`, `core/classlist.js` |
| **Polls** | A question, 2 to 6 answers, optional correct answer and time, points, bars; each question's results after the lesson and the question understood least (decision 74). | answers with times | counts, scores, results | `core/quiz.js` |
| **Transcript numbers** | Reads a transcript file, counts pace and filler words, gives tips from fixed limits, removes names. | file text | cues, numbers, tips, text with "Speaker 1" | `core/transcript.js` |
| **My courses** | One card per course with a live lesson, its students, the lessons held, the average share registered, the open assignments (decision 86). | courses, lessons, assignments, class list | cards | `core/overview.js` |
| **What the class asked** | Puts each public question of a student at its minute of the lesson with its reactions, finds the busiest five minutes, and writes the lines the lecturer's report reads (decision 84). | comments, reactions | rows, the busiest stretch, lines with no names | `core/timeline.js` |
| **A recording in pieces** | Cuts a whole lesson's sound into pieces of about five minutes, each cut in the quietest moment near its place, mixes the channels into one and writes each piece as a WAV (decision 81). The browser opens the file and the AI transcribes each piece (`ui/recorder.js`). | the sound's samples | cut points, one channel, a WAV file | `core/audio-pieces.js` |
| **Homework rules** | Deadline, on time or late, 5 checks a day, reading the AI's check safely. | dates, the AI's answer | time left, late by, the check as a table | `core/assignments.js` |
| **Changes after publishing** | An assignment's notes to the class (a moved deadline is one), its files' names, which notes are new, which files a browser opens or downloads (decision 87). | the assignment, a file picked, the time | the new list of notes, a file's record, "new" or not | `core/assignment-updates.js`, `ui/asg-view.js` |
| **The course page** | A student's attendance in every lesson and the numbers on top, which page he lands on, a recording link that can only be a web link, what is still to submit, a review that is kept only when it is one. | lessons, my records, assignments | the rows of the course page, the page to show | `core/course.js` |
| **Courses** | Which course a lesson, an assignment or a student is in (none = the first course); saving one course's class list without touching the others; the course a page opens in (decision 64). | lessons, assignments, class-list entries | the course of each, what to write | `core/courses.js` |
| **Requests with a note** | "I was there" and "more time": the note, where a request stands, who may ask, the student's own deadline after a yes, and the lit notes of a lesson's card on the lecturer's home (decision 65). | requests, comments, the lesson, the assignment | the state in words, the deadline, the notes to light | `core/requests.js` (the student's box: `ui/asks.js`) |
| **Personal details out** | Before a student's work reaches the AI: ID numbers (with the check digit, or after an ID label), e-mails, phone numbers and his name are replaced by tags, and counted (idea of Maayan Cohen). | the work's text, the student | the clean text, what was taken out | `core/privacy.js` |
| **AI door** | The only place that calls the AI. Finds where the key is, builds the requests. | a prompt, a recording, a photo | the AI's text | `ai/ai.js`, `ai/gemini.js`, `ai/prompts.js` |
| **GitHub reader** | Reads the files of a public repository: README first, up to 25 files, no build folders. | a repository link | file names and texts | `ai/github.js` |
| **People finder** | Finds people in the class photo, in the browser; adds the AI's boxes when it is connected. | a photo | boxes | `ai/facefind.js` |
| **Data layer** | Everything that is saved or read. One interface, so the pages do not know which store is behind it; a wrapper adds the course the page works in (Decorator, decision 64). | calls from the pages | saved data; live updates | `data/store.js` + three stores + `data/course-scope.js` |
| **Security rules** | Who may read and write what. They are the "server" on the free plan. | every read and write | allow or refuse | `firestore.rules` |
| **AI Worker** | Keeps the AI key where no browser sees it. Checks who asks: the lecturer may ask anything; a student only a homework check, 5 a day. | a request with the user's sign-in | the AI's answer, or a refusal | `worker/src/index.js` |
| **Local server** | The same rules on the lecturer's computer, for a room with no internet. | sign-in, actions | each user's own view of the data | `server/server.py` |

## 2. The interfaces between them

**Pages → data layer** (the same calls on all three stores):

| Group | Calls |
|---|---|
| Sign-in | `onAuth`, `signInGoogle`, `signOut` |
| Courses (since 30 Nov) | `watchCourses`, `watchCourse`, `saveCourse`, `createCourse`; `course`, `canCourses` |
| Class list, timetable | `saveRoster`, `listRoster`, `saveSchedule`, `loadSchedule` (of the page's course) |
| Lesson | `createSession`, `updateSession`, `endSession`, `forgetPhoto`, `watchSessions` |
| Attendance | `publishCode`, `markMe`, `setAttendance`, `watchAttendance`, `loadAttendance`, `joinLesson`, `watchJoins` (decision 80; not on the local server) |
| Class photo | `savePhoto`, `watchPhoto`, `chooseFace`, `watchTakenFaces`, `requestBox`, `resolveBoxRequest`, `freeFace` |
| Comments | `addComment`, `editComment`, `deleteComment` (decision 85; not on the local server), `watchComments`, `react`, `watchReactions` |
| Polls | `createQuiz`, `setQuizState`, `answerQuiz`, `watchQuizzes`, `watchQuizAnswers`, `loadQuizKey` |
| Recorded lesson | `addTranscript`, `clearTranscript`, `watchTranscript`, `saveCoach`, `loadCoach` |
| Homework | `createAssignment`, `updateAssignment`, `assignmentPdf`, `watchAssignments`, `submit`, `watchSubmissions`, `updateSubmission`, `takeCheck`, `watchChecks`, `classDigest`, `saveDigest` |
| Requests with a note (since 30 Nov; not on the local server) | `askAttendance`, `watchMyAsk`, `watchAsks`, `answerAsk`, `askExtension`, `watchMyExtension`, `watchExtensions`, `answerExtension`; `canAsk` |

**Pages → AI door:** `initAi(store)`, `aiReady()`, `chat(messages, {json})`, `transcribe(audio)`, `see(prompt, photo)`.

**Site → AI Worker:** one `POST` with the user's sign-in token and the request. Answers: the AI's answer, `401` (not signed in), `403` (not the lecturer and not a homework check), `429` (too many).

**Site → local server:** `POST /api/signin`, `GET /api/state` (the user's own view), `POST /api/action` (one action, checked by the same rules), `GET /api/pdf`.

## 3. Where the data lives

| Mode | When | Where the data is | Who checks the rules |
|---|---|---|---|
| Firebase | A real course | Google's database | `firestore.rules`, on Google's side |
| Local server (`?lan=1`) | A room with no internet; tests with real phones | A file on the lecturer's computer | `server/server.py` |
| Demo (`?demo=1`) | Trying the site alone, with a sample class that registers, marks itself and answers; the automatic browser test | The browser of that one computer | `fake-store.js` (same checks, no security) |

The AI key is in one of three places, best first: the AI Worker (no browser ever holds it); the database, readable by the lecturer only; a file on our own computer that is never uploaded.

## 4. Why it is built this way

- **Pages, logic and data are separate.** The logic is tested with no browser (96 tests). The pages were tested on real phones before the cloud database existed, by changing only the store.
- **No server of our own in the real course.** The free plan has no server code; the rules do every check that matters (who, once, with a real code, in time).
- **A person decides.** The computer counts and compares; a mismatch, a taken box or a missing box goes to the lecturer.
- More reasons, with dates: [decisions](11_DECISIONS.md).
