# Low-level design: classes and data

Three diagrams that we really use: what is stored, the data layer, and the classes of the code on the board.
The rest of the logic is plain functions; they are listed in a table with their tests (section 4).
All names are the names in the source.

## 1. What is stored

```mermaid
classDiagram
    direction LR
    class Course {
        id
        name
    }
    class Student {
        email
        first
        last
        id
        courses
    }
    class Lesson {
        id
        title
        course
        startedAt
        endedAt
        attendanceOpen
        commentsLive
        summary
        headcount: v, count, inPerson, confirmed, notFound
    }
    class Request {
        email
        name
        note
        status: pending, ok or no
        until
        at
    }
    class Code {
        token
        createdAt
    }
    class Registration {
        email
        status: present or manual
        scannedAt
        face
        photoV
    }
    class ClassPhoto {
        v
        image
        boxes: id, x, y, w, h
    }
    class Comment {
        text
        visibility: public or private
        authorName or none
        createdAt
    }
    class Poll {
        title
        questions: q, options, seconds
        state
    }
    class Answer {
        uid
        index
        option
        at
    }
    class TranscriptPiece {
        index
        text
    }
    class LecturerReport {
        stats
        report
    }
    class Assignment {
        title
        course
        requirements
        dueAt
        pdf
    }
    class Submission {
        email
        repoUrl
        files
        receivedAt
        grade
        feedback
    }
    class ClassSentence {
        line
    }
    Lesson "1" *-- "many" Code : hidden from students
    Lesson "1" *-- "many" Registration
    Lesson "1" *-- "0..1" ClassPhoto : deleted a week after the lesson
    Lesson "1" *-- "many" Comment
    Lesson "1" *-- "many" Poll
    Poll "1" *-- "many" Answer
    Lesson "1" *-- "many" TranscriptPiece : no names
    Lesson "1" *-- "0..1" LecturerReport : lecturer only
    Student "1" --> "many" Registration
    Assignment "1" *-- "many" Submission
    Assignment "1" *-- "many" ClassSentence : anonymous
    Student "1" --> "many" Submission
    Course "1" o-- "many" Lesson
    Course "1" o-- "many" Assignment
    Student "many" --> "many" Course
    Lesson "1" *-- "many" Request : I was there
    Assignment "1" *-- "many" Request : more time
```

