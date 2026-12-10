import { el } from '../dom.ts';
import { exchangeGroups } from '../chips.ts';
import { venueLabel } from '../venues.ts';
import { venueMark } from '../venue-marks.ts';
import type { Store, AppState } from '../store.ts';
import type { VenueEntry } from '../source.ts';
import { familyKey, venueOfInstrument } from '../cvd/families.ts';

import { switchedOff } from './announce.ts';
/**
 * Ryuu (2026-12-10): each exchange's health, for the dot on its pill: live (any of its chosen markets streaming), catching up (connecting or
 * filling a gap), stale (failing, its book left off the map) or blocked (the exchange refuses this location). Hidden by flag_vhealth.
 */
export type VenueHealth = 'live' | 'catching' | 'stale' | 'blocked';
export function exchangeHealth(entries: readonly VenueEntry[]): Map<string, VenueHealth> {
  const by = new Map<string, VenueEntry[]>();
  for (const e of entries) if (e.selected) { const k = familyKey(venueOfInstrument(e.id)); by.set(k, [...(by.get(k) ?? []), e]); }
  const out = new Map<string, VenueHealth>();
  for (const [k, list] of by) {
    const st = list.map(e => e.state ?? 'off');
    // A geo-block is decisive (the engine says so only after 3 failures and a refused plain REST probe while others are live): with nothing
    // live, one blocked market makes the exchange red, even while a sibling market (its spot beside its perp) is still retrying.
    out.set(k, st.includes('live') ? 'live' : st.includes('blocked') ? 'blocked' : st.includes('connecting') ? 'catching' : 'stale');
  }
  return out;
}
const HEALTH_WORDS: Record<VenueHealth, string> = { live: 'live', catching: 'catching up', stale: 'stale: no fresh data', blocked: 'blocked from your location' };

/**
 * Ryuu Capital (sprint 5, directive 19 §2): the Venue Mixer, a strip of exchange pills in the terminal's header (Binance, Bybit, OKX,
 * Coinbase, Hyperliquid and the rest on the map). A pill switches every market of that exchange, spot and perp, on or off the heatmap, the
 * CVD, the footprint and the flow (the page's one venue filter, `disabledVenues`, so every pane follows). The Both / Spot / Perp filter sits
 * beside it. Hovering a pill for a moment isolates that exchange: the others are left out until the pointer leaves, then restored.
 */
const HOVER_MS = 280;

export interface VenueMixer { root: HTMLElement; sync(state: AppState): void; health(entries: readonly VenueEntry[]): void }

