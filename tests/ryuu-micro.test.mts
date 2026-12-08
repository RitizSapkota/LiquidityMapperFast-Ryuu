import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ofiStep, ofiRatio, vpin, kyle, fragilityOf } from '../src/app/guide/micro.ts';

const t = (bidPx: number, bidUsd: number, askPx: number, askUsd: number) => ({ bidPx, bidUsd, askPx, askUsd });

test('OFI: bids added and asks taken push positive; the reverse negative', () => {
  assert.equal(ofiStep(t(100, 10, 101, 10), t(100, 15, 101, 10)), 5);          // bid grew
  assert.equal(ofiStep(t(100, 10, 101, 10), t(100, 10, 101, 4)), 6);           // ask eaten
  assert.equal(ofiStep(t(100, 10, 101, 10), t(99, 8, 101, 10)), -10);          // bid level gone
  assert.equal(ofiRatio([5, 6, -1]), 10 / 12);
  assert.equal(ofiRatio([]), null);
});

test('VPIN: balanced flow is near 0, one-sided flow is 1, too little is null', () => {
  const n = 600;
  assert.ok(vpin(Array(n).fill(5), Array(n).fill(5))! < 0.01);
  assert.equal(vpin(Array(n).fill(5), Array(n).fill(0)), 1);
  assert.equal(vpin([0], [0]), null);
});

test("Kyle's lambda: flow that moves the price reads thin, flow that does not reads deep", () => {
  const q = Array.from({ length: 30 }, (_, i) => (i % 2 ? 1 : -1) * (1 + (i % 5)) * 1e6);
  const moved = kyle(q, q.map(x => x / 1e6 * 2))!;
  assert.ok(Math.abs(moved.lambda - 2) < 1e-9);
  assert.equal(fragilityOf(moved.impact), 'THIN & FRAGILE');
  const still = kyle(q, q.map((_, i) => (i % 3) - 1))!;
  assert.equal(fragilityOf(still.impact), 'DEEP');
  assert.equal(kyle([1], [1]), null);
});
