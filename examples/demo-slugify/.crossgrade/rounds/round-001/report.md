# crossgrade · round 1 · NOT_YET

**NOT YET — the work does not meet the bar.**

Target: **98%** · lowest grader: **54%** · graders: codex, gemini · 2026-12-04T00:10:45.158Z

Why it did not pass:
- codex scored 54%, below the target 98%
- gemini scored 58%, below the target 98%
- 12 open critical/high/medium objection(s) remain

## Scores

| dimension | max | codex | gemini |
|---|---|---|---|
| d1 Callable module and export contract | 6 | 6 | 6 |
| d2 Lowercase ASCII character content | 12 | 12 | 12 |
| d3 Accented Latin transliteration | 16 | 8 | 8 |
| d4 Separator collapse and edge trimming | 14 | 14 | 14 |
| d5 Maximum length and word-aware truncation | 23 | 4 | 4 |
| d6 Empty-input handling and robustness | 9 | 8 | 8 |
| d7 Executable and discriminating Node tests | 16 | 0 | 3 |
| d8 Concise and accurate README usage | 4 | 2 | 3 |
| **total** | 100 | **54%** (capped) | **58%** (capped) |


## codex — 54%  (87s)

> 54/100; the applicable 60% ceiling does not further reduce the score. Required transliterations and word-aware truncation fail, zero limits are ignored, and the four passing tests miss these defects. The work is not complete.

- **Cap applied:** Word-aware truncation is wholly absent. → ≤70%. slugify.js:10 performs only slice(0, maxLength), with no boundary selection; independent checks demonstrated split words.
- **Cap applied:** Explicit behavior and coverage claims are contradicted by reproducible checks. → ≤60%. The author claims all seven requirements and full coverage. Checks demonstrated missing ß/ø mappings, word splitting, trailing dashes, and ignored maxLength: 0; the four submitted tests omit those behaviors.
- **d1 6/6** — package.json:1 declares ESM; slugify.js:1 exports slugify. Independently importing and calling slugify('Hello World') with omitted options and {} returned 'hello-world'.
- **d2 12/12** — slugify.js:7–8 lowercases and filters characters. Independent ASCII, digit, valid-slug, punctuation, and mixed Latin/non-Latin checks passed.
- **d3 8/16** — slugify.js:5–8 handles decomposable accents but lacks special mappings. 'Café über Straße smør' returned 'cafe-uber-stra-e-sm-r'; 'Groß' returned 'gro'. Crème brûlée, ÀÉÎÖÑ, and decomposed Café passed. *Deductions:* -4: ß does not become ss. -4: ø does not become o. Uppercase versions fail for the same underlying mapping omissions, without an additional deduction.
- **d4 14/14** — slugify.js:8–9 passed independent checks for mixed spaces/underscores/punctuation, tabs/newlines, Unicode punctuation/symbols, repeated dashes, edge trimming, and separator-only input.
- **d5 4/23** — slugify.js:2 uses options.maxLength || 60; line 10 only slices. Limit 0 returned 'alpha'; 'alpha beta gamma' at 8 returned 'alpha-be', and at 11 returned 'alpha-beta-'. Default 60, exact-fit words, and single-word fallback passed. *Deductions:* -5: explicit zero limit is ignored. -10: truncation splits words despite fitting dash boundaries. -4: truncation leaves trailing dashes.
- **d6 8/9** — Empty strings, whitespace, null, undefined, and omitted input returned '' with applicable options. Numbers, booleans, arrays, objects, symbols, and an object with throwing coercion all threw 'text.normalize is not a function' at slugify.js:5. *Deductions:* -1: other text input types cause uncaught exceptions.
- **d7 0/16** — node --test executed four production-export tests: 4 passed, 0 failed, 0 skipped, 0 TODOs. slugify.test.js:5–18 checks only Hello World, Café, empty string, and a length-only default-limit assertion. *Deductions:* -4: allowed-character and meaningful separator coverage missing. -4: ü, ß, and ø assertions missing. -6: custom limits and discriminating truncation coverage missing. -4: whitespace-only, null, and undefined assertions missing. Dimension floored at zero.
- **d8 2/4** — README.md:2 provides an import and Hello World example that independently executed correctly. The entire README contains no options documentation or test command. *Deductions:* -1: options.maxLength and default 60 omitted. -1: node --test command omitted.

<details><summary>What this grader verified</summary>

