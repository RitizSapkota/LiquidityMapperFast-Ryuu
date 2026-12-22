/**
 * DOM (Ryuu, 2026-12-15, owner: "DOM and other advanced order flow features like ... Exocharts, Sierra and Bookmap"): a depth-of-market
 * ladder in the style of Sierra Chart's and Bookmap's, beside the chart. One row per price step around the price, columns:
 *   Sold     every market sell that traded at that row since the panel opened (or since Reset), in USD
 *   Bid      resting bids at that row, every venue switched on added up (the Desk's venues and Spot / Perp filter), with a depth bar
 *   Price    the row's price; the chart's own price lit, the best bid and offer marked
 *   Ask      resting asks, with a depth bar
 *   Bought   every market buy that traded at that row
 *   +/-      what was added to (+) or taken from (-) the row's resting size over the last 5 seconds, what traded there set apart
 * Read only: no orders are sent from it. Members only; Office switch `dom`.
 *
 * What it counts (review 2026-12-21: it showed large orders only, walls no row held and pulls that were fills):
 *  - trades come from the page's tape (`TapeRing`: every order, small ones too), of the markets the Bid and Ask columns count;
 *  - a book sent in bands wider than a row (Hyperliquid's, about $100 on BTC) is left out of the rows and named under them: one row would
 *    hold a whole band and read as a wall;
 *  - each venue is compared with itself 5 seconds ago, so one that drops out or comes back is not a pull or a stack;
 *  - the rows keep their size while the price moves across a round number, and another row size counts the held trades again.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { usd, price as fmtPrice } from '../format.ts';
import { activeBooks, inScope } from '../scope.ts';
import { venueLabel } from '../venues.ts';
import { replaying } from '../replay/clock.ts';
import { BOUNDARY, type TapeRing } from '../tape/ring.ts';
import { switchedOff } from './announce.ts';
import type { Store, AppState } from '../store.ts';
import type { LiveBook } from '../../shared/wire.ts';

export interface DomRow { row: number; bid: number; ask: number; sold: number; bought: number; change: number }

/** A row step near 1/20,000 of the price, on a 1-2-2.5-5 scale (exported for the tests). */
export function domStep(px: number, factor = 1): number {
  const raw = Math.max(1e-9, px / 20_000 * factor), mag = 10 ** Math.floor(Math.log10(raw));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * mag >= raw - 1e-12) return +(f * mag).toPrecision(6);
  return 10 * mag;
}

/**
 * The step the rows keep: `held` while the price stays near the one it was chosen for (`at`), so crossing 50,000 does not change the rows
 * under the eye; a new one once the price is a quarter away from it, or where none is held (exported for the tests).
 */
export function heldStep(px: number, factor: number, held: { step: number; at: number } | null): { step: number; at: number } {
  return held && Math.abs(px / held.at - 1) < 0.25 ? held : { step: domStep(px, factor), at: px };
}

const rowOf = (price: number, step: number): number => Math.floor(price / step + 1e-9);
type Book = Pick<LiveBook, 'bids' | 'asks'>;
type Rows = { bids: Map<number, number>; asks: Map<number, number> };

/** Whether a book's prices come in bands wider than a row: which row its size rests at is not known then (exported for the tests). */
export function tooWide(book: Book, step: number): boolean {
  for (const side of [book.bids, book.asks]) for (let i = 0; i < side.usd.length; i++) if (side.usd[i]! > 0 && side.hi[i]! - side.lo[i]! > step * 1.001) return true;
  return false;
}

/** Resting USD per row (row = floor(price / step)) on each side, from the books' levels, within `reach` rows of `centre` (exported for the tests). */
export function bookRows(books: readonly Book[], step: number, centre = 0, reach = Infinity): Rows {
  const bids = new Map<number, number>(), asks = new Map<number, number>();
  for (const b of books) for (const [side, out] of [[b.bids, bids], [b.asks, asks]] as const) {
    for (let i = 0; i < side.usd.length; i++) {
      const r = rowOf((side.lo[i]! + side.hi[i]!) / 2, step);
      if (Number.isFinite(r) && side.usd[i]! > 0 && Math.abs(r - centre) <= reach) out.set(r, (out.get(r) ?? 0) + side.usd[i]!);
    }
  }
  return { bids, asks };
}

