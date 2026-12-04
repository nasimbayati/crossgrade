// Small helpers shared by every module. No dependencies beyond Node's standard library.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const IS_WIN = process.platform === 'win32';

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

export async function readJson(p, fallback = undefined) {
  if (!existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`File not found: ${p}`);
  }
  const text = await readFile(p, 'utf8');
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch (e) {
    throw new Error(`Invalid JSON in ${p}: ${e.message}`);
  }
}

export async function writeJson(p, data) {
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export async function writeText(p, text) {
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, text, 'utf8');
}

export async function appendLine(p, obj) {
  await mkdir(path.dirname(p), { recursive: true });
  await appendFile(p, JSON.stringify(obj) + '\n', 'utf8');
}

/** Quote one argument for cmd.exe (used only on Windows, where npm CLIs are .cmd shims). */
function winQuote(a) {
  const s = String(a);
  if (s === '') return '""';
  if (!/[\s"&|<>^()%!]/.test(s)) return s;
  return '"' + s.replace(/"/g, '""') + '"';
}

/**
 * Run a command, feed `input` on stdin, collect stdout/stderr.
 * Never throws on a non-zero exit: callers decide what a failure means.
 * Resolves { code, stdout, stderr, timedOut, ms }.
 */
export function run(cmd, args = [], { cwd, input, timeoutMs = 600_000, env } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let child;
    const opts = { cwd, env: env || process.env, windowsHide: true };
    try {
      if (IS_WIN) {
        // npm-installed CLIs (codex, gemini, claude) are .cmd shims and need a shell on Windows.
        const line = [cmd, ...args].map(winQuote).join(' ');
        child = spawn(line, { ...opts, shell: true });
      } else {
        child = spawn(cmd, args, opts);
      }
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e.message || e), timedOut: false, ms: 0 });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => (stderr += `\n[spawn error] ${e.message}`));
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut, ms: Date.now() - started });
    });
    child.stdin.on('error', () => {}); // child may exit before reading stdin
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

function killTree(child) {
  try {
    if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill('SIGKILL');
  } catch { /* already gone */ }
}

/** Is a command on PATH? */
export async function which(cmd) {
  if (path.isAbsolute(cmd)) return existsSync(cmd) ? cmd : null;
  const r = IS_WIN
    ? await run('where', [cmd], { timeoutMs: 10_000 })
    : await run('sh', ['-c', `command -v ${cmd}`], { timeoutMs: 10_000 });
  return r.code === 0 ? r.stdout.split(/\r?\n/)[0].trim() : null;
}

/**
 * Models wrap JSON in prose and code fences. Take the first balanced top-level object that parses.
 */
export function extractJson(text) {
  if (!text) return null;
  const s = String(text);
  // Fast path: the whole thing is JSON.
  try { return JSON.parse(s.trim()); } catch { /* fall through */ }
  const fenced = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  for (const f of fenced) {
    try { return JSON.parse(f.trim()); } catch { /* next */ }
  }
  // Scan for balanced braces, respecting strings.
  for (let start = s.indexOf('{'); start !== -1; start = s.indexOf('{', start + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(s.slice(start, i + 1)); } catch { break; }
        }
      }
    }
  }
  return null;
}

export function truncate(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return s.slice(0, max) + `\n\n[... truncated ${s.length - max} characters ...]`;
}

export function pad(s, n) {
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

export function nowIso() {
  return new Date().toISOString();
}
