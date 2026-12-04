import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from './slugify.js';

test('lowercase output with only a-z, 0-9 and single dashes', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
  assert.equal(slugify('API Version 2'), 'api-version-2');
  assert.equal(slugify('A!@#$BC'), 'a-bc');
  assert.equal(slugify('Emoji 🎉 and 中文 text'), 'emoji-and-text');
  for (const input of ['Mixed CASE 123', 'Ünïcödé — Tëst!', 'a__b  c--d']) {
    assert.match(slugify(input), /^[a-z0-9]+(-[a-z0-9]+)*$/);
  }
});

test('accented Latin letters are transliterated', () => {
  assert.equal(slugify('é'), 'e');
  assert.equal(slugify('ü'), 'u');
  assert.equal(slugify('ß'), 'ss');
  assert.equal(slugify('ø'), 'o');
  assert.equal(slugify('Café über Straße smør'), 'cafe-uber-strasse-smor');
  assert.equal(slugify('Groß'), 'gross');
  assert.equal(slugify('GROẞ ØRESUND'), 'gross-oresund');
  assert.equal(slugify('Crème brûlée'), 'creme-brulee');
  assert.equal(slugify('ÀÉÎÖÑ'), 'aeion');
  assert.equal(slugify('Café'), 'cafe'); // decomposed accent
});

test('runs of spaces, underscores, punctuation and symbols become one dash', () => {
  assert.equal(slugify('a   b'), 'a-b');
  assert.equal(slugify('a___b'), 'a-b');
  assert.equal(slugify('a, b. c! d?'), 'a-b-c-d');
  assert.equal(slugify('a $%&* b'), 'a-b');
  assert.equal(slugify('a \t_\n-- b'), 'a-b');
  assert.equal(slugify('a—b…c'), 'a-b-c');
});

test('no leading or trailing dash', () => {
  assert.equal(slugify('  Hello World!  '), 'hello-world');
  assert.equal(slugify('--__hello__--'), 'hello');
  assert.equal(slugify('!!!'), '');
});

test('maxLength defaults to 60', () => {
  const long = 'word '.repeat(30); // "word-word-..." far longer than 60
  const out = slugify(long);
  assert.ok(out.length <= 60);
  assert.equal(out, Array(12).fill('word').join('-')); // 59 chars, whole words
  assert.equal(slugify('a'.repeat(100)).length, 60);
});

test('maxLength cuts at a dash boundary, never mid-word', () => {
  assert.equal(slugify('alpha beta gamma', { maxLength: 8 }), 'alpha');
  assert.equal(slugify('alpha beta gamma', { maxLength: 11 }), 'alpha-beta');
  assert.equal(slugify('alpha beta gamma', { maxLength: 10 }), 'alpha-beta');
  assert.equal(slugify('quick brown fox', { maxLength: 12 }), 'quick-brown');
  assert.equal(slugify('alpha beta gamma', { maxLength: 100 }), 'alpha-beta-gamma');
});

test('maxLength leaves no trailing dash', () => {
  for (let n = 0; n <= 20; n++) {
    const out = slugify('alpha beta gamma delta', { maxLength: n });
    assert.ok(out.length <= n, `length ${n}`);
    assert.ok(!out.endsWith('-') && !out.startsWith('-'), `dash at ${n}: ${out}`);
  }
});

test('maxLength hard-cuts a single word longer than the limit', () => {
  assert.equal(slugify('supercalifragilistic', { maxLength: 5 }), 'super');
  assert.equal(slugify('supercalifragilistic word', { maxLength: 5 }), 'super');
});

test('maxLength 0 is respected', () => {
  assert.equal(slugify('alpha', { maxLength: 0 }), '');
});

test('empty, whitespace-only, null and undefined input return ""', () => {
  assert.equal(slugify(''), '');
  assert.equal(slugify('   '), '');
  assert.equal(slugify('\t\n '), '');
  assert.equal(slugify(null), '');
  assert.equal(slugify(undefined), '');
  assert.equal(slugify(), '');
  assert.equal(slugify(null, { maxLength: 5 }), '');
});

test('other input types never throw', () => {
  assert.equal(slugify(42), '42');
  for (const v of [true, [], {}, Symbol('x'), { toString() { throw new Error(); } }]) {
    assert.doesNotThrow(() => slugify(v));
    assert.equal(slugify(v), '');
  }
  assert.equal(slugify('a b', null), 'a-b');
});
