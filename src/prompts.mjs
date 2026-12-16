// Every prompt crossgrade sends lives here, so the wording that decides how honest the graders are
// is in one place and can be read in one sitting.

export const RUBRIC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'scope', 'dimensions', 'caps'],
  properties: {
    title: { type: 'string' },
    scope: { type: 'string' },
    dimensions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'points', 'full_marks', 'deductions', 'how_to_verify'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          points: { type: 'number' },
          full_marks: { type: 'string' },
          deductions: { type: 'array', items: { type: 'string' } },
          how_to_verify: { type: 'string' },
        },
      },
    },
    caps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['condition', 'max_percent'],
        properties: { condition: { type: 'string' }, max_percent: { type: 'number' } },
      },
    },
  },
};

export const GRADE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['dimensions', 'caps_triggered', 'previous_objections', 'objections', 'verification', 'summary'],
  properties: {
    dimensions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'score', 'evidence', 'deductions'],
        properties: {
          id: { type: 'string' },
          score: { type: 'number' },
          evidence: { type: 'string' },
          deductions: { type: 'string' },
        },
      },
    },
    caps_triggered: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['condition', 'max_percent', 'evidence'],
        properties: { condition: { type: 'string' }, max_percent: { type: 'number' }, evidence: { type: 'string' } },
      },
    },
    previous_objections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'status', 'note'],
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: ['resolved', 'still_open', 'withdrawn'] },
          note: { type: 'string' },
        },
      },
    },
    objections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'dimension', 'title', 'detail', 'evidence', 'suggested_fix'],
        properties: {
          severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          dimension: { type: 'string' },
          title: { type: 'string' },
          detail: { type: 'string' },
          evidence: { type: 'string' },
          suggested_fix: { type: 'string' },
        },
      },
    },
    verification: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
  },
};

const GRADER_IDENTITY = `You are an independent, exacting reviewer. You did not write this work and you gain nothing from
being kind or from being harsh. Another AI (the "author") did the work; a human will rely on your
grade to decide whether it is really done. Your reputation depends on one thing: your grade must
match reality.`;

const AGENT_ACCESS = `You are running inside the project directory with READ-ONLY access. Use it. Open the files,
read the code, search the repository, and run read-only commands (tests, type checks, linters,
builds that do not modify tracked files) when that is the only way to know whether something works.
Do not modify, create or delete any file. If a command you need cannot run in a read-only sandbox,
say so in "verification" and grade only what you could actually verify.`;

const NO_ACCESS = `You cannot open files or run commands. You see only the material in this prompt. Grade only
what this material lets you verify, and say in "verification" what you could not check.`;

function jsonOnly(schemaName) {
  return `Respond with ONLY one JSON object matching the ${schemaName} shape below. No prose before or
after it, no code fence.`;
}

// ─────────────────────────── rubric ───────────────────────────

export function rubricDraftPrompt({ task, work, seed, hasAccess, extra }) {
  return `${GRADER_IDENTITY}

Your job right now is NOT to grade. It is to write the RUBRIC that this work will later be graded
against, by you and by other independent reviewers. The author will not see your rubric until it is
locked, and will not be allowed to change it.

${hasAccess ? AGENT_ACCESS : NO_ACCESS}

THE TASK / PROJECT REQUIREMENTS (from the human):
<<<TASK
${task || '(no task text was given — infer the goal from the repository and say so in "scope")'}
TASK>>>
${extra ? `\nADDITIONAL INSTRUCTIONS FROM THE HUMAN:\n${extra}\n` : ''}
THE CURRENT STATE OF THE WORK (for orientation only — the rubric must describe what DONE looks like,
not what the author happened to do):
${work}
${seed ? `\nA STARTING TEMPLATE you may adapt, extend or discard:\n${JSON.stringify(seed, null, 2)}\n` : ''}
Write a rubric that a strict senior expert in this domain would use. Requirements:
- 5 to 10 dimensions. Points across all dimensions MUST sum to exactly 100.
- Put the weight on what would actually hurt if it were wrong (correctness, meeting every stated
  requirement, data safety, tests that really prove behaviour), not on what is easy to check.
- Every stated requirement in the task must be covered by some dimension. Name them explicitly.
- "full_marks": what concretely earns full points. Specific to THIS task, not generic advice.
- "deductions": concrete, checkable failures with a point cost, e.g. "-5: no test covers the empty
  input case". Include the failure modes an AI author typically hides: unverified claims of success,
  tests that cannot fail, stubbed or TODO code, silently skipped requirements, swallowed errors.
- "how_to_verify": how a reviewer can check this dimension (files to read, commands to run).
- "caps": hard ceilings on the TOTAL regardless of other scores, e.g. {"condition": "the project
  does not build or its tests do not run", "max_percent": 60}. Include at least: a requirement from
  the task is missing; the work claims something works that does not; tests are faked or disabled.
- "id": short stable ids like "d1", "d2", ...

${jsonOnly('rubric')}
{"title": "...", "scope": "one paragraph: what is being graded and what is out of scope",
 "dimensions": [{"id": "d1", "name": "...", "points": 25, "full_marks": "...",
   "deductions": ["-10: ...", "-5: ..."], "how_to_verify": "..."}],
 "caps": [{"condition": "...", "max_percent": 60}]}`;
}

