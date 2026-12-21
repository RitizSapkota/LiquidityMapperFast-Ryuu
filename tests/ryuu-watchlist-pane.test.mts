import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Coin } from '../src/shared/coins.ts';
import {
  buildRows, changeText, keepLast, nextSort, parseBinance, parseBybit, parseHyperliquid, pickRows, quoteOld, readAt, sortRows, stillMissing, topMarkets, TOP_N,
  type WlFilter, type WlRow,
} from '../src/app/guide/watchlist-data.ts';

const coin = (name: string, markets: Coin['markets']): Coin => ({ coin: name, markets, volumeUsd: 0, price: 0, tier: 0 });
const COINS: Coin[] = [
  coin('BTC', { hyperliquid: { symbol: 'BTC', unit: 1 }, binance: { symbol: 'BTCUSDT', unit: 1 }, bybit: { symbol: 'BTCUSDT', unit: 1 } }),
  coin('PEPE', { hyperliquid: { symbol: 'kPEPE', unit: 1000 }, bybit: { symbol: '1000PEPEUSDT', unit: 1000 } }),
  coin('NVDA', { hyperliquid: { symbol: 'xyz:NVDA', unit: 1 } }),
  coin('GOLD', { hyperliquid: { symbol: 'xyz:GOLD', unit: 1 } }),
  coin('ONLYBY', { bybit: { symbol: 'ONLYBYUSDT', unit: 1 }, binance: { symbol: 'ONLYBYUSDT', unit: 1 } }),
  coin('ONLYBN', { binance: { symbol: 'ONLYBNUSDT', unit: 1 } }),
];

// Shaped as Hyperliquid answers metaAndAssetCtxs: [{ universe }, contexts], index for index.
const HL_OWN = [
  { universe: [{ name: 'BTC' }, { name: 'OLD', isDelisted: true }, { name: 'kPEPE' }, { name: 'NOTOURS' }] },
  [
    { markPx: '45179.5', prevDayPx: '46321.0', openInterest: '48680.26868', dayNtlVlm: '3127961846.21' },
    { markPx: '1.0', prevDayPx: '1.0', openInterest: '10', dayNtlVlm: '10' },
    { markPx: '0.0105', prevDayPx: '0.0100', openInterest: '2000000', dayNtlVlm: '5000000' },
    { markPx: '3', prevDayPx: '3', openInterest: '1', dayNtlVlm: '1' },
  ],
];
const HL_XYZ = [
  { universe: [{ name: 'xyz:NVDA' }, { name: 'xyz:GOLD' }] },
  [{ markPx: '180', prevDayPx: '0', openInterest: '1000', dayNtlVlm: '90000000' }, { markPx: '4000', prevDayPx: '3900', openInterest: 'x', dayNtlVlm: '-5' }],
];

test('Hyperliquid answers become quotes: mark price per coin, change against the day before, OI in dollars, day volume', () => {
  const own = parseHyperliquid(HL_OWN, COINS);
  assert.deepEqual([...own.keys()], ['BTC', 'PEPE'], 'delisted and unknown markets are left out');
  const btc = own.get('BTC')!;
  assert.equal(btc.price, 45179.5);
  assert.equal(btc.change, (45179.5 / 46321 - 1) * 100);
  assert.equal(changeText(btc.change), '-2.46%');
  assert.equal(btc.oiUsd, 48680.26868 * 45179.5);
  assert.equal(btc.volumeUsd, 3127961846.21);
  assert.equal(btc.source, 'hyperliquid');
  const pepe = own.get('PEPE')!;
  assert.equal(pepe.price, 0.0105 / 1000, 'kPEPE is the price of a thousand coins');
  assert.equal(pepe.oiUsd, 2000000 * 0.0105, 'OI in kPEPE units times the kPEPE price is dollars, whatever the unit');
  assert.equal(changeText(pepe.change), '+5.00%');

  const xyz = parseHyperliquid(HL_XYZ, COINS);
  assert.equal(xyz.get('NVDA')!.change, null, 'no previous day price: no change, never 0');
  assert.equal(xyz.get('NVDA')!.oiUsd, 180000);
  assert.equal(xyz.get('GOLD')!.oiUsd, null, 'an unreadable OI stays empty');
  assert.equal(xyz.get('GOLD')!.volumeUsd, null, 'a negative volume is not a volume');
  assert.equal(changeText(null), '–');

  assert.equal(parseHyperliquid(null, COINS).size, 0);
  assert.equal(parseHyperliquid({ error: 'x' }, COINS).size, 0);
});

