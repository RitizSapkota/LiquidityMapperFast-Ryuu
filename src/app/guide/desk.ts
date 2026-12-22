import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';
import type { VenueControl } from '../source.ts';
import { venueSummary } from '../statusbar.ts';
import type { FlowBook } from '../flow-book.ts';
import { flowBadge } from './flow-align.ts';

/**
 * Ryuu Capital (2026-12-06): RYUU DESK, the trading-desk mode of the terminal. With the RYUU DESK theme on, a strip under the toolbar carries
 * a green GO key (the RYUU> command line), amber function keys (F1 HELP, F2 MON, F3 MOV, F4 NEWS, F6 FLOW, F7 AI, F8 ALRT, F9 CAL; F5 is left
 * to reload the page), a live tape of the busiest markets and a UTC clock. The screens open over the chart:
 *   MON  market monitor: every Hyperliquid perp with last, 24h change, 24h volume, open interest and funding (sortable, click a row to open it).
 *   MOV  movers: top gainers, losers, the busiest, and the funding extremes.
 *   CAL  the crypto calendar worked out from the venues' own rules: funding times, Deribit expiries, CME month-end expiry, CME's
 *        Saturday maintenance break, and the US cash open. Macro releases come from NEWS (MACRO); nothing here is guessed.
 * One Hyperliquid read (`metaAndAssetCtxs`, every market at once) feeds the tape and the screens, every 15 s, only while one is showing.
 * Directive 12 §2.1 (2026-12-07): the strip is also the desk's status line: the benchmark tickers BTC, ETH, HYPE and SOL pinned before the
 * tape, how many of the chosen venues are live (`11/11 LIVE`, from the same count as the status bar), and the world clocks UTC, NYC, LDN, TYO.
 */

export interface DeskRow { coin: string; last: number; chg: number; vol: number; oi: number; funding: number; apr: number }

/** The rows of Hyperliquid's `metaAndAssetCtxs` answer (exported for the tests). */
export function rowsFrom(answer: unknown): DeskRow[] {
  if (!Array.isArray(answer) || answer.length < 2) return [];
  const universe = (answer[0] as { universe?: { name: string; isDelisted?: boolean }[] })?.universe ?? [], ctxs = answer[1] as Record<string, string>[];
  const rows: DeskRow[] = [];
  universe.forEach((u, i) => {
    const c = ctxs?.[i]; if (!c || u.isDelisted) return;
    const last = Number(c.markPx), prev = Number(c.prevDayPx), funding = Number(c.funding);
    if (!(last > 0)) return;
    rows.push({ coin: u.name, last, chg: prev > 0 ? (last / prev - 1) * 100 : 0, vol: Number(c.dayNtlVlm) || 0, oi: (Number(c.openInterest) || 0) * last, funding: funding || 0, apr: (funding || 0) * 24 * 365 * 100 });
  });
  return rows;
}

/** Gainers, losers, busiest and funding extremes, among markets with at least $1M traded in 24 h (exported for the tests). */
export function movers(rows: readonly DeskRow[], n = 8): { up: DeskRow[]; down: DeskRow[]; busy: DeskRow[]; payLong: DeskRow[]; payShort: DeskRow[] } {
  const live = rows.filter(r => r.vol >= 1e6), by = (f: (r: DeskRow) => number): DeskRow[] => [...live].sort((a, b) => f(b) - f(a));
  return { up: by(r => r.chg).slice(0, n), down: by(r => -r.chg).slice(0, n), busy: by(r => r.vol).slice(0, n), payLong: by(r => r.funding).slice(0, n), payShort: by(r => -r.funding).slice(0, n) };
}

/**
 * Directive 14 §1.1: the confluence screener (/screener). Price change, a volume spike, the change in open interest and the funding rate,
 * filtered together in one screen; a filter left empty is off. The volume spike is the 24 h turnover, volume ÷ open interest (a market
 * trading many times its open positions in a day is busier than usual). Open interest's change is in coins, not dollars, so the price's
 * own move does not count as positions opened; it is measured against the oldest snapshot this browser kept in the last hour.
 */
export interface Confluence {
  chgMin: number | null; chgMax: number | null; spikeMin: number | null;
  oiMin: number | null; oiMax: number | null; aprMin: number | null; aprMax: number | null; volMinM: number | null;
  /** Sprint 4 §2.3: where the price sits in its 24 h range, % (0 the low, 100 the high; Binance USDT perpetuals' 24 h high and low). */
  rangeMin: number | null; rangeMax: number | null;
}
export const NO_FILTERS: Confluence = { chgMin: null, chgMax: null, spikeMin: null, oiMin: null, oiMax: null, aprMin: null, aprMax: null, volMinM: null, rangeMin: null, rangeMax: null };
/** Neutral starting points: each describes a condition, none is a call to trade. */
export const PRESETS: readonly [string, Partial<Confluence>][] = [
  ['VOLUME SPIKE', { spikeMin: 2, volMinM: 1 }],
  ['OI BUILDING', { oiMin: 2, volMinM: 1 }],
  ['RALLY, SHORTS PAY', { chgMin: 3, aprMax: 0, volMinM: 1 }],
  ['DROP, LONGS PAY', { chgMax: -3, aprMin: 10, volMinM: 1 }],
  ['FUNDING EXTREMES', { aprMin: 50, volMinM: 1 }],
];
export interface ScreenRow extends DeskRow { spike: number; oiChg: number | null; range?: number | null }
export const spikeOf = (r: DeskRow): number => r.oi > 0 ? r.vol / r.oi : 0;
const inRange = (v: number | null, lo: number | null, hi: number | null): boolean => (lo == null || (v !== null && v >= lo)) && (hi == null || (v !== null && v <= hi));
/** Does a market meet every filter that is on (exported for the tests)? */
export function passes(r: ScreenRow, f: Confluence): boolean {
  return inRange(r.chg, f.chgMin, f.chgMax) && inRange(r.spike, f.spikeMin, null) && inRange(r.oiChg, f.oiMin, f.oiMax)
    && inRange(r.apr, f.aprMin, f.aprMax) && inRange(r.vol / 1e6, f.volMinM, null) && inRange(r.range ?? null, f.rangeMin, f.rangeMax);
}
export const filtersOn = (f: Confluence): number => Object.values(f).filter(v => v != null).length;
/** The screen: BTC, ETH, HYPE and SOL first whatever the filters (marked when they meet them), then every other market that meets them all. */
export function confluence(rows: readonly ScreenRow[], f: Confluence): { pinned: { row: ScreenRow; hit: boolean }[]; list: ScreenRow[] } {
  const pinned = BENCHMARKS.map(c => rows.find(r => r.coin === c)).filter((r): r is ScreenRow => !!r).map(row => ({ row, hit: passes(row, f) }));
  const bench = new Set<string>(BENCHMARKS);
  return { pinned, list: rows.filter(r => !bench.has(r.coin) && passes(r, f)) };
}

