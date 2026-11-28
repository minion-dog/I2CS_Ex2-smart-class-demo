# SmartClass AI Worker

Keeps the Gemini key **off every browser**. The site sends its AI requests here with the
user's sign-in token. The Worker asks Firestore who the user is, adds the key and calls Gemini.

- **The lecturer** may ask anything the site needs: a lesson summary, the lesson report,
  turning a recording into text, questions for a quiz, looking at a box in the class photo.
- **A student of the class** may run one thing only: the check of his homework before
  submitting, 5 times a day per assignment. The count is kept in Firestore under the
  student's own token, so it holds even if somebody changes the page's code.
- Anybody else, and any other site, is refused.

## Set up (once, ~5 minutes, free)

The easy way: double-click `Setup AI Worker.bat` in the main folder (it needs Node.js) and follow
its three steps. By hand:

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com) (free plan).
2. In this folder:
   ```
   npx wrangler login
   npx wrangler secret put GEMINI_KEY     (paste the key when asked; it is stored encrypted)
   npx wrangler deploy
   ```
3. Copy the address it prints (`https://smartclass-ai.<name>.workers.dev`) into
   `web/js/ai-config.js` → `AI_PROXY`, commit, push.

No command line? Dashboard → **Workers & Pages → Create → Hello World** → Deploy →
**Edit code**, paste `src/index.js`, Deploy. Then **Settings → Variables**: add
`FIREBASE_PROJECT`, `ALLOWED_ORIGINS`, `MODEL` (as in `wrangler.toml`) and
`GEMINI_KEY` as type **Secret**.

## Checks it makes

| Check | Refused with |
|---|---|
| The request comes from our site (Origin) | 403 |
| A Firebase token is present, for our project, not expired | 401 |
| Lecturer: Firestore lets this token read `staff/{uid}` | 403 |
| Lecturer: at most 30 requests a minute | 429 |
| Lecturer: body up to 26 MB, only `contents`, `systemInstruction`, `generationConfig` | 413 / 400 |
| Student: the request names an assignment, and Firestore's rules accept "+1" on his counter (a student of the class, an assignment that exists) | 403 |
| Student: at most 5 checks a day per assignment | 429 (`check-limit`) |
| Student: text only, up to 500 KB, the answer is always JSON | 413 / 400 |

Tests: `web/test/worker.test.js` (TC-WRK-1 … 7), with a pretend Google.
