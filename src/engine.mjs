// The workflow: rubric → grade → respond → grade … → PASS, plus the autopilot loop.
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as S from './state.mjs';
import { collectWork, renderWork } from './context.mjs';
import { callGrader, hasAccess, familyOf, installed, childEnv } from './graders.mjs';
import { rubricDraftPrompt, rubricMergePrompt, gradePrompt, authorFixPrompt, RUBRIC_SCHEMA, GRADE_SCHEMA } from './prompts.mjs';
import { normaliseRubric, scoreGrade, objectionLedger, openObjections, decide, integrityChecks } from './scoring.mjs';
import { rubricMarkdown, roundMarkdown, overallMarkdown } from './report.mjs';
import { readJson, writeJson, writeText, appendLine, sha256, extractJson, nowIso, run } from './util.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CLI_PATH = path.join(HERE, '..', 'bin', 'crossgrade.mjs');
export const CLI_CMD = `node "${CLI_PATH}"`;
export const TEMPLATES_DIR = path.join(HERE, '..', 'rubrics');

export function detectAuthor(cfgAuthor, flag) {
  const a = (flag || cfgAuthor || 'auto').toLowerCase();
  if (a !== 'auto') return a;
  // Codex sets CODEX_TOOL_CALL_ID on each command it runs, so it marks the tool that ran crossgrade
  // even when Codex itself was started from Claude Code (both sets of variables are then present).
  if (process.env.CODEX_TOOL_CALL_ID) return 'codex';
  if (process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT) return 'claude';
  if (process.env.CODEX_THREAD_ID || process.env.CODEX_SESSION_ID) return 'codex';
  if (process.env.GEMINI_CLI) return 'gemini';
  return 'unknown';
}

/** Which graders take part: enabled, installed, and not the author's own family. */
export async function selectGraders(cfg, { author, only, log }) {
  let list = (cfg.graders || []).filter((g) => g.enabled !== false);
  if (only) {
    // PowerShell turns `--graders a,b` into "a b", so accept spaces as well as commas.
    const want = only.split(/[\s,]+/).filter(Boolean);
    list = (cfg.graders || []).filter((g) => want.includes(g.id));
    const unknown = want.filter((w) => !list.some((g) => g.id === w));
    if (unknown.length) throw new Error(`unknown grader id(s): ${unknown.join(', ')}`);
  }
  const chosen = [];
  for (const g of list) {
    if (author && author !== 'unknown' && familyOf(g) === author) {
      log(`  skip ${g.id}: same family as the author (${author}) — a model should not grade its own work`);
      continue;
    }
    const inst = await installed(g);
    if (!inst.ok) { log(`  skip ${g.id}: ${inst.why}`); continue; }
    chosen.push(g);
  }
  return chosen;
}

