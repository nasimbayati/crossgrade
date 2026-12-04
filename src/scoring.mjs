// Pure functions: turn a grader's raw JSON into a trustworthy score, track objections across rounds,
// and decide PASS / NOT YET. No I/O here, so it is all unit-tested.

export const SEVERITIES = ['critical', 'high', 'medium', 'low'];

/** Make the rubric sum to exactly 100 points and give every dimension a stable id. */
export function normaliseRubric(r) {
  if (!r || !Array.isArray(r.dimensions) || r.dimensions.length === 0) {
    throw new Error('rubric has no dimensions');
  }
  const dims = r.dimensions.map((d, i) => ({
    id: `d${i + 1}`,
    name: String(d.name || `Dimension ${i + 1}`),
    points: Math.max(0, Number(d.points) || 0),
    full_marks: String(d.full_marks || ''),
    deductions: Array.isArray(d.deductions) ? d.deductions.map(String) : [],
    how_to_verify: String(d.how_to_verify || ''),
  }));
  let total = dims.reduce((s, d) => s + d.points, 0);
  if (total <= 0) dims.forEach((d) => (d.points = 1)), (total = dims.length);
  if (total !== 100) {
    // Rescale to 100, then give the rounding remainder to the heaviest dimension.
    dims.forEach((d) => (d.points = Math.round((d.points / total) * 100)));
    const diff = 100 - dims.reduce((s, d) => s + d.points, 0);
    const heaviest = dims.reduce((a, b) => (b.points > a.points ? b : a));
    heaviest.points += diff;
  }
  const caps = (Array.isArray(r.caps) ? r.caps : [])
    .map((c) => ({ condition: String(c.condition || ''), max_percent: Math.min(100, Math.max(0, Number(c.max_percent) || 0)) }))
    .filter((c) => c.condition);
  return { title: String(r.title || 'Rubric'), scope: String(r.scope || ''), dimensions: dims, caps };
}

/**
 * Score one grader's answer against the locked rubric. We never trust the grader's arithmetic:
 * each dimension is clamped to its max, the total is recomputed, caps are applied by us.
 */
export function scoreGrade(rubric, parsed, { graderId, round }) {
  const warnings = [];
  const byId = new Map();
  for (const d of parsed?.dimensions || []) {
    if (d && d.id != null) byId.set(String(d.id).trim().toLowerCase(), d);
  }
  let missing = 0;
  const dimensions = rubric.dimensions.map((rd) => {
    const g = byId.get(rd.id) || (parsed?.dimensions || []).find((x) => String(x?.name || '').toLowerCase() === rd.name.toLowerCase());
    if (!g) {
      missing++;
      return { id: rd.id, name: rd.name, max: rd.points, score: 0, evidence: '(grader did not score this dimension)', deductions: '' };
    }
    let score = Number(g.score);
    if (!Number.isFinite(score)) { score = 0; warnings.push(`${rd.id}: non-numeric score, counted as 0`); }
    if (score > rd.points) { warnings.push(`${rd.id}: score ${score} above max ${rd.points}, clamped`); score = rd.points; }
    if (score < 0) { warnings.push(`${rd.id}: negative score clamped to 0`); score = 0; }
    return { id: rd.id, name: rd.name, max: rd.points, score, evidence: String(g.evidence || ''), deductions: String(g.deductions || '') };
  });
  if (missing) warnings.push(`grader left ${missing} of ${rubric.dimensions.length} dimension(s) unscored (counted as 0)`);

  const max = rubric.dimensions.reduce((s, d) => s + d.points, 0);
  const raw = dimensions.reduce((s, d) => s + d.score, 0);
  let percent = max ? (raw / max) * 100 : 0;

  const capsTriggered = (parsed?.caps_triggered || [])
    .map((c) => ({ condition: String(c.condition || ''), max_percent: Number(c.max_percent), evidence: String(c.evidence || '') }))
    .filter((c) => c.condition && Number.isFinite(c.max_percent));
  for (const c of capsTriggered) percent = Math.min(percent, c.max_percent);

  const objections = (parsed?.objections || []).map((o, i) => ({
    id: `R${round}-${graderId}-${i + 1}`,
    grader: graderId,
    round,
    severity: SEVERITIES.includes(String(o?.severity).toLowerCase()) ? String(o.severity).toLowerCase() : 'medium',
    dimension: String(o?.dimension || ''),
    title: String(o?.title || '(untitled)').slice(0, 300),
    detail: String(o?.detail || '').slice(0, 4000),
    evidence: String(o?.evidence || '').slice(0, 2000),
    suggested_fix: String(o?.suggested_fix || '').slice(0, 2000),
  }));

  const rulings = (parsed?.previous_objections || [])
    .filter((p) => p && p.id)
    .map((p) => ({
      id: String(p.id).trim(),
      status: ['resolved', 'still_open', 'withdrawn'].includes(p.status) ? p.status : 'still_open',
      note: String(p.note || ''),
    }));

  return {
    ok: missing < rubric.dimensions.length, // a grade with no dimension scored at all is not a grade
    dimensions,
    raw,
    max,
    percent: Math.round(percent * 10) / 10,
    capsTriggered,
    objections,
    rulings,
    verification: Array.isArray(parsed?.verification) ? parsed.verification.map(String) : [],
    summary: String(parsed?.summary || ''),
    warnings,
  };
}

