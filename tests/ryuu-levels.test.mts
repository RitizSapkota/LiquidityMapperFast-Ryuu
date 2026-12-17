import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binGrid, findLevels, levelEnd, levelFloor, levelStep, readLevelPreset, usdShort, type LevelGrid } from '../src/app/levels/detect.ts';

/** A grid of `w` columns, 100 rows from 99 to 101 (0.02 a row), a thin book of $1K a row, with walls added by `walls`. */
function grid(w: number, walls: (c: number, r: number) => [number, number] | null): LevelGrid {
  const h = 100, data = new Float32Array(w * h * 2);
  for (let c = 0; c < w; c++) for (let r = 0; r < h; r++) {
    const add = walls(c, r), i = (r * w + c) * 2;
    data[i] = r < 50 ? 1000 : 0; data[i + 1] = r >= 50 ? 1000 : 0;
    if (add) { data[i] += add[0]; data[i + 1] += add[1]; }
  }
  return { data, w, h, t0: 0, t1: w * 60_000, p0: 99, p1: 101, unit: 1 };
}
const opts = { mid: 100, range: 0.02, minUsd: 5000, ratio: 4, perSide: 8, minCols: 2, gapCols: 2 };

test('levels: a wall that stood becomes one line from when it appeared to when it went', () => {
  const g = grid(20, (c, r) => r === 20 && c >= 3 && c < 12 ? [50_000, 0] : null);
  const lines = findLevels(g, opts);
  assert.equal(lines.length, 1);
  const l = lines[0]!;
  assert.equal(l.side, 'bid');
  assert.ok(Math.abs(l.price - (99 + 20.5 * 0.02)) < 1e-9);
  assert.equal(l.t0, 3 * 60_000); assert.equal(l.t1, 12 * 60_000);
  assert.equal(l.cols, 9); assert.equal(l.live, false);
});

test('levels: a short gap and a row of drift keep one line; a flash of one column is no line; the live edge says live', () => {
  const g = grid(20, (c, r) => (r === 70 && c >= 2 && c < 8) || (r === 71 && c >= 10) ? [0, 40_000] : (r === 30 && c === 5 ? [90_000, 0] : null));
  const lines = findLevels(g, opts);
  assert.equal(lines.length, 1, 'the one-column flash is left out');
  assert.equal(lines[0]!.side, 'ask'); assert.equal(lines[0]!.live, true); assert.equal(lines[0]!.t0, 2 * 60_000);
  // A grid that runs past now: a wall seen up to now is live, though the columns after it are empty.
  const ahead = grid(30, (c, r) => r === 70 && c >= 2 && c < 20 ? [0, 40_000] : null);
  assert.equal(findLevels(ahead, opts)[0]!.live, false);
  assert.equal(findLevels(ahead, { ...opts, now: 20 * 60_000 })[0]!.live, true);
});

test('levels: only the strongest per side, and nothing beyond the range from the price', () => {
  const g = grid(10, (_c, r) => r % 10 === 5 && r < 50 ? [10_000 * (r + 1), 0] : null);
  assert.equal(findLevels(g, { ...opts, perSide: 2 }).length, 2);
  assert.equal(findLevels(g, { ...opts, mid: 100.9, range: 0.001 }).length, 0);
});

test('levels: the floor follows the book, steps are fixed multiples, the end says taken or pulled, sizes read short', () => {
  const g = grid(10, () => null);
  assert.equal(levelFloor(g, 6), 6000);
  assert.deepEqual([999, 1000, 2000, 5000, 10_000, 25_000].map(v => levelStep(v, 1000)), [0, 0, 1, 2, 3, 4]);
  const l = { side: 'bid' as const, price: 100, t0: 0, t1: 600_000, usd: 1, maxUsd: 1, cols: 10, live: false };
  assert.equal(levelEnd(l, [[600_000, 101, 102, 99.5, 101]], 60_000, 60_000), 'taken');
  assert.equal(levelEnd(l, [[600_000, 101, 102, 100.5, 101]], 60_000, 60_000), 'pulled');
  assert.deepEqual([850, 12_400, 4_800_000, 25_000_000, 1.2e9].map(usdShort), ['$850', '$12K', '$4.8M', '$25M', '$1.2B']);
  assert.equal(readLevelPreset('x'), 'intraday'); assert.equal(readLevelPreset('scalp'), 'scalp');
});

test('levels: rows summed into buckets keep the dollars and the price span', () => {
  const g = grid(3, () => null), b = binGrid(g, 4);
  assert.equal(b.h, 25); assert.equal(b.p0, 99); assert.ok(Math.abs(b.p1 - 101) < 1e-9);
  const sum = (d: ArrayLike<number>): number => { let x = 0; for (let i = 0; i < d.length; i++) x += d[i]!; return x; };
  assert.equal(sum(b.data), sum(g.data));
  assert.equal(binGrid(g, 1), g);
});
