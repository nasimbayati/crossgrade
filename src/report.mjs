// Markdown reports: one per round, plus .crossgrade/REPORT.md that always shows the whole story.
import { renderRubric } from './prompts.mjs';

const VERDICT_TEXT = {
  PASS: 'PASS — every grader is at or above the target and no blocking objection is open',
  NOT_YET: 'NOT YET — the work does not meet the bar',
  INCONCLUSIVE: 'INCONCLUSIVE — not enough graders returned a valid grade to decide',
};

export function rubricMarkdown(rubric, meta = {}) {
  const L = [`# Rubric: ${rubric.title}`, ''];
  if (meta.lockedAt) L.push(`Locked at round 1 (${meta.lockedAt}). sha256 \`${meta.hash?.slice(0, 16)}\``, '');
  if (meta.authors) L.push(`Written by: ${meta.authors.join(', ')}${meta.mergedBy ? ` · merged by ${meta.mergedBy}` : ''}`, '');
  L.push(`**Scope:** ${rubric.scope}`, '');
  L.push('| id | dimension | points |', '|---|---|---|');
  for (const d of rubric.dimensions) L.push(`| ${d.id} | ${d.name} | ${d.points} |`);
  L.push('');
  for (const d of rubric.dimensions) {
    L.push(`## ${d.id} · ${d.name} (${d.points} pts)`, '', `**Full marks:** ${d.full_marks}`, '');
    if (d.deductions.length) L.push('**Deductions:**', ...d.deductions.map((x) => `- ${x}`), '');
    if (d.how_to_verify) L.push(`**How to verify:** ${d.how_to_verify}`, '');
  }
  if (rubric.caps.length) {
    L.push('## Caps (hard ceilings on the total)', '');
    for (const c of rubric.caps) L.push(`- If ${c.condition} → at most **${c.max_percent}%**`);
    L.push('');
  }
  return L.join('\n');
}

function objectionBlock(o, response) {
  const L = [`### ${o.id} · [${o.severity.toUpperCase()}] ${o.title}`];
  L.push(`*raised by ${o.grader} in round ${o.round}${o.dimension ? ` · ${o.dimension}` : ''}*`, '');
  if (o.detail) L.push(o.detail, '');
  if (o.evidence) L.push(`**Evidence:** ${o.evidence}`, '');
  if (o.suggested_fix) L.push(`**Suggested fix:** ${o.suggested_fix}`, '');
  for (const h of o.history || []) L.push(`- round ${h.round}: ${h.status} — ${h.note}`);
  if (response) L.push(`- author response (after round ${response.afterRound}): **${response.action}** — ${response.note}`);
  return L.join('\n');
}

export function roundMarkdown(round, { open, ledger, responses, rubric, cliCmd }) {
  const L = [];
  L.push(`# crossgrade · round ${round.round} · ${round.verdict}`, '');
  L.push(`**${VERDICT_TEXT[round.verdict]}.**`, '');
  if (round.audit) L.push('_Audit round: graders were asked to list every finding at once, not only the most important._', '');
  L.push(`Target: **${round.target}%** · lowest grader: **${round.lowest ?? '—'}%** · graders: ${round.graders.map((g) => g.id).join(', ')} · ${round.at}`, '');
  if (round.reasons.length) {
    L.push('Why it did not pass:', ...round.reasons.map((r) => `- ${r}`), '');
  }
  if (round.integrity.length) {
    L.push('## ⚠ Integrity flags', ...round.integrity.map((f) => `- ${f.message}`), '');
  }

  L.push('## Scores', '');
  const ok = round.graders.filter((g) => g.ok);
  if (ok.length) {
    L.push(`| dimension | max | ${ok.map((g) => g.id).join(' | ')} |`, `|---|---|${ok.map(() => '---').join('|')}|`);
    for (const d of rubric.dimensions) {
      L.push(`| ${d.id} ${d.name} | ${d.points} | ${ok.map((g) => g.dimensions.find((x) => x.id === d.id)?.score ?? '—').join(' | ')} |`);
    }
    L.push(`| **total** | 100 | ${ok.map((g) => `**${g.percent}%**${g.capsTriggered.length ? ' (capped)' : ''}`).join(' | ')} |`, '');
  }
  for (const g of round.graders.filter((x) => !x.ok)) L.push(`- **${g.id} failed:** ${g.error}`);
  L.push('');

  for (const g of ok) {
    L.push(`## ${g.id} — ${g.percent}%  (${Math.round((g.ms || 0) / 1000)}s)`, '');
    if (g.summary) L.push(`> ${g.summary}`, '');
    for (const c of g.capsTriggered) L.push(`- **Cap applied:** ${c.condition} → ≤${c.max_percent}%. ${c.evidence}`);
    for (const d of g.dimensions) L.push(`- **${d.id} ${d.score}/${d.max}** — ${d.evidence}${d.deductions && d.deductions !== 'none' ? ` *Deductions:* ${d.deductions}` : ''}`);
    if (g.verification.length) L.push('', '<details><summary>What this grader verified</summary>', '', ...g.verification.map((v) => `- ${v}`), '', '</details>');
    if (g.warnings.length) L.push('', ...g.warnings.map((w) => `- *note:* ${w}`));
    L.push('');
  }

  const closedNow = ledger.filter((o) => o.closedRound === round.round);
  if (closedNow.length) {
    L.push(`## Closed this round (${closedNow.length})`, '');
    for (const o of closedNow) L.push(`- ${o.id} **${o.status}** — ${o.title}`);
    L.push('');
  }

  L.push(`## Open objections (${open.length})`, '');
  if (!open.length) L.push('None.', '');
  for (const o of open) L.push(objectionBlock(o, responses[o.id]?.afterRound === round.round ? responses[o.id] : null), '');

  if (round.verdict !== 'PASS' && open.length) {
    L.push('## Next step for the author', '');
    L.push('For each open objection: fix it, or dispute it with evidence. Then grade again.', '');
    L.push('```', `${cliCmd} respond <id> fixed "<what changed, which files>"`, `${cliCmd} respond <id> dispute "<why it is wrong, with evidence>"`, `${cliCmd} grade`, '```', '');
  }
  return L.join('\n');
}