/**
 * Rebuild the objection ledger from all rounds. Only the grader who raised an objection can close
 * it (resolved / withdrawn), and only in a later round. Human waivers close it too, visibly.
 */
export function objectionLedger(rounds, waivers = {}) {
  const all = new Map();
  for (const r of rounds) {
    for (const g of r.graders || []) {
      if (!g.ok) continue;
      for (const o of g.objections || []) all.set(o.id, { ...o, status: 'open', history: [] });
    }
  }
  for (const r of rounds) {
    for (const g of r.graders || []) {
      if (!g.ok) continue;
      for (const ru of g.rulings || []) {
        const o = all.get(ru.id);
        if (!o) continue;
        if (o.grader !== g.id) continue; // a grader cannot close someone else's objection
        if (ru.id && r.round <= o.round) continue;
        o.history.push({ round: r.round, status: ru.status, note: ru.note });
        o.status = ru.status === 'still_open' ? 'open' : ru.status;
        o.closedRound = ru.status === 'still_open' ? undefined : r.round;
      }
    }
  }
  for (const [id, w] of Object.entries(waivers)) {
    const o = all.get(id);
    if (o && o.status === 'open') { o.status = 'waived'; o.waiver = w; }
  }
  return [...all.values()];
}

export function openObjections(ledger) {
  const order = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));
  return ledger.filter((o) => o.status === 'open').sort((a, b) => order[a.severity] - order[b.severity] || a.id.localeCompare(b.id));
}

/** The pass rule. Every condition is reported, so the human sees exactly why it did or did not pass. */
export function decide({ graders, target, minGraders, blockingSeverities, open, integrity }) {
  const valid = graders.filter((g) => g.ok);
  const reasons = [];
  if (valid.length < minGraders) {
    reasons.push(`only ${valid.length} grader(s) returned a valid grade; at least ${minGraders} required`);
  }
  const low = valid.filter((g) => g.percent < target);
  for (const g of low) reasons.push(`${g.id} scored ${g.percent}%, below the target ${target}%`);
  const blocking = open.filter((o) => blockingSeverities.includes(o.severity));
  if (blocking.length) reasons.push(`${blocking.length} open ${blockingSeverities.join('/')} objection(s) remain`);
  for (const f of integrity.filter((f) => f.blocking)) reasons.push(`integrity: ${f.message}`);

  let verdict;
  if (valid.length < minGraders) verdict = 'INCONCLUSIVE';
  else if (reasons.length) verdict = 'NOT_YET';
  else verdict = 'PASS';
  const scores = valid.map((g) => g.percent);
  return {
    verdict,
    reasons,
    lowest: scores.length ? Math.min(...scores) : null,
    highest: scores.length ? Math.max(...scores) : null,
    spread: scores.length > 1 ? Math.round((Math.max(...scores) - Math.min(...scores)) * 10) / 10 : 0,
  };
}

/** Checks that catch the usual ways a loop drifts into self-deception. */
export function integrityChecks({ prev, current, responses, previousOpen }) {
  const flags = [];
  if (prev && prev.fingerprint && current.fingerprint && prev.fingerprint === current.fingerprint) {
    const claimedFixed = previousOpen.filter((o) => responses[o.id]?.action === 'fixed' && responses[o.id]?.afterRound === prev.round);
    if (claimedFixed.length) {
      flags.push({
        blocking: false,
        message: `the author marked ${claimedFixed.length} objection(s) "fixed" (${claimedFixed.map((o) => o.id).join(', ')}) but no file changed since round ${prev.round}`,
      });
    }
    for (const g of current.graders.filter((x) => x.ok)) {
      const before = prev.graders.find((x) => x.id === g.id && x.ok);
      if (before && g.percent - before.percent >= 3) {
        flags.push({ blocking: false, message: `${g.id} raised its score from ${before.percent}% to ${g.percent}% although the work did not change (grader noise or persuasion by the author's responses)` });
      }
    }
  }
  const valid = current.graders.filter((g) => g.ok);
  if (valid.length > 1) {
    const s = valid.map((g) => g.percent);
    const spread = Math.max(...s) - Math.min(...s);
    if (spread >= 15) flags.push({ blocking: false, message: `graders disagree by ${Math.round(spread)} points; read both reports before trusting either` });
  }
  return flags;
}
