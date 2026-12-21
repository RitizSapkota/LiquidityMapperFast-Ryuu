import test from 'node:test';
import assert from 'node:assert/strict';
import { Cadence, TRADE_ACK_MS, TRADE_CHECK_MS, TRADE_SILENCE_MS, TradeWatch } from '../src/shared/feed-health.ts';
import { STEADY_MS } from '../src/shared/connector.ts';
import { BYBIT_REST, BinancePerpTrades, BitgetConnector, BybitConnector, CoinbaseConnector, DeribitConnector, HyperliquidConnector, MexcConnector, OkxConnector } from '../src/shared/venues.ts';
import { useBinanceRoutes } from '../src/shared/binance-routes.ts';
import type { BookConnector } from '../src/shared/connector.ts';

const T0 = 1_800_000_000_000, MINUTE = 60_000;

class FakeSocket {
  static all: FakeSocket[] = [];
  binaryType = ''; sent: Record<string, unknown>[] = []; closed = false;
  onopen: (() => void) | null = null; onmessage: ((event: { data: unknown }) => void) | null = null; onerror: (() => void) | null = null; onclose: (() => void) | null = null;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(payload: string): void { try { this.sent.push(JSON.parse(payload) as Record<string, unknown>); } catch { /* a bare "ping" */ } }
  close(): void { this.closed = true; }
  say(frame: unknown): void { this.onmessage?.({ data: JSON.stringify(frame) }); }
}
interface Net { sockets: FakeSocket[]; clock: { now: number }; delays: number[]; retry(): void }
/** Sockets, the clock and the timers in the test's hands: a pause runs only when the test says (`retry`), and what it was is kept in `delays`. */
function withNet(run: (net: Net) => void): void {
  const real = { socket: globalThis.WebSocket, fetch: globalThis.fetch, now: Date.now, timeout: globalThis.setTimeout, interval: globalThis.setInterval };
  const clock = { now: T0 }, delays: number[] = [];
  let pending: (() => void) | null = null;
  FakeSocket.all = [];
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  globalThis.fetch = (() => new Promise(() => {})) as typeof fetch;
  Date.now = () => clock.now;
  globalThis.setTimeout = ((fn: () => void, ms: number) => { pending = fn; delays.push(ms); return { unref() {} }; }) as unknown as typeof setTimeout;
  globalThis.setInterval = (() => ({ unref() {} })) as unknown as typeof setInterval;
  try { run({ sockets: FakeSocket.all, clock, delays, retry: () => { const fn = pending; pending = null; fn?.(); } }); }
  finally { globalThis.WebSocket = real.socket; globalThis.fetch = real.fetch; Date.now = real.now; globalThis.setTimeout = real.timeout; globalThis.setInterval = real.interval; FakeSocket.all = []; }
}