/** Open interest in coins at a moment, per market; one kept every five minutes for an hour (exported for the tests). */
export interface OiSnap { at: number; oi: Record<string, number> }
export const OI_EVERY = 5 * 60_000, OI_KEEP = 65 * 60_000;
export function keepSnap(snaps: readonly OiSnap[], rows: readonly DeskRow[], now: number): OiSnap[] {
  const kept = snaps.filter(s => now - s.at <= OI_KEEP);
  if (kept.length && now - kept[kept.length - 1]!.at < OI_EVERY) return kept;
  const oi: Record<string, number> = {};
  for (const r of rows) if (r.last > 0 && r.oi > 0) oi[r.coin] = +(r.oi / r.last).toPrecision(6);
  return [...kept, { at: now, oi }];
}
/** Each market's open-interest change (%) against the oldest snapshot at least a minute old, and how long ago that was. */
export function oiChanges(snaps: readonly OiSnap[], rows: readonly DeskRow[], now: number): { pct: Map<string, number>; since: number } {
  const base = snaps.find(s => now - s.at >= 60_000 && now - s.at <= OI_KEEP), pct = new Map<string, number>();
  if (!base) return { pct, since: 0 };
  for (const r of rows) { const was = base.oi[r.coin]; if (was && r.last > 0) pct.set(r.coin, (r.oi / r.last / was - 1) * 100); }
  return { pct, since: now - base.at };
}

export interface DeskEvent { at: number; what: string; venue: string }
const H = 3_600_000, D = 24 * H;

/** The UTC instant of a wall-clock time in a time zone (handles daylight saving through Intl). */
function zoned(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const guess = Date.UTC(y, m, d, hh, mm);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess));
  const get = (t: string): number => Number(parts.find(p => p.type === t)?.value);
  const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return guess + (guess - shown);
}
function lastFriday(y: number, m: number): number { const end = new Date(Date.UTC(y, m + 1, 0)); return end.getUTCDate() - ((end.getUTCDay() + 2) % 7); }

/** The calendar's events from `now` for `days` days, soonest first (exported for the tests). */
export function calendar(now: number, days = 14): DeskEvent[] {
  const out: DeskEvent[] = [], end = now + days * D;
  const add = (at: number, what: string, venue: string): void => { if (at > now && at <= end) out.push({ at, what, venue }); };
  add((Math.floor(now / H) + 1) * H, 'Funding (hourly)', 'Hyperliquid');
  const day0 = Math.floor(now / D) * D;
  for (let t = day0; t <= end; t += D) {
    const dt = new Date(t), y = dt.getUTCFullYear(), m = dt.getUTCMonth(), d = dt.getUTCDate(), wd = dt.getUTCDay();
    for (const h of [0, 8, 16]) if (t + h * H > now && out.filter(e => e.what.startsWith('Funding (8h')).length < 3) add(t + h * H, 'Funding (8h, most USDT perps)', 'Binance · Bybit · OKX');
    if (wd === 5) {
      const monthly = d === lastFriday(y, m), quarterly = monthly && m % 3 === 2;
      add(t + 8 * H, quarterly ? 'Options expiry: quarterly' : monthly ? 'Options expiry: monthly' : 'Options expiry: weekly', 'Deribit');
      if (monthly) add(zoned(y, m, d, 16, 0, 'Europe/London'), 'Bitcoin & Ether futures: monthly expiry', 'CME');
    }
    // CME's crypto futures trade 24/7 since 2026 (cmegroup.com/markets/trade-24-7, read 21 Dec 2026): no weekend close and no weekend gap, only
    // a maintenance break on Saturday, 2:00 to 4:00 a.m. Chicago (the two minutes on weekdays are left out).
    if (wd === 6) add(zoned(y, m, d, 2, 0, 'America/Chicago'), 'Crypto futures maintenance break (2 hours)', 'CME');
    if (wd >= 1 && wd <= 5) add(zoned(y, m, d, 9, 30, 'America/New_York'), 'US cash equities open', 'NYSE · Nasdaq');
  }
  return out.sort((a, b) => a.at - b.at);
}

