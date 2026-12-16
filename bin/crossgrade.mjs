#!/usr/bin/env node
// crossgrade — independent AI graders write a rubric for your task, grade the primary AI's work
// against it, and keep grading until the target score is honestly reached.
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as S from '../src/state.mjs';
import * as E from '../src/engine.mjs';
import { installed, ping } from '../src/graders.mjs';
import { pad } from '../src/util.mjs';
import { listExhausted, clearExhausted, exhausted, localTime } from '../src/quota.mjs';

const HELP = `crossgrade — independent AI graders for your AI's work

  crossgrade init [--task "..."|--task-file f]   create .crossgrade/ in this project
  crossgrade doctor [--ping]                      which graders are installed (--ping: really call each)
  crossgrade rubric [--task "..."|--task-file f] [--from <template>] [--note "..."] [--base <ref>]
                                                  graders write the rubric (in parallel), then merge it
  crossgrade grade [--target 98] [--claim "..."|--claim-file f] [--base <ref>] [--audit]
                                                  one grading round; exit 0 = PASS, 3 = not yet, 4 = inconclusive
                                                  --audit: graders list every finding at once (good for round 1)
  crossgrade respond <id> fixed|dispute "<note>"  author answers one objection before the next round
  crossgrade status                               scores so far + open objections
  crossgrade report                               print .crossgrade/REPORT.md
  crossgrade loop --author claude|codex [--target 98] [--max-rounds 6]
                                                  autopilot: grade → author fixes → grade … until PASS
  crossgrade unlock --reason "..." [--target n]   (human only) accept an edited rubric / lower target; recorded
  crossgrade waive <id> --reason "..."            (human only) close an objection you overrule; recorded
  crossgrade reset --yes                          delete rounds, rubric lock and responses (keeps config/task)
  crossgrade templates                            list starter rubric templates
  crossgrade quota [--clear [id]]                 graders skipped because their daily quota ran out

Common options:
  --dir <path>        project folder (default: nearest folder with .crossgrade, else current folder)
  --graders a,b       use only these grader ids this time
  --author <family>   who did the work (claude|codex|gemini); default auto-detect. Same-family graders are skipped.
  --min-graders n     graders needed for a PASS (default from config: 2)
  --json              machine-readable output (grade, status)
`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