test('Bybit gives OI in dollars; Binance gives none, and its OI stays empty', () => {
  const bybit = parseBybit({ result: { list: [
    { symbol: 'ONLYBYUSDT', lastPrice: '7.707', price24hPcnt: '-0.023936', openInterestValue: '41464957.86', turnover24h: '26562980.7485' },
    { symbol: '1000PEPEUSDT', lastPrice: '10.5', price24hPcnt: '0.05', openInterestValue: '1', turnover24h: '1' },
  ] } }, COINS);
  const by = bybit.get('ONLYBY')!;
  assert.equal(by.price, 7.707); assert.equal(by.change, -0.023936 * 100); assert.equal(changeText(by.change), '-2.39%'); assert.equal(by.oiUsd, 41464957.86); assert.equal(by.volumeUsd, 26562980.7485);
  assert.equal(bybit.get('PEPE')!.price, 0.0105);
  const binance = parseBinance([{ symbol: 'ONLYBNUSDT', lastPrice: '2.5', priceChangePercent: '1.25', quoteVolume: '1000000' }, { symbol: 'NOPE', lastPrice: '1' }], COINS);
  assert.deepEqual(binance.get('ONLYBN'), { price: 2.5, change: 1.25, oiUsd: null, volumeUsd: 1000000, source: 'binance' });
  assert.equal(binance.size, 1);
  assert.equal(parseBinance({ code: -1 }, COINS).size, 0);
});

test('Bybit and Binance are asked only for what Hyperliquid does not have, and Hyperliquid wins where both have a coin', () => {
  const hl = [parseHyperliquid(HL_OWN, COINS), parseHyperliquid(HL_XYZ, COINS)];
  assert.deepEqual(stillMissing(COINS, hl, 'bybit').map(c => c.coin), ['ONLYBY']);
  assert.deepEqual(stillMissing(COINS, hl, 'binance').map(c => c.coin), ['ONLYBY', 'ONLYBN']);
  const bybitBtc = parseBybit({ result: { list: [{ symbol: 'BTCUSDT', lastPrice: '1', price24hPcnt: '0', openInterestValue: '1', turnover24h: '1' }] } }, COINS);
  const rows = buildRows(['BTC', 'ONLYBN', 'NONE'], [...hl, bybitBtc]);
  assert.equal(rows[0]!.quote!.source, 'hyperliquid');
  assert.equal(rows[1]!.quote, null);
  assert.equal(rows[2]!.quote, null);
  assert.equal(buildRows(['NVDA'], hl)[0]!.kind, 'stock');
  assert.equal(buildRows(['BTC'], hl)[0]!.kind, null);
});

const row = (coin: string, volumeUsd: number | null, change: number | null = 0, oiUsd: number | null = null, price = 1): WlRow =>
  ({ coin, kind: null, quote: { price, change, oiUsd, volumeUsd, source: 'hyperliquid' } });

test('sorting: either way, rows without the number last both ways, ties in their order', () => {
  const rows = [row('A', 5, 1), row('B', null, -3), row('C', 9, null), row('D', 5, 2), { coin: 'E', kind: null, quote: null }];
  assert.deepEqual(sortRows(rows, 'volume', 'desc').map(r => r.coin), ['C', 'A', 'D', 'B', 'E']);
  assert.deepEqual(sortRows(rows, 'volume', 'asc').map(r => r.coin), ['A', 'D', 'C', 'B', 'E']);
  assert.deepEqual(sortRows(rows, 'change', 'desc').map(r => r.coin), ['D', 'A', 'B', 'C', 'E']);
  assert.deepEqual(sortRows(rows, 'change', 'asc').map(r => r.coin), ['B', 'A', 'D', 'C', 'E']);
  assert.deepEqual(sortRows(rows, 'coin', 'desc').map(r => r.coin), ['E', 'D', 'C', 'B', 'A']);
  assert.deepEqual(rows.map(r => r.coin), ['A', 'B', 'C', 'D', 'E'], 'the input is left as it was');
});

test('a header clicked again: its first way, the other way, then the view\'s own order', () => {
  let s = nextSort({ sort: null, dir: 'desc' }, 'oi');
  assert.deepEqual(s, { sort: 'oi', dir: 'desc' });
  s = nextSort(s, 'oi'); assert.deepEqual(s, { sort: 'oi', dir: 'asc' });
  s = nextSort(s, 'oi'); assert.deepEqual(s, { sort: null, dir: 'desc' });
  assert.deepEqual(nextSort({ sort: 'oi', dir: 'asc' }, 'coin'), { sort: 'coin', dir: 'asc' }, 'names start A to Z');
});

test(`Top markets: the ${TOP_N} with the most 24 h volume, largest first, rows without a volume left out`, () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(`C${i}`, i === 7 ? null : i * 10));
  const top = topMarkets(rows);
  assert.equal(top.length, 30);
  assert.equal(top[0]!.coin, 'C39');
  assert.equal(top[29]!.coin, 'C10', 'C39 down to C10 is 30 rows');
  assert.ok(!top.some(r => r.coin === 'C7' || r.coin === 'C0'), 'C7 has no volume and C0 has 0: neither is ranked');
  assert.equal(top.length, TOP_N);
  assert.deepEqual(topMarkets([row('Z', 0), row('Y', null)]), []);
});