- `Registration.face` and `photoV` say which box the student marked on which photo. A week after the lesson the photo is gone, so they only say "he marked himself".
- `Lesson.headcount` is what stays of the photo: numbers. `Lesson.photoUntil` is the day the photo is deleted (the lesson's end + 7 days).
- A lesson, an assignment or a student with no `course` belongs to the first course, `main` (everything from before 30 Nov); its name stays in `config/course`. A `Request` is one per student: `asks/{e-mail}` under a lesson, `extensions/{e-mail}` under an assignment; `until` is the student's own deadline when the lecturer gave more time.
- A student's homework check is not in the diagram: it is kept on his own device.

## 2. The data layer

One interface, three stores. `store.js` picks one by the address of the page (Strategy), and wraps it in `scopeToCourse` (Decorator, since 30 Nov): the same methods, seen through one course at a time.

```mermaid
classDiagram
    direction TB
    class Store {
        <<interface>>
        kind
        onAuth(cb)
        signInGoogle()
        createSession(title)
        endSession(id, headcount, photoUntil)
        forgetPhoto(id, headcount)
        publishCode(sid, token)
        joinLesson(sid)
        markMe(sid, rec)
        savePhoto(sid, photo)
        chooseFace(sid, v, face)
        addComment(sid, c)
        editComment(sid, cid, text)
        deleteComment(sid, cid)
        createQuiz(sid, quiz)
        answerQuiz(sid, qid, index, option)
        addTranscript(sid, index, text)
        saveCoach(sid, coach)
        createAssignment(a)
        takeCheck(aid)
        submit(aid, s)
        watch...(cb)
    }
    class FirebaseStore {
        kind = firebase
        live(query, cb)
        liveDoc(doc, cb)
        idToken()
        loadAiKey()
    }
    class FakeStore {
        kind = demo
        state
        commit()
        watch(compute, cb)
        visibleAttendance(sid)
        visibleComments(sid)
    }
    class LanStore {
        kind = lan
        act(action)
        refresh()
        enqueue(action)
        flush()
    }
    class store_js {
        <<module>>
        getStore()
        demoMode()
        lanMode()
    }
    class CourseScope {
        <<decorator>>
        course
        canCourses
        canAsk
        watchCourses(cb)
        listRoster()
        saveRoster(entries)
        createSession(title)
        watchSessions(cb)
    }
    Store <|.. FirebaseStore
    Store <|.. FakeStore
    FakeStore <|-- LanStore
    Store <|.. CourseScope
    CourseScope o-- Store : wraps one
    store_js ..> CourseScope : returns
```

- `FirebaseStore` talks to Firestore; `firestore.rules` decides what is allowed.
- `LanStore` sends every change as one action to `server.py`, which checks it and answers with this user's view.
- `FakeStore` keeps everything in the browser. It makes the same checks, so the pages behave the same.
- `CourseScope` (data/course-scope.js) is the course a page works in: the lecturer's lessons, assignments, class list and lecture times are his course's; a student's are those of all his courses. Every other call goes to the store unchanged, so no page and no store had to change for several courses.
- The full list of calls is in [components](05_COMPONENTS.md), section 2.

## 3. The code on the board

```mermaid
classDiagram
    direction LR
    class payload_js {
        <<module>>
        CODE: ROTATE_MS 5000
        encodePayload(sessionId, token)
        decodePayload(text)
        newToken()
        isCurrentCode(createdMs, nowMs)
    }
    class FlickerSchedule {
        size
        frame(phase)
    }
    class NoisyQrDisplay {
        setText(text)
        start()
        stop()
    }
    class ChangeMap {
        push(grey)
        hasSignal()
        activeBox()
        image(side)
        reset()
    }
    class ScanEngine {
        handle(msg)
    }
    class AveragingScanner {
        start()
        stop()
        setZoom(factor)
        maxZoom()
    }
    class guide_js {
        <<module>>
        boxOnScreen(box, side, crop, vw, vh, zoom)
        hintFor(box, cameraPx, rounds)
    }
    NoisyQrDisplay --> FlickerSchedule : asks what to draw
    NoisyQrDisplay ..> payload_js : shows this text
    AveragingScanner --> ScanEngine : sends frames (second thread)
    ScanEngine *-- ChangeMap
    AveragingScanner ..> guide_js : frame and hint
    AveragingScanner ..> payload_js : the text that was read
```

- **Lecturer side:** `FlickerSchedule` decides the colour of every square in every moment (30 a second). A dark square of the code keeps its colour for 8 moments; a light square changes every moment. Every single picture is random dots, and every average is grey.
- **Student side:** `ChangeMap` measures how much each point changes over about 25 pictures. Points that change a lot are light squares; the map of changes is the code. A photo has no change, so it has no map.
- `ScanEngine` runs on a second thread, so the camera picture on the phone does not freeze. It keeps a change map of the brightness, and, once the camera sees strong yellow or strong blue, a small one of the blue colour (yellow is dark there) or of the blue turned around (blue is dark there); it reads the code from the strongest (decisions 51 to 53). When the board shows the still frame around the code, it keeps a second set of maps for the inside of the frame, straightened onto a fixed square in every picture (`core/frame.js`, decision 54).

## 4. The logic modules

Plain functions, no screen and no network. Each is tested with no browser.

| Module | Main functions | Tests |
|---|---|---|
| `core/noisyqr.js` | `FlickerSchedule`, `ChangeMap`, `matrixFromText`, `greyLook`, `offerStrongCode`, `joinedPhoto` | TC-QR-1 … 11, 17 … 19 |
| `core/scan-engine.js` | `ScanEngine` | TC-QR-12 … 17, TC-FRM-4, 5 |
| `core/frame.js` | `findFrame`, `squareTo`, `straighten` | TC-FRM-1 … 3 |
| `core/payload.js` | `encodePayload`, `decodePayload`, `isCurrentCode` | TC-PL-1 … 4 |
| `ui/join.js` | `drawQr` (the plain join code, in the middle of its square) | TC-QR-20 |
| `core/guide.js` | `boxOnScreen`, `hintFor`, `smooth` | TC-GD-1 … 3 |
| `core/faces.js` | `mergeBoxes`, `hitTest`, `nextStep`, `photoStats`, `compareWithScans`, `keptCount`, `keepPhotoUntil`, `photosToForget`, `markedInPhoto` | TC-FACE-1 … 13 |
| `core/sheet.js` | `buildAttendanceSheet`, `commentsSheet`, `canCommentNow`, `lowAttendance`, `attendanceChange` | TC-SH-1 … 7 |
| `core/xlsx.js` | `writeXlsx`, `readXlsx`, `makeZip` | TC-XL-1, 2; TC-ZIP-3 |
| `core/classlist.js` | `parseCsv`, `rosterFromRows`, `importPlan`, `mergeImport` | TC-CL-1 … 4 |
| `core/quiz.js` | `validateQuiz`, `presetPoll`, `answerCounts`, `scoreboard`, `questionResults`, `weakestQuestion` | TC-QZ-1 … 8 |
| `core/transcript.js` | `parseTranscript`, `talkStats`, `tipsFromStats`, `cuesToText`, `parseCoach` | TC-TRN-1 … 9 |
| `core/audio-pieces.js` | `cutPoints`, `mono`, `loudness`, `wav` | TC-AU-1 … 5 |
| `core/timeline.js` | `lessonTimeline`, `busiestStretch`, `timelineLines` | TC-TL-1 … 3 |
| `core/overview.js` | `courseCards` | TC-OV-1 |
| `core/assignments.js` | `dueMs`, `lateBy`, `timeLeft`, `checksUsed`, `parseCheck`, `notSubmitted` | TC-HW-1 … 7 |
| `core/assignment-updates.js` | `makeNote`, `withNote`, `editedNotes`, `withoutNote`, `assignmentNotes`, `isNewNote`, `fileProblem`, `fileMeta`, `assignmentFiles`, `opensInTab` | TC-UPD-1 … 4 |
| `core/archive.js` | `buildArchive`, `csv`, `safeName` | TC-ZIP-1, 2, 4 |
| `core/schedule.js` | `cleanSlots`, `dueSlot`, `newlyOpened`, `openLesson`, `lessonsToEnd`, `askIfSame` | TC-SCH-1 … 6 |
| `core/reactions.js` | `cleanEmojis`, `tally`, `byLikes` | TC-RX-1 … 4 |
| `core/staff.js`, `core/signin.js` | `cleanEmail`, `lecturerRows`, `phoneId`, `phoneState`, `joinStep`, `authErrorKey` | TC-STF-1 … 8; TC-SGN-1, 2 |
| `core/course.js` | `cleanCourseName`, `cleanRecordingUrl`, `cleanReview`, `lessonRows`, `attendanceTally`, `landingPage`, `stillToDo`, `takingAttendance`, `joinTimes` | TC-CRS-1 … 10 |
| `core/courses.js` | `courseOf`, `coursesOf`, `inCourse`, `mergeRoster`, `pickCourse` | TC-MCR-1 … 3 |
| `data/course-scope.js` | `scopeToCourse` (a Decorator over the store: one course at a time), `savedCourse`, `rememberCourse` | TC-SCP-1 … 4 |
| `core/requests.js` | `cleanNote`, `askState`, `canAskAttendance`, `withPersonalDue`, `suggestedDue`, `lessonNotes`, `waitingFirst` | TC-REQ-1 … 4 |
| `core/privacy.js` | `israeliIdValid`, `stripPersonal`, `removedCount`, `addRemoved` (idea: Maayan Cohen) | TC-PRV-1 … 8 |
| `ai/prompts.js` | `summaryPrompt`, `lessonQuestions`, `coachPrompt`, `checkPrompt`, `pickRepoFiles` | TC-AI-1 … 9 |
| `worker/src/index.js` | `handle`, `modelsOf`, `askModels`, `groqTries`, `driveFile` | TC-WRK-1 … 11 |
| `core/recording-link.js`, `ui/recorder.js` | `linkSource`, `recordingName`, `downloadRecording` | TC-RLK-1, 2 |
| `server/server.py` | `apply_action`, `view_for`, `sign_in` | TC-SRV-1 … 23 |
