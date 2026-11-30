"""SmartClass local server: run the whole system on your own Wi-Fi, no Firebase needed.

Start it on the lecturer's PC:   py server/server.py        (or: python server/server.py)
Then open the address it prints, on the PC (lecturer) and on phones (students).

What it does:
  * serves the website (the web/ folder) over HTTPS - phones only allow the camera
    on secure sites, so plain http would not work for scanning;
  * keeps the shared data (class list, lectures, attendance, comments, polls & quizzes,
    transcript, assignments) in memory and in server/data.json;
  * checks everything itself, like the Firestore rules do on the real system:
    a scan needs a real code of that lecture and counts once per student
    (decision: a valid live scan = in class; no location, no Zoom attendance);
  * sends each user only what they may see (a student never gets the secret
    codes, other students' records or private comments).

Only the Python standard library is used. The HTTPS certificate is a self-signed
demo certificate (server/demo-cert.pem): the browser warns once, you tap
"Advanced -> Proceed", and then everything works. It is for a local demo only.
"""

from __future__ import annotations

import json
import os
import secrets
import socket
import ssl
import sys
import threading
import time
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from typing import Any

# ---------------------------------------------------------------------------
#  CONSTANTS & STATE
# ---------------------------------------------------------------------------

HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "web"
# Where the server keeps its files. The automatic two-device test points this at a
# temporary folder (SMARTCLASS_DATA_DIR), so a test run never touches the class's data.
DATA_DIR = Path(os.environ.get("SMARTCLASS_DATA_DIR") or HERE)
DATA_FILE = DATA_DIR / "data.json"
CERT = HERE / "demo-cert.pem"
KEY = HERE / "demo-key.pem"
TOKENS_FILE = DATA_DIR / "tokens.json"         # sign-ins survive a restart of the server
PDF_FILE = DATA_DIR / "pdfs.json"              # assignment PDFs (kept out of data.json: it is sent on every poll)
PASSWORD_FILE = DATA_DIR / "lecturer-password.txt"
PORT = 8443
PORT_TRIES = 20                                 # 8443, 8444, ... if the port is taken

MAX_COMMENT = 2000
REACTION_KEYS = ("like", "love", "haha", "wow", "think")   # emoji reactions on comments (same as web/js/core/reactions.js)
MAX_FILES = 20
MAX_BODY = 2 * 1024 * 1024      # 2 MB per request (text files; the class photo is about 0.5 MB)
MAX_COACH_CHARS = 20000         # the lecturer's lesson report is small on purpose
ROTATE_MS = 5000                # a new QR code every 5 s (the same as CODE.ROTATE_MS in payload.js)
CODE_TTL_MS = 2 * ROTATE_MS + 2000   # the current code and the one before it, plus network time
NOT_FOUND = -2                  # "I am not in the photo" (FACES.NOT_FOUND in faces.js)
MAX_PHOTO = 1_400_000           # characters of the photo data URL
# assignments: the same numbers as HW in web/js/core/assignments.js
PDF_PART_CHARS = 700_000        # base64 characters per piece of an assignment PDF
SUB_PDF_PARTS = 6               # a student's PDF: at most this many pieces (about 3 MB)
MAX_LINK = 500                  # a lesson's recording link
MAX_COURSE = 120                # the course's name
# a course's links and syllabus (decision 92; web/js/core/course-info.js)
MAX_INFO_LINKS = 12
MAX_INFO_LABEL = 60
MAX_INFO_URL = 500
MAX_INFO_TEXT = 6000
REVIEW_KINDS = ("submitted", "draft")
MAX_PDF_PARTS = 12              # a 5 MB PDF is 10 pieces
# an assignment changes after it is published (decision 87; web/js/core/assignment-updates.js)
MAX_ASG_NOTE = 2000             # letters in a note to the class
MAX_ASG_NOTES = 50              # notes on one assignment (the oldest go first)
MAX_ASG_FILES = 10              # files the lecturer adds to one assignment
MAX_ASG_FILE_BYTES = 5 * 1024 * 1024
MAX_REQUIREMENTS = 60_000       # text of the assignment sheet kept for the AI
CHECKS_PER_DAY = 5              # AI checks per student, per assignment, per day
MAX_DIGEST = 400                # one anonymous sentence about a submission
MAX_DIGEST_PEERS = 20
DAY_MS = 24 * 3600 * 1000

LOCK = threading.Lock()
STATE: dict[str, Any] = {}
PDFS: dict[str, dict[str, str]] = {}           # assignment id -> piece index -> base64 text
#                                                 (a student's PDF: "<assignment id>/<e-mail>" -> pieces)
TOKENS: dict[str, dict[str, Any]] = {}      # login token -> user


def lecturer_password() -> str:
    """The lecturer password: from SMARTCLASS_PASSWORD, else made once and kept in lecturer-password.txt."""
    if os.environ.get("SMARTCLASS_PASSWORD"):
        return os.environ["SMARTCLASS_PASSWORD"]
    try:
        saved = PASSWORD_FILE.read_text(encoding="utf-8").strip()
        if saved:
            return saved
    except OSError:
        pass
    made = f"{secrets.randbelow(10**6):06d}"
    try:
        PASSWORD_FILE.write_text(made, encoding="utf-8")
    except OSError:
        pass
    return made


LECTURER_PASSWORD = lecturer_password()


