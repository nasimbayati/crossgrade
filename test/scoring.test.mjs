import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseRubric, scoreGrade, objectionLedger, openObjections, decide, integrityChecks } from '../src/scoring.mjs';
import { extractJson } from '../src/util.mjs';
import { isDailyQuota, nextPacificMidnight } from '../src/quota.mjs';

const rubric = normaliseRubric({
  title: 'T', scope: 's',
  dimensions: [{ name: 'A', points: 70 }, { name: 'B', points: 30 }],
  caps: [{ condition: 'broken', max_percent: 50 }],
});

test('rubric is rescaled to exactly 100 points with stable ids', () => {
  const r = normaliseRubric({ dimensions: [{ name: 'x', points: 3 }, { name: 'y', points: 3 }, { name: 'z', points: 3 }] });
  assert.equal(r.dimensions.reduce((s, d) => s + d.points, 0), 100);
  assert.deepEqual(r.dimensions.map((d) => d.id), ['d1', 'd2', 'd3']);
  assert.throws(() => normaliseRubric({ dimensions: [] }));
});

test('grader arithmetic is not trusted: scores clamped, total recomputed', () => {
  const g = scoreGrade(rubric, { dimensions: [{ id: 'd1', score: 500 }, { id: 'd2', score: -4 }], total: 100 }, { graderId: 'x', round: 1 });
  assert.equal(g.raw, 70);
  assert.equal(g.percent, 70);
  assert.ok(g.warnings.some((w) => w.includes('clamped')));
});

test('missing dimensions count as zero; no dimensions at all is not a grade', () => {
  const g = scoreGrade(rubric, { dimensions: [{ id: 'd1', score: 70 }] }, { graderId: 'x', round: 1 });
  assert.equal(g.percent, 70);
  assert.ok(g.ok);
  assert.equal(scoreGrade(rubric, { dimensions: [] }, { graderId: 'x', round: 1 }).ok, false);
});

test('caps lower the total', () => {
  const g = scoreGrade(rubric, { dimensions: [{ id: 'd1', score: 70 }, { id: 'd2', score: 30 }], caps_triggered: [{ condition: 'broken', max_percent: 50 }] }, { graderId: 'x', round: 1 });
  assert.equal(g.percent, 50);
});

function round(n, graders) { return { round: n, graders }; }

test('only the grader who raised an objection can close it, and only in a later round', () => {
  const r1 = round(1, [
    { id: 'a', ok: true, objections: [{ id: 'R1-a-1', grader: 'a', round: 1, severity: 'high', title: 't' }], rulings: [] },
    { id: 'b', ok: true, objections: [], rulings: [{ id: 'R1-a-1', status: 'resolved', note: 'same round' }] },
  ]);
  const r2 = round(2, [
    { id: 'b', ok: true, objections: [], rulings: [{ id: 'R1-a-1', status: 'resolved', note: 'not mine' }] },
  ]);
  assert.equal(openObjections(objectionLedger([r1, r2])).length, 1);
  const r3 = round(3, [{ id: 'a', ok: true, objections: [], rulings: [{ id: 'R1-a-1', status: 'resolved', note: 'checked' }] }]);
  const led = objectionLedger([r1, r2, r3]);
  assert.equal(openObjections(led).length, 0);
  assert.equal(led[0].closedRound, 3);
});

test('human waiver closes an objection visibly', () => {
  const r1 = round(1, [{ id: 'a', ok: true, objections: [{ id: 'R1-a-1', grader: 'a', round: 1, severity: 'high', title: 't' }], rulings: [] }]);
  const led = objectionLedger([r1], { 'R1-a-1': { reason: 'out of scope' } });
  assert.equal(led[0].status, 'waived');
});

test('PASS needs every grader at target, enough graders, and no blocking objection', () => {
  const base = { target: 90, minGraders: 2, blockingSeverities: ['critical', 'high', 'medium'], integrity: [] };
  const g = (id, percent) => ({ id, ok: true, percent });
  assert.equal(decide({ ...base, graders: [g('a', 95), g('b', 92)], open: [] }).verdict, 'PASS');
  assert.equal(decide({ ...base, graders: [g('a', 95), g('b', 89)], open: [] }).verdict, 'NOT_YET');
  assert.equal(decide({ ...base, graders: [g('a', 95), g('b', 95)], open: [{ severity: 'medium' }] }).verdict, 'NOT_YET');
  assert.equal(decide({ ...base, graders: [g('a', 95), g('b', 95)], open: [{ severity: 'low' }] }).verdict, 'PASS');
  assert.equal(decide({ ...base, graders: [g('a', 99), { id: 'b', ok: false }], open: [] }).verdict, 'INCONCLUSIVE');
});

test('integrity: "fixed" with no file change is flagged; so is a score jump on unchanged work', () => {
  const prev = { round: 1, fingerprint: 'same', graders: [{ id: 'a', ok: true, percent: 80 }] };
  const current = { round: 2, fingerprint: 'same', graders: [{ id: 'a', ok: true, percent: 90 }] };
  const flags = integrityChecks({ prev, current, responses: { 'R1-a-1': { action: 'fixed', afterRound: 1 } }, previousOpen: [{ id: 'R1-a-1' }] });
  assert.equal(flags.length, 2);
});

test('JSON is extracted from prose and code fences', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a":1}\n```\nbye'), { a: 1 });
  assert.deepEqual(extractJson('result: {"a":{"b":"}"}} trailing'), { a: { b: '}' } });
  assert.equal(extractJson('no json here'), null);
});

test('only a daily quota means "skip for the day"; busy servers and per-minute limits do not', () => {
  assert.equal(isDailyQuota('You have exhausted your daily quota on this model.'), true);
  assert.equal(isDailyQuota('You exceeded your current quota, please check your plan and billing details.'), true);
  assert.equal(isDailyQuota('Quota exceeded for metric GenerateRequestsPerMinutePerProject'), false);
  assert.equal(isDailyQuota('This model is currently experiencing high demand. UNAVAILABLE'), false);
  assert.equal(isDailyQuota('gemini timed out after 181s'), false);
});

test('quota skip lasts until the next midnight Pacific time', () => {
  // 15:00 UTC on 3 Dec 2026 = 07:00 PST, so the reset is 08:00 UTC on 4 Dec (+1 minute margin).
  assert.equal(nextPacificMidnight(new Date('2026-12-03T15:00:00Z')).toISOString(), '2026-12-04T08:01:00.000Z');
  // 07:30 UTC on 4 Dec = 23:30 PST on 3 Dec: reset in 30 minutes, not a day later.
  assert.equal(nextPacificMidnight(new Date('2026-12-04T07:30:00Z')).toISOString(), '2026-12-04T08:01:00.000Z');
});

test('daily quota reset lands on Pacific midnight on clock-change days too', () => {
  // 1 Nov 2026, 00:30 PDT: the day is 25 hours long; the next midnight is 00:00 PST on 2 Nov = 08:00 UTC.
  assert.equal(nextPacificMidnight(new Date('2026-11-01T07:30:00Z')).toISOString(), '2026-11-02T08:01:00.000Z');
  // 8 Mar 2026, 00:30 PST: the day is 23 hours long; the next midnight is 00:00 PDT on 9 Mar = 07:00 UTC.
  assert.equal(nextPacificMidnight(new Date('2026-03-08T08:30:00Z')).toISOString(), '2026-03-09T07:01:00.000Z');
});
