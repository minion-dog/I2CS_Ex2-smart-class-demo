# Low-level design: who talks to whom, in what order

Five flows, one per feature of the assignment. "Data + rules" is the data layer with whoever checks
the rules behind it (Firebase's rules, or the local server). The use cases behind them are in
[04_USE_CASES.md](04_USE_CASES.md).

## 1. Attendance: the code on the board and a scan (use cases 1, 2)

```mermaid
sequenceDiagram
    participant L as Lecturer page
    participant D as Data + rules
    participant S as Student phone
    L->>D: createSession(title, course)
    Note over L,S: the join code (a plain QR of the site) lets the class in, not registered
    L->>D: updateSession(lesson, attendanceOpen = true)  [Take attendance, after the photo]
    D-->>S: attendance is open: "Scan the code"
    loop every 5 seconds, while attendance is open
        L->>D: publishCode(lesson, new token)
        Note over D: codes are hidden from students
        L->>L: draw the code, 30 pictures a second
    end
    S->>S: film the code for about a second
    S->>S: map of what changes = the code, read "SC2/lesson/token"
    S->>D: markMe(lesson, token)
    D->>D: on the class list? first time? the token exists and is under 12 s old?
    D-->>S: registered
    S->>S: "You are registered" pops up, and its button goes to his home page
    D-->>L: the student appears in "Who is in the lesson" as registered
    alt a photo of the code
        S->>S: nothing changes between pictures, so nothing is read
    else the code is older than the one before the current
        D-->>S: refused: "scan again"
    else no internet
        S->>S: "not registered: connect and scan again, or ask the lecturer"
    end
```

## 2. The class photo, the challenge, the end of the lesson (use cases 2, 3)

```mermaid
sequenceDiagram
    participant L as Lecturer page
    participant D as Data + rules
    participant S as Student phone
    L->>L: take the photo, make it small, find the people (in the browser)
    L->>L: the lecturer fixes boxes: tap to remove, tap to add
    L->>D: savePhoto(version, image, boxes)
    D-->>L: registered 38 and counted 32 = mismatch (red)
    D-->>S: the photo is up: "mark yourself"
    S->>D: chooseFace(version, box)
    D->>D: is this box free? is it this student's own registration?
    D-->>L: "marked themselves" grows by one
    D-->>S: for classmates the box is now green (taken)
    opt no box on the student
        S->>D: requestBox(where he sits)
        D-->>L: the request is drawn on the photo
        D-->>S: "your request was sent, you are registered": the photo closes, he does not wait
        L->>D: resolveBoxRequest(approve or reject)
    end
    L->>D: endSession(the four numbers, keep the photo until: today + 7 days)
    D-->>S: scanning is closed. A student who did not mark himself can still do it
    Note over L,D: one week later, the next time the lecturer's page is open
    L->>D: forgetPhoto(the four numbers)
    D->>D: delete the photo, who marked which box, the requests
    D-->>S: the photo is gone
```

The student is never held by this diagram: after `chooseFace`, after `requestBox`, and after "I can't find myself",
his phone closes the photo and says in one line where he stands.

## 3. A poll (use case 8)

```mermaid
sequenceDiagram
    participant L as Lecturer page
    participant D as Data + rules
    participant S as Student phones
    L->>D: createQuiz(one question, no correct answer, 120 s)
    L->>D: setQuizState(question open, started at the server's time)
    D-->>S: a question is open: big buttons
    S->>D: answerQuiz(question, option)
    D->>D: first answer of this student? the question is still open by the server's clock?
    D-->>L: the bar of that answer grows
    Note over L: after 120 s, or when everyone answered, or when the lecturer closes
    L->>D: setQuizState(closed, the counts)
    D-->>S: the result, with the student's own answer marked
```

## 4. A recorded lesson: summary and report (use case 9)

```mermaid
sequenceDiagram
    participant L as Lecturer page
    participant D as Data + rules
    participant A as AI
    participant S as Student phone
    L->>L: read the transcript file: times, who spoke, text
    L->>L: count: minutes, words per minute, filler words, tips (no AI)
    L->>D: clearTranscript, addTranscript(text with "Speaker 1", no names)
    L->>D: saveCoach(the numbers)
    Note over D: the lecturer's report is readable by the lecturer only
    D-->>S: the transcript, with no names
    L->>A: summaryPrompt(transcript)
    A-->>L: summary with chapter times
    L->>D: updateSession(summary)
    D-->>S: the summary
    L->>A: coachPrompt(transcript, the numbers)
    A-->>L: report as JSON
    L->>L: parseCoach: at most 3 lines in each part
    L->>D: saveCoach(numbers + report)
    alt the AI does not answer, or its answer cannot be read
        L->>D: saveCoach(numbers only)
        L->>L: show the numbers and say which part is missing
    end
```

## 5. Homework: check before submitting, then submit (use cases 10, 11)

```mermaid
sequenceDiagram
    participant S as Student page
    participant G as GitHub
    participant D as Data + rules
    participant W as AI Worker
    participant A as AI
    participant L as Lecturer page
    L->>D: createAssignment(PDF, its text, deadline)
    D-->>S: the assignment and the time left
    S->>G: list of files of the repository (one request)
    G-->>S: README first, up to 25 files
    S->>D: classDigest(assignment)
    D-->>S: one anonymous sentence per classmate (up to 20)
    S->>W: check request + the student's sign-in + which assignment
    W->>D: with the student's own sign-in: checks used today + 1
    alt already 5 checks today
        D-->>W: refused
        W-->>S: "no checks left today"
    else allowed
        W->>A: the request + the AI key
        A-->>W: the check as JSON
        W-->>S: the check
        S->>S: parseCheck, show as a table, keep on this device only
        S->>D: saveDigest(one anonymous sentence about this work)
    end
    S->>D: submit(link, files)
    D->>D: the time is the server's time
    D-->>L: a new submission: on time, or late by how much
```

Without the AI Worker (the local server, the demo on our own computer) the page itself asks the data
layer to count the check (`takeCheck`) and then calls the AI with the local key.
