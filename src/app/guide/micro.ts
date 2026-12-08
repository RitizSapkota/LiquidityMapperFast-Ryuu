import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import type { FlowBook } from '../flow-book.ts';
import type { LiveBook } from '../wire.ts';
import { activeBooks, kindOf } from '../scope.ts';
import { instrumentShown } from '../cvd/ids.ts';

/**
 * Ryuu Capital (sprint 4 §2.1): three order-flow microstructure gauges for the coin on the map (BTC, ETH, HYPE, SOL and every other market),
 * worked out in the browser from the terminal's own live books and taker flow: no extra data source.
 *  - OFI (order flow imbalance, Cont, Kukanov & Stoikov 2014): what was added to, pulled from and traded against the best bid and ask, over the
 *    last minute, as a share of all of it: +1 all pressure on the bid side (buyers), −1 all on the ask side.
 *  - VPIN (volume-synchronised probability of informed trading, Easley, López de Prado & O'Hara 2012): the last 30 minutes of trading cut into
 *    50 buckets of equal volume; the average one-sidedness of a bucket. High when flow is lopsided ("toxic"), as before breakouts and cascades.
 *  - Liquidity fragility (Kyle's lambda, 1985): how far a dollar of net taker flow moved the price, minute by minute over 30 minutes, compared
 *    with how far the price moved anyway. DEEP: resting liquidity absorbed the flow; THIN & FRAGILE: small flow moved the price.
 * Descriptions of what happened, never a call to trade.
 */

export interface Micro {
  ofi: number | null; ofiState: 'buy' | 'sell' | 'flat' | 'none';
  vpin: number | null; vpinState: 'low' | 'elevated' | 'high' | 'none';
  /** Kyle's lambda, basis points per $1M of net taker flow; null until there is enough. */
  lambda: number | null; fragility: 'DEEP' | 'BALANCED' | 'THIN & FRAGILE' | null;
  /** The share of the typical minute's move that the typical minute's net flow explains (what `fragility` is read from). */
  impact: number | null;
}

const NONE: Micro = { ofi: null, ofiState: 'none', vpin: null, vpinState: 'none', lambda: null, fragility: null, impact: null };
let latest: Micro = NONE;
/** The gauges' latest reading (Read This Chart and Log Setup use it). */
export const microNow = (): Micro => latest;

// --- OFI ------------------------------------------------------------------------------------------------------------------------------------

export interface Touch { bidPx: number; bidUsd: number; askPx: number; askUsd: number }

/** A book's best bid and ask (its top bins), or null when either side is empty. */
export function touchOf(book: Pick<LiveBook, 'bids' | 'asks'>): Touch | null {
  let bidPx = -Infinity, bidUsd = 0, askPx = Infinity, askUsd = 0;
  const b = book.bids, a = book.asks;
  for (let i = 0; i < b.usd.length; i++) if (b.usd[i]! > 0 && b.hi[i]! > bidPx) { bidPx = b.hi[i]!; bidUsd = b.usd[i]!; }
  for (let i = 0; i < a.usd.length; i++) if (a.usd[i]! > 0 && a.lo[i]! < askPx) { askPx = a.lo[i]!; askUsd = a.usd[i]!; }
  return Number.isFinite(bidPx) && Number.isFinite(askPx) ? { bidPx, bidUsd, askPx, askUsd } : null;
}

/** One step of Cont–Kukanov–Stoikov order flow imbalance between two touches (USD; positive = pressure on the bid side). */
export function ofiStep(p: Touch, n: Touch): number {
  const bid = (n.bidPx >= p.bidPx ? n.bidUsd : 0) - (n.bidPx <= p.bidPx ? p.bidUsd : 0);
  const ask = (n.askPx <= p.askPx ? n.askUsd : 0) - (n.askPx >= p.askPx ? p.askUsd : 0);
  return bid - ask;
}

/** Net over gross of the steps: −1..1, null with nothing. */
export function ofiRatio(steps: readonly number[]): number | null {
  let net = 0, gross = 0;
  for (const e of steps) { net += e; gross += Math.abs(e); }
  return gross > 0 ? net / gross : null;
}