// 2026-12-09: the US macro dates that move crypto, from the official schedules (read 7 Dec 2026, as the site's Economic Calendar,
// site/assets/products.js): federalreserve.gov/monetarypolicy/fomccalendars.htm and bls.gov/schedule/news_release (cpi, empsit).
// FOMC at 14:00 US Eastern on the meeting's second day (* with new projections); CPI and the jobs report at 08:30 US Eastern.
const FOMC = ['2026-12-09*', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-10-27', '2027-11-17'];
const CPI: [string, string][] = [['2026-12-10', 'Nov 2026'], ['2027-01-13', 'Dec 2026'], ['2027-02-11', 'Jan 2027'], ['2027-03-10', 'Feb 2027'], ['2027-04-13', 'Mar 2027'], ['2027-05-12', 'Apr 2027'], ['2027-06-10', 'May 2027'], ['2027-07-14', 'Jun 2027'], ['2027-08-11', 'Jul 2027'], ['2027-09-14', 'Aug 2027'], ['2027-10-14', 'Sep 2027'], ['2027-11-10', 'Oct 2027'], ['2027-12-10', 'Nov 2027']];
const NFP: [string, string][] = [['2027-01-08', 'Dec 2026'], ['2027-02-05', 'Jan 2027'], ['2027-03-05', 'Feb 2027'], ['2027-04-02', 'Mar 2027'], ['2027-05-07', 'Apr 2027'], ['2027-06-04', 'May 2027'], ['2027-07-02', 'Jun 2027'], ['2027-08-06', 'Jul 2027'], ['2027-09-03', 'Aug 2027'], ['2027-10-08', 'Sep 2027'], ['2027-11-05', 'Oct 2027'], ['2027-12-03', 'Nov 2027']];
const eastern = (day: string, hh: number, mm: number): number => { const [y, m, d] = day.split('-').map(Number) as [number, number, number]; return zoned(y, m - 1, d, hh, mm, 'America/New_York'); };
/** The Fed decisions, CPI and jobs reports from `now` for `days` days (exported for the tests). */
export function macroEvents(now: number, days = 45): DeskEvent[] {
  const out: DeskEvent[] = [], end = now + days * D;
  const add = (at: number, what: string, venue: string): void => { if (at > now && at <= end) out.push({ at, what, venue }); };
  for (const f of FOMC) add(eastern(f.replace('*', ''), 14, 0), `FOMC rate decision${f.endsWith('*') ? ' + projections (dot plot)' : ''}`, 'Federal Reserve');
  for (const [d, ref] of CPI) add(eastern(d, 8, 30), `US CPI inflation (${ref})`, 'BLS');
  for (const [d, ref] of NFP) add(eastern(d, 8, 30), `US jobs report (${ref})`, 'BLS');
  return out.sort((a, b) => a.at - b.at);
}
type CalKind = 'all' | 'macro' | 'funding' | 'expiry' | 'markets';
const kindOf = (e: DeskEvent): Exclude<CalKind, 'all'> => e.venue === 'BLS' || e.venue === 'Federal Reserve' ? 'macro' : e.what.startsWith('Funding') ? 'funding' : /expiry/i.test(e.what) ? 'expiry' : 'markets';

// ---- data ----------------------------------------------------------------------------------------------------------------------------------

let rows: DeskRow[] = [], fetchedAt = 0, timer = 0, failed = false;
// 2026-12-09: the screens read one exchange's perpetuals at a time: Hyperliquid (as before), Binance or Bybit USDT perps (more markets).
export type DeskVenue = 'hl' | 'binance' | 'bybit';
const VENUE_KEY = 'ryuu-desk-venue', VENUE_NAME: Record<DeskVenue, string> = { hl: 'Hyperliquid', binance: 'Binance', bybit: 'Bybit' };
let venue: DeskVenue = (() => { try { const v = localStorage.getItem(VENUE_KEY); return v === 'binance' || v === 'bybit' ? v : 'hl'; } catch { return 'hl'; } })();
const snapKey = (): string => venue === 'hl' ? 'ryuu-oi-snaps-v1' : `ryuu-oi-snaps-v1-${venue}`;
const loadSnaps = (): OiSnap[] => { try { const s = JSON.parse(localStorage.getItem(snapKey()) ?? '[]') as OiSnap[]; return Array.isArray(s) ? s : []; } catch { return []; } };
let snaps: OiSnap[] = loadSnaps();
const listeners = new Set<() => void>();
const getJson = async (url: string): Promise<unknown> => { const r = await fetch(url, { signal: AbortSignal.timeout(10_000) }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
/** BTCUSDT → BTC, 1000PEPEUSDT → kPEPE (Hyperliquid's name for it, so the chart opens). */
const coinOf = (symbol: string): string => symbol.slice(0, -4).replace(/^1000/, 'k');
let bybitHours: Map<string, number> | null = null;
/** Bybit USDT perpetuals: price, 24 h change, turnover, open interest and funding (per its own interval, turned hourly). */
export function bybitRowsFrom(tickers: unknown, hours: ReadonlyMap<string, number>): DeskRow[] {
  const list = ((tickers as { result?: { list?: Record<string, string>[] } })?.result?.list ?? []);
  const out: DeskRow[] = [];
  for (const x of list) {
    if (!x.symbol?.endsWith('USDT')) continue;
    const last = Number(x.lastPrice), h = hours.get(x.symbol) ?? 8, funding = (Number(x.fundingRate) || 0) / h;
    if (!(last > 0)) continue;
    out.push({ coin: coinOf(x.symbol), last, chg: (Number(x.price24hPcnt) || 0) * 100, vol: Number(x.turnover24h) || 0, oi: Number(x.openInterestValue) || 0, funding, apr: funding * 24 * 365 * 100 });
  }
  return out;
}
/** Binance USDT perpetuals: price, 24 h change, volume and funding (its open interest is one request per market, so it is left out). */
export function binanceRowsFrom(tickers: unknown, premium: unknown, info: unknown): DeskRow[] {
  const hours = new Map(((info as { symbol: string; fundingIntervalHours: number }[]) ?? []).map(x => [x.symbol, Number(x.fundingIntervalHours) || 8]));
  const rate = new Map(((premium as { symbol: string; lastFundingRate: string }[]) ?? []).map(x => [x.symbol, Number(x.lastFundingRate) || 0]));
  const out: DeskRow[] = [];
  for (const x of (tickers as Record<string, string>[]) ?? []) {
    if (!x.symbol?.endsWith('USDT') || !(Number(x.count) > 0)) continue;
    const last = Number(x.lastPrice), funding = (rate.get(x.symbol) ?? 0) / (hours.get(x.symbol) ?? 8);
    if (!(last > 0) || !rate.has(x.symbol)) continue;
    out.push({ coin: coinOf(x.symbol), last, chg: Number(x.priceChangePercent) || 0, vol: Number(x.quoteVolume) || 0, oi: 0, funding, apr: funding * 24 * 365 * 100 });
  }
  return out;
}
async function venueRows(v: DeskVenue): Promise<DeskRow[]> {
  if (v === 'bybit') {
    if (!bybitHours) {
      const info = await getJson('https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000').catch(() => null) as { result?: { list?: { symbol: string; fundingInterval?: number }[] } } | null;
      bybitHours = new Map((info?.result?.list ?? []).map(x => [x.symbol, (Number(x.fundingInterval) || 480) / 60]));
    }
    return bybitRowsFrom(await getJson('https://api.bybit.com/v5/market/tickers?category=linear'), bybitHours);
  }
  if (v === 'binance') {
    const [t, p, i] = await Promise.all([getJson('https://fapi.binance.com/fapi/v1/ticker/24hr'), getJson('https://fapi.binance.com/fapi/v1/premiumIndex'), getJson('https://fapi.binance.com/fapi/v1/fundingInfo').catch(() => [])]);
    return binanceRowsFrom(t, p, i);
  }
  const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) });
  return rowsFrom(await r.json());
}
async function pull(): Promise<void> {
  const v = venue;
  try {
    const got = await venueRows(v);
    if (v !== venue) return;
    if (got.length) {
      rows = got; fetchedAt = Date.now(); failed = false;
      const next = keepSnap(snaps, got, fetchedAt);
      if (next.length !== snaps.length || next[0] !== snaps[0]) { snaps = next; try { localStorage.setItem(snapKey(), JSON.stringify(snaps)); } catch { /* storage full or off */ } }
    } else failed = true;
  } catch { if (v === venue) failed = true; }
  listeners.forEach(f => f());
}
function setVenue(v: DeskVenue): void {
  if (v === venue) return;
  venue = v; try { localStorage.setItem(VENUE_KEY, v); } catch { /* storage off */ }
  rows = []; fetchedAt = 0; failed = false; snaps = loadSnaps();
  paintScreen(); void pull();
}
function wanted(): boolean { const r = document.documentElement.dataset; return r.palette === 'desk' || r.keystrip === 'on' || !!screen && !screen.hidden; }
function poll(): void {
  clearTimeout(timer);
  if (!wanted() || document.hidden) { timer = window.setTimeout(poll, 5_000); return; }
  void pull().finally(() => { timer = window.setTimeout(poll, 15_000); });
}

