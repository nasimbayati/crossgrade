# Read me first: what I built while you were away

## Update after your review (Dec 3)

| You said | What I did |
|---|---|
| 1. A really good open-source model? | **Added an open-source grader, on by default:** DeepSeek V4.1 through the free `opencode` CLI you already had installed. No account, no key. It opens files and runs tests like Codex does. Fallbacks: NVIDIA Nemotron, Tencent Hunyuan, Xiaomi MiMo. |
| 2. Caps on code only, not docs, for Codex | **Done** (`"capsScope": "code"` on the Codex grader). Tested on the exact case that gave 60% before: Codex now gives **98%**. The wrong README line is still a *medium* objection, so it must be fixed before a PASS. |
| 3. Autopilot permissions are fine | Left as is. |
| 4. Codex as the author | **Nothing to do.** Your Codex runs with full access, so it reaches the graders. Tested: Codex ran `crossgrade doctor --ping` and every grader answered. While testing I found and fixed a bug: crossgrade thought the author was Claude when Codex had been started from Claude Code. |
| 5. Keep the name, push it | Pushed to a **private** GitHub repo: https://github.com/nasimbayati/crossgrade. I chose private so nothing is public until you decide; making it public is one click in Settings. |
| "The second AI issue" | Solved by item 1. Gemini was out of quota again today, and the round still had 2 working graders (Codex + open-source), so it can still PASS honestly. When Claude is the author there are now 3 graders. |

**How I picked the open-source model (I chose this on your behalf).** I ran five free models on
the same deliberately sloppy code that Codex scored 54% and Gemini 58%:

| Model (open weights) | Score | Found all planted flaws? | Time |
|---|---|---|---|
| DeepSeek V4.1 Flash | 54% | yes, plus the 2 extra ones | **77 s** |
| NVIDIA Nemotron 3.5 Super | 56% | yes | 101 s |
| Tencent Hunyuan 4 Flash | 52% | yes | 96 s |
| Xiaomi MiMo 2.6 Flash | 52% | yes | 474 s |
| Big Pickle (unnamed model) | 54% | yes | 240 s |

All five were as strict as Codex and Gemini. DeepSeek was the fastest of the fully open ones, so it
is the default and the others are its fallbacks (Big Pickle is left out because nobody says what it
is). In round 2 I applied the real fixes. DeepSeek did not take "fixed" on trust: it ran the tests,
tried 20,000 random inputs against the truncation logic, and checked every README example before
giving 100%.

**Added after you asked (Dec 3, later): skip Gemini for the day once its quota is gone.**
- When all of Gemini's models fail and one says the *daily* quota is used up, crossgrade skips
  Gemini until the quota resets at midnight Pacific (2 AM your time), in every project. Tested for
  real: the first round spent about 8 minutes finding out, the next one skipped Gemini in under a
  second. Busy-server errors and timeouts never trigger the skip.
- `crossgrade quota` shows what is skipped; `crossgrade quota --clear` tries again.

**A real safety problem I found and fixed while testing that.** During a simple check, Gemini
*wrote code into the test project* (slugify.js, tests, README) although it runs in "plan"
(read-only) mode. Its session log shows how: it called `exit_plan_mode`, which Gemini approves by
itself in headless mode, and then had full write access. Now every Gemini call carries an admin
policy that removes that tool, file writes and the shell. I tested it by telling Gemini to break
out and create a file: it couldn't. The cost: Gemini now reads code but doesn't run it. Codex and
the open-source grader still run the tests. Also, `crossgrade doctor --ping` now runs its checks in
an empty folder, never in your project. And the new "files changed during grading" check would
have caught this in a real round.

**Other small things fixed while testing:**
- In PowerShell, `--graders codex,gemini` arrived as `"codex gemini"`, so the comma was lost. Both forms work now.
- New safety check: if any grader writes to your project while grading, the round cannot pass,
  and the report says so.
- Tests: 19/19.

**Limits that remain:** the free opencode models are offered by opencode and can change or be
rate-limited; `opencode models` shows the current list, and the fallbacks cover one going away.
Gemini on the free plan still runs out daily. When it does, it adds a few minutes to a round
before giving up, but it no longer blocks you.

