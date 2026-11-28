# Test reports

Written by `npm run report` ([tools/test_report.cjs](../../tools/test_report.cjs)): it runs every test suite,
measures the time, and adds one row here. GitHub runs the same command on every push
([the workflow](../../.github/workflows/tests.yml)). What each suite proves: [testing strategy](../08_TESTING_STRATEGY.md).

## Last run: everything passes

- **When:** 2026-11-28 23:45 UTC · **code:** `81f5b07+` (the commit, and changes not committed yet)
- **Logic:** 95 of 95 in 23 s
- **Local server:** 22 of 22 in 1.2 s
- **Browser lessons:** 60 of 60 in 64 s
- **Two devices:** 18 of 18 in 22 s
- **Planted bugs:** 11 of 11 in 3 min 19 s
- **Warnings printed by the tools:** 0
- **Against the run before:** this is the first run.

## Every run (newest first)

A cell is "passed/all · time". "–" means the suite was not part of that run (`--quick` runs two suites, `--all` adds the planted bugs).

| When (UTC) | Code | Logic | Local server | Browser lessons | Two devices | Planted bugs | Warnings | All together |
|---|---|---|---|---|---|---|---|---|
| 2026-11-28 23:45 | `81f5b07+` | 95/95 · 23 s | 22/22 · 1.2 s | 60/60 · 64 s | 18/18 · 22 s | 11/11 · 3 min 19 s | 0 | 5 min 9 s |