// --- VPIN -----------------------------------------------------------------------------------------------------------------------------------

/** VPIN from per-second taker buys and sells (USD), in `buckets` equal-volume buckets; null with too little trading. */
export function vpin(buys: readonly number[], sells: readonly number[], buckets = 50): number | null {
  let total = 0;
  for (let i = 0; i < buys.length; i++) total += buys[i]! + sells[i]!;
  if (!(total > 0)) return null;
  const size = total / buckets;
  let fill = 0, b = 0, s = 0, sum = 0, done = 0;
  for (let i = 0; i < buys.length; i++) {
    let vb = buys[i]!, vs = sells[i]!;
    while (vb + vs > 0) {
      const room = size - fill, v = vb + vs, take = Math.min(room, v), f = take / v;
      b += vb * f; s += vs * f; fill += take; vb -= vb * f; vs -= vs * f;
      if (fill >= size * (1 - 1e-9)) { sum += Math.abs(b - s) / size; done++; fill = 0; b = 0; s = 0; }
      if (take >= v) break;
    }
  }
  return done >= 10 ? sum / done : null;
}

// --- Kyle's lambda --------------------------------------------------------------------------------------------------------------------------

const median = (xs: number[]): number => { const a = [...xs].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2; };

/**
 * Kyle's lambda from per-minute net taker flow `q` (USD) and returns `r` (basis points): the least-squares slope, in bps per $1M, and the share
 * of the typical minute's move that the typical minute's net flow explains (`impact`). Null with fewer than 10 minutes or no flow.
 */
export function kyle(q: readonly number[], r: readonly number[]): { lambda: number; impact: number } | null {
  const n = Math.min(q.length, r.length);
  if (n < 10) return null;
  let mq = 0, mr = 0;
  for (let i = 0; i < n; i++) { mq += q[i]!; mr += r[i]!; }
  mq /= n; mr /= n;
  let cov = 0, vq = 0;
  for (let i = 0; i < n; i++) { cov += (q[i]! - mq) * (r[i]! - mr); vq += (q[i]! - mq) ** 2; }
  if (!(vq > 0)) return null;
  const slope = cov / vq;                                       // bps per dollar
  const moveTypical = median(r.slice(0, n).map(Math.abs)), flowTypical = median(q.slice(0, n).map(Math.abs));
  const impact = moveTypical > 0 ? Math.max(0, slope) * flowTypical / moveTypical : 0;
  return { lambda: slope * 1e6, impact };
}

export const fragilityOf = (impact: number): Micro['fragility'] => impact < 0.35 ? 'DEEP' : impact < 0.7 ? 'BALANCED' : 'THIN & FRAGILE';

// --- Reading the page -----------------------------------------------------------------------------------------------------------------------

const OFI_WINDOW = 60, LONG_S = 1800;