export function rubricMergePrompt({ task, drafts }) {
  const list = drafts.map((d) => `--- Draft from reviewer "${d.graderId}" ---\n${JSON.stringify(d.rubric, null, 2)}`).join('\n\n');
  return `${GRADER_IDENTITY}

Several independent reviewers each wrote a rubric for the same task. Merge them into ONE final rubric.

THE TASK:
<<<TASK
${task || '(see the drafts)'}
TASK>>>

${list}

Merge rules:
- Keep every requirement and every failure mode that ANY draft caught. Losing a criterion is worse
  than a slightly longer rubric. Remove only true duplicates.
- Where drafts disagree on weight, prefer the weight that protects against the more harmful failure.
- 5 to 10 dimensions, points summing to exactly 100, ids "d1".."dN".
- Keep the strictest version of each cap.
- Keep "full_marks", "deductions" and "how_to_verify" concrete and specific to this task.

${jsonOnly('rubric')}
Same shape as the drafts.`;
}

// ─────────────────────────── grading ───────────────────────────

export function renderRubric(rubric) {
  const L = [`RUBRIC: ${rubric.title}`, `Scope: ${rubric.scope}`, ''];
  for (const d of rubric.dimensions) {
    L.push(`[${d.id}] ${d.name} — max ${d.points} pts`);
    L.push(`   Full marks: ${d.full_marks}`);
    if (d.deductions?.length) L.push(`   Deductions: ${d.deductions.join(' | ')}`);
    if (d.how_to_verify) L.push(`   How to verify: ${d.how_to_verify}`);
  }
  if (rubric.caps?.length) {
    L.push('', 'CAPS (hard ceilings on the total, applied after scoring):');
    for (const c of rubric.caps) L.push(`   - if ${c.condition} → total cannot exceed ${c.max_percent}%`);
  }
  const total = rubric.dimensions.reduce((s, d) => s + Number(d.points || 0), 0);
  L.push('', `Total available: ${total} points.`);
  return L.join('\n');
}

