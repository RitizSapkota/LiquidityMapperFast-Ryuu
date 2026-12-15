/**
 * Book check panel (Ryuu, 2026-12-15, owner: "prove our heatmap is accurate"): for a band around the price, each exchange's own order book
 * (read once from its public API in this browser) beside what the map holds for that exchange at the same moment, bids and asks, with how
 * closely they agree. The two reads are a moment apart and books move, so a few percent apart is normal; a large gap means a market is not
 * being received as it should.
 */
import { t } from '../i18n.ts';
import { freeDelayMinutes } from '../delayed.ts';
import { venueLabel } from '../venues.ts';
import { inCoins } from '../units.ts';
import type { CellAnswer } from '../cell-sources.ts';
import { agreement, snapshotOf, sumIn } from './venues.ts';

export interface BookCheckHost { mid: () => number; shares: (p0: number, p1: number) => Promise<{ ids: string[]; answer: CellAnswer }> }

const usd = (x: number): string => x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}K` : `$${x.toFixed(0)}`;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

let open: HTMLElement | null = null;
const shut = (): void => { open?.remove(); open = null; };

export const bookCheckOpen = (): boolean => open !== null;

export function toggleBookCheck(host: BookCheckHost): void {
  if (open) { shut(); return; }
  const panel = open = h('div', 'bc-panel ryuu-flag-bookcheck');
  const head = h('div', 'bc-head'), close = h('button', 'bc-x', '×');
  close.type = 'button'; close.setAttribute('aria-label', t('Close')); close.onclick = shut;
  head.append(h('b', '', t('Book check')), close);
  const intro = h('p', 'bc-note', t('Each exchange\'s own order book, read now from its public API, beside what our map holds for it at the same moment.'));
  const band = h('select', 'bc-band');
  for (const pct of [0.25, 0.5, 1, 2]) band.append(new Option(`± ${pct} %`, String(pct)));
  band.value = '0.5'; band.setAttribute('aria-label', t('Price band'));
  const run = h('button', 'bc-run', t('Check now')); run.type = 'button';
  const bar = h('div', 'bc-bar'); bar.append(band, run);
  const out = h('div', 'bc-out');
  const foot = h('p', 'bc-note', t('* This exchange publishes only the levels nearest the price: it is compared over that part of the band and left out of the overall figure. Our side is the newest column the heatmap drew, so the 1m timeframe gives the closest read. Books change every second, so a few percent apart is normal. Market data & educational analytics. Not financial advice.'));
  // The free chart runs behind the market: a check reads the exchanges' books as they are now, so it is for members (delayed.ts).
  if (freeDelayMinutes() > 0) {
    const join = h('a', 'bc-run', t('Go live · {price}/month', { price: document.documentElement.dataset.price || '$45' })) as HTMLAnchorElement;
    join.href = '/join';
    panel.append(head, intro, h('p', 'bc-note', t('Book check reads every exchange\'s live order book, so it is for members. The free chart runs 5 minutes behind the market.')), join);
    document.body.append(panel);
    return;
  }
  panel.append(head, intro, bar, out, foot);
  document.body.append(panel);

  const check = async (): Promise<void> => {
    const mid = host.mid();
    if (!(mid > 0)) { out.textContent = t('No price yet.'); return; }
    run.disabled = true; out.textContent = t('Reading the exchanges…');
    const pct = parseFloat(band.value) / 100, lo = mid * (1 - pct), hi = mid * (1 + pct);
    try {
      const { ids } = await host.shares(lo, hi);
      const exch = await Promise.all(ids.map(id => snapshotOf(id).catch(() => null)));
      // Our figures read right after the exchanges answered, so the two are as close in time as they can be.
      const ours = await host.shares(lo, hi), scale = inCoins() ? mid : 1;
      // Ours over each shallow exchange's own reach, asked at once.
      const narrowedShares = new Map<string, { bid: number; ask: number }>();
      await Promise.all(ids.map(async (id, k) => {
        const snap = exch[k]; if (!snap) return;
        const b = sumIn(snap.bids, lo, hi, 'bid'), a = sumIn(snap.asks, lo, hi, 'ask');
        if (b.reaches && a.reaches) return;
        const near = await host.shares(Math.max(lo, b.far), Math.min(hi, a.far));
        const mine = near.answer.items.find(i => i.id === id); if (mine) narrowedShares.set(id, mine);
      }));
      const table = h('table', 'bc-table'), top = h('tr');
      for (const c of [t('Exchange'), t('Bids: exchange'), t('Bids: Ryuu'), t('Asks: exchange'), t('Asks: Ryuu'), t('Agreement')]) top.append(h('th', '', c));
      table.append(top);
      let sumAgree = 0, counted = 0;
      ids.forEach((id, k) => {
        const tr = h('tr'), snap = exch[k], mine = ours.answer.items.find(i => i.id === id);
        const ourBid = (mine?.bid ?? 0) * scale, ourAsk = (mine?.ask ?? 0) * scale;
        tr.append(h('td', '', venueLabel(id)));
        if (!snap) {
          const td = h('td', 'bc-na', t('Could not read this exchange from here')); td.colSpan = 5; tr.append(td); table.append(tr); return;
        }
        let b = sumIn(snap.bids, lo, hi, 'bid'), a = sumIn(snap.asks, lo, hi, 'ask'), bid = ourBid, ask = ourAsk;
        // An exchange that publishes only the levels nearest the price is compared over the part of the band it covers (marked *).
        const narrowed = !b.reaches || !a.reaches;
        if (narrowed) {
          const nLo = Math.max(lo, b.far), nHi = Math.min(hi, a.far);
          b = sumIn(snap.bids, nLo, hi, 'bid'); a = sumIn(snap.asks, lo, nHi, 'ask');
          const near = narrowedShares.get(id);
          bid = (near?.bid ?? 0) * scale; ask = (near?.ask ?? 0) * scale;
          tr.title = t('This exchange publishes only the levels nearest the price: compared from {lo} to {hi}.', { lo: nLo.toFixed(1), hi: nHi.toFixed(1) });
        }
        const ag = (agreement(b.usd, bid) + agreement(a.usd, ask)) / 2;
        for (const v of [b.usd, bid, a.usd, ask]) tr.append(h('td', 'bc-num', usd(v)));
        // A shallow exchange's narrow band is shown but not graded or counted: so near the price, a move between the two reads swings it.
        const grade = narrowed ? 'bc-partial' : ag >= 0.9 ? 'bc-good' : ag >= 0.75 ? 'bc-fair' : 'bc-bad';
        tr.append(h('td', `bc-num bc-ag ${grade}`, `${Math.round(ag * 100)} %${narrowed ? ' *' : ''}`)); table.append(tr);
        if (!narrowed) { sumAgree += ag; counted++; }
      });
      const sum = h('p', 'bc-sum', counted
        ? t('Overall agreement: {pct} % across {n} exchanges, ± {band} % around {price}.', { pct: String(Math.round(sumAgree / counted * 100)), n: String(counted), band: band.value, price: mid.toFixed(1) })
        : t('No exchange could be compared.'));
      out.replaceChildren(sum, table);
    } catch { out.textContent = t('The check could not finish. Try again.'); }
    run.disabled = false;
  };
  run.onclick = () => void check();
  void check();
}
