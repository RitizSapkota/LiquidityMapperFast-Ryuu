/**
 * Ryuu (2026-12-10, Epic 2 item 4): the cross-venue strip under the bar: USD spot premium, spot-perp basis, the venue leading short-term
 * moves, and the depth impact of a few notionals, all from the books the page already reads (shared/xvenue.ts does the sums). On a PC it
 * is one row; on a phone or tablet it folds to a one-line summary that opens on tap (kept per browser). Office: flag_xstrip (the strip),
 * flag_leadlag (its leader chip). Descriptions of the books now, never a forecast.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import type { Store } from '../store.ts';
import type { LiveBook } from '../wire.ts';
import { touchOf } from './micro.ts';
import { venueLabel } from '../venues.ts';
import { switchedOff } from './announce.ts';
import { basis, crossCorr, depthWithin, impactBps, impactTiers, leadOf, median, premium, returnsOf, type SideLevels } from '../../shared/xvenue.ts';
import { fetchRates } from '../../shared/quote-align.ts';

const SAMPLE_MS = 250, WINDOW = 481, MAX_LAG = 8, FRESH_MS = 2_000, SLOTS = 4;
/** The venues tried for the lead-lag, in order: the deepest books first. */
const LEAD_ORDER = ['binance', 'bybit', 'okx', 'coinbase', 'hyperliquid', 'binancespot', 'bitget', 'okxspot', 'bybitspot'];
const OPEN_KEY = 'ryuu-xstrip-open';

interface Slot { id: string; px: Float64Array; at: number; filled: number; last: number }