export function venueMixer(storeOf: () => Store): VenueMixer {
  const root = el('div', { class: 'vm-strip', role: 'group', ariaLabel: 'Venue mixer' });
  let key = '', groups: { key: string; venues: string[] }[] = [], held: string[] | null = null, timer = 0, isolated = '', last: AppState | null = null;
  let healthOf = new Map<string, VenueHealth>();

  const allVenues = (): string[] => groups.flatMap(g => g.venues);
  const restore = (): void => {
    window.clearTimeout(timer);
    if (held === null) return;
    const back = held; held = null; isolated = ''; root.classList.remove('isolating');
    storeOf().set({ disabledVenues: back });
  };
  const isolate = (g: { key: string; venues: string[] }): void => {
    if (held === null) held = [...storeOf().state.disabledVenues];
    isolated = g.key; root.classList.add('isolating');
    storeOf().set({ disabledVenues: allVenues().filter(v => !g.venues.includes(v)) });
  };
  const toggle = (g: { key: string; venues: string[] }): void => {
    const base = held ?? storeOf().state.disabledVenues;
    held = null; isolated = ''; window.clearTimeout(timer); root.classList.remove('isolating');
    const allOff = g.venues.every(v => base.includes(v));
    storeOf().set({ disabledVenues: allOff ? base.filter(v => !g.venues.includes(v)) : [...new Set([...base, ...g.venues])], ...(allOff ? { scope: 'all' as const } : {}) });
  };

  function render(state: AppState): void {
    last = state;
    const off = held ?? state.disabledVenues;
    root.replaceChildren(...groups.map(g => {
      const on = g.venues.some(v => !off.includes(v));
      const b = el('button', { type: 'button', class: `vm-pill${on ? ' on' : ''}${isolated === g.key ? ' iso' : ''}`, ariaPressed: String(on) },
        venueMark(g.key, 12), venueLabel(g.key));
      const hl = healthOf.get(g.key);
      if (hl) b.append(el('i', { class: `vm-health ${hl}`, ariaLabel: HEALTH_WORDS[hl] }));
      b.dataset.tip = `${venueLabel(g.key)}${hl ? ` (${HEALTH_WORDS[hl]})` : ''}: click to show or hide every ${venueLabel(g.key)} market (spot and perp) on the heatmap, CVD and footprint. Hover to isolate it.`;
      b.onclick = () => toggle(g);
      b.onpointerenter = () => { window.clearTimeout(timer); timer = window.setTimeout(() => isolate(g), HOVER_MS); };
      b.onpointerleave = () => restore();
      return b;
    }));
  }

  root.onpointerleave = () => restore();
  addEventListener('blur', restore);
  addEventListener('pagehide', restore);

  // Ryuu (2026-12-10): Prices: Raw | USD-aligned (shared/quote-align.ts), kept in this browser; off while the back office's flag_palign is.
  const ALIGN_KEY = 'ryuu-price-align';
  let alignOn = false, sentAlign = '';
  try { alignOn = localStorage.getItem(ALIGN_KEY) === '1'; } catch { /* private mode */ }
  const rawBtn = el('button', { type: 'button', textContent: 'Raw' }), usdBtn = el('button', { type: 'button', textContent: 'USD-aligned' });
  const alignNote = el('small', { class: 'vm-align-note' });
  const alignRow = el('div', { class: 'vm-align', role: 'group', ariaLabel: 'Prices' }, el('span', { textContent: 'Prices' }), el('div', { class: 'seg' }, rawBtn, usdBtn), alignNote);
  alignRow.dataset.tip = 'Raw: each exchange at its own listed price. USD-aligned: USDT, USDC and USD exchanges turned into the chart market\'s currency at live stablecoin rates, so their walls line up.';

  const sendAlign = (state: AppState | null): void => {
    const quote = state?.markets.find(m => (m.instrumentId ?? m.id) === state.marketId)?.quote ?? 'USDT';
    const on = alignOn && !switchedOff('palign'), key = `${on}|${quote}`;
    rawBtn.setAttribute('aria-pressed', String(!on)); usdBtn.setAttribute('aria-pressed', String(on));
    if (!on) alignNote.textContent = '';
    if (key === sentAlign) return;
    sentAlign = key; dispatchEvent(new CustomEvent('ryuu-align', { detail: { on, quote } }));
  };
  const pick = (on: boolean): void => { alignOn = on; try { localStorage.setItem(ALIGN_KEY, on ? '1' : '0'); } catch { /* private mode */ } sendAlign(last); };
  rawBtn.onclick = () => pick(false); usdBtn.onclick = () => pick(true);
  addEventListener('ryuu-align-status', (e: Event) => {
    const d = (e as CustomEvent<{ on: boolean; stale: boolean; usdt: number | null; usdc: number | null }>).detail;
    alignNote.textContent = !d.on ? '' : d.stale ? 'Rates unavailable: showing raw prices' : `USDT ${d.usdt?.toFixed(4)} · USDC ${d.usdc?.toFixed(4)} USD`;
    alignNote.classList.toggle('warn', d.on && d.stale);
  });
  const box = el('div', { class: 'vm-box' }, root, alignRow);

  return {
    root: box,
    sync(state) {
      last = state; sendAlign(state);
      const venues = [...new Set((state.levels?.books ?? []).map(b => b.venue))];
      groups = exchangeGroups(venues);
      const next = groups.map(g => g.key + ':' + g.venues.map(v => (held ?? state.disabledVenues).includes(v) ? '-' : '+').join('')).join(',') + '|' + isolated;
      if (next === key) return;
      key = next; render(state);
    },
    health(entries) {
      const next = exchangeHealth(entries);
      if ([...next].map(x => x.join(':')).join(',') === [...healthOf].map(x => x.join(':')).join(',')) return;
      healthOf = next;
      if (last) render(last);
    },
  };
}