/** Every exchange that sends its book and its trades on one socket, with the frames each sent when asked (measured 2026-12-21). */
interface Shared { name: string; make(): BookConnector; book(s: FakeSocket, n: number): void; yes(s: FakeSocket): void; no?(s: FakeSocket): void; trade(s: FakeSocket, id: number, t: number): void; asked(s: FakeSocket): number }
const okx = { channel: 'trades', instId: 'BTC-USDT-SWAP' }, bitget = { instType: 'USDT-FUTURES', channel: 'trade', instId: 'BTCUSDT' };
const has = (word: string, ...more: string[]) => (s: FakeSocket): number => s.sent.filter(f => { const text = JSON.stringify(f); return [word, ...more].every(w => text.includes(w)) && !text.includes('nsub'); }).length;
const SHARED: Shared[] = [
  { name: 'OKX', make: () => new OkxConnector(), book: (s, n) => s.say({ arg: { channel: 'books', instId: okx.instId }, action: n ? 'update' : 'snapshot', data: [{ seqId: n + 1, prevSeqId: n || -1, bids: [['99', '1', '0', '1']], asks: [['101', '1', '0', '1']] }] }),
    yes: s => s.say({ event: 'subscribe', arg: okx, connId: 'a' }), no: s => s.say({ event: 'error', msg: "Subscribe failed, wrong URL or channel:trades,instId:BTC-USDT-SWAP doesn't exist. Please use the correct URL, channel and parameters referring to API document.", code: '60018', connId: 'a' }),
    trade: (s, id, t) => s.say({ arg: okx, data: [{ tradeId: String(id), px: '100', sz: '1', side: 'buy', ts: String(t) }] }), asked: has('"trades"') },
  { name: 'Bitget', make: () => new BitgetConnector(), book: (s, n) => s.say({ arg: { ...bitget, channel: 'books' }, action: n ? 'update' : 'snapshot', data: [{ seq: n + 1, pseq: n, bids: [['99', '1']], asks: [['101', '1']] }] }),
    yes: s => s.say({ event: 'subscribe', arg: bitget }), no: s => s.say({ event: 'error', arg: bitget, code: 30001, msg: "channel:trade doesn't exist", op: 'subscribe' }),
    trade: (s, id, t) => s.say({ arg: bitget, action: 'update', data: [{ tradeId: String(id), price: '100', size: '1', side: 'buy', ts: String(t) }] }), asked: has('"trade"') },
  { name: 'Deribit', make: () => new DeribitConnector(), book: (s, n) => s.say({ params: { channel: 'book.BTC-PERPETUAL.100ms', data: { type: n ? 'change' : 'snapshot', change_id: n + 1, prev_change_id: n, bids: [['new', 99, 10]], asks: [['new', 101, 10]] } } }),
    yes: s => s.say({ jsonrpc: '2.0', id: s.sent.some(f => f.id === 3) ? 3 : 1, result: ['trades.BTC-PERPETUAL.100ms', 'book.BTC-PERPETUAL.100ms'] }), no: s => s.say({ jsonrpc: '2.0', id: 1, result: ['book.BTC-PERPETUAL.100ms'] }),
    trade: (s, id, t) => s.say({ params: { channel: 'trades.BTC-PERPETUAL.100ms', data: [{ trade_id: String(id), price: 100, amount: 10, timestamp: t, direction: 'buy' }] } }), asked: has('"trades.') },
  { name: 'Hyperliquid', make: () => new HyperliquidConnector(), book: s => s.say({ channel: 'l2Book', data: { coin: 'BTC', levels: [[{ px: '99', sz: '1', n: 1 }], [{ px: '101', sz: '1', n: 1 }]] } }),
    yes: s => { s.say({ channel: 'subscriptionResponse', data: { method: 'subscribe', subscription: { type: 'trades', coin: 'BTC' } } }); s.say({ channel: 'trades', data: [{ coin: 'BTC', px: '100', sz: '1', side: 'B', time: T0 - 3_600_000, tid: 1, hash: '0x1' }] }); },
    no: s => s.say({ channel: 'error', data: 'Invalid subscription {"type":"trades","coin":"BTC"}' }),
    trade: (s, id, t) => s.say({ channel: 'trades', data: [{ coin: 'BTC', px: '100', sz: '1', side: 'B', time: t, tid: id, hash: '0x1' }] }), asked: has('"trades"') },
  { name: 'MEXC', make: () => new MexcConnector(), book: s => s.say({ channel: 'push.depth.full', symbol: 'BTC_USDT', data: { bids: [[99, 1, 1]], asks: [[101, 1, 1]] } }), yes: s => s.say({ channel: 'rs.sub.deal', data: 'success' }),
    trade: (s, id, t) => s.say({ channel: 'push.deal', symbol: 'BTC_USDT', data: { p: 100, v: 1, T: 1, t, i: String(id) } }), asked: has('sub.deal') },
  { name: 'Coinbase', make: () => new CoinbaseConnector(), book: (s, n) => s.say(n ? { type: 'l2update', changes: [['buy', '99', String(1 + n % 5)]] } : { type: 'snapshot', bids: [['99', '1']], asks: [['101', '1']] }),
    yes: s => s.say({ type: 'subscriptions', channels: [{ name: 'heartbeat' }, { name: 'matches', product_ids: ['BTC-USD'] }] }),
    trade: (s, id, t) => s.say({ type: 'match', trade_id: id, side: 'sell', size: '1', price: '100', time: new Date(t).toISOString() }), asked: has('matches') },
];