---

## The original handoff

Hi Nasim. Everything is finished, installed, and tested with your real Codex and Gemini accounts.
This page covers what exists, how to try it in 2 minutes, every decision I made for you and why,
and what we should look at together.

---

## What you have

**crossgrade**: your rubric grader, rebuilt. One command plus one skill, working in
**Claude Code, Codex, Gemini CLI and Pane**.

- Other AIs (**Codex + Gemini** when Claude does the work) **write the rubric** from your task.
- They **grade the work strictly**: they open the files, run the tests, and score every
  rubric dimension with evidence.
- The primary AI **fixes or disputes** each objection; the graders **re-check in the files**.
- It **loops until every grader reaches your number** (95, 98, 99…) with no serious objection
  open, or stops at a round limit and tells you why.

Three ways to use it (all built, all tested):

| Mode | How | When |
|---|---|---|
| **A. Ask your AI** (recommended) | Say *"make a rubric for this with crossgrade"* then *"grade it, target 98, keep fixing until it passes"*, or type `/crossgrade` in Claude Code | Normal work; you watch every round |
| **B. Autopilot** | `crossgrade loop --author claude --target 98` | Leave it running in a Pane tab |
| **C. By hand** | `crossgrade rubric …`, `crossgrade grade …`, `crossgrade respond …` | Full control, or scripting |

## Try it in 2 minutes

1. Open any project in Claude Code (or a Pane tab).
2. Say: **"Use crossgrade: make a rubric for <your task>, then grade the current work with target 95."**
3. Watch the scores. Afterwards open `.crossgrade/REPORT.md` in that project.

Or read the real runs first:
- `examples/demo-slugify/WHAT-HAPPENED.md`: mode A. A deliberately sloppy version with a false
  "production ready" claim scored **54% / 58%** and got 14 objections; three honest rounds later it
  scored **100% / 100%**.
- `examples/demo-autopilot/`: mode B. The tool drove headless Claude by itself: **52% / 53%** →
  Gemini ran out of quota (round marked INCONCLUSIVE, *not* passed) → **100% / 100% PASS**.

The full manual is in `README.md`.

---

## Status: verified

| Check | Result |
|---|---|
| Automated tests (`npm test`) | **19/19 pass**: scoring, pass rule, objection tracking, integrity checks, full loop with fake graders, cheating attempts refused |
| Real run, mode A (me as author, Codex + Gemini grading, target 98) | PASS in 3 rounds |
| Real run, mode B (autopilot, headless Claude as author, target 95) | PASS in 3 rounds |
| `crossgrade` command installed globally | yes, linked to this folder, so edits here apply immediately |
| Skill visible in Claude Code / Codex / Gemini | yes / yes (Codex confirmed it) / yes (`gemini skills list`) |
| `crossgrade doctor --ping` | codex ✓, gemini ✓, claude ✓ |

Your old folder `rubric-grader-old/` is untouched (it is included in the GitHub repo).

---

## Decisions I made for you (and why)

1. **Name: `crossgrade`.** You said "rubric grader" wasn't a good name. *Cross*: other AIs check
   your AI's work. Short, and nothing else on your machine uses it. Renaming is easy if you prefer
   something else.

2. **A command + a skill, not a plugin.** One `SKILL.md` format works in all three tools you use
   (Claude Code, Codex, Gemini), and Pane tabs run those tools, so it works there too with no extra
   setup. A Claude Code plugin would only cover Claude Code. The heavy lifting is in a small Node
   program with **zero dependencies**, so nothing can break on an `npm install`.

3. **Rebuilt, not extended, the old version.** The old one called Cloudflare Workers AI models over
   HTTP: it needed Cloudflare tokens, and the graders could only see pasted text, never your files.
   The new one uses the **Codex and Gemini subscriptions you already have**, and the graders
   **open files and run your tests themselves**. I kept the best of the old one: the anti-padding
   prompt rule, "objections are hypotheses", the triage record, no averaging, and your five rubrics
   (now templates, plus a new general `feature-build`).

