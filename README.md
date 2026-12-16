# crossgrade

**Other AIs grade your AI's work — strictly, against a rubric they wrote — until it really reaches
the score you asked for.**

You work on a project with one AI (the *author*, e.g. Claude Opus in Claude Code). crossgrade
brings in independent *graders* (Codex, Gemini, a free open-source model, and optionally Claude):

1. **Rubric** — the graders read your task and the repo, each drafts a rubric, and one merges them
   into a single 100-point rubric with concrete deductions and hard caps.
2. **Grade** — each grader independently opens the files, runs the tests, and scores the work. They
   list every real problem as an *objection* with evidence.
3. **Fix / dispute** — the author fixes each objection or disputes it with evidence.
4. **Re-grade** — the graders check each fix in the files themselves. Only the grader who raised an
   objection can close it.
5. Repeat until **every grader** is at or above your target (say 98) and **no serious objection is
   open** — or the round limit is hit.

Everything is recorded in `.crossgrade/` in your project, and a final `REPORT.md` shows the whole
history, including anything that looks like cheating.

**New here? Read [HOW-TO-USE.md](HOW-TO-USE.md)**: a step-by-step guide.

**See a real run:** [`examples/demo-slugify/WHAT-HAPPENED.md`](examples/demo-slugify/WHAT-HAPPENED.md):
a deliberately sloppy first version scored 54% / 58% with Codex and Gemini, got 14 objections, and
reached 100% / 100% after three rounds of honest fixes.

---

## Install (once)

