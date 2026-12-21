import test from 'node:test';
import assert from 'node:assert/strict';
import { stackTags } from '../src/app/keylevels/tags.ts';
import { nameOf, paintKeyLevels, type KeyTag } from '../src/app/keylevels/paint.ts';
import { KEY_LEVEL_DEFAULTS } from '../src/app/keylevels/settings.ts';
import type { KeyLine } from '../src/app/keylevels/levels.ts';
import { paintVwap } from '../src/app/vwap/paint.ts';
import { VWAP_DEFAULTS } from '../src/app/vwap/settings.ts';
import { View } from '../src/app/view.ts';
import { withNamed, levelRows, matrixRows, orderColumns, netBuyPerPct, netBuyCurve, curveReach, type MatrixRow } from '../src/app/guide/cohort-layers.ts';
import type { CandleRow } from '../src/app/types.ts';
import type { Palette } from '../src/app/theme.ts';

/**
 * Ryuu (2026-12-21, owner: "consistent error": the lines at the chart's right edge were short coloured dashes with no names, and the If price
 * gets here table could not be matched to them). These pin what keeps it from coming back: every level on screen gets a tag with a name, none
 * is dropped where tags crowd, and the table lists the same levels.
 */

const H = 14, ctx = new Proxy({}, { get: (_t, k) => k === 'measureText' ? () => ({ width: 40 }) : () => {}, set: () => true }) as CanvasRenderingContext2D;
const palette = { dark: true, level: '#aaa', panel: '#000', bg: '#000', vwap: '#0af', muted: '#888' } as unknown as Palette;

test('the tag stack keeps every tag, moves crowded ones apart in price order, and keeps them on the axis', () => {
  const wishes = [100, 101, 102, 103, 104, 300].map((y, i) => ({ key: `k${i}`, y, rank: i % 3 }));
  const { kept, dropped } = stackTags(wishes, [], H, 400);
  assert.equal(dropped, 0);
  assert.equal(kept.length, wishes.length, 'none left out because another stands near it');
  const at = kept.map(k => k.at);
  for (let i = 1; i < at.length; i++) assert.ok(at[i]! - at[i - 1]! >= H - 1e-9, 'no two overlap');
  assert.deepEqual(kept.map(k => k.y), [...wishes.map(w => w.y)].sort((a, b) => a - b), 'order on the axis is the order in price');
  assert.ok(at.every(y => y >= H / 2 && y <= 400 - H / 2));
  assert.equal(kept.find(k => k.y === 300)!.at, 300, 'a tag with room stays at its own price');
});

test('the tag stack steps around the live price\'s tag, and counts what the axis cannot hold rather than losing it quietly', () => {
  const { kept } = stackTags([{ key: 'a', y: 200, rank: 0 }], [{ y0: 190, y1: 210 }], H, 400);
  assert.ok(kept[0]!.at + H / 2 <= 190 || kept[0]!.at - H / 2 >= 210);
  const many = Array.from({ length: 40 }, (_, i) => ({ key: `m${i}`, y: 50 + i, rank: i }));
  const r = stackTags(many, [], H, 140);
  assert.equal(r.kept.length, 10);
  assert.equal(r.dropped, 30);
  assert.deepEqual(r.kept.map(k => k.rank).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'the most important are the ones kept');
});

test('every key level on screen has a named tag with its price, a touched or older one included, across the whole chart', () => {
  const DAY = 86_400_000, now = 10 * DAY;
  const view = new View({ t0: 0, t1: 11 * DAY, p0: 90, p1: 110 });
  const lines: KeyLine[] = [
    { period: 'day', what: 'high', prev: true, price: 105, from: 9 * DAY, to: 10 * DAY + DAY, of: 8 * DAY, window: 'd9' },
    { period: 'day', what: 'low', prev: true, price: 95, from: 2 * DAY, to: 3 * DAY, reached: 2.5 * DAY, of: DAY, window: 'd2' },
    { period: 'week', what: 'low', prev: true, price: 95.05, from: 3 * DAY, to: 10 * DAY, reached: null, of: 0, window: 'w1' },
    { period: 'month', what: 'open', prev: false, price: 99, from: 0, to: 40 * DAY, of: 0, window: 'm1' },
  ];
  const tags = paintKeyLevels(ctx, lines, view, 800, 400, palette, { ...KEY_LEVEL_DEFAULTS, on: true, tags: false, labels: false }, now, 'UTC', undefined, true);
  assert.equal(tags.length, lines.length, 'one tag for every line, even with axis tags and labels off');
  for (const tag of tags) { assert.ok(tag.name && tag.name.length > 2, 'a name in words'); assert.equal(typeof tag.price, 'number'); }
  assert.ok(tags.some(t => t.name === nameOf(lines[0]!)));
  assert.ok(tags.find(t => t.price === 95)!.name!.includes('·'), 'an older period\'s level says which period');
});