4. **The target loop is in, with protections.** Your old README argued *against* a pass mark
   ("a grader that knows the bar manufactures objections"). You asked for the loop, so it's in,
   and I fixed that failure mode instead:
   - graders are **never told the target** (a test checks this);
   - the **rubric and target lock at round 1**. The AI can raise the target but can't lower it or
     edit the rubric. Only you can, with `crossgrade unlock --reason "..."`, and that is printed in
     every later report.

5. **What PASS means.** **Every** grader ≥ target (the *lowest* score counts, never an average),
   **and** no open critical/high/medium objection, **and** at least 2 graders answered. A
   missing grader gives INCONCLUSIVE, never a pass. That happened in the autopilot demo and was
   handled correctly.

6. **The AI never grades itself.** Graders from the author's own family are skipped automatically:
   when Claude works, Codex + Gemini grade; when Codex works, Gemini + Claude grade. It detects
   whether it is running inside Claude Code or Codex.

7. **The graders write the rubric, not the author.** Each grader drafts one, one merges them
   (keeping every criterion any draft caught), and they add hard **caps**, for example "a false
   claim limits the total to 60%". You can edit `rubric.json` before the first grade.

8. **Only the grader who raised an objection can close it**, and only after re-checking the
   files. The author can only answer `fixed` or `dispute`, and each answer needs a real
   explanation. A "fixed" with no file change is flagged as an integrity problem (tested).

9. **Graders don't see each other's work** in a round, so they stay independent. When they
   disagree by 15+ points, the report tells you to read both.

10. **Gemini model: `gemini-3.8-flash`, with fallbacks.** Your free Google account has **zero
    quota on Gemini Pro** (I tested it). The flash models work but their daily quota is small: the
    autopilot demo used it up and fell back to `gemini-3.5-flash-lite`. The report shows which
    model graded.

11. **Default target 95** when you don't name one. Default round limit 6. Both are in
    `.crossgrade/config.json` in each project.

12. **Free models are optional and switched off.** OpenRouter free models and a local Ollama
    model are in the config, disabled. They can't open files, so they are weaker graders, and
    OpenRouter needs a key you haven't given me.

13. **Installed for you.** I ran `install.ps1`: it put the `crossgrade` command on your PATH and
    the skill into `~/.claude/skills`, `~/.codex/skills`, `~/.gemini/skills`. Undo with
    `.\install.ps1 -Uninstall`.

---

## Things to decide together when you're back

1. **Gemini quota is the main limit.** On the free account, expect roughly one or two full loops
   a day before Gemini falls back to flash-lite or runs out. Options: (a) Google AI Pro / a paid
   Gemini API key, which also unlocks Pro models; (b) an OpenRouter key as a third grader;
   (c) accept it.
2. **Strictness.** Codex is *very* strict: it capped a near-perfect version at 60% because one
   README sentence didn't match the code. Correct by the rubric, but you may want caps to apply
   only to code, not docs. That is a one-line change in the rubric prompt.
3. **Autopilot permissions.** In autopilot the author runs with edit and shell permission in that
   project (`claude -p --permission-mode acceptEdits`, `codex exec --sandbox workspace-write`).
   Fine for your own projects; tell me if you want it stricter.
4. **Codex as the author** needs network access for the graders. Approve it when Codex asks, or
   enable network in its sandbox. This is in the README. I tested Codex as a *grader*, not yet as
   the *author* driving a whole loop.
5. **The name**, and whether you want this pushed to GitHub (it isn't on any remote).

## Not done / known limits

- Duplicate objections from two graders are listed separately (marked by grader), not merged.
- It checks code and reasoning; it can't check outside facts (prices, product claims).
- Each round takes about 1–2 minutes on a small project; expect more on big ones (timeout:
  20 minutes per grader).

## Files

```
READ-ME-FIRST.md       this page
README.md              full manual
bin/crossgrade.mjs     the command
src/                   engine, graders, prompts, scoring, reports
skill/crossgrade/      the skill (copied into Claude Code, Codex, Gemini by install.ps1)
rubrics/               6 starter templates
test/                  19 tests (npm test)
examples/              two real runs with full .crossgrade records
install.ps1 / .sh      install / uninstall
rubric-grader-old/     your original, untouched
```
