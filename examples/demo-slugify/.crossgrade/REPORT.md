# crossgrade report

**Status: PASS** after 3 round(s). Target 98%. PASS — every grader is at or above the target and no blocking objection is open.

<details><summary>Task</summary>

Build a small JavaScript module `slugify.js` exporting `slugify(text, options)` that turns any title into a URL slug.

Requirements:
1. Lowercase output; only a-z, 0-9 and single dashes.
2. Accented Latin letters are transliterated (é -> e, ü -> u, ß -> ss, ø -> o).
3. Any run of spaces, underscores, punctuation or symbols becomes ONE dash; no leading or trailing dash.
4. `options.maxLength` (default 60): the slug is cut to at most that length, never in the middle of a word when a dash boundary exists; no trailing dash after cutting.
5. Empty, whitespace-only, null or undefined input returns "" (never throws).
6. Tests with `node --test` covering every requirement above.
7. A short README with usage.

</details>

## Score history

| round | codex | gemini | open blocking | verdict |
|---|---|---|---|---|
| 1 | 54% | 58% | 12 | NOT_YET |
| 2 | 60% | 100% | 1 | NOT_YET |
| 3 | 100% | 100% | 0 | PASS |

## ⚠ Integrity record

- round 2: graders disagree by 40 points; read both reports before trusting either

## Objections

Total raised: 14 · resolved: 14

Rubric locked 2026-12-04T00:09:18.086Z · 8 dimensions · see rubric.md

Latest round report: rounds/round-003/report.md
