import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DepthMemory, WallTracker, cellWidth, findWalls, imbalance, median, nearestWall, restingText, wallCells, type StatsBook } from '../src/app/panes/book-stats.ts';
import { maxPain } from '../src/app/guide/outlook.ts';

/** A book from [price, usd] pairs, each a point level. */
function book(id: string, bids: [number, number][], asks: [number, number][], coarse = false): StatsBook {
  const side = (rows: [number, number][]) => ({ lo: Float64Array.from(rows.map(r => r[0])), hi: Float64Array.from(rows.map(r => r[0])), usd: Float64Array.from(rows.map(r => r[1])) });
  return { id, venue: id.split(':')[0]!, coarse, bids: side(bids), asks: side(asks) };
}

/** Thin depth every $10 from the mark out to 2 %, $20K a level, plus extra size at given prices. */
function depth(id: string, mark: number, extraBid: [number, number][] = [], extraAsk: [number, number][] = [], coarse = false): StatsBook {
  const bids: [number, number][] = [], asks: [number, number][] = [];
  for (let p = mark - 10; p >= mark * 0.98; p -= 10) bids.push([p, 20_000]);
  for (let p = mark + 10; p <= mark * 1.02; p += 10) asks.push([p, 20_000]);
  return book(id, [...bids, ...extraBid], [...asks, ...extraAsk], coarse);
}

test('imbalance: USD within 2% of the mark on each side, beyond it left out', () => {
  const b = book('binance:BTCUSDT', [[99_500, 3e6], [97_000, 9e9]], [[100_500, 1e6], [103_000, 9e9]]);
  const imb = imbalance([b], 100_000);
  assert.equal(imb.bid, 3e6);
  assert.equal(imb.ask, 1e6);
  assert.equal(imb.share, 0.75);
  assert.equal(imbalance([], 100_000).share, 0.5);
  assert.equal(imbalance([b], 0).share, 0.5);
});

