import test from 'node:test';
import assert from 'node:assert/strict';
import { smoothRows, peaks, nodesOf, answerNodes, readNodes, NODES_OFF, NODE_LIMITS, nodeOptions } from '../src/app/traded/nodes.ts';
import { bigMarks, brokenAt, readAbsorption, ABSORPTION_DEFAULTS } from '../src/app/absorption.ts';
import type { ProfileAnswer } from '../src/shared/footprint.ts';

// ---- HVN / LVN -----------------------------------------------------------------------------------------------------------------------------

test('smoothing: a triangular kernel, weights r+1 … 1, edges over the weights inside', () => {
  assert.deepEqual([...smoothRows([0, 0, 9, 0, 0], 0)], [0, 0, 9, 0, 0], 'r = 0 leaves the rows as they are');
  // r = 1: weights 1, 2, 1. Middle: 18 / 4. Its neighbours: 9 / 4. Edges: (2·0 + 1·0) / 3 = 0.
  assert.deepEqual([...smoothRows([0, 0, 9, 0, 0], 1)], [0, 9 / 4, 18 / 4, 9 / 4, 0]);
  // First row with r = 1: weights 2 (itself) and 1 (next): (2·4 + 1·1) / 3.
  assert.equal(smoothRows([4, 1], 1)[0], 3);
  const flat = smoothRows([5, 5, 5, 5, 5, 5], 3);
  assert.ok([...flat].every(v => Math.abs(v - 5) < 1e-12), 'a flat profile stays flat');
});

test('peaks: prominence above the higher of the two lowest points between it and a higher peak; a plateau is one peak', () => {
  //            0  1  2  3  4  5  6  7  8
  const rows = [1, 5, 2, 9, 3, 4, 3, 0, 0];
  // Row 3 (9): no higher peak either side, so its base is the higher of the minimums to each end: max(1, 0) = 1, prominence 8.
  // Row 1 (5): the left minimum is 1; to the right, the lowest before the higher 9 is 2. max(1, 2) = 2, prominence 3.
  // Row 5 (4): the left minimum before the 9 is 3; the right minimum to the end is 0. max(3, 0) = 3, prominence 1.
  assert.deepEqual(peaks(rows), [{ row: 1, prominence: 3 }, { row: 3, prominence: 8 }, { row: 5, prominence: 1 }]);
  assert.deepEqual(peaks([0, 4, 4, 4, 0]), [{ row: 2, prominence: 4 }], 'a plateau: one peak, at its middle');
  assert.deepEqual(peaks([0, 0, 0]), [], 'nothing traded: none');
  assert.deepEqual(peaks([1, 2, 3, 4]), [{ row: 3, prominence: 3 }], 'rising to the edge: the top row');
});

test('nodes: the two hills are HVNs, the valley between them the LVN; small bumps and edges are not nodes', () => {
  // Two hills (rows 2 and 8) with a thin valley (row 5), a small bump at row 11 and a tail to the edge.
  const v = [1, 4, 10, 6, 3, 1, 3, 7, 12, 5, 2, 2.5, 2, 1];
  const priceOf = (row: number): number => 100 + row;
  const n = nodesOf(v, priceOf, { smooth: 0, minShare: 0.1, max: 4 });
  // Prominences: row 8 = 12 − 1 = 11 (the edges are 1); row 2 = 10 − 1 = 9 (between it and 12 the lowest is 1); row 11 = 2.5 − 2 = 0.5,
  // under 10 % of 12 (1.2): left out.
  assert.deepEqual(n.hvn.map(x => x.price), [108, 102], 'the most prominent first');
  assert.equal(n.hvn[0]!.strength, 11 / 12);
  assert.equal(n.hvn[1]!.strength, 9 / 12);
  // The valley between rows 2 and 8 is row 5 (1). Its depth below the lower peak (10) is 9.
  assert.deepEqual(n.lvn, [{ price: 105, strength: 9 / 12 }]);
  assert.deepEqual(nodesOf(v, priceOf, { smooth: 0, minShare: 0.1, max: 1 }).hvn.map(x => x.price), [108], 'at most `max` of each');
  assert.deepEqual(nodesOf(v, priceOf, { smooth: 0, minShare: 0.1, max: 1 }).lvn, [], 'one HVN has no valley between two');
  assert.deepEqual(nodesOf([0, 0, 0], priceOf), { hvn: [], lvn: [] }, 'nothing traded');
});

