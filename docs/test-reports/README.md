# Test reports

Written by `npm run report` ([tools/test_report.cjs](../../tools/test_report.cjs)): it runs every test suite,
measures the time, and adds one row here. GitHub runs the same command on every push
([the workflow](../../.github/workflows/tests.yml)). What each suite proves: [testing strategy](../08_TESTING_STRATEGY.md).

## Last run: everything passes

- **When:** 2026-11-29 07:57 UTC · **code:** `4c4ca61+` (the commit, and changes not committed yet)
- **Logic:** 107 of 107 in 26 s
- **Local server:** 22 of 22 in 1.1 s
- **Real store:** 116 of 116 in 0.1 s
- **Browser lessons:** 76 of 76 in 71 s
- **Two devices:** 18 of 18 in 23 s
- **Real mode:** 18 of 18 in 11 s
- **Phone screen:** 29 of 29 in 60 s
- **Update:** 4 of 4 in 18 s
- **Planted bugs:** 13 of 13 in 4 min 9 s
- **Warnings printed by the tools:** 0
- **Against the run before:** Logic: 106 → 107 checks. Real store: 103 → 116 checks. Real mode: first run. Planted bugs: 11 → 13 checks.

## Every run (newest first)

A cell is "passed/all · time". "–" means the suite was not part of that run (`--quick` runs two suites, `--all` adds the planted bugs).

| When (UTC) | Code | Logic | Local server | Real store | Browser lessons | Two devices | Real mode | Phone screen | Update | Planted bugs | Warnings | All together |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-29 07:57 | `4c4ca61+` | 107/107 · 26 s | 22/22 · 1.1 s | 116/116 · 0.1 s | 76/76 · 71 s | 18/18 · 23 s | 18/18 · 11 s | 29/29 · 60 s | 4/4 · 18 s | 13/13 · 4 min 9 s | 0 | 7 min 39 s |
| 2026-11-29 07:29 | `334d4f8+` | 106/106 · 28 s | 22/22 · 1.3 s | 103/103 · 0.1 s | 76/76 · 71 s | 18/18 · 29 s | – | 29/29 · 62 s | 4/4 · 19 s | – | 0 | 3 min 29 s |
| 2026-11-29 06:37 | `0adcc69+` | 106/106 · 27 s | 22/22 · 1.2 s | 103/103 · 0.1 s | 75/75 · 71 s | 18/18 · 27 s | – | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 25 s |
| 2026-11-29 06:23 | `5d854f9+` | 106/106 · 26 s | 22/22 · 1.3 s | 103/103 · 0.1 s | 75/75 · 70 s | **1/2 ✗** · 32 s | – | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 29 s |
| 2026-11-29 04:12 | `c44db30+` | 96/96 · 30 s | 22/22 · 1.3 s | – | 66/66 · 70 s | 18/18 · 23 s | – | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 24 s |
| 2026-11-29 03:21 | `b343b7e+` | 96/96 · 28 s | 22/22 · 1.4 s | – | 64/64 · 64 s | 18/18 · 28 s | – | 29/29 · 61 s | 4/4 · 18 s | 11/11 · 3 min 44 s | 0 | 7 min 4 s |
| 2026-11-29 00:06 | `d7f8e9e+` | 96/96 · 25 s | 22/22 · 1.2 s | – | 61/61 · 63 s | 18/18 · 21 s | – | – | – | 11/11 · 3 min 37 s | 0 | 5 min 27 s |
| 2026-11-28 23:45 | `81f5b07+` | 95/95 · 23 s | 22/22 · 1.2 s | – | 60/60 · 64 s | 18/18 · 22 s | – | – | – | 11/11 · 3 min 19 s | 0 | 5 min 9 s |
