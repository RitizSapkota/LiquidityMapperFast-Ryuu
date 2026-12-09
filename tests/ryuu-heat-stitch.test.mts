import test from 'node:test';
import assert from 'node:assert/strict';
import { stitchShortGaps } from '../src/app/heatmap/stitch.ts';

// 10 columns of 10 s each, 2 rows; book in columns 0-2, 5 and 9 (a 20 s gap, then a 30 s one) and nothing after the last.
function grid(cols: number[]): Float32Array {
  const w = 12, g = new Float32Array(w * 2 * 2);
  for (const c of cols) { g[c * 2] = 10; g[(w + c) * 2 + 1] = 4; }
  return g;
}
const bounds = { t0: 0, t1: 120_000, p0: 0, p1: 1 };

test('short gaps in the recorded book are carried over, fainter; long ones and the future stay empty', () => {
  const g = grid([0, 1, 2, 5, 9]);
  const r = stitchShortGaps(g, 12, 2, bounds, 25_000, 0.5);
  assert.deepEqual(r, { stitched: 2, open: 1 });
  assert.equal(g[3 * 2], 5); assert.equal(g[4 * 2], 5); assert.equal(g[(12 + 4) * 2 + 1], 2);
  assert.equal(g[6 * 2], 0, 'a 30 s gap is longer than 25 s: left empty');
  assert.equal(g[10 * 2], 0, 'nothing after the newest column');
});