/** One venue's rows at one moment; `epoch` changes when its book covers more or was seeded again (`LiveBook.epoch`). */
export interface VenueRows extends Rows { epoch: number }
export interface DomSnap { at: number; venues: Map<string, VenueRows> }
/** A trade of the last seconds, for telling a fill from a pull; `at` is when the page read it (its clock, as the snapshots', not the exchange's). */
export interface DomFill { at: number; id: string; row: number; side: 'buy' | 'sell'; usd: number }

/**
 * What was added to (+) or taken from (-) each side's rows between two moments, the trades there set apart: a market sell takes resting bids,
 * a market buy resting asks, so what traded is put back before the two are compared (a row filled and refilled reads as added). Only the
 * venues in both, with the same coverage, are compared (exported for the tests).
 */
export function rowChanges(then: DomSnap, now: DomSnap, fills: readonly DomFill[]): Rows {
  const bids = new Map<number, number>(), asks = new Map<number, number>(), both = new Set<string>();
  const add = (m: Map<number, number>, r: number, v: number): void => { m.set(r, (m.get(r) ?? 0) + v); };
  for (const [id, b] of now.venues) {
    const a = then.venues.get(id);
    if (!a || a.epoch !== b.epoch) continue;
    both.add(id);
    for (const [r, v] of b.bids) add(bids, r, v);
    for (const [r, v] of a.bids) add(bids, r, -v);
    for (const [r, v] of b.asks) add(asks, r, v);
    for (const [r, v] of a.asks) add(asks, r, -v);
  }
  for (const f of fills) if (f.at > then.at && f.at <= now.at && both.has(f.id)) add(f.side === 'sell' ? bids : asks, f.row, f.usd);
  return { bids, asks };
}

/**
 * The trades at each row since a moment, counted from the page's tape. It keeps where it started, so another row size or another choice of
 * markets counts the same trades again instead of starting over (exported for the tests).
 */
export class DomTrades {
  rows = new Map<number, { sold: number; bought: number }>();
  /** The trades of the last seconds, oldest first (`rowChanges`). */
  recent: DomFill[] = [];
  /** When the count began (page clock), and since when trades are missing from it (a reconnect, a tape that was off), or null. */
  since = 0; gapAt: number | null = null;
  #from = 0; #read = 0; #generation = -1;

  /** Count from now on. */
  start(ring: TapeRing | null, now: number): void {
    this.rows = new Map(); this.recent = []; this.since = now; this.gapAt = null;
    this.#from = this.#read = ring?.written ?? 0; this.#generation = ring?.generation ?? -1;
  }

