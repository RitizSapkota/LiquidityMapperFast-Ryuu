/**
 * DOM (Ryuu, 2026-12-15, owner: "DOM and other advanced order flow features like ... Exocharts, Sierra and Bookmap"): a depth-of-market
 * ladder in the style of Sierra Chart's and Bookmap's, in a panel off the right edge. One row per price step around the price, columns:
 *   Sold     market sells that traded at that row since the panel opened (or since Reset), in USD
 *   Bid      resting bids at that row, every venue switched on added up (the Desk's venues and Spot / Perp filter), with a depth bar
 *   Price    the row's price; the last trade's row lit, the best bid and offer marked
 *   Ask      resting asks, with a depth bar
 *   Bought   market buys that traded at that row
 *   +/-      what the row's resting size did over the last 5 seconds: stacked (+) or pulled (-), shown as persistent or flickering, never more
 * Read only: no orders are sent from it. Members only; Office switch `dom`.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { usd, price as fmtPrice } from '../format.ts';
import { activeBooks } from '../scope.ts';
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

/** Resting USD per row (row = floor(price / step)) on each side, from the books' bands (exported for the tests). */
export function bookRows(books: readonly Pick<LiveBook, 'bids' | 'asks'>[], step: number): { bids: Map<number, number>; asks: Map<number, number> } {
  const bids = new Map<number, number>(), asks = new Map<number, number>();
  for (const b of books) for (const [side, out] of [[b.bids, bids], [b.asks, asks]] as const) {
    for (let i = 0; i < side.usd.length; i++) {
      const mid = (side.lo[i]! + side.hi[i]!) / 2, r = Math.floor(mid / step + 1e-9);
      if (Number.isFinite(r) && side.usd[i]! > 0) out.set(r, (out.get(r) ?? 0) + side.usd[i]!);
    }
  }
  return { bids, asks };
}

interface Trade { price: number; usd: number; side: 'buy' | 'sell' }

