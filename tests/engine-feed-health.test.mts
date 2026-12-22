import test from 'node:test';
import assert from 'node:assert/strict';
import { BookConnector } from '../src/shared/connector.ts';
import { TradeWatch } from '../src/shared/feed-health.ts';
import { Engine, type FeedTimes, type VenueStatus } from '../src/shared/engine.ts';
import { TradeCoverage, type CoverageRow, type CoverageStore } from '../src/shared/coverage.ts';
import { FootprintRecorder } from '../src/shared/footprint.ts';
import { AUTO_RECOVERY, RecoverySchedule, holesSince, type HistoryFetch } from '../src/shared/recovery.ts';
import type { BrowserVenue } from '../src/shared/venues.ts';
import { toEntry } from '../src/app/browser-source.ts';
import { statusInfo } from '../src/app/statusbar.ts';

const BASE = Date.UTC(2026, 11, 21, 12, 0, 0), MINUTE = 60_000;

/** A connector with no socket whose trades are watched: the test hands in its book, its trades and its clock (`Date.now`). */
class Fake extends BookConnector {
  readonly symbol: string; readonly quote = 'USDT'; readonly marketType = 'perpetual' as const;
  constructor(readonly id: string, readonly name = id, symbol = 'BTCUSDT') { super(); this.symbol = symbol; }
  protected override watchTrades() { return new TradeWatch(); }
  override start(): void { this.state = 'connecting'; this.trades!.opened(Date.now()); this.trades!.answered(Date.now()); }
  override stop(): void { this.state = 'stopped'; }
  protected url() { return 'ws://127.0.0.1:1'; }
  protected open() {}
  onMessage() { this.replace(this.bids, [[80_990, 5]]); this.replace(this.asks, [[81_010, 5]]); this.touch(); }
  beat() { this.alive(); }
  trade(id: number, t: number) { this.emitTrade({ tradeId: String(id), side: id % 2 ? 'buy' : 'sell', price: 81_000, amount: 0.01, notionalUsd: 810, t }); }
}
/** The clock in the test's hands; the timers (a pause between two pages of a venue's history) run at once. */
async function withClock(run: (clock: { now: number }) => Promise<void> | void): Promise<void> {
  const real = Date.now, timeout = globalThis.setTimeout, clock = { now: BASE }; Date.now = () => clock.now;
  globalThis.setTimeout = ((fn: () => void) => { setImmediate(fn); return { unref() {} }; }) as unknown as typeof setTimeout;
  try { await run(clock); } finally { Date.now = real; globalThis.setTimeout = timeout; }
}
const offline = { ping: async () => true, get: async () => { throw new Error('offline'); } };
const venue = (id: string, name: string, make: BrowserVenue['make']): BrowserVenue => ({ id, name, kind: 'perp', recommended: true, listed: true, probe: null, make });
function memory(rows: CoverageRow[] = []): CoverageStore & { rows: Map<string, CoverageRow> } {
  const held = new Map(rows.map(r => [`${r.inst}|${r.from}`, r]));
  return { rows: held, load: () => [...held.values()], save: list => { for (const r of list) held.set(`${r.inst}|${r.from}`, { ...r }); }, close: () => {} };
}

test('Binance: a book that is live says when the trades on their own socket are reconnecting, on the picker and the status bar', () => withClock(clock => {
  const book = new Fake('binance', 'Binance'), feed = new Fake('binance', 'Binance');
  const engine = new Engine({ venues: [venue('binance', 'Binance', () => ({ book, feeds: [feed] }))], now: () => clock.now, ...offline });
  const said: VenueStatus[][] = []; engine.onStatus = s => said.push(s);
  engine.select(['binance']); book.onMessage();
  engine.step(clock.now);
  assert.equal(engine.venueStatus()[0]!.trades, 'waiting', 'a feed still connecting is no fault');
  feed.beat(); engine.step(clock.now += 250);
  assert.deepEqual([said.at(-1)![0]!.state, said.at(-1)![0]!.trades], ['live', 'live']); assert.equal(toEntry(said.at(-1)![0]!).status, 'live');
  feed.state = 'error'; feed.failures = 1; book.onMessage(); engine.step(clock.now += 250);
  const now = said.at(-1)![0]!, entry = toEntry(now);
  assert.deepEqual([now.state, now.trades], ['live', 'reconnecting']); assert.equal(entry.status, 'live — trades reconnecting'); assert.equal(entry.trades, 'reconnecting');
  const bar = statusInfo({ status: 'live', connected: true, mark: { price: 0, asOf: 0 }, marketId: '' }, [entry], 0, 'browser', clock.now);
  assert.equal(bar.venues!.state, 'some'); assert.match(bar.venues!.tip, /Trades reconnecting: Binance/);
  feed.failures = 0; feed.state = 'live'; engine.step(clock.now += 250);
  assert.equal(toEntry(engine.venueStatus()[0]!).status, 'live');
}));