test('a pace: a silence is judged by the market\'s own waits, a burst is no pace, and a stall is no wait', () => {
  const busy = new Cadence(); for (let t = 0; t <= 300_000; t += 1_000) busy.mark(T0 + t);
  assert.equal(busy.limit(60_000, 300_000), 60_000, 'a busy market: the least');
  const quiet = new Cadence(); for (let i = 0; i <= 30; i++) quiet.mark(T0 + i * 4 * MINUTE);
  assert.equal(quiet.limit(60_000, 300_000), 80 * MINUTE, 'a trade every four minutes: twenty of its waits');
  const burst = new Cadence(); for (let i = 0; i < 500; i++) burst.mark(T0 + i);
  assert.equal(burst.known, false, 'five hundred trades in half a second say nothing about the next minute');
  const stalled = new Cadence(); stalled.mark(T0); stalled.pause(); stalled.mark(T0 + 3_600_000);
  assert.equal(stalled.limit(60_000, 300_000), 300_000, 'an hour asleep is not an hour without a trade');
});

for (const v of SHARED) {
  test(`${v.name}: trades that stop while the book goes on are down, asked for again on the same socket, and live again with a trade`, () => withNet(({ sockets, clock }) => {
    const c = v.make(); c.start(); const s = sockets[0]!; s.onopen!();
    let n = 0;
    const second = (trade: boolean): void => { clock.now += 1_000; v.book(s, n); n++; if (trade) v.trade(s, n, clock.now); if (n % 5 === 0) c.check(clock.now); };
    v.book(s, n++); v.yes(s);
    assert.equal(c.state, 'live'); assert.equal(c.tradesLive, true, 'the exchange confirmed them');
    for (let i = 0; i < 200; i++) second(true);
    const last = c.lastTradeAt, asked = v.asked(s);
    assert.equal(c.trades!.lastTrade, last);
    for (let i = 0; i < 70; i++) second(false);
    assert.equal(c.state, 'live', 'the book goes on, on the same socket'); assert.equal(sockets.length, 1); assert.equal(c.failures, 0);
    assert.equal(c.tradesLive, false, 'a minute without a trade where one came every second');
    assert.equal(c.tradesThrough, last, 'and only the time up to the last trade was listened to');
    assert.equal(v.asked(s), asked + 1, 'asked for again');
    v.yes(s);
    assert.equal(c.tradesLive, false, 'the exchange said yes before the silence too: only a trade proves it over');
    clock.now += 1_000; v.trade(s, 9_999, clock.now);
    assert.equal(c.tradesLive, true); assert.equal(c.trades!.trouble, null);
    c.stop();
  }));

  test(`${v.name}: a quiet market is never called dead, reconnected, or left unwatched`, () => withNet(({ sockets, clock }) => {
    const c = v.make(); c.start(); const s = sockets[0]!; s.onopen!();
    let n = 0; v.book(s, n++); v.yes(s);
    const before = v.asked(s);
    // Three hours of a book that moves and not one trade; the exchange answers whenever it is asked.
    for (let i = 0; i < 3 * 3_600 / 5; i++) { clock.now += 5_000; v.book(s, n++); const was = v.asked(s); c.check(clock.now); if (v.asked(s) > was) v.yes(s); assert.equal(c.tradesLive, true); }
    assert.equal(sockets.length, 1); assert.equal(c.failures, 0);
    const checks = v.asked(s) - before;
    assert.ok(checks >= 5 && checks <= 12, `the subscription is checked now and then, less and less often (${checks})`);
    c.stop();
  }));

  test(`${v.name}: a book that froze while its trades go on is not drawn, and is read again`, () => withNet(({ sockets, clock }) => {
    const c = v.make(); c.start(); const s = sockets[0]!; s.onopen!();
    let n = 0; v.book(s, n++); v.yes(s);
    for (let i = 0; i < 60; i++) { clock.now += 1_000; v.book(s, n++); v.trade(s, n, clock.now); }
    for (let i = 0; i < 31; i++) { clock.now += 1_000; v.trade(s, 1_000 + i, clock.now); }
    assert.equal(c.lastTradeAt, clock.now); assert.equal(c.valued(clock.now), null, 'the trades say nothing about the book');
    c.check(clock.now); assert.equal(c.state, 'error');
    c.stop();
  }));

  if (v.no) test(`${v.name}: refused trades are down at once, asked for again with growing pauses, and the book is kept`, () => withNet(({ sockets, clock }) => {
    const c = v.make(); c.start(); const s = sockets[0]!; s.onopen!();
    let n = 0; v.book(s, n++); v.no!(s);
    assert.equal(c.state, 'live'); assert.equal(c.tradesLive, false); assert.match(c.trades!.trouble ?? '', /refused/);
    const from = v.asked(s), times: number[] = [];
    for (let i = 0; i < 3_600 / 5; i++) { clock.now += 5_000; v.book(s, n++); const was = v.asked(s); c.check(clock.now); if (v.asked(s) > was) { times.push(clock.now); if (v.name !== 'Deribit') v.no!(s); else s.say({ jsonrpc: '2.0', id: 3, result: [] }); } }
    assert.equal(sockets.length, 1, 'a new socket would be refused the same: the book is not given up for it'); assert.equal(c.failures, 0);
    assert.ok(v.asked(s) - from >= 5 && v.asked(s) - from <= 25, `an hour of refusals is ${times.length} requests`);
    v.yes(s); assert.equal(c.tradesLive, true, 'accepted at last');
    c.stop();
  }));
}