  /** Count what is held again, from where it started (another row size, other markets). */
  recount(): void { this.rows = new Map(); this.recent = []; this.#read = this.#from; }

  /** Read what came since the last call: `wanted` says whose trades count. */
  read(ring: TapeRing | null, step: number, wanted: (id: string) => boolean, now: number, keepMs: number): void {
    if (!ring) return;
    if (ring.generation !== this.#generation) this.start(ring, now);
    // The oldest trades have left the tape: the count goes on from what it still holds, and says so.
    if (this.#read < ring.first) { this.#read = ring.first; this.gapAt = now; }
    if (this.#from < ring.first && this.#read === this.#from) this.#from = ring.first;
    for (const b of ring.boundaries) if (b.before >= this.#read && b.before < ring.written && b.before > this.#from && (b.reasons & ~BOUNDARY.start)) this.gapAt = ring.at(b.before).t;
    const fresh = now - keepMs, known = new Map<string, boolean>();
    for (let k = this.#read; k < ring.written; k++) {
      const o = ring.at(k);
      let take = known.get(o.id); if (take === undefined) known.set(o.id, take = wanted(o.id));
      if (!take) continue;
      const row = rowOf(o.price, step), cell = this.rows.get(row) ?? { sold: 0, bought: 0 }, size = Math.abs(o.usd), side = o.usd > 0 ? 'buy' as const : 'sell' as const;
      if (side === 'buy') cell.bought += size; else cell.sold += size;
      this.rows.set(row, cell);
      if (o.t >= fresh) this.recent.push({ at: now, id: o.id, row, side, usd: size });
    }
    this.#read = ring.written;
    while (this.recent.length && this.recent[0]!.at < fresh) this.recent.shift();
  }
}

const ROWS = 41, WINDOW_MS = 5_000;
/** How long the books may be silent before the ladder says so, and how old one venue's book may be before it is left out. */
/**
 * How the resting orders split, over the same number of rows under the price as over it: read from the rows on the screen, the side with more
 * of them shown (the price is seldom in the middle) looked the stronger for that alone.
 */
export function balance(books: readonly Book[], step: number, here: number, reach = 20): { bid: number; ask: number } {
  const { bids, asks } = bookRows(books, step, here, reach);
  let bid = 0, ask = 0;
  for (const [r, x] of bids) if (r <= here && r >= here - reach) bid += x;
  for (const [r, x] of asks) if (r >= here && r <= here + reach) ask += x;
  return { bid, ask };
}
const SILENT_MS = 4_000, OLD_BOOK_MS = 60_000;

export function mountDom(store: Store, tape: { ring: () => TapeRing | null; want: (on: boolean) => void }): void {
  if (document.querySelector('.dm-tab')) return;
  const tab = el('button', { type: 'button', class: 'dm-tab', tip: t('DOM: the depth of market ladder, every venue switched on added up, with the trades at each price. Read only.') }, el('i', { class: 'edge-chev', ariaHidden: 'true' }), el('span', { textContent: t('DOM') }));
  const heads: [string, string][] = [[t('Sold'), t('Every market sell that traded at this price since the panel opened')], [t('Bid'), t('Resting buy orders at this price')], [t('Price'), ''], [t('Ask'), t('Resting sell orders at this price')],
    [t('Bought'), t('Every market buy that traded at this price since the panel opened')], ['+/−', t('Orders added (+) or taken away (−) at this price in the last 5 seconds. What traded there is not counted as taken away.')]];
  const head = el('div', { class: 'dm-cols' }, ...heads.map(([s, tip]) => el('span', { textContent: s, ...(tip ? { tip } : {}) })));
  const body = el('div', { class: 'dm-body' });
  const stepSel = el('select', { class: 'dm-sel', ariaLabel: t('Row size') }, ...[1, 2, 5, 10, 25, 50].map(f => el('option', { value: String(f), textContent: `×${f}` })));
  const centre = el('button', { type: 'button', class: 'dm-btn', textContent: t('Centre') });
  const reset = el('button', { type: 'button', class: 'dm-btn', textContent: t('Reset'), tip: t('Clear the traded columns and count again from now') });
  const close = el('button', { type: 'button', class: 'wl-x', textContent: '×', ariaLabel: t('Close') });
  const foot = el('p', { class: 'dm-foot', textContent: t('Sizes in USD. Read only: no orders are sent from here. Not financial advice.') });
  // What the numbers leave out right now: a book in wide bands, one gone quiet, trades missed.
  const note = el('p', { class: 'dm-note', role: 'status' });
  const cover = el('div', { class: 'dm-cover', hidden: true });
  // Ryuu (2026-12-17, owner: "make DOM more visual and animated, like our order book"): the bid / ask balance of the rows shown, on top.
  const imbBid = el('i', { class: 'dm-imb-b' }), imbAsk = el('i', { class: 'dm-imb-a' }), imbText = el('span', { class: 'dm-imb-t' });
  const imb = el('div', { class: 'dm-imb', tip: t('Resting bids against resting asks in the rows shown') }, imbBid, imbAsk, imbText);
  const panel = el('aside', { class: 'dm-panel', ariaLabel: t('DOM') }, el('div', { class: 'wl-head' }, el('b', { textContent: t('DOM') }), el('span', { class: 'dm-tools' }, stepSel, centre, reset, close)), imb, head, body, cover, note, foot);
  document.body.append(tab, panel);

  let open = false, factor = 1, centreRow: number | null = null, held: { step: number; at: number } | null = null, timer = 0, lastPaint = 0, watch = 0, counted = '';
  const trades = new DomTrades(), history: DomSnap[] = [];
  const cells: HTMLElement[][] = [], rowsEl: HTMLElement[] = [];
  for (let i = 0; i < ROWS; i++) {
    const row = [0, 1, 2, 3, 4, 5].map(c => el('span', { class: ['dm-sold', 'dm-bid', 'dm-px', 'dm-ask', 'dm-bought', 'dm-chg'][c]! }));
    const line = el('div', { class: 'dm-row' }, ...row);
    cells.push(row); rowsEl.push(line); body.append(line);
  }
  // Only what changed is written, and a cell flashes by changing between two names of one animation: reading the layout to start it again
  // (`offsetWidth`) made the browser lay the page out about 60 times a second while the panel was open (measured 2026-12-21; 4 closed).
  const put = (n: HTMLElement, text: string): void => {
    if (n.textContent === text) return;
    const words = n.firstChild;   // written in place: a new text node each time is taken out of the layout and put back
    if (words && words === n.lastChild && words.nodeType === 3) words.nodeValue = text; else n.textContent = text;
  };
  const cls = (n: HTMLElement, name: string): void => { if (n.dataset.c !== name) { n.dataset.c = name; const f = n.dataset.f; n.className = f ? `${name} ${f}` : name; } };
  const wide = (n: HTMLElement, share: number): void => { const w = (Math.round(share * 100) / 100).toString(); if (n.dataset.w !== w) { n.dataset.w = w; n.style.setProperty('--w', w); } };
  const flash = (n: HTMLElement, name: string): void => {
    const next = n.dataset.f === `${name} dm-fa` ? `${name} dm-fb` : `${name} dm-fa`;
    n.dataset.f = next; n.className = `${n.dataset.c ?? ''} ${next}`;
  };
  for (const row of cells) for (const c of row) c.dataset.c = c.className;
  let seen = new Map<number, { sold: number; bought: number }>(), moved = new Map<string, number>();

  const say = (text: string): void => { put(note, text); note.hidden = !text; };
  const block = (text: string | null): void => { cover.hidden = text === null; if (text !== null) put(cover, text); panel.classList.toggle('dm-off', text !== null); };

  const paint = (): void => {
    timer = 0;
    if (!open) return;
    // A replay shows another day's market: today's book beside it would be read as that day's.
    if (replaying()) { block(t('The DOM is live only. It comes back when you leave the replay.')); say(''); return; }
    const state: AppState = store.state, px = state.mark.price, now = Date.now();
    if (!(px > 0)) return;
    held = heldStep(px, factor, held);
    const step = held.step, here = rowOf(px, step);
    if (centreRow === null || Math.abs(here - centreRow) > ROWS / 2 - 6) centreRow = here;
    const top = centreRow + (ROWS - 1) / 2;
    // Whose books and trades count: the venues switched on, inside the Spot / Perp filter. Another choice counts the held trades again.
    const wanted = (id: string): boolean => !state.disabledVenues.includes(id.split(':')[0]!) && inScope(state.scope, state.markets, id);
    const choice = `${step}|${state.scope}|${state.disabledVenues.join()}`;
    if (choice !== counted) { counted = choice; trades.recount(); history.length = 0; seen = new Map(); moved = new Map(); }
    trades.read(tape.ring(), step, wanted, now, WINDOW_MS + 1_000);
    const asOf = state.levels?.asOf ?? 0, silent = now - asOf;
    const left: string[] = [], old: string[] = [], books: LiveBook[] = [];
    for (const b of activeBooks(state)) {
      if (tooWide(b, step)) left.push(venueLabel(b.venue));
      // `lastBookAt` is the book's own last update; `timestamp` is the socket's, which a heartbeat keeps fresh over a frozen book.
      else if (state.feeds[b.id] ? !state.feeds[b.id]!.bookLive || now - state.feeds[b.id]!.lastBookAt > OLD_BOOK_MS : asOf - b.timestamp > OLD_BOOK_MS) old.push(venueLabel(b.venue));
      else books.push(b);
    }
    const snap: DomSnap = { at: now, venues: new Map(books.map(b => [b.id, { ...bookRows([b], step, centreRow!, ROWS * 2), epoch: b.epoch ?? 0 }])) };
    const bids = new Map<number, number>(), asks = new Map<number, number>();
    for (const v of snap.venues.values()) { for (const [r, x] of v.bids) bids.set(r, (bids.get(r) ?? 0) + x); for (const [r, x] of v.asks) asks.set(r, (asks.get(r) ?? 0) + x); }
    history.push(snap); while (history.length > 2 && now - history[1]!.at >= WINDOW_MS) history.shift();
    const changes = now - history[0]!.at >= WINDOW_MS * 0.8 ? rowChanges(history[0]!, snap, trades.recent) : null;
    // Bids stand under the price and asks over it; at the price's own row both can.
    const bidAt = (r: number): number => r <= here ? bids.get(r) ?? 0 : 0, askAt = (r: number): number => r >= here ? asks.get(r) ?? 0 : 0;
    let bestBid = -Infinity, bestAsk = Infinity;
    for (const r of bids.keys()) if (r <= here && r > bestBid) bestBid = r;
    for (const r of asks.keys()) if (r >= here && r < bestAsk) bestAsk = r;
    let maxSize = 1, maxTraded = 1;
    const sizes: number[] = [];
    for (let i = 0; i < ROWS; i++) {
      const r = top - i, b = bidAt(r), a = askAt(r);
      maxSize = Math.max(maxSize, b, a);  if (b || a) sizes.push(Math.max(b, a));
      const tr = trades.rows.get(r); if (tr) maxTraded = Math.max(maxTraded, tr.sold, tr.bought);
    }
    // A wall: a row over three times the median row shown (lit like the order book's walls).
    sizes.sort((x, y) => x - y);
    const wallAt = (sizes[sizes.length >> 1] ?? Infinity) * 3;
    const { bid: sumBid, ask: sumAsk } = balance(books, step, here);
    const share = sumBid + sumAsk > 0 ? sumBid / (sumBid + sumAsk) : 0.5;
    imbBid.style.transform = `scaleX(${share.toFixed(3)})`; imbAsk.style.transform = `scaleX(${(1 - share).toFixed(3)})`;
    put(imbText, `${t('Bid')} ${Math.round(share * 100)}% · ${usd(sumBid)} | ${usd(sumAsk)} · ${Math.round((1 - share) * 100)}% ${t('Ask')}`);
    const nowMoved = new Map<string, number>();
    for (let i = 0; i < ROWS; i++) {
      const r = top - i, [sold, bid, price, ask, bought, chg] = cells[i]!, b = bidAt(r), a = askAt(r), tr = trades.rows.get(r);
      const change = !changes ? 0 : r < here ? changes.bids.get(r) ?? 0 : r > here ? changes.asks.get(r) ?? 0 : (changes.bids.get(r) ?? 0) + (changes.asks.get(r) ?? 0);
      put(sold!, tr?.sold ? usd(tr.sold) : ''); wide(sold!, (tr?.sold ?? 0) / maxTraded);
      put(bought!, tr?.bought ? usd(tr.bought) : ''); wide(bought!, (tr?.bought ?? 0) / maxTraded);
      put(bid!, b ? usd(b) : ''); wide(bid!, b / maxSize);
      put(ask!, a ? usd(a) : ''); wide(ask!, a / maxSize);
      put(price!, fmtPrice(r * step, step));
      put(chg!, Math.abs(change) >= Math.max(10_000, maxSize * 0.02) ? (change > 0 ? '+' : '−') + usd(Math.abs(change)) : '');
      cls(chg!, 'dm-chg' + (change > 0 ? ' up' : change < 0 ? ' down' : ''));
      // A row flashes when its change grows large, not for as long as it stays so (the 5 second window holds it for about 20 paints).
      if (Math.abs(change) >= Math.max(25_000, maxSize * 0.08)) {
        const key = `${r}|${Math.sign(change)}`;
        nowMoved.set(key, 1);
        if (!moved.has(key)) flash(r <= here && b >= a ? bid! : ask!, change > 0 ? 'dm-stack' : 'dm-pull');
      }
      const was = seen.get(r);
      if (tr && tr.sold > (was?.sold ?? 0)) flash(sold!, 'dm-hit');
      if (tr && tr.bought > (was?.bought ?? 0)) flash(bought!, 'dm-hit');
      const big = Math.max(b, a);
      cls(rowsEl[i]!, 'dm-row' + (big >= wallAt && big >= 50_000 ? (b >= a ? ' wall-b' : ' wall-a') : '') + (r > bestBid && r < bestAsk ? ' spread' : ''));
      cls(price!, 'dm-px' + (r === here ? ' last' : '') + (r === bestBid ? ' bb' : '') + (r === bestAsk ? ' ba' : ''));
    }
    moved = nowMoved;
    seen = new Map([...trades.rows].map(([k, v]) => [k, { ...v }]));
    block(null); panel.classList.toggle('dm-stale', silent > SILENT_MS);
    const hhmm = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    say([silent > SILENT_MS ? t('No new prices for {n} s', { n: Math.round(silent / 1000) }) : '',
      left.length ? t('Not in the rows: {venues}. Its book comes in steps wider than a row.', { venues: [...new Set(left)].join(', ') }) : '',
      old.length ? t('Left out, its book has stopped: {venues}.', { venues: [...new Set(old)].join(', ') }) : '',
      trades.since ? t('Trades counted since {time}.', { time: hhmm(trades.since) }) : '',
      trades.gapAt ? t('Some were missed around {time}.', { time: hhmm(trades.gapAt) }) : ''].filter(Boolean).join(' '));
  };
  const schedule = (): void => { if (!open || timer) return; const wait = Math.max(0, 250 - (performance.now() - lastPaint)); timer = window.setTimeout(() => { lastPaint = performance.now(); paint(); }, wait); };
  store.subscribe((_s, changed) => { if (changed.has('levels') || changed.has('mark') || changed.has('replay')) schedule(); });

  const toggle = (on: boolean): void => {
    const was = open;
    open = on && !switchedOff('dom');
    panel.classList.toggle('open', open); tab.classList.toggle('on', open);
    if (open === was) return;
    tape.want(open);
    // Where the window has room the chart makes way (styles.css `dm-open`): the panel stood over the price scale (review 2026-12-21).
    document.documentElement.classList.toggle('dm-open', open);
    dispatchEvent(new Event('resize'));
    window.clearInterval(watch);
    if (open) {
      for (const other of document.querySelectorAll<HTMLElement>('.wl-tab.on, .tw-tab.on, .ct-tab.on')) other.click();
      trades.start(tape.ring(), Date.now()); history.length = 0; seen = new Map(); moved = new Map();
      // With the feed down nothing calls for a paint: the clock does, so the ladder says it is old.
      watch = window.setInterval(schedule, 1_000);
      schedule();
    }
  };
  tab.onclick = () => toggle(!open);
  close.onclick = () => toggle(false);
  document.addEventListener('click', e => { if ((e.target as Element | null)?.closest?.('.wl-tab, .tw-tab, .ct-tab') && open) toggle(false); }, true);
  stepSel.onchange = () => { factor = Number(stepSel.value) || 1; held = null; centreRow = null; schedule(); };
  centre.onclick = () => { centreRow = null; schedule(); };
  reset.onclick = () => { trades.start(tape.ring(), Date.now()); seen = new Map(); schedule(); };
  body.addEventListener('wheel', e => { e.preventDefault(); if (centreRow !== null) centreRow += e.deltaY > 0 ? -3 : 3; schedule(); }, { passive: false });
}