export function overallMarkdown({ rounds, ledger, events, rubric, lock, task }) {
  const L = ['# crossgrade report', ''];
  const last = rounds[rounds.length - 1];
  if (!last) {
    L.push('No grading rounds yet.');
    return L.join('\n');
  }
  L.push(`**Status: ${last.verdict}** after ${rounds.length} round(s). Target ${last.target}%. ${VERDICT_TEXT[last.verdict]}.`, '');
  if (task) L.push('<details><summary>Task</summary>', '', task, '', '</details>', '');

  const ids = [...new Set(rounds.flatMap((r) => r.graders.map((g) => g.id)))];
  L.push('## Score history', '', `| round | ${ids.join(' | ')} | open blocking | verdict |`, `|---|${ids.map(() => '---').join('|')}|---|---|`);
  for (const r of rounds) {
    const cells = ids.map((id) => { const g = r.graders.find((x) => x.id === id); return !g ? '—' : g.ok ? `${g.percent}%` : 'failed'; });
    L.push(`| ${r.round} | ${cells.join(' | ')} | ${r.openBlocking} | ${r.verdict} |`);
  }
  L.push('');

  const flags = rounds.flatMap((r) => r.integrity.map((f) => `round ${r.round}: ${f.message}`));
  const ev = events.filter((e) => ['unlock', 'rubric-replaced', 'waive', 'target-changed'].includes(e.type));
  if (flags.length || ev.length) {
    L.push('## ⚠ Integrity record', '');
    for (const e of ev) L.push(`- ${e.at} **${e.type}**: ${e.message}`);
    for (const f of flags) L.push(`- ${f}`);
    L.push('');
  }

  const counts = {};
  for (const o of ledger) counts[o.status] = (counts[o.status] || 0) + 1;
  L.push('## Objections', '', `Total raised: ${ledger.length} · ${Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(' · ')}`, '');
  const open = ledger.filter((o) => o.status === 'open');
  if (open.length) {
    L.push('### Still open', '');
    for (const o of open) L.push(`- **${o.id}** [${o.severity}] ${o.title}`);
    L.push('');
  }
  const withdrawn = ledger.filter((o) => o.status === 'withdrawn' || o.status === 'waived');
  if (withdrawn.length) {
    L.push('### Withdrawn or waived (read these — this is where a loop can go wrong)', '');
    for (const o of withdrawn) {
      const why = o.status === 'waived' ? `waived by the human: ${o.waiver.reason}` : (o.history.at(-1)?.note || '');
      L.push(`- **${o.id}** [${o.severity}] ${o.title} — ${why}`);
    }
    L.push('');
  }
  L.push(`Rubric locked ${lock?.lockedAt || '(not yet)'} · ${rubric.dimensions.length} dimensions · see rubric.md`, '');
  L.push(`Latest round report: rounds/round-${String(last.round).padStart(3, '0')}/report.md`, '');
  return L.join('\n');
}

export { renderRubric };