// ---- formatting ----------------------------------------------------------------------------------------------------------------------------

export function px(v: number): string { return v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4); }
export function usd(v: number): string { return v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v.toFixed(0); }
const pct = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
const tone = (v: number): string => v > 0 ? 'dk-up' : v < 0 ? 'dk-dn' : '';
const clock = (t: number): string => new Date(t).toISOString().slice(11, 19);
/** The benchmark markets the strip always shows first (directive 12: HYPE is Tier-1 beside BTC, ETH and SOL). */
export const BENCHMARKS = ['BTC', 'ETH', 'HYPE', 'SOL'] as const;
/** The world clocks: the desk's own label and the time zone it reads. */
export const CLOCKS: readonly [string, string][] = [['NYC', 'America/New_York'], ['LDN', 'Europe/London'], ['TYO', 'Asia/Tokyo']];
const hm = new Map(CLOCKS.map(([label, tz]) => [label, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })]));
/** `UTC 14:05:09 · NYC 09:05 · LDN 14:05 · TYO 23:05` (exported for the tests). */
export function worldClocks(t: number): [string, string][] { return [['UTC', clock(t)], ...CLOCKS.map(([label]) => [label, hm.get(label)!.format(t)] as [string, string])]; }
/** The venue lamp's words and state: `11/11 LIVE`, `9/11 LIVE` (some), `0/11 LIVE` (none) (exported for the tests). */
export function venueLamp(v: { live: number; total: number }): { text: string; state: 'ok' | 'some' | 'none' } {
  return { text: `${v.live}/${v.total} LIVE`, state: v.total && v.live === v.total ? 'ok' : v.live ? 'some' : 'none' };
}
function until(ms: number): string { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`; }

let known = new Set<string>();
void loadCatalogue().then(c => { known = new Set(c.coins.map(x => x.coin)); }).catch(() => {});
function open(coin: string): void { if (known.has(coin) && coin !== currentCoin().coin) switchCoin(coin); }

// ---- screens -------------------------------------------------------------------------------------------------------------------------------

export type DeskScreen = 'MON' | 'MOV' | 'CAL';
let screen: HTMLElement | null = null, showing: DeskScreen = 'MON', sortKey: keyof ScreenRow = 'vol', sortDown = true, filter = '';
const SCREENER = 'ryuu-screener-v1';
let filters: Confluence = (() => { try { return { ...NO_FILTERS, ...(JSON.parse(localStorage.getItem(SCREENER) ?? '{}') as Partial<Confluence>) }; } catch { return { ...NO_FILTERS }; } })();
function setFilters(f: Confluence): void { filters = f; try { localStorage.setItem(SCREENER, JSON.stringify(f)); } catch { /* storage off */ } paintScreen(); }
/** One click from the screener into the terminal: the market opens on the map and the screen closes. */
function launch(coin: string): void {
  if (!known.has(coin)) return;
  // Opened as /screener (?app=screener): leave that out of the address, or the page the coin loads would open the screener again.
  const url = new URL(location.href);
  if (url.searchParams.has('app')) { url.searchParams.delete('app'); history.replaceState(history.state, '', url.href); }
  if (coin !== currentCoin().coin) switchCoin(coin);
  if (screen?.classList.contains('in-tab')) void import('./workspace-tabs.ts').then(m => m.showTerminal()); else closeScreen();
}

/**
 * Show a screen. With `host` (directive 15 §2.1: the terminal's Screener tab, workspace-tabs.ts) the screens live inside that tab from then
 * on, square to its edges; without one they stay where they are (a tab, or the floating window over the chart where there is no tab bar).
 */
export function openScreen(which: DeskScreen, host?: HTMLElement): void {
  showing = which;
  screen ??= buildScreen();
  if (host && screen.parentElement !== host) { host.append(screen); screen.classList.add('in-tab'); screen.style.top = ''; }
  screen.hidden = false;
  if (!screen.classList.contains('in-tab')) {
    const bar = [...document.querySelectorAll<HTMLElement>('#app > .cc-bar, #app > .toolbar')].filter(b => b.offsetHeight > 0).pop();
    screen.style.top = `${Math.min(innerHeight * 0.4, bar ? Math.round(bar.getBoundingClientRect().bottom) + 4 : 84)}px`;
  }
  paintScreen();
  if (Date.now() - fetchedAt > 15_000) void pull();
  poll();
}
/** Hide the floating screen; in a tab it closes with the tab (`dropScreen`), so Escape there leaves it showing. */
/** A function key: the screen in the terminal's Screener tab (or floating where there is no tab bar). */
function toTab(w: DeskScreen): void { void import('./workspace-tabs.ts').then(m => m.openApp('screener', w)); }
export function closeScreen(): void { if (screen && !screen.classList.contains('in-tab')) screen.hidden = true; }
/** The Screener tab closed: the screens go back to floating, hidden, for the next time. */
export function dropScreen(): void { if (screen) { screen.classList.remove('in-tab'); screen.hidden = true; document.body.append(screen); } }

function buildScreen(): HTMLElement {
  const s = el('section', { class: 'dk-screen', role: 'dialog', ariaLabel: 'RYUU DESK screen' });
  s.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeScreen(); } });
  document.body.append(s);
  listeners.add(() => { if (!s.hidden) paintScreen(); });
  return s;
}

const ABOUT: Record<DeskScreen, string> = {
  MON: 'Screener: every perpetual on the exchange chosen on the right, with price, 24 h change, volume, open interest and funding. Sort by any column, set filters or a preset, or type what you want in plain English (ASK) to find the markets that match. Click a row to open its chart.',
  MOV: 'Movers: the biggest gainers and losers, the most traded markets, and where funding is most one-sided (a crowded side), over the last 24 hours on the exchange chosen. Click a market to open its chart.',
  CAL: 'Calendar: the times that move crypto, with a countdown: Fed decisions, US CPI and jobs reports, funding payments, options and futures expiries, CME\'s Saturday maintenance break and the US stock market open.',
};
function head(): HTMLElement {
  const tab = (w: DeskScreen, label: string): HTMLElement => el('button', { type: 'button', class: `dk-tab${w === showing ? ' on' : ''}`, onclick: () => openScreen(w) }, label);
  const ven = (v: DeskVenue): HTMLElement => el('button', { type: 'button', class: `dk-tab dk-ven${v === venue ? ' on' : ''}`, tip: `Read ${VENUE_NAME[v]}'s perpetuals`, onclick: () => setVenue(v) }, VENUE_NAME[v]);
  const status = failed ? 'FEED DELAYED' : fetchedAt ? `${rows.length} PERPS · ${clock(fetchedAt)} UTC` : 'LOADING…';
  return el('header', { class: 'dk-head' }, el('span', { class: 'dk-brand', textContent: 'RYUU DESK' }), tab('MON', 'Screener'), tab('MOV', 'Movers'), tab('CAL', 'Calendar'),
    el('span', { class: 'dk-sp' }), ...(showing === 'CAL' ? [] : [ven('hl'), ven('binance'), ven('bybit')]),
    el('span', { class: `dk-feed${failed ? ' bad' : ''}`, textContent: status }), el('button', { type: 'button', class: 'dk-x', ariaLabel: 'Close', textContent: 'ESC ✕', onclick: closeScreen }));
}

