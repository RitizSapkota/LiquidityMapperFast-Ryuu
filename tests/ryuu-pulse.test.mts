import test from 'node:test';
import assert from 'node:assert/strict';
import { bookShare } from '../src/app/guide/pulse.ts';

test('pulse: the book share counts only the bands within 1% of the price', () => {
  const side = (rows: [number, number][]) => ({ lo: rows.map(r => r[0]), hi: rows.map(r => r[0]), usd: rows.map(r => r[1]) });
  const b = bookShare([{ bids: side([[99.5, 300], [90, 1e9]]), asks: side([[100.5, 100], [120, 1e9]]) }], 100)!;
  assert.equal(b.bid, 300); assert.equal(b.ask, 100); assert.equal(b.share, 0.75);
  assert.equal(bookShare([], 100), null);
});