/** The gauges as a strip of three chips, kept current (OFI every second, VPIN and lambda every five). */
export function microGauges(store: Store, flow: () => FlowBook | null): HTMLElement {
  const chip = (cls: string): HTMLElement => el('span', { class: `micro-chip ${cls}`, textContent: '–' });
  const ofiEl = chip('mc-ofi'), vpinEl = chip('mc-vpin'), liqEl = chip('mc-liq');
  const strip = el('span', { class: 'micro-strip' }, ofiEl, vpinEl, liqEl);
  const last = new Map<string, { ts: number; touch: Touch }>();
  const steps: { t: number; e: number }[] = [];
  let market = '', slow = 0;

  const tick = (): void => {
    const state = store.state, now = Date.now();
    if (state.marketId !== market) { market = state.marketId; last.clear(); steps.length = 0; latest = NONE; }
    // OFI: each book's touch against its previous frame.
    let e = 0;
    for (const book of activeBooks(state)) {
      const t = touchOf(book), prev = last.get(book.id);
      if (!t) continue;
      if (prev && book.timestamp !== prev.ts) e += ofiStep(prev.touch, t);
      last.set(book.id, { ts: book.timestamp, touch: t });
    }
    steps.push({ t: now, e });
    while (steps.length && steps[0]!.t < now - OFI_WINDOW * 1000) steps.shift();
    const ofi = ofiRatio(steps.map(s => s.e));
    const ofiState: Micro['ofiState'] = ofi === null ? 'none' : ofi > 0.2 ? 'buy' : ofi < -0.2 ? 'sell' : 'flat';
    latest = { ...latest, ofi, ofiState };
    // VPIN and Kyle's lambda from the taker flow, every five seconds.
    const f = flow();
    if (f && (slow++ % 5 === 0)) {
      const shown = instrumentShown(state), to = Math.floor(now / 1000) - 1, from = to - LONG_S + 1;
      const series = f.ids.filter(id => shown(id) && kindOf(state.markets, id)).map(id => f.get(id)!).filter(s => s && !s.empty);
      const buys: number[] = [], sells: number[] = [];
      for (let sec = from; sec <= to; sec++) {
        let d = 0, g = 0;
        for (const s of series) { d += s.delta(sec, sec); g += s.gross(sec, sec); }
        buys.push(Math.max(0, (g + d) / 2)); sells.push(Math.max(0, (g - d) / 2));
      }
      const v = vpin(buys, sells);
      const main = f.get(state.marketId), q: number[] = [], r: number[] = [];
      if (main && !main.empty) {
        for (let m = from; m + 59 <= to; m += 60) {
          const p0 = main.priceAt(m - 1), p1 = main.priceAt(m + 59);
          if (!(p0 > 0 && p1 > 0)) continue;
          let net = 0;
          for (let i = m - from; i < m - from + 60; i++) net += buys[i]! - sells[i]!;
          q.push(net); r.push((p1 / p0 - 1) * 1e4);
        }
      }
      const k = kyle(q, r);
      latest = { ...latest, vpin: v, vpinState: v === null ? 'none' : v < 0.3 ? 'low' : v < 0.5 ? 'elevated' : 'high',
        lambda: k?.lambda ?? null, impact: k?.impact ?? null, fragility: k ? fragilityOf(k.impact) : null };
    }
    paint();
  };

  const paint = (): void => {
    const m = latest;
    ofiEl.textContent = m.ofi === null ? 'OFI –' : `OFI ${m.ofi >= 0 ? '+' : '−'}${Math.abs(m.ofi).toFixed(2)}`;
    ofiEl.dataset.state = m.ofiState;
    ofiEl.dataset.tip = `Order Flow Imbalance, last 60 s: limit orders added, pulled and traded at the best bid and ask, net over gross (−1 to +1). ${m.ofiState === 'buy' ? 'Pressure is on the bid side.' : m.ofiState === 'sell' ? 'Pressure is on the ask side.' : 'No clear side.'} A description, not a signal. Not financial advice.`;
    vpinEl.textContent = m.vpin === null ? 'VPIN –' : `VPIN ${m.vpin.toFixed(2)}`;
    vpinEl.dataset.state = m.vpinState;
    vpinEl.dataset.tip = `Toxic Flow Meter (VPIN), last 30 min in 50 equal-volume buckets: how one-sided the taker flow was (0 balanced, 1 all one side). ${m.vpinState === 'high' ? 'High: lopsided flow, often seen before breakouts and liquidation cascades.' : m.vpinState === 'elevated' ? 'Elevated.' : m.vpinState === 'low' ? 'Low: two-way flow.' : 'Waiting for trades.'} Not financial advice.`;
    liqEl.textContent = m.fragility ?? 'LIQ –';
    liqEl.dataset.state = m.fragility === 'DEEP' ? 'deep' : m.fragility === 'BALANCED' ? 'balanced' : m.fragility ? 'thin' : 'none';
    liqEl.dataset.tip = `Liquidity Fragility (Kyle's lambda), last 30 min by the minute: ${m.lambda === null ? 'waiting for enough minutes.' : `${m.lambda.toFixed(2)} bps per $1M of net taker flow; a typical minute's net flow explains ${Math.round((m.impact ?? 0) * 100)}% of a typical minute's move.`} DEEP: resting liquidity absorbed the flow. THIN & FRAGILE: small orders moved the price. Not financial advice.`;
  };

  tick();
  window.setInterval(tick, 1000);
  return strip;
}
