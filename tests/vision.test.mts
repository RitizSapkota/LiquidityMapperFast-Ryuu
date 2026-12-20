import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { VisionBook, VisionDayReader, VisionMissing, visionInstrument, visionTrade, visionUrl, type VisionTrade } from '../src/shared/vision.ts';

/**
 * Real figures (2026-12-20): five minutes, 2026-12-19 12:00-12:05 UTC, of Binance's daily aggTrades files for BTCUSDT (USD-M futures and spot,
 * the rows as published, cut to those minutes), and the same minutes as the live recorder recorded them (its hour file on the history
 * service: footprint rows with their order counts, and the flow by second). The replay's footprint and CVD from the files must be the
 * recorder's.
 */
const fixture = (name: string): Buffer => zlib.gunzipSync(fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', name)));
const FUT = fixture('vision-futures-btcusdt-2026-12-19-1200.csv.gz').toString('utf8');
const SPOT = fixture('vision-spot-btcusdt-2026-12-19-1200.csv.gz').toString('utf8');
interface LiveMinute { t: number; step: number; bins: [number, number, number][]; stats: { buyN: number; sellN: number } }
const LIVE = JSON.parse(fixture('vision-live-recorder-2026-12-19-1200.json.gz').toString('utf8')) as { from: number; to: number; footprint: Record<string, LiveMinute[]>; flow: Record<string, { t: number; buy: number[]; sell: number[] }[]> };
const FROM = 1_797_681_600_000, TO = FROM + 5 * 60_000;
const PERP = visionInstrument('binance:BTCUSDT')!, SPOT_I = visionInstrument('binancespot:BTCUSDT')!;

const rows = (text: string, inst = PERP): VisionTrade[] => text.split('\n').flatMap(l => { const r = visionTrade(l, inst); return r ? [r] : []; });
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
/** Within a cent per $100,000 (the recorder keeps its minutes in 32-bit floats: some $0.10 on a $4 million minute). */
const near = (a: number, b: number, what: string): void => assert.ok(Math.abs(a - b) <= Math.max(0.05, Math.abs(b) * 1e-7), `${what}: ${a} against the recorder's ${b}`);

test('the instruments the files answer for: Binance USD-M and spot, nothing else', () => {
  assert.deepEqual(visionInstrument('binance:BTCUSDT'), { id: 'binance:BTCUSDT', market: 'futures', symbol: 'BTCUSDT', unit: 1 });
  assert.deepEqual(visionInstrument('binancespot:ETHUSDT', 1), { id: 'binancespot:ETHUSDT', market: 'spot', symbol: 'ETHUSDT', unit: 1 });
  assert.equal(visionInstrument('binance:1000PEPEUSDT', 1000)?.unit, 1000);
  for (const id of ['bybit:BTCUSDT', 'okx:BTC-USDT-SWAP', 'binance:BTCUSD_PERP', 'hyperliquid:BTC-PERP', 'coinbase:BTC-USD']) assert.equal(visionInstrument(id), null, id);
  assert.equal(visionUrl(PERP, Date.UTC(2026, 11, 19)), 'https://data.binance.vision/data/futures/um/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-2026-12-19.zip');
  assert.equal(visionUrl(SPOT_I, Date.UTC(2026, 11, 19)), 'https://data.binance.vision/data/spot/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-2026-12-19.zip');
});

test('a row read as the live connector makes a trade of the stream message', () => {
  assert.equal(visionTrade('agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker', PERP), null);
  assert.deepEqual(visionTrade('3639624026,47205.6,0.076,8552523499,8552523499,1797681600070,true', PERP),
    { instrumentId: 'binance:BTCUSDT', tradeId: '3639624026', side: 'sell', price: 47205.6, notionalUsd: 47205.6 * 0.076, sourceTimestamp: 1797681600070, agg: 3639624026 });
  // Spot: microseconds, taken to the millisecond; an eighth column.
  const s = visionTrade('4174675308,47230.51000000,0.04200000,7053262309,7053262309,1797681600590138,False,True', SPOT_I)!;
  assert.equal(s.sourceTimestamp, 1797681600590); assert.equal(s.side, 'buy'); assert.equal(s.price, 47230.51);
  // A listing of a thousand coins: the price per coin, the dollars as listed.
  const k = visionTrade('1,12.5,4,1,1,1797681600000,false', visionInstrument('binance:1000PEPEUSDT', 1000)!)!;
  assert.equal(k.price, 0.0125); assert.equal(k.notionalUsd, 50);
});

test('five real minutes from the files give the live recorder\'s footprint, order counts and CVD (2026-12-19 12:00-12:05 UTC)', () => {
  const fut = rows(FUT), spot = rows(SPOT, SPOT_I);
  assert.equal(fut.length, 6_226); assert.equal(spot.length, 4_274);
  const book = new VisionBook();
  // In runs, as a file is read; one run read twice (a stream read again from its start) counts once.
  for (let i = 0; i < fut.length; i += 1_000) book.add(fut.slice(i, i + 1_000));
  book.add(fut.slice(0, 2_000));
  book.add(spot); book.settle();
  for (const inst of [PERP, SPOT_I]) {
    const live = LIVE.footprint[inst.id]!;
    assert.equal(live.length, 5);
    const answer = book.footprint([inst.id], FROM, TO, 60_000, live[0]!.step);
    assert.equal(answer.step, 0.25, 'the recorder\'s own row step for BTC near $47,200');
    assert.equal(answer.bars.length, 5);
    let cvd = 0, liveCvd = 0;
    for (const [i, bar] of answer.bars.entries()) {
      const want = live[i]!, wantBuy = sum(want.bins.map(b => b[1])), wantSell = sum(want.bins.map(b => b[2]));
      assert.equal(bar.t, want.t);
      near(bar.buyUsd, wantBuy, `${inst.id} ${new Date(bar.t).toISOString()} bought`);
      near(bar.sellUsd, wantSell, `${inst.id} ${new Date(bar.t).toISOString()} sold`);
      // Row by row: the same rows, each within the recorder's rounding.
      assert.equal(bar.rows.length, want.bins.length, `${inst.id} rows`);
      const byPrice = new Map(want.bins.map(b => [b[0] * 0.25, b]));
      for (const row of bar.rows) { const b = byPrice.get(row[0]); assert.ok(b, `row at ${row[0]} recorded`); near(row[1], b[1], 'row bought'); near(row[2], b[2], 'row sold'); }
      // The market orders the fills were built into, counted as the recorder counted them.
      assert.equal(bar.stats?.buyN, want.stats.buyN, `${inst.id} buy orders`);
      assert.equal(bar.stats?.sellN, want.stats.sellN, `${inst.id} sell orders`);
      cvd += bar.buyUsd - bar.sellUsd; liveCvd += wantBuy - wantSell;
    }
    near(cvd, liveCvd, `${inst.id} CVD over the five minutes`);
  }
  // The figures, written out. USD-M: the files bought $11,409,544.82 and sold $22,745,260.35 (CVD −$11,335,715.53), the recorder
  // $11,409,544.81 and $22,745,260.36 (CVD −$11,335,715.55), 1,133 and 1,531 market orders both. Spot: CVD −$284,318.93 from the files,
  // −$284,318.94 recorded, 856 and 693 orders both.
  const perp = book.footprint([PERP.id], FROM, TO, 5 * 60_000, 0.25).bars[0]!;
  assert.equal(Math.round(perp.buyUsd * 100) / 100, 11_409_544.82); assert.equal(Math.round(perp.sellUsd * 100) / 100, 22_745_260.35);
  assert.equal(perp.stats?.buyN, 1_133); assert.equal(perp.stats?.sellN, 1_531);
  const spotBar = book.footprint([SPOT_I.id], FROM, TO, 5 * 60_000, 0.25).bars[0]!;
  assert.equal(Math.round((spotBar.buyUsd - spotBar.sellUsd) * 100) / 100, -284_318.93);
  const both = book.footprint([PERP.id, SPOT_I.id], FROM, TO, 5 * 60_000, 0.25).bars[0]!;
  near(both.buyUsd - both.sellUsd, -11_335_715.55 - 284_318.94, 'the two markets\' CVD together');
});

test('the flow by minute from the files is the live recorder\'s, second by second summed', () => {
  const book = new VisionBook();
  book.add(rows(FUT)); book.add(rows(SPOT, SPOT_I));
  const frame = book.minutes([PERP.id, SPOT_I.id, 'bybit:BTCUSDT'], FROM, TO);
  assert.deepEqual(frame.instruments.map(s => s.id), [PERP.id, SPOT_I.id], 'a market with no file is left out');
  for (const s of frame.instruments) {
    const live = LIVE.flow[s.id]!;
    assert.equal(s.t0, FROM); assert.equal(s.buy.length, 5);
    for (let i = 0; i < 5; i++) { near(s.buy[i]!, sum(live[i]!.buy), `${s.id} minute ${i} bought`); near(s.sell[i]!, sum(live[i]!.sell), `${s.id} minute ${i} sold`); }
  }
});

/** A ZIP of one file as Binance writes them (deflated, sizes in the local header), and a fetch that serves it in small pieces. */
function zipOf(name: string, text: string): Uint8Array {
  const data = zlib.deflateRawSync(Buffer.from(text, 'utf8')), file = Buffer.from(name, 'utf8'), head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0, 6); head.writeUInt16LE(8, 8);
  head.writeUInt32LE(0, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(text.length, 22); head.writeUInt16LE(file.length, 26); head.writeUInt16LE(0, 28);
  // The central directory after the data is no part of the stream.
  return new Uint8Array(Buffer.concat([head, file, data, Buffer.from('PK\x01\x02 central directory follows', 'latin1')]));
}
function serving(files: Record<string, Uint8Array>, asked: string[] = []): (url: string) => Promise<Response> {
  return async url => {
    asked.push(url);
    const bytes = files[url];
    if (!bytes) return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    let at = 0;
    const body = new ReadableStream<Uint8Array>({ pull(c) { if (at >= bytes.length) { c.close(); return; } c.enqueue(bytes.subarray(at, at + 7_919)); at += 7_919; } });
    return new Response(body, { headers: { 'content-length': String(bytes.length) } });
  };
}

test('a day\'s file is read only as far as the replay needs, then on from there, never again from its start', async () => {
  const day = Date.UTC(2026, 11, 19), url = visionUrl(PERP, day), asked: string[] = [];
  const reader = new VisionDayReader(PERP, day, serving({ [url]: zipOf('BTCUSDT-aggTrades-2026-12-19.csv', FUT) }, asked));
  const book = new VisionBook();
  const take = (r: VisionTrade[]): void => { book.add(r); };
  let p = await reader.read(() => FROM + 60_000, take);
  assert.ok(p.reached >= FROM + 60_000 && p.reached < FROM + 120_000, `stopped soon after 12:01 (${new Date(p.reached).toISOString()})`);
  assert.ok(p.bytes < p.total, `part of the file read (${p.bytes} of ${p.total} bytes)`);
  const first = book.footprint([PERP.id], FROM, FROM + 60_000, 60_000, 0.25).bars[0]!;
  near(first.buyUsd, 3_731_999.00, 'the first minute, whole'); near(first.sellUsd, 11_270_572.38, 'the first minute, whole');
  p = await reader.read(() => Infinity, take);
  assert.equal(p.done, true); assert.equal(p.bytes, p.total);
  assert.equal(asked.length, 1, 'one request for the day');
  book.settle();
  const all = book.footprint([PERP.id], FROM, TO, 5 * 60_000, 0.25).bars[0]!;
  near(all.buyUsd, 11_409_544.81, 'five minutes bought'); near(all.sellUsd, 22_745_260.36, 'five minutes sold');
  assert.equal(all.stats?.buyN, 1_133); assert.equal(all.stats?.sellN, 1_531);
});

test('a day Binance has not published says so, and reads nothing', async () => {
  const reader = new VisionDayReader(SPOT_I, Date.UTC(2026, 11, 20), serving({}));
  await assert.rejects(reader.read(() => Infinity, () => assert.fail('no rows')), VisionMissing);
});

test('replay files: the Office switch (on for everyone)', async () => {
  const db = await import(pathToFileURL(path.resolve('functions/_lib/db.js')).href);
  assert.equal(db.DEFAULTS.flag_replayfiles, 'everyone');
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_replayfiles"/);
});

test('TradFi: the Office switch (on for everyone)', async () => {
  const db = await import(pathToFileURL(path.resolve('functions/_lib/db.js')).href);
  assert.equal(db.DEFAULTS.flag_tradfi, 'everyone');
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_tradfi"/);
});
