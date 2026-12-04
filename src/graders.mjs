// Grader adapters. Each one takes a prompt and returns the model's final text.
//
//   codex   – OpenAI Codex CLI, read-only sandbox, can open files and run read-only commands
//   gemini  – Google Gemini CLI, plan mode plus an admin policy that blocks every write tool; reads files
//   claude  – Claude Code CLI in print mode, read-only tools only
//   opencode – opencode CLI running open-weight models (free "opencode/*-free" models need no
//             account), plan agent with file edits denied, can open files and run tests
//   openai  – any OpenAI-compatible HTTP endpoint (OpenRouter free models, Groq, Ollama, Workers AI…);
//             cannot open files, so it grades from the prompt only
//   command – any program that reads the prompt on stdin and prints the answer (custom setups, tests)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, rm, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { run, writeJson, extractJson, which } from './util.mjs';
import { exhausted, markExhausted, isDailyQuota, localTime } from './quota.mjs';

export const HAS_REPO_ACCESS = { codex: true, gemini: true, claude: true, opencode: true, openai: false, command: false };

export function hasAccess(grader) {
  if (typeof grader.repoAccess === 'boolean') return grader.repoAccess;
  return HAS_REPO_ACCESS[grader.type] ?? false;
}

/** Families that should not grade an author of the same family. */
export function familyOf(grader) {
  return (grader.family || grader.type || grader.id).toLowerCase();
}

export function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  // Let a nested Claude Code start even when crossgrade itself runs inside Claude Code.
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}

/**
 * Call one grader. Never throws: returns { ok, text, ms, error, stderr }.
 * scratch: a directory where this call may write temp files (schema, output).
 */
export async function callGrader(grader, { prompt, schema, cwd, timeoutMs, scratch }) {
  try {
    if (scratch) await mkdir(scratch, { recursive: true });
    switch (grader.type) {
      case 'codex': return await callCodex(grader, { prompt, schema, cwd, timeoutMs, scratch });
      case 'gemini': return await callGemini(grader, { prompt, cwd, timeoutMs });
      case 'claude': return await callClaude(grader, { prompt, cwd, timeoutMs });
      case 'opencode': return await callOpencode(grader, { prompt, cwd, timeoutMs });
      case 'openai': return await callOpenAI(grader, { prompt, timeoutMs });
      case 'command': return await callCommand(grader, { prompt, cwd, timeoutMs });
      default: return { ok: false, error: `unknown grader type "${grader.type}"`, ms: 0 };
    }
  } catch (e) {
    return { ok: false, error: String(e?.message || e), ms: 0 };
  }
}

function failure(r, what) {
  if (r.timedOut) return `${what} timed out after ${Math.round(r.ms / 1000)}s`;
  const tail = (r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-6).join('\n');
  return `${what} exited with code ${r.code}${tail ? `: ${tail}` : ''}`;
}

async function callCodex(g, { prompt, schema, cwd, timeoutMs, scratch }) {
  const outFile = path.join(scratch, `codex-${g.id}-last.txt`);
  if (existsSync(outFile)) await rm(outFile);
  const args = ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--color', 'never',
    '-C', cwd, '-o', outFile];
  if (schema) {
    const schemaFile = path.join(scratch, `schema-${g.id}.json`);
    await writeJson(schemaFile, schema);
    args.push('--output-schema', schemaFile);
  }
  if (g.model) args.push('-m', g.model);
  if (g.reasoning) args.push('-c', `model_reasoning_effort=${g.reasoning}`);
  for (const a of g.extraArgs || []) args.push(a);
  args.push('-'); // prompt on stdin
  const r = await run(g.command || 'codex', args, { cwd, input: prompt, timeoutMs, env: childEnv() });
  const text = existsSync(outFile) ? await readFile(outFile, 'utf8') : '';
  if (text.trim()) return { ok: true, text, ms: r.ms, stderr: r.stderr };
  return { ok: false, error: failure(r, 'codex'), ms: r.ms, stderr: r.stderr, text: r.stdout };
}

// Plan mode alone is not read-only in headless runs; why is explained in the policy file.
const GEMINI_POLICY = fileURLToPath(new URL('./gemini-readonly-policy.toml', import.meta.url));

function callGemini(g, opts) {
  return withFallbacks(g, callGeminiOnce, opts);
}

/**
 * Free models run out of quota or get rate-limited. Try g.model, then each g.fallbackModels entry in
 * order, and say in the report which model actually graded.
 */
