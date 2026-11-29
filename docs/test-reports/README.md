# Test reports

Written by `npm run report` ([tools/test_report.cjs](../../tools/test_report.cjs)): it runs every test suite,
measures the time, and adds one row here. GitHub runs the same command on every push
([the workflow](../../.github/workflows/tests.yml)). What each suite proves: [testing strategy](../08_TESTING_STRATEGY.md).

## Last run: everything passes

- **When:** 2026-11-29 00:06 UTC · **code:** `d7f8e9e+` (the commit, and changes not committed yet)
- **Logic:** 96 of 96 in 25 s
- **Local server:** 22 of 22 in 1.2 s
- **Browser lessons:** 61 of 61 in 63 s
- **Two devices:** 18 of 18 in 21 s
- **Planted bugs:** 11 of 11 in 3 min 37 s
- **Warnings printed by the tools:** 0
- **Against the run before:** Logic: 95 → 96 checks. Browser lessons: 60 → 61 checks.

## Every run (newest first)

A cell is "passed/all · time". "–" means the suite was not part of that run (`--quick` runs two suites, `--all` adds the planted bugs).

| When (UTC) | Code | Logic | Local server | Browser lessons | Two devices | Planted bugs | Warnings | All together |
|---|---|---|---|---|---|---|---|---|
| 2026-11-29 00:06 | `d7f8e9e+` | 96/96 · 25 s | 22/22 · 1.2 s | 61/61 · 63 s | 18/18 · 21 s | 11/11 · 3 min 37 s | 0 | 5 min 27 s |
| 2026-11-28 23:45 | `81f5b07+` | 95/95 · 23 s | 22/22 · 1.2 s | 60/60 · 64 s | 18/18 · 22 s | 11/11 · 3 min 19 s | 0 | 5 min 9 s |
