import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from './slugify.js';

test('R1: lowercase, only a-z 0-9 and single dashes', () => {
  assert.equal(slugify('Hello World 2026'), 'hello-world-2026');
  assert.match(slugify('ÀBC def!! GHI_42'), /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('R2: accented Latin letters are transliterated', () => {
  assert.equal(slugify('Café'), 'cafe');
  assert.equal(slugify('über'), 'uber');
  assert.equal(slugify('Straße'), 'strasse');
  assert.equal(slugify('smør'), 'smor');
  assert.equal(slugify('ØRESUND Æble Œuvre'), 'oresund-aeble-oeuvre');
  assert.equal(slugify('Café'), 'cafe'); // already-decomposed accent
});

test('R3: runs of separators become one dash, none at the ends', () => {
  assert.equal(slugify('  a  __ b -- c!!?d  '), 'a-b-c-d');
  assert.equal(slugify('---x---'), 'x');
  assert.equal(slugify('a\t\nb'), 'a-b');
  assert.equal(slugify('!!!'), '');
});

test('R4: maxLength cuts at a word boundary, no trailing dash', () => {
  assert.equal(slugify('alpha beta gamma', { maxLength: 8 }), 'alpha');
  assert.equal(slugify('alpha beta gamma', { maxLength: 11 }), 'alpha-beta');
  assert.equal(slugify('alpha beta gamma', { maxLength: 10 }), 'alpha-beta'); // boundary exactly at the limit
  assert.equal(slugify('alpha beta', { maxLength: 100 }), 'alpha-beta');
  assert.equal(slugify('supercalifragilistic', { maxLength: 5 }), 'super'); // no boundary: hard cut
  assert.equal(slugify('alpha beta', { maxLength: 0 }), '');
});

test('R4: default maxLength is 60 and respects word boundaries', () => {
  const words = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
  const s = slugify(words);
  assert.ok(s.length <= 60, `length ${s.length}`);
  assert.ok(!s.endsWith('-'));
  assert.ok(words.replace(/ /g, '-').startsWith(s + '-'), 'cut must fall on a word boundary');
  assert.equal(slugify('x'.repeat(100)).length, 60);
});

test('R4: invalid maxLength falls back to the default', () => {
  assert.equal(slugify('a b', { maxLength: -1 }), 'a-b');
  assert.equal(slugify('a b', { maxLength: 'ten' }), 'a-b');
  assert.equal(slugify('a b', null), 'a-b');
});

test('R5: empty, whitespace, null, undefined and non-text input return "" or never throw', () => {
  assert.equal(slugify(''), '');
  assert.equal(slugify('   \t'), '');
  assert.equal(slugify(null), '');
  assert.equal(slugify(undefined), '');
  assert.equal(slugify(), '');
  assert.equal(slugify(42), '42');
  assert.equal(slugify({}), '');
  assert.equal(slugify(Symbol('x')), '');
});