function paintScreen(): void {
  if (!screen) return;
  const body = showing === 'MON' ? monitor() : showing === 'MOV' ? moversView() : calendarView();
  const act = document.activeElement as HTMLInputElement | null, keepKey = act && screen.contains(act) ? act.dataset.k ?? null : null, caret = keepKey ? act!.selectionStart : null;
  screen.replaceChildren(head(), el('p', { class: 'dk-about', textContent: ABOUT[showing] }), body, el('footer', { class: 'dk-foot', textContent: 'Market data, not advice. Click a market to open its chart. Type / for the RYUU> command line.' }));
  if (keepKey) { const f = screen.querySelector<HTMLInputElement>(`[data-k="${keepKey}"]`); if (f) { f.focus(); if (caret !== null) f.setSelectionRange(caret, caret); } }
}

// ---- Sprint 4 §2.3: the 24 h range, and the screener in plain English ----
let ranges = new Map<string, { hi: number; lo: number }>(), rangesAt = 0, said = '';
async function loadRanges(): Promise<void> {
  if (Date.now() - rangesAt < 60_000) return;
  rangesAt = Date.now();
  try {
    const r = await fetch('https://fapi.binance.com/fapi/v1/ticker/24hr', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return;
    const list = await r.json() as { symbol: string; highPrice: string; lowPrice: string }[];
    ranges = new Map(list.filter(x => x.symbol.endsWith('USDT')).map(x => [x.symbol.slice(0, -4).replace(/^1000/, 'k'), { hi: Number(x.highPrice), lo: Number(x.lowPrice) }]));
    paintScreen();
  } catch { /* the range filter matches nothing until it loads */ }
}
function rangeOf(r: DeskRow): number | null {
  const x = ranges.get(r.coin) ?? ranges.get(r.coin.replace(/^k/, ''));
  if (!x || !(x.hi > x.lo) || !(r.last > 0)) return null;
  const k = r.coin.startsWith('k') && !ranges.has(r.coin) ? 1000 : 1, last = r.last / k;   // Hyperliquid's kPEPE is 1000 PEPE; Binance lists 1000PEPE or PEPE
  return Math.max(0, Math.min(100, (last - x.lo) / (x.hi - x.lo) * 100));
}
/** Applies a plain-English screen; returns what was understood and what was not, in words (Astraeus says it back). */
export async function applyScreenText(text: string): Promise<string> {
  const { parseScreen } = await import('./screen-words.ts');
  const r = parseScreen(text);
  if (!r.understood.length) { said = `Not understood: "${text}". Try e.g. "OI up >5%, negative funding, near session low".`; paintScreen(); return said; }
  said = `Applied: ${r.understood.join(' · ')}${r.unknown.length ? ` · not understood: ${r.unknown.map(u => `"${u}"`).join(', ')}` : ''}`;
  setFilters({ ...NO_FILTERS, ...r.filters });
  return said;
}
function askBar(): HTMLElement {
  const input = el('input', { type: 'search', class: 'dk-ask', placeholder: 'ASK  e.g. perps with OI up >5% in 1h, negative funding, near session low', spellcheck: false, autocomplete: 'off', ariaLabel: 'Describe a screen in plain English' });
  input.dataset.k = 'ask';
  const go = (): void => { const q = input.value.trim(); if (q) void applyScreenText(q); };
  input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') go(); };
  return el('div', { class: 'dk-askbar' }, el('b', { textContent: 'ASK' }), input, el('button', { type: 'button', class: 'dk-preset', textContent: 'APPLY', onclick: go }),
    said ? el('span', { class: 'dk-said', textContent: said }) : '');
}

function monitor(): HTMLElement {
  const now = Date.now(), oc = oiChanges(snaps, rows, now), mins = Math.round(oc.since / 60_000);
  const cols: [keyof ScreenRow, string, string][] = [
    ['coin', 'MARKET', ''], ['last', 'LAST', ''], ['chg', '24H %', 'Change over 24 hours'], ['vol', '24H VOL $', ''],
    ['spike', 'VOL/OI ×', 'Volume spike: 24 h volume ÷ open interest. A market trading many times its open positions is busier than usual.'],
    ['oi', 'OPEN INT $', ''],
    ['oiChg', mins ? `OI Δ ${mins}M` : 'OI Δ', mins ? `Open interest in coins against ${mins} minutes ago (snapshots this browser keeps for an hour)` : 'Open interest change: needs a minute of snapshots, kept for an hour while the desk is open'],
    ['funding', 'FUND 1H', ''], ['apr', 'FUND APR', ''],
  ];
  if (filters.rangeMin !== null || filters.rangeMax !== null) void loadRanges();
  const all: ScreenRow[] = rows.map(r => ({ ...r, spike: spikeOf(r), oiChg: oc.pct.get(r.coin) ?? null, range: rangeOf(r) }));
  const q = filter.trim().toUpperCase(), seen = (r: DeskRow): boolean => !q || r.coin.toUpperCase().includes(q);
  const { pinned, list } = confluence(all, filters);
  const sorted = list.filter(seen).sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
    return sortDown ? -c : c;
  });
  const th = cols.map(([k, label, tip]) => el('th', { class: k === sortKey ? 'on' : '', tip, onclick: () => { if (sortKey === k) sortDown = !sortDown; else { sortKey = k; sortDown = k !== 'coin'; } paintScreen(); } }, label + (k === sortKey ? (sortDown ? ' ▼' : ' ▲') : '')));
  th.push(el('th', { class: 'dk-gohead', textContent: '' }));
  const line = (r: ScreenRow, cls: string): HTMLElement => el('tr', { class: `${known.has(r.coin) ? 'go' : ''} ${cls}`.trim(), onclick: () => open(r.coin) },
    el('td', { class: 'dk-coin', textContent: r.coin }), el('td', { textContent: px(r.last) }), el('td', { class: tone(r.chg), textContent: pct(r.chg) }),
    el('td', { textContent: usd(r.vol) }), el('td', { textContent: r.spike ? `${r.spike.toFixed(1)}×` : '–' }), el('td', { textContent: r.oi ? usd(r.oi) : '–' }),
    el('td', { class: r.oiChg === null ? '' : tone(r.oiChg), textContent: r.oiChg === null ? '–' : pct(r.oiChg) }),
    el('td', { class: tone(r.funding), textContent: `${(r.funding * 100).toFixed(4)}%` }), el('td', { class: tone(r.apr), textContent: `${r.apr.toFixed(1)}%` }),
    el('td', { class: 'dk-gocell' }, ...(known.has(r.coin) ? [el('button', { type: 'button', class: 'dk-launch', textContent: 'GO ▶', tip: `Open ${r.coin} in the terminal`, onclick: (e: MouseEvent) => { e.stopPropagation(); launch(r.coin); } })] : [])));
  const on = filtersOn(filters);
  const pins = pinned.filter(p => seen(p.row)).map((p, i, a) => line(p.row, `dk-pin${on ? (p.hit ? ' dk-hit' : ' dk-miss') : ''}${i === a.length - 1 ? ' dk-pinlast' : ''}`));

  const num = (k: keyof Confluence, label: string): HTMLElement => {
    const v = filters[k], i = el('input', { type: 'text', class: 'dk-num', value: v === null ? '' : String(v), placeholder: '–', spellcheck: false, autocomplete: 'off', ariaLabel: label });
    i.dataset.k = k; i.inputMode = 'decimal';
    i.oninput = () => {
      const s = i.value.trim().replace(',', '.'), n = s === '' || s === '-' || s === '.' ? null : Number(s);
      if (n === null || Number.isFinite(n)) setFilters({ ...filters, [k]: n });
    };
    i.onkeydown = e => e.stopPropagation();
    return i;
  };
  const group = (title: string, tip: string, ...parts: (Node | string)[]): HTMLElement => el('span', { class: 'dk-fg', tip }, el('b', { textContent: title }), ...parts);
  const filtersBar = el('div', { class: 'dk-filters' },
    group('24H %', 'Price change over 24 hours, at least and at most (e.g. ≥ 5, or ≤ -5)', '≥', num('chgMin', '24 hour change at least'), '≤', num('chgMax', '24 hour change at most')),
    group('VOL/OI', 'Volume spike: 24 h volume at least this many times the open interest', '≥', num('spikeMin', 'Volume to open interest at least')),
    group('OI Δ %', 'Open interest change in coins over the last hour, at least and at most', '≥', num('oiMin', 'Open interest change at least'), '≤', num('oiMax', 'Open interest change at most')),
    group('FUND APR %', 'Funding as a yearly rate: positive, longs pay shorts; negative, shorts pay longs', '≥', num('aprMin', 'Funding APR at least'), '≤', num('aprMax', 'Funding APR at most')),
    group('24H VOL $M', 'Skip thin markets: 24 h volume at least this many million dollars', '≥', num('volMinM', '24 hour volume at least, in millions')),
    group('24H RANGE %', 'Where the price sits in its 24 h range: 0 at the low, 100 at the high (24 h high and low from Binance USDT perpetuals)', '≥', num('rangeMin', 'Position in the 24 hour range at least'), '≤', num('rangeMax', 'Position in the 24 hour range at most')));
  const presets = el('div', { class: 'dk-presets' }, el('b', { textContent: 'PRESETS' }),
    ...PRESETS.map(([name, f]) => el('button', { type: 'button', class: 'dk-preset', textContent: name, onclick: () => setFilters({ ...NO_FILTERS, ...f }) })),
    el('button', { type: 'button', class: 'dk-preset dk-clear', textContent: 'CLEAR', disabled: !on, onclick: () => setFilters({ ...NO_FILTERS }) }));
  const input = el('input', { type: 'search', class: 'dk-filter', placeholder: 'FIND  e.g. SOL', value: filter, spellcheck: false, autocomplete: 'off', ariaLabel: 'Find a market' });
  input.dataset.k = 'find';
  input.oninput = () => { filter = input.value; paintScreen(); };
  input.onkeydown = e => e.stopPropagation();
  const count = on ? `${sorted.length} OF ${rows.length - pinned.length} MATCH ${on} FILTER${on > 1 ? 'S' : ''}` : `${rows.length} PERPS`;
  return el('div', { class: 'dk-body' },
    el('div', { class: 'dk-bar' }, el('b', { textContent: `SCREENER · ${VENUE_NAME[venue].toUpperCase()}` }), el('span', { class: 'dk-count', textContent: count }), input),
    askBar(), filtersBar, presets,
    el('div', { class: 'dk-scroll' }, el('table', { class: 'dk-table' }, el('thead', {}, el('tr', {}, ...th)), el('tbody', {}, ...pins, ...sorted.slice(0, 500).map(r => line(r, '')))))
  );
}

