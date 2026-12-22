import { tradfiKind, type Coin, type TradfiKind } from '../../shared/coins.ts';
import { inGroup, matchCoins, type CoinGroup } from '../coin-dialog.ts';

/**
 * Ryuu Capital (owner, 2026-12-21: a watchlist that can stay open, with every market): the plain part of the watchlist, apart from the page
 * so tests can run it. The visitor's starred list (this browser keeps it), how the public answers become rows, and how rows are sorted,
 * filtered and ranked. Nothing here invents a number: a field an exchange does not give stays null and is drawn as "–".
 */

export const LIST_KEY = 'ryuu-watchlist';
export const MAX = 30;
/** How many markets "Top markets" lists. */
export const TOP_N = 30;

export function readList(raw: string | null): string[] {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === 'string' && /^[A-Za-z0-9]{1,20}$/.test(c)))].slice(0, MAX) : []; } catch { return []; }
}
export const loadList = (): string[] => { try { return readList(localStorage.getItem(LIST_KEY)); } catch { return []; } };
const store = (list: readonly string[]): void => { try { localStorage.setItem(LIST_KEY, JSON.stringify(list)); } catch { /* private mode */ } };

export function starred(coin: string): boolean { return loadList().includes(coin); }
/** Star or unstar a coin; tells the page (the toolbar star and the panel follow). False when the list is full and nothing was added. */
export function setStar(coin: string, on: boolean): boolean {
  const before = loadList(), list = before.filter(c => c !== coin);
  if (on && !before.includes(coin) && before.length >= MAX) return false;
  store(on ? [...list, coin].slice(0, MAX) : list);
  dispatchEvent(new CustomEvent('ryuu-watchlist'));
  return true;
}