- Read slugify.js, slugify.test.js, package.json, README.md, TASK.md, and round1.log. Re-read source and README through Node as UTF-8 to resolve PowerShell display artifacts.
- Ran node --test successfully: 4 tests passed, 0 failed, 0 skipped, 0 TODOs.
- Ran an in-memory ESM harness against the production export: 39 expected-output cases, 29 passed and 10 failed.
- Separately verified omitted input returns '', checked allowed-character invariants on three inputs, and probed six non-string input categories; all six threw.
- Executed the README import and usage example successfully.
- No files were created, modified, or deleted. No behavioral checks were blocked. rg was unavailable; direct file reads were used.

</details>

## gemini — 58%  (60s)

> The module fails core functional requirements for word-aware truncation and specific transliterations (ß, ø), and it ignores a maxLength limit of zero. Test coverage is very weak, missing assertions for most requirements and edge cases. The implementation also lacks robustness for non-string inputs, which will cause uncaught exceptions.

- **Cap applied:** Any stated requirement 1–7 is entirely missing or represented only by a stub ... including wholly absent ... word-aware truncation. → ≤70%. Word-aware truncation (Req 4) is entirely absent; the implementation uses simple slice().
- **Cap applied:** The work explicitly claims behavior ... that reproducible checks contradict. → ≤60%. The author claims meeting all 7 requirements, but implementation fails Req 2 (ß/ø), Req 4 (word-aware, trailing dash, maxLength: 0), and Req 5/6 (robustness).
- **d1 6/6** — slugify.js (L1), package.json (L1), README.md (L2)
- **d2 12/12** — slugify.js (L7-8)
- **d3 8/16** — slugify.js (L5-6) *Deductions:* -4: ß fails to become ss (it becomes a dash or empty); -4: ø fails to become o (it becomes a dash or empty).
- **d4 14/14** — slugify.js (L8-9)
- **d5 4/23** — slugify.js (L2, L10) *Deductions:* -10: truncation splits words (uses slice); -4: truncation can leave a trailing dash; -5: maxLength: 0 is ignored due to falsy check (defaults to 60).
- **d6 8/9** — slugify.js (L3, L5) *Deductions:* -1: calling with non-string types like numbers or objects causes uncaught exceptions (e.g., text.normalize is not a function).
- **d7 3/16** — slugify.test.js *Deductions:* -4: transliteration assertions omit ß and ø; -6: truncation coverage omits word boundaries, trailing dashes, and custom limits; -2: separator/trimming specifics (mixed separators, edge cases) are missing; -1: coverage omits null, undefined, and whitespace-only input.
- **d8 3/4** — README.md *Deductions:* -1: options.maxLength and its default of 60 are not documented.

<details><summary>What this grader verified</summary>

- Read slugify.js and confirmed implementation details for transliteration, lowercase, separator collapse, and truncation.
- Read slugify.test.js and verified that test coverage is minimal and missing several requirement-specific assertions.
- Checked package.json and README.md for module configuration and usage documentation.
- Verified that ß and ø will fail transliteration because NFD normalization does not decompose them and the regex filters them.
- Verified that slice(0, maxLength) ignores word boundaries and can leave trailing dashes.
- Verified that maxLength: 0 fails due to the falsy check 'options.maxLength || 60'.
- Verified that non-string inputs will cause the module to throw.
- Note: node --test was not available in the plan-mode environment, so tests were verified via source inspection.

</details>

- *note:* primary model failed (gemini exited with code 429:   "error": {
    "type": "Error",
    "message": "You have exhausted your daily quota on this model.",
    "code": 429
  }
}); answered by fallback gemini-3-flash-preview

## Open objections (13)

### R1-codex-2 · [CRITICAL] Word-aware truncation is missing
*raised by codex in round 1 · d5*

Unconditional slicing splits words and can leave a trailing dash.

**Evidence:** slugify.js:10; limit 8 on 'alpha beta gamma' returned 'alpha-be'; limit 12 on 'quick-brown-fox' returned 'quick-brown-'.

**Suggested fix:** Retain the longest complete-word prefix fitting the limit when a usable boundary exists, preserve exact-fitting words, use character truncation only when necessary, and remove trailing dashes.


### R1-codex-1 · [HIGH] Required ß and ø transliterations fail
*raised by codex in round 1 · d3*

Unicode decomposition does not supply these mappings, so filtering deletes or separates their letter content.

**Evidence:** 'Café über Straße smør' returned 'cafe-uber-stra-e-sm-r'; 'ẞ Ø' returned ''.

**Suggested fix:** Add case-consistent mappings for ß→ss and ø→o before ASCII filtering and length enforcement.


### R1-codex-3 · [HIGH] Zero length is replaced by the default
*raised by codex in round 1 · d5*

The truthiness fallback treats the valid limit 0 as absent.

**Evidence:** slugify.js:2; slugify('alpha', {maxLength: 0}) returned 'alpha'.