test('views, kinds of market and the search', () => {
  const rows = buildRows(COINS.map(c => c.coin), [parseHyperliquid(HL_OWN, COINS), parseHyperliquid(HL_XYZ, COINS)]);
  const f = (over: Partial<WlFilter>): WlFilter => ({ view: 'all', group: 'all', query: '', sort: null, dir: 'desc', ...over });
  assert.deepEqual(pickRows(rows, [], f({}), COINS).map(r => r.coin), ['BTC', 'PEPE', 'NVDA', 'GOLD', 'ONLYBY', 'ONLYBN'], 'All keeps the catalogue order');
  assert.deepEqual(pickRows(rows, ['GOLD', 'BTC', 'GONE'], f({ view: 'mine' }), COINS).map(r => r.coin), ['GOLD', 'BTC'], 'My list in the order starred');
  assert.deepEqual(pickRows(rows, [], f({ view: 'top' }), COINS).map(r => r.coin), ['BTC', 'NVDA', 'PEPE'], 'Top: by volume; GOLD has none, the last two no quote');
  assert.deepEqual(pickRows(rows, [], f({ group: 'crypto' }), COINS).map(r => r.coin), ['BTC', 'PEPE', 'ONLYBY', 'ONLYBN']);
  assert.deepEqual(pickRows(rows, [], f({ group: 'stock' }), COINS).map(r => r.coin), ['NVDA']);
  assert.deepEqual(pickRows(rows, [], f({ group: 'commodity' }), COINS).map(r => r.coin), ['GOLD']);
  assert.deepEqual(pickRows(rows, [], f({ query: 'only' }), COINS).map(r => r.coin), ['ONLYBY', 'ONLYBN']);
  assert.deepEqual(pickRows(rows, [], f({ query: 'xau' }), COINS).map(r => r.coin), ['GOLD'], 'other names, as in the coin picker');
  assert.deepEqual(pickRows(rows, [], f({ query: 'nvidia' }), COINS).map(r => r.coin), ['NVDA']);
  assert.deepEqual(pickRows(rows, ['BTC', 'NVDA'], f({ view: 'mine', group: 'stock' }), COINS).map(r => r.coin), ['NVDA']);
  assert.deepEqual(pickRows(rows, [], f({ sort: 'oi', dir: 'desc' }), COINS).map(r => r.coin), ['BTC', 'NVDA', 'PEPE', 'GOLD', 'ONLYBY', 'ONLYBN'],
    'OI: BTC $2.2B, NVDA $180,000, PEPE $21,000, then the rows without one');
});

test('the Office has a switch for the watchlist, on for everyone by default', async () => {
  const db = await import(pathToFileURL(path.resolve('functions/_lib/db.js')).href) as { DEFAULTS: Record<string, string> };
  assert.equal(db.DEFAULTS.flag_watchlist, 'everyone');
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_watchlist"/);
});

test('review 2026-12-21: the search lists names that start with it first, so Enter opens the one meant', () => {
  const cs: Coin[] = ['NEAR', 'ARB', 'HBAR', 'AR'].map(n => coin(n, { binance: { symbol: `${n}USDT` } } as Coin['markets']));
  const rows = cs.map(c => row(c.coin, 1));
  const shown = pickRows(rows, [], { view: 'all', group: 'all', query: 'ar', sort: null, dir: 'desc' }, cs).map(r => r.coin);
  assert.ok(shown.indexOf('ARB') < shown.indexOf('NEAR') && shown.indexOf('AR') < shown.indexOf('NEAR'), shown.join(','));
});

test('old prices: a lost answer keeps the last numbers with their own time; three missed reads make them old, Bybit after its list\'s own wait (review 2026-12-21)', () => {
  const first = buildRows(['BTC', 'NVDA', 'NONE'], [readAt(parseHyperliquid(HL_OWN, COINS), 1_000), readAt(parseHyperliquid(HL_XYZ, COINS), 1_000)]);
  const next = keepLast(buildRows(['BTC', 'NVDA', 'NONE'], [readAt(parseHyperliquid(HL_OWN, COINS), 31_000), new Map()]), first);
  assert.deepEqual(next.map(r => r.quote?.at), [31_000, 1_000, undefined], 'trade[XYZ] did not answer: its row keeps its price and its time');
  const q = next[1]!.quote!;
  assert.equal(quoteOld(q, 61_000, 30_000, 120_000), false, 'one read missed is not worth a word');
  assert.equal(quoteOld(q, 91_001, 30_000, 120_000), true);
  assert.equal(quoteOld(q, 91_001, 60_000, 120_000), false, 'a phone reads every 60 s');
  assert.equal(quoteOld({ ...q, source: 'bybit' }, 91_001, 30_000, 120_000), false); assert.equal(quoteOld({ ...q, source: 'bybit' }, 211_001, 30_000, 120_000), true);
  assert.equal(quoteOld(null, 1e12, 30_000, 0), false);
});
