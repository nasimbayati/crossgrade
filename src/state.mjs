// Everything crossgrade remembers about a project lives in <project>/.crossgrade/.
// Plain JSON and Markdown, so a human (or the primary AI) can read every decision.
import path from 'node:path';
import os from 'node:os';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { readJson, writeJson, writeText } from './util.mjs';

export const DIR_NAME = '.crossgrade';

export const DEFAULT_CONFIG = {
  $comment: [
    'crossgrade project config. Edit freely.',
    'author: the AI family doing the work (claude | codex | gemini | other). Graders of the same family are skipped,',
    '        because a model grading its own family mostly measures its own confidence.',
    'target: default passing percentage. Overridden by --target. The graders are never told this number.',
    'minGraders: a PASS needs at least this many graders to return a valid grade in the same round.',
    'blockingSeverities: open objections of these severities block a PASS even if the score is high enough.',
    'maxRounds: the loop stops here even if the target is not reached, so it cannot run forever.',
  ],
  author: 'auto',
  target: 95,
  minGraders: 2,
  maxRounds: 6,
  blockingSeverities: ['critical', 'high', 'medium'],
  graderTimeoutMinutes: 20,
  maxDiffChars: 120000,
  graders: [
    { id: 'codex', type: 'codex', family: 'codex', enabled: true, model: '', capsScope: 'code',
      $comment: 'capsScope "code": a documentation mistake costs points and raises an objection, but never triggers a rubric cap. Set "all" for the strict behaviour.' },
    { id: 'gemini', type: 'gemini', family: 'gemini', enabled: true, model: 'gemini-3.8-flash', fallbackModels: ['gemini-3-flash-preview', 'gemini-3.5-flash-lite'],
      $comment: 'Free Google accounts cannot use the Pro models (quota 0). With a paid Gemini plan, set model to gemini-3.1-pro-preview.' },
    { id: 'opensource', type: 'opencode', family: 'opencode', enabled: true, model: 'opencode/deepseek-v4.1-flash-free',
      fallbackModels: ['opencode/nemotron-3.5-super-vl-free', 'opencode/hy4-flash-free', 'opencode/mimo-v2.6-flash-free'],
      $comment: 'Open-weight models (DeepSeek, NVIDIA Nemotron, Tencent Hunyuan, Xiaomi MiMo) through the opencode CLI. The *-free models need no account. Run `opencode models` to see what is offered today.' },
    { id: 'claude', type: 'claude', family: 'claude', enabled: true, model: '' },
    {
      id: 'openrouter-free',
      type: 'openai',
      family: 'openrouter',
      enabled: false,
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKeyEnv: 'OPENROUTER_API_KEY',
      model: 'deepseek/deepseek-chat-v3.1:free',
      $comment: 'Optional free grader. Needs OPENROUTER_API_KEY. It cannot open files, so it sees only the diff and task. Pick any current :free model at openrouter.ai/models.',
    },
    {
      id: 'ollama-local',
      type: 'openai',
      family: 'local',
      enabled: false,
      baseUrl: 'http://localhost:11434/v1',
      apiKeyEnv: '',
      model: 'qwen3:14b',
      $comment: 'Optional offline grader through Ollama. Weak models make weak graders; use only as an extra opinion.',
    },
  ],
};

export function paths(projectDir) {
  const root = path.join(projectDir, DIR_NAME);
  return {
    project: projectDir,
    root,
    config: path.join(root, 'config.json'),
    task: path.join(root, 'task.md'),
    rubric: path.join(root, 'rubric.json'),
    rubricMd: path.join(root, 'rubric.md'),
    rubricLock: path.join(root, 'rubric.lock.json'),
    drafts: path.join(root, 'rubric-drafts'),
    rounds: path.join(root, 'rounds'),
    responses: path.join(root, 'responses.json'),
    ledger: path.join(root, 'ledger.jsonl'),
    report: path.join(root, 'REPORT.md'),
    gitignore: path.join(root, '.gitignore'),
  };
}

/**
 * Walk up from cwd to find an existing .crossgrade folder; else use cwd.
 * ~/.crossgrade holds the per-user quota record, not a project, so it never counts: otherwise every
 * project inside the home folder would be mistaken for the home folder itself.
 */
export function findProject(start = process.cwd()) {
  const userDirs = [path.join(os.homedir(), DIR_NAME), process.env.CROSSGRADE_HOME].filter(Boolean).map((d) => path.resolve(d));
  let dir = path.resolve(start);
  for (;;) {
    const candidate = path.join(dir, DIR_NAME);
    if (existsSync(candidate) && !userDirs.includes(path.resolve(candidate))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export async function loadConfig(p) {
  const cfg = await readJson(p.config, null);
  if (!cfg) return structuredClone(DEFAULT_CONFIG);
  return { ...structuredClone(DEFAULT_CONFIG), ...cfg };
}

export async function init(p, { force = false } = {}) {
  const created = [];
  if (!existsSync(p.config) || force) {
    await writeJson(p.config, DEFAULT_CONFIG);
    created.push(p.config);
  }
  if (!existsSync(p.gitignore)) {
    // Raw grader transcripts can be large; keep them out of git by default, keep decisions in.
    await writeText(p.gitignore, 'rounds/*/raw-*\nrounds/*/prompt-*\nrounds/*/schema-*\nrounds/*/codex-*-last.txt\nrubric-drafts/raw-*\nrubric-drafts/schema-*\nrubric-drafts/codex-*-last.txt\n');
    created.push(p.gitignore);
  }
  return created;
}

export async function listRounds(p) {
  if (!existsSync(p.rounds)) return [];
  const names = (await readdir(p.rounds)).filter((n) => /^round-\d+$/.test(n)).sort();
  const out = [];
  for (const n of names) {
    const f = path.join(p.rounds, n, 'result.json');
    if (existsSync(f)) out.push(await readJson(f));
  }
  return out;
}

export function roundDir(p, n) {
  return path.join(p.rounds, `round-${String(n).padStart(3, '0')}`);
}

export async function loadTask(p) {
  if (!existsSync(p.task)) return '';
  return (await readFile(p.task, 'utf8')).trim();
}

export async function loadResponses(p) {
  return readJson(p.responses, {});
}