test('walls: 5x the median cell and $100K, one venue side at a time, nearest first; coarse books left out', () => {
  assert.equal(median([1, 3, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.deepEqual(wallCells(new Map([[1, 10_000], [2, 10_000], [3, 60_000]])), []); // 6x the median but under $100K
  assert.deepEqual(wallCells(new Map([[1, 40_000], [2, 40_000], [3, 400_000]])), [3]);
  const mark = 100_000;
  assert.equal(cellWidth(mark), 50);
  const a = depth('okx:BTC-USDT-SWAP', mark, [[99_000, 2e6]], [[100_600, 1.5e6], [101_500, 4e6]]);
  const coarse = depth('hyperliquid:BTC', mark, [[99_800, 5e7]], [], true);
  const walls = findWalls([a, coarse], mark);
  assert.equal(walls.length, 3);
  assert.ok(walls.every(w => w.venue === 'okx'));
  const ask = nearestWall(walls, 'ask')!, bid = nearestWall(walls, 'bid')!;
  assert.equal(ask.price, 100_625); // the middle of the 5 bp cell holding 100,600
  assert.ok(Math.abs(ask.distPct - 0.625) < 1e-9);
  assert.equal(ask.usd, 1.5e6 + 100_000); // the wall and the five $20K levels in its cell
  assert.equal(bid.side, 'bid');
  assert.ok(bid.distPct < 0);
  assert.equal(walls[0], ask); // 0.6 % away comes before 1.0 % and 1.5 %
});

test('tracker: walls there at the start are the baseline; a new one counts after 3 s; a move of a few cells is not a pull; pulled vs filled', () => {
  const tr = new WallTracker(), mark = 100_000, id = 'bybit:BTCUSDT';
  const at = (bids: [number, number][], asks: [number, number][] = [], m = mark) => [depth(id, m, bids, asks)];
  tr.observe(at([[99_500, 3e6]], [[100_400, 2e6]]), mark, 1_000);
  assert.deepEqual({ ...tr.counts }, { placed: 0, pulled: 0, filled: 0 }); // already standing: where counting starts
  assert.equal(tr.started, 1_000);
  // The ask wall goes with the price nowhere near it: pulled.
  tr.observe(at([[99_500, 3e6]]), mark, 2_000);
  assert.deepEqual({ ...tr.counts }, { placed: 0, pulled: 1, filled: 0 });
  // A wall that thins to 60 % of itself has not gone.
  tr.observe(at([[99_500, 1.8e6]]), mark, 3_000);
  assert.equal(tr.counts.pulled, 1);
  assert.equal(tr.largest()!.since, 1_000);
  // A new wall is counted once it has stood 3 s.
  tr.observe(at([[99_500, 1.8e6], [99_000, 5e6]]), mark, 4_000);
  assert.equal(tr.counts.placed, 0);
  assert.equal(tr.largest()!.price, 99_525); // the new one is not counted yet, so not the largest
  tr.observe(at([[99_500, 1.8e6], [99_000, 5e6]]), mark, 7_000);
  assert.equal(tr.counts.placed, 1);
  assert.equal(tr.largest()!.usd, 5e6 + 100_000);
  // It moves two cells at the same size: the same wall, its age kept, nothing counted.
  tr.observe(at([[99_500, 1.8e6], [99_100, 5e6]]), mark, 8_000);
  assert.deepEqual({ ...tr.counts }, { placed: 1, pulled: 1, filled: 0 });
  assert.equal(tr.largest()!.since, 4_000);
  // The price trades down through both bid walls: filled.
  tr.observe(at([], [], 98_900), 98_900, 9_000);
  assert.deepEqual({ ...tr.counts }, { placed: 1, pulled: 1, filled: 2 });
  // A wall that flickers for a second is never counted, coming or going.
  tr.observe(at([[99_700, 4e6]]), mark, 10_000);
  tr.observe(at([]), mark, 11_000);
  assert.deepEqual({ ...tr.counts }, { placed: 1, pulled: 1, filled: 2 });
  // A wall whose book leaves the frame is forgotten without counting.
  tr.observe([], mark, 12_000);
  assert.deepEqual({ ...tr.counts }, { placed: 1, pulled: 1, filled: 2 });
  tr.reset();
  assert.equal(tr.started, 0);
  assert.equal(tr.largest(), null);
});

test('tracker: a wall that comes into the 2% band as the price moves was there before: it stands, never "placed"', () => {
  const tr = new WallTracker(), id = 'okx:BTC-USDT-SWAP';
  tr.observe([depth(id, 100_000, [], [[102_100, 4e6]])], 100_000, 1_000); // 2.1 % away: outside the band
  tr.observe([depth(id, 100_200, [], [[102_100, 4e6]])], 100_200, 2_000); // the band now reaches it
  tr.observe([depth(id, 100_200, [], [[102_100, 4e6]])], 100_200, 6_000);
  assert.equal(tr.counts.placed, 0);
  assert.equal(tr.largest()!.price, 102_125); // it stands and is the largest, uncounted
  // Money added inside the band is placed once it has stood 3 s.
  tr.observe([depth(id, 100_200, [[99_800, 3e6]], [[102_100, 4e6]])], 100_200, 7_000);
  tr.observe([depth(id, 100_200, [[99_800, 3e6]], [[102_100, 4e6]])], 100_200, 10_500);
  assert.equal(tr.counts.placed, 1);
});

test('resting time reads in seconds, minutes, hours', () => {
  assert.equal(restingText(38_400), '38s');
  assert.equal(restingText(252_000), '4m 12s');
  assert.equal(restingText(3_900_000), '1h 05m');
});

test('Max Pain: the 0.5% window holding the most standing longs below the price and shorts above, within 10%', () => {
  // $100 bins from 90,000 to 110,000; longs below 100,000, shorts above, with a heavy cluster on each side.
  const step = 100, lo = 900, hi = 1100, n = hi - lo;
  const k = Int32Array.from({ length: n }, (_, i) => lo + i);
  const long = new Float64Array(n + 1), short = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const mid = (k[i]! + 0.5) * step;
    const l = mid < 100_000 ? (mid > 97_000 && mid < 97_400 ? 5e6 : 1e5) : 0;
    const s = mid > 100_000 ? (mid > 102_000 && mid < 102_300 ? 3e6 : 1e5) : 0;
    long[i + 1] = long[i]! + l; short[i + 1] = short[i]! + s;
  }
  const p = maxPain({ k, step, long, short }, 100_000);
  assert.ok(p.below && p.below.p0 >= 96_900 && p.below.p1 <= 97_500, JSON.stringify(p.below));
  assert.ok(p.below!.usd >= 4 * 5e6);
  assert.ok(p.below!.distPct < -2.5 && p.below!.distPct > -3.2);
  assert.ok(p.above && p.above.p0 >= 101_700 && p.above.p1 <= 102_600 && p.above.usd >= 9e6, JSON.stringify(p.above));
  assert.ok(p.above!.distPct > 2);
  assert.deepEqual(maxPain({ k: new Int32Array(0), step, long: new Float64Array(1), short: new Float64Array(1) }, 100_000), { below: null, above: null });
});

test('depth barometer: learning for its first 30 s, then thin under 60 % of the 5-minute median and deep over 150 %', () => {
  const m = new DepthMemory();
  let r = m.push(10e6, 0);
  assert.equal(r.state, 'learning');
  for (let s = 1; s < 40; s++) r = m.push(10e6, s * 1000);
  assert.equal(r.state, 'normal');
  assert.equal(m.push(5e6, 41_000).state, 'thin');
  assert.equal(m.push(16e6, 42_000).state, 'deep');
  // Samples older than five minutes are let go: after a long quiet stretch at $4M, $4M is the normal.
  for (let s = 43; s < 400; s++) r = m.push(4e6, s * 1000);
  assert.equal(r.state, 'normal');
  assert.equal(r.median, 4e6);
});
