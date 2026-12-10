/**
 * Ryuu (2026-12-10, Epic 2 item 4): the cross-venue strip's sums, pure and stateless so the tests and the Rust kernel (crates/hlm-kernels
 * `cross_corr`) can check one another. Everything comes from books the terminal already reads; nothing here fetches.
 *  - USD spot premium: Coinbase's USD spot mid against the USDT spot mids, the USDT ones put in USD at the live stablecoin rate.
 *  - Spot-perp basis: (perp mid − spot mid) / spot mid, raw, in bps and $ (never annualised: a perpetual's spread is not a term basis).
 *  - Depth impact: how far price must move to fill a notional against the visible aggregated book, tiers scaled to the coin's depth.
 *  - Lead-lag: cross-correlation of short returns between venues; a leader only when the evidence is clear.
 * Descriptions of what the books show now, never a forecast or a call to trade.
 */

/** Median of the finite values; null when there are none. */
export function median(xs: readonly number[]): number | null {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b), m = s.length >> 1;
  return s.length === 0 ? null : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Premium of `usdMid` (a USD-quoted spot mid) over `usdtMid` (USDT spot) once that is put in USD at `usdtUsd` (1 when both are already aligned). */
export function premium(usdMid: number, usdtMid: number, usdtUsd: number): { bps: number; usd: number } | null {
  const ref = usdtMid * usdtUsd;
  if (!(usdMid > 0 && ref > 0)) return null;
  return { bps: (usdMid / ref - 1) * 1e4, usd: usdMid - ref };
}

/** Raw spot-perp basis: (perp − spot) / spot in bps, and the gap in the quote's units. */
export function basis(perpMid: number, spotMid: number): { bps: number; usd: number } | null {
  if (!(perpMid > 0 && spotMid > 0)) return null;
  return { bps: (perpMid - spotMid) / spotMid * 1e4, usd: perpMid - spotMid };
}

// --- Depth impact ----------------------------------------------------------------------------------------------------------------------------

/** One side's levels, price and USD, any order (they are sorted here). */
export interface SideLevels { px: readonly number[]; usd: readonly number[] }

/** USD resting within `pct` of `mid` on one side (asks above, bids below). */
export function depthWithin(side: SideLevels, mid: number, pct: number, ask: boolean): number {
  let s = 0;
  for (let i = 0; i < side.px.length; i++) {
    const p = side.px[i]!, u = side.usd[i]!;
    if (!(u > 0)) continue;
    if (ask ? p >= mid && p <= mid * (1 + pct) : p <= mid && p >= mid * (1 - pct)) s += u;
  }
  return s;
}

/** The largest of 1, 2, 5 × 10^k not above `x`. */
export function niceFloor(x: number): number {
  if (!(x > 0)) return 0;
  const k = Math.pow(10, Math.floor(Math.log10(x))), f = x / k;
  return (f >= 5 ? 5 : f >= 2 ? 2 : 1) * k;
}

export const MAJOR_TIERS: readonly number[] = [500_000, 2_000_000, 10_000_000];
/**
 * The notionals shown for a coin whose thinner side holds `depth2pct` USD within 2 % of mid: $500k / $2M / $10M for a major (a book of $40M
 * or more there), else 1.25 %, 5 % and 25 % of that depth on the 1-2-5 grid, never above the major tiers, at least $1k.
 */
export function impactTiers(depth2pct: number): number[] {
  if (depth2pct >= 40_000_000) return [...MAJOR_TIERS];
  return [0.0125, 0.05, 0.25].map((f, i) => Math.min(MAJOR_TIERS[i]!, Math.max(1_000, niceFloor(depth2pct * f))));
}

/** Bps the price must move from `mid` to fill `notional` against one side, or null when the visible book runs out first ('>visible book'). */
export function impactBps(side: SideLevels, mid: number, notional: number, ask: boolean): number | null {
  const idx = side.px.map((_, i) => i).filter(i => side.usd[i]! > 0 && (ask ? side.px[i]! >= mid : side.px[i]! <= mid));
  idx.sort((a, b) => ask ? side.px[a]! - side.px[b]! : side.px[b]! - side.px[a]!);
  let sum = 0;
  for (const i of idx) {
    sum += side.usd[i]!;
    if (sum >= notional) return Math.abs(side.px[i]! / mid - 1) * 1e4;
  }
  return null;
}

// --- Lead-lag --------------------------------------------------------------------------------------------------------------------------------

/**
 * Pearson correlation of a[t] with b[t + k] for every k in −maxLag..maxLag (index maxLag + k), over the overlap; 0 where a series is flat.
 * The TypeScript twin of crates/hlm-kernels `cross_corr` (the same sums, in the same order).
 */
export function crossCorr(a: ArrayLike<number>, b: ArrayLike<number>, maxLag: number): Float64Array {
  const n = Math.min(a.length, b.length), out = new Float64Array(2 * maxLag + 1);
  for (let k = -maxLag; k <= maxLag; k++) {
    const i0 = Math.max(0, -k), i1 = Math.min(n, n - k), m = i1 - i0;
    if (m < 3) continue;
    let sa = 0, sb = 0;
    for (let i = i0; i < i1; i++) { sa += a[i]!; sb += b[i + k]!; }
    const ma = sa / m, mb = sb / m;
    let cov = 0, va = 0, vb = 0;
    for (let i = i0; i < i1; i++) { const x = a[i]! - ma, y = b[i + k]! - mb; cov += x * y; va += x * x; vb += y * y; }
    out[maxLag + k] = va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
  }
  return out;
}

export const LEAD_R_MIN = 0.35, LEAD_MARGIN = 0.08;
/**
 * Whether venue A leads B, from their cross-correlation (crossCorr(A, B)): the best positive lag k (A moves, B follows k steps later) counts
 * only when its r is at least LEAD_R_MIN and beats the mirrored lag −k by LEAD_MARGIN; the caller also requires both venues' ticks to be fresh.
 */
export function leadOf(corr: ArrayLike<number>, maxLag: number): { lag: number; r: number; opposite: number } | null {
  let best = 0, r = -Infinity;
  for (let k = 1; k <= maxLag; k++) if (corr[maxLag + k]! > r) { r = corr[maxLag + k]!; best = k; }
  if (best === 0) return null;
  const opposite = corr[maxLag - best]!;
  return r >= LEAD_R_MIN && r - opposite >= LEAD_MARGIN ? { lag: best, r, opposite } : null;
}

/** Log returns of a price series (0 where either price is missing). */
export function returnsOf(px: ArrayLike<number>): Float64Array {
  const out = new Float64Array(Math.max(0, px.length - 1));
  for (let i = 1; i < px.length; i++) { const a = px[i - 1]!, b = px[i]!; out[i - 1] = a > 0 && b > 0 ? Math.log(b / a) : 0; }
  return out;
}