Needs Node 18+, and at least two of: [Codex CLI](https://github.com/openai/codex) (logged in),
[Gemini CLI](https://github.com/google-gemini/gemini-cli) (logged in),
[opencode](https://opencode.ai) (free open-source models, no login), Claude Code.

```powershell
cd E:\Projects\Rubric-Grader
.\install.ps1          # Windows   (./install.sh on macOS/Linux/WSL)
```

This puts a `crossgrade` command on your PATH and installs the **crossgrade skill** into Claude
Code (`~/.claude/skills`), Codex (`~/.codex/skills`) and Gemini CLI (`~/.gemini/skills`). It ends
by running `crossgrade doctor`. To check the logins actually work: `crossgrade doctor --ping`.

Uninstall: `.\install.ps1 -Uninstall`.

---

## Use it — three ways

### 1. Just ask your AI (recommended)

In any project, in Claude Code, Codex, or a Pane tab running either, say things like:

> make a rubric for this task with crossgrade

> grade it with crossgrade, target 98, and keep fixing until it passes

> /crossgrade 95

The skill tells the AI exactly what to do: run the graders, read the report, fix or dispute every
objection, re-grade, and report the real numbers to you. You watch it work and can step in at any
round. This is the best mode because you see everything and the author keeps its full context.

### 2. Autopilot (unattended)

```bash
crossgrade rubric --task-file TASK.md
crossgrade loop --author claude --target 98 --max-rounds 6
```

The tool runs the whole loop itself: grade → hands the report to the author (`claude -p` or
`codex exec`, with edit permission in that project) → grade again… It stops at PASS, at the round
limit, or when the work stops changing. Good for a Pane tab you leave running. Read
`.crossgrade/REPORT.md` afterwards.

### 3. By hand

```bash
crossgrade init
crossgrade rubric --task "Build X. Requirements: 1) … 2) …"
crossgrade grade --target 95 --claim "What I did: …"
crossgrade respond R1-codex-2 fixed "Added the null check in src/api.ts:41 and a test"
crossgrade respond R1-gemini-1 dispute "The spec says X; see README line 12 and the test output"
crossgrade grade
crossgrade status
crossgrade report
```

Exit codes of `grade`: `0` PASS, `3` not yet, `4` inconclusive (graders failed), `1` error.

**Audit round.** Normally graders are told not to pad: three real objections beat twenty speculative
ones. That keeps reports readable, but problems then surface a few per round. `crossgrade grade --audit`
asks the graders, for that round only, to list every problem they can find, so you can fix them all in
one pass. Uncertain findings still come back as low-severity questions, which never block a PASS. The
round is scored and tracked like any other, and its report says it was an audit round. It is most
useful as the first round.

---

## What "PASS" means

All of these must be true in the same round:

- **At least 2 graders** returned a valid grade (`minGraders`).
- **Every** grader's score is ≥ the target. Scores are never averaged: the lowest one counts.
- **No open objection** of severity critical, high or medium (`blockingSeverities`). Low ones
  (nits) are listed but don't block.
- The rubric and target are the ones locked at round 1.

---

## How it keeps everyone honest

| Risk | What crossgrade does |
|---|---|
| The author grades itself | Graders from the author's own family are skipped automatically (Claude work → Codex + Gemini + open-source grade). |
| Graders aim at a number | Graders are **never told the target**. They grade against fixed calibration ("95–99 = only cosmetic nits"). |
| The bar moves mid-loop | Rubric and target **lock at the first grade**. Editing the rubric or lowering the target is refused; the human can `unlock` with a reason, and that is printed in every later report. Raising the target is always allowed. |
| "Fixed!" when nothing changed | Each round fingerprints the work. "fixed" with no file change is flagged. A score jump on unchanged work is flagged too. |
| Author talks a grader out of a valid objection | Only the grader that raised an objection can close it, after checking the files. Withdrawn objections are listed separately in the report for you to read. |
| Model arithmetic or inflated scores | crossgrade recomputes every total itself, clamps each dimension to its max, and applies caps. |
| Grader says "looks great" without checking | Graders run inside the repo (read-only) and must list what they verified. Full marks require verification. |
| Padding with fake objections | Prompts penalise padding ("three real objections beat twenty speculative ones"); unsure objections must be "low" and phrased as questions. |
| Infinite loop | `maxRounds` (default 6) and a stall check (work unchanged for 3 rounds). |
| One grader is broken | A failed grader doesn't sink the round, but a PASS still needs `minGraders` valid grades. |

**What it cannot do:** it grades reasoning and code it can read; it does not verify facts against
the outside world (prices, product claims), and graders can still be wrong. Treat objections as
strong hypotheses. The disputes and withdrawn objections in the report are where you look.

---

## Configuration — `.crossgrade/config.json`

Created by `crossgrade init` (or the first command you run). Key settings:

| key | default | meaning |
|---|---|---|
| `target` | 95 | default target when you don't give `--target` |
| `minGraders` | 2 | valid grades needed for a PASS |
| `maxRounds` | 6 | autopilot round limit |
| `blockingSeverities` | critical, high, medium | open objections that block a PASS |
| `author` | auto | who does the work; auto-detects Claude Code and Codex |
| `graderTimeoutMinutes` | 20 | per grader per round |
| `graders` | codex, gemini, opensource, claude, + 2 disabled | see below |

Graders:

```json
{ "id": "codex",  "type": "codex",  "enabled": true, "model": "", "capsScope": "code" },
{ "id": "gemini", "type": "gemini", "enabled": true, "model": "gemini-3.8-flash",
  "fallbackModels": ["gemini-3-flash-preview", "gemini-3.5-flash-lite"] },
{ "id": "opensource", "type": "opencode", "enabled": true, "model": "opencode/deepseek-v4.1-flash-free",
  "fallbackModels": ["opencode/nemotron-3.5-super-vl-free", "opencode/hy4-flash-free", "opencode/mimo-v2.6-flash-free"] },
{ "id": "claude", "type": "claude", "enabled": true, "model": "" },
{ "id": "openrouter-free", "type": "openai", "enabled": false, "baseUrl": "https://openrouter.ai/api/v1",
  "apiKeyEnv": "OPENROUTER_API_KEY", "model": "<any :free model>" },
{ "id": "ollama-local", "type": "openai", "enabled": false, "baseUrl": "http://localhost:11434/v1", "model": "qwen3:14b" }
```

- `codex`, `gemini`, `opencode`, `claude` run the real CLIs in **read-only** mode inside your
  project, so they can open files and run tests. `model` empty = the CLI's default. Codex accepts
  `"reasoning": "high"`. If any grader writes to the project while grading anyway, the round is
  blocked from passing and says so.
- **Gemini is strictly read-only.** Plan mode alone is not: in headless runs Gemini can call
  `exit_plan_mode`, which is auto-approved, and then write files (it happened in testing). So every
  Gemini call loads `src/gemini-readonly-policy.toml` as an admin policy, which removes
  `exit_plan_mode`, file writes and the shell. Gemini therefore reads the code but does not run
  it; Codex and the open-source grader run the tests.
- **`opensource`** runs open-weight models through the [opencode](https://opencode.ai) CLI. The
  default is DeepSeek V4.1, with NVIDIA Nemotron, Tencent Hunyuan and Xiaomi MiMo as fallbacks.
  The `opencode/*-free` models need no account and no key. In a side-by-side test on the demo,
  all of them found the same flaws as Codex and Gemini (52–56% vs 54% / 58%) and checked the
  fixes by running code. `opencode models` lists what is on offer today. To use a stronger
  open model with your own key (e.g. Qwen, Kimi, GLM through OpenRouter), run `opencode auth login`
  and set `model` to that provider's model id. A local model through Ollama works too.
- **`capsScope`**: `"code"` (the default for Codex) means rubric caps apply only to the code and
  the project's behaviour. A wrong sentence in the README costs points and raises a *medium*
  objection, which still blocks a PASS until it's fixed, but it no longer caps the whole score at
  60%. Set `"all"` for the old strict behaviour. Other graders use `"all"`.
- `openai` is any OpenAI-compatible endpoint (OpenRouter free models, Groq, Ollama, Cloudflare
  Workers AI). These **cannot open files** — they see only the task, rubric and diff — so use them
  as an extra opinion, not a replacement.
- `command` runs any program that reads the prompt on stdin and prints JSON (for custom setups).
- **Gemini on a free Google account:** no Pro models (quota 0), and the daily quota per flash
  model is small: roughly one or two full loops a day. When a model runs out, crossgrade tries the
  `fallbackModels` in order and the round report says which model actually graded. With a paid
  plan, set `"model": "gemini-3.1-pro-preview"`. If Gemini is out entirely, a round is
  INCONCLUSIVE rather than passing on one grader, unless the open-source grader still makes two.
- **Daily quota skip:** when every model of a grader fails and at least one says its *daily* quota
  is used up, crossgrade skips that grader until the quota resets (midnight Pacific time), for all
  projects on this computer. Later rounds then don't spend minutes on calls that can't succeed.
  Busy servers, per-minute limits and timeouts never cause a skip. `crossgrade quota` shows what is
  skipped; `crossgrade quota --clear` tries again (e.g. after upgrading your plan). The record is
  in `~/.crossgrade/quota.json`.

Per run: `--graders codex,opensource`, `--author codex`, `--min-graders 1` (not recommended),
`--base main` (grade everything since a branch point instead of just uncommitted changes).

---

## Rubric templates

`crossgrade templates` lists starting points the graders can adapt (`--from <name>`):
`feature-build` (general software), `code-change`, `review-quality`, `customer-facing`,
`tool-readiness`, `written-comms`. The last five come from the original rubric-grader. Without
`--from`, the graders write the rubric from scratch based on your task — usually the best choice.

---

## Files it writes (in your project)

```
.crossgrade/
  config.json          settings (edit freely)
  task.md              the task the rubric was written for
  rubric.json / .md    the rubric (locks at first grade)
  rubric.lock.json     rubric hash + target
  rubric-drafts/       each grader's draft
  rounds/round-001/    report.md, result.json, prompt-*.md, raw-*.txt for each round
  responses.json       the author's fixed/dispute answers
  ledger.jsonl         append-only history of every event
  REPORT.md            the full story — read this
```

Commit `.crossgrade/` if you want the record in git. Raw transcripts are git-ignored by default.

---

## Using it with Codex as the author

crossgrade detects Codex (it checks `CODEX_TOOL_CALL_ID`) and skips the Codex grader; Gemini, the
open-source grader and Claude grade instead. The graders need the network. If your Codex runs with
`sandbox_mode = "danger-full-access"`, nothing is needed (tested: all graders
answered). With Codex's default sandbox, approve running `crossgrade` outside the sandbox when Codex
asks, or add this to `~/.codex/config.toml`:

```toml
[sandbox_workspace_write]
network_access = true
```

## Using it in Pane

Every agent tab (Claude or Codex) has the skill, so just ask in the tab. For an unattended run,
open a terminal tab in the Pane and run `crossgrade loop --author claude --target 98`.

---

## Tests

```bash
npm test
```

23 tests, no model calls: scoring, objection tracking, the pass rule, integrity checks, and a full
loop through the real CLI with fake graders (including a fake "fixed" that must be caught, a
refused target-lowering, a refused rubric edit, a grader that writes files, the opencode
output format, the daily-quota skip and its reset time on clock-change days, a fix that was committed between rounds, and the audit-round prompt).

## Commands

```
crossgrade init | doctor [--ping] | templates
crossgrade rubric [--task "..."|--task-file f] [--from tpl] [--note "..."] [--base ref] [--force]
crossgrade grade [--target n] [--claim "..."|--claim-file f] [--base ref] [--audit] [--json]
crossgrade respond <id> fixed|dispute "<note>"
crossgrade status [--json] | report
crossgrade loop --author claude|codex|gemini [--target n] [--max-rounds n]
crossgrade unlock --reason "..." [--target n]      # human only, recorded
crossgrade waive <id> --reason "..."               # human only, recorded
crossgrade quota [--clear [id]]                    # graders skipped for the day (daily quota used up)
crossgrade reset --yes
```

## License

MIT. See [LICENSE](LICENSE).