async function withFallbacks(g, once, opts) {
  // Out of daily quota earlier today: skip at once instead of spending minutes failing again.
  const skip = await exhausted(g.id);
  if (skip) {
    return { ok: false, skipped: true, ms: 0,
      error: `skipped: out of daily quota until ${localTime(skip.until)} (${skip.reason}). To try anyway: crossgrade quota --clear` };
  }
  const first = await once(g, g.model, opts);
  if (first.ok || /not logged in/.test(first.error || '')) return first;
  const fallbacks = [].concat(g.fallbackModels || g.fallbackModel || []);
  const errors = [`${g.model || 'default'}: ${shortErr(first.error)}`];
  let daily = isDailyQuota(first.error);
  for (const m of fallbacks) {
    const r = await once(g, m, { ...opts, timeoutMs: Math.min(opts.timeoutMs, 8 * 60_000) });
    if (r.ok) {
      r.note = `answered by fallback model ${m} (earlier: ${errors.join('; ')})`;
      return r;
    }
    errors.push(`${m}: ${shortErr(r.error)}`);
    daily ||= isDailyQuota(r.error);
  }
  // Every model failed and at least one said its daily quota is gone: the rest are usually also
  // throttled (they time out while the CLI retries). Skip this grader until the quota resets.
  if (daily) {
    const mark = await markExhausted(g.id, errors[0]);
    errors.push(`skipping ${g.id} until ${localTime(mark.until)} when the daily quota resets`);
  }
  return { ...first, error: errors.join(' | ') };
}

function shortErr(e) {
  const s = String(e || '');
  const m = s.match(/"message":\s*"([^"]{0,160})/);
  return m ? m[1] : s.split(/\r?\n/)[0].slice(0, 160);
}
async function callGeminiOnce(g, model, { prompt, cwd, timeoutMs }) {
  // Prompt goes on stdin; -p is appended to it and switches Gemini to headless mode.
  const args = ['--approval-mode', 'plan', '--skip-trust', '--admin-policy', GEMINI_POLICY, '-o', 'json'];
  if (model) args.push('-m', model);
  for (const a of g.extraArgs || []) args.push(a);
  args.push('-p', 'Follow the instructions above exactly and reply with the JSON object only.');
  const r = await run(g.command || 'gemini', args, { cwd, input: prompt, timeoutMs, env: childEnv() });
  if (/Do you want to continue\? \[Y\/n\]|authentication page/i.test(r.stdout + r.stderr)) {
    return { ok: false, error: 'gemini is not logged in. Open a normal terminal, run `gemini`, and sign in with Google.', ms: r.ms };
  }
  const env = extractJson(r.stdout);
  const text = env && typeof env.response === 'string' ? env.response : '';
  // Gemini CLI on Windows sometimes crashes on exit after printing a complete answer; the answer counts.
  if (text.trim()) return { ok: true, text, ms: r.ms, stderr: r.stderr };
  const err = env?.error?.message ? `gemini error: ${env.error.message}` : failure(r, 'gemini');
  return { ok: false, error: err, ms: r.ms, stderr: r.stderr, text: r.stdout };
}

// opencode runs open-weight models (DeepSeek, Qwen, GLM, Kimi…) as a real agent that reads files and
// runs tests. Its "opencode/*-free" models need no account. The plan agent cannot edit files; this
// config also blocks shell commands that change files, git history or the network.
const OPENCODE_READONLY = {
  permission: {
    edit: 'deny',
    webfetch: 'deny',
    bash: {
      '*': 'allow',
      'rm *': 'deny', 'del *': 'deny', 'rd *': 'deny', 'rmdir *': 'deny', 'Remove-Item*': 'deny',
      'mv *': 'deny', 'move *': 'deny', 'Move-Item*': 'deny', 'cp *': 'deny', 'copy *': 'deny', 'Copy-Item*': 'deny',
      'Set-Content*': 'deny', 'Out-File*': 'deny', 'New-Item*': 'deny', 'Add-Content*': 'deny', 'tee *': 'deny',
      'git commit*': 'deny', 'git push*': 'deny', 'git reset*': 'deny', 'git checkout*': 'deny', 'git restore*': 'deny',
      'git clean*': 'deny', 'git stash*': 'deny', 'git add*': 'deny', 'git rm*': 'deny', 'git apply*': 'deny',
      'npm install*': 'deny', 'npm i *': 'deny', 'pip install*': 'deny', 'curl *': 'deny', 'wget *': 'deny',
    },
  },
};

function callOpencode(g, opts) {
  return withFallbacks(g, callOpencodeOnce, opts);
}

