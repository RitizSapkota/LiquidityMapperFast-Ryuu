/**
 * Ryuu Capital (2026-12-18, owner: "New feature we need", two posts showing GEX levels on a chart): gamma exposure of BTC options on
 * Deribit, from its free public book summary (one request: every option's open interest, mark volatility and underlying price).
 *
 * Each option's gamma comes from Black-Scholes at its own mark volatility (no rate: Deribit's options settle in BTC against a forward).
 * Its dollar gamma per 1 % move is gamma × open interest × S² × 0.01; calls count as positive and puts as negative, the usual reading
 * that dealers hold the calls the public sold them and are short the puts it bought. On that reading:
 * - Call wall: the strike whose calls hold the most gamma (often where a rally slows); put wall: the strike whose puts do (often where a
 *   fall slows).
 * - Gamma flip: the price at which the net gamma of the options chosen changes sign. Above it dealers' hedging tends to damp moves; below
 *   it, to add to them.
 * These are estimates from public open interest, not what any dealer holds; they describe, they do not forecast.
 */

export interface OptionRow { expiry: number; strike: number; call: boolean; oi: number; iv: number; under: number }

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
/** Deribit's options expire at 08:00 UTC. */
export const EXPIRY_HOUR_UTC = 8;

/** `BTC-25DEC26-47000-C` → its expiry (ms), strike and side; null for anything else. */
export function parseName(name: string): { expiry: number; strike: number; call: boolean } | null {
  const m = /^BTC-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:\.\d+)?)-([CP])$/.exec(name);
  if (!m) return null;
  const mon = MONTHS[m[2]!];
  if (mon === undefined) return null;
  return { expiry: Date.UTC(2000 + Number(m[3]), mon, Number(m[1]), EXPIRY_HOUR_UTC), strike: Number(m[4]), call: m[5] === 'C' };
}

/** The book summary's options (`public/get_book_summary_by_currency?currency=BTC&kind=option`), checked field by field. */
export function parseSummary(raw: unknown): OptionRow[] {
  const list = (raw as { result?: unknown })?.result;
  if (!Array.isArray(list)) return [];
  const out: OptionRow[] = [];
  for (const x of list as Record<string, unknown>[]) {
    const n = typeof x?.instrument_name === 'string' ? parseName(x.instrument_name) : null;
    const oi = Number(x?.open_interest), iv = Number(x?.mark_iv) / 100, under = Number(x?.underlying_price);
    if (!n || !(oi >= 0) || !(iv > 0) || !(under > 0)) continue;
    out.push({ ...n, oi, iv, under });
  }
  return out;
}

const YEAR_MS = 365 * 24 * 3600_000;
const phi = (x: number): number => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
/** Black-Scholes gamma (no rate) of an option at `s`, `years` to expiry, volatility `iv`; 0 at or past expiry. */
export function gammaOf(s: number, strike: number, years: number, iv: number): number {
  if (!(years > 0) || !(iv > 0) || !(s > 0) || !(strike > 0)) return 0;
  const v = iv * Math.sqrt(years), d1 = (Math.log(s / strike) + v * v / 2) / v;
  return phi(d1) / (s * v);
}
/** One option's dollar gamma per 1 % move at `s`, signed (calls +, puts −). */
export const dollarGamma = (o: OptionRow, s: number, now: number): number =>
  (o.call ? 1 : -1) * gammaOf(s, o.strike, (o.expiry - now) / YEAR_MS, o.iv) * o.oi * s * s * 0.01;

export type ExpiryKind = 'daily' | 'weekly' | 'monthly' | 'quarterly';
/** Deribit's cycle: Fridays weekly, the month's last Friday monthly, that of March, June, September and December quarterly. */
export function expiryKind(t: number): ExpiryKind {
  const d = new Date(t);
  if (d.getUTCDay() !== 5) return 'daily';
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 7)).getUTCMonth() !== d.getUTCMonth();
  if (!last) return 'weekly';
  return d.getUTCMonth() % 3 === 2 ? 'quarterly' : 'monthly';
}

