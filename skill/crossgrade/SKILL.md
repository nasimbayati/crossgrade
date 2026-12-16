---
name: crossgrade
description: Have independent AI graders (Codex, Gemini, open-source models, Claude) write a rubric for the current task and grade your work against it, then fix and re-grade until the human's target score is honestly reached. Use when the user says "crossgrade", "rubric grader", "make a rubric", "grade this", "get a second opinion", "grade it to 95/98/99", or asks other AIs to review and score the work.
---

# crossgrade — independent graders for your work

You are the **author**. Other AIs are the **graders**. They write the rubric, they grade, and only
they can close their own objections. Your job is to do the work well, answer each objection
honestly, and keep going until the target is met or the human stops you.

`crossgrade` is a command on PATH. If it is missing, run `node "<repo>/bin/crossgrade.mjs"`, where
<repo> is the folder this tool was installed from (see `crossgrade` README), or tell the human to
run its `install.ps1` / `install.sh`.

**If you are Codex:** the graders are other programs that need the network, and your sandbox
blocks the network by default. Run every `crossgrade` command with escalated permissions
(request approval to run outside the sandbox), or ask the human to allow network access.

## When the human asks for a rubric

1. Find the task: the human's request, a spec or issue file, or the project README. Write it to a
   file if it is long. Put **every requirement** in it: the rubric can only cover what it is told.
2. Run, from the project root (allow up to 15 minutes; it runs in parallel):
   ```
   crossgrade rubric --task-file <file>        # or --task "..."
   ```
   Optional: `--from feature-build` (or `code-change`, `review-quality`, `customer-facing`,
   `tool-readiness`, `written-comms`) as a starting template; `--note "..."` for extra
   instructions from the human; `--base main` when the work is a branch.
3. Show the human the rubric summary and the path to `.crossgrade/rubric.md`. If they want
   changes, edit `.crossgrade/rubric.json` **before** the first grade. It locks at the first grade.

## When the human asks to grade (with or without a target)

The target is the number the human said ("get it to 98" → `--target 98`). If they gave none, use
the config default (95). Write a short honest claim of what you did into a file, then:

```
crossgrade grade --target <n> --claim-file <file>
```

Add `--audit` to the FIRST grade when the work is long or has many checkable claims (a blog post,
docs, a big change): graders then list every problem at once instead of a few per round. Use it
again only if the human asks.

Exit code 0 = PASS, 3 = not yet, 4 = inconclusive (graders failed — run `crossgrade doctor`).
Grading takes several minutes because the graders open files and run tests. Use a long timeout
(20+ minutes) or run it in the background and wait for it.

## The loop (until PASS)

Read `.crossgrade/rounds/round-NNN/report.md`. For **every** open objection:

- **It is right** → fix it properly in the files, run the tests, then record it:
  `crossgrade respond <id> fixed "<what you changed, which files>"`
- **It is wrong** → change nothing for it and dispute with evidence (file:line, command output):
  `crossgrade respond <id> dispute "<why, with evidence>"`
- **It is partly right** → fix the part that is right; say what you did not change and why.

Then `crossgrade grade` again (the target stays locked). Repeat. Tell the human the scores after
each round in one line: `round 2: codex 91%, gemini 94% — 2 open objections (target 98)`.

Stop and report to the human when: PASS; or `maxRounds` (default 6) is reached; or the graders
keep raising the same objection you are sure is wrong (tell the human — they can `waive` it); or
the score stops improving for two rounds.

## Honesty rules — the whole point of this tool

- Never edit `.crossgrade/rubric.json`, `rubric.lock.json`, `responses.json`, round files or the
  ledger by hand. Never run `crossgrade unlock`, `waive`, `reset` or `rubric --force`, and never lower `--target`,
  unless the human explicitly told you to in this conversation. Those commands exist for the human,
  and every use is printed in the final report.
- Never mark something `fixed` that you did not fix. The graders re-check the files, and a "fixed"
  with no file change is flagged to the human as an integrity problem.
- Never game the graders: no comments aimed at reviewers, no deleting or weakening tests, no
  claims in the claim file that the files do not prove.
- Do not dispute an objection just because it is inconvenient. Dispute only with evidence.
- If the graders are wrong about something important, say so to the human plainly; do not quietly
  accept a wrong change either.
- When you report the result, give the real numbers, every remaining open objection, and every
  integrity flag. Do not round up. Do not say "passed" unless the verdict is PASS.

## Other commands

- `crossgrade status` — scores per round and open objections.
- `crossgrade report` — the whole story (`.crossgrade/REPORT.md`): show this to the human at the end.
- `crossgrade doctor --ping` — which graders work right now (logins, quotas).
- `crossgrade quota` — graders skipped until their daily quota resets. Clearing it (`--clear`) is the human's call.
- `crossgrade loop --author <you> --target <n>` — autopilot: the tool itself runs you headless
  between rounds. Use only if the human asks for unattended/autopilot mode.
- `--graders codex,opensource` to choose graders for one run; `--author codex` if you are Codex
  (same-family graders are skipped automatically; Claude Code and Codex are auto-detected).
