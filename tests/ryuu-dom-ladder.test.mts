import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookRows, domStep } from '../src/app/guide/dom-ladder.ts';

const side = (rows: [number, number, number][]) => ({ lo: Float64Array.from(rows.map(r => r[0])), hi: Float64Array.from(rows.map(r => r[1])), usd: Float64Array.from(rows.map(r => r[2])) });

test('DOM: rows of a 1-2-2.5-5 step near 1/20,000 of the price, books added up per row', () => {
  assert.equal(domStep(45_000), 2.5);
  assert.equal(domStep(45_000, 10), 25);
  const a = { bids: side([[99, 99, 100], [98, 98, 50]]), asks: side([[101, 101, 70]]) }, b = { bids: side([[99.4, 99.6, 25]]), asks: side([]) };
  const { bids, asks } = bookRows([a, b], 1);
  assert.equal(bids.get(99), 125); assert.equal(bids.get(98), 50); assert.equal(asks.get(101), 70);
});