function moversView(): HTMLElement {
  const m = movers(rows);
  const box = (title: string, list: DeskRow[], val: (r: DeskRow) => [string, string]): HTMLElement => el('div', { class: 'dk-box' }, el('h4', { textContent: title }),
    el('table', { class: 'dk-table' }, el('tbody', {}, ...list.map(r => { const [v, cls] = val(r); return el('tr', { class: known.has(r.coin) ? 'go' : '', onclick: () => open(r.coin) }, el('td', { class: 'dk-coin', textContent: r.coin }), el('td', { textContent: px(r.last) }), el('td', { class: cls, textContent: v })); }))));
  return el('div', { class: 'dk-body dk-grid' },
    box('TOP GAINERS 24H', m.up, r => [pct(r.chg), tone(r.chg)]), box('TOP LOSERS 24H', m.down, r => [pct(r.chg), tone(r.chg)]), box('MOST TRADED 24H', m.busy, r => [`$${usd(r.vol)}`, '']),
    box('LONGS PAY MOST (FUNDING APR)', m.payLong, r => [`${r.apr.toFixed(1)}%`, tone(r.apr)]), box('SHORTS PAY MOST (FUNDING APR)', m.payShort, r => [`${r.apr.toFixed(1)}%`, tone(r.apr)]),
    el('div', { class: 'dk-box dk-note' }, el('h4', { textContent: 'HOW TO READ IT' }), el('p', { textContent: 'Markets with under $1M traded in 24 h are left out. Funding APR is the hourly rate times 24 × 365: positive means longs pay shorts. Extreme funding shows a crowded side, not a direction.' })));
}