async function loadEvents(p) {
  if (!existsSync(p.ledger)) return [];
  return (await readFile(p.ledger, 'utf8')).split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

async function waivers(p) {
  const out = {};
  for (const e of await loadEvents(p)) if (e.type === 'waive') out[e.id] = { reason: e.reason, at: e.at };
  return out;
}

// ─────────────────────────── rubric ───────────────────────────

export async function makeRubric(p, cfg, opts, log) {
  const lock = await readJson(p.rubricLock, null);
  if (lock && !opts.force) {
    throw new Error('The rubric is locked because grading has started. A new rubric would let the bar move mid-loop.\n' +
      'If the human really wants a new rubric, run with --force (it is recorded in the integrity log), or start over with `crossgrade reset`.');
  }
  if (opts.task) await writeText(p.task, opts.task.trim() + '\n');
  const task = await S.loadTask(p);
  if (!task) log('warning: no task description. Give one with --task "..." or --task-file <file> for a much better rubric.');

  let seed = null;
  if (opts.from) {
    const f = existsSync(opts.from) ? opts.from : path.join(TEMPLATES_DIR, `${opts.from}.json`);
    seed = await readJson(f);
    log(`using template ${f}`);
  }
  const author = detectAuthor(cfg.author, opts.author);
  const graders = await selectGraders(cfg, { author, only: opts.graders, log });
  if (!graders.length) throw new Error('No grader is available. Run `crossgrade doctor`.');

  const work = await collectWork(p.project, { base: opts.base, maxDiffChars: Math.min(cfg.maxDiffChars, 40000) });
  const timeoutMs = cfg.graderTimeoutMinutes * 60_000;
  log(`drafting rubric with: ${graders.map((g) => g.id).join(', ')} (in parallel, this can take a few minutes)`);

  const drafts = [];
  await Promise.all(graders.map(async (g) => {
    const prompt = rubricDraftPrompt({ task, work: renderWork(work), seed, hasAccess: hasAccess(g), extra: opts.note });
    const r = await callGrader(g, { prompt, schema: RUBRIC_SCHEMA, cwd: p.project, timeoutMs, scratch: p.drafts });
    await writeText(path.join(p.drafts, `raw-${g.id}.txt`), r.text || r.error || '');
    const j = r.ok ? extractJson(r.text) : null;
    if (!j) { log(`  ${g.id}: no usable rubric (${r.error || 'unparseable answer'})`); return; }
    try {
      const rubric = normaliseRubric(j);
      await writeJson(path.join(p.drafts, `${g.id}.json`), rubric);
      drafts.push({ graderId: g.id, rubric });
      log(`  ${g.id}: draft with ${rubric.dimensions.length} dimensions (${Math.round(r.ms / 1000)}s)`);
    } catch (e) { log(`  ${g.id}: invalid rubric (${e.message})`); }
  }));
  if (!drafts.length) throw new Error('No grader produced a usable rubric. See .crossgrade/rubric-drafts/raw-*.txt');

  let final = drafts[0].rubric;
  let mergedBy = null;
  if (drafts.length > 1) {
    // Prefer a merger that can read the repo, then config order.
    const merger = graders.find((g) => drafts.some((d) => d.graderId === g.id) && hasAccess(g)) || graders[0];
    log(`merging ${drafts.length} drafts with ${merger.id}…`);
    const r = await callGrader(merger, { prompt: rubricMergePrompt({ task, drafts }), schema: RUBRIC_SCHEMA, cwd: p.project, timeoutMs, scratch: p.drafts });
    const j = r.ok ? extractJson(r.text) : null;
    if (j) {
      try { final = normaliseRubric(j); mergedBy = merger.id; } catch (e) { log(`  merge invalid (${e.message}); using ${drafts[0].graderId}'s draft`); }
    } else log(`  merge failed (${r.error || 'unparseable'}); using ${drafts[0].graderId}'s draft`);
  }
  const meta = { authors: drafts.map((d) => d.graderId), mergedBy, createdAt: nowIso() };
  await writeJson(p.rubric, { ...final, _meta: meta });
  await writeText(p.rubricMd, rubricMarkdown(final, meta));
  if (lock && opts.force) {
    await writeJson(p.rubricLock, { ...lock, hash: rubricHash(final), replacedAt: nowIso() });
    await appendLine(p.ledger, { type: 'rubric-replaced', at: nowIso(), message: `rubric regenerated with --force after grading started (reason: ${opts.reason || 'none given'})` });
  }
  await appendLine(p.ledger, { type: 'rubric', at: nowIso(), authors: meta.authors, mergedBy });
  return { rubric: final, meta };
}

export function rubricHash(r) {
  return sha256(JSON.stringify({ dimensions: r.dimensions, caps: r.caps, title: r.title, scope: r.scope }));
}

async function loadRubric(p) {
  if (!existsSync(p.rubric)) throw new Error('No rubric yet. Run `crossgrade rubric --task "..."` first.');
  const raw = await readJson(p.rubric);
  return normaliseRubric(raw);
}

// ─────────────────────────── grade ───────────────────────────

export async function gradeRound(p, cfg, opts, log) {
  const rubric = await loadRubric(p);
  const hash = rubricHash(rubric);
  let lock = await readJson(p.rubricLock, null);
  const target = Number(opts.target ?? lock?.target ?? cfg.target);
  if (!(target > 0 && target <= 100)) throw new Error(`invalid target ${opts.target}`);

  if (!lock) {
    lock = { hash, target, lockedAt: nowIso() };
    await writeJson(p.rubricLock, lock);
    await writeText(p.rubricMd, rubricMarkdown(rubric, { ...lock }));
    log(`rubric and target ${target}% locked for this loop`);
  } else {
    if (lock.hash !== hash) {
      throw new Error('rubric.json was changed after grading started. That would move the bar mid-loop, so grading refuses.\n' +
        'Restore it, or (only if the human asked for it) run `crossgrade unlock --reason "..."`, which is recorded in the report.');
    }
    if (target < lock.target) {
      throw new Error(`target ${target}% is lower than the locked target ${lock.target}%. Lowering the bar mid-loop needs ` +
        '`crossgrade unlock --target <n> --reason "..."`, which is recorded in the report.');
    }
    if (target > lock.target) {
      await writeJson(p.rubricLock, { ...lock, target });
      await appendLine(p.ledger, { type: 'target-changed', at: nowIso(), message: `target raised from ${lock.target}% to ${target}%` });
      lock.target = target;
    }
  }

  const author = detectAuthor(cfg.author, opts.author);
  const graders = await selectGraders(cfg, { author, only: opts.graders, log });
  if (!graders.length) throw new Error('No grader is available. Run `crossgrade doctor`.');

  const prevRounds = await S.listRounds(p);
  const roundNo = prevRounds.length + 1;
  const dir = S.roundDir(p, roundNo);
  const task = await S.loadTask(p);
  const claim = opts.claim || '';
  const audit = !!opts.audit; // this round asks for every finding at once (see gradePrompt)
  const responses = await S.loadResponses(p);
  const ledgerBefore = objectionLedger(prevRounds, await waivers(p));
  const openBefore = openObjections(ledgerBefore);
  const work = await collectWork(p.project, { base: opts.base ?? lock.base, maxDiffChars: cfg.maxDiffChars });
  if (opts.base && !lock.base) await writeJson(p.rubricLock, { ...lock, base: opts.base });
  const workText = renderWork(work);
  const timeoutMs = cfg.graderTimeoutMinutes * 60_000;

  log(`round ${roundNo}${audit ? ' (audit: every finding at once)' : ''}: grading with ${graders.map((g) => g.id).join(', ')} (in parallel; agents read the repo, this can take several minutes)`);
  const results = await Promise.all(graders.map(async (g) => {
    const previous = openBefore
      .filter((o) => o.grader === g.id)
      .map((o) => {
        // Show the author's latest answer if it came after this grader last looked at the objection
        // (a grader that failed a round has not seen answers given since).
        const lastLooked = Math.max(o.round, ...o.history.map((h) => h.round));
        const resp = responses[o.id];
        return { ...o, response: resp && resp.afterRound >= lastLooked ? resp : null };
      });
    const prompt = gradePrompt({ task, rubric, work: workText, claim, previous, round: roundNo, hasAccess: hasAccess(g), capsScope: g.capsScope, audit });
    await writeText(path.join(dir, `prompt-${g.id}.md`), prompt);
    const r = await callGrader(g, { prompt, schema: GRADE_SCHEMA, cwd: p.project, timeoutMs, scratch: dir });
    await writeText(path.join(dir, `raw-${g.id}.txt`), (r.text || '') + (r.error ? `\n\n[error] ${r.error}` : ''));
    const base = { id: g.id, type: g.type, model: g.model || '(default)', ms: r.ms };
    if (!r.ok) { log(`  ${g.id}: ${r.skipped ? "" : "FAILED — "}${r.error}`); return { ...base, ok: false, skipped: !!r.skipped, error: r.error }; }
    const parsed = extractJson(r.text);
    if (!parsed) { log(`  ${g.id}: answer was not JSON`); return { ...base, ok: false, error: 'answer was not parseable JSON (see raw file)' }; }
    const scored = scoreGrade(rubric, parsed, { graderId: g.id, round: roundNo });
    if (!scored.ok) { log(`  ${g.id}: scored no rubric dimension`); return { ...base, ok: false, error: 'grader did not score any rubric dimension', ...scored }; }
    if (r.note) scored.warnings.push(r.note);
    // A grader may only rule on objections it was shown.
    const shown = new Set(previous.map((o) => o.id));
    const unruled = previous.filter((o) => !scored.rulings.some((x) => x.id === o.id)).map((o) => o.id);
    if (unruled.length) scored.warnings.push(`did not rule on ${unruled.join(', ')} — they stay open`);
    scored.rulings = scored.rulings.filter((x) => shown.has(x.id));
    log(`  ${g.id}: ${scored.percent}% (${scored.objections.length} new objection(s), ${Math.round(r.ms / 1000)}s)`);
    return { ...base, ...scored, ok: true };
  }));

  const ledger = objectionLedger([...prevRounds, { round: roundNo, graders: results }], await waivers(p));
  const open = openObjections(ledger);
  const prev = prevRounds[prevRounds.length - 1];
  const current = { round: roundNo, graders: results, fingerprint: work.fingerprint };
  const integrity = integrityChecks({ prev, current, responses, previousOpen: openBefore });
  // Graders are read-only, but not every CLI can enforce that fully. If the files changed while they
  // were grading, the grades describe work that no longer exists.
  const after = await collectWork(p.project, { base: opts.base ?? lock.base, maxDiffChars: cfg.maxDiffChars });
  if (after.fingerprint !== work.fingerprint) {
    integrity.push({ blocking: true, message: 'the project files changed while the graders were working (a grader or another program wrote to them). These grades may not match the current files: grade again.' });
  }
  for (const e of (await loadEvents(p)).filter((e) => ['unlock', 'rubric-replaced'].includes(e.type))) {
    integrity.push({ blocking: false, message: `the rubric or target was changed after grading began (${e.at}): ${e.message}` });
  }
  const d = decide({ graders: results, target: lock.target, minGraders: Number(opts.minGraders ?? cfg.minGraders), blockingSeverities: cfg.blockingSeverities, open, integrity });

  const round = {
    round: roundNo,
    at: nowIso(),
    target: lock.target,
    author,
    audit,
    verdict: d.verdict,
    reasons: d.reasons,
    lowest: d.lowest,
    highest: d.highest,
    spread: d.spread,
    openBlocking: open.filter((o) => cfg.blockingSeverities.includes(o.severity)).length,
    openTotal: open.length,
    fingerprint: work.fingerprint,
    gitHead: work.head || null,
    rubricHash: hash,
    claim,
    integrity,
    graders: results,
  };
  await writeJson(path.join(dir, 'result.json'), round);
  const md = roundMarkdown(round, { open, ledger, responses, rubric, cliCmd: CLI_CMD });
  await writeText(path.join(dir, 'report.md'), md);
  await appendLine(p.ledger, { type: 'round', at: round.at, round: roundNo, verdict: d.verdict, scores: Object.fromEntries(results.map((g) => [g.id, g.ok ? g.percent : null])), openBlocking: round.openBlocking });
  await writeOverall(p);
  return { round, open, reportPath: path.join(dir, 'report.md'), md };
}

export async function writeOverall(p) {
  const rounds = await S.listRounds(p);
  const ledger = objectionLedger(rounds, await waivers(p));
  const rubric = existsSync(p.rubric) ? normaliseRubric(await readJson(p.rubric)) : { dimensions: [] };
  const md = overallMarkdown({ rounds, ledger, events: await loadEvents(p), rubric, lock: await readJson(p.rubricLock, null), task: await S.loadTask(p) });
  await writeText(p.report, md);
  return md;
}

// ─────────────────────────── respond / waive / unlock ───────────────────────────

export async function respond(p, id, action, note) {
  const ACTIONS = ['fixed', 'dispute'];
  if (!ACTIONS.includes(action)) throw new Error(`action must be one of: ${ACTIONS.join(', ')}`);
  if (!note || note.trim().length < 15) throw new Error('give a real explanation (at least 15 characters): what changed, or why the objection is wrong, with evidence');
  const rounds = await S.listRounds(p);
  if (!rounds.length) throw new Error('nothing has been graded yet');
  const open = openObjections(objectionLedger(rounds, await waivers(p)));
  const target = open.find((o) => o.id === id);
  if (!target) throw new Error(`${id} is not an open objection. Open: ${open.map((o) => o.id).join(', ') || 'none'}`);
  const responses = await S.loadResponses(p);
  responses[id] = { action, note: note.trim(), afterRound: rounds.length, at: nowIso() };
  await writeJson(p.responses, responses);
  await appendLine(p.ledger, { type: 'respond', at: nowIso(), id, action, note: note.trim() });
  const remaining = open.filter((o) => responses[o.id]?.afterRound !== rounds.length).map((o) => o.id);
  return { remaining };
}

export async function waive(p, id, reason) {
  if (!reason || reason.trim().length < 10) throw new Error('a waiver needs a reason');
  const rounds = await S.listRounds(p);
  const open = openObjections(objectionLedger(rounds, await waivers(p)));
  if (!open.some((o) => o.id === id)) throw new Error(`${id} is not an open objection`);
  await appendLine(p.ledger, { type: 'waive', at: nowIso(), id, reason: reason.trim(), message: `${id} waived by the human: ${reason.trim()}` });
  await writeOverall(p);
}

export async function unlock(p, { reason, target }) {
  if (!reason || reason.trim().length < 10) throw new Error('unlock needs --reason "..." (it is shown in every later report)');
  const lock = await readJson(p.rubricLock, null);
  if (!lock) throw new Error('nothing is locked yet');
  const rubric = await loadRubric(p);
  const next = { ...lock, hash: rubricHash(rubric), relockedAt: nowIso() };
  const parts = [];
  if (lock.hash !== next.hash) parts.push('rubric edited');
  if (target != null && Number(target) !== lock.target) { parts.push(`target ${lock.target}% → ${Number(target)}%`); next.target = Number(target); }
  await writeJson(p.rubricLock, next);
  await appendLine(p.ledger, { type: 'unlock', at: nowIso(), message: `${parts.join(', ') || 'relocked'} — reason: ${reason.trim()}` });
  return parts;
}

// ─────────────────────────── status ───────────────────────────

export async function status(p) {
  const rounds = await S.listRounds(p);
  const ledger = objectionLedger(rounds, await waivers(p));
  return { rounds, open: openObjections(ledger), lock: await readJson(p.rubricLock, null), hasRubric: existsSync(p.rubric) };
}

// ─────────────────────────── autopilot loop ───────────────────────────

const AUTHOR_COMMANDS = {
  claude: (cwd) => ({ cmd: 'claude', args: ['-p', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Grep,Glob'], cwd }),
  codex: (cwd) => ({ cmd: 'codex', args: ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '--color', 'never', '-C', cwd, '-'], cwd }),
  gemini: (cwd) => ({ cmd: 'gemini', args: ['--approval-mode', 'yolo', '--skip-trust', '-p', 'Do the task described above.'], cwd }),
};

export async function autopilot(p, cfg, opts, log) {
  const authorName = (opts.author && opts.author !== 'auto') ? opts.author : null;
  if (!authorName || !AUTHOR_COMMANDS[authorName]) {
    throw new Error('loop needs --author claude|codex|gemini: the AI that fixes the work between rounds (it is excluded from grading).');
  }
  const maxRounds = Number(opts.maxRounds ?? cfg.maxRounds);
  const task = await S.loadTask(p);
  let last;
  for (let i = 0; i < maxRounds; i++) {
    const g = await gradeRound(p, cfg, { ...opts, author: authorName }, log);
    last = g;
    const r = g.round;
    log(`\nround ${r.round}: ${r.verdict} · lowest ${r.lowest ?? '—'}% · target ${r.target}% · open blocking ${r.openBlocking}`);
    if (r.verdict === 'PASS') { log('target reached.'); break; }
    if (r.verdict === 'INCONCLUSIVE') { log('stopping: not enough graders answered. Fix the graders (crossgrade doctor) and run again.'); break; }
    if (i === maxRounds - 1) { log(`stopping: reached maxRounds (${maxRounds}) without passing.`); break; }
    // Stall check: two rounds with identical work means the author is not making progress.
    const rounds = await S.listRounds(p);
    if (rounds.length >= 3 && rounds.slice(-3).every((x) => x.fingerprint && x.fingerprint === r.fingerprint)) {
      log('stopping: the work has not changed for three rounds.');
      break;
    }
    log(`\nhanding the report to the author (${authorName}) to fix or dispute each objection…`);
    const a = AUTHOR_COMMANDS[authorName](p.project);
    const prompt = authorFixPrompt({ task, reportMd: g.md, cliCmd: CLI_CMD, round: r.round });
    const res = await run(a.cmd, a.args, { cwd: a.cwd, input: prompt, env: childEnv(), timeoutMs: Number(opts.authorTimeoutMinutes ?? 45) * 60_000 });
    await writeText(path.join(S.roundDir(p, r.round), `raw-author-${authorName}.txt`), res.stdout + '\n' + res.stderr);
    if (res.code !== 0) log(`  author exited with code ${res.code}${res.timedOut ? ' (timed out)' : ''}; grading anyway`);
    const after = await status(p);
    const resp = await S.loadResponses(p);
    const unanswered = after.open.filter((o) => resp[o.id]?.afterRound !== r.round);
    if (unanswered.length) log(`  author left ${unanswered.length} objection(s) without a response: ${unanswered.map((o) => o.id).join(', ')}`);
  }
  return last;
}
