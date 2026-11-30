"""Plants one bug at a time in a throwaway copy of the project and checks that a test notices it.

A test suite that never fails proves little. Each bug below breaks one promise of the
design (a photo must not register, a code must expire, no name in a transcript...).
The script copies the project to a temporary folder, plants the bug there, runs the
tests, and prints which test caught it. The real files are never changed.

Run:  python tools/planted_bugs.py        (needs Node 18+ and Python 3.10+)
      python tools/planted_bugs.py scanner    only the bugs whose description has that word
"""

import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP = shutil.ignore_patterns(".git", "node_modules", "__pycache__", "*.local.js", "data.json", "tokens.json", "pdfs.json")

# what breaks, the file, the line as it is, the line with the bug, which tests to run
BUGS = [
    ("an old code is accepted for ever", "web/js/core/payload.js",
     "return nowMs - createdMs <= 2 * CODE.ROTATE_MS + CODE.NETWORK_SLACK_MS;", "return true;", "js"),
    ("a second registration is allowed", "server/server.py",
     'require(user["email"] not in sub["attendance"], "already")      # once per lecture', "pass", "py"),
    ("a mismatch is noticed only above 30%", "web/js/core/faces.js",
     "MISMATCH_SLACK: 0.03,", "MISMATCH_SLACK: 0.30,", "js"),
    ("the speaker's real name is stored", "web/js/core/transcript.js",
     "line += speakerWord + ' ' + alias.get(c.who) + ': ';", "line += c.who + ': ';", "js"),
    ("the dark squares of the code keep one colour (a photo could read it)", "web/js/core/noisyqr.js",
     "out[i] = mix(this.seed, i, epoch, 1) & 1;", "out[i] = 1;", "js"),
    ("deleting the class photo leaves it in the data", "server/server.py",
     'for k in ("photo", "claims", "requests"):', "for k in ():", "py"),
    ("a class photo is kept for ever", "web/js/core/faces.js",
     "s.photoUntil > 0 && now >= s.photoUntil)", "s.photoUntil > 0 && false)", "js"),
    ("a late submission counts as on time", "web/js/core/assignments.js",
     "if (due === 0 || !submittedAt || submittedAt <= due)", "if (true)", "js"),
    ("a student may read the lecturer's report", "server/server.py",
     '"transcript": sub["transcript"],', '"transcript": sub["transcript"], "coach": sub.get("coach"),', "py"),
    ("a lesson that nobody ended stays open for ever", "web/js/core/schedule.js",
     "return s.endedAt === null && now - s.startedAt > LESSON.MAX_HOURS * 3600 * 1000;", "return false;", "js"),
    ("a student who asked for a box is held in the class photo", "web/js/core/faces.js",
     "        return 'asked';", "        return 'mark';", "js"),
    ("one phone registers two students in a lesson", "web/js/core/staff.js",
     "return lock.uid === myUid ? 'mine' : 'used';", "return 'mine';", "js"),
    ("a lecturer can remove himself, and the list can be left empty", "web/js/core/staff.js",
     "canRemove: byEmail && !mine", "canRemove: byEmail", "js"),
    ("a student's ID number reaches the AI", "web/js/core/privacy.js",
     "        return PRIVACY.ID_TAG;", "        return all;", "js"),
    ("a recording link may be page code (javascript:)", "web/js/core/course.js",
     "return s.length <= COURSE.LINK_MAX && LINK.test(s) ? s : null;", "return s;", "js"),
    ("the lecturer gets the students' AI reviews", "server/server.py",
     'asg.pop("reviews", None)', 'asg.get("reviews", None)', "py"),
    ("a student who must scan lands on his course page", "web/js/core/course.js",
     "return lessonOpen && (step === 'scan' || step === 'mark') ? 'lesson' : 'course';", "return 'course';", "js"),
    ("the scanner looks at brightness only (the yellow code is not read)", "web/js/core/scan-engine.js",
     "constructor(side, read, channels = [CHANNELS.LUMA, CHANNELS.BLUE, CHANNELS.BLUE_INVERTED], useFrame = true)",
     "constructor(side, read, channels = [CHANNELS.LUMA], useFrame = true)", "js"),
    ("the scanner never leaves its first picture (an edge in brightness holds it)", "web/js/core/scan-engine.js",
     "if (this.misses >= CHANNELS.SWITCH_AFTER && found.length > 1)", "if (false)", "js"),
    ("the scanner never sees blue (the blue code is not read)", "web/js/core/scan-engine.js",
     "else if (rgba[i + 2] - luma >= CHANNELS.COLOUR_GAP)", "else if (false)", "js"),
    ("the scanner never looks for the frame (a turning hand smears the code)", "web/js/core/scan-engine.js",
     "const ring = this.useFrame ? findFrame(toGrey(msg.rgba), this.side) : null;", "const ring = null;", "js"),
    ("a comment that starts with = runs as a formula in the lecturer's Excel", "web/js/core/archive.js",
     "if (typeof v === 'string' && ARCHIVE.FORMULA_START.test(s) && !ARCHIVE.PLAIN_NUMBER.test(s))", "if (false)", "js"),
    ("the board never offers the strong code when the gentle one is not read", "web/js/core/noisyqr.js",
     "if (gentleSince === null || now - gentleSince < NOISE.HELP.AFTER_MS)", "if (true)", "js"),
    ("a student who missed most lessons is not listed as needing attention", "web/js/core/sheet.js",
     ".filter((s) => s.attended < LOW.SHARE * lessons)", ".filter((s) => false)", "js"),
    ("a private comment reaches the summary that every student reads", "web/js/ai/prompts.js",
     "if (!c || c.visibility !== 'public' || c.fromLecturer === true)", "if (!c)", "js"),
    ("the photo test shows one photo as if it were ten joined", "web/js/core/noisyqr.js",
     "out[i + c] = Math.round(sum / n);", "out[i + c] = photos[0][i + c];", "js"),
    ("a student who leaves one course is taken off the whole class list", "web/js/core/courses.js",
     "const rest = coursesOf(e).filter((c) => c !== cid);", "const rest = [];", "js"),
    ("the lecturer sees the lessons of every course", "web/js/data/course-scope.js",
     "return inner.watchSessions((list) => cb(list.filter(mine)));", "return inner.watchSessions(cb);", "js"),
    ("a student who got more time is still late by the class's deadline", "web/js/core/requests.js",
     "return Object.assign({}, a, { dueAt: ext.until, extended: true });", "return a;", "js"),
    ("an answered request stays lit on the lecturer's home", "web/js/core/requests.js",
     "waiting: asks.filter((r) => r && r.status === 'pending').length,", "waiting: asks.length,", "js"),
    ("the lecturer's \"was not there\" in the sheet marks the student present", "web/js/core/sheet.js",
     "return { change: true, write: present ? STATUS.MANUAL : null };", "return { change: true, write: STATUS.MANUAL };", "js"),
    ("a recording is cut in the middle of a word (no quiet moment is looked for)", "web/js/core/audio-pieces.js",
     "if (sum < quiet)", "if (false)", "js"),
    ("a piece of a recording is too big for one request to the AI", "web/js/core/audio-pieces.js",
     "PIECE_S: 300,", "PIECE_S: 900,", "js"),
    ("a student who registered without opening the lesson first is not counted as joined", "web/js/core/course.js",
     "if (r.status === 'present' && r.scannedAt && (!at.has(r.email) || r.scannedAt < at.get(r.email)))", "if (false)", "js"),
    ("a private note reaches the lesson's timeline and the lecturer's AI report", "web/js/core/timeline.js",
     ".filter((c) => c && c.visibility === 'public' && c.fromLecturer !== true", ".filter((c) => c && c.fromLecturer !== true", "js"),
    ("a practice lesson counts as a lesson on the course's card", "web/js/core/overview.js",
     "courseOf(s) === c.id && s.practice !== true", "courseOf(s) === c.id", "js"),
    ("a file bigger than 5 MB is added to an assignment", "web/js/core/assignment-updates.js",
     "if (file.size > UPDATES.FILE_MAX_BYTES)", "if (false)", "js"),
    ("a student may write a note on an assignment (local server)", "server/server.py",
     'if kind == "addNote":\n        require(lecturer, "lecturer only")', 'if kind == "addNote":\n        require(True, "lecturer only")', "py"),
]


