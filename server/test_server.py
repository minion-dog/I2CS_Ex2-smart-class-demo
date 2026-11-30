"""Tests for the local server's rules and privacy (the same checks as firestore.rules).

Run:  python -m unittest server/test_server.py
"""

import json
import os
import threading
import time
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault("SMARTCLASS_PASSWORD", "test-password")  # do not write lecturer-password.txt

import server as srv  # noqa: E402

LECTURER = {"uid": "lecturer", "email": "lecturer@local", "name": "L", "role": "lecturer"}


def student(email):
    """A signed-in student with this e-mail."""
    return {"uid": "u-" + email, "email": email, "name": email, "role": "student"}


class RulesTest(unittest.TestCase):
    """apply_action / view_for / sign_in, without HTTP."""

    def setUp(self):
        """A class list of two students and a lecturer's helper, one lesson and its code."""
        self.s = srv.empty_state()
        srv.apply_action(self.s, LECTURER, {"type": "saveRoster", "entries": [
            {"first": "D", "last": "L", "id": "1", "email": "Dana@demo", "group": "3", "staff": False},
            {"first": "Y", "last": "C", "id": "2", "email": "yossi@demo", "group": "3", "staff": False},
            {"first": "T", "last": "A", "id": "3", "email": "ta@demo", "group": "", "staff": True}]})
        self.sid = srv.apply_action(self.s, LECTURER, {"type": "createSession", "title": "L1"})
        srv.apply_action(self.s, LECTURER, {"type": "publishCode", "sid": self.sid, "token": "tok"})
        self.dana = student("dana@demo")
        self.yossi = student("yossi@demo")

    def scan(self, who, token="tok"):
        """A scan of the code by a student."""
        return srv.apply_action(self.s, who, {"type": "markMe", "sid": self.sid, "token": token})

    def test_tc_srv_1_a_real_scan_is_in_class(self):
        """TC-SRV-1: a real code of this lecture = in class (no location); Zoom marks do not exist."""
        self.assertEqual(self.scan(self.dana), "present")
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.yossi, {"type": "markZoom", "sid": self.sid, "digits": "1234"})

    def test_tc_srv_2_fake_code_and_second_scan_are_rejected(self):
        """TC-SRV-2: only a real code of this lecture, and only once."""
        with self.assertRaises(srv.Denied):
            self.scan(self.dana, token="made-up")
        self.scan(self.dana)
        with self.assertRaises(srv.Denied):
            self.scan(self.dana)

    def test_tc_srv_3_student_cannot_do_lecturer_things(self):
        """TC-SRV-3: deny by default for lecturer actions."""
        for a in ({"type": "publishCode", "sid": self.sid, "token": "x"},
                  {"type": "setAttendance", "sid": self.sid, "email": "dana@demo", "status": "manual"},
                  {"type": "saveRoster", "entries": []},
                  {"type": "resetDemo"}):
            with self.assertRaises(srv.Denied):
                srv.apply_action(self.s, self.dana, a)

    def test_tc_srv_4_student_view_hides_secrets(self):
        """TC-SRV-4: no codes, no class list, no other students' records or private comments."""
        self.scan(self.dana)
        self.scan(self.yossi)
        srv.apply_action(self.s, self.yossi, {"type": "addComment", "sid": self.sid, "text": "secret", "visibility": "private"})
        srv.apply_action(self.s, self.yossi, {"type": "addComment", "sid": self.sid, "text": "hello", "visibility": "public"})
        v = srv.view_for(self.s, self.dana)
        sub = v["sub"][self.sid]
        self.assertEqual(sub["codes"], {})
        self.assertEqual(v["roster"], {})
        self.assertEqual(list(sub["attendance"]), ["dana@demo"])
        self.assertEqual([c["text"] for c in sub["comments"]], ["hello"])
        lect = srv.view_for(self.s, LECTURER)
        self.assertEqual(lect["sub"][self.sid]["codes"], {})
        self.assertEqual(len(lect["sub"][self.sid]["comments"]), 2)

    def test_tc_srv_12_old_code_is_refused(self):
        """TC-SRV-12: a code older than the current + previous one (5 s each, + 2 s) is refused."""
        self.s["sub"][self.sid]["codes"]["tok"]["createdAt"] -= srv.CODE_TTL_MS + 1
        with self.assertRaises(srv.Denied):
            self.scan(self.dana)
        srv.apply_action(self.s, LECTURER, {"type": "publishCode", "sid": self.sid, "token": "tok2"})
        self.assertEqual(self.scan(self.dana, token="tok2"), "present")

    def photo(self, v=1):
        """The lecturer saves a class photo with three boxes."""
        boxes = [{"id": i, "x": 0.1 * i, "y": 0.5, "w": 0.05, "h": 0.06} for i in (1, 2, 3)]
        srv.apply_action(self.s, LECTURER, {"type": "savePhoto", "sid": self.sid, "v": v, "aspect": 1.6,
                                            "image": "data:image/jpeg;base64,AAAA", "boxes": boxes})

    def choose(self, who, face, v=1):
        """A student taps a face in the class photo."""
        return srv.apply_action(self.s, who, {"type": "chooseFace", "sid": self.sid, "v": v, "face": face})

    def test_tc_srv_13_one_student_per_face(self):
        """TC-SRV-13: scan first; a face can be taken once; changing my choice frees my old face; others see WHICH, not WHO."""
        self.photo()
        with self.assertRaises(srv.Denied):
            self.choose(self.dana, 1)                    # did not scan
        self.scan(self.dana)
        self.scan(self.yossi)
        self.choose(self.dana, 1)
        with self.assertRaises(srv.Denied):
            self.choose(self.yossi, 1)                   # taken
        self.choose(self.dana, 2)                        # changed her mind: 1 is free again
        self.assertEqual(sorted(self.s["sub"][self.sid]["claims"]), ["1_2"])
        with self.assertRaises(srv.Denied):
            self.choose(self.yossi, 2)                   # taken now
        with self.assertRaises(srv.Denied):
            self.choose(self.yossi, 9)                   # no such box
        self.choose(self.yossi, 1)
        claims = srv.view_for(self.s, self.yossi)["sub"][self.sid]["claims"]
        self.assertEqual(sorted(claims), ["1_1", "1_2"])
        self.assertNotIn("uid", json.dumps(claims))
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "savePhoto", "sid": self.sid, "v": 2, "aspect": 1,
                                                 "image": "data:image/jpeg;base64,A", "boxes": []})

    def test_tc_srv_14_not_in_photo_new_photo_and_freeing(self):
        """TC-SRV-14: "not in the photo" can still choose later; a new photo asks again; the lecturer frees a box."""
        self.photo()
        self.scan(self.dana)
        self.choose(self.dana, srv.NOT_FOUND)
        self.choose(self.dana, 3)                        # found herself after all
        self.photo(v=2)
        self.choose(self.dana, 3, v=2)                   # new photo: choose again
        srv.apply_action(self.s, LECTURER, {"type": "freeFace", "sid": self.sid, "v": 2, "face": 3, "email": "dana@demo"})
        me = self.s["sub"][self.sid]["attendance"]["dana@demo"]
        self.assertIsNone(me["face"])
        self.scan(self.yossi)
        self.choose(self.yossi, 3, v=2)                  # the freed box can be taken

    def test_tc_srv_15_box_request(self):
        """TC-SRV-15: no box on me -> request; one open at a time; accepted = new box + mine; refused can retry."""
        self.photo()
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "requestBox", "sid": self.sid, "v": 1,
                                                 "box": {"x": 0.9, "y": 0.5, "w": 0.2, "h": 0.06}})   # did not scan
        self.scan(self.dana)
        req = {"type": "requestBox", "sid": self.sid, "v": 1, "box": {"x": 0.97, "y": 0.5, "w": 0.05, "h": 0.06}}
        srv.apply_action(self.s, self.dana, req)
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, req)                     # one open request
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "resolveBoxRequest", "sid": self.sid, "email": "dana@demo", "ok": True})
        srv.apply_action(self.s, LECTURER, {"type": "resolveBoxRequest", "sid": self.sid, "email": "dana@demo",
                                            "ok": False, "reason": "AI: no person seen"})
        srv.apply_action(self.s, self.dana, req)                         # refused: may try again
        new_id = srv.apply_action(self.s, LECTURER, {"type": "resolveBoxRequest", "sid": self.sid, "email": "dana@demo",
                                                     "ok": True, "reason": "AI: a person is there"})
        sub = self.s["sub"][self.sid]
        self.assertEqual(new_id, 4)
        self.assertEqual(sub["attendance"]["dana@demo"]["face"], 4)
        self.assertIn("1_4", sub["claims"])
        self.assertEqual(len(sub["photo"]["boxes"]), 4)
        view = srv.view_for(self.s, self.yossi)["sub"][self.sid]
        self.assertEqual(view["requests"], {})                           # others' requests are hidden

    def test_tc_srv_17_reactions(self):
        """TC-SRV-17: emoji reactions only on public comments, each emoji once per person, others see counts."""
        srv.apply_action(self.s, self.yossi, {"type": "addComment", "sid": self.sid, "text": "secret", "visibility": "private"})
        srv.apply_action(self.s, self.yossi, {"type": "addComment", "sid": self.sid, "text": "why?", "visibility": "public"})
        priv, pub = [c["id"] for c in self.s["sub"][self.sid]["comments"]]
        react = lambda who, cid, e: srv.apply_action(self.s, who, {"type": "react", "sid": self.sid, "cid": cid, "emojis": e})
        with self.assertRaises(srv.Denied):
            react(self.dana, priv, ["like"])                              # private: no reactions
        react(self.dana, pub, ["like", "like", "bomb", "think"])          # cleaned: each once, known only
        react(self.yossi, pub, ["like"])
        react(LECTURER, pub, ["wow"])
        view = srv.view_for(self.s, self.dana)["sub"][self.sid]["reactions"]
        self.assertEqual(sorted(view), sorted([f"{pub}_{self.dana['uid']}", f"{pub}_{self.yossi['uid']}", f"{pub}_{LECTURER['uid']}"]))
        self.assertEqual(view[f"{pub}_{self.dana['uid']}"]["emojis"], ["like", "think"])
        react(self.dana, pub, [])                                          # take my reaction back
        self.assertNotIn(f"{pub}_{self.dana['uid']}", self.s["sub"][self.sid]["reactions"])

    def test_tc_srv_21_transcript_file_and_lecturer_report(self):
        """TC-SRV-21: a transcript file replaces the old one; the lesson report is the lecturer's only."""
        add = lambda i, text: srv.apply_action(self.s, LECTURER, {"type": "addTranscript", "sid": self.sid, "index": i, "text": text})
        add(1, "live piece")
        srv.apply_action(self.s, LECTURER, {"type": "clearTranscript", "sid": self.sid})
        add(0, "[0:00] Speaker 1: from the file")
        self.assertEqual([p["text"] for p in self.s["sub"][self.sid]["transcript"].values()], ["[0:00] Speaker 1: from the file"])
        coach = {"stats": {"minutes": 90, "wpm": 120}, "report": {"improve": ["repeat the definition"]}, "at": 1}
        srv.apply_action(self.s, LECTURER, {"type": "saveCoach", "sid": self.sid, "coach": coach})
        self.assertEqual(srv.view_for(self.s, LECTURER)["sub"][self.sid]["coach"], coach)
        student = srv.view_for(self.s, self.dana)["sub"][self.sid]
        self.assertNotIn("coach", student)                                # feedback for the lecturer: never sent to students
        self.assertEqual(len(student["transcript"]), 1)                   # the transcript itself is for everyone
        for a in ({"type": "clearTranscript", "sid": self.sid},
                  {"type": "saveCoach", "sid": self.sid, "coach": coach}):
            with self.assertRaises(srv.Denied):
                srv.apply_action(self.s, self.dana, a)
        with self.assertRaises(srv.Denied):                               # a report is small: a huge one is refused
            srv.apply_action(self.s, LECTURER, {"type": "saveCoach", "sid": self.sid, "coach": {"x": "y" * 30000}})

    def test_tc_srv_22_photo_kept_for_appeals_then_deleted(self):
        """TC-SRV-22: after the lesson the photo stays for appeals (marking still works); deleting it leaves numbers only."""
        self.photo()
        self.scan(self.dana)
        self.scan(self.yossi)
        self.choose(self.dana, 1)
        srv.apply_action(self.s, self.yossi, {"type": "requestBox", "sid": self.sid, "v": 1,
                                              "box": {"x": 0.5, "y": 0.5, "w": 0.05, "h": 0.06}})
        kept = {"v": 1, "count": 3, "inPerson": 2, "confirmed": 1, "notFound": 0, "at": 7}
        until = srv.now_ms() + 7 * 24 * 3600 * 1000
        end = {"type": "endSession", "sid": self.sid, "headcount": kept, "photoUntil": until}
        with self.assertRaises(srv.Denied):                               # only the lecturer ends a lesson
            srv.apply_action(self.s, self.dana, end)
        srv.apply_action(self.s, LECTURER, end)
        session = self.s["sessions"][self.sid]
        self.assertIsNotNone(session["endedAt"])
        self.assertEqual((session["headcount"], session["photoUntil"]), (kept, until))
        sub = self.s["sub"][self.sid]
        self.assertIn("photo", sub)                                       # still there: the appeal week
        self.choose(self.yossi, 2)                                        # a student who could not mark himself in class
        self.assertEqual(sorted(sub["claims"]), ["1_1", "1_2"])
        final = {**kept, "confirmed": 2}
        forget = {"type": "forgetPhoto", "sid": self.sid, "headcount": final}
        with self.assertRaises(srv.Denied):                               # only the lecturer deletes the photo
            srv.apply_action(self.s, self.dana, forget)
        srv.apply_action(self.s, LECTURER, forget)
        self.assertEqual((session["headcount"], session["photoUntil"]), (final, None))
        for gone in ("photo", "claims", "requests"):
            self.assertNotIn(gone, sub)
        self.assertNotIn("data:image", json.dumps(self.s))                # no picture is left anywhere in the data
        self.assertEqual(sub["attendance"]["yossi@demo"]["face"], 2)      # his record still says he marked himself
        for who in (LECTURER, self.dana):
            self.assertIsNone(srv.view_for(self.s, who)["sub"][self.sid].get("photo"))
        with self.assertRaises(srv.Denied):                               # nothing left to mark
            self.choose(self.dana, 3)

    def test_tc_srv_16_quiz(self):
        """TC-SRV-16: quiz key hidden from students; answers only while the question is open, once, in time."""
        qid = srv.apply_action(self.s, LECTURER, {"type": "createQuiz", "sid": self.sid, "quiz": {"title": "Q", "questions": [
            {"q": "2+2?", "options": ["3", "4"], "correct": 1, "seconds": 20}]}})
        view = srv.view_for(self.s, self.dana)["sub"][self.sid]
        self.assertNotIn("quizKeys", view)
        self.assertNotIn("correct", json.dumps(view["quizzes"][qid]["questions"]))
        answer = {"type": "answerQuiz", "sid": self.sid, "qid": qid, "index": 0, "option": 1}
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, answer)                  # still in the lobby
        st = {"phase": "question", "index": 0, "startedAt": "now", "correct": -1, "starts": [], "top": [], "scores": {}}
        srv.apply_action(self.s, LECTURER, {"type": "setQuizState", "sid": self.sid, "qid": qid, "state": st})
        srv.apply_action(self.s, self.dana, answer)
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, answer)                  # once
        self.s["sub"][self.sid]["quizzes"][qid]["state"]["startedAt"] -= 23_000
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.yossi, answer)                 # too late
        self.assertEqual(srv.apply_action(self.s, LECTURER, {"type": "quizKey", "sid": self.sid, "qid": qid}), [1])
        self.assertEqual(len(srv.view_for(self.s, self.yossi)["sub"][self.sid]["quizzes"][qid]["answers"]), 0)

    def test_tc_srv_5_poll_is_a_quiz_question_without_answer_or_time(self):
        """TC-SRV-5: a KISS poll (no correct answer, no time): answered late is fine, once, only while open."""
        qid = srv.apply_action(self.s, LECTURER, {"type": "createQuiz", "sid": self.sid, "quiz": {"title": "q", "questions": [
            {"q": "Ready?", "options": ["yes", "no", "a bit", "x", "y", "z"], "correct": -1, "seconds": 0}]}})
        st = {"phase": "question", "index": 0, "startedAt": "now", "correct": -1, "starts": [], "top": [], "scores": {}, "counts": []}
        srv.apply_action(self.s, LECTURER, {"type": "setQuizState", "sid": self.sid, "qid": qid, "state": st})
        self.s["sub"][self.sid]["quizzes"][qid]["state"]["startedAt"] -= 3_600_000      # an hour later: no limit
        answer = {"type": "answerQuiz", "sid": self.sid, "qid": qid, "index": 0, "option": 5}
        srv.apply_action(self.s, self.dana, answer)
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, answer)                     # once
        self.assertEqual(srv.apply_action(self.s, LECTURER, {"type": "quizKey", "sid": self.sid, "qid": qid}), [-1])
        st["phase"] = "end"
        srv.apply_action(self.s, LECTURER, {"type": "setQuizState", "sid": self.sid, "qid": qid, "state": st})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.yossi, answer)                    # closed

    def test_tc_srv_6_submission_links_must_be_http(self):
        """TC-SRV-6: no javascript: links in submissions."""
        aid = srv.apply_action(self.s, LECTURER, {"type": "createAssignment", "assignment": {"title": "Ex2"}})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "submit", "aid": aid, "repoUrl": "javascript:alert(1)", "files": []})
        srv.apply_action(self.s, self.dana, {"type": "submit", "aid": aid, "repoUrl": "https://github.com/a/b", "files": []})
        self.assertEqual(srv.view_for(self.s, self.yossi)["assignments"][aid]["submissions"], {})

    def test_tc_srv_18_assignment_pdf_deadline_and_late(self):
        """TC-SRV-18: the lecturer gives an assignment as a PDF with a deadline and can move it;
        students cannot; the server's clock decides on time / late; the PDF is not in the polled state."""
        make = {"type": "createAssignment", "assignment": {
            "title": "Ex2", "requirements": "1. attendance 2. polls", "due": "2026-11-30", "dueAt": 2_000,
            "pdf": {"name": "Ex2.pdf", "size": 9, "parts": 2}}}
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, make)
        aid = srv.apply_action(self.s, LECTURER, make)
        self.assertIsNone(srv.pdf_parts(self.s, aid))                         # not complete yet
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "pdfPart", "aid": aid, "index": 0, "data": "AAAA"})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "pdfPart", "aid": aid, "index": 2, "data": "AAAA"})
        srv.apply_action(self.s, LECTURER, {"type": "pdfPart", "aid": aid, "index": 1, "data": "BBBB"})
        srv.apply_action(self.s, LECTURER, {"type": "pdfPart", "aid": aid, "index": 0, "data": "AAAA"})
        self.assertEqual(srv.pdf_parts(self.s, aid), ["AAAA", "BBBB"])
        view = srv.view_for(self.s, self.dana)["assignments"][aid]
        self.assertEqual((view["pdf"]["name"], view["dueAt"]), ("Ex2.pdf", 2_000))
        self.assertNotIn("AAAA", json.dumps(srv.view_for(self.s, self.dana)))  # the file itself is fetched on demand
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "updateAssignment", "aid": aid, "fields": {"dueAt": 1}})
        clock = srv.now_ms
        try:
            srv.now_ms = lambda: 3_000                                        # after the deadline
            srv.apply_action(self.s, self.dana, {"type": "submit", "aid": aid, "repoUrl": "https://github.com/a/b", "files": []})
            sub = self.s["assignments"][aid]["submissions"]["dana@demo"]
            self.assertGreater(sub["receivedAt"], self.s["assignments"][aid]["dueAt"])       # late
            srv.apply_action(self.s, LECTURER, {"type": "updateAssignment", "aid": aid, "fields": {"dueAt": 5_000, "due": "2026-12-01"}})
            self.assertLessEqual(sub["receivedAt"], self.s["assignments"][aid]["dueAt"])     # the deadline moved: on time
        finally:
            srv.now_ms = clock
            srv.PDFS.clear()

    def test_tc_srv_25_notes_to_the_class_on_an_assignment(self):
        """TC-SRV-25: after publishing, the lecturer adds, edits and deletes notes on an assignment (a moved
        deadline is a note of its own, never rewritten); students read them and never write them."""
        aid = srv.apply_action(self.s, LECTURER, {"type": "createAssignment", "assignment": {"title": "Ex2", "dueAt": 1000}})
        nid = srv.apply_action(self.s, LECTURER, {"type": "addNote", "aid": aid, "note": {"text": " Use Java 17\r\n "}})
        due = srv.apply_action(self.s, LECTURER, {"type": "addNote", "aid": aid, "note": {"kind": "due", "from": 1000, "to": 5000}})
        for empty in ({"text": "   "}, {"kind": "due", "from": 5, "to": 5}):
            with self.assertRaises(srv.Denied):
                srv.apply_action(self.s, LECTURER, {"type": "addNote", "aid": aid, "note": empty})
        for bad in ({"type": "addNote", "aid": aid, "note": {"text": "x"}}, {"type": "editNote", "aid": aid, "nid": nid, "text": "x"},
                    {"type": "deleteNote", "aid": aid, "nid": nid}):
            with self.assertRaises(srv.Denied):
                srv.apply_action(self.s, self.dana, bad)
        notes = srv.view_for(self.s, self.dana)["assignments"][aid]["notes"]
        self.assertEqual([(n["kind"], n.get("text")) for n in notes], [("note", "Use Java 17"), ("due", None)])
        self.assertEqual((notes[1]["from"], notes[1]["to"]), (1000, 5000))
        srv.apply_action(self.s, LECTURER, {"type": "editNote", "aid": aid, "nid": nid, "text": "Use Java 21"})
        note = self.s["assignments"][aid]["notes"][0]
        self.assertEqual((note["text"], "editedAt" in note), ("Use Java 21", True))
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "editNote", "aid": aid, "nid": due, "text": "x"})
        srv.apply_action(self.s, LECTURER, {"type": "deleteNote", "aid": aid, "nid": nid})
        self.assertEqual([n["id"] for n in self.s["assignments"][aid]["notes"]], [due])
        for i in range(60):
            srv.apply_action(self.s, LECTURER, {"type": "addNote", "aid": aid, "note": {"text": f"n{i}"}})
        self.assertEqual(len(self.s["assignments"][aid]["notes"]), srv.MAX_ASG_NOTES)

    def test_tc_srv_24_the_course_page(self):
        """TC-SRV-24 (29 Nov 2026): the course's name, a lesson's recording link (http(s) only), a
        PDF in a submission, and the AI's review: kept for the student, never shown to the lecturer."""
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "saveCourse", "name": "Mine"})
        srv.apply_action(self.s, LECTURER, {"type": "saveCourse", "name": "  Intro   to SE "})
        self.assertEqual(srv.view_for(self.s, self.dana)["course"], {"name": "Intro to SE"})
        srv.apply_action(self.s, LECTURER, {"type": "updateSession", "sid": self.sid, "fields": {"recordingUrl": "https://zoom.us/rec/1"}})
        self.assertEqual(srv.view_for(self.s, self.dana)["sessions"][self.sid]["recordingUrl"], "https://zoom.us/rec/1")
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "updateSession", "sid": self.sid, "fields": {"recordingUrl": "javascript:alert(1)"}})
        aid = srv.apply_action(self.s, LECTURER, {"type": "createAssignment", "assignment": {"title": "Ex2"}})
        try:
            with self.assertRaises(srv.Denied):
                srv.apply_action(self.s, self.dana, {"type": "subPdfPart", "aid": aid, "index": srv.SUB_PDF_PARTS, "data": "x"})
            srv.apply_action(self.s, self.dana, {"type": "subPdfPart", "aid": aid, "index": 0, "data": "JVBE"})
            srv.apply_action(self.s, self.dana, {"type": "subPdfPart", "aid": aid, "index": 1, "data": "Ri0x"})
            srv.apply_action(self.s, self.dana, {"type": "submit", "aid": aid, "repoUrl": "", "files": [],
                                                 "pdf": {"name": "hw.pdf", "size": 6, "parts": 2}})
            self.assertEqual(srv.sub_pdf_parts(self.s, aid, "dana@demo"), ["JVBE", "Ri0x"])
            self.assertNotIn("JVBE", json.dumps(srv.view_for(self.s, LECTURER)))     # fetched on demand, not polled
            with self.assertRaises(srv.Denied):
                srv.apply_action(self.s, self.dana, {"type": "submit", "aid": aid, "repoUrl": "", "files": [],
                                                     "pdf": {"name": "big.pdf", "size": 6, "parts": srv.SUB_PDF_PARTS + 1}})
        finally:
            srv.PDFS.clear()
        check = {"requirements": [{"req": "README", "status": "met", "where": ""}], "fix": [], "quality": [], "compare": "", "next": [], "summary": ""}
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "saveReview", "aid": aid, "review": {"kind": "submitted", "check": check}})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "saveReview", "aid": aid, "review": {"kind": "grade", "check": check}})
        srv.apply_action(self.s, self.dana, {"type": "saveReview", "aid": aid,
                                             "review": {"kind": "submitted", "check": check, "removed": {"ids": 2, "names": -4}}})
        mine = srv.view_for(self.s, self.dana)["assignments"][aid]["reviews"]
        self.assertEqual((mine["dana@demo"]["kind"], mine["dana@demo"]["removed"]), ("submitted", {"ids": 2, "emails": 0, "phones": 0, "names": 0}))
        self.assertEqual(srv.view_for(self.s, self.yossi)["assignments"][aid]["reviews"], {})
        self.assertNotIn("reviews", srv.view_for(self.s, LECTURER)["assignments"][aid])

    def test_tc_srv_19_the_ai_check_is_the_students(self):
        """TC-SRV-19: a student gets CHECKS_PER_DAY checks a day per assignment; the class digest is
        anonymous (no keys, not my own sentence); the lecturer cannot write an AI review any more."""
        aid = srv.apply_action(self.s, LECTURER, {"type": "createAssignment", "assignment": {"title": "Ex2"}})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "takeCheck", "aid": aid})
        for n in range(1, srv.CHECKS_PER_DAY + 1):
            self.assertEqual(srv.apply_action(self.s, self.dana, {"type": "takeCheck", "aid": aid})["n"], n)
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "takeCheck", "aid": aid})
        self.assertEqual(srv.apply_action(self.s, self.yossi, {"type": "takeCheck", "aid": aid})["n"], 1)   # per student
        clock = srv.now_ms
        try:
            srv.now_ms = lambda: clock() + srv.DAY_MS                         # tomorrow: a new allowance
            self.assertEqual(srv.apply_action(self.s, self.dana, {"type": "takeCheck", "aid": aid})["n"], 1)
        finally:
            srv.now_ms = clock
        srv.apply_action(self.s, self.dana, {"type": "saveDigest", "aid": aid, "line": "A Java app with QR attendance.  " + "x" * 900})
        srv.apply_action(self.s, self.yossi, {"type": "saveDigest", "aid": aid, "line": "A web app with polls."})
        dana = srv.view_for(self.s, self.dana)["assignments"][aid]
        self.assertEqual(list(dana["digest"].values()), ["A web app with polls."])
        self.assertEqual(list(dana["checks"].keys()), ["dana@demo"])
        self.assertNotIn("yossi", json.dumps(dana))
        yossi = srv.view_for(self.s, self.yossi)["assignments"][aid]
        self.assertEqual(len(list(yossi["digest"].values())[0]), srv.MAX_DIGEST)
        srv.apply_action(self.s, self.dana, {"type": "submit", "aid": aid, "repoUrl": "", "files": [{"name": "a.txt", "text": "x"}]})
        srv.apply_action(self.s, LECTURER, {"type": "updateSubmission", "aid": aid, "email": "dana@demo",
                                            "fields": {"grade": 90, "feedback": "good", "review": "forged"}})
        sub = self.s["assignments"][aid]["submissions"]["dana@demo"]
        self.assertEqual((sub["grade"], sub["feedback"]), (90, "good"))
        self.assertNotIn("review", sub)

    def test_tc_srv_7_sign_in(self):
        """TC-SRV-7: students only from the list (case-insensitive), staff rows and strangers refused."""
        self.assertEqual(srv.sign_in(self.s, {"email": "DANA@demo"})["role"], "student")
        with self.assertRaises(srv.Denied):
            srv.sign_in(self.s, {"email": "ta@demo"})
        with self.assertRaises(srv.Denied):
            srv.sign_in(self.s, {"email": "stranger@x.com"})
        with self.assertRaises(srv.Denied):
            srv.sign_in(self.s, {"role": "lecturer", "password": "wrong"})


    def test_tc_srv_27_course_links_and_syllabus(self):
        """TC-SRV-27: the lecturer keeps the course's links and syllabus; every student sees them; a student cannot change them; a bad link is refused."""
        info = {"links": [{"label": "Zoom recordings", "url": "https://ariel.zoom.us/rec/x"},
                          {"label": "", "url": "mailto:l@ariel.ac.il"}],
                "syllabusUrl": "https://moodle.ariel.ac.il/s.pdf", "syllabusText": "Week 1: Git"}
        srv.apply_action(self.s, LECTURER, {"type": "saveCourseInfo", "info": info})
        seen = srv.view_for(self.s, self.dana)["courseInfo"]["main"]
        self.assertEqual([x["url"] for x in seen["links"]], ["https://ariel.zoom.us/rec/x", "mailto:l@ariel.ac.il"])
        self.assertEqual(seen["syllabusText"], "Week 1: Git")
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, self.dana, {"type": "saveCourseInfo", "info": {"links": []}})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "saveCourseInfo", "info": {"links": [{"label": "x", "url": "javascript:alert(1)"}]}})
        with self.assertRaises(srv.Denied):
            srv.apply_action(self.s, LECTURER, {"type": "saveCourseInfo",
                                                "info": {"links": [{"label": "", "url": "https://a.b/" + str(i)} for i in range(13)]}})