test('time in which the trades were dead beside a live book is not saved as recorded, and a restart does not find it either', () => withClock(clock => {
  const fake = new Fake('okx'), store = memory();
  const engine = new Engine({ venues: [venue('okx', 'OKX', () => ({ book: fake, feeds: [] }))], now: () => clock.now, coverage: store, ...offline });
  engine.select(['okx']);
  const id = fake.instrumentId; let n = 0, last = 0;
  const run = (ms: number, trades: boolean): void => { for (const end = clock.now + ms; clock.now < end; clock.now += 250) { fake.onMessage(); if (trades && clock.now % 1_000 === 0) { fake.trade(++n, clock.now); last = clock.now; } if (clock.now % 5_000 === 0) fake.check(clock.now); engine.step(clock.now); } };
  run(5 * MINUTE, true);
  engine.tradeCoverage.flush();
  run(100_000, false);
  assert.equal(fake.state, 'live', 'the book never stopped'); assert.equal(engine.tradeCoverage.isOpen(id), false);
  assert.deepEqual(engine.tradeCoverage.covered(id, BASE, clock.now), [[BASE, last]], 'recorded up to the last trade');
  engine.tradeCoverage.flush();
  assert.equal([...store.rows.values()][0]!.to, last, 'the longer stretch stored meanwhile is cut too');
  const seconds = engine.coverage([id], 'trades', BASE, BASE + 7 * MINUTE).instruments[0]!.seconds;
  assert.deepEqual(seconds.slice(5), [0, 0]);
  fake.trade(++n, clock.now); run(2 * MINUTE, true);
  assert.equal(engine.tradeCoverage.gaps(id, BASE, clock.now - 250).length, 1, 'the hole stays a hole, and recording goes on after it');
}));

test('a stretch stored and then found to have covered nothing is taken back from the store', () => {
  let now = BASE; const store = memory(), c = new TradeCoverage(store, () => now);
  for (; now < BASE + 3 * MINUTE; now += 250) c.pass('x', true, now);
  c.flush(); assert.ok([...store.rows.values()][0]!.to > BASE);
  c.pass('x', false, now, 1); c.flush();
  assert.deepEqual(new TradeCoverage(store, () => now).covered('x', BASE, now), []);
});

test('each market says when its book last changed and its last trade came, once a second at most, and nothing while nothing moves', () => withClock(clock => {
  const fake = new Fake('okx'), engine = new Engine({ venues: [venue('okx', 'OKX', () => ({ book: fake, feeds: [] }))], now: () => clock.now, ...offline });
  const said: FeedTimes[][] = []; engine.onFeeds = f => said.push(f);
  engine.select(['okx']);
  for (let i = 0; i < 40; i++) { fake.onMessage(); if (i === 4) fake.trade(1, clock.now); engine.step(clock.now); clock.now += 250; }
  assert.ok(said.length >= 9 && said.length <= 11, `${said.length} in ten seconds`);
  assert.deepEqual(said.at(-1), [{ id: 'okx', instrumentId: 'okx:BTCUSDT', lastBookAt: said.at(-1)![0]!.lastBookAt, lastTradeAt: BASE + 1_000, bookLive: true, trades: 'live' }]);
  assert.ok(clock.now - said.at(-1)![0]!.lastBookAt <= 1_250);
  const count = said.length; for (let i = 0; i < 20; i++) { engine.step(clock.now); clock.now += 250; }
  assert.ok(said.length <= count + 1, 'its ages grow on the page by themselves');
}));

// ---- Recovery on its own ----------------------------------------------------------------------------------------------------------------