/** A price as a trader reads it: more decimals the smaller it is. */
export function priceText(p: number | null): string {
  if (p === null || !(p > 0)) return '–';
  const d = p >= 1000 ? 1 : p >= 10 ? 2 : p >= 1 ? 3 : p >= 0.01 ? 5 : 8;
  return p.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
/** A 24 h change: "+1.23%", "-0.40%", or "–" when the exchange gave none. */
export const changeText = (c: number | null): string => c === null || !Number.isFinite(c) ? '–' : `${c >= 0 ? '+' : ''}${c.toFixed(2)}%`;

/** The exchange a row's numbers come from. */
export type WlSource = 'hyperliquid' | 'bybit' | 'binance';
/** One market's numbers, each from `source` alone, read at `at`: price of one coin, 24 h change in percent, open interest and 24 h volume in dollars. */
export interface WlQuote { price: number; change: number | null; oiUsd: number | null; volumeUsd: number | null; source: WlSource; at?: number }
export interface WlRow { coin: string; kind: TradfiKind | null; quote: WlQuote | null }

export type WlView = 'mine' | 'top' | 'all';
export type WlSort = 'coin' | 'price' | 'change' | 'oi' | 'volume';
export type WlDir = 'desc' | 'asc';

const num = (v: unknown): number => typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN;
const at = (v: unknown, key: string | number): unknown => v !== null && typeof v === 'object' ? (v as Record<string | number, unknown>)[key] : undefined;
const nonNegative = (v: number): number | null => Number.isFinite(v) && v >= 0 ? v : null;

/** The catalogue's listings on one exchange, by the exchange's symbol. */
function listed(coins: readonly Coin[], venue: 'hyperliquid' | 'bybit' | 'binance'): Map<string, { coin: string; unit: number }> {
  const out = new Map<string, { coin: string; unit: number }>();
  for (const c of coins) { const l = c.markets[venue]; if (l) out.set(l.symbol, { coin: c.coin, unit: l.unit || 1 }); }
  return out;
}

/**
 * Hyperliquid's `metaAndAssetCtxs` answer (its own perpetuals, or a HIP-3 exchange's with `dex`, whose names are `xyz:NVDA`): the
 * markets of `coins` it lists. The mark price is the price (per coin: kPEPE's is a thousand coins'), the change is against `prevDayPx`,
 * open interest (coins, one side) times the mark price is its dollars, and `dayNtlVlm` is the dollar volume. Delisted markets are left out.
 */
export function parseHyperliquid(body: unknown, coins: readonly Coin[]): Map<string, WlQuote> {
  const out = new Map<string, WlQuote>();
  const universe = at(at(body, 0), 'universe'), contexts = at(body, 1);
  if (!Array.isArray(universe) || !Array.isArray(contexts)) return out;
  const by = listed(coins, 'hyperliquid');
  universe.forEach((u, i) => {
    const name = at(u, 'name'), ctx: unknown = contexts[i];
    if (typeof name !== 'string' || at(u, 'isDelisted') === true) return;
    const hit = by.get(name), mark = num(at(ctx, 'markPx'));
    if (!hit || !(mark > 0)) return;
    const prev = num(at(ctx, 'prevDayPx')), oi = nonNegative(num(at(ctx, 'openInterest')));
    out.set(hit.coin, { price: mark / hit.unit, change: prev > 0 ? (mark / prev - 1) * 100 : null, oiUsd: oi === null ? null : oi * mark, volumeUsd: nonNegative(num(at(ctx, 'dayNtlVlm'))), source: 'hyperliquid' });
  });
  return out;
}

/** Bybit's linear tickers: last price, `price24hPcnt` (a fraction), `openInterestValue` and `turnover24h` (both dollars). */
export function parseBybit(body: unknown, coins: readonly Coin[]): Map<string, WlQuote> {
  const out = new Map<string, WlQuote>(), rows = at(at(body, 'result'), 'list');
  if (!Array.isArray(rows)) return out;
  const by = listed(coins, 'bybit');
  for (const r of rows) {
    const hit = by.get(String(at(r, 'symbol'))), last = num(at(r, 'lastPrice'));
    if (!hit || !(last > 0)) continue;
    const pct = num(at(r, 'price24hPcnt'));
    out.set(hit.coin, { price: last / hit.unit, change: Number.isFinite(pct) ? pct * 100 : null, oiUsd: nonNegative(num(at(r, 'openInterestValue'))), volumeUsd: nonNegative(num(at(r, 'turnover24h'))), source: 'bybit' });
  }
  return out;
}

/** Binance's futures 24 h tickers: last price, `priceChangePercent` and `quoteVolume` (USDT). They carry no open interest: it stays null. */
export function parseBinance(body: unknown, coins: readonly Coin[]): Map<string, WlQuote> {
  const out = new Map<string, WlQuote>();
  if (!Array.isArray(body)) return out;
  const by = listed(coins, 'binance');
  for (const r of body) {
    const hit = by.get(String(at(r, 'symbol'))), last = num(at(r, 'lastPrice'));
    if (!hit || !(last > 0)) continue;
    const pct = num(at(r, 'priceChangePercent'));
    out.set(hit.coin, { price: last / hit.unit, change: Number.isFinite(pct) ? pct : null, oiUsd: null, volumeUsd: nonNegative(num(at(r, 'quoteVolume'))), source: 'binance' });
  }
  return out;
}

/** The coins of `coins` none of `have` covers and that `venue` lists: what is still to be asked of it. */
export const stillMissing = (coins: readonly Coin[], have: readonly Map<string, WlQuote>[], venue: 'bybit' | 'binance'): Coin[] =>
  coins.filter(c => !have.some(m => m.has(c.coin)) && !!c.markets[venue]);

/** One row per name, its quote from the first of `sources` that has it (Hyperliquid first, then Bybit, then Binance). */
export function buildRows(names: readonly string[], sources: readonly Map<string, WlQuote>[]): WlRow[] {
  return names.map(coin => ({ coin, kind: tradfiKind(coin), quote: sources.find(m => m.has(coin))?.get(coin) ?? null }));
}

/** `quotes` with the moment they were read. */
export function readAt(quotes: Map<string, WlQuote>, at: number): Map<string, WlQuote> { for (const q of quotes.values()) q.at = at; return quotes; }
/** `rows` with, where an exchange did not answer this time, the numbers last read (`before`), which keep their own time (`quoteOld`). */
export function keepLast(rows: readonly WlRow[], before: readonly WlRow[]): WlRow[] {
  const was = new Map(before.map(r => [r.coin, r.quote]));
  return rows.map(r => r.quote ? r : { ...r, quote: was.get(r.coin) ?? null });
}
/** How many reads missed in a row make a price old: one lost answer is not worth a word. */
export const OLD_READS = 3;
/** Whether a price is old enough to say so: `OLD_READS` reads missed (`every` ms apart), Bybit's after the time its list is kept (`kept`). */
export const quoteOld = (q: WlQuote | null, now: number, every: number, kept: number): boolean =>
  !!q && q.at !== undefined && now - q.at > every * OLD_READS + (q.source === 'bybit' ? kept : 0);

/** What a column sorts by; null where the row has no such number. */
export function sortValue(row: WlRow, key: Exclude<WlSort, 'coin'>): number | null {
  const q = row.quote;
  if (!q) return null;
  const v = key === 'price' ? q.price : key === 'change' ? q.change : key === 'oi' ? q.oiUsd : q.volumeUsd;
  return v === null || !Number.isFinite(v) ? null : v;
}

/** Rows sorted by a column, either way; rows without the number go last both ways, and ties keep their order. */
export function sortRows(rows: readonly WlRow[], key: WlSort, dir: WlDir): WlRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows.map((row, i) => ({ row, i })).sort((a, b) => {
    if (key === 'coin') return sign * a.row.coin.localeCompare(b.row.coin, 'en') || a.i - b.i;
    const x = sortValue(a.row, key), y = sortValue(b.row, key);
    if (x === null || y === null) return x === null && y === null ? a.i - b.i : x === null ? 1 : -1;
    return sign * (x - y) || a.i - b.i;
  }).map(e => e.row);
}

