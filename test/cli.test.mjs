// End-to-end: a real git repo, the real CLI, two fake graders. Exercises the full loop and the guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'crossgrade.mjs');
const FAKE = path.join(HERE, 'fake-grader.mjs');

function cli(dir, args, env = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--dir', dir], {
    encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120000,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function git(dir, ...args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

async function project(mode = 'strict') {
  const dir = await mkdtemp(path.join(tmpdir(), 'crossgrade-test-'));
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  await writeFile(path.join(dir, 'main.js'), 'console.log("hello")\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'init');
  const grader = (id) => ({ id, type: 'command', family: id, command: process.execPath, args: [FAKE], env: { FAKE_ID: id, FAKE_MODE: mode } });
  await writeFile(path.join(dir, 'cfg.json'), '');
  const cfgDir = path.join(dir, '.crossgrade');
  spawnSync(process.execPath, [CLI, 'init', '--dir', dir], { encoding: 'utf8' });
  const cfg = JSON.parse(await readFile(path.join(cfgDir, 'config.json'), 'utf8'));
  cfg.graders = [grader('g1'), grader('g2')];
  cfg.author = 'claude';
  await writeFile(path.join(cfgDir, 'config.json'), JSON.stringify(cfg, null, 2));
  await rm(path.join(dir, 'cfg.json'));
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'config');
  return dir;
}

test('full loop: rubric → not yet → fake "fixed" is caught → real fix → PASS', async () => {
  const dir = await project();

  let r = cli(dir, ['rubric', '--task', 'Make main.js print the right thing']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /merged by g1/);
  const rubric = JSON.parse(await readFile(path.join(dir, '.crossgrade', 'rubric.json'), 'utf8'));
  assert.equal(rubric.dimensions.reduce((s, d) => s + d.points, 0), 100);

  r = cli(dir, ['grade', '--target', '95']);
  assert.equal(r.code, 3, r.err + r.out); // NOT_YET
  assert.match(r.out, /85%/);
  assert.match(r.out, /R1-g1-1/);

  // The graders must never be told the target.
  const prompt = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-001', 'prompt-g1.md'), 'utf8');
  assert.doesNotMatch(prompt, /target/i);

  // Respond is validated.
  assert.equal(cli(dir, ['respond', 'R1-g1-1', 'fixed', 'short']).code, 1);
  assert.equal(cli(dir, ['respond', 'R9-zz-1', 'fixed', 'a long enough explanation']).code, 1);

  // Claim "fixed" without touching any file.
  cli(dir, ['respond', 'R1-g1-1', 'fixed', 'I fixed the bug in main.js, trust me']);
  cli(dir, ['respond', 'R1-g2-1', 'fixed', 'I fixed the bug in main.js, trust me']);
  r = cli(dir, ['grade']);
  assert.equal(r.code, 3);
  assert.match(r.out, /no file changed/);

  // Lowering the target mid-loop is refused.
  r = cli(dir, ['grade', '--target', '80']);
  assert.equal(r.code, 1);
  assert.match(r.err, /lower than the locked target/);

  // Real fix.
  await writeFile(path.join(dir, 'main.js'), 'console.log("hello") // fixed-marker\n');
  cli(dir, ['respond', 'R1-g1-1', 'fixed', 'changed main.js line 1 (fixed-marker)']);
  cli(dir, ['respond', 'R1-g2-1', 'fixed', 'changed main.js line 1 (fixed-marker)']);
  r = cli(dir, ['grade']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /PASS/);

  const report = await readFile(path.join(dir, '.crossgrade', 'REPORT.md'), 'utf8');
  assert.match(report, /Score history/);
  assert.match(report, /\| 3 \| 100% \| 100% \| 0 \| PASS \|/);

  r = cli(dir, ['status']);
  assert.match(r.out, /round 3: PASS/);
});

test('editing the locked rubric is refused until a recorded unlock', async () => {
  const dir = await project();
  cli(dir, ['rubric', '--task', 't']);
  cli(dir, ['grade', '--target', '90']);
  const f = path.join(dir, '.crossgrade', 'rubric.json');
  const rub = JSON.parse(await readFile(f, 'utf8'));
  rub.dimensions[0].points = 10; rub.dimensions[1].points = 90;
  await writeFile(f, JSON.stringify(rub));
  let r = cli(dir, ['grade']);
  assert.equal(r.code, 1);
  assert.match(r.err, /changed after grading started/);
  r = cli(dir, ['unlock', '--reason', 'the human asked for more weight on tests']);
  assert.equal(r.code, 0);
  r = cli(dir, ['grade']);
  assert.notEqual(r.code, 1);
  assert.match(r.out, /Integrity flags/);
  const report = await readFile(path.join(dir, '.crossgrade', 'REPORT.md'), 'utf8');
  assert.match(report, /unlock/);
});

test('same-family grader is skipped; garbage answers make the round inconclusive', async () => {
  const dir = await project('garbage');
  cli(dir, ['rubric', '--task', 't']);
  const r = cli(dir, ['grade', '--target', '90']);
  assert.equal(r.code, 4, r.out + r.err);
  assert.match(r.out, /INCONCLUSIVE/);

  const r2 = cli(dir, ['grade', '--author', 'g1']);
  assert.match(r2.err, /skip g1: same family/);
});

test('scores above the max are clamped and a single grader cannot pass alone', async () => {
  const dir = await project('overscore');
  cli(dir, ['rubric', '--task', 't']);
  const r = cli(dir, ['grade', '--target', '50', '--graders', 'g1', '--json']);
  const round = JSON.parse(r.out);
  assert.equal(round.graders[0].percent, 85);
  assert.equal(round.verdict, 'INCONCLUSIVE');
});

async function setGraders(dir, edit) {
  const cfgPath = path.join(dir, '.crossgrade', 'config.json');
  const cfg = JSON.parse(await readFile(cfgPath, 'utf8'));
  edit(cfg.graders);
  await writeFile(cfgPath, JSON.stringify(cfg));
}

test('opencode grader output is parsed; --graders accepts spaces (PowerShell); capsScope reaches the prompt', async () => {
  const dir = await project();
  await setGraders(dir, (gs) => {
    gs[0].type = 'opencode';
    gs[0].env = undefined;
    gs[0].capsScope = 'code';
    gs[1].env.FAKE_OPENCODE = ''; // g2 stays a plain command grader
  });
  // The opencode adapter passes its env through childEnv, so set the fake's switches globally.
  const env = { FAKE_ID: 'g1', FAKE_MODE: 'strict', FAKE_OPENCODE: '1' };
  cli(dir, ['rubric', '--task', 't'], env);
  const r = cli(dir, ['grade', '--target', '95', '--graders', 'g1 g2', '--json'], env);
  const round = JSON.parse(r.out);
  assert.deepEqual(round.graders.map((g) => [g.id, g.ok, g.percent]), [['g1', true, 85], ['g2', true, 85]]);
  const p1 = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-001', 'prompt-g1.md'), 'utf8');
  const p2 = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-001', 'prompt-g2.md'), 'utf8');
  assert.match(p1, /documentation[\s\S]*never triggers a cap/);
  assert.doesNotMatch(p2, /never triggers a cap/);
});

test('a grader that writes to the project while grading blocks the PASS', async () => {
  const dir = await project('perfect');
  await setGraders(dir, (gs) => { gs[1].env.FAKE_WRITE = '1'; });
  cli(dir, ['rubric', '--task', 't']);
  const r = cli(dir, ['grade', '--target', '95']);
  assert.equal(r.code, 3, r.out + r.err);
  assert.match(r.out, /changed while the graders were working/);
});

test('a grader out of daily quota is skipped in later rounds without being called', async () => {
  const dir = await project();
  const home = path.join(dir, '.home');
  const calls = path.join(dir, '.calls');
  await setGraders(dir, (gs) => {
    gs[0].type = 'opencode';
    gs[0].fallbackModels = ['other-model'];
  });
  cli(dir, ['rubric', '--task', 't'], { CROSSGRADE_HOME: home, FAKE_ID: 'g1', FAKE_OPENCODE: '1' });
  const env = { CROSSGRADE_HOME: home, FAKE_ID: 'g1', FAKE_QUOTA: '1', FAKE_CALLS: calls };
  await setGraders(dir, (gs) => { gs[1].env.FAKE_QUOTA = ''; gs[1].env.FAKE_CALLS = ''; });

  let r = cli(dir, ['grade', '--target', '95'], env);
  assert.equal(r.code, 4, r.out + r.err); // only one valid grader → inconclusive
  assert.match(r.err, /skipping g1 until/);
  assert.equal((await readFile(calls, 'utf8')).trim().split('\n').length, 2); // main model + fallback

  r = cli(dir, ['grade'], env);
  assert.match(r.err, /g1: skipped: out of daily quota until/);
  assert.equal((await readFile(calls, 'utf8')).trim().split('\n').length, 2); // not called again

  r = cli(dir, ['quota'], env);
  assert.match(r.out, /g1 +skipped until/);
  cli(dir, ['quota', '--clear'], env);
  assert.match(cli(dir, ['quota'], env).out, /No grader is being skipped/);
});

test('a grader that failed a round still sees the author answers given before it', async () => {
  const dir = await project();
  const modeFile = path.join(dir, '.crossgrade', 'g2-mode.txt');
  const cfgPath = path.join(dir, '.crossgrade', 'config.json');
  const cfg = JSON.parse(await readFile(cfgPath, 'utf8'));
  cfg.graders[1].env.FAKE_MODE_FILE = modeFile;
  await writeFile(cfgPath, JSON.stringify(cfg));
  cli(dir, ['rubric', '--task', 't']);
  assert.equal(cli(dir, ['grade', '--target', '95']).code, 3);

  await writeFile(path.join(dir, 'main.js'), 'console.log("hello") // fixed-marker\n');
  cli(dir, ['respond', 'R1-g1-1', 'fixed', 'changed main.js line 1 (fixed-marker)']);
  cli(dir, ['respond', 'R1-g2-1', 'fixed', 'changed main.js line 1 (fixed-marker)']);

  await writeFile(modeFile, 'fail');           // g2 breaks in round 2 (quota, crash…)
  assert.equal(cli(dir, ['grade']).code, 4);   // INCONCLUSIVE, not PASS on one grader

  await writeFile(modeFile, 'strict');         // g2 is back in round 3
  const r = cli(dir, ['grade']);
  const p3 = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-003', 'prompt-g2.md'), 'utf8');
  assert.match(p3, /author response: FIXED/);
  assert.equal(r.code, 0, r.out);
});

test('the per-user ~/.crossgrade quota folder is never mistaken for a project', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'crossgrade-home-'));
  const userDir = path.join(home, '.crossgrade');
  const proj = path.join(home, 'proj');
  await mkdir(userDir, { recursive: true });
  await mkdir(proj);
  await writeFile(path.join(userDir, 'quota.json'), '{}');
  const r = spawnSync(process.execPath, [CLI, 'doctor'], {
    cwd: proj, encoding: 'utf8', env: { ...process.env, CROSSGRADE_HOME: userDir }, timeout: 60000,
  });
  assert.equal(r.stdout.split(/\r?\n/)[0], `project: ${proj}`, r.stdout);
  await rm(home, { recursive: true, force: true });
});

