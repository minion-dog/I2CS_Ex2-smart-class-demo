# SmartClass design system: "soft colours"

Our own visual system for the website (25 Nov 2026). We tried several looks (bold "advert" styles,
a very formal one, four switchable themes) and picked a middle way: friendly enough for students,
calm enough for a university course. It mixes two of our mockups: the soft colour tints of one
and the green course band of another. No brand's colours, fonts, logos or layouts are copied.

## Principles

1. **White canvas, one action colour.** The page is white; only the main action of a card uses
   violet (`--brand`).
2. **A soft tint per kind of content.** Each kind of card has its own pale colour, so you know what
   it is before you read it: quiz violet, attendance green, questions blue, notes/recording yellow,
   "by hand" rose. Cards on a tint drop their frame; items inside them sit on white.
3. **The course band.** A teal band at the top of every signed-in page: a greeting by time of day
   and first name, the open lecture's title, and its time with "live now". With no open lecture it
   says so. On phones it runs edge to edge with rounded bottom corners; on wide screens it is a
   rounded card. Two faint circles decorate it.
4. **Friendly type, calm sizes.** Heebo for text, Rubik 600 for titles and big numbers, IBM Plex
   Mono for times and codes. Normal reading sizes; only the band title and stat numbers are large.
5. **Rounded and flat.** Cards 22px, buttons 14px, no drop shadows; buttons shrink slightly when
   pressed.
6. **Phone first, RTL first.** On phones the tabs are a bottom bar with icons. On screens 1000px
   and wider they become a side menu on the right (Hebrew), with the open page on a white pill.
   Logical CSS properties serve RTL and LTR from one stylesheet.
7. **Accessible.** Text contrast at least 4.5:1 in light and dark, visible focus rings, touch
   targets at least 44px, the load animation off when the device asks for reduced motion, no
   decorative emojis in titles or buttons.

## Screens (the fusion mockup, `mid-4`)

- **Lecturer, open lesson:** the course band holds the lesson's buttons ("Take attendance", "End the
  lesson"; an ended lesson has one: "Back to the lessons"). Under it four soft number boxes, the three
  checkpoints in their order (joined and registered out of the class list, marked themselves in the
  photo with "N not marked yet" under it, added by hand; decision 80), then the "Who is in the lesson" table (avatar, name, joined, registered, in the photo, status tag,
  "Remove registration") with "The class photo" (a button with what the photo needs now, and a count of
  the requests for a box) and "+ Add by hand" (a list of names), beside the small attendance-code card
  (blue); the "Shortcuts" card was taken out on 30 Nov. Then, in the order of a lesson: a question for
  the class and comments from the students; the recorded lesson has its own tab ("Lesson summary", three
  numbered steps on the sun tint). The top bar holds "🔒 Projector mode" next to the e-mail during a live lesson (decision 82; only the lock on a phone).
  Rows of the table: registered (both times), then "joined, not registered" (blue tag, "Mark present"), then, behind
  "+ N more of the class who did not join", the rest of the class list (outlined grey tag). The code card shows the lesson's join
  code first; "Take attendance" under it (step 1 the photo pop-up, then the flickering code, until
  "Close attendance"). "Full screen" sits in the top corner of the code card (decision 82); the big code has a
  white "✕ Back" button in its corner (30 Nov). Under the code: the gentle switch, and, only when few
  register with the gentle code, an amber button that brings the strong code back. A request to be
  marked shows as an amber-edged card ("Asked to be marked present") above the lesson's columns.
- **Lecturer, home (its own tab since 30 Nov afternoon):** a line with a red dot when a lesson is open
  ("To the lesson ›"), "📥 Waiting for you" (an amber-edged card: one row per request, the answer buttons
  on the row; the tab shows the count in an amber pill), the card "A new lesson" (a name, today's date is
  written, "Start lesson"; hidden while a lesson is open), then "Your lessons": a grid of lesson cards, each one button (title, date,
  "Open ›") with small pill notes: 🙋 amber (a request, lit until answered), 💬 blue (questions), 📝
  violet (private notes) and ✨ green (summary ready). A lit note has a ring that breathes slowly (still
  with less motion); a card that waits for the lecturer has a thick amber edge on its reading side.
  Over every page of the lecturer: the course bar ("Course:", a select, "+ New course").