test('when to recover: once for markets that open together, rested between actions, a hole tried a few times, and an hour\'s ceiling', () => {
  const s = new RecoverySchedule(AUTO_RECOVERY, () => 0);
  s.opened('a', BASE); s.opened('b', BASE + 2_000);
  assert.equal(s.take(BASE + 3_999), null);
  const first = s.take(BASE + 4_000)!; assert.deepEqual([...first], [['a', 1], ['b', 1]]);
  s.done(first, true, ['a'], BASE + 10_000);
  assert.equal(s.take(BASE + 60_000), null, 'rested');
  const second = s.take(BASE + 75_000)!; assert.deepEqual([...second], [['a', 2]]);
  s.done(second, true, ['a'], BASE + 80_000);
  const third = s.take(BASE + 200_000)!; assert.deepEqual([...third], [['a', 3]]);
  s.done(third, true, ['a'], BASE + 210_000);
  assert.equal(s.take(BASE + 900_000), null, 'three tries, then it stays a hole');
  // A feed that comes and goes every ten seconds for an hour.
  const f = new RecoverySchedule(AUTO_RECOVERY, () => 0.5); let actions = 0;
  for (let t = 0; t < 3_600_000; t += 1_000) { if (t % 10_000 === 0) f.opened('a', BASE + t); const got = f.take(BASE + t); if (got) { actions++; f.done(got, true, ['a'], BASE + t); } }
  assert.equal(actions, AUTO_RECOVERY.perHour);
});

test('after a restart only the hole since the last held trade is asked for: trades whose ids are forgotten are never read back', () => {
  const gap = { from: BASE, to: BASE + MINUTE, before: { id: '10', t: BASE - 200 }, after: null };
  assert.deepEqual(holesSince([gap], BASE - 200 + 799, BASE + MINUTE), [gap], 'closed cleanly: joined at the last trade');
  assert.deepEqual(holesSince([gap], BASE + 20_000, BASE + MINUTE), [{ from: BASE + 20_001, to: BASE + MINUTE, before: null, after: null }], 'trades were taken past the stretch');
  assert.deepEqual(holesSince([gap], BASE + 2 * MINUTE, BASE + 3 * MINUTE), [], 'a hole of the earlier session');
  assert.deepEqual(holesSince([gap], BASE + 2 * MINUTE, BASE), [gap], 'a hole of this session: its ids are known');
});

test('fills read back from history never push out the ids of live ones: one a feed sends again still counts once', () => {
  const f = new FootprintRecorder(null, () => BASE + MINUTE), row = (id: number) => ({ instrumentId: 'x', tradeId: String(id), side: 'buy', price: 100, notionalUsd: 100, sourceTimestamp: BASE + (id % 1_000) });
  assert.equal(f.ingest([row(1), row(2)]), 2);
  assert.equal(f.ingest(Array.from({ length: 35_000 }, (_, i) => row(100 + i)), undefined, true), 35_000);
  assert.equal(f.ingest([row(1), row(2)]), 0);
});

/** An OKX-shaped history: a trade every 200 ms, ids by time. */
const history = (clock: { now: number }, asked: string[], fail: () => boolean = () => false): HistoryFetch => async request => {
  asked.push(request.url); if (fail()) return { ok: false, status: 503, body: null };
  const after = new URL(request.url).searchParams.get('after'), top = after ? Number(after) - 100_000 - 1 : Math.floor((clock.now - BASE) / 200);
  return { ok: true, status: 200, body: { code: '0', data: Array.from({ length: 100 }, (_, i) => top - i).filter(n => n >= -9_000).map(n => ({ tradeId: String(n + 100_000), px: '81000', sz: '1', side: n % 2 ? 'buy' : 'sell', ts: String(BASE + n * 200) })) } };
};
const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

