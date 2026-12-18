import { t } from '../i18n.ts';
import type { Bar } from './types.ts';
import type { StackedZone } from '../panes/bar-stats.ts';
import type { InfoColor, InfoLine } from '../infobox.ts';

/**
 * Ryuu (2026-12-18, owner: "where it can tell users what is happening like large sell ... which can help users tell which direction"):
 * a candle's footprint read in words, from the order-flow patterns the research leans on: absorption (heavy selling at the low that price
 * did not follow, or heavy buying at the high), exhaustion (the last row at an extreme almost empty), stacked imbalances (aggressive buying
 * or selling across several prices in a row), delta against the candle's direction (divergence), where the busiest row sits (P or b shape),
 * unfinished auctions, and the big orders against the small. Each read names a side; the lean adds them up. Reads of what traded, not
 * forecasts: the same pattern fails often enough that none is a signal on its own.
 */
export type ReadSide = 'buy' | 'sell' | 'neutral';
/** `tag`: the short name a chart label carries, for the reads strong enough to mark on the chart (the first one found is the label). */
export interface Read { side: ReadSide; text: string; tag?: string }
export interface CandleOhlc { open: number; high: number; low: number; close: number }

/** What share of a candle's volume in its bottom (top) quarter of rows counts as heavy there. */
const EDGE_SHARE = 0.25;

export function readCandle(bar: Bar, step: number, zones: readonly StackedZone[], ohlc?: CandleOhlc): { lean: ReadSide; reads: Read[] } {
  const rows = bar.rows.filter(r => r[1] + r[2] > 0).sort((a, b) => a[0] - b[0]);
  const reads: Read[] = [];
  if (rows.length < 2) return { lean: 'neutral', reads };
  const buy = rows.reduce((s, r) => s + r[1], 0), sell = rows.reduce((s, r) => s + r[2], 0), vol = buy + sell;
  if (!(vol > 0)) return { lean: 'neutral', reads };
  const delta = buy - sell, dShare = delta / vol;
  const low = ohlc?.low ?? rows[0]![0], high = ohlc?.high ?? rows[rows.length - 1]![0] + step, range = high - low;
  const closePos = ohlc && range > 0 ? (ohlc.close - low) / range : null, up = ohlc ? ohlc.close > ohlc.open : null;
  const q = Math.max(1, Math.round(rows.length / 4)), bottom = rows.slice(0, q), top = rows.slice(-q);
  const sum = (rs: typeof rows, i: 1 | 2): number => rs.reduce((s, r) => s + r[i], 0);
  const pct = (x: number): string => `${Math.round(x * 100)}%`;

  // Absorption: heavy market selling in the bottom rows, sellers well ahead there, yet the close held in the upper half (and the mirror).
  const bSell = sum(bottom, 2), bBuy = sum(bottom, 1), tBuy = sum(top, 1), tSell = sum(top, 2);
  if (closePos !== null && bSell >= EDGE_SHARE * sell && bSell > 1.5 * bBuy && closePos >= 0.5) reads.push({ side: 'buy', tag: t('Absorption'), text: t('Absorption at the low: sellers hit the bottom rows hard, but price closed in the upper half. Buyers soaked it up.') });
  if (closePos !== null && tBuy >= EDGE_SHARE * buy && tBuy > 1.5 * tSell && closePos <= 0.5) reads.push({ side: 'sell', tag: t('Absorption'), text: t('Absorption at the high: buyers lifted the top rows hard, but price closed in the lower half. Sellers soaked it up.') });

  // Absorption explains a candle's delta against its close and a busy edge on its own: the divergence and shape reads would count the same
  // selling (buying) again, the other way.
  const absorbed = reads.length > 0;

  // Exhaustion: the extreme row traded almost nothing (under 2% of the candle) and on the pushing side: the push ran out there.
  const first = rows[0]!, last = rows[rows.length - 1]!;
  if (first[1] + first[2] < 0.02 * vol && first[2] >= first[1] && (closePos === null || closePos > 0.3)) reads.push({ side: 'buy', tag: t('Exhaustion'), text: t('Selling exhaustion: the lowest row barely traded. Sellers ran out there.') });
  if (last[1] + last[2] < 0.02 * vol && last[1] >= last[2] && (closePos === null || closePos < 0.7)) reads.push({ side: 'sell', tag: t('Exhaustion'), text: t('Buying exhaustion: the highest row barely traded. Buyers ran out there.') });

  // Stacked imbalances: aggressive buying (selling) across several prices in a row; the area often holds as support (resistance) after.
  for (const z of zones) reads.push(z.side === 'buy'
    ? { side: 'buy', tag: t('Stacked'), text: t('Stacked buy imbalances: buyers lifted several prices in a row. That area often acts as support.') }
    : { side: 'sell', tag: t('Stacked'), text: t('Stacked sell imbalances: sellers hit several prices in a row. That area often acts as resistance.') });

  // Delta against the candle: a rise on net selling, or a fall on net buying (divergence); else a strong one-sided candle.
  if (absorbed) { /* the delta is the absorption's */ }
  else if (up === true && dShare < -0.1) reads.push({ side: 'sell', tag: t('Divergence'), text: t('Divergence: the candle rose on net selling ({pct} delta). The rise had no aggressive buying behind it.', { pct: pct(dShare) }) });
  else if (up === false && dShare > 0.1) reads.push({ side: 'buy', tag: t('Divergence'), text: t('Divergence: the candle fell on net buying (+{pct} delta). The drop had no aggressive selling behind it.', { pct: pct(dShare) }) });
  else if (dShare >= 0.25 && (closePos === null || closePos >= 0.7)) reads.push({ side: 'buy', text: t('Aggressive buyers in control: +{pct} delta and a close near the high.', { pct: pct(dShare) }) });
  else if (dShare <= -0.25 && (closePos === null || closePos <= 0.3)) reads.push({ side: 'sell', text: t('Aggressive sellers in control: {pct} delta and a close near the low.', { pct: pct(dShare) }) });

  // Where the busiest row sits: high in the candle (P shape) or low (b shape).
  let poc = rows[0]!; for (const r of rows) if (r[1] + r[2] > poc[1] + poc[2]) poc = r;
  const pocPos = range > 0 ? (poc[0] + step / 2 - low) / range : 0.5;
  if (absorbed) { /* the busy edge is the absorption's */ }
  else if (rows.length >= 6 && pocPos >= 0.7) reads.push({ side: 'buy', text: t('Most volume traded near the high (P shape): price was accepted up there, by buyers or by shorts covering.') });
  else if (rows.length >= 6 && pocPos <= 0.3) reads.push({ side: 'sell', text: t('Most volume traded near the low (b shape): price was accepted down there, by sellers or by longs closing.') });

  // Big orders against the small (the size buckets of the bar's trades: the top three of eight, the largest orders).
  const st = bar.stats;
  if (st) {
    const bigBuy = st.buy.slice(5).reduce((a, b) => a + b, 0), bigSell = st.sell.slice(5).reduce((a, b) => a + b, 0), big = bigBuy + bigSell;
    if (big >= 0.3 * vol && Math.max(bigBuy, bigSell) >= 2 * Math.min(bigBuy, bigSell)) reads.push(bigBuy > bigSell
      ? { side: 'buy', tag: t('Large buys'), text: t('Large orders were mostly buys: {pct} of the volume came in the biggest sizes, buyers twice the sellers.', { pct: pct(big / vol) }) }
      : { side: 'sell', tag: t('Large sells'), text: t('Large orders were mostly sells: {pct} of the volume came in the biggest sizes, sellers twice the buyers.', { pct: pct(big / vol) }) });
  }

  // Unfinished auctions: the extreme row traded both ways, so the auction did not end cleanly; price often comes back to it.
  if (last[1] > 0 && last[2] > 0 && last[1] + last[2] >= 0.02 * vol) reads.push({ side: 'neutral', text: t('Unfinished auction at the high: the top row traded both ways. Price often comes back to it.') });
  if (first[1] > 0 && first[2] > 0 && first[1] + first[2] >= 0.02 * vol) reads.push({ side: 'neutral', text: t('Unfinished auction at the low: the bottom row traded both ways. Price often comes back to it.') });

  // Absorption and stacks weigh twice the others: they are the reads with the most behind them.
  const weight = (r: Read): number => r.tag === t('Absorption') || r.tag === t('Stacked') ? 2 : 1;
  const score = reads.reduce((s, r) => s + (r.side === 'buy' ? weight(r) : r.side === 'sell' ? -weight(r) : 0), 0);
  return { lean: score > 0 ? 'buy' : score < 0 ? 'sell' : 'neutral', reads };
}

