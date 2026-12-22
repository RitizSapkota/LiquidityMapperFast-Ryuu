import test from 'node:test';
import assert from 'node:assert/strict';
import { BookConnector } from '../src/shared/connector.ts';
import { Engine } from '../src/shared/engine.ts';
import { TradeWatch } from '../src/shared/feed-health.ts';
import type { HistoryFetch } from '../src/shared/recovery.ts';
import { heldOf, importHistory } from '../src/app/browser/history-import.ts';

/**
 * A phone's older flow hours (`importHistory` `only: 'flow'`, browser/feeds.worker.ts `runExtendFlow`) and the holes an engine fills on its own
 * (`Engine.autoRecover`), together: an hour file as the service writes it, through the import, into an engine with a hole in that hour. Every
 * minute's flow is its trades counted once, whichever of the two comes first.
 */
const MINUTE = 60_000, HOUR = 3_600_000, H = Date.UTC(2026, 11, 21, 11), START = H + 55 * MINUTE, EVERY = 200, USD = 810, WHOLE = MINUTE / EVERY * USD;

class Fake extends BookConnector {
  readonly id = 'okx'; readonly name = 'OKX'; readonly symbol = 'BTC-USDT-SWAP'; readonly quote = 'USDT'; readonly marketType = 'perpetual' as const;
  protected override watchTrades() { return new TradeWatch(); }
  override start(): void { this.state = 'connecting'; this.trades!.opened(Date.now()); this.trades!.answered(Date.now()); }
  override stop(): void { this.state = 'stopped'; }
  protected url() { return 'ws://127.0.0.1:1'; }
  protected open() {}
  onMessage() { this.replace(this.bids, [[80_990, 5]]); this.replace(this.asks, [[81_010, 5]]); this.touch(); }
  trade(id: number, t: number) { this.emitTrade({ tradeId: String(id), side: id % 2 ? 'buy' : 'sell', price: 81_000, amount: 0.01, notionalUsd: USD, t }); }
}
const idAt = (t: number): number => 100_000 + (t - START) / EVERY;

/** The hour's file (`decodeHour`): the flow of its last five minutes, second by second, of the same trades the exchange has. */
function hourFile(inst: string): ArrayBuffer {
  const name = new TextEncoder().encode(inst), size = 2 + name.length + 8 + 720, out = new Uint8Array(16 + 5 * (4 + size)), v = new DataView(out.buffer);
  v.setUint32(0, 0x484c4d43, false); v.setUint16(4, 1, true); v.setBigInt64(8, BigInt(H), true);
  for (let m = 0, at = 16; m < 5; m++, at += 4 + size) {
    const t = START + m * MINUTE; let p = at + 4;
    v.setUint32(at, size, true); out[p] = 2; out[p + 1] = name.length; out.set(name, p + 2); p += 2 + name.length;
    v.setBigInt64(p, BigInt(t), true); p += 8;
    for (let s = 0; s < 60; s++) {
      let buy = 0; for (let i = 0; i < 5; i++) if (idAt(t + s * 1_000 + i * EVERY) % 2) buy += USD;
      v.setFloat32(p + s * 4, buy, true); v.setFloat32(p + 240 + s * 4, 5 * USD - buy, true); v.setFloat32(p + 480 + s * 4, 81_000, true);
    }
  }
  return out.buffer;
}

for (const flowFirst of [true, false]) test(`a phone's older flow read ${flowFirst ? 'before' : 'after'} a hole of that hour is filled counts every trade once`, async () => {
  const realNow = Date.now, realTimeout = globalThis.setTimeout, clock = { now: START }; Date.now = () => clock.now;
  globalThis.setTimeout = ((fn: () => void) => { setImmediate(fn); return { unref() {} }; }) as unknown as typeof setTimeout;
  const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  try {
    const fake = new Fake(); let asked = 0;
    const historyFetch: HistoryFetch = async request => {
      asked++;
      const after = new URL(request.url).searchParams.get('after'), top = after ? Number(after) - 1 : Math.floor(idAt(clock.now));
      return { ok: true, status: 200, body: { code: '0', data: Array.from({ length: 100 }, (_, i) => top - i).map(n => ({ tradeId: String(n), px: '81000', sz: '1', side: n % 2 ? 'buy' : 'sell', ts: String(START + (n - 100_000) * EVERY) })) } };
    };
    const engine = new Engine({ venues: [{ id: 'okx', name: 'OKX', kind: 'perp', recommended: true, listed: true, probe: null, make: () => ({ book: fake, feeds: [] }) }], now: () => clock.now, historyFetch, ping: async () => true, get: async () => { throw new Error('offline'); } });
    engine.select(['okx']); const id = fake.instrumentId;
    const run = async (ms: number): Promise<void> => { for (const end = clock.now + ms; clock.now < end; clock.now += EVERY) { fake.onMessage(); fake.trade(idAt(clock.now), clock.now); engine.step(clock.now); if (clock.now % 1_000 === 0) await settle(); } };
    const extend = async (): Promise<void> => {
      const file = hourFile(id), taken: number[] = [];
      const done = await importHistory({ url: 'https://history.example/v1', held: heldOf([], []), since: H, now: clock.now, only: 'flow', add: () => 0,
        addRows: async rows => { assert.deepEqual([rows.footprint.length, rows.coverage.length], [0, 0]); taken.push(rows.flow.length); await engine.lateRows(rows as unknown as Parameters<Engine['lateRows']>[0], async () => {}); return rows.flow.length; },
        fetcher: async url => { const hit = url.endsWith('/latest.json') || url.endsWith(`/${H}.bin`); return { ok: hit, status: hit ? 200 : 404, headers: { get: () => null }, json: async () => ({ v: 1, coin: 'BTC', first: H, last: H, open: null, steps: { [id]: 10 } }), arrayBuffer: async () => file.slice(0) }; } });
      if (done.rest) await done.rest;
      assert.deepEqual(taken, [5], 'the hour came in, its flow alone');
    };
    engine.autoRecover(); await run(150_000);
    const before = asked;
    clock.now += 3 * MINUTE;   // asleep from 11:57:30 to 12:00:30
    if (flowFirst) await extend();
    await run(30_000);
    if (!flowFirst) await extend();
    assert.ok(asked > before, 'the hole was asked of the exchange');
    for (let t = START + MINUTE; t < H + HOUR + MINUTE; t += MINUTE) {
      const f = engine.flow([id], t, t + MINUTE).instruments[0]!, bars = engine.footprint(id, MINUTE, t, t + MINUTE, 1).bars;
      assert.equal(Math.round([...f.buy, ...f.sell].reduce((a, b) => a + b, 0)), WHOLE, `flow of ${new Date(t).toISOString()}`);
      assert.equal(Math.round(bars.reduce((s, b) => s + b.buyUsd + b.sellUsd, 0)), WHOLE, `footprint of ${new Date(t).toISOString()}`);
    }
  } finally { Date.now = realNow; globalThis.setTimeout = realTimeout; }
});
