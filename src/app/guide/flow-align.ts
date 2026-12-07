import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import type { FlowBook } from '../flow-book.ts';
import { activeBooks, kindOf } from '../scope.ts';
import { instrumentShown } from '../cvd/ids.ts';
import { imbalance } from '../panes/book-stats.ts';

/**
 * Ryuu Capital (directive 14 §1.2 / §3.1): the Flow Alignment badge. Four readings of the last five minutes in one word, so the flow can be
 * read at a glance instead of across four panes: spot taker flow (spot CVD), perpetual taker flow (perp CVD), open interest, and the resting
 * book within 1% of the price. "FLOW 4/4 BULLISH ALIGNED" when all four lean the same way, "ABSORPTION DETECTED" when heavy taker flow one
 * way left the price where it was (or moved it the other way), "MIXED / CHOP" otherwise. A description of what happened, never a call to
 * trade. In English, like Ryuu's other panels under guide/.
 */

export const WINDOW_S = 300;
/** A taker side counts when its net is at least this share of everything traded in the window. */
export const FLOW_SHARE = 0.03;
/** Absorption: the net is at least this share of what traded, and the price moved less than `FLAT_PCT` its way. */
export const ABSORB_SHARE = 0.2, FLAT_PCT = 0.03;
/** Open interest counts as rising or falling past this (%); the book leans past this share of its dollars. */
export const OI_PCT = 0.05, BOOK_LEAN = 0.55;

export interface FlowInputs {
  spot: number; perp: number; /** Everything traded (buys + sells) in the window, USD. */ gross: number;
  /** The price's change over the window, %; null when unknown. */ pricePct: number | null;
  /** Open interest's change, %; null when unknown. */ oiPct: number | null;
  /** The bid's share of the resting dollars within 1% (0.5 = even); null with no book. */ bookShare: number | null;
}
export type FlowState = 'bull' | 'bear' | 'mixed' | 'absorb' | 'none';
export interface FlowRead { state: FlowState; score: number; text: string; detail: string }

const sign = (x: number, dz: number): number => x > dz ? 1 : x < -dz ? -1 : 0;

export function flowAlignment(i: FlowInputs): FlowRead {
  if (!(i.gross > 0)) return { state: 'none', score: 0, text: 'FLOW –', detail: 'Waiting for trades.' };
  const dz = i.gross * FLOW_SHARE, net = i.spot + i.perp, dir = sign(net, dz);
  const oi = i.oiPct === null ? 0 : sign(i.oiPct, OI_PCT), book = i.bookShare === null ? 0 : i.bookShare > BOOK_LEAN ? 1 : i.bookShare < 1 - BOOK_LEAN ? -1 : 0;
  const parts = [
    `spot ${fmt(i.spot)}`, `perp ${fmt(i.perp)}`,
    `OI ${i.oiPct === null ? 'n/a' : `${i.oiPct >= 0 ? '+' : ''}${i.oiPct.toFixed(2)}%`}`,
    `book ${i.bookShare === null ? 'n/a' : `${Math.round(i.bookShare * 100)}% bid`}`,
    ...(i.pricePct === null ? [] : [`price ${i.pricePct >= 0 ? '+' : ''}${i.pricePct.toFixed(2)}%`]),
  ];
  const detail = `Last 5 min: ${parts.join(' · ')}.`;
  if (Math.abs(net) >= i.gross * ABSORB_SHARE && i.pricePct !== null && i.pricePct * Math.sign(net) < FLAT_PCT) {
    return { state: 'absorb', score: 0, text: 'ABSORPTION DETECTED', detail: `${net > 0 ? 'Heavy taker buying' : 'Heavy taker selling'} did not move the price its way. ${detail}` };
  }
  if (dir === 0) return { state: 'mixed', score: 0, text: 'FLOW 0/4 MIXED / CHOP', detail };
  // Open interest rising counts with the side the takers are on (new positions behind the move); the book counts when it leans that way.
  const score = [sign(i.spot, dz) === dir, sign(i.perp, dz) === dir, oi === 1, book === dir].filter(Boolean).length;
  const word = dir > 0 ? 'BULLISH' : 'BEARISH';
  return score >= 3
    ? { state: dir > 0 ? 'bull' : 'bear', score, text: `FLOW ${score}/4 ${word} ALIGNED`, detail }
    : { state: 'mixed', score, text: `FLOW ${score}/4 MIXED / CHOP`, detail };
}

function fmt(usd: number): string {
  const a = Math.abs(usd), s = usd < 0 ? '−' : '+';
  return a >= 1e9 ? `${s}$${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${s}$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${s}$${Math.round(a / 1e3)}K` : `${s}$${Math.round(a)}`;
}

/** The readings now, from the page's flow, open interest and books. */
export function readFlow(store: Store, flow: FlowBook, nowMs = Date.now()): FlowInputs {
  const state = store.state, to = Math.floor(nowMs / 1000) - 1, from = to - WINDOW_S + 1, shown = instrumentShown(state);
  let spot = 0, perp = 0, gross = 0;
  for (const id of flow.ids) {
    const s = flow.get(id), kind = kindOf(state.markets, id);
    if (!s || s.empty || !kind || !shown(id)) continue;
    const d = s.delta(from, to);
    if (kind === 'spot') spot += d; else perp += d;
    gross += s.gross(from, to);
  }
  const main = flow.get(state.marketId);
  const p0 = main?.priceAt(from) ?? 0, p1 = main?.priceAt(to) ?? 0;
  const pricePct = p0 > 0 && p1 > 0 ? (p1 / p0 - 1) * 100 : null;
  // Open interest: [start, open, high, low, close] bars of the chart's timeframe; the change over about 15 minutes (at least one bar).
  const bars = state.oi, n = bars.length, last = bars[n - 1];
  let oiPct: number | null = null;
  if (last && last[4] > 0 && n >= 2) {
    const barMs = Math.max(60_000, last[0] - bars[n - 2]![0]), back = Math.min(n - 1, Math.max(1, Math.round(15 * 60_000 / barMs)));
    const prev = bars[n - 1 - back]!;
    if (prev[4] > 0) oiPct = (last[4] / prev[4] - 1) * 100;
  }
  const books = activeBooks(state), mark = state.mark.price;
  const imb = books.length && mark > 0 ? imbalance(books, mark, 0.01) : null;
  return { spot, perp, gross, pricePct, oiPct, bookShare: imb && imb.bid + imb.ask > 0 ? imb.share : null };
}

/** A badge, kept current every two seconds (it lives as long as the page: the toolbar keeps it across its layouts). */
export function flowBadge(store: Store, flow: () => FlowBook | null, extraClass = ''): HTMLElement {
  const badge = el('span', { class: `flow-badge ${extraClass}`.trim(), textContent: 'FLOW –' });
  badge.dataset.state = 'none';
  const tick = (): void => {
    const f = flow();
    if (!f) return;
    const r = flowAlignment(readFlow(store, f));
    if (badge.textContent !== r.text) badge.textContent = r.text;
    badge.dataset.state = r.state;
    badge.dataset.tip = `${r.detail} Spot CVD, perp CVD, open interest and the resting book within 1%, over the last 5 minutes, for the markets on the map. A description, not a signal. Not financial advice.`;
  };
  tick();
  window.setInterval(tick, 2000);
  return badge;
}
