# How to use crossgrade

A practical guide, up to date with the December 3 changes (open-source grader, Codex docs rule,
daily-quota skip, read-only Gemini). For every detail, see `README.md`.

---

## 1. What it does, in one minute

You work with one AI, the **author** (for example Claude in Claude Code). crossgrade brings in
other AIs, the **graders**, who:

1. **write a rubric** from your task (100 points, with hard caps for things like fake tests);
2. **grade the work** independently: they open your files, and Codex and the open-source grader
   also run your tests;
3. list every real problem as an **objection** with evidence.

The author fixes each objection or disputes it with evidence. The graders check again. This
repeats until **every grader reaches your target score** (say 95 or 98) and no serious objection is
left, or until the round limit.

---

## 2. Who grades whom

An AI never grades its own work. crossgrade detects who the author is and leaves that family out.

| You work in… | Graders |
|---|---|
| **Claude Code** | Codex + Gemini + open-source (3 graders) |
| **Codex** | Gemini + open-source + Claude (3 graders) |
| **Gemini CLI** | Codex + open-source + Claude (3 graders) |

The graders:

| Grader | What it is | Runs your tests? | Cost |
|---|---|---|---|
| `codex` | your Codex subscription | yes | your plan |
| `gemini` | your Google account | no, it only reads (see section 8) | free, small daily quota |
| `opensource` | **DeepSeek V4.1** (open weights) through opencode; backups Nemotron, Hunyuan, MiMo | yes | free, no account |
| `claude` | Claude Code | reads only | your plan |

A PASS needs **at least 2 graders** to answer in the same round. With 3 graders, one can be out
(for example Gemini out of quota) and you can still pass honestly.

---

## 3. Check that everything works (once a day, optional)

In any terminal:

```
crossgrade doctor --ping
```

You'll see each grader with ✓ or ✗ and the reason. Example:

```
codex       ✓ answered in 7s
gemini      ✗ out of daily quota until Fri 02:01 AM
opensource  ✓ answered in 3s
claude      ✓ answered in 5s  (skipped: same family as the author)
2 grader(s) usable for this author. OK.
```

"2 usable" or more means you're ready. The check runs in an empty folder and never touches your
project.

---

## 4. Way 1: just ask your AI (recommended)

Open your project in Claude Code, Codex, or a Pane tab, and say for example:

> Use crossgrade: make a rubric for this task, then grade the work with target 95 and keep fixing
> until it passes.

or, in Claude Code:

> /crossgrade 98

The AI then does everything by itself:

1. writes your task down and asks the graders for a rubric;
2. runs a grading round and reads the report;
3. fixes each objection (or disputes it with evidence) and records its answer;
4. grades again, and repeats;
5. tells you the real scores each round, for example
   `round 2: codex 91%, opensource 94% (2 open objections, target 98)`.

You watch and can step in at any time. At the end, open `.crossgrade/REPORT.md` in the project.

**Tip:** give a clear task. "Build X. Requirements: 1) … 2) … 3) …" gives a much better rubric than
"make it good".

---

## 5. Way 2: autopilot (leave it running)

In a terminal inside the project (a Pane terminal tab works well):

```
crossgrade rubric --task-file TASK.md
crossgrade loop --author claude --target 98 --max-rounds 6
```

crossgrade runs the author headless between rounds (`claude` or `codex`, with edit rights in this
project only). It stops when:

- it **PASSes**, or
- it hits the **round limit**, or
- the work **stops changing** for 3 rounds, or
- too few graders answer (**INCONCLUSIVE**).

Read `.crossgrade/REPORT.md` when you come back.

---

## 6. Way 3: by hand

```
crossgrade rubric --task "Build X. Requirements: 1) ... 2) ..."
crossgrade grade --target 95 --claim "What I did: ..."
```

The report lists objections with ids like `R1-codex-2`. Answer each one:

```
crossgrade respond R1-codex-2 fixed "Added the null check in src/api.ts:41 and a test for it"
crossgrade respond R1-opensource-1 dispute "The task says X; see README line 12 and the test output"
crossgrade grade
```

Repeat until PASS. `crossgrade status` shows where you are at any time.

Exit codes of `grade`: `0` PASS · `3` not yet · `4` inconclusive (not enough graders answered) ·
`1` error.

---

## 7. What PASS means

All of these, in the same round:

- **every** grader scored at least the target (the **lowest** score counts; there is no averaging);
- **no open objection** that is critical, high or medium (low ones are just nits);
- **at least 2 graders** answered;
- the rubric and target are the ones locked in round 1.

### The honesty rules (you can't cheat it, and neither can the AI)

- **The graders never see your target**, so they can't aim for it.
- **The rubric and target lock at the first grade.** The target can go up but never down. Only you
  can unlock: `crossgrade unlock --reason "..."`. That is printed in every later report.
- **Only the grader who raised an objection can close it**, after checking the files itself.
- **"fixed" with no file change is flagged.** A score jump on unchanged work is flagged too.
- **If any grader changes your files while grading, the round cannot pass.**
- crossgrade **recomputes every score itself** and applies the caps. It doesn't trust the models'
  arithmetic.

---

## 8. What changed on December 3

### a) A free open-source grader is on by default

`opensource` runs **DeepSeek V4.1** through the opencode CLI, with no account or key. In a test on
deliberately sloppy code it found every flaw Codex and Gemini found (54%, against 54% and 58%),
and it checked fixes by running the code. If DeepSeek is busy, it falls back to Nemotron, then
Hunyuan, then MiMo, and the report says which model graded.

