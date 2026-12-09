import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readList, priceText } from '../src/app/guide/watchlist.ts';

test('the watchlist reads only coin names, once each, and survives bad data', () => {
  assert.deepEqual(readList('["BTC","SOL","BTC",5,"<x>","1000PEPE"]'), ['BTC', 'SOL', '1000PEPE']);
  assert.deepEqual(readList('not json'), []);
  assert.deepEqual(readList(null), []);
  assert.deepEqual(readList('{"a":1}'), []);
});

test('prices get more decimals as they get smaller', () => {
  assert.equal(priceText(49860.04), '49,860.0');
  assert.equal(priceText(142.5), '142.50');
  assert.equal(priceText(2.1), '2.100');
  assert.equal(priceText(0.0123), '0.01230');
  assert.equal(priceText(0), '–');
});
