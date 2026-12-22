import test from 'node:test';
import assert from 'node:assert/strict';
import { REPLAY_SPEEDS, barStep, pageNow, playReplay, replayView, seekReplay, seekTo, startReplay, stepReplay, stopReplay, useClocks } from '../src/app/replay/clock.ts';
import { PRACTICE_FEE, emptyBook, flatten, rewind, summary, trade, unrealized } from '../src/app/replay/practice.ts';
import { ReplayBar, type ReplayHost } from '../src/app/replay/bar.ts';
import { FakeElement, FakePage } from './fake-dom.mts';
import type { Store } from '../src/app/store.ts';
import { hubRows } from '../src/app/guide/phone-bar.ts';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const MIN = 60_000, H = 3_600_000, DAY = 86_400_000, T = Date.UTC(2026, 11, 18, 12);
const close = (a: number, b: number, eps = 1e-9): void => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('replay speeds: the slow ones the owner asked for, and the fast ones kept', () => {
  assert.deepEqual([...REPLAY_SPEEDS], [1, 2, 5, 10, 60, 300]);
});

test('bar step: forward to the end of the candle under way, back to its start or the one before', () => {
  assert.equal(barStep(T + 30_000, MIN, 1), T + MIN, 'mid-candle: to its close');
  assert.equal(barStep(T, MIN, 1), T + MIN, 'on a start: one whole candle on');
  assert.equal(barStep(T + 30_000, MIN, -1), T, 'mid-candle: back to its start');
  assert.equal(barStep(T, MIN, -1), T - MIN, 'on a start: the candle before');
  assert.equal(barStep(T + 17 * MIN, H, 1), T + H, '1h');
  assert.equal(barStep(T + 5 * H, DAY, -1), Date.UTC(2026, 11, 18), '1d: back to midnight UTC');
  // 1w candles start on Monday (Binance's grid), not on the epoch's Thursday.
  const wed = Date.UTC(2026, 11, 16, 9), monday = Date.UTC(2026, 11, 14), next = Date.UTC(2026, 11, 21);
  assert.equal(barStep(wed, 7 * DAY, -1), monday);
  assert.equal(barStep(wed, 7 * DAY, 1), next);
  assert.equal(barStep(T, MIN, -1, T - 10_000), T - 10_000, 'never before the floor');
  assert.equal(barStep(T, MIN, 1, -Infinity, T + 20_000), T + 20_000, 'never after the ceiling');
});

test('replay seek and step: the moment jumps, a step pauses, nothing passes the real time', () => {
  let perf = 0; const real = T + H;
  useClocks(() => perf, () => real);
  try {
    startReplay(T + 30_000, 10);
    perf += 1_000; assert.equal(pageNow(), T + 40_000);
    assert.equal(stepReplay(MIN, 1), T + MIN);
    assert.equal(replayView()?.playing, false, 'a step pauses');
    perf += 5_000; assert.equal(pageNow(), T + MIN, 'and stays');
    assert.equal(stepReplay(MIN, -1), T);
    assert.equal(stepReplay(MIN, -1, T - 30_000), T - 30_000, 'held at the floor');
    seekReplay(T + 10 * MIN); assert.equal(pageNow(), T + 10 * MIN);
    seekReplay(real + H); assert.equal(pageNow(), real, 'a seek past now lands on now');
    assert.equal(stepReplay(MIN, 1), real, 'a step past now lands on now');
  } finally { stopReplay(); useClocks(() => performance.now(), () => Date.now()); }
  assert.equal(stepReplay(MIN, 1), null, 'no replay: no step');
});

test('practice: a long round trip, fees on both fills, exact profit', () => {
  let b = trade(emptyBook(), 1, 1_000, 50_000, T, PRACTICE_FEE);
  close(b.pos, 0.02); assert.equal(b.avg, 50_000); close(b.fees, 0.5);
  close(unrealized(b, 51_000), 20);
  b = flatten(b, 51_000, T + MIN, PRACTICE_FEE);
  assert.equal(b.pos, 0);
  close(b.realized, 20); close(b.fees, 0.5 + 0.51);
  assert.equal(b.trades.length, 1);
  const x = b.trades[0]!;
  assert.equal(x.side, 1); close(x.entry, 50_000); close(x.exit, 51_000); close(x.net, 20 - 1.01);
  const s = summary(b, 51_000);
  assert.equal(s.side, 'flat'); close(s.net, 18.99); assert.equal(s.winRate, 1); assert.equal(s.maxDrawdown, 0);
});