test('a subscription the exchange never answers is down after a while, and one new socket is tried once asking again has not helped', () => withNet(({ sockets, clock, retry }) => {
  const v = SHARED[0]!, c = v.make(); c.start(); sockets[0]!.onopen!();
  let n = 0; v.book(sockets[0]!, n++);
  c.check(clock.now + TRADE_ACK_MS - 1); assert.equal(c.trades!.state, 'waiting');
  for (let i = 0; i < 60 && sockets.length < 2; i++) { clock.now += 5_000; v.book(sockets[0]!, n++); c.check(clock.now); if (c.failures) retry(); }
  assert.equal(sockets.length, 2); assert.equal(c.trades!.state, 'down'); assert.ok(v.asked(sockets[0]!) >= 4);
  sockets[1]!.onopen!(); n = 0; v.book(sockets[1]!, n++);
  for (let i = 0; i < 700; i++) { clock.now += 5_000; v.book(sockets[1]!, n++); c.check(clock.now); }
  assert.equal(sockets.length, 2, 'once: the book is not dropped again and again for it'); assert.equal(c.state, 'live');
  c.stop();
}));

test('a refused book ends the connection, a refused extra channel does not', () => withNet(({ sockets }) => {
  const c = new OkxConnector(), warn = console.warn; console.warn = () => {};
  try {
    c.start(); const s = sockets[0]!; s.onopen!(); SHARED[0]!.book(s, 0);
    s.say({ event: 'error', msg: "wrong URL or channel:open-interest,instId:X doesn't exist.", code: '60018' });
    assert.equal(c.state, 'live');
    s.say({ event: 'error', msg: "wrong URL or channel:books,instId:X doesn't exist.", code: '60018' });
    assert.equal(c.state, 'error'); assert.match(c.lastFailure ?? '', /subscription refused/);
  } finally { console.warn = warn; c.stop(); }
}));

test('Binance trades: a quiet coin\'s socket is kept alive by its answers, but only a trade proves the trades', () => withNet(({ sockets, clock }) => {
  const c = new BinancePerpTrades(); c.start(); const s = sockets[0]!; s.onopen!();
  assert.deepEqual(s.sent, [{ method: 'LIST_SUBSCRIPTIONS', id: 1 }]);
  const answer = (): void => s.say({ result: ['btcusdt@aggTrade'], id: 1 }), trade = (id: number): void => s.say({ e: 'aggTrade', a: id, p: '100', q: '1', T: clock.now, m: false });
  answer();
  assert.equal(c.state, 'live'); assert.equal(c.trades!.state, 'waiting'); assert.equal(c.tradesLive, false);
  trade(1); assert.equal(c.tradesLive, true);
  // One trade every three minutes for two hours: the old rule reconnected such a coin every 90 seconds.
  for (let i = 1; i <= 240; i++) { clock.now += 30_000; answer(); if (i % 6 === 0) trade(1 + i); c.check(clock.now); assert.equal(c.failures, 0, `after ${i * 30} s`); assert.equal(c.tradesLive, true); }
  // The connection itself dies: no answers.
  clock.now += 95_000; c.check(clock.now); assert.equal(c.failures, 1); assert.match(c.lastFailure ?? '', /no data for 90 s/);
  c.stop();
}));

test('Binance trades: a stream that answers and carries nothing is reconnected, less and less often', () => withNet(({ sockets, clock, retry }) => {
  const c = new BinancePerpTrades(); c.start();
  let opened = 0;
  for (let i = 0; i < 2 * 720; i++) { if (sockets.length > opened) { opened = sockets.length; sockets[opened - 1]!.onopen!(); } sockets[opened - 1]!.say({ result: ['btcusdt@aggTrade'], id: 1 }); clock.now += 5_000; c.check(clock.now); if (c.state === 'error') retry(); assert.equal(c.tradesLive, false); }
  assert.ok(opened >= 4 && opened <= 8, `${opened} connections in two hours`); assert.equal(c.tradesThrough, 1, 'and none of that time was recorded');
  c.stop();
}));

