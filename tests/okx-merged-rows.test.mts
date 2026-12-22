import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/shared/engine.ts';
import type { CoverageRow, CoverageStore } from '../src/shared/coverage.ts';
import type { FootprintMinuteRow, FootprintStore } from '../src/shared/footprint.ts';
import type { FlowMinuteRow, FlowStore } from '../src/shared/flow.ts';
import { AUTO_RECOVERY, firstFillId, historySource, runRecovery, type HistoryFetch, type RecoveryJob } from '../src/shared/recovery.ts';
import { OkxConnector, OkxSpotConnector, type BrowserVenue } from '../src/shared/venues.ts';

/**
 * OKX's live row can stand for several fills: it names the last one and how many there were, while the history lists each. A gap is joined
 * at the row's first fill, so the ones the row already counted are not read back and counted again.
 */
const BASE = Date.UTC(2026, 11, 22, 9, 0, 0), MINUTE = 60_000, STEP = 200, FILLS = 3;
/** Row n (one every 200 ms) is the fills 3n+1 to 3n+3 past this id, each of size 1 at 81,000. */
const ID0 = 3_001_000_000, lastOf = (n: number): number => ID0 + FILLS * (n + 1);

type Okx = (OkxConnector | OkxSpotConnector) & { beat(): void };
const hushed = (spot: boolean): Okx => {
  const c = new (spot ? OkxSpotConnector : OkxConnector)() as Okx;
  c.start = function (this: Okx) { this.state = 'connecting'; };
  c.stop = function (this: Okx) { this.state = 'stopped'; };
  return c;
};
async function withClock(run: (clock: { now: number }) => Promise<void>): Promise<void> {
  const real = Date.now, timeout = globalThis.setTimeout, clock = { now: BASE }; Date.now = () => clock.now;
  globalThis.setTimeout = ((fn: () => void) => { setImmediate(fn); return { unref() {} }; }) as unknown as typeof setTimeout;
  try { await run(clock); } finally { Date.now = real; globalThis.setTimeout = timeout; }
}
const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
function stores() {
  const cover = new Map<string, CoverageRow>(), foot = new Map<string, FootprintMinuteRow>(), flow = new Map<string, FlowMinuteRow>();
  const coverage: CoverageStore = { load: () => structuredClone([...cover.values()]), save: list => { for (const r of list) cover.set(`${r.inst}|${r.from}`, structuredClone(r)); }, close: () => {} };
  const footprint: FootprintStore = { load: () => structuredClone([...foot.values()]), save: list => { for (const r of list) foot.set(`${r.inst}|${r.t}`, structuredClone(r)); }, close: () => {} };
  const flows: FlowStore = { load: () => structuredClone([...flow.values()]), save: list => { for (const r of list) flow.set(`${r.inst}|${r.t}`, structuredClone(r)); }, close: () => {} };
  return { coverage, footprint, flow: flows, cover };
}