test('every live VWAP line has a named tag with its price in named mode', () => {
  const D0 = Date.UTC(2026, 0, 1), HOUR = 3_600_000;
  const points = Array.from({ length: 20 }, (_, i) => ({ t: D0 + i * HOUR, vwap: 100 + i * 0.1, sd: 1 }));
  const view = new View({ t0: D0, t1: D0 + 20 * HOUR, p0: 90, p1: 110 });
  const tags = paintVwap(ctx, [{ kind: 'rolling', n: 7, points, live: true, key: 'rolling|7' }], view, 800, 400, palette, { ...VWAP_DEFAULTS, on: true, tags: false, labels: false }, undefined, [], true);
  assert.equal(tags.length, 1);
  assert.ok(tags[0]!.name && tags[0]!.name.length > 0);
  assert.equal(tags[0]!.price, points.at(-1)!.vwap);
});

test('the If price gets here table lists the chart\'s named levels one to one, in price order, between its steps', () => {
  const named = [{ name: 'Prev. week low', price: 95.5, color: '#f00' }, { name: 'RVWAP 7D', price: 101.2, color: '#0af' }, { name: 'Range High', price: 120, color: '#ff0' }];
  const rows: MatrixRow[] = withNamed(steps => levelRows({ liq: null, stops: null, takes: null }, 100, steps), named, 100);
  const names = rows.filter(r => r.name).map(r => r.name);
  assert.deepEqual(names, ['Range High', 'RVWAP 7D', 'Prev. week low'], 'every named level, once, highest first');
  for (const n of named) assert.equal(rows.find(r => r.name === n.name)!.price, n.price, 'at its own price, exactly');
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1]!.price >= rows[i]!.price, 'the rows go down in price');
  const tags: KeyTag[] = named.map((n, i) => ({ key: n.name, y: i, rank: 0, text: n.name, older: false, price: n.price, name: n.name }));
  assert.deepEqual(new Set(rows.filter(r => r.name).map(r => r.name)), new Set(tags.map(t => t.name)));
});

test('review 2026-12-21: levels above the live price stay above its tag, those below stay below, in price order', () => {
  const wishes = Array.from({ length: 12 }, (_, i) => ({ key: `a${i}`, y: 150 + i * 4, rank: i, text: `A${i}` }));
  wishes.push({ key: 'b0', y: 230, rank: 0, text: 'B0' }, { key: 'b1', y: 232, rank: 1, text: 'B1' });
  const band = { y0: 200, y1: 218 };
  const { kept, dropped } = stackTags(wishes, [band], 14, 600);
  assert.equal(dropped, 0);
  for (const k of kept) {
    if (k.key.startsWith('a')) assert.ok(k.at + 7 <= band.y0 + 1e-9, `${k.key} at ${k.at} crosses the live tag`);
    else assert.ok(k.at - 7 >= band.y1 - 1e-9, `${k.key} at ${k.at} crosses the live tag`);
  }
  const order = kept.map(k => k.key);
  assert.deepEqual(order, [...Array.from({ length: 12 }, (_, i) => `a${i}`), 'b0', 'b1'], 'the axis reads in price order');
  for (let i = 1; i < kept.length; i++) assert.ok(kept[i]!.at - kept[i - 1]!.at >= 14 - 1e-9, 'no two overlap');
});

test('1% in dollars of net buying: measured from the candles that carry the taker split, none where too few do or buying did not lift the price', () => {
  // Candles where each $100M of net buying moved the price 1 %: [start, open, high, low, close, volume, rows, takerBuys, trades, quote, bought].
  const candle = (i: number, net: number, way = 1): CandleRow => {
    const open = 40_000, close = open * (1 + way * net / 100e6 / 100), quote = 1e9;
    return [i, open, Math.max(open, close), Math.min(open, close), close, 0, 0, 0, 0, quote, (quote + net) / 2];
  };
  const nets = Array.from({ length: 120 }, (_, i) => ((i * 37) % 21 - 10) * 7e6);
  const got = netBuyPerPct(nets.map((n, i) => candle(i, n)))!;
  assert.equal(got.bars, 120);
  assert.ok(Math.abs(got.usd / 100e6 - 1) < 1e-9, `${got.usd}`);
  assert.equal(netBuyPerPct(nets.slice(0, 40).map((n, i) => candle(i, n))), null, 'fewer than 50 candles with the split');
  assert.equal(netBuyPerPct(nets.map((n, i) => candle(i, n, -1))), null, 'buying that went with falling prices is no measure');
  const bare: CandleRow[] = nets.map((_, i) => [i, 1, 1, 1, 1, 1]);
  assert.equal(netBuyPerPct(bare), null, 'no taker split: nothing is made up');
});