let calKind: CalKind = 'all';
function calendarView(): HTMLElement {
  const now = Date.now();
  const all = [...calendar(now, 21), ...macroEvents(now, 60)].sort((a, b) => a.at - b.at);
  const list = all.filter(e => calKind === 'all' || kindOf(e) === calKind).slice(0, 60);
  const KINDS: [CalKind, string][] = [['all', 'ALL'], ['macro', 'US DATA & FED'], ['funding', 'FUNDING'], ['expiry', 'EXPIRIES'], ['markets', 'MARKET HOURS']];
  const picks = el('div', { class: 'dk-presets' }, el('b', { textContent: 'SHOW' }),
    ...KINDS.map(([k, label]) => el('button', { type: 'button', class: `dk-preset${k === calKind ? ' on' : ''}`, textContent: label, onclick: () => { calKind = k; paintScreen(); } })),
    el('button', { type: 'button', class: 'dk-preset', textContent: 'FULL ECONOMIC CALENDAR ▸', tip: 'Past releases with their figures, in your time zone', onclick: () => { void import('./workspace-tabs.ts').then(m => m.openApp('calendar')); } }));
  return el('div', { class: 'dk-body' }, picks, el('div', { class: 'dk-scroll' }, el('table', { class: 'dk-table dk-cal' },
    el('thead', {}, el('tr', {}, ...['UTC', 'IN', 'EVENT', 'SOURCE'].map(t => el('th', { textContent: t })))),
    el('tbody', {}, ...list.map(e => el('tr', { class: kindOf(e) === 'macro' ? 'dk-macro' : '' }, el('td', { textContent: new Date(e.at).toISOString().slice(5, 16).replace('T', ' ') }), el('td', { class: 'dk-in', textContent: until(e.at - now) }), el('td', { textContent: e.what }), el('td', { class: 'dk-venue', textContent: e.venue })))))),
    el('p', { class: 'dk-note', textContent: 'Fed decisions, CPI and jobs dates from the Federal Reserve and US Bureau of Labor Statistics schedules; funding, expiries, CME and US market hours worked out from each venue\'s published schedule. Holidays and schedule changes can move a time: the source is final.' }));
}