def failing_tests(copy: pathlib.Path, kind: str) -> list[str]:
    """Runs one suite in the copy and returns the names of the tests that failed."""
    if kind == "js":
        run = subprocess.run("node --test web/test/*.test.js", shell=True, cwd=copy, capture_output=True, text=True)
        return re.findall(r"^not ok \d+ - (TC-[A-Z0-9]+-\d+)", run.stdout, flags=re.M)
    run = subprocess.run([sys.executable, "-m", "unittest", "test_server"], cwd=copy / "server", capture_output=True, text=True)
    found = re.findall(r"(?:FAIL|ERROR): test_(tc_srv_\d+)", run.stderr)
    return sorted({name.upper().replace("_", "-") for name in found})


def main() -> int:
    """Plants every bug in turn (or those whose description has the word given); returns 0 when each one was caught."""
    words = sys.argv[1:]
    bugs = [b for b in BUGS if all(w.lower() in b[0].lower() for w in words)]
    missed = 0
    with tempfile.TemporaryDirectory() as tmp:
        copy = pathlib.Path(tmp) / "project"
        shutil.copytree(ROOT, copy, ignore=SKIP)
        for what, path, good, bad, kind in bugs:
            target = copy / path
            source = target.read_text(encoding="utf-8")
            if source.count(good) != 1:
                print(f"NOT PLANTED  {what}  (the line changed in {path}: update this script)")
                missed += 1
                continue
            target.write_text(source.replace(good, bad), encoding="utf-8")
            try:
                caught = failing_tests(copy, kind)
            finally:
                target.write_text(source, encoding="utf-8")
            if caught:
                print(f"caught       {what}  <-  {', '.join(caught)}")
            else:
                print(f"NOT CAUGHT   {what}")
                missed += 1
    print(f"# planted {len(bugs)} · caught {len(bugs) - missed} · missed {missed}")
    return 0 if missed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