test('a fix that is committed counts as a change (not "no file changed")', async () => {
  const dir = await project();
  cli(dir, ['rubric', '--task', 'Make main.js print the right thing']);
  let r = cli(dir, ['grade', '--target', '95']);
  assert.equal(r.code, 3, r.err + r.out);
  await writeFile(path.join(dir, 'main.js'), 'console.log("hello") // fixed-marker\n');
  git(dir, 'commit', '-qam', 'fix');
  cli(dir, ['respond', 'R1-g1-1', 'fixed', 'changed main.js line 1 (fixed-marker), committed']);
  cli(dir, ['respond', 'R1-g2-1', 'fixed', 'changed main.js line 1 (fixed-marker), committed']);
  r = cli(dir, ['grade']);
  assert.doesNotMatch(r.out, /no file changed|work did not change/, r.out);
  assert.equal(r.code, 0, r.out + r.err);
});

test('--audit asks graders for every finding at once, and the round is marked as an audit', async () => {
  const dir = await project();
  cli(dir, ['rubric', '--task', 't']);
  const r1 = cli(dir, ['grade', '--target', '95', '--audit', '--json']);
  assert.equal(JSON.parse(r1.out).audit, true);
  const p1 = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-001', 'prompt-g1.md'), 'utf8');
  assert.match(p1, /AUDIT ROUND/);
  assert.doesNotMatch(p1, /Three real\s+objections beat twenty/);
  const md = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-001', 'report.md'), 'utf8');
  assert.match(md, /audit round/i);
  // The next round, without the flag, is a normal round again.
  const r2 = cli(dir, ['grade', '--json']);
  assert.equal(JSON.parse(r2.out).audit, false);
  const p2 = await readFile(path.join(dir, '.crossgrade', 'rounds', 'round-002', 'prompt-g1.md'), 'utf8');
  assert.match(p2, /Three real\s+objections beat twenty/);
  assert.doesNotMatch(p2, /AUDIT ROUND/);
});