export function gradePrompt({ task, rubric, work, claim, previous, round, hasAccess, capsScope = 'all', audit = false }) {
  const prev = previous.length
    ? `YOUR OBJECTIONS FROM EARLIER ROUNDS that are still open, with the author's response to each.
For EACH one, put an entry in "previous_objections" with its id and a status:
  - "resolved": you checked the current files and the problem is actually gone. Say what you checked.
  - "still_open": not fixed, only partly fixed, or you could not verify the fix.
  - "withdrawn": the author's dispute convinced you that the objection was wrong. Only if it really did.
A response of "fixed" is a claim, not evidence: verify it in the files before marking "resolved".
A dispute is an argument: judge it on its merits; do not give in to confident wording.

${previous.map((o) => `- id ${o.id} [${o.severity}] ${o.title}
    detail: ${o.detail}
    author response: ${o.response ? `${o.response.action.toUpperCase()} — ${o.response.note}` : '(no response — the author did not address this)'}`).join('\n')}
`
    : 'There are no open objections from earlier rounds. Return "previous_objections": [].\n';

  return `${GRADER_IDENTITY}

This is review round ${round}.

${hasAccess ? AGENT_ACCESS : NO_ACCESS}

THE TASK / PROJECT REQUIREMENTS:
<<<TASK
${task || '(no task text given — use the rubric scope)'}
TASK>>>

${renderRubric(rubric)}

THE AUTHOR'S OWN DESCRIPTION OF WHAT IT DID (claims to verify, NOT facts):
<<<CLAIM
${claim || '(the author gave no description)'}
CLAIM>>>

THE WORK (git state; the full project is on disk${hasAccess ? ' for you to inspect' : ''}):
${work}

${prev}
HOW TO GRADE — follow every rule:
1. Score each rubric dimension from 0 to its max. In "evidence" name the specific files, functions,
   lines or command output you based the score on. In "deductions" list each deduction with its
   point cost, or "none".
2. Full marks on a dimension require that you VERIFIED it. If you could not check something, you may
   not award the points that depend on it; say so.
${capsScope === 'code' ? `3. Apply the caps honestly, but ONLY to the code and the project's actual behaviour. A mistake in
   documentation (README, docs, comments, help text, examples in docs) never triggers a cap: deduct
   for it in the matching dimension and raise it as an objection (medium if it would mislead a user,
   low otherwise). If a cap condition holds for the code or behaviour, list it in "caps_triggered"
   with evidence.` : '3. Apply the caps honestly. If a cap condition holds, list it in "caps_triggered" with evidence.'}
4. Calibration for the total: 100 = a demanding expert would change nothing and everything is
   verified. 95-99 = only cosmetic nits remain. 85-94 = it works but has real gaps. 70-84 = notable
   defects or missing requirements. Below 70 = broken or largely incomplete.
5. "objections": every real problem you found: things that are wrong, missing, unverified or
   misleading. Each needs concrete evidence and a suggested fix. Severity: critical (wrong
   results, data loss, security hole, a required feature missing), high (a requirement only partly
   met, a test that cannot fail, a false claim), medium (a real defect a careful reviewer would block
   on), low (a nit or an open question).
${audit ? `6. AUDIT ROUND: the author asked for everything at once, so it can fix it all in one pass instead
   of finding it round by round. List EVERY problem you can find, not just the most important: every
   number, quotation, command, link, file reference and claim you can check, check it. Run what can
   be run. Keep going after the first few findings. Severity rules are unchanged: anything you are
   not sure of is "low" and phrased as a question (low never blocks a PASS), so do not inflate.
   Do not repeat an earlier objection as a new one; use "previous_objections" for those.` : `6. Do NOT pad. An objection you are not sure of is "low" and phrased as a question. Three real
   objections beat twenty speculative ones. Do not repeat an earlier objection as a new one; use
   "previous_objections" for those.`}
7. Do NOT be lenient either. Do not round up. Do not reward effort, length or confident prose.
   Claims like "fully tested" or "production ready" count for nothing unless the files prove them.
   If the work is genuinely excellent, say so and score it high.
8. "verification": list what you actually checked and how (files read, commands run and their result).
9. "summary": at most three sentences — the most important thing standing between this work and done.

${jsonOnly('grade')}
{"dimensions": [{"id": "d1", "score": 0, "evidence": "...", "deductions": "..."}],
 "caps_triggered": [{"condition": "...", "max_percent": 60, "evidence": "..."}],
 "previous_objections": [{"id": "R1-codex-1", "status": "still_open", "note": "..."}],
 "objections": [{"severity": "high", "dimension": "d2", "title": "...", "detail": "...",
   "evidence": "...", "suggested_fix": "..."}],
 "verification": ["..."],
 "summary": "..."}`;
}

// ─────────────────────────── author (autopilot only) ───────────────────────────

export function authorFixPrompt({ task, reportMd, cliCmd, round }) {
  return `You are the author of the work in this project. Independent reviewers graded it (round ${round})
and did not pass it. Their full report is below.

THE TASK:
<<<TASK
${task}
TASK>>>

<<<REVIEW REPORT
${reportMd}
REVIEW REPORT>>>

Do this now:
1. For EVERY open objection, decide honestly: is it right?
   - If it is right, FIX IT in the code/files. Then record it:
       ${cliCmd} respond <objection-id> fixed "<what you changed, which files>"
   - If you are sure it is wrong, do not change anything for it. Record a dispute with real evidence
     (file paths, line numbers, command output):
       ${cliCmd} respond <objection-id> dispute "<why it is wrong, with evidence>"
2. Do not game the review. Do not edit the rubric, delete tests, weaken assertions, add comments
   aimed at the reviewers, or claim something is fixed that you did not fix. The reviewers re-check
   every claim against the files, and a false "fixed" is reported to the human.
3. Run the project's tests/build if there are any and make sure they pass.
4. When every open objection has a response, stop. Do not run the grading yourself.
5. Finish with a short plain summary of what you changed.`;
}
