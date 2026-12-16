import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pen from '../src/app/draw/pen.ts';

test('pen: a click near a stroke picks it, Delete takes it off, Remove all clears every coin', async () => {
  const store = new Map<string, string>([['ryuu-pen-v1', JSON.stringify({ BTC: [{ color: '#fff', width: 2, points: [[0, 0], [10, 10]] }], ETH: [{ color: '#fff', width: 2, points: [[0, 0], [1, 1]] }] })]]);
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  pen.clearAllPen();
  store.set('ryuu-pen-v1', JSON.stringify({ BTC: [{ color: '#fff', width: 2, points: [[0, 0], [10, 10]] }], ETH: [{ color: '#fff', width: 2, points: [[0, 0], [1, 1]] }] }));
  pen.reloadPen();
  const id = (v: number): number => v;
  assert.equal(pen.pickPen('BTC', 50, 0, id, id), false);
  assert.equal(pen.penPicked('BTC'), -1);
  assert.equal(pen.pickPen('BTC', 5, 7, id, id), true);
  assert.equal(pen.penPicked('BTC'), 0);
  pen.setPenArmed(true);
  assert.equal(pen.penPicked('BTC'), -1, 'arming the pen lets the pick go');
  pen.setPenArmed(false);
  assert.equal(pen.pickPen('BTC', 5, 5, id, id), true);
  assert.equal(pen.deletePicked(), true);
  assert.equal(pen.penStrokes('BTC').length, 0);
  assert.equal(pen.penStrokes('ETH').length, 1);
  pen.clearAllPen();
  assert.equal(pen.penStrokes('ETH').length, 0);
  assert.equal(store.get('ryuu-pen-v1'), '{}');
});
