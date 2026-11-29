# Test reports

Written by `npm run report` ([tools/test_report.cjs](../../tools/test_report.cjs)): it runs every test suite,
measures the time, and adds one row here. GitHub runs the same command on every push
([the workflow](../../.github/workflows/tests.yml)). What each suite proves: [testing strategy](../08_TESTING_STRATEGY.md).

## Last run: everything passes

- **When:** 2026-11-29 04:12 UTC · **code:** `c44db30+` (the commit, and changes not committed yet)
- **Logic:** 96 of 96 in 30 s
- **Local server:** 22 of 22 in 1.3 s
- **Browser lessons:** 66 of 66 in 70 s
- **Two devices:** 18 of 18 in 23 s
- **Phone screen:** 29 of 29 in 61 s
- **Update:** 4 of 4 in 18 s
- **Warnings printed by the tools:** 0
- **Against the run before:** Browser lessons: 64 → 66 checks.

## Every run (newest first)

A cell is "passed/all · time". "–" means the suite was not part of that run (`--quick` runs two suites, `--all` adds the planted bugs).

| When (UTC) | Code | Logic | Local server | Browser lessons | Two devices | Phone screen | Update | Planted bugs | Warnings | All together |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-29 04:12 | `c44db30+` | 96/96 · 30 s | 22/22 · 1.3 s | 66/66 · 70 s | 18/18 · 23 s | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 24 s |
| 2026-11-29 03:21 | `b343b7e+` | 96/96 · 28 s | 22/22 · 1.4 s | 64/64 · 64 s | 18/18 · 28 s | 29/29 · 61 s | 4/4 · 18 s | 11/11 · 3 min 44 s | 0 | 7 min 4 s |
| 2026-11-29 00:06 | `d7f8e9e+` | 96/96 · 25 s | 22/22 · 1.2 s | 61/61 · 63 s | 18/18 · 21 s | – | – | 11/11 · 3 min 37 s | 0 | 5 min 27 s |
| 2026-11-28 23:45 | `81f5b07+` | 95/95 · 23 s | 22/22 · 1.2 s | 60/60 · 64 s | 18/18 · 22 s | – | – | 11/11 · 3 min 19 s | 0 | 5 min 9 s |