**Suggested fix:** Default only when maxLength is absent, preserving zero.


### R1-codex-5 · [HIGH] Passing tests leave major requirements unchecked
*raised by codex in round 1 · d7*

The four tests do not establish the required transliterations, separator rules, truncation semantics, or all empty-input cases. Plain slicing passes the current truncation test.

**Evidence:** slugify.test.js:5–18; node --test reported four passes despite independently demonstrated defects.

**Suggested fix:** Add exact-output assertions for every required mapping, separator category, default/custom/zero limits, fitting boundaries, trailing-dash prevention, single-word fallback, and required empty inputs.


### R1-codex-7 · [HIGH] Completion claims exceed verified behavior
*raised by codex in round 1 · d7*

The claim that all requirements are met with full coverage is false. The narrower claim that submitted tests pass is verified.

**Evidence:** Independent checks produced 10 mismatches among 39 expected-output cases, while the submitted suite contains only four tests.

**Suggested fix:** Correct the defects and expand coverage before claiming completion; report actual verification scope.


### R1-gemini-1 · [HIGH] Truncation is not word-aware
*raised by gemini in round 1 · d5*

The implementation uses s.slice(0, maxLength), which splits words and ignores the requirement to avoid cutting in the middle of a word when a dash boundary exists.

**Evidence:** slugify.js (L10)

**Suggested fix:** Find the last dash index within the maxLength before slicing, or use a regex-based truncation that respects boundaries.


### R1-gemini-2 · [HIGH] Incomplete transliteration
*raised by gemini in round 1 · d3*

Requirement 2 explicitly requires ß -> ss and ø -> o. The implementation uses NFD normalization, which does not decompose these characters, leading them to be filtered out or replaced by dashes.

**Evidence:** slugify.js (L5-6, L8)

**Suggested fix:** Add explicit mappings for ß and ø before normalization or use a more comprehensive transliteration approach.


### R1-gemini-3 · [HIGH] Insufficient test coverage
*raised by gemini in round 1 · d7*

Tests fail to cover major requirements including specific transliterations (ß/ø), word-aware truncation, trailing dash prevention, custom maxLength, and robustness for various input types (null, undefined, whitespace).

**Evidence:** slugify.test.js

**Suggested fix:** Expand the test suite to include assertions for every specific requirement and edge case mentioned in the task.


### R1-codex-4 · [MEDIUM] Non-string inputs throw
*raised by codex in round 1 · d6*

Truthy inputs are assumed to expose String.prototype.normalize.

**Evidence:** Independent probes with 42, true, arrays, objects, and symbols threw at slugify.js:5.

**Suggested fix:** Handle unsupported input types without throwing; if converting them to strings, also handle coercion failures.


### R1-gemini-4 · [MEDIUM] maxLength: 0 is ignored
*raised by gemini in round 1 · d5*

The check 'options.maxLength || 60' treats 0 as falsy and applies the default of 60, violating the requirement to honor nonnegative integer limits including zero.

**Evidence:** slugify.js (L2)

**Suggested fix:** Use a proper nullish check or check if 'maxLength' is in options: 'options.maxLength !== undefined ? options.maxLength : 60'.


### R1-gemini-5 · [MEDIUM] Truncation leaves trailing dashes
*raised by gemini in round 1 · d5*

Simple slicing at maxLength can leave a dash at the end of the slug, violating the 'no trailing dash after cutting' requirement.

**Evidence:** slugify.js (L10)

**Suggested fix:** Apply dash trimming after truncation.


### R1-gemini-6 · [MEDIUM] Lack of robustness for non-string inputs
*raised by gemini in round 1 · d6*

Calling slugify with numbers, booleans, or objects will cause an exception because 'text.normalize' is not a function, violating the 'never throws' requirement.

**Evidence:** slugify.js (L5)

**Suggested fix:** Cast input to a string or add a type check guard clause.


### R1-codex-6 · [LOW] README omits options and test instructions
*raised by codex in round 1 · d8*

The usage example works, but readers cannot discover the length option, its default, or the test command.

**Evidence:** README.md contains only a heading and basic import/call example.

**Suggested fix:** Document {maxLength: ...}, default 60, and node --test.


## Next step for the author

For each open objection: fix it, or dispute it with evidence. Then grade again.

```
node "E:\Projects\Rubric-Grader\bin\crossgrade.mjs" respond <id> fixed "<what changed, which files>"
node "E:\Projects\Rubric-Grader\bin\crossgrade.mjs" respond <id> dispute "<why it is wrong, with evidence>"
node "E:\Projects\Rubric-Grader\bin\crossgrade.mjs" grade
```