test('practice: adding averages the entry; a short makes money when price falls', () => {
  let b = trade(emptyBook(), 1, 1_000, 100, T, 0);
  b = trade(b, 1, 2_000, 200, T + 1, 0);
  close(b.pos, 20); close(b.avg, 3_000 / 20, 1e-12);
  let s = trade(emptyBook(), -1, 1_000, 100, T, 0);
  close(s.pos, -10); close(unrealized(s, 90), 100);
  s = flatten(s, 90, T + 1, 0);
  close(s.realized, 100); assert.equal(s.trades[0]!.side, -1);
});

test('practice: a fill bigger than the position closes it and opens the other way, splitting the fee', () => {
  let b = trade(emptyBook(), 1, 1_000, 100, T, 0.001);           // long 10 @100, fee 1
  b = trade(b, -1, 2_100, 110, T + MIN, 0.001);                    // $1,000 at entry closes 10, $1,100 more opens short 10 @110: fee 2.2
  close(b.pos, -10); assert.equal(b.avg, 110);
  assert.equal(b.trades.length, 1);
  close(b.trades[0]!.gross, 100); close(b.trades[0]!.fees, 1 + 1.1); close(b.trades[0]!.net, 97.9);
  close(b.open!.fees, 1.1, 1e-12);
  b = flatten(b, 120, T + 2 * MIN, 0.001);                         // buy 10 @120: short loses 100, fee 1.2
  assert.equal(b.trades.length, 2);
  close(b.trades[1]!.net, -100 - 1.1 - 1.2);
  const s = summary(b, 120);
  assert.equal(s.trades, 2); assert.equal(s.wins, 1); assert.equal(s.winRate, 0.5);
  close(s.maxDrawdown, 102.3); close(s.net, 97.9 - 102.3);
  close(s.realized - s.fees, s.net, 1e-12);
});

test('practice: a partial close keeps the entry and the round trip open', () => {
  let b = trade(emptyBook(), 1, 1_000, 100, T, 0);
  b = trade(b, -1, 400, 110, T + 1, 0);                             // sell $400 of the $1,000 entry: 4 of 10
  close(b.pos, 6); assert.equal(b.avg, 100); close(b.realized, 40); assert.equal(b.trades.length, 0);
  b = flatten(b, 90, T + 2, 0);
  assert.equal(b.trades.length, 1); close(b.trades[0]!.gross, 40 - 60); close(b.trades[0]!.exit, (4 * 110 + 6 * 90) / 10);
});

test('practice: selling the dollars bought closes the position whole, whatever the price did (Tester, 2026-12-20)', () => {
  let b = trade(emptyBook(), 1, 1_000, 47_101.7, T);
  b = trade(b, -1, 1_000, 47_158.2, T + 2 * MIN);
  assert.equal(b.pos, 0); assert.equal(b.trades.length, 1);
  close(b.trades[0]!.gross, (47_158.2 - 47_101.7) * 1_000 / 47_101.7);
  close(b.trades[0]!.fees, 0.5 + 1_000 / 47_101.7 * 47_158.2 * PRACTICE_FEE);
  let s = trade(emptyBook(), -1, 500, 50, T);                     // short 10 @50
  s = trade(s, 1, 500, 40, T + MIN);                                // buy back $500 at entry: 10, at 40
  assert.equal(s.pos, 0); close(s.trades[0]!.gross, 100);
});

test('practice: going back in the replay takes back the fills made after the moment', () => {
  let b = trade(emptyBook(), 1, 1_000, 100, T);
  b = flatten(b, 105, T + 5 * MIN);
  b = trade(b, -1, 500, 104, T + 9 * MIN);
  const back = rewind(b, T + 6 * MIN);
  assert.equal(back.fills.length, 2); assert.equal(back.pos, 0); assert.equal(back.trades.length, 1);
  close(back.fees, b.fees - b.fills[2]!.fee);
  assert.equal(rewind(b, T + 10 * MIN), b, 'nothing after: the same book');
  assert.deepEqual(rewind(b, T - 1), emptyBook());
});

