# Test reports

Written by `npm run report` ([tools/test_report.cjs](../../tools/test_report.cjs)): it runs every test suite,
measures the time, and adds one row here. GitHub runs the same command on every push
([the workflow](../../.github/workflows/tests.yml)). What each suite proves: [testing strategy](../08_TESTING_STRATEGY.md).

## Last run: everything passes

- **When:** 2026-11-30 20:49 UTC · **code:** `7616d3c`
- **Logic:** 182 of 182 in 2 min 15 s
- **Local server:** 26 of 26 in 1.4 s
- **Real store:** 169 of 169 in 0.2 s
- **Browser lessons:** 109 of 109 in 85 s
- **Two devices:** 19 of 19 in 22 s
- **Real mode:** 19 of 19 in 12 s
- **Course page:** 91 of 91 in 36 s
- **Phone screen:** 33 of 33 in 58 s
- **Update:** 4 of 4 in 18 s
- **Warnings printed by the tools:** 0
- **Against the run before:** Logic: 172 → 182 checks. Local server: 25 → 26 checks. Real store: 166 → 169 checks. Browser lessons: 105 → 109 checks. Course page: 83 → 91 checks.

## Every run (newest first)

A cell is "passed/all · time". "–" means the suite was not part of that run (`--quick` runs two suites, `--all` adds the planted bugs).

