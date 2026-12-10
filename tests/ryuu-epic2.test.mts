// Ryuu (2026-12-10) Epic 2: cross-venue strip sums, lead-lag gate, depth impact, average order size, iceberg refill/efficiency and the
// Committed Book, with the WASM kernels checked against their TypeScript twins and the book's memory held fixed over a million updates.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { basis, crossCorr, impactBps, impactTiers, leadOf, premium, returnsOf, MAJOR_TIERS } from '../src/shared/xvenue.ts';
import { ordersIn, statsOf, type OrderBook } from '../src/shared/order-size.ts';
import { IcebergTracker, efficiency, episodeFor } from '../src/shared/iceberg.ts';
import { BINS, PersistenceBook, canonicalTick, committedWeightIn, persistenceUpdate } from '../src/shared/persistence.ts';

interface Glue { default(o: { module_or_path: Uint8Array }): Promise<unknown>; persistence_update: typeof persistenceUpdate; cross_corr: (a: Float64Array, b: Float64Array, l: number) => Float64Array }
async function glue(): Promise<Glue> {
  const root = path.resolve(import.meta.dirname, '..', '..', '..');
  const g = await import(pathToFileURL(path.join(root, 'src', 'app', 'wasm', 'hlm_kernels.js')).href) as Glue;
  await g.default({ module_or_path: fs.readFileSync(path.join(root, 'src', 'app', 'wasm', 'hlm_kernels_bg.wasm')) });
  return g;
}
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

test('premium and basis are raw bps and $, never annualised', () => {
  const p = premium(90_090, 90_000, 1)!;
  assert.ok(Math.abs(p.bps - 10) < 1e-9 && Math.abs(p.usd - 90) < 1e-9);
  // A USDT mid put in USD at 0.999: the premium is against $89,910.
  assert.ok(Math.abs(premium(90_000, 90_000, 0.999)!.bps - (90_000 / 89_910 - 1) * 1e4) < 1e-9);
  const b = basis(90_045, 90_000)!;
  assert.ok(Math.abs(b.bps - 5) < 1e-9 && b.usd === 45);
  assert.equal(basis(0, 90_000), null);
});

test('lead-lag names a leader only on a strong, one-way link', () => {
  const r = rng(7), a = Float64Array.from({ length: 400 }, () => r() - 0.5), b = new Float64Array(400);
  for (let i = 2; i < 400; i++) b[i] = a[i - 2]! + (r() - 0.5) * 0.3;
  const lead = leadOf(crossCorr(a, b, 8), 8);
  assert.ok(lead && lead.lag === 2 && lead.r >= 0.35);
  // Unrelated noise: no clear leader.
  const c = Float64Array.from({ length: 400 }, () => r() - 0.5);
  assert.equal(leadOf(crossCorr(a, c, 8), 8), null);
  // Strong both ways (a symmetric link): fails the 0.08 margin.
  const sym = new Float64Array(17); sym[8 + 1] = 0.6; sym[8 - 1] = 0.55;
  assert.equal(leadOf(sym, 8), null);
  assert.deepEqual([...returnsOf([100, 0, 101])], [0, 0]);
});

test('depth impact: tiers scale with the book, and run out as ">visible book"', () => {
  assert.deepEqual(impactTiers(80_000_000), [...MAJOR_TIERS]);
  assert.deepEqual(impactTiers(2_000_000), [20_000, 100_000, 500_000]);
  assert.ok(impactTiers(10_000).every(v => v >= 1_000));
  const asks = { px: [101, 100.5, 100.1], usd: [1_000_000, 500_000, 200_000] };
  assert.ok(Math.abs(impactBps(asks, 100, 600_000, true)! - 50) < 1e-9);
  assert.equal(impactBps(asks, 100, 5_000_000, true), null);
});

test('average order size sums USD and orders before dividing, judged against the coin', () => {
  const books: OrderBook[] = [
    { id: 'okx:BTC-USDT-SWAP', bids: [99, 1_000, 10, 98, 3_000, 1], asks: [101, 2_000, 4] },
    { id: 'hyperliquid:BTC', bids: [99, 1_000, 30], asks: [] },
  ];
  const o = ordersIn(98.5, 99.5, books, null)!;
  // (1000 + 1000) / (10 + 30) = 50, not the mean of 100 and 33.3.
  assert.equal(o.avg, 50);
  assert.deepEqual(o.venues.sort(), ['hyperliquid', 'okx']);
  assert.equal(ordersIn(200, 300, books, null), null);
  const many: OrderBook[] = [{ id: 'okx:X', bids: Array.from({ length: 30 }, (_, i) => [90 - i, 100, 1]).flat(), asks: [110, 50_000, 1, 111, 400, 40] }];
  const s = statsOf(many)!;
  assert.equal(ordersIn(109, 110.5, many, s)!.kind, 'few-large');
  assert.equal(ordersIn(110.5, 111.5, many, s)!.kind, 'many-small');
});

