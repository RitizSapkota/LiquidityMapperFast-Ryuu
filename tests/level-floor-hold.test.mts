import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOOR_KEPT_MS, holdFloor, levelFloor, readFloor, type LevelGrid } from '../src/app/levels/detect.ts';

/** `cols` of 100 columns filled with `usd` a row. */
const grid = (cols: number, usd: number): LevelGrid => {
  const w = 100, h = 10, data = new Float32Array(w * h * 2);
  for (let r = 0; r < h; r++) for (let c = 0; c < cols; c++) data[(r * w + c) * 2] = usd;
  return { data, w, h, t0: 0, t1: 100, p0: 0, p1: 10, unit: 1 };
};
const read = (cols: number, usd: number) => () => readFloor(grid(cols, usd), 2);

test('the size key of a map still loading follows the fuller map, then holds', () => {
  let held = holdFloor(null, 'a', 1, 0, read(2, 100));
  assert.equal(held?.usd, 200, 'the first few minutes alone');
  held = holdFloor(held, 'a', 2, 2_000, read(50, 20_000)); assert.equal(held?.usd, 40_000);
  held = holdFloor(held, 'a', 3, 8_000, read(97, 1_000_000)); assert.equal(held?.usd, 2_000_000, 'the whole map');
  held = holdFloor(held, 'a', 4, 20_000, read(40, 500)); assert.equal(held?.usd, 2_000_000, 'an emptier view never sets it');
  held = holdFloor(held, 'a', 5, 90_000, read(100, 3_000_000)); assert.equal(held?.usd, 2_000_000, 'and it stands while the chart is moved');
});

test('another venue in the same cells sets a new map\'s key, and does not once it stands', () => {
  let held = holdFloor(null, 'a', 1, 0, read(97, 200_000));
  held = holdFloor(held, 'a', 2, 5_000, read(97, 1_000_000)); assert.equal(held?.usd, 2_000_000);
  held = holdFloor(held, 'a', 3, 120_000, read(97, 5_000_000)); assert.equal(held?.usd, 2_000_000);
});

test('a slow load still sets the size key after the first minute', () => {
  const held = holdFloor(holdFloor(null, 'a', 1, 0, read(5, 100)), 'a', 2, 200_000, read(90, 1_000_000));
  assert.equal(held?.usd, 2_000_000);
});

test('another coin or zoom, and ten minutes, read it afresh; the same map is read once', () => {
  const held = holdFloor(null, 'a', 1, 0, read(90, 100)); let reads = 0;
  const counted = () => { reads++; return readFloor(grid(50, 700), 2); };
  assert.equal(holdFloor(held, 'a', 1, 5, counted), held); assert.equal(reads, 0);
  assert.equal(holdFloor(held, 'b', 1, 5, counted)?.usd, 1_400);
  assert.equal(holdFloor(held, 'a', 2, FLOOR_KEPT_MS + 1, counted)?.usd, 1_400);
  assert.equal(holdFloor(null, 'a', 1, 0, read(0, 0)), null, 'an empty map sets none');
  assert.equal(levelFloor(grid(50, 700), 2), 1_400);
});