for (const spot of [false, true]) for (const clean of [true, false]) test(`${spot ? 'spot' : 'perp'}: rows of several fills either side of a gap count once, before and after a reload (${clean ? 'closed' : 'killed'})`, () => withClock(async clock => {
  const id = spot ? 'okxspot' : 'okx', held = stores(), asked: string[] = [];
  const history: HistoryFetch = async request => {
    const url = new URL(request.url), after = url.searchParams.get('after'); asked.push(url.searchParams.get('instId')!);
    const top = after ? Number(after) - 1 : lastOf(Math.floor((clock.now - BASE) / STEP));
    return { ok: true, status: 200, body: { code: '0', data: Array.from({ length: 100 }, (_, i) => { const fill = top - i, n = Math.floor((fill - ID0 - 1) / FILLS); return { tradeId: String(fill), px: '81000', sz: '1', side: n % 2 ? 'buy' : 'sell', ts: String(BASE + n * STEP) }; }) } };
  };
  const open = () => {
    const okx = hushed(spot), venues: BrowserVenue[] = [{ id, name: 'OKX', kind: spot ? 'spot' : 'perp', recommended: true, listed: true, probe: null, make: () => ({ book: okx, feeds: [] }) }];
    const engine = new Engine({ venues, now: () => clock.now, ping: async () => true, get: async () => { throw new Error('offline'); }, historyFetch: history, autoRecovery: { ...AUTO_RECOVERY, lookbackMs: 5 * MINUTE }, coverage: held.coverage, footprint: held.footprint, flow: held.flow });
    engine.select([id]); engine.autoRecover();
    const send = (n: number): void => okx.onMessage(JSON.stringify({ arg: { channel: 'trades', instId: okx.symbol }, data: [{ instId: okx.symbol, tradeId: String(lastOf(n)), px: '81000', sz: String(FILLS), side: n % 2 ? 'buy' : 'sell', ts: String(BASE + n * STEP), count: String(FILLS) }] }));
    const book = (): void => okx.onMessage(JSON.stringify({ arg: { channel: 'books', instId: okx.symbol }, action: 'snapshot', data: [{ bids: [['80990', '5', '0', '1']], asks: [['81010', '5', '0', '1']], ts: String(clock.now), seqId: 1, prevSeqId: -1 }] }));
    const run = async (ms: number): Promise<void> => { for (const end = clock.now + ms; clock.now < end; clock.now += STEP) { book(); send((clock.now - BASE) / STEP); engine.step(clock.now); if (clock.now % 1_000 === 0) await settle(); } };
    return { engine, okx, run, send, book };
  };
  const unit = spot ? 81_000 : 810, whole = MINUTE / STEP * FILLS * unit;
  const check = (engine: Engine, inst: string, minutes: readonly number[], when: string): void => { for (const m of minutes) {
    const from = BASE + m * MINUTE, usd = engine.footprint(inst, MINUTE, from, from + MINUTE, 1).bars.reduce((s, b) => s + b.buyUsd + b.sellUsd, 0), f = engine.flow([inst], from, from + MINUTE).instruments[0]!;
    assert.equal(Math.round(usd), whole, `${when}: footprint of minute ${m}`);
    assert.equal(Math.round([...f.buy, ...f.sell].reduce((a, b) => a + b, 0)), whole, `${when}: flow of minute ${m}`);
  } };

  const one = open(), inst = one.okx.instrumentId;
  await one.run(80_000);
  // The feed is gone for eight seconds. The first rows after it come before the pass that finds the feed live: no stretch names them.
  one.okx.state = 'error'; for (let i = 0; i < 40; i++) { clock.now += STEP; one.engine.step(clock.now); }
  one.okx.state = 'connecting'; one.book(); for (let i = 0; i < 3; i++) { one.send((clock.now - BASE) / STEP); clock.now += STEP; }
  await one.run(2 * MINUTE + 12_000);
  assert.ok(asked.length > 0, 'the gap was asked for'); check(one.engine, inst, [1, 2], 'after the reconnect');
  if (clean) one.engine.flush();
  asked.length = 0; clock.now += 7_000;
  const at = Math.floor((clock.now - BASE) / MINUTE), two = open(); await two.run(2 * MINUTE);
  assert.ok(asked.length > 0, 'the reload asked'); check(two.engine, inst, [1, 2, 3, at], 'after the reload');
  assert.ok([...held.cover.values()].filter(r => r.first).every(r => r.first!.exact), 'the record says its seams are first fills');
}));

const seam = (n: number) => ({ id: String(lastOf(n)), t: BASE + n * STEP });
test('a record from before this names a row by its last fill: the row is left out whole, the rows before it are read', async () => {
  const source = historySource('okx', { symbol: 'BTC-USDT-SWAP', unit: 1, contract: 0.01 })!;
  const fetcher: HistoryFetch = async request => { const top = Number(new URL(request.url).searchParams.get('after')) - 1; return { ok: true, status: 200, body: { code: '0', data: Array.from({ length: 100 }, (_, i) => ({ tradeId: String(top - i), px: '81000', sz: '1', side: 'buy', ts: String(BASE + Math.floor((top - i - ID0 - 1) / FILLS) * STEP) })) } }; };
  const job = (after: RecoveryJob['after']): RecoveryJob => ({ id: 'okx:BTC-USDT-SWAP', source, window: 0, from: BASE + 10 * STEP, to: BASE + 15 * STEP, before: seam(9), after });
  const ids = async (after: RecoveryJob['after']): Promise<number[]> => (await runRecovery([job(after)], fetcher, { sleep: async () => {} })).results[0]!.rows.map(r => Number(r.tradeId) - ID0);
  const missed = Array.from({ length: 15 }, (_, i) => 31 + i);
  assert.deepEqual(await ids(seam(15)), missed, 'an older record');
  assert.deepEqual(await ids({ id: String(lastOf(15) - FILLS + 1), t: BASE + 15 * STEP, exact: true }), missed, 'a new one');
});

test('the first fill of a row, and a row that does not say how many it stands for', () => {
  assert.equal(firstFillId('3001000010', '4'), '3001000007'); assert.equal(firstFillId('3001000010', '1'), '3001000010');
  assert.equal(firstFillId('9007199254740995', 2), '9007199254740994');
  for (const count of [undefined, '', '0', 'x', '1.5']) assert.equal(firstFillId('3001000010', count), null, String(count));
  assert.equal(firstFillId('abc', '2'), null);
});