test('To reach as a curve: straight where the flow moved the price in proportion, none where too few stretches or no taker split', () => {
  // A chain of candles where each $100M of net buying moved the price 1 % (each candle opens where the last closed).
  const chain = (nets: number[]): CandleRow[] => {
    let open = 40_000;
    return nets.map((net, i) => {
      const close = open * (1 + net / 100e6 / 100), quote = 1e9, c: CandleRow = [i, open, Math.max(open, close), Math.min(open, close), close, 0, 0, 0, 0, quote, (quote + net) / 2];
      open = close; return c;
    });
  };
  const nets = Array.from({ length: 800 }, (_, i) => ((i * 37) % 21 - 10) * 7e6 + ((i * 13) % 5 - 2) * 3e6);
  const got = netBuyCurve(chain(nets))!;
  assert.ok(got, 'a curve from 800 candles');
  assert.ok(Math.abs(got.b - 1) < 0.05, `in proportion: b = ${got.b}`);
  assert.ok(Math.abs(curveReach(got, 1) / 100e6 - 1) < 0.1, `1 % ≈ $100M: ${curveReach(got, 1)}`);
  assert.ok(got.upTo > 0);
  assert.equal(curveReach({ a: 2, b: 1.5 }, -4), 16, 'a move down reads by its size');
  assert.equal(netBuyCurve(chain(nets.slice(0, 100))), null, 'fewer than 3 stretch lengths with 30 stretches');
  assert.equal(netBuyCurve(nets.map((_, i) => [i, 1, 1, 1, 1, 1] as CandleRow)), null, 'no taker split: nothing is made up');
});

test('To reach is what moves of a size took, not the move on the flow turned over: noise in the flow does not raise it (review 2026-12-21)', () => {
  // Half of each candle's flow moves the price ($100M a 1 %), half is noise that moves nothing: a 1 % move went with $100M.
  const rows: CandleRow[] = []; let open = 40_000;
  for (let i = 0; i < 900; i++) {
    const move = ((i * 37) % 21 - 10) / 10, noise = ((i * 53) % 19 - 9) * 12e6, net = move * 100e6 + noise, close = open * (1 + move / 100), quote = 4e9;
    rows.push([i, open, Math.max(open, close), Math.min(open, close), close, 0, 0, 0, 0, quote, (quote + net) / 2]); open = close;
  }
  const line = netBuyPerPct(rows)!;
  assert.ok(Math.abs(line.usd / 100e6 - 1) < 0.1, `1 % took $100M: ${line.usd}`);
  const curve = netBuyCurve(rows)!;
  assert.ok(curve.b >= 1 && curve.b <= 1.5, `the exponent stays from 1 to 1.5: ${curve.b}`);
  assert.ok(Math.abs(curveReach(curve, 1) / 100e6 - 1) < 0.25, `${curveReach(curve, 1)}`);
});

test('To reach past the largest move measured grows in proportion, never on the curve', () => {
  const c = { a: 10, b: 1.5, upTo: 4 };
  assert.equal(curveReach(c, 4), 80);
  assert.equal(curveReach(c, 8), 160, 'twice as far, twice the dollars');
  assert.equal(curveReach(c, -8), 160);
});

test('the order columns stand only while they hold something, and Ratio only over take profits of the same source', () => {
  const row = (stops: number, tp: number) => ({ step: 1, price: 101, liq: 1e6, coin: 1, mostly: null, stops, tp, ratio: null, badge: '' as const });
  assert.deepEqual(orderColumns([row(0, 0), row(0, 0)], true, false), { stops: false, tp: false, ratio: false, stopsTp: false });
  assert.deepEqual(orderColumns([row(0, 0), row(0, 5)], true, false), { stops: false, tp: true, ratio: false, stopsTp: false });
  assert.deepEqual(orderColumns([row(3, 5)], true, true), { stops: true, tp: true, ratio: true, stopsTp: true });
  assert.equal(orderColumns([{ ...row(0, 5), liq: 0 }], true, true).ratio, false, 'nothing forced on any row: no ratio');
  assert.equal(orderColumns([row(3, 5)], false, true).stopsTp, false, 'never one source over another');
});

test('the wallets\' orders are counted in each row', () => {
  const rows = matrixRows({ price: 100, liqs: [], triggers: [{ price: 101, usd: 5, kind: 'tp', groups: [] }, { price: 102, usd: 5, kind: 'tp', groups: [] }, { price: 102, usd: 7, kind: 'stop', groups: [] }] }, [3, 1]);
  assert.deepEqual(rows.map(r => [r.stopsN, r.tpN]), [[1, 2], [0, 1]]);
});