/** The `n` rows with the most 24 h dollar volume, largest first (rows without a volume are not ranked). */
export const topMarkets = (rows: readonly WlRow[], n = TOP_N): WlRow[] => sortRows(rows.filter(r => (sortValue(r, 'volume') ?? 0) > 0), 'volume', 'desc').slice(0, n);

/** The column a click sorts first: names A to Z, numbers largest first. */
export const firstDir = (key: WlSort): WlDir => key === 'coin' ? 'asc' : 'desc';
/** A header clicked again: its first way, the other way, then back to the view's own order (null). */
export function nextSort(current: { sort: WlSort | null; dir: WlDir }, key: WlSort): { sort: WlSort | null; dir: WlDir } {
  if (current.sort !== key) return { sort: key, dir: firstDir(key) };
  if (current.dir === firstDir(key)) return { sort: key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { sort: null, dir: firstDir(key) };
}

export interface WlFilter { view: WlView; group: CoinGroup; query: string; sort: WlSort | null; dir: WlDir }

/**
 * The rows a view shows. `rows`: every offered market, in the catalogue's order (largest volume over all markets first). My list is the
 * starred names in the order they were starred; Top markets the TOP_N by volume; All every row. The kind of market and the search narrow
 * that (the search finds what the coin picker finds: the start of a name, then within it, then other names such as GOLD for XAU), and a
 * sorted column orders it, else the view keeps its own order.
 */
export function pickRows(rows: readonly WlRow[], mine: readonly string[], f: WlFilter, catalogue: readonly Coin[]): WlRow[] {
  const byCoin = new Map(rows.map(r => [r.coin, r]));
  let out = f.view === 'mine' ? mine.map(n => byCoin.get(n)).filter((r): r is WlRow => !!r) : f.view === 'top' ? topMarkets(rows) : [...rows];
  if (f.group !== 'all') out = out.filter(r => inGroup(r.coin, f.group));
  if (f.query.trim()) {
    const known = new Map(catalogue.map(c => [c.coin, c]));
    const asCoins = out.map(r => known.get(r.coin) ?? { coin: r.coin, markets: {}, volumeUsd: 0, price: 0, tier: 0 });
    // In the order the search finds them (names that start with it first), as the coin picker lists them: Enter opens the first, the one meant
    // (review 2026-12-21: "ar" opened NEAR before ARB).
    const inOut = new Map(out.map(r => [r.coin, r]));
    out = matchCoins(asCoins, f.query).map(c => inOut.get(c.coin)).filter((r): r is WlRow => !!r);
  }
  return f.sort ? sortRows(out, f.sort, f.dir) : out;
}