test('practice: nothing happens without a size or a price', () => {
  const e = emptyBook();
  assert.equal(trade(e, 1, 0, 100, T), e); assert.equal(trade(e, 1, 100, 0, T), e); assert.equal(trade(e, 1, NaN, 100, T), e);
  assert.equal(flatten(e, 100, T), e);
  const s = summary(e, 100); assert.equal(s.side, 'flat'); assert.equal(s.winRate, null); assert.equal(s.net, 0);
});

test('replay pro: its Office switch (on for everyone) and the phone hub row', async () => {
  const db = await import(pathToFileURL(path.resolve('functions/_lib/db.js')).href);
  assert.equal(db.DEFAULTS.flag_replaypro, 'everyone');
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_replaypro"/);
  const ids = hubRows().map(r => r.id);
  assert.ok(ids.indexOf('replay') === ids.indexOf('goto') + 1, 'Replay… under Go to date…');
});

test('a floor later than the replay\'s moment never moves it on: steps both ways and a jump (review 2026-12-21)', () => {
  const at = T + 30_000, floor = T + 8 * DAY;
  assert.equal(barStep(at, MIN, 1, floor), T + MIN, 'forward: one candle, not eight days');
  assert.equal(barStep(at, MIN, -1, floor), at, 'back: held where it is');
  assert.equal(seekTo(T - H, at, floor), at, 'a jump back is held where it is');
  assert.equal(seekTo(T + H, at, floor), T + H, 'a jump on goes where asked');
  assert.equal(seekTo(T - H, at, T - 10 * MIN), T - 10 * MIN, 'a floor before the moment holds as it did');
});

test('the replay bar: started days back on 1h and switched to 1m, it plays, steps, jumps and prices the practice position where it is (review 2026-12-21)', () => {
  const g = globalThis as unknown as Record<string, unknown>, uninstall = new FakePage().install();
  Object.assign(g.window as object, { addEventListener: () => {}, setInterval: () => 0, setTimeout: () => 0 });
  Object.defineProperty((g.document as object), 'visibilityState', { value: 'visible' });
  const had = Object.fromEntries(['Option', 'requestAnimationFrame', 'cancelAnimationFrame', 'localStorage', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLElement', 'HTMLButtonElement'].map(k => [k, g[k]]));
  g.Option = class extends FakeElement { constructor() { super('OPTION'); } };
  g.requestAnimationFrame = () => 1; g.cancelAnimationFrame = () => {};
  g.localStorage = { getItem: () => '1', setItem: () => {}, removeItem: () => {} };
  const now = T + 12 * DAY; let perf = 0, tf = H, floor = T - 8 * DAY;
  useClocks(() => perf, () => now);
  try {
    const store = { state: { timeZone: 'utc' }, set: () => {} } as unknown as Store;
    // The price is a line of the moment, so a wrong moment shows as a wrong price.
    const priceAt = (t: number): number => 1_000 + (t - T) / MIN;
    const host = { redraw: () => {}, placeAt: () => {}, live: () => {}, tf: () => tf, floor: () => floor, price: () => priceAt(pageNow()), coin: () => 'BTC' } satisfies ReplayHost;
    const bar = new ReplayBar(store, host);
    bar.start(T + 30_000, 10);
    tf = MIN; floor = now - 500 * MIN;   // 1m: the chart's 500 candles begin days after the replay's moment
    perf += 1_000; assert.equal(pageNow(), T + 40_000, 'playing on');
    bar.step(1); assert.equal(pageNow(), T + MIN);
    assert.equal(host.price(), 1_001, 'and priced there');
    bar.step(-1); assert.equal(pageNow(), T);
    bar.step(-1); assert.equal(pageNow(), T - MIN, 'back still works: 1h candles reached further');
    bar.seek(T - 2 * H); assert.equal(pageNow(), T - 2 * H, 'a jump back');
    bar.seek(T + 3 * H); assert.equal(pageNow(), T + 3 * H, 'a jump on');
    bar.seek(T - 30 * DAY); assert.equal(pageNow(), T - 8 * DAY, 'never before what this replay ever held');
    playReplay(); perf += 6_000; assert.equal(pageNow(), T - 8 * DAY + MIN, 'and plays from there');
  } finally {
    stopReplay(); useClocks(() => performance.now(), () => Date.now());
    for (const [k, v] of Object.entries(had)) if (v === undefined) delete g[k]; else g[k] = v;
    uninstall();
  }
});