test('on opening, on waking and after a reconnect the hole is filled without being asked, each trade once; a hole no one can fill stays one', () => withClock(async clock => {
  const fake = new Fake('okx', 'OKX', 'BTC-USDT-SWAP'), asked: string[] = [], ranges: [number, number][] = [];
  let down = false;
  const fetcher = history(clock, asked, () => down), ids = (n: number): number => n + 100_000;
  // The pages are asked for by their id: the fake's own ids are the history's.
  const engine = new Engine({ venues: [venue('okx', 'OKX', () => ({ book: fake, feeds: [] }))], now: () => clock.now, historyFetch: fetcher, autoRecovery: { ...AUTO_RECOVERY, lookbackMs: 5 * MINUTE }, ...offline });
  engine.onAutoRecovered = (from, to) => ranges.push([from, to]);
  engine.select(['okx']); const id = fake.instrumentId;
  const run = async (ms: number, alive = true): Promise<void> => { for (const end = clock.now + ms; clock.now < end; clock.now += 200) { fake.onMessage(); if (alive) fake.trade(ids((clock.now - BASE) / 200), clock.now); engine.step(clock.now); if (clock.now % 1_000 === 0) await settle(); } };
  const usd = (from: number, to: number): number => Math.round(engine.footprint(id, MINUTE, from, to, 1).bars.reduce((s, b) => s + b.buyUsd + b.sellUsd, 0));
  await run(20_000); assert.equal(asked.length, 0, 'not before it is told to');
  engine.autoRecover(); await run(20_000);
  assert.ok(asked.length > 0 && asked.length <= 20, `${asked.length} pages on opening`); assert.equal(ranges.length, 1);
  // Asleep: no pass, no trade, for a minute; then a socket that fails for ten seconds.
  await run(70_000); const slept = clock.now; asked.length = 0;
  clock.now += MINUTE; await run(20_000);
  assert.ok(asked.length > 0, 'the wake asked'); assert.deepEqual(engine.tradeCoverage.gaps(id, slept - 10_000, clock.now - 1_000), []);
  await run(70_000); const lost = clock.now; asked.length = 0;
  fake.state = 'error'; for (let i = 0; i < 50; i++) { clock.now += 200; engine.step(clock.now); }
  fake.state = 'connecting'; await run(20_000);
  assert.ok(asked.length > 0, 'the reconnect asked'); assert.deepEqual(engine.tradeCoverage.gaps(id, lost - 10_000, clock.now - 1_000), []);
  // A whole minute that was slept through holds its 300 trades of $810, once each.
  const minute = Math.ceil(slept / MINUTE) * MINUTE - MINUTE; assert.equal(usd(minute, minute + MINUTE), 300 * 810);
  // The venue's history fails: the hole stays, after a few tries and no more.
  await run(70_000); down = true; asked.length = 0; const third = clock.now;
  clock.now += 30_000; await run(6 * MINUTE);
  assert.equal(asked.length, AUTO_RECOVERY.actions); assert.equal(engine.tradeCoverage.gaps(id, third - 5_000, clock.now - 1_000).length, 1, 'still marked as a hole');
}));

for (const flowFirst of [true, false]) test(`a hole's flow that comes ${flowFirst ? 'before' : 'after'} its trades are read back, alone (a phone's older hours), counts once`, () => withClock(async clock => {
  const fake = new Fake('okx', 'OKX', 'BTC-USDT-SWAP'), engine = new Engine({ venues: [venue('okx', 'OKX', () => ({ book: fake, feeds: [] }))], now: () => clock.now, historyFetch: history(clock, []), autoRecovery: { ...AUTO_RECOVERY, lookbackMs: 5 * MINUTE }, ...offline });
  engine.select(['okx']); const id = fake.instrumentId;
  const run = async (ms: number): Promise<void> => { for (const end = clock.now + ms; clock.now < end; clock.now += 200) { fake.onMessage(); fake.trade((clock.now - BASE) / 200 + 100_000, clock.now); engine.step(clock.now); if (clock.now % 1_000 === 0) await settle(); } };
  engine.autoRecover(); await run(150_000);
  // Two minutes asleep: one of them whole, 300 trades of $810, of which the recorded history has the flow.
  const minute = BASE + 3 * MINUTE; clock.now += 2 * MINUTE;
  const flow = { inst: id, t: minute, buy: Float32Array.from({ length: 60 }, (_, i) => (i % 2 ? 3 : 2) * 810), sell: Float32Array.from({ length: 60 }, (_, i) => (i % 2 ? 2 : 3) * 810), px: new Float32Array(60).fill(81_000) };
  const late = () => engine.lateRows({ footprint: [], prints: [], flow: [flow], liquidations: [], oi: [], absorption: [], coverage: [] }, async () => {});
  if (flowFirst) await late();
  await run(20_000);
  if (!flowFirst) await late();
  const sum = (from: number): number => { const f = engine.flow([id], from, from + MINUTE).instruments[0]!; return Math.round([...f.buy, ...f.sell].reduce((a, b) => a + b, 0)); };
  assert.equal(sum(minute), 300 * 810);
  assert.equal(sum(minute - MINUTE), 300 * 810, 'the minute the hole began in: live trades and those read back, together');
  assert.equal(Math.round(engine.footprint(id, MINUTE, minute, minute + MINUTE, 1).bars.reduce((s, b) => s + b.buyUsd + b.sellUsd, 0)), 300 * 810);
}));
