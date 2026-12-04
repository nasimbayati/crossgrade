// A stand-in grader for tests: reads the prompt on stdin and answers like a real grader would.
// Behaviour is driven by FAKE_MODE so tests can script a whole loop without spending model calls.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const modeFile = process.env.FAKE_MODE_FILE;
  const mode = (modeFile && existsSync(modeFile) ? readFileSync(modeFile, 'utf8').trim() : '') || process.env.FAKE_MODE || 'strict';
  const me = process.env.FAKE_ID || 'fake';
  // opencode --format json prints one JSON event per line: thinking text first, the answer last.
  const emit = (obj, prose) => {
    if (!process.env.FAKE_OPENCODE) { console.log(prose(JSON.stringify(obj))); return; }
    const ev = (type, part) => console.log(JSON.stringify({ type, sessionID: 's', part }));
    ev('step_start', { type: 'step-start' });
    ev('text', { type: 'text', text: 'Let me look at main.js first.' });
    ev('tool_use', { type: 'tool', tool: 'read', state: { status: 'completed', output: '{"not":"the answer"}' } });
    ev('text', { type: 'text', text: JSON.stringify(obj) });
    ev('step_finish', { type: 'step-finish', reason: 'stop' });
  };

  if (input.includes('write the RUBRIC') || input.includes('Merge them into ONE final rubric')) {
    emit({
      title: `Rubric by ${me}`,
      scope: 'test scope',
      dimensions: [
        { id: 'd1', name: 'Works', points: 70, full_marks: 'it works', deductions: ['-10: broken'], how_to_verify: 'run it' },
        { id: 'd2', name: 'Tested', points: 30, full_marks: 'tested', deductions: [], how_to_verify: 'run tests' },
      ],
      caps: [{ condition: 'nothing works', max_percent: 40 }],
    }, (j) => j);
    return;
  }

  if (process.env.FAKE_CALLS) writeFileSync(process.env.FAKE_CALLS, 'call\n', { flag: 'a' });
  if (process.env.FAKE_QUOTA) {
    // What opencode prints when the provider says the daily quota is gone.
    console.log(JSON.stringify({ type: 'error', error: { message: 'You have exhausted your daily quota on this model.' } }));
    process.exit(1);
  }
  if (mode === 'garbage') { console.log('I think the work is pretty good overall!'); return; }
  if (mode === 'fail') { process.exit(5); }

  // Grading. Round 1: one high objection. Later rounds: resolve it only if the author said FIXED
  // and the work file contains "fixed" (the fake grader "verifies" the claim).
  const prevIds = [...input.matchAll(/- id (R\d+-[\w-]+-\d+)/g)].map((m) => m[1]);
  const fixedClaim = /author response: FIXED/.test(input);
  const workFixed = /\+.*fixed-marker/.test(input) || input.includes('fixed-marker');
  const resolved = prevIds.length && fixedClaim && workFixed;

  const out = {
    dimensions: [
      { id: 'd1', score: resolved || workFixed || mode === 'perfect' ? 70 : 55, evidence: 'main.js', deductions: resolved ? 'none' : '-15: bug' },
      { id: 'd2', score: mode === 'overscore' ? 999 : 30, evidence: 'tests', deductions: 'none' },
    ],
    caps_triggered: mode === 'capped' ? [{ condition: 'nothing works', max_percent: 40, evidence: 'x' }] : [],
    previous_objections: prevIds.map((id) => ({ id, status: resolved ? 'resolved' : 'still_open', note: resolved ? 'verified in file' : 'not fixed' })),
    objections: prevIds.length || workFixed || mode === 'perfect' ? [] : [{ severity: 'high', dimension: 'd1', title: 'Bug in main', detail: 'it is broken', evidence: 'main.js:1', suggested_fix: 'fix it' }],
    verification: ['read main.js'],
    summary: 'test',
  };
  // A misbehaving grader that writes into the project while grading.
  if (process.env.FAKE_WRITE) writeFileSync('grader-was-here.txt', 'oops\n');
  // Wrap in prose + fence like real models sometimes do, to exercise the parser.
  emit(out, (j) => 'Here is my grade:\n```json\n' + j + '\n```');
});