test('nodes: smoothing merges a jagged hill into one node', () => {
  // One broad hill with a jagged top: row by row two peaks of the same height, one shallow dip between them.
  const v = [1, 2, 5, 8, 10, 8, 10, 8, 5, 2, 1];
  // Row by row: two tops of 10 (rows 4 and 6). The right one counts as the higher (prominence 10 − 1 = 9); the left one stands 10 − 8 = 2 above
  // the dip between them, 20 % of the highest row, over the 10 % floor: two nodes, and the dip (row 5, 2 below both) a valley.
  const raw = nodesOf(v, r => r, { smooth: 0, minShare: 0.1, max: 4 });
  assert.deepEqual(raw.hvn, [{ price: 6, strength: 0.9 }, { price: 4, strength: 0.2 }]);
  assert.deepEqual(raw.lvn, [{ price: 5, strength: 0.2 }]);
  assert.deepEqual(nodesOf(v, r => r, { smooth: 0, minShare: 0.25, max: 4 }).hvn.map(x => x.price), [6], 'a higher floor leaves the shallow top out');
  const smooth = nodesOf(v, r => r, { smooth: 2, minShare: 0.1, max: 4 });
  assert.deepEqual(smooth.hvn.map(x => x.price), [5], 'smoothed: one node in the middle of the hill');
  assert.deepEqual(smooth.lvn, []);
});

test('nodes from an answer: every instrument\'s rows added up on the level rows, the price at a row\'s middle', () => {
  const answer = {
    instruments: [
      { id: 'a', step: 1, rows: [[100, 5, 5], [101, 1, 0], [102, 0, 1], [103, 1, 1], [104, 9, 9]] },
      { id: 'b', step: 1, rows: [[100, 2, 0], [104, 0, 2]] },
    ],
  } as unknown as ProfileAnswer;
  // Rows of 1: 100 → 12, 101 → 1, 102 → 1, 103 → 2, 104 → 20. Peaks: 104 (prominence 20 − 1 = 19), 100 (12 − 1 = 11); valley at 101 (the first of
  // the two lowest), depth 12 − 1 = 11.
  const n = answerNodes(answer, 1, { smooth: 0, minShare: 0.1, max: 4 });
  assert.deepEqual(n.hvn.map(x => x.price), [104.5, 100.5]);
  assert.deepEqual(n.lvn.map(x => x.price), [101.5]);
  // On rows of 2 (100–101 → 13, 102–103 → 3, 104–105 → 20): the same two hills and the valley between them.
  const two = answerNodes(answer, 2, { smooth: 0, minShare: 0.1, max: 4 });
  assert.deepEqual([two.hvn.map(x => x.price), two.lvn.map(x => x.price)], [[105, 101], [103]]);
});

test('node settings: each field checked, off on a first visit', () => {
  assert.deepEqual(readNodes(undefined), NODES_OFF);
  assert.equal(NODES_OFF.on, false);
  const r = readNodes({ on: true, hvn: false, max: 99, smooth: -3, minPct: 7.6, labels: 'yes' });
  assert.deepEqual(r, { on: true, hvn: false, lvn: true, labels: true, max: NODE_LIMITS.max.max, smooth: 0, minPct: 8 });
  assert.deepEqual(nodeOptions(r), { smooth: 0, minShare: 0.08, max: 10 });
});

// ---- big absorption --------------------------------------------------------------------------------------------------------------------------

const mark = (usd: number, threshold: number, price: number, side: 'buy' | 'sell' = 'sell') => ({ usd, threshold, price, side });

test('big absorptions: single marks at least `multiple` times their own threshold, the `max` largest, one a level', () => {
  // The largest first, as the book gives them.
  const marks = [mark(2_000_000, 300_000, 100), mark(1_000_000, 400_000, 101), mark(950_000, 300_000, 100.01), mark(900_000, 300_000, 99, 'buy'), mark(800_000, 0, 98), mark(600_000, 200_000, 97)];
  const yOf = (m: { price: number }): number => (110 - m.price) * 100;   // 100 px a dollar
  // ×3: 2,000,000 ≥ 900,000 yes; 1,000,000 < 1,200,000 no; 950,000 ≥ 900,000 but 1 px from the first at 100 on the same side: the same level;
  // 900,000 ≥ 900,000 yes (the other side); a threshold of 0 (none known) never; 600,000 ≥ 600,000 yes.
  assert.deepEqual(bigMarks(marks, 3, 5, yOf).map(m => m.usd), [2_000_000, 900_000, 600_000]);
  assert.deepEqual(bigMarks(marks, 3, 2, yOf).map(m => m.usd), [2_000_000, 900_000], 'at most `max`');
  assert.deepEqual(bigMarks(marks, 3, 5, yOf, 0.5).map(m => m.usd), [2_000_000, 950_000, 900_000, 600_000], 'levels closer than `nearPx` only are one');
  assert.deepEqual(bigMarks(marks, 2, 10, yOf).map(m => m.usd), [2_000_000, 1_000_000, 900_000, 600_000]);
});

