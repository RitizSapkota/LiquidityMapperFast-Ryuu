// Review of 2026-12-21: the Academy's lessons keep to facts that hold, the house wording and the terminal's own names, and every check
// question has three choices, so it can be scored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

interface Quiz { q: string; a: string; o: string[] }
interface Lesson { id: string; module: string; title: string; minutes: number; lead: string; body: string; quiz: Quiz[]; terminal: string }
const source = readFileSync('site/assets/academy-lessons.js', 'utf8'), page = readFileSync('site/assets/academy.js', 'utf8');
const box: { window: { RYUU_LESSONS?: Lesson[]; RYUU_GLOSSARY?: [string, string][] } } = { window: {} };
vm.runInNewContext(source, box);
const lessons = box.window.RYUU_LESSONS!, glossary = box.window.RYUU_GLOSSARY!;
const body = (id: string): string => lessons.find(l => l.id === id)!.body;

test('house wording: no "spoof", no provider credit, no old tab name', () => {
  assert.doesNotMatch(source, /spoof/i);
  assert.doesNotMatch(source, /credit to the provider|liquiditymapper/i);
  assert.doesNotMatch(source, /Clean Chart/);
});

test('CME trades seven days a week, and the US hours are given for both seasons', () => {
  const s = body('sessions');
  assert.match(s, /since 29 May 2026/);
  assert.doesNotMatch(s, /from Sunday evening to Friday/);
  assert.match(s, /14:30 UTC in winter and 13:30 UTC in summer/);
  assert.match(s, /13:30 UTC in winter, 12:30 in summer/);
});

test('every lesson is whole: a unique id, a known module, and questions with three different choices', () => {
  assert.equal(lessons.length, 26);   // the number the member and join pages give
  assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);
  const known = page.match(/var MOD = \{([^}]*)\}/)![1]!;
  for (const l of lessons) {
    assert.ok(known.includes(`'${l.module}'`), `${l.id}: module ${l.module} has a walkthrough`);
    assert.ok(l.minutes > 0 && l.terminal, l.id);
    assert.ok(l.quiz.length >= 3, `${l.id}: three questions`);
    for (const q of l.quiz) {
      assert.equal(q.o?.length, 3, `${l.id}: ${q.q}`);
      assert.equal(new Set(q.o).size, 3, `${l.id}: ${q.q}`);
      assert.ok(q.a, `${l.id}: ${q.q}`);
    }
  }
});

test('a lesson and its questions fit what the Socratic drill sends (9,000 characters)', () => {
  for (const l of lessons) {
    const text = l.lead + l.body.replace(/<[^>]+>/g, '') + l.quiz.map(q => q.q + q.a).join('');
    assert.ok(text.length < 8500, `${l.id}: ${text.length}`);
  }
});

test('the worked sums in the Execution lessons are right', () => {
  const be = (target: number, stop: number, cost: number): number => (stop + cost) / (target + stop) * 100;
  assert.equal(be(0.2, 0.2, 0.1).toFixed(0), '75');
  assert.equal(be(0.6, 0.3, 0.1).toFixed(1), '44.4');
  assert.equal(be(1, 0.5, 0.1).toFixed(0), '40');
  assert.equal(be(0.51, 0.17, 0.1).toFixed(1), '39.7');
  assert.equal((2 * 100_000 + 2 * 100_010 + 100_030) / 5, 100_010);
  assert.match(body('microstructure'), /<b>75%<\/b>[\s\S]*<b>44\.4%<\/b>[\s\S]*<b>40%<\/b>/);
  assert.match(body('reading'), /<b>39\.7%<\/b>/);
});

test('links to the lessons that were folded in still open the right lesson', () => {
  const moved = [...page.match(/var MOVED = \{([^}]*)\}/)![1]!.matchAll(/(\w+): '(\w+)'/g)];
  assert.equal(moved.length, 2);
  for (const [, from, to] of moved) {
    assert.ok(!lessons.some(l => l.id === from), `${from} is gone`);
    assert.ok(lessons.some(l => l.id === to), `${to} is there`);
  }
});

test('the glossary has each term once, in order', () => {
  const terms = Array.from(glossary, g => g[0].toLowerCase());
  assert.equal(new Set(terms).size, terms.length);
  assert.deepEqual(terms, [...terms].sort((a, b) => a < b ? -1 : a > b ? 1 : 0));
});

test('the right answer cannot be guessed from its length or its place', () => {
  const mix = page.match(/function mixed\(l, i\) \{.*\}/)![0], ctx: { mixed?: (l: Lesson, i: number) => { right: boolean }[] } = {};
  vm.runInNewContext(`${mix}; this.mixed = mixed;`, ctx);
  let all = 0, longest = 0, shortest = 0; const place = [0, 0, 0];
  for (const l of lessons) l.quiz.forEach((q, i) => {
    const [right, ...wrong] = Array.from(q.o, t => t.length) as [number, number, number];
    all++; if (right > Math.max(...wrong)) longest++; if (right < Math.min(...wrong)) shortest++;
    place[ctx.mixed!(l, i).findIndex(o => o.right)]!++;
    assert.ok(right <= Math.max(...wrong) * 1.15, `${l.id}: "${q.o[0]}" stands out by its length`);
  });
  // One in three is what chance gives.
  assert.ok(longest <= all * 0.36, `the right answer is the longest in ${longest} of ${all}`);
  assert.ok(shortest <= all * 0.36, `the right answer is the shortest in ${shortest} of ${all}`);
  for (const n of place) assert.ok(n >= all * 0.2 && n <= all * 0.45, `places: ${place.join(', ')} of ${all}`);
});

test('an explanation reads well after both "Right." and "That is not it."', () => {
  for (const l of lessons) for (const q of l.quiz) assert.doesNotMatch(q.a, /^(No|Yes|Not yet|Because|So)\b/, `${l.id}: ${q.a}`);
});
