/**
 * Pulse (Ryuu, 2026-12-17, owner: "build for the empty space the 1 and 4"): the toolbar's room between Tools and Ryuu Terminal holds
 *  1. a market pulse strip: order flow imbalance (OFI, last minute), the resting book within ±1% of the price (bid share), VPIN, and the
 *     news tone of the last two hours (headlines that read bullish against bearish), each flashing as it changes;
 *  4. a mood gauge: a needle from SELLERS to BUYERS, the three read together (flow 40%, book 30%, news 30%).
 * All from what the terminal already has (micro.ts, the live books, /api/news). A description of the last minutes, not a forecast.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { usd } from '../format.ts';
import { activeBooks } from '../scope.ts';
import { microNow } from './micro.ts';
import type { Store } from '../store.ts';

/** −1 (all on the sellers' side) … +1 (all on the buyers'): flow, book and news weighed 40 / 30 / 30, any missing one left out (exported for the tests). */
export function moodOf(ofi: number | null, bookShare: number | null, tone: number | null): number | null {
  const parts: [number, number][] = [];
  if (ofi !== null) parts.push([Math.max(-1, Math.min(1, ofi)), 0.4]);
  if (bookShare !== null) parts.push([Math.max(-1, Math.min(1, (bookShare - 0.5) * 2)), 0.3]);
  if (tone !== null) parts.push([Math.max(-1, Math.min(1, tone)), 0.3]);
  const w = parts.reduce((s, [, k]) => s + k, 0);
  return w ? parts.reduce((s, [v, k]) => s + v * k, 0) / w : null;
}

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
    const feed = await (await fetch('/api/news', { cache: 'no-store' })).json() as { items?: { publishedAt: string; tone?: string }[] };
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
  const ofi = cell('pl-ofi', 'OFI', t('Order flow imbalance, last minute: +1 all pressure on the bid side, −1 all on the ask side'));
  const book = cell('pl-book', t('Book ±1%'), t('Resting bids against resting asks within 1% of the price, every venue switched on'));
  const vp = cell('pl-vpin', 'VPIN', t('How one-sided trading has been over the last 30 minutes: high before breakouts and cascades'));
  const news = cell('pl-news', t('News 2h'), t('Headlines of the last two hours that read bullish against bearish (word count, not a forecast)'));
  const needle = el('i', { class: 'pl-needle' }), mood = el('b', { class: 'pl-mood-t', textContent: '–' });
  const gauge = el('span', { class: 'pl-gauge', tip: t('Mood: order flow, the book and the news read together, from sellers in control to buyers in control. A description of the last minutes, not a forecast.') },
    el('span', { class: 'pl-dial' }, needle), mood);
  box.append(el('span', { class: 'pl-strip' }, ofi.root, book.root, vp.root, news.root), gauge);

  const set = (c: { root: HTMLElement; val: HTMLElement }, text: string, state: string): void => {
    if (c.val.textContent !== text) { c.val.textContent = text; c.root.classList.remove('pl-flash'); void c.root.offsetWidth; c.root.classList.add('pl-flash'); }
    c.root.dataset.state = state;
  };
  const paint = (): void => {
    if (box.offsetParent === null) return;
    const m = microNow(), s = store.state, mid = s.mark.price;
    set(ofi, m.ofi === null ? '–' : `${m.ofi >= 0 ? '+' : '−'}${Math.abs(m.ofi).toFixed(2)}`, m.ofiState === 'buy' ? 'up' : m.ofiState === 'sell' ? 'down' : 'flat');
    const bk = mid > 0 ? bookShare(activeBooks(s), mid) : null;
    set(book, bk ? `${Math.round(bk.share * 100)}% · ${usd(bk.bid + bk.ask)}` : '–', !bk ? 'flat' : bk.share > 0.55 ? 'up' : bk.share < 0.45 ? 'down' : 'flat');
    set(vp, m.vpin === null ? '–' : m.vpin.toFixed(2), m.vpinState === 'high' ? 'hot' : m.vpinState === 'elevated' ? 'warm' : 'flat');
    set(news, tone === null ? '–' : `${tone >= 0 ? '▲' : '▼'} ${Math.round(Math.abs(tone) * 100)}% · ${toneN}`, tone === null ? 'flat' : tone > 0.15 ? 'up' : tone < -0.15 ? 'down' : 'flat');
    const md = moodOf(m.ofi, bk?.share ?? null, tone);
    needle.style.transform = `rotate(${(md ?? 0) * 80}deg)`;
    mood.textContent = md === null ? '–' : md > 0.35 ? t('BUYERS') : md > 0.1 ? t('LEAN BUY') : md < -0.35 ? t('SELLERS') : md < -0.1 ? t('LEAN SELL') : t('BALANCED');
    gauge.dataset.state = md === null ? 'flat' : md > 0.1 ? 'up' : md < -0.1 ? 'down' : 'flat';
  };
  void pollTone().then(paint);
  window.setInterval(() => void pollTone(), 60_000);
  window.setInterval(paint, 1_000);
}
