// Collects what the graders need to see about the work: git state, the diff, new files.
// Also computes a fingerprint of the work so a round where "nothing changed" can be detected.
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { run, sha256, truncate } from './util.mjs';

async function git(cwd, args) {
  const r = await run('git', args, { cwd, timeoutMs: 60_000 });
  return r.code === 0 ? r.stdout : null;
}

export async function isGitRepo(cwd) {
  const out = await git(cwd, ['rev-parse', '--is-inside-work-tree']);
  return out?.trim() === 'true';
}

const EXCLUDE = ':(exclude).crossgrade';

/**
 * base: optional git ref. With it, the diff is base...working tree (everything the work changed).
 * Without it, the diff is HEAD vs working tree (uncommitted work), falling back to "no commits yet".
 */
export async function collectWork(cwd, { base, maxDiffChars = 120000 } = {}) {
  if (!(await isGitRepo(cwd))) {
    return {
      git: false,
      summary: 'Not a git repository. Graders must inspect the files directly.',
      diff: '',
      untracked: [],
      fingerprint: null,
    };
  }
  const head = (await git(cwd, ['rev-parse', '--short', 'HEAD']))?.trim() || '(no commits)';
  const branch = (await git(cwd, ['branch', '--show-current']))?.trim() || '(detached)';
  const status = (await git(cwd, ['status', '--porcelain', '--', '.', EXCLUDE])) ?? '';

  let diff = '';
  let diffLabel = '';
  if (base) {
    // Merge-base diff against the working tree: committed + uncommitted changes since base.
    const mb = (await git(cwd, ['merge-base', base, 'HEAD']))?.trim();
    diff = (await git(cwd, ['diff', mb || base, '--', '.', EXCLUDE])) ?? '';
    diffLabel = `changes since ${base}${mb ? ` (merge-base ${mb.slice(0, 8)})` : ''}`;
  } else if (head !== '(no commits)') {
    diff = (await git(cwd, ['diff', 'HEAD', '--', '.', EXCLUDE])) ?? '';
    diffLabel = 'uncommitted changes vs HEAD';
  } else {
    diffLabel = 'repository has no commits; every file is new';
  }

  const untrackedRaw = (await git(cwd, ['ls-files', '--others', '--exclude-standard', '--', '.', EXCLUDE])) ?? '';
  const untracked = untrackedRaw.split(/\r?\n/).filter(Boolean);

  // Fingerprint = HEAD commit + diff + content of untracked files (bounded). Same fingerprint => same
  // work. HEAD is included so a fix that was committed between rounds still counts as a change.
  const h = [diff, head];
  for (const f of untracked.slice(0, 500)) {
    try {
      const st = await stat(path.join(cwd, f));
      if (st.size > 2_000_000) { h.push(`${f}:${st.size}:${st.mtimeMs}`); continue; }
      h.push(f + '\n' + (await readFile(path.join(cwd, f), 'utf8')));
    } catch { h.push(f); }
  }
  if (base) h.push((await git(cwd, ['rev-parse', 'HEAD'])) || '');

  return {
    git: true,
    head,
    branch,
    base: base || null,
    diffLabel,
    status: status.trim(),
    diff: truncate(diff, maxDiffChars),
    diffTruncated: diff.length > maxDiffChars,
    untracked,
    fingerprint: sha256(h.join('\n\u0000')),
  };
}

export function renderWork(work) {
  if (!work.git) return work.summary;
  const L = [];
  L.push(`Branch: ${work.branch}   HEAD: ${work.head}`);
  L.push(`Diff shown: ${work.diffLabel}${work.diffTruncated ? ' (TRUNCATED — open the files themselves)' : ''}`);
  if (work.status) L.push('\ngit status --porcelain:\n' + work.status);
  if (work.untracked.length) {
    L.push(`\nNew untracked files (${work.untracked.length}) — not in the diff, open them directly:`);
    L.push(work.untracked.slice(0, 200).map((f) => '  ' + f).join('\n'));
  }
  if (work.diff) L.push('\n<<<DIFF\n' + work.diff + '\nDIFF>>>');
  return L.join('\n');
}