export function mountDom(store: Store, onTrades: (take: (items: readonly Trade[]) => void) => void): void {
  if (document.querySelector('.dm-tab')) return;
  const tab = el('button', { type: 'button', class: 'dm-tab', tip: t('DOM: the depth of market ladder, every venue switched on added up, with the trades at each price. Read only.') }, el('i', { class: 'edge-chev', ariaHidden: 'true' }), el('span', { textContent: t('DOM') }));
  const head = el('div', { class: 'dm-cols' }, ...[t('Sold'), t('Bid'), t('Price'), t('Ask'), t('Bought'), '+/−'].map(s => el('span', { textContent: s })));
  const body = el('div', { class: 'dm-body' });
  const stepSel = el('select', { class: 'dm-sel', ariaLabel: t('Row size') }, ...[1, 2, 5, 10, 25, 50].map(f => el('option', { value: String(f), textContent: `×${f}` })));
  const centre = el('button', { type: 'button', class: 'dm-btn', textContent: t('Centre') });
  const reset = el('button', { type: 'button', class: 'dm-btn', textContent: t('Reset'), tip: t('Clear the traded columns and count again from now') });
  const close = el('button', { type: 'button', class: 'wl-x', textContent: '×', ariaLabel: t('Close') });
  const foot = el('p', { class: 'dm-foot', textContent: t('Sizes in USD. Read only: no orders are sent from here. Not financial advice.') });
  // Ryuu (2026-12-17, owner: "make DOM more visual and animated, like our order book"): the bid / ask balance of the rows shown, on top.
  const imbBid = el('i', { class: 'dm-imb-b' }), imbAsk = el('i', { class: 'dm-imb-a' }), imbText = el('span', { class: 'dm-imb-t' });
  const imb = el('div', { class: 'dm-imb', tip: t('Resting bids against resting asks in the rows shown') }, imbBid, imbAsk, imbText);
  const panel = el('aside', { class: 'dm-panel', ariaLabel: t('DOM') }, el('div', { class: 'wl-head' }, el('b', { textContent: t('DOM') }), el('span', { class: 'dm-tools' }, stepSel, centre, reset, close)), imb, head, body, foot);
  document.body.append(tab, panel);

  const ROWS = 41;
  let open = false, factor = 1, centreRow: number | null = null, lastPrice = 0, raf = 0, lastPaint = 0;
  let traded = new Map<number, { sold: number; bought: number }>(), tradedStep = 0;
  const history: { at: number; bids: Map<number, number>; asks: Map<number, number> }[] = [];
  const cells: HTMLElement[][] = [], rowsEl: HTMLElement[] = [];
  for (let i = 0; i < ROWS; i++) {
    const row = [0, 1, 2, 3, 4, 5].map(c => el('span', { class: ['dm-sold', 'dm-bid', 'dm-px', 'dm-ask', 'dm-bought', 'dm-chg'][c]! }));
    const line = el('div', { class: 'dm-row' }, ...row);
    cells.push(row); rowsEl.push(line); body.append(line);
  }
  // A cell flashes once (the class taken off and put back, so the animation runs again): size stacked or pulled, a trade at the row.
  const flash = (n: HTMLElement, cls: string): void => { n.classList.remove(cls); void n.offsetWidth; n.classList.add(cls); };
  let seen = new Map<number, { sold: number; bought: number }>();

  onTrades(items => {
    if (!tradedStep) return;
    for (const tr of items) {
      lastPrice = tr.price;
      const r = Math.floor(tr.price / tradedStep + 1e-9), cell = traded.get(r) ?? { sold: 0, bought: 0 };
      if (tr.side === 'buy') cell.bought += tr.usd; else cell.sold += tr.usd;
      traded.set(r, cell);
    }
  });

  const paint = (): void => {
    raf = 0;
    if (!open) return;
    const state: AppState = store.state, px = state.mark.price || lastPrice;
    if (!(px > 0)) return;
    const step = domStep(px, factor);
    if (step !== tradedStep) { tradedStep = step; traded = new Map(); history.length = 0; centreRow = null; }
    const books = activeBooks(state), { bids, asks } = bookRows(books, step), now = Date.now();
    history.push({ at: now, bids, asks }); while (history.length > 2 && now - history[0]!.at > 5_000) history.shift();
    const before = history[0]!;
    const here = Math.floor(px / step);
    if (centreRow === null || Math.abs(here - centreRow) > ROWS / 2 - 6) centreRow = here;
    const top = centreRow + (ROWS - 1) / 2;
    let bestBid = -Infinity, bestAsk = Infinity;
    for (const r of bids.keys()) if (r <= here && r > bestBid) bestBid = r;
    for (const r of asks.keys()) if (r >= here && r < bestAsk) bestAsk = r;
    let maxSize = 1, maxTraded = 1, sumBid = 0, sumAsk = 0;
    const sizes: number[] = [];
    for (let i = 0; i < ROWS; i++) {
      const r = top - i, b = r <= here ? bids.get(r) ?? 0 : 0, a = r >= here ? asks.get(r) ?? 0 : 0;
      maxSize = Math.max(maxSize, b, a); sumBid += b; sumAsk += a; if (b || a) sizes.push(b || a);
      const tr = traded.get(r); if (tr) maxTraded = Math.max(maxTraded, tr.sold, tr.bought);
    }
    // A wall: a row over three times the median row shown (lit like the order book's walls).
    sizes.sort((x, y) => x - y);
    const wallAt = (sizes[sizes.length >> 1] ?? Infinity) * 3;
    const share = sumBid + sumAsk > 0 ? sumBid / (sumBid + sumAsk) : 0.5;
    imbBid.style.width = `${share * 100}%`; imbAsk.style.width = `${(1 - share) * 100}%`;
    imbText.textContent = `${t('Bid')} ${Math.round(share * 100)}% · ${usd(sumBid)} | ${usd(sumAsk)} · ${Math.round((1 - share) * 100)}% ${t('Ask')}`;
    const lastRow = Math.floor((lastPrice || px) / step + 1e-9);
    for (let i = 0; i < ROWS; i++) {
      const r = top - i, [sold, bid, price, ask, bought, chg] = cells[i]!;
      const b = r <= here ? bids.get(r) ?? 0 : 0, a = r >= here ? asks.get(r) ?? 0 : 0, tr = traded.get(r);
      const was = r <= here ? before.bids.get(r) ?? 0 : before.asks.get(r) ?? 0, change = (b || a) - was;
      sold!.textContent = tr?.sold ? usd(tr.sold) : ''; sold!.style.setProperty('--w', `${(tr?.sold ?? 0) / maxTraded * 100}%`);
      bought!.textContent = tr?.bought ? usd(tr.bought) : ''; bought!.style.setProperty('--w', `${(tr?.bought ?? 0) / maxTraded * 100}%`);
      bid!.textContent = b ? usd(b) : ''; bid!.style.setProperty('--w', `${b / maxSize * 100}%`);
      ask!.textContent = a ? usd(a) : ''; ask!.style.setProperty('--w', `${a / maxSize * 100}%`);
      price!.textContent = fmtPrice(r * step, step);
      chg!.textContent = Math.abs(change) >= Math.max(10_000, maxSize * 0.02) ? (change > 0 ? '+' : '−') + usd(Math.abs(change)) : '';
      chg!.className = 'dm-chg' + (change > 0 ? ' up' : change < 0 ? ' down' : '');
      const big = Math.abs(change) >= Math.max(25_000, maxSize * 0.08), side = r <= here ? bid! : ask!;
      if (big) flash(side, change > 0 ? 'dm-stack' : 'dm-pull');
      const was0 = seen.get(r);
      if (tr && was0 && tr.sold > was0.sold) flash(sold!, 'dm-hit');
      if (tr && was0 && tr.bought > was0.bought) flash(bought!, 'dm-hit');
      if (tr && !was0 && (tr.sold || tr.bought)) flash(tr.bought >= tr.sold ? bought! : sold!, 'dm-hit');
      rowsEl[i]!.className = 'dm-row' + ((b || a) >= wallAt && (b || a) >= 50_000 ? (b ? ' wall-b' : ' wall-a') : '') + (r > bestBid && r < bestAsk ? ' spread' : '');
      price!.className = 'dm-px' + (r === lastRow ? ' last' : '') + (r === bestBid ? ' bb' : '') + (r === bestAsk ? ' ba' : '');
    }
    seen = new Map([...traded].map(([k, v]) => [k, { ...v }]));
  };
  const schedule = (): void => { if (!open || raf) return; const wait = Math.max(0, 250 - (performance.now() - lastPaint)); raf = window.setTimeout(() => { lastPaint = performance.now(); paint(); }, wait); };
  store.subscribe((_s, changed) => { if (changed.has('levels') || changed.has('mark')) schedule(); });

  const toggle = (on: boolean): void => {
    open = on && !switchedOff('dom');
    panel.classList.toggle('open', open); tab.classList.toggle('on', open);
    if (open) { for (const other of document.querySelectorAll<HTMLElement>('.wl-tab.on, .tw-tab.on, .ct-tab.on')) other.click(); schedule(); }
  };
  tab.onclick = () => toggle(!open);
  close.onclick = () => toggle(false);
  document.addEventListener('click', e => { if ((e.target as Element | null)?.closest?.('.wl-tab, .tw-tab, .ct-tab') && open) toggle(false); }, true);
  stepSel.onchange = () => { factor = Number(stepSel.value) || 1; tradedStep = 0; schedule(); };
  centre.onclick = () => { centreRow = null; schedule(); };
  reset.onclick = () => { traded = new Map(); schedule(); };
  body.addEventListener('wheel', e => { e.preventDefault(); if (centreRow !== null) centreRow += e.deltaY > 0 ? -3 : 3; schedule(); }, { passive: false });
}
