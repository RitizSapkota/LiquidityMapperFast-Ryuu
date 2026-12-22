import test from 'node:test';
import assert from 'node:assert/strict';
import { candlesAt, caughtUp, formingCandle, pageNow, pauseReplay, playReplay, replaying, setReplaySpeed, startReplay, stopReplay, useClocks } from '../src/app/replay/clock.ts';
import { FlowTrack } from '../src/app/cvd/track.ts';
import { FlowSeries } from '../src/shared/flow.ts';
import { initialState } from '../src/app/store.ts';
import type { CandleRow } from '../src/app/store.ts';

const MIN = 60_000, T = Date.UTC(2026, 9, 9, 12);

test('the replay clock: runs at its speed, holds while paused, keeps its moment across a speed change, never passes real time', () => {
  let perf = 0, real = T + 3_600_000;
  useClocks(() => perf, () => real);
  assert.equal(pageNow(), real, 'not replaying: the real time');
  startReplay(T, 60);
  assert.equal(replaying(), true);
  perf += 1_000; assert.equal(pageNow(), T + 60_000, 'a second at 60x is a minute');
  pauseReplay(); perf += 5_000; assert.equal(pageNow(), T + 60_000, 'paused');
  playReplay(); perf += 1_000; assert.equal(pageNow(), T + 120_000);
  setReplaySpeed(10); assert.equal(pageNow(), T + 120_000, 'no jump at a new speed');
  perf += 1_000; assert.equal(pageNow(), T + 130_000);
  setReplaySpeed(300); perf += 60_000; assert.equal(pageNow(), real, 'caught up: real time, no further');
  assert.equal(caughtUp(), true);
  stopReplay(); assert.equal(replaying(), false); assert.equal(pageNow(), real);
  useClocks(() => performance.now(), () => Date.now());
});

test('the candle under way, rebuilt from a price a second: open at its start, close now, extremes in between', () => {
  const prices = new Map<number, number>([[T / 1000, 100], [T / 1000 + 10, 104], [T / 1000 + 20, 98], [T / 1000 + 29, 101]]);
  const track = { priceAt: (s: number) => { let p = NaN; for (const [k, v] of prices) if (k <= s) p = v; return p; } };
  assert.deepEqual(formingCandle(track, T, T + 30_000), [T, 100, 104, 98, 101, 0]);
  assert.equal(formingCandle({ priceAt: () => NaN }, T, T + 30_000), null, 'no prices: none');
  // Minute history: a minute holds its end's price, so a moment inside one reads only the minutes over by then.
  const minutes = { priceAt: (s: number) => 100 + Math.floor((s - T / 1000) / 60), settled: (s: number) => Math.floor((s + 1) / 60) * 60 - 1 };
  assert.equal(formingCandle(minutes, T, T + 30_000), null, 'inside its first minute: nothing over yet');
  assert.deepEqual(formingCandle(minutes, T, T + 150_000)!.slice(1, 5), [100, 101, 100, 101], 'two minutes over: not the third\'s end price');
  assert.equal(formingCandle(track, T, T), null, 'not begun');
});

test('the candles at a moment: the closed ones, the one under way rebuilt, nothing after', () => {
  const c = (t: number): CandleRow => [t, 1, 2, 0.5, 1.5, 9];
  const all = [c(T - 2 * MIN), c(T - MIN), c(T), c(T + MIN)], forming: CandleRow = [T, 1, 1.2, 0.9, 1.1, 0];
  assert.deepEqual(candlesAt(all, MIN, T + 30_000, forming).map(x => x[0]), [T - 2 * MIN, T - MIN, T]);
  assert.equal(candlesAt(all, MIN, T + 30_000, forming)[2], forming);
  assert.deepEqual(candlesAt(all, MIN, T + 30_000, null).map(x => x[0]), [T - 2 * MIN, T - MIN], 'not rebuilt: left out');
  assert.deepEqual(candlesAt(all, MIN, T + MIN, [T + MIN, 1, 1, 1, 1, 0]).map(x => x[0]), [T - 2 * MIN, T - MIN, T], 'one closed exactly at the moment is kept whole; one opening then has not begun');
});

test('a page always opens live: a saved replay is never restored', () => {
  const g = globalThis as unknown as { window?: unknown };
  const had = g.window;
  g.window = { innerWidth: 1920, localStorage: { getItem: () => JSON.stringify({ replay: { from: T, speed: 60, playing: true }, timeframe: '5m' }) } };
  try { const s = initialState(); assert.equal(s.replay, null); assert.equal(s.timeframe, '5m'); }
  finally { g.window = had; }
});

test('the candle under way reads every second: a one-second wick in an hour is in it, and minute history gives each minute\'s price (review 2026-12-21)', () => {
  const s0 = T / 1000, at = (s: number): number => s === s0 + 1_801 ? 120 : s === s0 + 2_402 ? 80 : 100;
  const c = formingCandle({ priceAt: at }, T, T + 3_000_000)!;
  assert.deepEqual(c.slice(1, 5), [100, 120, 80, 100], 'sampled at most 600 times, both wicks fell between the samples');
  // The flow as the page holds it, read in one pass.
  const flow = new FlowSeries();
  for (let s = s0; s < s0 + 3_000; s++) flow.set(s, 10, 5, at(s));
  const track = new FlowTrack(flow, undefined);
  assert.deepEqual(formingCandle(track, T, T + 3_000_000)!.slice(1, 5), [100, 120, 80, 100]);
  // Minutes first, seconds from an hour on: every minute's own price and every second's after them.
  const mixed = { settled: (s: number) => s < s0 + 3_600 ? Math.floor((s + 1) / 60) * 60 - 1 : s, priceAt: (s: number) => s < s0 + 3_600 ? (Math.floor((s - s0) / 60) === 7 ? 130 : 100) : s === s0 + 3_777 ? 70 : 101 };
  assert.deepEqual(formingCandle(mixed, T, T + 5_000_000)!.slice(1, 5), [100, 130, 70, 101]);
});

test('a replay older than the chart\'s own candles still has its candle under way, so its price is the one then (review 2026-12-21)', () => {
  const c = (t: number): CandleRow => [t, 1, 2, 0.5, 1.5, 9], forming: CandleRow = [T, 5, 6, 4, 5.5, 0];
  assert.deepEqual(candlesAt([c(T + 90 * MIN)], MIN, T + 30_000, forming), [forming], 'the chart\'s candles all begin later');
  assert.deepEqual(candlesAt([], MIN, T + 30_000, forming), [forming]);
  assert.deepEqual(candlesAt([c(T - 2 * MIN)], MIN, T + 30_000, forming).map(x => x[0]), [T - 2 * MIN, T], 'in a hole, in its place');
  assert.deepEqual(candlesAt([], MIN, T + MIN, forming), [], 'closed by then: not under way any more');
  assert.deepEqual(candlesAt([], MIN, T, forming), [], 'not begun');
});