// ---- the strip -----------------------------------------------------------------------------------------------------------------------------

interface Key { key: string; label: string; code?: string; run: () => void }

/** Puts the GO key, function keys, benchmarks, tape, venue lamp and clocks under the toolbar; shown only in the RYUU DESK theme (toolbar.ts calls this once). */
export function mountDesk(store: Store, toolbar: HTMLElement, venues?: VenueControl, flow?: () => FlowBook | null): void {
  const command = (word: string): void => { void import('./command.ts').then(m => m.runCommand(store, word)); };
  const keys: Key[] = [
    { key: 'F1', label: 'HELP', code: 'F1', run: () => command('HELP') },
    { key: 'F2', label: 'MON', code: 'F2', run: () => toTab('MON') },
    { key: 'F3', label: 'MOV', code: 'F3', run: () => toTab('MOV') },
    { key: 'F4', label: 'NEWS', code: 'F4', run: () => command('NEWS') },
    { key: 'F6', label: 'FLOW', code: 'F6', run: () => command('FLOW') },
    { key: 'F7', label: 'AI', code: 'F7', run: () => command('AI') },
    { key: 'F8', label: 'ALRT', code: 'F8', run: () => command('ALERTS') },
    { key: 'F9', label: 'CAL', code: 'F9', run: () => toTab('CAL') },
    { key: '', label: 'CHART', run: () => command('CHART') },
    { key: '', label: 'MEMBER', run: () => command('MEMBER') },
  ];
  const go = el('button', { type: 'button', class: 'dk-go', tip: 'RYUU> command line ( / or Ctrl+K )', onclick: () => { void import('./command.ts').then(m => m.openCommand(store)); } }, 'GO');
  const fkeys = keys.map(k => el('button', { type: 'button', class: 'dk-key', tip: k.key ? `${k.key}: ${k.label}` : k.label, onclick: k.run }, k.key ? el('i', { textContent: k.key }) : '', k.label));
  const tape = el('div', { class: 'dk-tape', ariaLabel: 'Live markets' }), track = el('div', { class: 'dk-track' });
  tape.append(track);
  const bench = el('div', { class: 'dk-bench', ariaLabel: 'Benchmarks' });
  const lamp = el('span', { class: 'dk-venues', tip: 'Venues streaming now, of the ones chosen', textContent: '–/– LIVE' });
  const time = el('span', { class: 'dk-clock' });
  // Directive 14 §3.1: the Flow Alignment badge in the status strip (guide/flow-align.ts).
  const badge = flow ? flowBadge(store, flow, 'fb-desk') : null;
  const strip = el('div', { class: 'desk-strip' }, go, el('div', { class: 'dk-keys' }, ...fkeys), bench, tape, ...(badge ? [badge] : []), lamp, time);
  toolbar.append(strip);
  venues?.watch?.(entries => {
    const sum = venueSummary(entries), v = venueLamp(sum); lamp.textContent = v.text; lamp.dataset.state = v.state;
    // The welcome animation's owner telemetry reads it (site/assets/welcome-wave.js): N/11 VENUES LIVE.
    (window as unknown as { ryuuVenueLamp?: { live: number; total: number } }).ryuuVenueLamp = { live: sum.live, total: sum.total };
  });
  const paintBench = (): void => {
    bench.replaceChildren(...BENCHMARKS.map(c => {
      const r = rows.find(x => x.coin === c);
      return el('button', { type: 'button', class: 'dk-tick dk-bm', onclick: () => open(c) }, el('b', { textContent: c }), r ? ` ${px(r.last)} ` : ' … ', r ? el('span', { class: tone(r.chg), textContent: pct(r.chg) }) : '');
    }));
  };
  listeners.add(paintBench);
  paintBench();

  const paintTape = (): void => {
    const top = [...rows].filter(r => !(BENCHMARKS as readonly string[]).includes(r.coin)).sort((a, b) => b.vol - a.vol).slice(0, 16);
    if (!top.length) { track.replaceChildren(el('span', { class: 'dk-tick', textContent: failed ? 'FEED DELAYED' : 'LOADING MARKETS…' })); return; }
    const make = (): HTMLElement[] => top.map(r => el('button', { type: 'button', class: 'dk-tick', onclick: () => open(r.coin) }, el('b', { textContent: r.coin }), ` ${px(r.last)} `, el('span', { class: tone(r.chg), textContent: pct(r.chg) })));
    track.replaceChildren(...make(), ...make());
  };
  listeners.add(paintTape);
  paintTape();
  const tick = (): void => { time.replaceChildren(...worldClocks(Date.now()).map(([label, at]) => el('span', {}, el('i', { textContent: label }), ` ${at}`))); };
  setInterval(tick, 1000);
  tick();

  addEventListener('keydown', e => {
    if (!wanted() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keys.find(x => x.code === e.key);
    if (!k) return;
    e.preventDefault();
    k.run();
  });
  new MutationObserver(() => { if (wanted()) { if (!fetchedAt || Date.now() - fetchedAt > 15_000) void pull(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette', 'data-keystrip'] });
  poll();
}
