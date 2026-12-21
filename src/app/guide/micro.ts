import type { Store } from '../store.ts';
import type { LiveBook } from '../wire.ts';
import { activeBooks } from '../scope.ts';

/**
 * Ryuu Capital (sprint 4 §2.1): the pressure at the best bid and ask over the last minute, worked out in the browser from the terminal's own
 * live books (order flow imbalance, Cont, Kukanov & Stoikov 2014): what was added to, pulled from and traded against the two touches, as a
 * share of all of it: +1 all pressure on the bid side (buyers), −1 all on the ask side. It describes the minute that has passed and says
 * nothing about the next one, so it is never coloured like a signal.
 *
 * Until 2026-12-21 this also read VPIN and a "liquidity fragility" label. Both are gone: they were high in quiet markets, the opposite of
 * what they were shown to mean.
 */

export interface Micro { ofi: number | null; ofiState: 'buy' | 'sell' | 'flat' | 'none' }

const NONE: Micro = { ofi: null, ofiState: 'none' };
let latest: Micro = NONE;
/** The latest reading (the Pulse box and Read This Chart use it). */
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

// --- Reading the page -----------------------------------------------------------------------------------------------------------------------

const OFI_WINDOW = 60;

/** Keeps the reading current, once a second. */
export function watchPressure(store: Store): void {
  const last = new Map<string, { ts: number; touch: Touch }>();
  const steps: { t: number; e: number }[] = [];
  let market = '';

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
    latest = { ofi, ofiState };
  };

  tick();
  window.setInterval(tick, 1000);
}