test('Binance trades: a stream that goes silent while it still answers was listened to up to its last trade, not its last answer', () => withNet(({ sockets, clock }) => {
  const c = new BinancePerpTrades(); c.start(); const s = sockets[0]!; s.onopen!();
  const answer = (): void => s.say({ result: ['btcusdt@aggTrade'], id: 1 });
  answer();
  for (let i = 1; i <= 300; i++) { clock.now += 1_000; s.say({ e: 'aggTrade', a: i, p: '100', q: '1', T: clock.now, m: false }); if (i % 5 === 0) c.check(clock.now); }
  const last = clock.now;
  for (let i = 1; i <= 100 && c.failures === 0; i++) { clock.now += 1_000; if (i % 10 === 0) answer(); if (i % 5 === 0) c.check(clock.now); }
  assert.equal(c.failures, 1, 'reopened'); assert.notEqual(c.state, 'live'); assert.ok(c.lastUpdate > last, 'the answers kept the connection fresh');
  assert.equal(c.tradesThrough, last);
  c.stop();
}));

test('a page that slept is not a market that went silent', () => {
  const w = new TradeWatch(); w.opened(T0); w.answered(T0);
  for (let i = 1; i <= 200; i++) w.traded(T0 + i * 1_000);
  const woke = T0 + 200_000 + 3_600_000; w.stalled(woke);
  assert.equal(w.check(woke + 5_000), null); assert.equal(w.state, 'live');
  assert.notEqual(w.check(woke + TRADE_SILENCE_MS + 1_000), null, 'and from there on it is judged as ever');
  const none = new TradeWatch(); none.opened(T0); none.answered(T0);
  assert.equal(none.check(T0 + TRADE_CHECK_MS), null); assert.deepEqual(none.check(T0 + TRADE_CHECK_MS + 1), { do: 'ask' }); assert.equal(none.state, 'live');
});

test('Coinbase: a heartbeat keeps the connection and never the book: a frozen one is not drawn, nor priced, and is read again', () => withNet(({ sockets, clock }) => {
  const c = new CoinbaseConnector(); c.start(); const s = sockets[0]!; s.onopen!();
  s.say({ type: 'snapshot', bids: [['99', '1']], asks: [['101', '1']] });
  const tick = (moves: boolean, i: number): void => { clock.now += 1_000; s.say({ type: 'heartbeat' }); if (moves) s.say({ type: 'l2update', changes: [['buy', '99', String(1 + i % 3)]] }); };
  for (let i = 0; i < 60; i++) tick(true, i);
  assert.ok(c.valued(clock.now));
  for (let i = 0; i < 29; i++) tick(false, i);
  c.check(clock.now); assert.equal(c.state, 'live'); assert.ok(c.valued(clock.now), 'half a minute at the least');
  for (let i = 0; i < 3; i++) tick(false, i);
  assert.equal(c.lastUpdate, clock.now, 'the heartbeat came this second'); assert.equal(c.valued(clock.now), null, 'and the book is not drawn');
  c.check(clock.now); assert.equal(c.state, 'error'); assert.match(c.lastFailure ?? '', /book silent/);
  c.stop();
}));

test('Coinbase: a quiet coin\'s book, changing every two minutes, is neither hidden nor reconnected', () => withNet(({ sockets, clock }) => {
  const c = new CoinbaseConnector(); c.start(); const s = sockets[0]!; s.onopen!();
  s.say({ type: 'snapshot', bids: [['99', '1']], asks: [['101', '1']] });
  for (let i = 1; i <= 3_600; i++) { clock.now += 1_000; s.say({ type: 'heartbeat' }); if (i % 10 === 1) SHARED[5]!.yes(s); if (i % 120 === 0) s.say({ type: 'l2update', changes: [['buy', '99', String(i)]] }); if (i % 5 === 0) c.check(clock.now); }
  assert.equal(c.failures, 0); assert.ok(c.valued(clock.now));
  c.stop();
}));