| When (UTC) | Code | Logic | Local server | Real store | Browser lessons | Two devices | Real mode | Course page | Phone screen | Update | Planted bugs | Warnings | All together |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-30 20:49 | `7616d3c` | 182/182 · 2 min 15 s | 26/26 · 1.4 s | 169/169 · 0.2 s | 109/109 · 85 s | 19/19 · 22 s | 19/19 · 12 s | 91/91 · 36 s | 33/33 · 58 s | 4/4 · 18 s | – | 0 | 6 min 9 s |
| 2026-11-30 18:56 | `d1a0898` | 172/172 · 3 min 9 s | 25/25 · 1.2 s | 166/166 · 0.2 s | 105/105 · 86 s | 19/19 · 25 s | 19/19 · 13 s | 83/83 · 35 s | 33/33 · 59 s | 4/4 · 19 s | 38/38 · 98 min 52 s | 0 | 105 min 60 s |
| 2026-11-30 13:18 | `266abd3+` | 150/150 · 2 min 14 s | 23/23 · 1.2 s | 146/146 · 0.2 s | 84/84 · 76 s | 19/19 · 26 s | 19/19 · 13 s | 48/48 · 15 s | 33/33 · 57 s | 4/4 · 18 s | 30/30 · 56 min 10 s | 0 | 61 min 49 s |
| 2026-11-30 07:46 | `8dcd403` | 141/141 · 1 min 54 s | 23/23 · 1.2 s | 128/128 · 0.2 s | 82/82 · 73 s | 19/19 · 18 s | 18/18 · 12 s | 31/31 · 7.3 s | 33/33 · 57 s | 4/4 · 19 s | – | 0 | 5 min 1 s |
| 2026-11-30 07:40 | `8dcd403` | 141/141 · 1 min 47 s | 23/23 · 1.1 s | 128/128 · 0.1 s | 82/82 · 70 s | **1/2 ✗** · 32 s | 18/18 · 12 s | 31/31 · 8.3 s | 33/33 · 57 s | 4/4 · 18 s | 27/27 · 44 min 8 s | 0 | 49 min 13 s |
| 2026-11-29 23:58 | `aed1613+` | 138/138 · 1 min 55 s | 23/23 · 1.0 s | 128/128 · 0.1 s | 80/80 · 67 s | 19/19 · 17 s | 18/18 · 11 s | 31/31 · 6.8 s | 33/33 · 56 s | 4/4 · 18 s | 26/26 · 39 min 53 s | 0 | 44 min 45 s |
| 2026-11-29 23:05 | `f7261db+` | 136/136 · 1 min 54 s | 23/23 · 1.0 s | 128/128 · 0.1 s | 78/78 · 67 s | 19/19 · 18 s | 18/18 · 11 s | 31/31 · 6.5 s | 33/33 · 56 s | 4/4 · 17 s | **24/25 ✗** · 39 min 7 s | 0 | 43 min 57 s |
| 2026-11-29 20:31 | `1bacfd2+` | 126/126 · 75 s | 23/23 · 1.1 s | 128/128 · 0.1 s | 76/76 · 67 s | 19/19 · 17 s | 18/18 · 11 s | 31/31 · 6.8 s | 33/33 · 56 s | 4/4 · 18 s | 20/20 · 23 min 55 s | 0 | 28 min 8 s |
| 2026-11-29 13:35 | `721540b` | 125/125 · 57 s | 23/23 · 1.2 s | 128/128 · 0.2 s | 76/76 · 69 s | 19/19 · 19 s | 18/18 · 12 s | 31/31 · 7.3 s | 33/33 · 57 s | 4/4 · 18 s | 19/19 · 12 min 5 s | 0 | 16 min 6 s |
| 2026-11-29 11:40 | `7ecc76f` | 124/124 · 50 s | 23/23 · 1.2 s | 128/128 · 0.1 s | 76/76 · 81 s | 19/19 · 18 s | 18/18 · 12 s | 31/31 · 7.6 s | 33/33 · 57 s | 4/4 · 19 s | 18/18 · 10 min 50 s | 0 | 14 min 57 s |
| 2026-11-29 09:32 | `563ed60+` | 123/123 · 26 s | 23/23 · 1.2 s | 128/128 · 0.2 s | 76/76 · 68 s | 19/19 · 17 s | 18/18 · 11 s | 31/31 · 6.8 s | 33/33 · 56 s | 4/4 · 18 s | 17/17 · 5 min 47 s | 0 | 9 min 11 s |
| 2026-11-29 07:57 | `4c4ca61+` | 107/107 · 26 s | 22/22 · 1.1 s | 116/116 · 0.1 s | 76/76 · 71 s | 18/18 · 23 s | 18/18 · 11 s | – | 29/29 · 60 s | 4/4 · 18 s | 13/13 · 4 min 9 s | 0 | 7 min 39 s |
| 2026-11-29 07:29 | `334d4f8+` | 106/106 · 28 s | 22/22 · 1.3 s | 103/103 · 0.1 s | 76/76 · 71 s | 18/18 · 29 s | – | – | 29/29 · 62 s | 4/4 · 19 s | – | 0 | 3 min 29 s |
| 2026-11-29 06:37 | `0adcc69+` | 106/106 · 27 s | 22/22 · 1.2 s | 103/103 · 0.1 s | 75/75 · 71 s | 18/18 · 27 s | – | – | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 25 s |
| 2026-11-29 06:23 | `5d854f9+` | 106/106 · 26 s | 22/22 · 1.3 s | 103/103 · 0.1 s | 75/75 · 70 s | **1/2 ✗** · 32 s | – | – | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 29 s |
| 2026-11-29 04:12 | `c44db30+` | 96/96 · 30 s | 22/22 · 1.3 s | – | 66/66 · 70 s | 18/18 · 23 s | – | – | 29/29 · 61 s | 4/4 · 18 s | – | 0 | 3 min 24 s |
| 2026-11-29 03:21 | `b343b7e+` | 96/96 · 28 s | 22/22 · 1.4 s | – | 64/64 · 64 s | 18/18 · 28 s | – | – | 29/29 · 61 s | 4/4 · 18 s | 11/11 · 3 min 44 s | 0 | 7 min 4 s |
| 2026-11-29 00:06 | `d7f8e9e+` | 96/96 · 25 s | 22/22 · 1.2 s | – | 61/61 · 63 s | 18/18 · 21 s | – | – | – | – | 11/11 · 3 min 37 s | 0 | 5 min 27 s |
| 2026-11-28 23:45 | `81f5b07+` | 95/95 · 23 s | 22/22 · 1.2 s | – | 60/60 · 64 s | 18/18 · 22 s | – | – | – | – | 11/11 · 3 min 19 s | 0 | 5 min 9 s |