export interface ExpiryStat { expiry: number; kind: ExpiryKind; calls: number; puts: number; total: number; usd: number; share: number; gammaShare: number }
/** Each expiry's open interest (BTC) and its value at the index, its share of the whole and of the absolute gamma. */
export function expiryStats(rows: readonly OptionRow[], now: number): ExpiryStat[] {
  const by = new Map<number, { calls: number; puts: number; usd: number; gamma: number }>();
  let all = 0, allGamma = 0;
  for (const o of rows) {
    if (o.expiry <= now) continue;
    const e = by.get(o.expiry) ?? { calls: 0, puts: 0, usd: 0, gamma: 0 };
    if (o.call) e.calls += o.oi; else e.puts += o.oi;
    e.usd += o.oi * o.under; const g = Math.abs(dollarGamma(o, o.under, now)); e.gamma += g;
    by.set(o.expiry, e); all += o.oi; allGamma += g;
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([expiry, e]) => ({ expiry, kind: expiryKind(expiry), calls: e.calls, puts: e.puts, total: e.calls + e.puts, usd: e.usd,
    share: all ? (e.calls + e.puts) / all : 0, gammaShare: allGamma ? e.gamma / allGamma : 0 }));
}

/** Which options count: all, those within 7 or 30 days, the next expiry, or one expiry (`only`) or every one up to it (`upTo`). */
export type GexScope = { kind: 'all' | 'd30' | 'd7' | 'next' } | { kind: 'only' | 'upTo'; expiry: number };
export function inScope(rows: readonly OptionRow[], scope: GexScope, now: number): OptionRow[] {
  const live = rows.filter(o => o.expiry > now);
  switch (scope.kind) {
    case 'all': return live;
    case 'd30': return live.filter(o => o.expiry <= now + 30 * 86_400_000);
    case 'd7': return live.filter(o => o.expiry <= now + 7 * 86_400_000);
    case 'next': { const next = Math.min(...live.map(o => o.expiry)); return live.filter(o => o.expiry === next); }
    case 'only': return live.filter(o => o.expiry === scope.expiry);
    case 'upTo': return live.filter(o => o.expiry <= scope.expiry);
  }
}
/** The last expiry the scope reaches (for "Up to Dec 25"), or null when none is left. */
export function scopeEnd(rows: readonly OptionRow[], scope: GexScope, now: number): number | null {
  const r = inScope(rows, scope, now);
  return r.length ? Math.max(...r.map(o => o.expiry)) : null;
}

export interface Wall { strike: number; usd: number }
export interface GexLevels {
  spot: number;
  /** The two strikes whose calls hold the most gamma, and the two whose puts do (dollars per 1 % move at the spot). */
  callWalls: Wall[]; putWalls: Wall[];
  /** Where the net gamma changes sign nearest the spot (null where it does not within ±50 %). */
  flip: number | null;
  /** The net dollar gamma per 1 % at the spot: positive above the flip, negative below. */
  net: number;
  /** BTC of open interest counted. */
  oi: number;
}

/** Net dollar gamma per 1 % of the options at `s`. */
export const netAt = (rows: readonly OptionRow[], s: number, now: number): number => rows.reduce((t, o) => t + dollarGamma(o, s, now), 0);

export function gexLevels(rows: readonly OptionRow[], now: number, spot: number = rows[0]?.under ?? 0): GexLevels | null {
  if (!rows.length || !(spot > 0)) return null;
  // The usual definition: the strike whose calls hold the most gamma, and the strike whose puts do (each side on its own).
  const calls = new Map<number, number>(), puts = new Map<number, number>();
  let oi = 0;
  for (const o of rows) { oi += o.oi; const m = o.call ? calls : puts; m.set(o.strike, (m.get(o.strike) ?? 0) + Math.abs(dollarGamma(o, spot, now))); }
  const top = (m: Map<number, number>): Wall[] => [...m.entries()].filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([strike, usd]) => ({ strike, usd }));
  const callWalls = top(calls), putWalls = top(puts);
  // The flip: net gamma on a grid of prices from −50 % to +50 % (0.25 % apart), the sign change nearest the spot, placed between the two.
  const steps = 400, lo = spot * 0.5, step = spot / steps;
  let flip: number | null = null, best = Infinity, prevS = lo, prev = netAt(rows, lo, now);
  for (let i = 1; i <= steps; i++) {
    const s = lo + i * step, n = netAt(rows, s, now);
    if ((prev < 0 && n >= 0) || (prev > 0 && n <= 0)) {
      const at = prev === n ? s : prevS + (s - prevS) * (prev / (prev - n));
      if (Math.abs(at - spot) < best) { best = Math.abs(at - spot); flip = at; }
    }
    prevS = s; prev = n;
  }
  return { spot, callWalls, putWalls, flip, net: netAt(rows, spot, now), oi };
}

export const DERIBIT_SUMMARY = 'https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option';