See the models on offer today with `opencode models`.

### b) Codex: documentation mistakes no longer cap the score

Before: one wrong README sentence could cap Codex's whole score at 60%. Now Codex (and only Codex)
applies caps to **code and behaviour only**. A docs mistake costs a few points and is raised as a
*medium* objection, so it **still has to be fixed before a PASS**, but it no longer drags the
score down to 60%.

To bring back the old strict behaviour, set `"capsScope": "all"` on the Codex grader in
`.crossgrade/config.json`.

### c) Gemini is skipped for the day once its quota runs out

Your free Google account runs out of Gemini quota quickly. Now, when all Gemini models fail and
one says its **daily** quota is gone, crossgrade skips Gemini **until the quota resets: midnight
Pacific time, which is 2 AM Central**. This applies in every project. Rounds no longer lose
minutes waiting on Gemini.

```
crossgrade quota            # what is skipped and until when
crossgrade quota --clear    # try again now (for example after upgrading your Google plan)
```

Busy servers, per-minute limits and timeouts **never** cause a skip, only the daily quota.

### d) Gemini is now truly read-only

In testing, Gemini's "plan" mode turned out **not** to be read-only: it let itself out and wrote
code into a project. Every Gemini call now uses a lock (`src/gemini-readonly-policy.toml`) that
removes file writing and the shell. As a result Gemini **reads** your code but doesn't run it;
Codex and the open-source grader run the tests.

### e) Codex as the author works out of the box

Your Codex runs with full access, so it can reach the graders. Nothing to set up. crossgrade now
also recognises Codex correctly even when Codex was started from Claude Code.

### f) PowerShell fix

`--graders codex,opensource` works in PowerShell now (the comma used to get lost). Spaces work too:
`--graders "codex opensource"`.

---

## 9. Settings you might want to change

Each project gets `.crossgrade/config.json` the first time you use crossgrade there. Main
settings:

| Setting | Default | Change it when… |
|---|---|---|
| `target` | 95 | you always want a different default |
| `maxRounds` | 6 | autopilot needs more or fewer rounds |
| `minGraders` | 2 | (don't lower it: one grader alone isn't a real check) |
| `graders[].enabled` | true | you want to turn a grader off |
| `graders[].model` | see README | you have a better model (for example Gemini Pro on a paid plan: `gemini-3.1-pro-preview`) |
| codex `capsScope` | `"code"` | you want the old strict rule: `"all"` |

**Projects you set up before December 3** keep their old grader list. To pick up the
open-source grader there, run `crossgrade init --force` in that project. This rewrites
`config.json` with the new defaults; your rounds and rubric are kept.

Per run, without editing the config:

```
crossgrade grade --graders codex,opensource      # choose graders for this round only
crossgrade grade --author codex                  # if auto-detection gets it wrong
```

---

## 10. Where to look afterwards

Everything is in `.crossgrade/` inside the project:

| File | What's in it |
|---|---|
| `REPORT.md` | **the whole story: start here** (scores per round, every objection, integrity flags) |
| `rubric.md` | the rubric the graders wrote |
| `rounds/round-00N/report.md` | one round in detail |
| `responses.json` | everything the author answered |
| `ledger.jsonl` | every event, in order |

Places to read with extra care: **disputes**, **withdrawn objections**, and any **integrity flag**.
That's where an AI might have talked its way out of something.

---

## 11. Troubleshooting

| You see | Do this |
|---|---|
| `gemini … out of daily quota until …` | Nothing; it's skipped until the reset and you still have 2 graders. `crossgrade quota --clear` to retry sooner. |
| `INCONCLUSIVE` | Fewer than 2 graders answered. Run `crossgrade doctor --ping` to see which one failed and why. |
| `gemini is not logged in` | Open a normal terminal, run `gemini`, sign in with Google. |
| `opensource` fails | Run `opencode models`. If DeepSeek is no longer listed, put a listed model in the `opensource` grader's `model` in config. |
| `rubric.json was changed after grading started` | Someone edited the locked rubric. Undo the edit, or, only if *you* want the change, run `crossgrade unlock --reason "..."`. |
| `target … is lower than the locked target` | Lowering the bar mid-loop needs `crossgrade unlock --target <n> --reason "..."` (recorded). |
| `project files changed while the graders were working` | Something wrote files during grading. Run `crossgrade grade` again. |
| A round is slow | Normal is 1–5 minutes on a small project. Graders work in parallel; the slowest one sets the pace. |

---

## 12. Command cheat sheet

```
crossgrade doctor [--ping]                         which graders work right now
crossgrade rubric --task "..." | --task-file f     graders write the rubric
crossgrade grade [--target 98] [--claim "..."]     one grading round
crossgrade respond <id> fixed|dispute "<note>"     answer one objection
crossgrade status                                  scores so far and open objections
crossgrade report                                  the full report
crossgrade loop --author claude|codex --target 98  autopilot
crossgrade quota [--clear]                         graders skipped for the day
crossgrade unlock --reason "..." [--target n]      (you only) change rubric or lower target; recorded
crossgrade waive <id> --reason "..."               (you only) overrule an objection; recorded
crossgrade reset --yes                             start the rounds over (keeps config and task)
crossgrade templates                               starter rubrics (use with --from <name>)
```
