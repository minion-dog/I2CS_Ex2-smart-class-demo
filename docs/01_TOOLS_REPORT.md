# Technical tools report: SmartClass

Every tool here was tried for real, not only read about. "What we saw" is the result of our own run.
All of them are free.

## 1. Tools we use

| For | Tool | Why this one | How we tried it | What we saw |
|---|---|---|---|---|
| Hosting the site | **GitHub Pages** | Free, HTTPS (a phone's camera needs HTTPS) | Published the site; opened it on our phones from a QR | Works on Android and iPhone; a change is live about a minute after a push |
| Sign-in and database | **Firebase** (Auth + Firestore, free plan) | Live updates, sign-in with Google, rules instead of a server | Project `oop-ex2`: Google sign-in with a real account on a phone (28 Nov). Before that, the same rules on our local server (22 tests) | Sign-in works. The project runs the rules of this repository: they are published by hand after every change (last on 30 Nov at 18:04), each time checked against the file on GitHub |
| Drawing the code | **qrcode-generator** 1.4.4 (MIT) | Small; gives the squares one by one, which we animate | TC-QR-1; codes of 25×25 squares | Correct codes |
| Reading the code | **jsQR** 1.4.0 (Apache-2.0) | Pure JavaScript; reads a grey picture that we build | Camera simulation; a browser with a fake camera; real phones | Reads our map of changes. Weaker than other readers on noisy pictures, so we stretch, blur and threshold the map first |
| Attacking the code | **zxing-cpp**, **OpenCV** (Python) | Strong standard readers, to play the cheater | 150 live pictures of our code; single and joined photos | 0 of 150 read; no photo read |
| People in a photo | **MediaPipe Face Detector** (in the browser) | Free; the photo never leaves the lecturer's device | The lecturer's three class photos: first only the front row was found (7). Cutting the photo into overlapping pieces at three sizes found the back rows too | 30, 42 and 39 people boxed, almost no wrong boxes. Faces looking down are missed: the lecturer taps to add |
| AI: text and speech | **Google Gemini** `gemini-3.5-flash` (free tier) | Hebrew, long texts, takes sound directly, one service for everything | 25 Nov, with our key, through our own pages: a summary of a Hebrew lesson; a check of a real course repository (25 files); a recording; 43 people in a photo | 8.6 s; 24 s; accepted; 43 of 43 in 12 s. An older model name answered "not available to new users" |
| Keeping the AI key | **Cloudflare Workers** (free plan) | The only way a website can use a key that no browser sees | 11 tests with a pretend Google, Groq and Drive (TC-WRK-1 … 11); then the live site through it (30 Nov) | Switched on 30 Nov: it refuses a request with no sign-in (401) and answered a signed-in lecturer from the live site (200, about 8 s). The same evening Google said "high demand" to everything, so it asks other Gemini models and Groq last (decision 90): a summary in 23 s, a recording in 4.5 s |
| Reading the assignment PDF | **pdf.js** (Mozilla, Apache-2.0) | Reads the text of a PDF in the browser | A Hebrew sample sheet and the course's real Ex1 sheet | Text read correctly; a scanned PDF gives no text and the site says so |
| A room with no internet | **Python 3** standard library (`http.server`, `ssl`) | No packages to install; one double-click | Real phones over Wi-Fi (9 Nov); 40 automatic students | Works. The automatic class found that only 5 connections could wait; fixed. Separate devices ran a day with two lessons on it (29 Nov) |
| Tests | **Node** `node:test`, **Python** `unittest`, **Playwright** with Chromium | No packages for the main tests; a real browser with a scripted camera | See the [testing strategy](08_TESTING_STRATEGY.md) | 181 + 26 tests; 107 + 88 browser checks of lessons and home pages, 33 on phone-size screens, 19 on two devices; 38 planted bugs caught. Playwright also makes the manual's pictures |
| Cutting a long recording | **Web Audio API** (in the browser) | No packages; opens the sound of most video and audio files on the lecturer's own computer | A test video of 5:40 with a quiet moment just before 5:00 (TC-AU-1 … 5, the browser lesson) | Cut in the quiet moment, two pieces, each sent with its start time; a piece the AI does not answer is tried again after 10 s and 30 s |
| Accessibility | **axe-core** 4.10.2 (MPL-2.0) | The open checker that browsers' own tools use, for the WCAG rules a program can check | 22 screens of both pages, light and dark (`tools/a11y_check.cjs`) | 44 screens, 0 violations. Its last finds: dark writing under the mouse on dark violet, and a mark on the course cards at 3.9:1 in the dark look; both fixed |
| Diagrams | **Mermaid** | Text that GitHub draws | Every diagram drawn with `mmdc` | All draw |
| Writing the code | **Claude** (an AI assistant) | Allowed in the course; we decide, it writes | Every step is in [AI_USAGE.md](AI_USAGE.md) | We checked each result with tests and on phones |

## 2. Tools and ideas we tried and dropped

| What | What we tried | Why not |
|---|---|---|
| A normal QR that changes every few seconds | Our first idea; a phone and a friend | A photo sent on at once still registered |
| A "noise" code (each square wrong 3 times in 10) | Built it; a real phone | A phone's night mode joined several pictures and read it; scanning was slow |
| Location (GPS) | Built it with a 1 km circle | A permission to ask, easy to fake, proves nothing indoors |
| Four digits for Zoom students | Built it | Digits go through WhatsApp in a second |
| Reading the code through Zoom | A phone at home in a Zoom call | Zoom's video loses the flicker: not readable |
| **Groq** (speech and text) | Built and tested first | Two services and a key the lecturer had to type |
| Counting bodies (COCO-SSD) | Built first | Bodies hide each other in rows; a 6 MB download |
| An Android app | Built most of it | Twice the code, and the assignment asks for a web app. Kept in the branch `android-app` |
| Firebase Storage, Cloud Functions, push notifications | Read the plans | Not in the free plan |
| A framework (React and the like) | Considered | We did not learn one; plain JavaScript is easier to explain |

## 3. Looking at other teams

We read the public repositories of 24 other teams of this exercise, for ideas only (no code was copied).
What we took, with thanks: an editable deadline and "late by" (KfirZus); a private check before
submitting (Tzoofe); the review goes to the student (shiral2571-alt); one-tap ready polls and a
"comments on/off" switch (Aaronxx2); a decision log (Gashaw-ambaw); tool tests in real life (yonatanShoval).
Later (29–30 Nov, with a second look at 16 more repositories), each idea credited in the [decision log](11_DECISIONS.md):
a lock per phone (Ran-python); the ID taken out before the AI (Maayan Cohen); a spreadsheet cell that
starts like a formula is written as text (roneliyahu2001); the board offers the strong code when few
register, and the lesson's questions by the minute (nitay12); the lesson's public questions in the
recording's summary (amiramAs); "needs attention" under 70% (Tzoofe).