/** The read of a candle, worked out once per bar and its stacked zones and candle (a frame draws the same bars again and again). */
const held = new WeakMap<Bar, { key: string; read: ReturnType<typeof readCandle> }>();
export function readCached(bar: Bar, step: number, zones: readonly StackedZone[], ohlc?: CandleOhlc): ReturnType<typeof readCandle> {
  const key = `${step}|${zones.map(z => `${z.side}${z.low}`).join(',')}|${ohlc ? `${ohlc.open},${ohlc.high},${ohlc.low},${ohlc.close}` : ''}|${bar.rows.length}|${bar.buyUsd}|${bar.sellUsd}`;
  const h = held.get(bar);
  if (h && h.key === key) return h.read;
  const read = readCandle(bar, step, zones, ohlc);
  held.set(bar, { key, read });
  return read;
}

/** The read as the footprint popup's first lines: the lean, then each read (wrapped); the row's own figures follow under a rule. */
export function readLines(read: ReturnType<typeof readCandle>): InfoLine[] {
  if (!read.reads.length) return [];
  const color = (side: ReadSide): InfoColor => side === 'buy' ? 'buy' : side === 'sell' ? 'sell' : 'muted';
  const lean = read.lean === 'buy' ? t('Order flow leans to buyers') : read.lean === 'sell' ? t('Order flow leans to sellers') : t('Order flow is mixed');
  return [
    { text: lean, bold: true, color: color(read.lean) },
    ...read.reads.map((r): InfoLine => ({ text: `${r.side === 'buy' ? '▲' : r.side === 'sell' ? '▼' : '•'} ${r.text}`, color: color(r.side), wrap: true })),
    { text: t('A read of what traded, not a forecast. Not financial advice.'), color: 'muted', wrap: true },
  ];
}