test('a big absorption level breaks when a candle closes through it, against the passive side', () => {
  const H = 3_600_000, closed = { by: 10 * H, barMs: H };
  // [start, open, high, low, close, volume]
  const candles = [[0, 100, 101, 99, 100, 1], [H, 100, 102, 98, 99.5, 1], [2 * H, 99.5, 100, 97, 98, 1], [3 * H, 98, 103, 97, 102, 1]];
  // Passive buyers at 99 (market sells absorbed, a floor): the candle at 2H closes at 98, below it. The candle at H dipped to 98 but closed at
  // 99.5: a wick, not a break.
  assert.equal(brokenAt(99, 'sell', H, candles, closed), 2 * H);
  // Passive sellers at 101 (market buys absorbed, a ceiling): first close above 101 is at 3H.
  assert.equal(brokenAt(101, 'buy', H, candles, closed), 3 * H);
  assert.equal(brokenAt(96, 'sell', H, candles, closed), null, 'held as far as the candles go');
  assert.equal(brokenAt(99, 'sell', 3 * H, candles, closed), null, 'only candles from `after` count');
  assert.equal(brokenAt(99, 'sell', -H, candles, closed), undefined, 'candles begin after `after`: a break could not be seen');
  assert.equal(brokenAt(101, 'buy', H, candles, { by: 3.5 * H, barMs: H }), null, 'a forming candle\'s close is not one yet');
  assert.equal(brokenAt(101, 'buy', H, [], closed), undefined);
});

test('big absorption settings: off on a first visit, each field checked', () => {
  assert.deepEqual([ABSORPTION_DEFAULTS.big, ABSORPTION_DEFAULTS.bigX, ABSORPTION_DEFAULTS.bigMax], [false, 3, 5]);
  const r = readAbsorption({ on: true, big: true, bigX: 4.3, bigMax: 50 });
  assert.deepEqual([r.big, r.bigX, r.bigMax], [true, 4.5, 20]);
  const old = readAbsorption({ on: true, mode: 'fixed', fixedUsd: 500_000 });
  assert.deepEqual([old.big, old.bigX, old.bigMax], [false, 3, 5], 'a save from before keeps the defaults');
});

/** The first version's scan out from each peak, kept as the reference the fast one must equal. */
function slowPeaks(s: ArrayLike<number>): { row: number; prominence: number }[] {
  const n = s.length, out: { row: number; prominence: number }[] = [];
  for (let i = 0; i < n; i++) {
    const h = s[i]!;
    if (!(h > 0) || (i > 0 && s[i - 1]! >= h)) continue;
    let end = i; while (end + 1 < n && s[end + 1] === h) end++;
    if (end + 1 < n && s[end + 1]! > h) { i = end; continue; }
    let leftMin = Infinity; for (let j = i - 1; j >= 0 && s[j]! <= h; j--) leftMin = Math.min(leftMin, s[j]!);
    let rightMin = Infinity; for (let j = end + 1; j < n && s[j]! < h; j++) rightMin = Math.min(rightMin, s[j]!);
    const sides = [i > 0 ? leftMin : null, end + 1 < n ? rightMin : null].filter((x): x is number => x !== null);
    out.push({ row: Math.floor((i + end) / 2), prominence: h - (sides.length ? Math.max(...sides) : 0) });
    i = end;
  }
  return out;
}

test('peaks are what scanning out from each peak gives, on 2,000 random profiles with ties, plateaus and empty rows', () => {
  let seed = 7; const rnd = (): number => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  for (let k = 0; k < 2000; k++) {
    const n = 1 + Math.floor(rnd() * 40), levels = 1 + Math.floor(rnd() * 6);
    const s = Array.from({ length: n }, () => Math.floor(rnd() * levels));
    assert.deepEqual(peaks(s), slowPeaks(s), JSON.stringify(s));
  }
});

test('a long jagged rising profile is quick, and a row that is not a volume blanks nothing', () => {
  const n = 200_000, s = new Float64Array(n);
  for (let i = 0; i < n; i++) s[i] = i + (i % 2 ? 0 : 0.5 * i);
  const t0 = performance.now(); const found = peaks(s); const ms = performance.now() - t0;
  assert.ok(found.length > 0 && ms < 1500, `${ms.toFixed(0)} ms`);
  const rows = [0, 5, 1, NaN, 1, 8, -3, 0];
  const nodes = nodesOf(rows, r => r, { smooth: 0, minShare: 0.1, max: 4 });
  // NaN and -3 count as 0: rows [0,5,1,0,1,8,0,0]. HVNs at rows 5 (8, the top) and 1 (5 above 0 on both sides); the LVN at row 3 (0).
  assert.deepEqual(nodes, { hvn: [{ price: 5, strength: 1 }, { price: 1, strength: 0.625 }], lvn: [{ price: 3, strength: 0.625 }] });
});
