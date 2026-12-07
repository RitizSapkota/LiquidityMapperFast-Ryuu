import type { Store } from '../store.ts';
import type { ScriptRecord } from '../script/records.ts';
import { venueLabel } from '../venues.ts';
import { currentCoin } from '../coin.ts';
import { heatOff, setHeatOff, showAllTools, setShowAllTools } from '../ryuu-extras.ts';
import { INDICATORS, indicatorId, withIndicator } from './indicators.ts';
import { paletteOf } from '../theme.ts';
import { toggleRiskCalc, type RiskChart } from './risk-calc.ts';

/**
 * Ryuu Capital (2026-12-06): the clean chart (`/chart`, the second chart). A slim bar over the map takes the place of the terminal's decks:
 * the market (venue and Spot / Perp), the timeframes, the standard indicators, the Ryuu overlays (all off at first), layouts, a screenshot,
 * the full tools on demand and the way back to the terminal. The drawing rail is out from the start, with a Measure tool and Clear added.
 * English only, as the rest of guide/ is.
 */
export interface CleanHost {
  store: Store;
  scripts: { readonly records: readonly ScriptRecord[]; setRecords(list: ScriptRecord[]): boolean; showScripts(): void };
  /** The drawing rail and its controller's two actions used here. */
  rail: HTMLElement;
  openDraw(): void;
  disarmDraw(): void;
  clearDrawings(): void;
  /** Start or stop the Range tool (drag to measure). */
  measure(): void;
  redraw(): void;
  /** Frame the latest candles (the default zoom). */
  fit(): void;
  /** Directive 14 §1.4: the chart's plot and prices, for the risk & margin calculator laid over it. */
  chart: RiskChart;
}

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
const LAYOUTS = 'hlm-ryuu-clean-layouts', FIRST = 'hlm-ryuu-clean-v1';
type Saved = { name: string; timeframe: string; marketId: string; show: Store['state']['show']; indicators: string[]; heat: boolean; liq: boolean };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const { class: cls, ...rest } = props; const e = Object.assign(document.createElement(tag), rest);
  if (cls) e.className = cls; e.append(...kids); return e;
}
const icon = (d: string): SVGSVGElement => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</g>`; return s;
};

/** One menu open at a time, under its button; closed by a click elsewhere or Esc. */
let openMenu: { el: HTMLElement; close: () => void } | null = null;
function menu(anchor: HTMLElement, build: (box: HTMLElement, close: () => void) => void): void {
  if (openMenu) { const was = openMenu.el; openMenu.close(); if (was.dataset.for === anchor.dataset.id) return; }
  const box = h('div', { class: 'cc-menu', role: 'menu' }); box.dataset.for = anchor.dataset.id ?? '';
  const away = (e: Event): void => { if (!box.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
  const close = (): void => { box.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc); anchor.setAttribute('aria-expanded', 'false'); openMenu = null; };
  build(box, close);
  document.body.append(box);
  const r = anchor.getBoundingClientRect();
  box.style.top = `${Math.round(r.bottom + 4)}px`;
  box.style.left = `${Math.round(Math.max(6, Math.min(r.left, innerWidth - box.offsetWidth - 6)))}px`;
  anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc);
  openMenu = { el: box, close };
}
function check(label: string, sub: string, on: boolean, flip: (on: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', checked: on }); input.onchange = () => flip(input.checked);
  return h('label', { class: 'cc-check' }, input, h('span', {}, h('b', {}, label), h('small', {}, sub)));
}

function readLayouts(): Saved[] { try { const v = JSON.parse(localStorage.getItem(LAYOUTS) ?? '[]'); return Array.isArray(v) ? v as Saved[] : []; } catch { return []; } }
function writeLayouts(list: Saved[]): void { try { localStorage.setItem(LAYOUTS, JSON.stringify(list.slice(0, 12))); } catch { /* storage full or off */ } }

export function mountCleanChart(app: HTMLElement, host: CleanHost): void {
  const { store } = host;
  document.documentElement.classList.toggle('clean-chart', !showAllTools());
  // The first opening is candles and volume only: the starter scripts, the liquidation levels and the heatmap off (each one click back).
  if (localStorage.getItem(FIRST) === null) {
    try { localStorage.setItem(FIRST, '1'); } catch { /* storage off */ }
    host.scripts.setRecords(host.scripts.records.map(r => r.id.startsWith('ryuu-ind-') ? r : { ...r, on: false }));
    const off = Object.fromEntries(Object.keys(store.state.show).map(k => [k, false])) as unknown as Store['state']['show'];
    store.set({ show: { ...off, candles: true, volume: true, script: true }, liqLevels: { ...store.state.liqLevels, on: false }, highlight: { ...store.state.highlight, on: false } });
    setHeatOff(true);
  }
  liquidationKey(store);
  const bar = h('header', { class: 'cc-bar', role: 'toolbar', ariaLabel: 'Chart' });

  // The market: coin, venue and Spot / Perp; the menu lists this coin's markets and leads to another coin.
  const symbol = h('button', { type: 'button', class: 'cc-symbol', title: 'Market: venue and Spot or Perp. Choose another coin from here too.' });
  symbol.dataset.id = 'symbol';
  const paintSymbol = (): void => {
    const s = store.state, m = s.markets.find(x => x.instrumentId === s.marketId);
    const perp = m?.marketType === 'perpetual';
    symbol.replaceChildren(h('b', {}, currentCoin().coin), h('span', { class: 'cc-venue' }, m?.venue ? venueLabel(m.venue) : '…'), h('span', { class: `cc-badge ${perp ? 'perp' : 'spot'}` }, m ? (perp ? 'PERP' : 'SPOT') : ''), icon('<path d="M7 10l5 5 5-5"/>'));
  };
  symbol.onclick = () => menu(symbol, (box, close) => {
    const s = store.state;
    box.append(h('div', { class: 'cc-head' }, `${currentCoin().coin} markets`));
    for (const m of s.markets) {
      if (!m.instrumentId) continue;
      const perp = m.marketType === 'perpetual';
      const b = h('button', { type: 'button', class: `cc-item${m.instrumentId === s.marketId ? ' on' : ''}` }, h('span', {}, m.venue ? venueLabel(m.venue) : m.instrumentId), h('span', { class: `cc-badge ${perp ? 'perp' : 'spot'}` }, perp ? 'PERP' : 'SPOT'));
      b.onclick = () => { store.set({ marketId: m.instrumentId! }); close(); };
      box.append(b);
    }
    const other = h('button', { type: 'button', class: 'cc-item cc-more' }, 'Another coin…');
    other.onclick = () => { close(); void import('../coin-dialog.ts').then(c => c.openCoinDialog({})); };
    box.append(other);
  });

  // The timeframes.
  const tfs = h('div', { class: 'cc-tfs', role: 'group', ariaLabel: 'Timeframe' });
  const tfButtons = TIMEFRAMES.map(tf => { const b = h('button', { type: 'button', textContent: tf }); b.onclick = () => store.set({ timeframe: tf }); tfs.append(b); return b; });

  // Indicators: a window of the six standard ones.
  const active = (): Set<string> => new Set(host.scripts.records.filter(r => r.id.startsWith('ryuu-ind-')).map(r => r.id));
  const setIndicator = (key: string, on: boolean): void => { host.scripts.setRecords(withIndicator(host.scripts.records, key, on)); if (on) host.scripts.showScripts(); paintCounts(); };
  const indicators = h('button', { type: 'button', class: 'cc-btn', title: 'Standard indicators: EMA, SMA, VWAP, Bollinger Bands, RSI, MACD' }, icon('<path d="M3 17l5-6 4 3 6-8 3 3"/>'), h('span', {}, 'Indicators'), h('i', { class: 'cc-count' }));
  indicators.dataset.id = 'ind';
  indicators.onclick = () => menu(indicators, box => {
    const on = active();
    box.classList.add('cc-wide');
    box.append(h('div', { class: 'cc-head' }, 'Indicators'));
    for (const ind of INDICATORS) box.append(check(ind.name, ind.about, on.has(indicatorId(ind.key)), v => setIndicator(ind.key, v)));
    box.append(h('p', { class: 'cc-note' }, 'Change an indicator\'s length or colours from its name in the chart\'s legend.'));
  });

  // The Ryuu overlays: what makes this terminal different, each off until chosen.
  const overlays = h('button', { type: 'button', class: 'cc-btn', title: 'Ryuu overlays: heatmap, liquidation levels and more, all off by default' }, icon('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'), h('span', {}, 'Ryuu Overlays'), h('i', { class: 'cc-count' }));
  overlays.dataset.id = 'ovl';
  const showFlip = (key: keyof Store['state']['show']) => (v: boolean): void => { store.set({ show: { ...store.state.show, [key]: v } }); paintCounts(); };
  overlays.onclick = () => menu(overlays, box => {
    const s = store.state;
    box.classList.add('cc-wide');
    box.append(h('div', { class: 'cc-head' }, 'Ryuu Overlays'),
      check('Liquidity heatmap', 'Resting orders across the venues, drawn behind the candles.', !heatOff(), v => { setHeatOff(!v); host.redraw(); paintCounts(); }),
      check('Liquidation levels', 'Where leveraged positions are estimated to be liquidated.', s.liqLevels.on, v => { store.set({ liqLevels: { ...store.state.liqLevels, on: v } }); paintCounts(); }),
      check('Trade bubbles', 'Large market orders as they print.', s.show.bubbles, showFlip('bubbles')),
      check('Volume profile', 'Volume traded at each price, beside the price scale.', s.show.profile, showFlip('profile')),
      check('Order book', 'The live book beside the chart.', s.show.book, showFlip('book')),
      check('Flow history', 'Liquidations, open interest change and orders by size, per candle.', s.show.sizes, showFlip('sizes')));
  });

  // Layouts: the chart's setup kept under a name, and back.
  const layouts = h('button', { type: 'button', class: 'cc-btn', title: 'Save this chart\'s setup, or load one saved' }, icon('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'), h('span', {}, 'Layout'));
  layouts.dataset.id = 'lay';
  layouts.onclick = () => menu(layouts, (box, close) => {
    const list = readLayouts();
    const name = h('input', { type: 'text', placeholder: 'Name this layout', maxLength: 30, value: `Layout ${list.length + 1}` });
    const save = h('button', { type: 'button', class: 'cc-primary', textContent: 'Save' });
    save.onclick = () => {
      const s = store.state, n = name.value.trim() || `Layout ${list.length + 1}`;
      writeLayouts([{ name: n, timeframe: s.timeframe, marketId: s.marketId, show: { ...s.show }, indicators: [...active()].map(id => id.slice('ryuu-ind-'.length)), heat: !heatOff(), liq: s.liqLevels.on }, ...list.filter(l => l.name !== n)]);
      close();
    };
    box.append(h('div', { class: 'cc-head' }, 'Layouts'), h('div', { class: 'cc-row' }, name, save));
    if (!list.length) box.append(h('p', { class: 'cc-note' }, 'Drawings, indicators and settings are kept as you go. Save a layout to come back to this exact setup.'));
    for (const l of list) {
      const load = h('button', { type: 'button', class: 'cc-item' }, h('span', {}, l.name), h('small', {}, `${l.timeframe} · ${l.indicators.length} ind.`));
      load.onclick = () => {
        let recs = host.scripts.records.filter(r => !r.id.startsWith('ryuu-ind-'));
        for (const k of l.indicators) recs = withIndicator(recs, k, true);
        host.scripts.setRecords(recs);
        setHeatOff(!l.heat);
        store.set({ timeframe: l.timeframe, show: { ...store.state.show, ...l.show }, liqLevels: { ...store.state.liqLevels, on: l.liq }, ...(store.state.markets.some(m => m.instrumentId === l.marketId) ? { marketId: l.marketId } : {}) });
        host.redraw(); paintCounts(); close();
      };
      const del = h('button', { type: 'button', class: 'cc-x', title: `Delete ${l.name}`, textContent: '×' });
      del.onclick = () => { writeLayouts(readLayouts().filter(x => x.name !== l.name)); close(); };
      box.append(h('div', { class: 'cc-row' }, load, del));
    }
  });

  const shot = h('button', { type: 'button', class: 'cc-icon', title: 'Screenshot (S): select an area, mark it up, copy or save' }, icon('<path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3V19H4z"/><circle cx="12" cy="13.4" r="3.3"/>'));
  shot.onclick = () => { void import('../screenshot/editor.ts').then(m => m.startScreenshot()); };
  const gear = h('button', { type: 'button', class: 'cc-icon', title: 'All tools: show the full terminal toolbar under this bar' }, icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'));
  gear.onclick = () => { const all = !showAllTools(); setShowAllTools(all); document.documentElement.classList.toggle('clean-chart', !all); gear.setAttribute('aria-pressed', String(all)); dispatchEvent(new Event('resize')); };
  gear.setAttribute('aria-pressed', String(showAllTools()));
  const back = h('a', { class: 'cc-back', href: '/terminal/', textContent: '← Terminal', title: 'Back to the full Ryuu Terminal' });
  back.onclick = e => { try { if (window.opener && !window.opener.closed && window.opener.location.pathname.startsWith('/terminal')) { e.preventDefault(); window.opener.focus(); } } catch { /* another origin: follow the link */ } };

  bar.append(symbol, tfs, h('span', { class: 'cc-sep' }), indicators, overlays, h('span', { class: 'cc-fill' }), layouts, shot, gear, back);
  app.prepend(bar);

  const paintCounts = (): void => {
    const n = active().size, s = store.state;
    const o = [!heatOff(), s.liqLevels.on, s.show.bubbles, s.show.profile, s.show.book, s.show.sizes].filter(Boolean).length;
    indicators.querySelector('.cc-count')!.textContent = n ? String(n) : '';
    overlays.querySelector('.cc-count')!.textContent = o ? String(o) : '';
  };
  const paint = (): void => {
    paintSymbol(); paintCounts();
    for (const [i, b] of tfButtons.entries()) b.setAttribute('aria-pressed', String(store.state.timeframe === TIMEFRAMES[i]));
  };
  store.subscribe?.(paint);
  paint();

  // The drawing rail: out from the start, with a crosshair (no tool) at its head and Measure and Clear before its own controls.
  const railBtn = (cls: string, title: string, d: string): HTMLButtonElement => { const b = h('button', { type: 'button', class: `draw-icon ${cls}`, title }); b.setAttribute('aria-label', title); b.append(icon(d)); return b; };
  const cross = railBtn('cc-cross', 'Crosshair: no drawing tool', '<path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>');
  cross.onclick = () => host.disarmDraw();
  const measure = railBtn('cc-measure', 'Measure (X): drag over the chart to read the change, bars and volume', '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>');
  measure.onclick = () => host.measure();
  let armed = 0;
  const clear = railBtn('cc-clear', 'Clear drawings', '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');
  clear.onclick = () => {
    if (armed && Date.now() - armed < 3000) { armed = 0; clear.classList.remove('armed'); host.clearDrawings(); return; }
    armed = Date.now(); clear.classList.add('armed'); clear.title = 'Press again to clear this coin\'s drawings (Undo brings them back)';
    setTimeout(() => { if (armed && Date.now() - armed >= 3000) { armed = 0; clear.classList.remove('armed'); clear.title = 'Clear drawings'; } }, 3100);
  };
  // Directive 14 §1.4: the risk & margin calculator (Entry, Stop and Target lines over the chart; guide/risk-calc.ts).
  const risk = railBtn('cc-risk', 'Risk & margin: drag Entry, Stop and Target to read $ risk, size, margin and liquidation', '<path d="M3 7h18M3 12h18M3 17h18"/><path d="M18 4v6M18 14v6"/>');
  risk.setAttribute('aria-pressed', 'false');
  risk.onclick = () => { risk.setAttribute('aria-pressed', String(toggleRiskCalc(host.chart))); };
  const sep = host.rail.querySelector('.draw-sep');
  host.rail.prepend(cross);
  host.rail.insertBefore(measure, sep); host.rail.insertBefore(risk, sep); host.rail.insertBefore(clear, sep);
  host.openDraw();
  host.fit();
}

/**
 * The liquidation key (Directive V4 §4): with Liquidation levels on, a small legend in the chart's corner says what the bands mean. Shorts
 * forced to buy above the price are drawn in the rising colour, longs forced to sell below in the falling one, and the stronger the colour,
 * the more estimated dollars sit there against the largest levels in view (liq-levels.ts `heatScale`; under 6 % of those is not drawn).
 */
function liquidationKey(store: Store): void {
  const ramp = (color: string): HTMLElement => { const i = h('i', { class: 'lk-ramp' }); i.style.background = `linear-gradient(90deg, color-mix(in srgb, ${color} 12%, transparent), ${color})`; return i; };
  const box = h('aside', { class: 'cc-liqkey', ariaLabel: 'Liquidation key' });
  const paint = (): void => {
    const s = store.state, p = paletteOf(s.theme);
    box.hidden = !s.liqLevels.on;
    if (box.hidden) return;
    box.replaceChildren(h('b', {}, 'Liquidation key'),
      h('div', { class: 'lk-row' }, ramp(p.candleUp), h('span', {}, 'Shorts liquidated ↑ (forced buying)')),
      h('div', { class: 'lk-row' }, ramp(p.candleDown), h('span', {}, 'Longs liquidated ↓ (forced selling)')),
      h('div', { class: 'lk-scale' }, 'Faint → strong: less → more $ at the level'),
      h('small', {}, 'Estimated, against the largest levels in view. Data: liquiditymapper.com'));
  };
  document.body.append(box);
  paint();
  let last = '';
  store.subscribe(() => { const k = `${store.state.liqLevels.on}|${store.state.theme}`; if (k !== last) { last = k; paint(); } });
}