async function callOpencodeOnce(g, model, { prompt, cwd, timeoutMs }) {
  const args = [...(g.args || []), 'run', '--standalone', '--agent', g.agent || 'plan', '--archived', '--format', 'json'];
  if (model) args.push('-m', model);
  for (const a of g.extraArgs || []) args.push(a);
  // opencode takes its project folder from PWD, not from the process working directory.
  const env = childEnv({ PWD: cwd, OPENCODE_CONFIG_CONTENT: JSON.stringify(OPENCODE_READONLY) });
  const r = await run(g.command || 'opencode', args, { cwd, input: prompt, timeoutMs, env });
  const events = r.stdout.split(/\r?\n/).filter((l) => l.startsWith('{')).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
  const texts = events.filter((e) => e.type === 'text' && typeof e.part?.text === 'string').map((e) => e.part.text);
  const err = events.find((e) => e.type === 'error');
  // The last text part is the final answer; earlier ones are the agent thinking aloud between tool calls.
  for (const t of texts.slice().reverse()) {
    if (extractJson(t)) return { ok: true, text: t, ms: r.ms, stderr: r.stderr };
  }
  if (texts.length && !err) return { ok: true, text: texts.join('\n'), ms: r.ms, stderr: r.stderr };
  const msg = err ? `opencode error: ${err.error?.message || JSON.stringify(err.error)}` : failure(r, 'opencode');
  return { ok: false, error: msg, ms: r.ms, stderr: r.stderr, text: r.stdout };
}

async function callClaude(g, { prompt, cwd, timeoutMs }) {
  // Print mode denies any tool not listed, so this grader can read but not write.
  const args = ['-p', '--output-format', 'json', '--allowedTools', 'Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git status:*),Bash(git show:*)'];
  if (g.model) args.push('--model', g.model);
  for (const a of g.extraArgs || []) args.push(a);
  const r = await run(g.command || 'claude', args, { cwd, input: prompt, timeoutMs, env: childEnv() });
  const env = extractJson(r.stdout);
  if (env && typeof env.result === 'string' && !env.is_error) return { ok: true, text: env.result, ms: r.ms };
  return { ok: false, error: env?.result ? `claude error: ${env.result}` : failure(r, 'claude'), ms: r.ms, text: r.stdout };
}

async function callOpenAI(g, { prompt, timeoutMs }) {
  const key = g.apiKeyEnv ? process.env[g.apiKeyEnv] : '';
  if (g.apiKeyEnv && !key) return { ok: false, error: `${g.apiKeyEnv} is not set`, ms: 0 };
  const started = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${g.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model: g.model,
        temperature: g.temperature ?? 0.1,
        messages: [
          { role: 'system', content: 'You are an exacting independent reviewer. You respond with JSON only.' },
          { role: 'user', content: prompt },
        ],
      }),
    });
    const raw = await res.text();
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${raw.slice(0, 300)}`, ms: Date.now() - started };
    const body = JSON.parse(raw);
    const text = body.choices?.[0]?.message?.content ?? '';
    return text ? { ok: true, text, ms: Date.now() - started } : { ok: false, error: 'empty response', ms: Date.now() - started, text: raw };
  } catch (e) {
    return { ok: false, error: ctl.signal.aborted ? 'timed out' : String(e.message || e), ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

async function callCommand(g, { prompt, cwd, timeoutMs }) {
  const r = await run(g.command, g.args || [], { cwd, input: prompt, timeoutMs, env: childEnv(g.env || {}) });
  if (r.code === 0 && r.stdout.trim()) return { ok: true, text: r.stdout, ms: r.ms };
  return { ok: false, error: failure(r, g.command), ms: r.ms, text: r.stdout };
}

// ─────────────────────────── availability ───────────────────────────

/** Cheap check: is the CLI installed / is the key set? Does not spend a model call. */
export async function installed(g) {
  if (g.type === 'openai') {
    if (g.apiKeyEnv && !process.env[g.apiKeyEnv]) return { ok: false, why: `${g.apiKeyEnv} not set` };
    return { ok: true, why: g.baseUrl };
  }
  const cmd = g.command || g.type;
  const where = await which(cmd);
  return where ? { ok: true, why: where } : { ok: false, why: `${cmd} not found on PATH` };
}

/** Real check: one tiny model call. */
export async function ping(g, cwd, scratch) {
  const prompt = 'Reply with exactly this JSON and nothing else: {"ok": true}';
  const r = await callGrader(g, { prompt, cwd, timeoutMs: 180_000, scratch });
  if (!r.ok) return { ok: false, why: r.error, ms: r.ms };
  const j = extractJson(r.text);
  return j?.ok === true ? { ok: true, why: `answered in ${Math.round(r.ms / 1000)}s`, ms: r.ms }
    : { ok: false, why: `answered but not as asked: ${String(r.text).slice(0, 120)}`, ms: r.ms };
}