- **Student:** the band (greeting, the open lesson), a ticket half on the band with a ring of
  lessons attended, then one card with one status: "Scan the code", or "✓ You are registered" and
  one line that says what is left. Registered: a pop-up with a big green check, the lesson and the
  time, and one button to his home page; a green line under his attendance says what was checked (✓
  account · ✓ live code · ✓ one phone). On a lesson's card, "I was there – ask to be marked" opens a
  dashed box with a note; its state is one coloured line (waiting amber, yes green, no red). With
  several courses, round chips over the home page pick the course. The class photo opens only while he has to mark himself. On the
  lesson tab: three small boxes (questions, quiz, assignments) before the comments and the quiz.
- **Rule of every screen (28 Nov 2026):** one clear next step, words on every button, a question
  before an action that cannot be taken back.

## Files

- `web/css/app.css`: every component, written only against tokens.
- `web/css/themes.css`: the tokens for light (`soft`) and dark (`night`), the tints, the course
  band, the bottom bar and the side menu.
- `web/js/theme.js`: sets light/dark before the first paint; the topbar button switches them and
  the choice is kept per browser. With no choice the device's own setting decides.
- `web/js/ui/page.js` `setHero(title, sub)`: fills the course band; `lecturer.js` and `student.js`
  call it when a lecture opens or closes.
- Fonts are self-hosted in `web/vendor/fonts` (SIL Open Font License files included).

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` / `--card` | `#ffffff` / `#ffffff` | `#12141b` / `#1a1d27` | Page, cards |
| `--sunk` | `#f4f5f8` | `#232735` | Inputs, comments |
| `--text` / `--muted` | `#1b1f2a` / `#5d6472` | `#e9ebf2` / `#a2a8b8` | Text |
| `--line` | `#e6e8ee` | `#2b3040` | Card frames, dividers |
| `--brand` | `#5b4bdb` | `#9d92ff` | The one action colour |
| `--course` | `#0f7b6c` | `#145e54` | The course band |
| `--t-violet` `--t-green` `--t-blue` `--t-sun` `--t-rose` | pastel | low-alpha washes | Content tints |
| `--ok` / `--warn` / `--error` / `--manual` | green / amber / red / rose | lighter | States and badges |

## Where the tints go

| Card | Tint |
|---|---|
| Attendance list (lecturer), "present" stat | green |
| Quiz (lecturer and student) | violet |
| Comments / questions | blue |
| Recording and summary, demo note | yellow |
| Marked by hand | rose |

## Android

The app uses the same system: `res/values(-night)/themes.xml` make the top bar teal (it joins
the course band) and white / deep blue-grey backgrounds. `Ui.java` draws the parts:
`Ui.hero(...)` is the course band with the greeting (top of the student home, lecturer home,
lecture, live lecture and assignments screens), `Ui.button(...)` is the rounded violet action
button, and `Ui.card(parent, Ui.TINT_...)` is a rounded card in one of the soft tints.

## Checked

Screenshots at 390px (phone: login, scan, lecture with a comment and reactions) and 1440px
(lecturer with an open lecture), light and dark, Hebrew RTL. All tests and the Playwright smoke
tests pass.

## The wallpaper (30 Nov 2026)

Noam's idea, like a chat app's background: our own small line drawings about code and class (a laptop,
braces, a bug, a cap, a database, "JS", "PY"...) scattered in different sizes and angles over a large
seamless tile (860 px; 640 px on a phone), behind the cards. The drawing is a mask, so each look colours it:
faint violet (8.5%) in the light look, chalk (12%) in the dark, with 1.8 px lines (Noam: "a bit more bold" in the dark look). The dark look's tinted boxes are solid
(mixed with the page's colour), so the drawings never show through a box. `tools/make_doodles.py` makes
`web/css/doodles.svg` (the same file every time). Maor's notes: "more quiet", then "too evenly spaced, and
evenly sized".

## The course band's colour (30 Nov 2026)

Each course has its own colour for the band, picked by its id from twelve dark colours (teal, blue,
violet, rose, rust, green, cyan, purple, red, olive, slate, bronze), each with white text at 5:1 or
more; the first course keeps the teal. The dark look mixes it with 28% black. `core/courses.js
courseColor`; the page sets `--course-base`, and `--course` is built from it in each look.
