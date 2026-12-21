import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DomTrades, bookRows, domStep, balance, heldStep, rowChanges, tooWide, type DomSnap } from '../src/app/guide/dom-ladder.ts';
import { TapeRing, BLOCK } from '../src/app/tape/ring.ts';
import { packTape } from '../src/shared/tape.ts';

const side = (rows: [number, number, number][]) => ({ lo: Float64Array.from(rows.map(r => r[0])), hi: Float64Array.from(rows.map(r => r[1])), usd: Float64Array.from(rows.map(r => r[2])) });

test('DOM: rows of a 1-2-2.5-5 step near 1/20,000 of the price, books added up per row', () => {
  assert.equal(domStep(45_000), 2.5);
  assert.equal(domStep(45_000, 10), 25);
  const a = { bids: side([[99, 99, 100], [98, 98, 50]]), asks: side([[101, 101, 70]]) }, b = { bids: side([[99.4, 99.6, 25]]), asks: side([]) };
  const { bids, asks } = bookRows([a, b], 1);
  assert.equal(bids.get(99), 125); assert.equal(bids.get(98), 50); assert.equal(asks.get(101), 70);
  assert.equal(bookRows([a, b], 1, 101, 1).bids.size, 0, 'rows out of reach are not made');
});

test('DOM: the rows keep their size across a round number', () => {
  const held = heldStep(49_990, 1, null);
  assert.equal(held.step, 2.5);
  assert.notEqual(domStep(50_010), 2.5, 'the step by itself would change here');
  assert.equal(heldStep(50_010, 1, held).step, 2.5);
  assert.equal(heldStep(70_000, 1, held).step, domStep(70_000), 'a price far away takes its own');
});

test('DOM: a book in bands wider than a row is known, so it is no wall in one row', () => {
  const bands = { bids: side([[44_800, 44_900, 32_500_000]]), asks: side([[44_900, 45_000, 9_000_000]]) }, fine = { bids: side([[44_899, 44_899, 10]]), asks: side([]) };
  assert.equal(tooWide(bands, 2.5), true); assert.equal(tooWide(bands, 125), false); assert.equal(tooWide(fine, 2.5), false);
});

const snap = (at: number, venues: Record<string, { bids?: [number, number][]; asks?: [number, number][]; epoch?: number }>): DomSnap =>
  ({ at, venues: new Map(Object.entries(venues).map(([id, v]) => [id, { bids: new Map(v.bids ?? []), asks: new Map(v.asks ?? []), epoch: v.epoch ?? 0 }])) });

test('DOM: what traded is not a pull, and a refill after it is added size', () => {
  const then = snap(0, { a: { bids: [[10, 100]], asks: [[12, 80]] } });
  assert.equal(rowChanges(then, snap(5, { a: { bids: [[10, 40]], asks: [[12, 80]] } }), [{ at: 3, id: 'a', row: 10, side: 'sell', usd: 60 }]).bids.get(10), 0, 'filled');
  assert.equal(rowChanges(then, snap(5, { a: { bids: [[10, 40]] } }), []).bids.get(10), -60, 'pulled');
  assert.equal(rowChanges(then, snap(5, { a: { bids: [[10, 100]] } }), [{ at: 3, id: 'a', row: 10, side: 'sell', usd: 60 }]).bids.get(10), 60, 'filled and refilled');
  assert.equal(rowChanges(then, snap(5, { a: { asks: [[12, 50]] } }), [{ at: 3, id: 'a', row: 12, side: 'buy', usd: 30 }]).asks.get(12), 0, 'a market buy takes asks');
});

test('DOM: a venue that drops out, comes back or was seeded again is no pull and no stack', () => {
  const one = { bids: [[10, 100]] as [number, number][] };
  assert.equal(rowChanges(snap(0, { a: one, b: one }), snap(5, { a: one }), []).bids.get(10), 0);
  assert.equal(rowChanges(snap(0, { a: one }), snap(5, { a: one, b: one }), []).bids.get(10), 0);
  assert.equal(rowChanges(snap(0, { a: one }), snap(5, { a: { bids: [[10, 900]], epoch: 1 } }), []).bids.size, 0);
  assert.equal(rowChanges(snap(0, { a: one }), snap(5, { a: one }), [{ at: 3, id: 'gone', row: 10, side: 'sell', usd: 60 }]).bids.get(10), 0, "another venue's trade fills nothing here");
});

const order = (instrumentId: string, price: number, usd: number, s: 'buy' | 'sell', t = 1_000) => ({ instrumentId, t, side: s, price, usd, lo: price, hi: price, fills: 1, base: usd / price });
const batch = (seq: number, ...rows: ReturnType<typeof order>[]) => packTape(rows as unknown as Parameters<typeof packTape>[0], seq);

test('DOM: every trade counts, however small, of the markets asked for; another row size counts the same trades again', () => {
  const ring = new TapeRing(BLOCK), trades = new DomTrades(), all = () => true;
  ring.add(batch(1, order('a:x', 100, 7, 'buy')), 1, 0);
  trades.start(ring, 1_000);
  ring.add(batch(2, order('a:x', 100.4, 5, 'buy'), order('a:x', 101.2, 3, 'sell'), order('b:y', 100.1, 1_000, 'buy')), 1, 0);
  trades.read(ring, 1, id => id.startsWith('a'), 1_000, 6_000);
  assert.deepEqual([trades.rows.get(100), trades.rows.get(101)], [{ sold: 0, bought: 5 }, { sold: 3, bought: 0 }], 'not the one before the start, nor the other market');
  assert.equal(trades.recent.length, 2);
  trades.recount(); trades.read(ring, 2, all, 1_000, 6_000);
  assert.deepEqual(trades.rows.get(50), { sold: 3, bought: 1_005 });
  assert.equal(trades.gapAt, null);
  trades.start(ring, 2_000); trades.read(ring, 1, all, 2_000, 6_000);
  assert.equal(trades.rows.size, 0, 'Reset counts from now');
});

test('DOM: trades missed on a reconnect, and trades the tape let go of, are said', () => {
  const ring = new TapeRing(BLOCK), trades = new DomTrades(), all = () => true;
  ring.add(batch(1, order('a:x', 100, 1, 'buy')), 1, 0); trades.start(ring, 0);
  ring.add(batch(2, order('a:x', 100, 1, 'buy')), 1, 0); trades.read(ring, 1, all, 0, 1);
  assert.equal(trades.gapAt, null);
  ring.add(batch(1, order('a:x', 100, 1, 'buy', 5_000)), 2, 0); trades.read(ring, 1, all, 6_000, 1);
  assert.equal(trades.gapAt, 5_000);
  assert.deepEqual(trades.rows.get(100), { sold: 0, bought: 2 }, 'what was counted stays');
});

test('DOM: the balance is read over as many rows under the price as over it', () => {
  const even = Array.from({ length: 60 }, (_, i) => i + 1);
  const b = { bids: side(even.map(i => [100 - i, 100 - i, 10])), asks: side(even.map(i => [100 + i, 100 + i, 10])) };
  assert.deepEqual(balance([b], 1, 100), { bid: 200, ask: 200 }, '20 rows of 10 on each side');
  assert.deepEqual(balance([b], 1, 100, 5), { bid: 50, ask: 50 });
});
