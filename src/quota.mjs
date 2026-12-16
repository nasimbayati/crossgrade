// Remembers which graders ran out of their DAILY quota, so later rounds skip them until the quota
// resets instead of spending minutes on calls that cannot succeed. Quotas belong to the account, not
// the project, so this lives in ~/.crossgrade/quota.json (CROSSGRADE_HOME overrides, for tests).
import os from 'node:os';
import path from 'node:path';
import { readJson, writeJson } from './util.mjs';

const file = () => path.join(process.env.CROSSGRADE_HOME || path.join(os.homedir(), '.crossgrade'), 'quota.json');

/** A daily quota is used up. Busy servers (503), per-minute limits and timeouts are temporary: not these. */
export function isDailyQuota(error) {
  const s = String(error || '');
  if (/per.?minute|PerMinute|high demand|UNAVAILABLE|timed out/i.test(s)) return false;
  return /daily quota|PerDay|per.?day|exceeded your current quota/i.test(s);
}

/** Milliseconds since the last midnight, Pacific time, at the given instant. */
function pacificClockMs(at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).map((p) => [p.type, Number(p.value)]));
  return ((parts.hour % 24) * 3600 + parts.minute * 60 + parts.second) * 1000;
}

/** Google resets daily quotas at midnight Pacific time. */
export function nextPacificMidnight(now = new Date()) {
  const DAY = 24 * 3600 * 1000;
  let t = now.getTime() - pacificClockMs(now) + DAY;
  // On a clock-change day the day is 23 or 25 hours long, so "+24 h" lands an hour off midnight. Snap to it.
  const off = pacificClockMs(new Date(t));
  t += off > DAY / 2 ? DAY - off : -off;
  return new Date(t + 60_000); // +1 min of margin
}

async function load() {
  const all = await readJson(file(), {});
  const now = Date.now();
  return Object.fromEntries(Object.entries(all).filter(([, v]) => Date.parse(v.until) > now));
}

/** The skip entry for this grader, or null. */
export async function exhausted(graderId) {
  return (await load())[graderId] || null;
}

export async function markExhausted(graderId, reason, now = new Date()) {
  const all = await load();
  all[graderId] = { until: nextPacificMidnight(now).toISOString(), reason: String(reason).slice(0, 300), at: now.toISOString() };
  await writeJson(file(), all);
  return all[graderId];
}

export async function listExhausted() {
  return load();
}

export async function clearExhausted(graderId) {
  const all = await load();
  if (graderId) delete all[graderId];
  await writeJson(file(), graderId ? all : {});
}

export function localTime(iso) {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}