const fmtBps = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} bps`;
const fmtUsd = (v: number): string => { const a = Math.abs(v); return `${v < 0 ? '−' : ''}$${a >= 100 ? a.toFixed(0) : a >= 1 ? a.toFixed(2) : a.toPrecision(2)}`; };
const fmtNotional = (v: number): string => v >= 1e6 ? `$${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${+(v / 1e3).toFixed(0)}k` : `$${v}`;

/**
 * Ryuu (2026-12-18, owner: "the wallets, chat and etc gets in the way of the prices. Let's move these where's there's space after cross
 * venue"): on a phone the edge tabs (Wallets, Watchlist, Chat, DOM) stand in a row in the room right of this strip's key, off the price
 * axis. The page says where that room is (`--xs-top`, `--xs-h`) and lights `xs-tabs` while there is enough of it for the four; where there
 * is not (the bar folded away, the strip off, a narrow screen) the tabs keep their column on the right edge (styles.css).
 */
/** Each tab 30 to 40 px wide, 3 px apart, 6 px in from the edge. */
const TAB_MIN = 30, TAB_MAX = 40, TAB_GAP = 3, TAB_EDGE = 6;
function placeEdgeTabs(toggle: HTMLElement): void {
  const html = document.documentElement;
  let frame = 0;
  const place = (): void => {
    frame = 0;
    const r = toggle.getBoundingClientRect(), w = Math.min(TAB_MAX, Math.floor((innerWidth - r.right - TAB_EDGE - 4 * TAB_GAP) / 4)), fits = r.height > 0 && w >= TAB_MIN;
    html.classList.toggle('xs-tabs', fits);
    if (fits) { html.style.setProperty('--xs-top', `${Math.round(r.top)}px`); html.style.setProperty('--xs-h', `${Math.round(r.height)}px`); html.style.setProperty('--xs-w', `${w}px`); }
  };
  const soon = (): void => { if (!frame) frame = requestAnimationFrame(place); };
  const ro = new ResizeObserver(soon);
  // The strip moves when the bar above it changes height (a notice, folded away) or the page does; it is placed once it is in the page.
  requestAnimationFrame(() => { const bar = toggle.closest('.toolbar'); if (bar) ro.observe(bar); ro.observe(toggle); ro.observe(document.body); soon(); });
  addEventListener('resize', soon); addEventListener('orientationchange', soon);
}

export function crossVenueStrip(store: Store): HTMLElement {
  const chip = (cls: string): HTMLElement => el('span', { class: `xs-chip ${cls}`, textContent: '–' });
  const premEl = chip('xs-prem'), basisEl = chip('xs-basis'), leadEl = chip('xs-lead'), impactEl = chip('xs-impact');
  const toggle = el('button', { type: 'button', class: 'xs-toggle', ariaExpanded: 'false' });
  const body = el('div', { class: 'xs-body' }, premEl, basisEl, leadEl, impactEl);
  const root = el('div', { class: 'xstrip' }, toggle, body);
  const wide = (): boolean => matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1100px)').matches;
  let open = wide();
  try { const v = localStorage.getItem(OPEN_KEY); if (v !== null) open = v === '1'; } catch { /* private mode */ }
  const setOpen = (v: boolean): void => { open = v; root.classList.toggle('open', v); toggle.setAttribute('aria-expanded', String(v)); };
  toggle.onclick = () => { setOpen(!open); try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* private mode */ } };
  setOpen(open);
  placeEdgeTabs(toggle);

  // Stablecoin rates: the alignment's when it is on (the books are then already in one quote), else read here once a minute.
  let aligned = false, usdt: number | null = null, ratesAt = 0;
  addEventListener('ryuu-align-status', (e: Event) => { const d = (e as CustomEvent<{ on: boolean; stale: boolean; usdt: number | null }>).detail; aligned = d.on && !d.stale; if (d.usdt) { usdt = d.usdt; ratesAt = Date.now(); } });
  const readRates = (): void => { if (Date.now() - ratesAt < 60_000) return; ratesAt = Date.now(); void fetchRates().then(r => { if (r) usdt = r.USDT; }); };

  // Lead-lag: each slot's mid every 250 ms, 2 minutes of them in a fixed ring (nothing grows over a long session).
  const slots: Slot[] = Array.from({ length: SLOTS }, () => ({ id: '', px: new Float64Array(WINDOW), at: 0, filled: 0, last: 0 }));
  let market = '';
  const books = (): LiveBook[] => { const s = store.state; return (s.levels?.books ?? []).filter(b => !s.disabledVenues.includes(b.venue) && !b.coarse); };
  const marketOf = (id: string) => store.state.markets.find(m => (m.instrumentId ?? m.id) === id);
  const midOf = (b: LiveBook): number | null => { const tch = touchOf(b); return tch && tch.askPx > tch.bidPx ? (tch.bidPx + tch.askPx) / 2 : null; };

  const sample = (): void => {
    if (store.state.marketId !== market) { market = store.state.marketId; for (const s of slots) { s.id = ''; s.filled = 0; s.at = 0; } }
    const now = Date.now(), all = books(), fresh = all.filter(b => now - b.timestamp <= FRESH_MS);
    const wanted = LEAD_ORDER.map(v => fresh.find(b => b.venue === v)).filter((b): b is LiveBook => !!b).slice(0, SLOTS);
    for (const b of wanted) if (!slots.some(s => s.id === b.id)) { const s = slots.find(x => !wanted.some(w => w.id === x.id)); if (s) { s.id = b.id; s.filled = 0; s.at = 0; } }
    for (const s of slots) {
      if (!s.id) continue;
      const b = all.find(x => x.id === s.id), m = b ? midOf(b) : null;
      s.px[s.at] = m ?? (s.filled ? s.px[(s.at + WINDOW - 1) % WINDOW]! : 0);
      s.at = (s.at + 1) % WINDOW; s.filled = Math.min(WINDOW, s.filled + 1);
      if (b) s.last = b.timestamp;
    }
  };
  const ordered = (s: Slot): Float64Array => { const out = new Float64Array(s.filled); for (let i = 0; i < s.filled; i++) out[i] = s.px[(s.at - s.filled + i + WINDOW * 2) % WINDOW]!; return out; };

  const leader = (): string => {
    const now = Date.now(), live = slots.filter(s => s.id && s.filled >= 240 && now - s.last <= FRESH_MS);
    if (live.length < 2) return t('No clear leader');
    const rets = live.map(s => returnsOf(ordered(s)));
    const n = Math.min(...rets.map(r => r.length));
    let best: { id: string; lag: number; r: number } | null = null;
    for (let i = 0; i < live.length; i++) {
      const a = rets[i]!.subarray(rets[i]!.length - n), others = new Float64Array(n);
      for (let j = 0; j < live.length; j++) if (j !== i) { const b = rets[j]!.subarray(rets[j]!.length - n); for (let k = 0; k < n; k++) others[k]! += b[k]! / (live.length - 1); }
      if (a.filter(x => x !== 0).length < 30) continue;
      const lead = leadOf(crossCorr(a, others, MAX_LAG), MAX_LAG);
      if (lead && (!best || lead.r > best.r)) best = { id: live[i]!.id, lag: lead.lag, r: lead.r };
    }
    if (!best) return t('No clear leader');
    const m = marketOf(best.id), name = `${venueLabel(best.id)}${m?.marketType === 'spot' ? ' spot' : ''}`;
    return `${t('Leading')}: ${name} ~${(best.lag * SAMPLE_MS / 1000).toFixed(2)} s`;
  };

  const paint = (): void => {
    root.hidden = switchedOff('xstrip');
    if (root.hidden) return;
    readRates();
    const now = Date.now(), fresh = books().filter(b => now - b.timestamp <= 5_000);
    const kind = (b: LiveBook) => marketOf(b.id);
    const mids = fresh.map(b => ({ b, m: midOf(b), k: kind(b) })).filter(x => x.m !== null) as { b: LiveBook; m: number; k: ReturnType<typeof marketOf> }[];
    const spotUsdt = median(mids.filter(x => x.k?.marketType === 'spot' && x.k.quote === 'USDT').map(x => x.m));
    const perpUsdt = median(mids.filter(x => x.k?.marketType === 'perpetual' && x.k.quote === 'USDT').map(x => x.m));
    const cb = mids.find(x => x.b.venue === 'coinbase')?.m ?? null;
    // Premium: with the alignment on, the books are already in one quote; raw, the USDT mid is put in USD at the live rate.
    const p = cb !== null && spotUsdt !== null && (aligned || usdt) ? premium(cb, spotUsdt, aligned ? 1 : usdt!) : null;
    premEl.textContent = p ? `${t('USD premium')} ${fmtBps(p.bps)} · ${fmtUsd(p.usd)}` : `${t('USD premium')} –`;
    premEl.dataset.state = !p ? 'none' : p.bps > 0 ? 'up' : 'down';
    premEl.dataset.tip = t('Coinbase USD spot against the USDT spot books, the USDT price put in USD at the live stablecoin rate. Positive: US spot buyers paying more.');
    const bs = perpUsdt !== null && spotUsdt !== null ? basis(perpUsdt, spotUsdt) : null;
    basisEl.textContent = bs ? `${t('Basis')} ${fmtBps(bs.bps)} · ${fmtUsd(bs.usd)}` : `${t('Basis')} –`;
    basisEl.dataset.state = !bs ? 'none' : bs.bps > 0 ? 'up' : 'down';
    basisEl.dataset.tip = t('Perpetual mid against spot mid (USDT books), raw: (perp − spot) ÷ spot. Not annualised.');
    leadEl.hidden = switchedOff('leadlag');
    leadEl.textContent = leader();
    leadEl.dataset.tip = t('Which exchange moves first over the last 2 minutes (correlation of 250 ms moves, up to 2 s apart). Shown only when the link is strong (r ≥ 0.35) and clearly one-way.');
    // Depth impact on the aggregated visible book, tiers scaled to this coin's depth.
    const mid = median(mids.map(x => x.m));
    if (mid) {
      const side = (ask: boolean): SideLevels => { const px: number[] = [], usd: number[] = []; for (const b of fresh) { const s = ask ? b.asks : b.bids; for (let i = 0; i < s.usd.length; i++) { px.push(ask ? s.lo[i]! : s.hi[i]!); usd.push(s.usd[i]!); } } return { px, usd }; };
      const asks = side(true), bids = side(false);
      const tiers = impactTiers(Math.min(depthWithin(asks, mid, 0.02, true), depthWithin(bids, mid, 0.02, false)));
      const cell = (v: number | null): string => v === null ? `>${t('visible book')}` : v.toFixed(1);
      const rows = tiers.map(n => ({ n, up: impactBps(asks, mid, n, true), dn: impactBps(bids, mid, n, false) }));
      impactEl.textContent = `${t('Impact')} ` + rows.map(r => `${fmtNotional(r.n)} ▲${cell(r.up)} ▼${cell(r.dn)}`).join(' · ');
      const last = rows[rows.length - 1]!, thin = last.up === null ? 'asks' : last.dn === null ? 'bids' : last.up > last.dn * 1.2 ? 'asks' : last.dn > last.up * 1.2 ? 'bids' : '';
      impactEl.dataset.state = thin || 'none';
      impactEl.dataset.tip = `${t('Bps price would move to fill each amount against the visible book of every exchange on, buying (▲) or selling (▼). Educational: hidden and new orders change it.')}${thin ? ` ${thin === 'asks' ? t('Asks are thinner now.') : t('Bids are thinner now.')}` : ''}`;
    } else impactEl.textContent = `${t('Impact')} –`;
    toggle.textContent = `${t('Cross-venue')} ${open ? '▴' : '▾'}${open ? '' : `  ${p ? fmtBps(p.bps) : '–'} · ${bs ? fmtBps(bs.bps) : '–'}`}`;
  };

  sample(); paint();
  window.setInterval(sample, SAMPLE_MS);
  window.setInterval(paint, 1000);
  return root;
}