const log = (...a) => console.error(...a); // progress on stderr, results on stdout

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (!cmd || cmd === 'help' || args.help) { console.log(HELP); return 0; }

  const project = path.resolve(args.dir || S.findProject());
  const p = S.paths(project);
  if (args.taskFile) args.task = await readFile(args.taskFile, 'utf8');
  if (args.claimFile) args.claim = await readFile(args.claimFile, 'utf8');

  if (cmd !== 'init' && cmd !== 'doctor' && cmd !== 'templates' && cmd !== 'quota' && !existsSync(p.root)) {
    await S.init(p);
    log(`created ${p.root}`);
  }
  const cfg = await S.loadConfig(p);

  switch (cmd) {
    case 'init': {
      const created = await S.init(p, { force: !!args.force });
      if (args.task) await (await import('../src/util.mjs')).writeText(p.task, String(args.task).trim() + '\n');
      console.log(created.length ? `created:\n  ${created.join('\n  ')}` : `${p.root} already exists`);
      console.log(`\nnext: crossgrade rubric --task "<what the work must achieve>"`);
      return 0;
    }

    case 'doctor': {
      const author = E.detectAuthor(cfg.author, args.author);
      console.log(`project: ${project}`);
      console.log(`author (who does the work): ${author}${author === 'unknown' ? '  — pass --author claude|codex|gemini' : ''}`);
      console.log(`config: ${existsSync(p.config) ? p.config : '(defaults; run crossgrade init)'}\n`);
      let usable = 0;
      const scratch = path.join((await import('node:os')).tmpdir(), 'crossgrade-doctor');
      for (const g of cfg.graders) {
        const inst = await installed(g);
        let line = `${pad(g.id, 18)} ${pad(g.type, 8)} ${pad(g.enabled === false ? 'disabled' : 'enabled', 9)}`;
        const same = author !== 'unknown' && (g.family || g.type) === author;
        if (g.enabled === false) line += '  (turn on with "enabled": true in .crossgrade/config.json)';
        else if (!inst.ok) line += `  ✗ ${inst.why}`;
        else if (await exhausted(g.id)) line += `  ✗ out of daily quota until ${localTime((await exhausted(g.id)).until)} (crossgrade quota --clear to retry)`;
        else if (args.ping && g.enabled !== false) {
          const r = await ping(g, scratch, scratch) /* an empty folder: a check must never touch the project */;
          line += r.ok ? `  ✓ ${r.why}` : `  ✗ ${r.why}`;
          if (r.ok && !same) usable++;
        } else {
          line += `  ✓ installed`;
          if (g.enabled !== false && !same) usable++;
        }
        if (same) line += '  (skipped: same family as the author)';
        console.log(line);
      }
      console.log(`\n${usable} grader(s) usable for this author. ${usable >= cfg.minGraders ? 'OK.' : `A PASS needs ${cfg.minGraders}: enable or log in to more graders, or lower minGraders in config.`}`);
      if (!args.ping) console.log('Run `crossgrade doctor --ping` to make one real call to each grader (checks logins).');
      return 0;
    }

    case 'quota': {
      if (args.clear) {
        const id = typeof args.clear === 'string' ? args.clear : args._[1];
        await clearExhausted(id);
        console.log(id ? `${id} will be tried again.` : 'All graders will be tried again.');
        return 0;
      }
      const all = Object.entries(await listExhausted());
      if (!all.length) console.log('No grader is being skipped for quota.');
      for (const [id, v] of all) console.log(`${pad(id, 18)} skipped until ${localTime(v.until)}  (${v.reason})`);
      return 0;
    }

    case 'templates': {
      const { readdir } = await import('node:fs/promises');
      for (const f of (await readdir(E.TEMPLATES_DIR)).filter((x) => x.endsWith('.json'))) {
        const t = JSON.parse(await readFile(path.join(E.TEMPLATES_DIR, f), 'utf8'));
        console.log(`${pad(f.replace(/\.json$/, ''), 22)} ${t.title}`);
      }
      console.log('\nUse one as a starting point: crossgrade rubric --from <name> --task "..."');
      return 0;
    }

    case 'rubric': {
      const { rubric, meta } = await E.makeRubric(p, cfg, args, log);
      console.log(`\nRubric "${rubric.title}" — ${rubric.dimensions.length} dimensions, written by ${meta.authors.join(' + ')}${meta.mergedBy ? `, merged by ${meta.mergedBy}` : ''}`);
      for (const d of rubric.dimensions) console.log(`  ${pad(d.id, 4)} ${pad(d.points, 4)} ${d.name}`);
      if (rubric.caps.length) console.log(`  caps: ${rubric.caps.map((c) => `${c.condition} → ≤${c.max_percent}%`).join('; ')}`);
      console.log(`\nFull rubric: ${p.rubricMd}`);
      console.log('It locks at the first `crossgrade grade`. Edit rubric.json before that if the human wants changes.');
      return 0;
    }

    case 'grade': {
      const { round, reportPath, md } = await E.gradeRound(p, cfg, args, log);
      if (args.json) console.log(JSON.stringify(round, null, 2));
      else {
        console.log(md);
        console.log(`\nReport: ${reportPath}`);
      }
      return round.verdict === 'PASS' ? 0 : round.verdict === 'NOT_YET' ? 3 : 4;
    }

    case 'respond': {
      const [, id, action, ...rest] = args._;
      const note = rest.join(' ') || args.note;
      const { remaining } = await E.respond(p, id, action, note);
      console.log(`recorded ${action} for ${id}.`);
      console.log(remaining.length ? `still without a response: ${remaining.join(', ')}` : 'every open objection has a response. Run `crossgrade grade` for the next round.');
      return 0;
    }

    case 'status': {
      const st = await E.status(p);
      if (args.json) { console.log(JSON.stringify(st, null, 2)); return 0; }
      if (!st.hasRubric) { console.log('No rubric yet. Next: crossgrade rubric --task "..."'); return 0; }
      if (!st.rounds.length) { console.log('Rubric ready, not graded yet. Next: crossgrade grade --target <n>'); return 0; }
      for (const r of st.rounds) {
        console.log(`round ${r.round}: ${pad(r.verdict, 12)} ${r.graders.map((g) => `${g.id} ${g.ok ? g.percent + '%' : 'failed'}`).join(' · ')}  (target ${r.target}%, open blocking ${r.openBlocking})`);
      }
      console.log(`\nopen objections (${st.open.length}):`);
      for (const o of st.open) console.log(`  ${pad(o.id, 18)} [${o.severity}] ${o.title}`);
      return 0;
    }

    case 'report': {
      console.log(await E.writeOverall(p));
      return 0;
    }

    case 'loop': {
      const last = await E.autopilot(p, cfg, args, log);
      console.log('\n' + (await E.writeOverall(p)));
      return last?.round.verdict === 'PASS' ? 0 : 3;
    }

    case 'unlock': {
      const parts = await E.unlock(p, { reason: args.reason, target: args.target });
      console.log(`relocked (${parts.join(', ') || 'no change'}). This is recorded and shown in every later report.`);
      return 0;
    }

    case 'waive': {
      await E.waive(p, args._[1], args.reason);
      console.log(`${args._[1]} waived. Recorded in the report as a human decision.`);
      return 0;
    }

    case 'reset': {
      if (!args.yes) { console.log('This deletes all rounds, responses, the rubric lock and the integrity log. Re-run with --yes.'); return 2; }
      const { rm } = await import('node:fs/promises');
      for (const f of [p.rounds, p.responses, p.rubricLock, p.ledger, p.report]) await rm(f, { recursive: true, force: true });
      console.log('reset. The rubric and task are kept; it will lock again at the next grade.');
      return 0;
    }

    default:
      console.error(`unknown command "${cmd}"\n`);
      console.log(HELP);
      return 2;
  }
}

main().then((code) => process.exit(code ?? 0)).catch((e) => {
  console.error(`\ncrossgrade: ${e?.message || e}`);
  if (process.env.CROSSGRADE_DEBUG) console.error(e?.stack);
  process.exit(1);
});
