import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import { togglePanel, type Panel } from '../ui.ts';
import { activeBooks } from '../scope.ts';
import { currentCoin } from '../coin.ts';
import { price as priceText, usd } from '../format.ts';
import { venueMark } from '../venue-marks.ts';
import { venueLabel } from '../venues.ts';
import { venueCode } from '../panes/ladder-pieces.ts';
import { BAND, CELL_BP, WALL_FLOOR_USD, WALL_MULTIPLE, WallTracker, imbalance, nearestWall, restingText, type Wall } from '../panes/book-stats.ts';

/**
 * Ryuu Capital (directive 12 §2.3): the Order book statistics panel, from the order book's header (the bars key) or the WALLS command. It
 * counts only while it is open ("counting since HH:MM"), and starts again for another coin. Displayed depth only, never a call to trade.
 */

let open: { panel: Panel; stop: () => void } | null = null;
const REFRESH_MS = 1000;

const hhmm = (t: number): string => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

function venueTag(w: { id: string; venue: string }): HTMLElement {
  return el('span', { class: 'bs-venue', tip: venueLabel(w.venue) }, venueMark(w.id, 11), el('b', { textContent: venueCode(w.id) }));
}

function bar(cls: string, pct: number): HTMLElement { const i = el('i', { class: cls }); i.style.width = `${pct}%`; return i; }

function wallRow(label: string, w: Wall | null, extra?: string): HTMLElement {
  if (!w) return el('div', { class: 'bs-row' }, el('span', { class: 'bs-k', textContent: label }), el('span', { class: 'bs-none', textContent: 'none in 2%' }));
  const dist = `${w.distPct >= 0 ? '+' : ''}${w.distPct.toFixed(2)}%`;
  return el('div', { class: `bs-row bs-${w.side}` },
    el('span', { class: 'bs-k', textContent: label }),
    el('span', { class: 'bs-v' }, el('b', { textContent: priceText(w.price) }), ` ${dist} · $${usd(w.usd)} `, venueTag(w), extra ? ` · ${extra}` : ''));
}

/** Open (or close, when it is open by this anchor) the statistics panel by `anchor`. */
export function toggleBookStats(store: Store, anchor: HTMLElement): void {
  const tracker = new WallTracker();
  let coin = currentCoin().coin, last = 0, levels = store.state.levels;
  let body: HTMLElement | null = null;
  const draw = (): void => {
    if (!body) return;
    const state = store.state, books = activeBooks(state), mark = state.mark.price, now = Date.now();
    if (currentCoin().coin !== coin) { coin = currentCoin().coin; tracker.reset(); }
    const walls = tracker.observe(books, mark, now);
    const imb = imbalance(books, mark), c = tracker.counts, gone = c.pulled + c.filled, big = tracker.largest();
    const bidPct = Math.round(imb.share * 100);
    const ratio = imb.ask > 0 && imb.bid > 0 ? (imb.bid >= imb.ask ? `bids ${(imb.bid / imb.ask).toFixed(2)}× asks` : `asks ${(imb.ask / imb.bid).toFixed(2)}× bids`) : '–';
    body.replaceChildren(
      el('div', { class: 'bs-since', textContent: tracker.started ? `${coin} · counting since ${hhmm(tracker.started)} · ${books.length} books` : 'Waiting for the books…' }),
      el('h4', { textContent: `Wall imbalance (±${BAND * 100}%)` }),
      el('div', { class: 'bs-bar', tip: `Bids $${usd(imb.bid)} · asks $${usd(imb.ask)} within ${BAND * 100}% of the mark` },
        bar('bs-bid', bidPct), bar('bs-ask', 100 - bidPct)),
      el('div', { class: 'bs-row' }, el('span', { class: 'bs-k', textContent: `${bidPct}% bid` }), el('span', { class: 'bs-v', textContent: ratio })),
      el('h4', { textContent: 'Nearest walls' }),
      wallRow('Ask wall', nearestWall(walls, 'ask')),
      wallRow('Bid wall', nearestWall(walls, 'bid')),
      el('h4', { textContent: 'Largest wall' }),
      wallRow(big ? (big.side === 'bid' ? 'Bid' : 'Ask') : 'Wall', big, big ? `resting ${restingText(now - big.since)}` : undefined),
      el('h4', { textContent: 'Placed vs pulled' }),
      el('div', { class: 'bs-counts' },
        el('span', { tip: 'New walls that stood 3 s since counting began (those already there are not counted)' }, el('b', { textContent: String(c.placed) }), ' placed'),
        el('span', { class: 'bs-pulled', tip: 'Gone before the price reached it' }, el('b', { textContent: String(c.pulled) }), ' pulled'),
        el('span', { tip: 'Gone as the price traded into it' }, el('b', { textContent: String(c.filled) }), ' filled')),
      el('div', { class: 'bs-row' }, el('span', { class: 'bs-k', textContent: 'Pulled share' }), el('span', { class: 'bs-v', textContent: gone ? `${Math.round(c.pulled / gone * 100)}% of ${gone} gone` : '–' })),
      el('p', { class: 'bs-note', textContent: `A wall is one venue's ${CELL_BP} bp cell holding at least ${WALL_MULTIPLE}× that side's median cell and $${usd(WALL_FLOOR_USD)}, within ${BAND * 100}% of the mark (coarse books left out). Placed: a new wall that stood 3 s; pulled: a counted wall that went before the price reached it (a wall that only moved a few cells is the same wall; walls born within 0.1% of the price are quotes moving with it, shown but not counted). Read from displayed depth, with no order ids: an estimate, not a signal. Not financial advice.` }));
  };
  const panel = togglePanel(anchor, { title: 'Order book statistics', width: 340, align: 'right', stays: true, onClose: () => { open?.stop(); open = null; } }, (_tools, b) => { body = b; draw(); });
  if (!panel) return;
  last = Date.now();
  const unsub = store.subscribe(() => {
    const s = store.state;
    if (s.levels === levels) return;
    levels = s.levels;
    if (Date.now() - last < REFRESH_MS) return;
    last = Date.now();
    draw();
  });
  const timer = window.setInterval(() => { if (Date.now() - last >= REFRESH_MS * 3) { last = Date.now(); draw(); } }, REFRESH_MS * 3);
  open = { panel, stop: () => { unsub(); window.clearInterval(timer); body = null; } };
}