test('a book that never changes at all is read again less and less often, not every few minutes for ever', () => withNet(({ sockets, clock, retry }) => {
  const v = SHARED[5]!, c = v.make(); c.start(); let opened = 0;
  for (let i = 0; i < 6 * 720; i++) { if (sockets.length > opened) { opened = sockets.length; sockets[opened - 1]!.onopen!(); v.book(sockets[opened - 1]!, 0); v.yes(sockets[opened - 1]!); } clock.now += 5_000; sockets[opened - 1]!.say({ type: 'heartbeat' }); if (i % 12 === 0) v.trade(sockets[opened - 1]!, i, clock.now); c.check(clock.now); if (c.state === 'error') retry(); }
  assert.ok(opened >= 5 && opened <= 16, `${opened} connections in six hours`);
  c.stop();
}));

test('Bybit, on the socket\'s own book: a book that froze while trades go on is not drawn, and is read again', () => withNet(({ sockets, clock }) => {
  BYBIT_REST.reset(); useBinanceRoutes(true);
  try {
    BYBIT_REST.route.refused('usual');
    const c = new BybitConnector(); c.start(); const s = sockets[0]!; s.onopen!();
    const book = (u: number): void => s.say({ topic: 'orderbook.1000.BTCUSDT', type: u === 1 ? 'snapshot' : 'delta', data: { s: 'BTCUSDT', u, b: [['99', String(u)]], a: [['101', '1']] } });
    const trade = (i: number): void => s.say({ topic: 'publicTrade.BTCUSDT', data: [{ i: String(i), p: '100', v: '1', S: 'Buy', T: clock.now, seq: i }] });
    assert.ok(JSON.stringify(s.sent).includes('orderbook.1000'), 'the fallback book');
    for (let i = 1; i <= 60; i++) { clock.now += 1_000; book(i); trade(i); }
    assert.ok(c.valued(clock.now));
    for (let i = 61; i <= 92; i++) { clock.now += 1_000; trade(i); }
    assert.equal(c.tradesLive, true); assert.equal(c.valued(clock.now), null, 'the trades say nothing about the book');
    c.check(clock.now); assert.match(c.lastFailure ?? '', /book silent/);
    c.stop();
  } finally { useBinanceRoutes(false); BYBIT_REST.reset(); }
}));

test('Bybit: trades asked for again that are "already subscribed" are a yes, and a refusal of them alone keeps the book', () => withNet(({ sockets }) => {
  const c = new BybitConnector(); c.start(); const s = sockets[0]!; s.onopen!();
  s.say({ success: true, ret_msg: '', op: 'subscribe', req_id: '' }); s.say({ topic: 'publicTrade.BTCUSDT', data: [{ i: '1', p: '100', v: '1', S: 'Buy', T: T0 }] });
  assert.equal(c.tradesLive, true);
  s.say({ success: false, ret_msg: 'error:handler not found', op: 'subscribe', req_id: 'trades' });
  assert.equal(c.state, 'live'); assert.equal(c.tradesLive, false);
  s.say({ success: false, ret_msg: 'error:already subscribed,topic:publicTrade.BTCUSDT', op: 'subscribe', req_id: 'trades' });
  assert.equal(c.tradesLive, true);
  c.stop();
}));

test('a feed that goes live and fails at once backs off, with jitter; one that was steady starts from the shortest pause again', () => withNet(({ sockets, clock, delays, retry }) => {
  const c = new MexcConnector(), v = SHARED[4]!; c.start();
  const bases = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
  const seen: number[] = [];
  for (const base of bases) {
    const s = sockets.at(-1)!; s.onopen!(); v.book(s, 0); assert.equal(c.state, 'live');
    s.onclose!();
    const delay = delays.at(-1)!; seen.push(delay / base);
    assert.ok(delay >= base * 0.75 && delay <= base * 1.25, `${delay} is about ${base}`);
    clock.now += delay; retry();
  }
  assert.ok(new Set(seen).size > 1, 'the pauses vary');
  const s = sockets.at(-1)!; s.onopen!(); v.book(s, 0); clock.now += STEADY_MS; s.onclose!();
  assert.ok(delays.at(-1)! <= 1_250, 'steady: the next failure is a new one');
  // A small coin whose book says nothing for 20 seconds, over and over: read again at once each time, not after a pause that grows.
  for (let i = 0; i < 8; i++) { clock.now += 1_000; retry(); const q = sockets.at(-1)!; q.onopen!(); v.book(q, 0); clock.now += 21_000; c.check(clock.now); assert.equal(c.state, 'error'); assert.ok(delays.at(-1)! <= 1_250); }
  c.stop();
}));