test('iceberg: refills on the fill venue, and no division by a near-zero drop', () => {
  assert.equal(efficiency(100_000, 1_000), null);
  assert.equal(efficiency(100_000, 50_000), 2);
  const tr = new IcebergTracker(25_000, 2_000, 64, 256, 0);
  let shown = 40_000;
  const read = (id: string) => id === 'binance:BTCUSDT' ? shown : 999_999;
  tr.fill('binance:BTCUSDT', 'buy', 100, 30_000, 0, shown);
  shown = 10_000; tr.sample(read, 100);
  shown = 40_000; tr.sample(read, 200);           // refilled
  tr.fill('binance:BTCUSDT', 'buy', 100, 30_000, 300, shown);
  shown = 10_000; tr.sample(read, 400);
  shown = 40_000; tr.sample(read, 500);           // refilled again
  tr.sample(read, 3_000);                          // closes
  const [e] = tr.take();
  assert.ok(e && e.refills === 2 && e.traded === 60_000 && e.drop === 60_000 && e.eff === 1 && !e.hidden);
  assert.equal(episodeFor('binance:BTCUSDT', 'buy', 100, 250, [e])?.refills, 2);
  assert.equal(episodeFor('okx:BTC-USDT-SWAP', 'buy', 100, 250, [e]), null);
  // Traded with the display never falling: hidden reload.
  const t2 = new IcebergTracker(25_000, 2_000, 64, 256, 0);
  t2.fill('okx:X', 'sell', 50, 80_000, 0, 20_000); t2.sample(() => 20_000, 100); t2.sample(() => 20_000, 3_000);
  const [h] = t2.take();
  assert.ok(h && h.hidden && h.eff === null);
});

test('Committed Book: fills are not pulls; churn against the wall; ticks are canonical', () => {
  const age = new Float32Array(2), prev = new Float32Array(2), churn = new Float32Array(2);
  for (let i = 0; i < 10; i++) persistenceUpdate(age, prev, churn, [100, 100], [0, 0], 1, 0.9, 10);
  const w = persistenceUpdate(age, prev, churn, [60, 60], [40, 0], 1, 0.9, 10);
  assert.ok(Math.abs(w[0]! - 1) < 1e-6 && Math.abs(w[1]! - 0.6) < 1e-6);
  assert.equal(canonicalTick(90_000), 5);
  assert.equal(canonicalTick(0.5), 0.00005);
  // A wall keeps its age when the window re-anchors (the price walks far): it is the same canonical tick.
  const book = new PersistenceBook();
  for (let s = 0; s < 40; s++) book.update('BTC', 90_000 + s * 100, [89_000, 5_000_000], [], s * 1000);
  const b = book.binOf(89_000);
  assert.ok(b >= 0 && book.age[b]! >= 30, `age ${book.age[b]}`);
  assert.ok(committedWeightIn(88_990, 89_010, { tick: book.tick, origin: book.origin, weight: book.weight, wall: book.prev }) > 0.9);
  // Another coin starts again.
  book.update('ETH', 3_000, [2_990, 1_000], [], 41_000);
  assert.equal(book.tick, canonicalTick(3_000));
});

test('parity: WASM persistence_update and cross_corr match their TypeScript twins', async () => {
  const g = await glue(), r = rng(42), n = 512;
  const st = () => [new Float32Array(n), new Float32Array(n), new Float32Array(n)] as const;
  const [a1, p1, c1] = st(), [a2, p2, c2] = st();
  for (let step = 0; step < 200; step++) {
    const cur = Float32Array.from({ length: n }, () => r() < 0.2 ? 0 : r() * 1e6), traded = Float32Array.from({ length: n }, () => r() < 0.7 ? 0 : r() * 3e5);
    const wt = persistenceUpdate(a1, p1, c1, cur, traded, 1, 0.95, 30), wr = g.persistence_update(a2, p2, c2, cur, traded, 1, 0.95, 30);
    for (let i = 0; i < n; i++) {
      assert.ok(Math.abs(wt[i]! - wr[i]!) <= 1e-5, `weight ${step}/${i}: ${wt[i]} vs ${wr[i]}`);
      assert.ok(Math.abs(c1[i]! - c2[i]!) <= 1e-3 * Math.max(1, c1[i]!), `churn ${step}/${i}`);
      assert.ok(Math.abs(a1[i]! - a2[i]!) <= 1e-4, `age ${step}/${i}`);
    }
  }
  const x = Float64Array.from({ length: 480 }, () => r() - 0.5), y = Float64Array.from({ length: 480 }, () => r() - 0.5);
  const ct = crossCorr(x, y, 8), cr = g.cross_corr(x, y, 8);
  assert.equal(cr.length, ct.length);
  for (let i = 0; i < ct.length; i++) assert.ok(Math.abs(ct[i]! - cr[i]!) < 1e-12);
});

test('1M updates in fixed memory: the Committed Book and the iceberg tracker never grow', () => {
  const book = new PersistenceBook(), r = rng(3), levels = new Float64Array(64), trades = new Float64Array(16);
  const arrays = [book.age, book.prev, book.churn];
  const tr = new IcebergTracker(25_000, 2_000, 64, 256, 0);
  for (let i = 0; i < 1_000_000; i++) {
    const mid = 90_000 + Math.sin(i / 5_000) * 8_000;
    if (i % 100 === 0) {
      for (let k = 0; k < 64; k += 2) { levels[k] = mid + (r() - 0.5) * 200; levels[k + 1] = r() * 1e6; }
      for (let k = 0; k < 16; k += 2) { trades[k] = mid + (r() - 0.5) * 20; trades[k + 1] = r() * 1e5; }
      book.update('BTC', mid, levels, trades, i * 10);
    }
    tr.fill('binance:BTCUSDT', r() < 0.5 ? 'buy' : 'sell', Math.round(mid + (r() - 0.5) * 50), 30_000, i, r() * 1e5);
    tr.sample(() => r() * 1e5, i);
    if (i % 1_000 === 0) tr.take();
  }
  // The same arrays, the same size, after a million updates (10,000 Committed Book passes and a million fills).
  assert.deepEqual([book.age, book.prev, book.churn], arrays);
  assert.ok(arrays.every(a => a.length === BINS) && book.weight.length === BINS);
  assert.ok(tr.watching <= 64);
  assert.ok(tr.take().length <= 256);
});