def empty_state() -> dict[str, Any]:
    """Returns a new, empty database (same shape as the website's demo store)."""
    return {"version": 0, "roster": {}, "sessions": {}, "sub": {}, "assignments": {}}


def load() -> None:
    """Loads server/data.json, or starts empty."""
    global STATE
    try:
        STATE = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        STATE = empty_state()


def load_tokens() -> None:
    """Loads the saved sign-ins (so phones stay signed in after a restart)."""
    try:
        TOKENS.update(json.loads(TOKENS_FILE.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        pass


def save_tokens() -> None:
    """Saves the sign-ins."""
    try:
        TOKENS_FILE.write_text(json.dumps(TOKENS, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass


def save() -> None:
    """Writes the database to server/data.json (atomically)."""
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(STATE, ensure_ascii=False), encoding="utf-8")
    tmp.replace(DATA_FILE)


def load_pdfs() -> None:
    """Loads the assignment PDFs saved by an earlier run."""
    try:
        PDFS.update(json.loads(PDF_FILE.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        pass


def save_pdfs() -> None:
    """Writes the assignment PDFs to server/pdfs.json."""
    try:
        PDF_FILE.write_text(json.dumps(PDFS), encoding="utf-8")
    except OSError:
        pass


def sub_pdf_parts(state: dict[str, Any], aid: str, email: str) -> list[str] | None:
    """Returns the pieces of a student's submitted PDF in order, or None when it is missing."""
    asg = state["assignments"].get(aid)
    sub = asg["submissions"].get(email) if asg else None
    if sub is None or not sub.get("pdf"):
        return None
    have = PDFS.get(f"{aid}/{email}", {})
    parts = [have.get(str(i)) for i in range(sub["pdf"]["parts"])]
    return None if any(p is None for p in parts) else parts


def file_key(aid: str, fid: str) -> str:
    """Where the pieces of a file the lecturer added to an assignment are kept in PDFS."""
    return f"{aid}:file:{fid}"


def file_parts(aid: str, f: dict[str, Any]) -> list[str] | None:
    """Returns the pieces of a file of an assignment in order, or None while one is missing."""
    have = PDFS.get(file_key(aid, f["id"]), {})
    parts = [have.get(str(i)) for i in range(int(f.get("parts", 0)))]
    return None if not parts or any(p is None for p in parts) else parts


def clean_link(url: Any) -> str:
    """A recording link: '' or an http(s) address (the same check as firestore.rules)."""
    s = str(url or "").strip()
    require(s == "" or (len(s) <= MAX_LINK and s.lower().startswith(("http://", "https://")) and " " not in s), "bad-link")
    return s


def clean_info(info: Any) -> dict[str, Any]:
    """A course's links and syllabus as they are kept (the page cleans them first; this is the server's check)."""
    i = info if isinstance(info, dict) else {}
    links = i.get("links") if isinstance(i.get("links"), list) else []
    require(len(links) <= MAX_INFO_LINKS, "too-many-links")
    out = []
    for link in links:
        require(isinstance(link, dict), "bad-link")
        url = str(link.get("url", "")).strip()
        require(0 < len(url) <= MAX_INFO_URL and " " not in url
                and url.lower().startswith(("https://", "http://", "mailto:", "tel:")), "bad-link")
        out.append({"label": str(link.get("label", "")).strip()[:MAX_INFO_LABEL], "url": url})
    syl = str(i.get("syllabusUrl", "")).strip()
    require(syl == "" or (len(syl) <= MAX_INFO_URL and " " not in syl and syl.lower().startswith(("https://", "http://"))), "bad-link")
    return {"links": out, "syllabusUrl": syl, "syllabusText": str(i.get("syllabusText", "")).strip()[:MAX_INFO_TEXT]}


def pdf_parts(state: dict[str, Any], aid: str) -> list[str] | None:
    """Returns the pieces of an assignment's PDF in order, or None when it is missing or incomplete."""
    asg = state["assignments"].get(aid)
    if asg is None or not asg.get("pdf"):
        return None
    have = PDFS.get(aid, {})
    parts = [have.get(str(i)) for i in range(asg["pdf"]["parts"])]
    return None if any(p is None for p in parts) else parts


# ---------------------------------------------------------------------------
#  RULES (the same checks as firestore.rules)
# ---------------------------------------------------------------------------


class Denied(Exception):
    """An action the rules do not allow."""


def new_id(prefix: str) -> str:
    """Returns a short random id."""
    return prefix + secrets.token_hex(5)


SESSION_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"   # the same as CODE.ALPHABET in payload.js


def new_session_id() -> str:
    """A lecture id of 10 capitals/digits, so the QR text stays short (see payload.js)."""
    return "".join(secrets.choice(SESSION_ALPHABET) for _ in range(10))


def now_ms() -> int:
    """Returns the time in milliseconds."""
    return int(time.time() * 1000)


def require(cond: bool, why: str) -> None:
    """Raises Denied(why) unless cond holds."""
    if not cond:
        raise Denied(why)


def set_headcount(session: dict[str, Any], head: Any) -> None:
    """Keeps the numbers of a class photo with its lesson (numbers only, nothing else)."""
    if isinstance(head, dict):
        session["headcount"] = {k: int(head.get(k, 0)) for k in ("v", "count", "inPerson", "confirmed", "notFound", "at")}


def apply_action(state: dict[str, Any], user: dict[str, Any], a: dict[str, Any]) -> Any:
    """Applies one action for one user, after checking the rules.

    Returns a small result (an id) or None. Raises Denied for anything not allowed.
    """
    kind = a.get("type")
    lecturer = user["role"] == "lecturer"
    student = user["role"] == "student"

    # ----- class list
    if kind == "saveRoster":
        require(lecturer, "lecturer only")
        state["roster"] = {}
        for e in a["entries"]:
            email = str(e.get("email", "")).strip().lower()
            if email:
                state["roster"][email] = {**e, "email": email}
        return len(state["roster"])

    # ----- timetable: lectures open by themselves (our first SRS)
    if kind == "saveSchedule":
        require(lecturer, "lecturer only")
        state["schedule"] = [{"day": int(x["day"]), "start": str(x["start"])[:5], "end": str(x["end"])[:5],
                              "title": str(x.get("title", ""))[:120]} for x in a["slots"]][:20]
        return None

    # ----- lectures
    if kind == "createSession":
        require(lecturer, "lecturer only")
        sid = new_session_id()
        state["sessions"][sid] = {
            "id": sid, "title": str(a["title"])[:200], "startedAt": now_ms(), "endedAt": None,
            "summary": None, "headcount": None,
        }
        state["sub"][sid] = {"codes": {}, "attendance": {}, "comments": [], "transcript": {}}
        return sid
    if kind == "updateSession":
        require(lecturer, "lecturer only")
        s = state["sessions"][a["sid"]]
        for k in ("endedAt", "summary", "headcount", "title", "commentsLive"):
            if k in a["fields"]:
                s[k] = a["fields"][k]
        if "attendanceOpen" in a["fields"]:
            s["attendanceOpen"] = a["fields"]["attendanceOpen"] is True     # decision 63: the attendance code is on
        if "recordingUrl" in a["fields"]:
            s["recordingUrl"] = clean_link(a["fields"]["recordingUrl"])
        return None
    if kind == "saveCourse":
        # the course's name: every student of the class sees it on his course page
        require(lecturer, "lecturer only")
        state["course"] = {"name": " ".join(str(a.get("name", "")).split())[:MAX_COURSE]}
        return None
    if kind == "saveCourseInfo":
        # the course's links and syllabus (decision 92): every student of the class sees them
        require(lecturer, "lecturer only")
        state["courseInfo"] = {"main": clean_info(a.get("info"))}
        return None
    if kind == "endSession":
        # Scanning closes. The class photo stays until photoUntil (the appeal time).
        require(lecturer, "lecturer only")
        s = state["sessions"][a["sid"]]
        s["endedAt"] = now_ms()
        until = a.get("photoUntil")
        s["photoUntil"] = int(until) if until else None
        set_headcount(s, a.get("headcount"))
        return None
    if kind == "forgetPhoto":
        # Deletes the class photo, who marked which box and the box requests: only the
        # numbers stay (no stored pictures of people).
        require(lecturer, "lecturer only")
        s = state["sessions"][a["sid"]]
        s["photoUntil"] = None
        set_headcount(s, a.get("headcount"))
        sub = state["sub"][a["sid"]]
        for k in ("photo", "claims", "requests"):
            sub.pop(k, None)
        return None
    if kind == "publishCode":
        require(lecturer, "lecturer only")
        token = str(a["token"])
        state["sub"][a["sid"]]["codes"][token] = {"createdAt": now_ms()}
        return None

    # ----- attendance
    if kind == "markMe":
        # Decision: attendance is physical only. Only someone in the room can film the
        # flicker QR live, so a real code of THIS lecture = in class. No location.
        require(student, "students only")
        sid = a["sid"]
        require(sid in state["sessions"], "bad-code")
        sub = state["sub"][sid]
        token = str(a["token"])
        require(token in sub["codes"], "bad-code")
        require(now_ms() - sub["codes"][token]["createdAt"] <= CODE_TTL_MS, "bad-code")   # current or previous code only
        require(user["email"] not in sub["attendance"], "already")      # once per lecture
        sub["attendance"][user["email"]] = {
            "email": user["email"], "uid": user["uid"], "name": user["name"], "status": "present",
            "token": token, "scannedAt": int(a.get("at") or now_ms()),
        }
        return "present"
    # ----- class photo: each student taps their own face
    if kind == "savePhoto":
        require(lecturer, "lecturer only")
        image = str(a["image"])
        require(image.startswith("data:image/jpeg;base64,") and len(image) <= MAX_PHOTO, "bad photo")
        boxes = [{"id": int(b["id"]), "x": float(b["x"]), "y": float(b["y"]), "w": float(b["w"]), "h": float(b["h"])}
                 for b in a["boxes"]]
        sub = state["sub"][a["sid"]]
        sub["photo"] = {"v": int(a["v"]), "image": image, "boxes": boxes, "aspect": float(a["aspect"]), "at": now_ms()}
        sub.setdefault("claims", {})
        return None
    if kind == "chooseFace":
        require(student, "students only")
        sub = state["sub"][a["sid"]]
        me = sub["attendance"].get(user["email"])
        photo = sub.get("photo")
        v, face = int(a["v"]), int(a["face"])
        require(me is not None and photo is not None and photo["v"] == v, "scan-first")
        if me.get("photoV") == v and me.get("face") == face:
            return None                                               # the same face again
        claims = sub.setdefault("claims", {})
        if face != NOT_FOUND:
            require(any(b["id"] == face for b in photo["boxes"]), "bad box")
            require(f"{v}_{face}" not in claims, "taken")            # one student per face
            claims[f"{v}_{face}"] = {"uid": user["uid"], "v": v}
        old = f"{v}_{me.get('face')}"
        if me.get("photoV") == v and (me.get("face") or 0) > 0 and claims.get(old, {}).get("uid") == user["uid"]:
            del claims[old]                                           # changed my mind: my old face is free again
        me["face"], me["photoV"] = face, v
        return None
    if kind == "requestBox":
        # no box on me (face hidden, or cut off at the edge): ask for one where I tapped
        require(student, "students only")
        sub = state["sub"][a["sid"]]
        photo = sub.get("photo")
        v = int(a["v"])
        require(user["email"] in sub["attendance"] and photo is not None and photo["v"] == v, "scan-first")
        old = sub.setdefault("requests", {}).get(user["email"])
        require(not (old and old["status"] == "pending" and old["v"] == v), "already")
        b = a["box"]
        box = {k: min(1.0, max(0.0, float(b[k]))) for k in ("x", "y", "w", "h")}
        sub["requests"][user["email"]] = {"email": user["email"], "uid": user["uid"], "name": user["name"], "v": v,
                                          "box": box, "status": "pending", "reason": "", "faceId": 0, "at": now_ms()}
        return None
    if kind == "resolveBoxRequest":
        require(lecturer, "lecturer only")
        sub = state["sub"][a["sid"]]
        req = sub.get("requests", {}).get(str(a["email"]).lower())
        require(req is not None, "no request")
        photo = sub["photo"]
        if not a.get("ok") or req["v"] != photo["v"]:
            req.update(status="no", reason=str(a.get("reason", ""))[:200])
            return None
        box_id = max([b["id"] for b in photo["boxes"]] or [0]) + 1
        photo["boxes"].append({"id": box_id, **req["box"]})
        sub.setdefault("claims", {})[f"{photo['v']}_{box_id}"] = {"uid": req["uid"], "v": photo["v"]}
        sub["attendance"][req["email"]].update(face=box_id, photoV=photo["v"])
        req.update(status="ok", reason=str(a.get("reason", ""))[:200], faceId=box_id)
        return box_id
    if kind == "freeFace":
        require(lecturer, "lecturer only")
        sub = state["sub"][a["sid"]]
        sub.setdefault("claims", {}).pop(f"{int(a['v'])}_{int(a['face'])}", None)
        me = sub["attendance"].get(str(a["email"]).lower())
        if me:
            me["face"], me["photoV"] = None, None
        return None
    # ----- live quiz (Kahoot style); the answer key is never sent to students
    if kind == "createQuiz":
        require(lecturer, "lecturer only")
        quiz = a["quiz"]
        questions = []
        for x in quiz["questions"][:30]:
            options = [str(o)[:200] for o in x["options"]][:6]
            correct = int(x.get("correct", -1))
            require(2 <= len(options) <= 6 and -1 <= correct < len(options), "bad question")   # -1 = a poll question
            questions.append({"q": str(x["q"])[:200], "options": options, "seconds": max(0, int(x.get("seconds") or 0))})
        require(questions, "no questions")
        sub = state["sub"][a["sid"]]
        qid = new_id("q")
        sub.setdefault("quizzes", {})[qid] = {
            "id": qid, "title": str(quiz.get("title") or "Quiz")[:200], "questions": questions, "createdAt": now_ms(),
            "state": {"phase": "draft", "index": -1, "startedAt": None, "correct": -1, "starts": [], "top": [], "scores": {}, "counts": []},
            "answers": {}}
        sub.setdefault("quizKeys", {})[qid] = [int(x.get("correct", -1)) for x in quiz["questions"][:30]]
        return qid
    if kind == "quizKey":
        require(lecturer, "lecturer only")
        return state["sub"][a["sid"]].get("quizKeys", {}).get(a["qid"], [])
    if kind == "setQuizState":
        require(lecturer, "lecturer only")
        q = state["sub"][a["sid"]]["quizzes"][a["qid"]]
        st = dict(a["state"])
        if st.get("startedAt") == "now":
            st["startedAt"] = now_ms()
        q["state"] = st
        return None
    if kind == "answerQuiz":
        require(student, "students only")
        q = state["sub"][a["sid"]]["quizzes"][a["qid"]]
        st, index, option = q["state"], int(a["index"]), int(a["option"])
        aid = f"{user['uid']}_{index}"
        require(st["phase"] == "question" and st["index"] == index, "closed")
        seconds = q["questions"][index]["seconds"]
        require(seconds == 0 or now_ms() <= st["startedAt"] + seconds * 1000 + 2000, "closed")   # timed by the server; 0 = no limit
        require(0 <= option < len(q["questions"][index]["options"]), "bad option")
        require(aid not in q["answers"], "already")                                                       # once per question
        q["answers"][aid] = {"uid": user["uid"], "name": user["name"], "index": index, "option": option, "at": now_ms()}
        return None
    if kind == "setAttendance":
        require(lecturer, "lecturer only")
        att = state["sub"][a["sid"]]["attendance"]
        email = str(a["email"]).lower()
        if a.get("status") is None:
            att.pop(email, None)
        else:
            require(a["status"] in ("present", "manual"), "bad status")
            old = att.get(email, {"email": email, "name": email})
            att[email] = {**old, "status": a["status"], "scannedAt": now_ms()}
        return None

    # ----- comments
    if kind == "addComment":
        require(lecturer or student, "sign in first")
        text = str(a["text"]).strip()
        require(0 < len(text) <= MAX_COMMENT, "comment length")
        require(a["visibility"] in ("public", "private"), "visibility")
        state["sub"][a["sid"]]["comments"].append({
            "id": new_id("c"), "text": text, "visibility": a["visibility"], "authorUid": user["uid"],
            "authorName": None if a.get("anonymous") else user["name"],
            "fromLecturer": lecturer, "createdAt": now_ms(),
        })
        return None

    if kind == "react":
        # emoji reactions on a PUBLIC comment: one record per comment and user, only counts are shown
        require(lecturer or student, "sign in first")
        sub = state["sub"][a["sid"]]
        c = next((x for x in sub["comments"] if x["id"] == a["cid"]), None)
        require(c is not None and c["visibility"] == "public", "public comments only")
        emojis = [k for k in REACTION_KEYS if k in set(a.get("emojis") or [])]
        rid = f'{a["cid"]}_{user["uid"]}'
        reactions = sub.setdefault("reactions", {})
        if emojis:
            reactions[rid] = {"cid": a["cid"], "uid": user["uid"], "emojis": emojis}
        else:
            reactions.pop(rid, None)
        return None

    # ----- transcript
    if kind == "addTranscript":
        require(lecturer, "lecturer only")
        idx = int(a["index"])
        state["sub"][a["sid"]]["transcript"][str(idx)] = {"index": idx, "text": str(a["text"])}
        return None
    if kind == "clearTranscript":
        # a transcript file (Zoom's .vtt) replaces what was there
        require(lecturer, "lecturer only")
        state["sub"][a["sid"]]["transcript"] = {}
        return None

    # ----- the lecturer's own report on a recorded lesson (numbers + tips). It is feedback
    #       for the lecturer: kept in the lesson's data, never in a student's view.
    if kind == "saveCoach":
        require(lecturer, "lecturer only")
        coach = a.get("coach")
        require(isinstance(coach, dict) and len(json.dumps(coach)) <= MAX_COACH_CHARS, "bad report")
        state["sub"][a["sid"]]["coach"] = coach
        return None

    # ----- assignments (decision 28 Nov 2026: the lecturer uploads a PDF and sets the deadline;
    #       the AI check is the student's, before submitting; see web/js/core/assignments.js)
    if kind == "createAssignment":
        require(lecturer, "lecturer only")
        aid = new_id("a")
        x = a["assignment"]
        pdf = x.get("pdf")
        if pdf is not None:
            require(isinstance(pdf, dict) and 0 < int(pdf.get("parts", 0)) <= MAX_PDF_PARTS, "bad pdf")
            pdf = {"name": str(pdf.get("name", "assignment.pdf"))[:200], "size": int(pdf.get("size", 0)),
                   "parts": int(pdf["parts"])}
        state["assignments"][aid] = {
            "id": aid, "title": str(x["title"])[:200],
            "requirements": str(x.get("requirements", ""))[:MAX_REQUIREMENTS],
            "due": str(x.get("due", ""))[:10], "dueAt": int(x.get("dueAt", 0) or 0), "pdf": pdf,
            "createdAt": now_ms(), "submissions": {}, "checks": {}, "digest": {},
        }
        return aid
    if kind == "pdfPart":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        index, data = int(a["index"]), str(a["data"])
        require(asg.get("pdf") is not None and 0 <= index < asg["pdf"]["parts"], "bad part")
        require(0 < len(data) <= PDF_PART_CHARS, "part too large")
        PDFS.setdefault(a["aid"], {})[str(index)] = data
        return None
    if kind == "updateAssignment":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        f = a["fields"]
        if "title" in f:
            asg["title"] = str(f["title"])[:200]
        if "due" in f:
            asg["due"] = str(f["due"])[:10]
        if "dueAt" in f:
            asg["dueAt"] = int(f["dueAt"] or 0)
        return None
    # ----- an assignment changes after it is published (decision 87): notes to the class
    #       (a moved deadline is one), and files added later; students read, only the lecturer writes
    if kind == "addNote":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        n = a["note"]
        if n.get("kind") == "due":
            frm, to = max(0, int(n.get("from") or 0)), max(0, int(n.get("to") or 0))
            require(frm != to, "same-due")
            note = {"id": new_id("n"), "kind": "due", "from": frm, "to": to, "at": now_ms()}
        else:
            text = str(n.get("text", "")).replace("\r\n", "\n").replace("\r", "\n").strip()[:MAX_ASG_NOTE]
            require(text != "", "empty-note")
            note = {"id": new_id("n"), "kind": "note", "text": text, "at": now_ms()}
        asg["notes"] = (asg.get("notes", []) + [note])[-MAX_ASG_NOTES:]
        return note["id"]
    if kind == "editNote":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        text = str(a.get("text", "")).replace("\r\n", "\n").replace("\r", "\n").strip()[:MAX_ASG_NOTE]
        require(text != "", "empty-note")
        note = next((x for x in asg.get("notes", []) if x["id"] == a["nid"] and x["kind"] == "note"), None)
        require(note is not None, "no-note")
        note["text"], note["editedAt"] = text, now_ms()
        return None
    if kind == "deleteNote":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        asg["notes"] = [x for x in asg.get("notes", []) if x["id"] != a["nid"]]
        return None
    if kind == "addFile":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        f = a["file"]
        size, parts = int(f.get("size", 0)), int(f.get("parts", 0))
        require(0 < size <= MAX_ASG_FILE_BYTES and 0 < parts <= MAX_PDF_PARTS, "bad file")
        require(len(asg.get("files", [])) < MAX_ASG_FILES, "too-many-files")
        name = " ".join(str(f.get("name", "")).replace("/", "_").replace("\\", "_").split())[:200] or "file"
        meta = {"id": new_id("f"), "name": name, "size": size,
                "type": str(f.get("type", "") or "application/octet-stream")[:100], "parts": parts, "at": now_ms()}
        asg["files"] = asg.get("files", []) + [meta]
        return meta["id"]
    if kind == "filePart":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        f = next((x for x in asg.get("files", []) if x["id"] == a["fid"]), None)
        index, data = int(a["index"]), str(a["data"])
        require(f is not None and 0 <= index < f["parts"], "bad part")
        require(0 < len(data) <= PDF_PART_CHARS, "part too large")
        PDFS.setdefault(file_key(a["aid"], a["fid"]), {})[str(index)] = data
        return None
    if kind == "removeFile":
        require(lecturer, "lecturer only")
        asg = state["assignments"][a["aid"]]
        asg["files"] = [x for x in asg.get("files", []) if x["id"] != a["fid"]]
        PDFS.pop(file_key(a["aid"], a["fid"]), None)
        return None
    if kind == "takeCheck":
        require(student, "students only")
        asg = state["assignments"][a["aid"]]
        day = now_ms() // DAY_MS
        old = asg.setdefault("checks", {}).get(user["email"])
        used = old["n"] if old and old["day"] == day else 0
        require(used < CHECKS_PER_DAY, "check-limit")
        asg["checks"][user["email"]] = {"day": day, "n": used + 1}
        return asg["checks"][user["email"]]
    if kind == "saveDigest":
        require(student, "students only")
        asg = state["assignments"][a["aid"]]
        asg.setdefault("digest", {})[user["email"]] = " ".join(str(a["line"]).split())[:MAX_DIGEST]
        return None
    if kind == "subPdfPart":
        # a piece of the PDF a student submits (sent before the submission itself)
        require(student, "students only")
        require(a["aid"] in state["assignments"], "no such assignment")
        index, data = int(a["index"]), str(a["data"])
        require(0 <= index < SUB_PDF_PARTS, "bad part")
        require(0 < len(data) <= PDF_PART_CHARS, "part too large")
        PDFS.setdefault(f"{a['aid']}/{user['email']}", {})[str(index)] = data
        return None
    if kind == "submit":
        require(student, "students only")
        url = str(a.get("repoUrl", "")).strip()
        require(url == "" or url.lower().startswith(("http://", "https://")), "link must be http(s)")
        files = a.get("files", [])
        require(isinstance(files, list) and len(files) <= MAX_FILES, "too many files")
        pdf = a.get("pdf")
        if pdf is not None:
            require(isinstance(pdf, dict) and 1 <= int(pdf.get("parts", 0)) <= SUB_PDF_PARTS, "bad pdf")
            pdf = {"name": str(pdf.get("name", ""))[:200], "size": int(pdf.get("size", 0)), "parts": int(pdf["parts"])}
        subs = state["assignments"][a["aid"]]["submissions"]
        old = subs.get(user["email"], {})
        now = now_ms()                                   # the server's clock decides "on time" or "late"
        subs[user["email"]] = {
            **old, "email": user["email"], "name": user["name"], "repoUrl": url,
            "files": [{"name": str(f["name"]), "text": str(f["text"])} for f in files],
            "pdf": pdf, "submittedAt": now, "receivedAt": now,
        }
        return None
    if kind == "saveReview":
        # the AI's review of a student's own work: only that student reads it (not the lecturer)
        require(student, "students only")
        asg = state["assignments"][a["aid"]]
        r = a["review"]
        require(isinstance(r, dict) and r.get("kind") in REVIEW_KINDS and isinstance(r.get("check"), dict), "bad-review")
        removed = r.get("removed") if isinstance(r.get("removed"), dict) else {}
        asg.setdefault("reviews", {})[user["email"]] = {
            "kind": r["kind"], "check": r["check"],
            "removed": {k: max(0, int(removed.get(k, 0) or 0)) for k in ("ids", "emails", "phones", "names")},
            "at": now_ms(),
        }
        return None
    if kind == "updateSubmission":
        require(lecturer, "lecturer only")
        sub = state["assignments"][a["aid"]]["submissions"][a["email"]]
        for k in ("grade", "feedback"):
            if k in a["fields"]:
                sub[k] = a["fields"][k]
        return None

    if kind == "resetDemo":
        require(lecturer, "lecturer only")
        PDFS.clear()
        fresh = empty_state()
        fresh["version"] = state["version"]
        state.clear()
        state.update(fresh)
        return None

    raise Denied(f"unknown action {kind!r}")


def view_for(state: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    """Returns the part of the database this user may see.

    Lecturer: everything except the secret codes. Student: no class list, no codes,
    only their own attendance, public + own comments, only their own quiz answers and
    submissions.
    """
    if user["role"] == "lecturer":
        v = json.loads(json.dumps(state))
        for sub in v["sub"].values():
            sub["codes"] = {}
            sub.pop("quizKeys", None)          # read with the quizKey action
        for aid, asg in v["assignments"].items():
            asg.pop("reviews", None)           # the AI's reviews are the students' own (decision 28-29 Nov 2026)
            # a file is shown once all of its pieces have come (it is sent after its name)
            asg["files"] = [f for f in asg.get("files", []) if file_parts(aid, f) is not None]
        return v
    me, uid = user["email"], user["uid"]
    out: dict[str, Any] = {"version": state["version"], "roster": {}, "sessions": state["sessions"],
                           "sub": {}, "assignments": {}, "course": state.get("course", {"name": ""}),
                           "courseInfo": state.get("courseInfo", {})}
    for sid, sub in state["sub"].items():
        out["sub"][sid] = {
            "codes": {},
            "attendance": {k: r for k, r in sub["attendance"].items() if k == me},
            "comments": [c for c in sub["comments"] if c["visibility"] == "public" or c["authorUid"] == uid],
            "transcript": sub["transcript"],
            "reactions": sub.get("reactions", {}),          # only on public comments; counts are shown, not names
            "photo": sub.get("photo"),
            "claims": {k: {"v": c["v"]} for k, c in sub.get("claims", {}).items()},   # which boxes, not who
            "requests": {k: r for k, r in sub.get("requests", {}).items() if k == me},
            "quizzes": {qid: {**q, "answers": {k: x for k, x in q["answers"].items() if x["uid"] == uid}}
                        for qid, q in sub.get("quizzes", {}).items()},
        }
    for aid, a in state["assignments"].items():
        others = [line for k, line in a.get("digest", {}).items() if k != me]
        out["assignments"][aid] = {
            **a,
            "submissions": {k: s for k, s in a["submissions"].items() if k == me},
            # a file is shown once all of its pieces have come (it is sent after its name)
            "files": [f for f in a.get("files", []) if file_parts(aid, f) is not None],
            "checks": {k: c for k, c in a.get("checks", {}).items() if k == me},
            "reviews": {k: r for k, r in a.get("reviews", {}).items() if k == me},
            # the other students' sentences, with no key that tells whose they are
            "digest": {f"s{i}": line for i, line in enumerate(others[:MAX_DIGEST_PEERS])},
        }
    return out


def sign_in(state: dict[str, Any], body: dict[str, Any]) -> dict[str, Any]:
    """Signs in: the lecturer with the password printed at start, a student with an email on the list."""
    if body.get("role") == "lecturer":
        require(secrets.compare_digest(str(body.get("password", "")), LECTURER_PASSWORD), "wrong password")
        return {"uid": "lecturer", "email": "lecturer@local", "name": "המרצה", "role": "lecturer"}
    email = str(body.get("email", "")).strip().lower()
    entry = state["roster"].get(email)
    require(entry is not None and not entry.get("staff"), "not-on-list")
    return {"uid": "u-" + email, "email": email, "name": f"{entry['first']} {entry['last']}", "role": "student"}


# ---------------------------------------------------------------------------
#  HTTP
# ---------------------------------------------------------------------------


class Handler(SimpleHTTPRequestHandler):
    """Static files from web/ + the small JSON API under /api/."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        """Serves the files of web/."""
        super().__init__(*args, directory=str(WEB), **kwargs)

    def log_message(self, fmt: str, *args: Any) -> None:  # quiet console
        """Writes nothing: a line per request would hide the server's own messages."""

    def end_headers(self) -> None:
        """Every answer says "no-cache", so a phone always gets the newest page."""
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def guess_type(self, path: str) -> str:
        """JavaScript and the manifest get the types the browsers need (modules are refused otherwise)."""
        if str(path).endswith(".js"):
            return "text/javascript; charset=utf-8"
        if str(path).endswith(".webmanifest"):
            return "application/manifest+json"
        return super().guess_type(path)

    # ----- API
    def do_GET(self) -> None:  # noqa: N802 (http.server naming)
        """/api/state, an assignment's sheet, file or submitted PDF (signed in), /api/info, else a file of web/
        (the AI key file only for this PC)."""
        if self.path.startswith("/api/state"):
            user = self.user()
            if user is None:
                return self.reply(HTTPStatus.UNAUTHORIZED, {"error": "sign in"})
            with LOCK:
                return self.reply(HTTPStatus.OK, {"user": user, "state": view_for(STATE, user)})
        if self.path.startswith("/api/pdf"):
            # the assignment sheet: any signed-in user (lecturer or a student on the class list)
            if self.user() is None:
                return self.reply(HTTPStatus.UNAUTHORIZED, {"error": "sign in"})
            aid = parse_qs(urlparse(self.path).query).get("aid", [""])[0]
            with LOCK:
                parts = pdf_parts(STATE, aid)
            if parts is None:
                return self.reply(HTTPStatus.NOT_FOUND, {"error": "no pdf"})
            return self.reply(HTTPStatus.OK, {"parts": parts})
        if self.path.startswith("/api/file"):
            # a file the lecturer added to an assignment (decision 87): any signed-in user
            if self.user() is None:
                return self.reply(HTTPStatus.UNAUTHORIZED, {"error": "sign in"})
            q = parse_qs(urlparse(self.path).query)
            aid, fid = q.get("aid", [""])[0], q.get("fid", [""])[0]
            with LOCK:
                asg = STATE["assignments"].get(aid)
                f = next((x for x in (asg or {}).get("files", []) if x["id"] == fid), None)
                parts = file_parts(aid, f) if f is not None else None
            if parts is None:
                return self.reply(HTTPStatus.NOT_FOUND, {"error": "no file"})
            return self.reply(HTTPStatus.OK, {"parts": parts})
        if self.path.startswith("/api/subpdf"):
            # a student's submitted PDF: the lecturer, or the student who sent it
            user = self.user()
            if user is None:
                return self.reply(HTTPStatus.UNAUTHORIZED, {"error": "sign in"})
            q = parse_qs(urlparse(self.path).query)
            aid, email = q.get("aid", [""])[0], q.get("email", [""])[0].lower()
            if user["role"] != "lecturer" and user["email"] != email:
                return self.reply(HTTPStatus.FORBIDDEN, {"error": "not yours"})
            with LOCK:
                parts = sub_pdf_parts(STATE, aid, email)
            if parts is None:
                return self.reply(HTTPStatus.NOT_FOUND, {"error": "no pdf"})
            return self.reply(HTTPStatus.OK, {"parts": parts})
        if self.path.startswith("/api/info"):
            return self.reply(HTTPStatus.OK, {"server": "smartclass", "urls": urls()})
        if "ai-key.local" in self.path and self.client_address[0] not in ("127.0.0.1", "::1"):
            # the built-in AI key is for the lecturer's PC only, never for the phones
            return self.reply(HTTPStatus.NOT_FOUND, {"error": "not found"})
        return super().do_GET()

    def do_POST(self) -> None:  # noqa: N802
        """/api/signin and /api/action, with a size limit."""
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            return self.reply(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "too large"})
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.reply(HTTPStatus.BAD_REQUEST, {"error": "bad json"})
        if self.path == "/api/signin":
            with LOCK:
                try:
                    user = sign_in(STATE, body)
                except Denied as e:
                    return self.reply(HTTPStatus.FORBIDDEN, {"error": str(e)})
            token = secrets.token_urlsafe(24)
            with LOCK:
                TOKENS[token] = user
                save_tokens()
            return self.reply(HTTPStatus.OK, {"token": token, "user": user})
        if self.path == "/api/action":
            user = self.user()
            if user is None:
                return self.reply(HTTPStatus.UNAUTHORIZED, {"error": "sign in"})
            with LOCK:
                try:
                    result = apply_action(STATE, user, body)
                except Denied as e:
                    return self.reply(HTTPStatus.FORBIDDEN, {"error": str(e)})
                except (KeyError, TypeError, ValueError) as e:
                    return self.reply(HTTPStatus.BAD_REQUEST, {"error": f"bad request: {e}"})
                STATE["version"] += 1
                save()
                if body.get("type") in ("pdfPart", "subPdfPart", "resetDemo", "filePart", "removeFile"):
                    save_pdfs()
                return self.reply(HTTPStatus.OK, {"result": result, "state": view_for(STATE, user)})
        return self.reply(HTTPStatus.NOT_FOUND, {"error": "no such api"})

    def user(self) -> dict[str, Any] | None:
        """Returns the signed-in user of this request (Bearer token), or None."""
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return None
        return TOKENS.get(auth[7:])

    def reply(self, code: int, obj: Any) -> None:
        """Sends a JSON answer."""
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def lan_ip() -> str:
    """Returns this computer's address on the Wi-Fi (no packet is sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def urls() -> dict[str, str]:
    """Addresses for the PC and for phones."""
    return {"pc": f"https://localhost:{PORT}/?lan=1", "phones": f"https://{lan_ip()}:{PORT}/?lan=1"}


class ClassServer(ThreadingHTTPServer):
    """The HTTP server, with room for a whole class that scans in the same seconds.

    Python's default lets only 5 connections wait; the 6th phone that connects in the same
    moment is refused. Found by TC-SRV-23 (40 automatic students at once).
    """

    request_queue_size = 128


def make_server(port: int, use_tls: bool = True) -> ThreadingHTTPServer:
    """Creates the server (HTTPS with the demo certificate, or plain HTTP for tests)."""
    httpd = ClassServer(("0.0.0.0", port), Handler)
    if use_tls:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(CERT), keyfile=str(KEY))
        httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
    return httpd


def main() -> None:
    """Starts the server and prints the addresses and the lecturer password."""
    global PORT
    numbers = [a for a in sys.argv[1:] if a.isdigit()]
    if numbers:
        PORT = int(numbers[0])
    load()
    load_pdfs()
    load_tokens()
    httpd = None
    last_error: OSError | None = None
    first = PORT
    for port in range(first, first + PORT_TRIES):
        try:
            httpd = make_server(port, use_tls="--http" not in sys.argv)
            PORT = port
            break
        except OSError as e:
            last_error = e
    if httpd is None:
        print(f"Could not open a port {first}-{first + PORT_TRIES - 1}: {last_error}")
        return
    u = urls()
    print("SmartClass local server is running. Keep this window open; close it to stop.\n")
    print(f"  Lecturer (this PC):  {u['pc']}")
    print(f"  Students (phones on the same Wi-Fi):  {u['phones']}")
    print(f"  Lecturer password:  {LECTURER_PASSWORD}\n")
    print('The browser will warn "not secure" once (demo certificate): Advanced -> Proceed.')
    print("If Windows asks about the firewall: allow on PRIVATE networks.")
    if "--no-browser" not in sys.argv:
        webbrowser.open(u["pc"])
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
