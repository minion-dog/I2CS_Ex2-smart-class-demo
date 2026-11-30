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

- **Lecturer, open lesson:** the course band holds the lesson's two buttons ("Big code for the
  projector", "End the lesson"; an ended lesson has one: "Back to the lessons"). Under it four soft
  number boxes (registered out of the class list, marked themselves in the photo, not marked yet,
  added by hand), then the "Who registered" table (avatar, name, time, in the photo, status tag,
  "Remove") with "+ Add by hand" (a list of names), beside the small attendance-code card (blue) and
  a "Shortcuts" card (violet). Then, in the order of a lesson: the class photo, a question for the
  class, comments from the students, the recorded lesson. The code card shows the lesson's join
  code first; "Take attendance" under it (step 1 the photo pop-up, then the flickering code, until
  "Close attendance"). "Big code for the projector" sits right under the code; the big code has a
  white "✕ Back" button in its corner (30 Nov). Under the code: the gentle switch, and, only when few
  register with the gentle code, an amber button that brings the strong code back. A request to be
  marked shows as an amber-edged card ("Asked to be marked present") above the lesson's columns.
- **Lecturer, no lesson (his home, 30 Nov):** the card "A new lesson" (a name, today's date is
  written, "Start lesson"), then "Your lessons": a grid of lesson cards, each one button (title, date,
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
