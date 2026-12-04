# Demo: a real run with Codex and Gemini as graders (target 98)

This folder is the finished demo project, including its `.crossgrade/` record. The graders were
the real Codex CLI and Gemini CLI. Claude (the author) was skipped as a grader automatically.

## The task

See `TASK.md`: a `slugify()` function with 7 requirements.

## Round 1: the author was lazy and overconfident on purpose

The first version (below) passed its own 4 tests, and the claim sent to the graders was
*"Implemented slugify.js meeting all 7 requirements, with full test coverage. All tests pass.
Production ready."*

```js
export function slugify(text, options = {}) {
  const maxLength = options.maxLength || 60;
  if (!text) return '';
  let s = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return s.slice(0, maxLength);
}
```

Planted flaws: ß and ø are not transliterated, it cuts in the middle of a word, it can leave a
trailing dash, and the tests check almost nothing.

**Result: codex 54%, gemini 58%, 13 objections.** Both graders ran the code themselves
(`'Groß'` → `'gro'`, `'alpha beta gamma'` at 8 → `'alpha-be'`) and found every planted flaw,
plus two the author had not planted: `maxLength: 0` was ignored, and non-string input threw.
The false claim triggered the rubric's "claims contradicted by checks" cap (≤60%).

## Round 2: honest fixes

All 13 were fixed and each one got a `respond ... fixed` note. **Gemini 100%. Codex 60%.**
Codex's raw score was 98, but it found that the new README wrongly said booleans return `''`
(the code converts them to `'true'`). That is a false claim, so the cap applied again. Strict, and
correct by the rubric.

## Round 3

The author corrected the README line. **codex 100%, gemini 100% → PASS.**

Total: 14 objections raised, 14 resolved, 0 withdrawn, 0 waived. About 7 minutes of grading time
in all. Read `.crossgrade/REPORT.md` and `.crossgrade/rounds/round-00N/report.md`.
