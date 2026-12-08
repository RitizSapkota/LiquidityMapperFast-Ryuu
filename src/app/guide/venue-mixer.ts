import { el } from '../dom.ts';
import { exchangeGroups } from '../chips.ts';
import { venueLabel } from '../venues.ts';
import { venueMark } from '../venue-marks.ts';
import type { Store, AppState } from '../store.ts';

/**
 * Ryuu Capital (sprint 5, directive 19 §2): the Venue Mixer, a strip of exchange pills in the terminal's header (Binance, Bybit, OKX,
 * Coinbase, Hyperliquid and the rest on the map). A pill switches every market of that exchange, spot and perp, on or off the heatmap, the
 * CVD, the footprint and the flow (the page's one venue filter, `disabledVenues`, so every pane follows). The Both / Spot / Perp filter sits
 * beside it. Hovering a pill for a moment isolates that exchange: the others are left out until the pointer leaves, then restored.
 */
const HOVER_MS = 280;

export interface VenueMixer { root: HTMLElement; sync(state: AppState): void }

export function venueMixer(storeOf: () => Store): VenueMixer {
  const root = el('div', { class: 'vm-strip', role: 'group', ariaLabel: 'Venue mixer' });
  let key = '', groups: { key: string; venues: string[] }[] = [], held: string[] | null = null, timer = 0, isolated = '';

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
    const off = held ?? state.disabledVenues;
    root.replaceChildren(...groups.map(g => {
      const on = g.venues.some(v => !off.includes(v));
      const b = el('button', { type: 'button', class: `vm-pill${on ? ' on' : ''}${isolated === g.key ? ' iso' : ''}`, ariaPressed: String(on) },
        venueMark(g.key, 12), venueLabel(g.key));
      b.dataset.tip = `${venueLabel(g.key)}: click to show or hide every ${venueLabel(g.key)} market (spot and perp) on the heatmap, CVD and footprint. Hover to isolate it.`;
      b.onclick = () => toggle(g);
      b.onpointerenter = () => { window.clearTimeout(timer); timer = window.setTimeout(() => isolate(g), HOVER_MS); };
      b.onpointerleave = () => restore();
      return b;
    }));
  }

  root.onpointerleave = () => restore();
  addEventListener('blur', restore);
  addEventListener('pagehide', restore);

  return {
    root,
    sync(state) {
      const venues = [...new Set((state.levels?.books ?? []).map(b => b.venue))];
      groups = exchangeGroups(venues);
      const next = groups.map(g => g.key + ':' + g.venues.map(v => (held ?? state.disabledVenues).includes(v) ? '-' : '+').join('')).join(',') + '|' + isolated;
      if (next === key) return;
      key = next; render(state);
    },
  };
}
