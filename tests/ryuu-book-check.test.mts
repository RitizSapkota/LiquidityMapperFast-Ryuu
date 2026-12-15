import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agreement, fromBase, fromUsd, sumIn } from '../src/app/bookcheck/venues.ts';

test('exchange rows become [price, USD]; a contract size multiplies (OKX swaps); bad rows are dropped', () => {
  assert.deepEqual(fromBase([['100', '2'], ['99.5', '0'], ['x', '1']]), [[100, 200]]);
  assert.deepEqual(fromBase([['100', '3']], 0.01), [[100, 3]]);
  assert.deepEqual(fromUsd([[100, 5000]]), [[100, 5000]]);
});

test('the sum in a band, and whether the snapshot reaches its far edge', () => {
  const bids: [number, number][] = [[100, 10], [99, 20], [98, 30]];
  assert.deepEqual(sumIn(bids, 98.5, 101, 'bid'), { usd: 30, reaches: true, far: 98 });
  assert.equal(sumIn(bids, 98.5, 101, 'bid').reaches, true);
  assert.equal(sumIn(bids, 97, 101, 'bid').reaches, false);
  const asks: [number, number][] = [[101, 5], [102, 5]];
  assert.equal(sumIn(asks, 100, 101.5, 'ask').usd, 5);
  assert.equal(sumIn(asks, 100, 103, 'ask').reaches, false);
});

test('agreement is 1 for the same figure, falls with the gap, and is 1 when both are nothing', () => {
  assert.equal(agreement(100, 100), 1);
  assert.equal(agreement(100, 90), 0.9);
  assert.equal(agreement(0, 0), 1);
  assert.equal(agreement(0, 5), 0);
});