class HttpTest(unittest.TestCase):
    """The real HTTP API (plain HTTP on a free port)."""

    @classmethod
    def setUpClass(cls):
        """A real server on a free port, with its own data files."""
        srv.STATE.clear()
        srv.STATE.update(srv.empty_state())
        srv.DATA_FILE = srv.HERE / "test-data.json"
        srv.TOKENS_FILE = srv.HERE / "test-tokens.json"
        cls.httpd = srv.make_server(0, use_tls=False)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        """Stops the server and removes its data files."""
        cls.httpd.shutdown()
        srv.DATA_FILE.unlink(missing_ok=True)
        srv.TOKENS_FILE.unlink(missing_ok=True)

    def call(self, path, body=None, token=None):
        """One HTTP request; returns (status, JSON answer)."""
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}",
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        if token:
            req.add_header("Authorization", "Bearer " + token)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_tc_srv_8_full_flow_over_http(self):
        """TC-SRV-8: sign in, import, open, scan, see; unauthenticated calls refused."""
        self.assertEqual(self.call("/api/state")[0], 401)
        code, r = self.call("/api/signin", {"role": "lecturer", "password": srv.LECTURER_PASSWORD})
        self.assertEqual(code, 200)
        lt = r["token"]
        self.call("/api/action", {"type": "saveRoster", "entries": [
            {"first": "D", "last": "L", "id": "1", "email": "dana@demo", "group": "3", "staff": False}]}, lt)
        _, r = self.call("/api/action", {"type": "createSession", "title": "L1"}, lt)
        sid = r["result"]
        self.call("/api/action", {"type": "publishCode", "sid": sid, "token": "t1"}, lt)
        _, r = self.call("/api/signin", {"email": "dana@demo"})
        st = r["token"]
        code, r = self.call("/api/action", {"type": "markMe", "sid": sid, "token": "t1"}, st)
        self.assertEqual((code, r["result"]), (200, "present"))
        code, r = self.call("/api/action", {"type": "markMe", "sid": sid, "token": "t1"}, st)
        self.assertEqual((code, r["error"]), (403, "already"))
        _, r = self.call("/api/state", token=lt)
        self.assertEqual(r["state"]["sub"][sid]["attendance"]["dana@demo"]["status"], "present")

    def test_tc_srv_23_a_whole_class_of_automatic_students(self):
        """TC-SRV-23: 40 automatic students at once over HTTP: sign in, register, mark themselves, comment, vote."""
        n = 40
        _, r = self.call("/api/signin", {"role": "lecturer", "password": srv.LECTURER_PASSWORD})
        lt = r["token"]
        act = lambda body, token: self.call("/api/action", body, token)
        emails = [f"s{i}@class" for i in range(n)]
        act({"type": "saveRoster", "entries": [
            {"first": f"S{i}", "last": "T", "id": str(i), "email": e, "group": "1", "staff": False} for i, e in enumerate(emails)]}, lt)
        sid = act({"type": "createSession", "title": "Full class"}, lt)[1]["result"]
        act({"type": "publishCode", "sid": sid, "token": "board"}, lt)
        boxes = [{"id": i + 1, "x": 0.02 * (i % 40), "y": 0.3, "w": 0.015, "h": 0.02} for i in range(n)]
        act({"type": "savePhoto", "sid": sid, "v": 1, "aspect": 1.5, "image": "data:image/jpeg;base64,AAAA", "boxes": boxes}, lt)
        qid = act({"type": "createQuiz", "sid": sid, "quiz": {"title": "Understood?", "questions": [
            {"q": "Understood?", "options": ["yes", "more or less", "no"], "correct": -1, "seconds": 120}]}}, lt)[1]["result"]
        act({"type": "setQuizState", "sid": sid, "qid": qid, "state": {
            "phase": "question", "index": 0, "startedAt": "now", "correct": -1, "starts": [], "top": [], "scores": {}, "counts": []}}, lt)

        def student(i):
            """One automatic student: every step must succeed; a second registration and a taken box must be refused."""
            token = self.call("/api/signin", {"email": emails[i]})[1]["token"]
            steps = [
                act({"type": "markMe", "sid": sid, "token": "board"}, token),
                act({"type": "chooseFace", "sid": sid, "v": 1, "face": i + 1}, token),
                act({"type": "addComment", "sid": sid, "text": f"question {i}", "visibility": "private", "anonymous": True}, token),
                act({"type": "answerQuiz", "sid": sid, "qid": qid, "index": 0, "option": i % 3}, token),
            ]
            again = act({"type": "markMe", "sid": sid, "token": "board"}, token)
            taken = act({"type": "chooseFace", "sid": sid, "v": 1, "face": (i + 1) % n + 1}, token)   # a classmate's box
            return [c for c, _ in steps], again[0], taken

        start = time.monotonic()
        with ThreadPoolExecutor(max_workers=n) as pool:
            results = list(pool.map(student, range(n)))
        seconds = time.monotonic() - start
        for codes, again, _ in results:
            self.assertEqual(codes, [200, 200, 200, 200])
            self.assertEqual(again, 403)                                  # registered once only
        sub = self.call("/api/state", token=lt)[1]["state"]["sub"][sid]
        self.assertEqual(len(sub["attendance"]), n)
        self.assertEqual(len(sub["claims"]), n)                           # every box taken exactly once
        self.assertEqual(sorted(r["face"] for r in sub["attendance"].values()), list(range(1, n + 1)))
        self.assertEqual(len(sub["comments"]), n)
        self.assertEqual(len(sub["quizzes"][qid]["answers"]), n)
        self.assertLess(seconds, 20, "a whole class must be served in seconds")
        print(f"\n  TC-SRV-23: {n} students x 6 requests in {seconds:.2f} s")

    def test_tc_srv_20_assignment_pdf_over_http(self):
        """TC-SRV-20: the assignment PDF is sent in pieces and read back whole, by signed-in users only."""
        _, r = self.call("/api/signin", {"role": "lecturer", "password": srv.LECTURER_PASSWORD})
        lt = r["token"]
        _, r = self.call("/api/action", {"type": "createAssignment", "assignment": {
            "title": "Ex2", "dueAt": 0, "pdf": {"name": "Ex2.pdf", "size": 6, "parts": 2}}}, lt)
        aid = r["result"]
        try:
            self.assertEqual(self.call("/api/pdf?aid=" + aid, token=lt)[0], 404)          # no pieces yet
            for i, piece in enumerate(["JVBE", "Ri0x"]):
                self.assertEqual(self.call("/api/action", {"type": "pdfPart", "aid": aid, "index": i, "data": piece}, lt)[0], 200)
            self.assertEqual(self.call("/api/pdf?aid=" + aid)[0], 401)                   # not signed in
            code, r = self.call("/api/pdf?aid=" + aid, token=lt)
            self.assertEqual((code, "".join(r["parts"])), (200, "JVBERi0x"))
        finally:
            srv.PDFS.clear()
            srv.PDF_FILE.unlink(missing_ok=True)

    def test_tc_srv_26_files_added_to_an_assignment(self):
        """TC-SRV-26: a file added after publishing comes in pieces and is shown once whole; signed-in users
        read it; only the lecturer adds or removes one, at most MAX_ASG_FILES."""
        _, r = self.call("/api/signin", {"role": "lecturer", "password": srv.LECTURER_PASSWORD})
        lt = r["token"]
        self.call("/api/action", {"type": "saveRoster", "entries": [
            {"first": "D", "last": "L", "id": "1", "email": "dana@demo", "group": "3", "staff": False}]}, lt)
        _, r = self.call("/api/action", {"type": "createAssignment", "assignment": {"title": "Ex3", "dueAt": 0}}, lt)
        aid = r["result"]
        try:
            _, r = self.call("/api/action", {"type": "addFile", "aid": aid, "file": {
                "name": "tests/input.txt", "size": 5, "type": "text/plain", "parts": 2}}, lt)
            fid = r["result"]
            self.assertEqual(r["state"]["assignments"][aid]["files"], [], "not shown before its pieces came")
            self.assertEqual(self.call("/api/file?aid=" + aid + "&fid=" + fid, token=lt)[0], 404)
            for i, piece in enumerate(["aGVs", "bG8="]):
                code, r = self.call("/api/action", {"type": "filePart", "aid": aid, "fid": fid, "index": i, "data": piece}, lt)
                self.assertEqual(code, 200)
            self.assertEqual([f["name"] for f in r["state"]["assignments"][aid]["files"]], ["tests_input.txt"])
            self.assertEqual(self.call("/api/file?aid=" + aid + "&fid=" + fid)[0], 401)                  # not signed in
            st = self.call("/api/signin", {"email": "dana@demo"})[1]["token"]
            code, r = self.call("/api/file?aid=" + aid + "&fid=" + fid, token=st)
            self.assertEqual((code, "".join(r["parts"])), (200, "aGVsbG8="))
            shown = self.call("/api/state", token=st)[1]["state"]["assignments"][aid]["files"]
            self.assertEqual([f["id"] for f in shown], [fid], "the student sees the file")
            for bad in ({"type": "addFile", "aid": aid, "file": {"name": "x", "size": 5, "parts": 1}},
                        {"type": "filePart", "aid": aid, "fid": fid, "index": 0, "data": "AAAA"},
                        {"type": "removeFile", "aid": aid, "fid": fid}):
                self.assertEqual(self.call("/api/action", bad, st)[0], 403)
            big = {"type": "addFile", "aid": aid, "file": {"name": "big", "size": srv.MAX_ASG_FILE_BYTES + 1, "parts": 1}}
            self.assertEqual(self.call("/api/action", big, lt)[0], 403)
            self.assertEqual(self.call("/api/action", {"type": "removeFile", "aid": aid, "fid": fid}, lt)[0], 200)
            self.assertEqual(self.call("/api/file?aid=" + aid + "&fid=" + fid, token=st)[0], 404)
            for i in range(srv.MAX_ASG_FILES):
                self.assertEqual(self.call("/api/action", {"type": "addFile", "aid": aid, "file": {"name": f"f{i}", "size": 5, "parts": 1}}, lt)[0], 200)
            self.assertEqual(self.call("/api/action", {"type": "addFile", "aid": aid, "file": {"name": "one more", "size": 5, "parts": 1}}, lt)[0], 403)
        finally:
            srv.PDFS.clear()
            srv.PDF_FILE.unlink(missing_ok=True)

    def test_tc_srv_11_ai_key_file_only_for_this_pc(self):
        """TC-SRV-11: the local AI key file is served to the lecturer's PC only (here: 127.0.0.1)."""
        key_file = srv.WEB / "js" / "ai-key.local.js"
        made = not key_file.exists()
        if made:
            key_file.write_text("export const GEMINI_KEY = 'test';", encoding="utf-8")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/js/ai-key.local.js") as r:
                self.assertEqual(r.status, 200)
            handler = srv.Handler.__new__(srv.Handler)
            handler.client_address = ("192.168.1.20", 5555)
            handler.path = "/js/ai-key.local.js"
            sent = {}
            handler.reply = lambda code, body: sent.update(code=code)
            handler.do_GET()
            self.assertEqual(sent["code"], 404)
        finally:
            if made:
                key_file.unlink()

    def test_tc_srv_9_sign_in_survives_a_restart(self):
        """TC-SRV-9: tokens are saved, so phones stay signed in when the PC restarts the server."""
        _, r = self.call("/api/signin", {"role": "lecturer", "password": srv.LECTURER_PASSWORD})
        srv.TOKENS.clear()
        srv.load_tokens()
        self.assertEqual(self.call("/api/state", token=r["token"])[0], 200)


if __name__ == "__main__":
    unittest.main()
