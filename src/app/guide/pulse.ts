/**
 * Pulse (Ryuu, 2026-12-17, owner: "build for the empty space the 1 and 4"): the toolbar's room between Tools and Ryuu Terminal holds a strip of
 * plain readings: the pressure at the best bid and ask over the last minute, the resting book within ±1% of the price (bid share), and the news
 * tone of the last two hours (headlines that read bullish against bearish), each flashing as it changes. Until 2026-12-21 a needle added them up
 * into BUYERS / SELLERS; they do not agree with one another often enough for a sum to mean anything, so each stands alone.
 * All from what the terminal already has (micro.ts, the live books, /api/news). A description of the last minutes, not a forecast.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { usd } from '../format.ts';
import { activeBooks } from '../scope.ts';
import { microNow } from './micro.ts';
import { newsFeed } from './shared-calls.ts';
import type { Store } from '../store.ts';

/** The book's bid share within ±`pct` of `mid`, every venue switched on added up (exported for the tests). */
export function bookShare(books: readonly { bids: { lo: ArrayLike<number>; hi: ArrayLike<number>; usd: ArrayLike<number> }; asks: { lo: ArrayLike<number>; hi: ArrayLike<number>; usd: ArrayLike<number> } }[], mid: number, pct = 0.01): { share: number; bid: number; ask: number } | null {
  let bid = 0, ask = 0;
  for (const b of books) for (const [side, add] of [[b.bids, (x: number) => { bid += x; }], [b.asks, (x: number) => { ask += x; }]] as const) {
    for (let i = 0; i < side.usd.length; i++) { const m = (side.lo[i]! + side.hi[i]!) / 2; if (Math.abs(m - mid) <= mid * pct) add(side.usd[i]!); }
  }
  return bid + ask > 0 ? { share: bid / (bid + ask), bid, ask } : null;
}

let tone: number | null = null, toneN = 0;
async function pollTone(): Promise<void> {
  if (document.hidden) return;
  try {
    const feed = await newsFeed<{ items?: { publishedAt: string; tone?: string }[] }>();
    const since = Date.now() - 2 * 3_600_000, recent = (feed.items ?? []).filter(i => Date.parse(i.publishedAt) >= since);
    const up = recent.filter(i => i.tone === 'BULL').length, down = recent.filter(i => i.tone === 'BEAR').length;
    toneN = up + down; tone = toneN ? (up - down) / toneN : null;
  } catch { /* the feed is down: the last tone stays */ }
}

export function mountPulse(box: HTMLElement, store: Store): void {
  const cell = (cls: string, label: string, tip: string): { root: HTMLElement; val: HTMLElement } => {
    const val = el('b', { class: 'pl-val', textContent: '–' });
    return { root: el('span', { class: `pl-cell ${cls}`, tip }, el('i', { textContent: label }), val), val };
  };
  const ofi = cell('pl-ofi', t('Pressure 1m'), t('Pressure, last minute: orders added, pulled and traded at the best bid and ask. +1 is all on the bid side, −1 all on the ask side. It describes the minute that has passed, not the next one.'));
  const book = cell('pl-book', t('Book ±1%'), t('Resting bids against resting asks within 1% of the price, every venue switched on'));
  const news = cell('pl-news', t('News 2h'), t('Headlines of the last two hours that read bullish against bearish (word count, not a forecast)'));
  box.append(el('span', { class: 'pl-strip' }, ofi.root, book.root, news.root));

  const set = (c: { root: HTMLElement; val: HTMLElement }, text: string, state: string): void => {
    if (c.val.textContent !== text) { c.val.textContent = text; c.root.classList.remove('pl-flash'); void c.root.offsetWidth; c.root.classList.add('pl-flash'); }
    c.root.dataset.state = state;
  };
  const paint = (): void => {
    if (box.offsetParent === null) return;
    const m = microNow(), s = store.state, mid = s.mark.price;
    set(ofi, m.ofi === null ? '–' : `${m.ofi >= 0 ? '+' : '−'}${Math.abs(m.ofi).toFixed(2)}`, 'flat');
    const bk = mid > 0 ? bookShare(activeBooks(s), mid) : null;
    set(book, bk ? `${Math.round(bk.share * 100)}% · ${usd(bk.bid + bk.ask)}` : '–', !bk ? 'flat' : bk.share > 0.55 ? 'up' : bk.share < 0.45 ? 'down' : 'flat');
    set(news, tone === null ? '–' : `${tone >= 0 ? '▲' : '▼'} ${Math.round(Math.abs(tone) * 100)}% · ${toneN}`, tone === null ? 'flat' : tone > 0.15 ? 'up' : tone < -0.15 ? 'down' : 'flat');
  };
  void pollTone().then(paint);
  window.setInterval(() => void pollTone(), 60_000);
  window.setInterval(paint, 1_000);
}
