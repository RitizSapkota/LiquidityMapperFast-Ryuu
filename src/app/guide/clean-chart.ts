import { switchedOff } from './announce.ts';
import { SESSION_PRESETS } from '../traded/settings.ts';
import type { Store } from '../store.ts';
import type { ScriptRecord } from '../script/records.ts';
import { venueLabel } from '../venues.ts';
import { coinChoice, currentCoin } from '../coin.ts';
import { isPhone } from '../device.ts';
import { t } from '../i18n.ts';
import { toast } from '../toast.ts';
import { heatOff, setHeatOff, showAllTools, setShowAllTools } from '../ryuu-extras.ts';
import { INDICATORS, indicatorId, withIndicator } from './indicators.ts';
import { paletteOf } from '../theme.ts';
import { toggleRiskCalc, type RiskChart } from './risk-calc.ts';
import { CANDLE_COLORS_DEFAULT, readCandleColors, type CandleColors } from '../candle-colours.ts';
import { CHART_TYPES, type ChartType } from '../chart-type.ts';
import { CROSS_STYLES, chartLook, setChartLook, type CrossStyle } from '../chart-look.ts';
import { mountCohortLayers, PARTS } from './cohort-layers.ts';
import { mountWalletBubbles, bubblesMenuWords } from '../wallets/bubbles.ts';
import { freeDelayMinutes, freeIndicators, freeTools } from '../delayed.ts';
import { setSignals } from '../signals/state.ts';
import { setChartNews } from '../signals/news.ts';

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
  /** 2026-12-09: the terminal's own market controls (coin, market, Both / Spot / Perp, Venues) and chart type menu, moved into this bar. */
  hostMarket(market: HTMLElement, type: HTMLElement): void;
}

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d', '3d', '1w'] as const;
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
  document.documentElement.classList.toggle('clean-chart', freeDelayMinutes() > 0 || !showAllTools());
  // The first opening is candles and volume only: the starter scripts, the liquidation levels and the heatmap off (each one click back).
  if (localStorage.getItem(FIRST) === null) {
    try { localStorage.setItem(FIRST, '1'); } catch { /* storage off */ }
    host.scripts.setRecords(host.scripts.records.map(r => r.id.startsWith('ryuu-ind-') ? r : { ...r, on: false }));
    const off = Object.fromEntries(Object.keys(store.state.show).map(k => [k, false])) as unknown as Store['state']['show'];
    store.set({ show: { ...off, candles: true, volume: true, script: true }, liqLevels: { ...store.state.liqLevels, on: false }, highlight: { ...store.state.highlight, on: false } });
    setHeatOff(true);
  }
  liquidationKey(store);
  // Ryuu (2026-12-15, owner): the free chart has no order flow, overlays or cohorts. 2026-12-20 (owner): about half of the tools are free
  // ('half': averages, oscillators, volume profile, key levels, the heatmap, drawing); 'basic' keeps the old candles, volume, EMA and SMA.
  const free = freeDelayMinutes() > 0, half = free && freeTools() === 'half';
  if (free) freeChartOnly(store, host, freeIndicators(freeTools()));
  const bar = h('header', { class: 'cc-bar', role: 'toolbar', ariaLabel: 'Chart' });

  // The market (2026-12-09, as on the terminal's own bar): the coin, the market (venue, pair, spot or perp), Both / Spot / Perp for the
  // liquidity views and the Venues switches; the chart type menu (Candles, Outline candles, OHLC bars, Line, Hidden, High and low prices,
  // Candle colours) sits after the timeframes. The same controls as the terminal, so a change here is the same change there.
  const market = h('div', { class: 'cc-market', role: 'group', ariaLabel: 'Market' });
  const chartType = h('div', { class: 'cc-type' });
  host.hostMarket(market, chartType);

  // The timeframes.
  const tfs = h('div', { class: 'cc-tfs', role: 'group', ariaLabel: 'Timeframe' });
  const tfButtons = TIMEFRAMES.map(tf => { const b = h('button', { type: 'button', textContent: tf }); b.onclick = () => store.set({ timeframe: tf }); tfs.append(b); return b; });

  // Indicators: a window of the six standard ones.
  const active = (): Set<string> => new Set(host.scripts.records.filter(r => r.id.startsWith('ryuu-ind-')).map(r => r.id));
  const setIndicator = (key: string, on: boolean): void => { host.scripts.setRecords(withIndicator(host.scripts.records, key, on)); if (on) host.scripts.showScripts(); paintCounts(); };
  const indicators = h('button', { type: 'button', class: 'cc-btn', title: 'Standard indicators: EMA, SMA, VWAP, Bollinger Bands, RSI, MACD' }, icon('<path d="M3 17l5-6 4 3 6-8 3 3"/>'), h('span', {}, 'Indicators'), h('i', { class: 'cc-count' }));
  indicators.dataset.id = 'ind';
  // Directive 15 §3.4: one picker, by category: the order-flow setups, averages, oscillators, profiles, volume and derivatives. A script
  // indicator (indicators.ts) or one of the terminal's own panes and layers, each switched here.
  const flipState = (patch: () => Partial<Store['state']>) => (_v: boolean): void => { store.set(patch()); paintCounts(); };
  const showOn = (key: keyof Store['state']['show']) => (v: boolean): void => { store.set({ show: { ...store.state.show, [key]: v } }); paintCounts(); };
  indicators.onclick = () => menu(indicators, box => {
    const on = active(), s = store.state, ind = (key: string): HTMLElement => {
      const i = INDICATORS.find(x => x.key === key)!;
      return check(i.name, i.about, on.has(indicatorId(key)), v => setIndicator(key, v));
    };
    const cat = (title: string, ...rows: HTMLElement[]): HTMLElement => h('section', { class: 'cc-cat' }, h('h5', {}, title), ...rows);
    if (free && !half) {
      box.append(h('div', { class: 'cc-head' }, 'Indicators'), ind('ema'), ind('sma'),
        h('p', { class: 'cc-note' }, 'Members get every indicator, order flow, the heatmap and the drawing tools, live.'));
      return;
    }
    if (half) {
      // The free half, then the members' half shown but locked, each with the way to it.
      const locked = (label: string, sub: string): HTMLElement => h('a', { class: 'cc-check cc-locked', href: '/join' }, h('i', { class: 'cc-lock', ariaHidden: 'true' }), h('span', {}, h('b', {}, label), h('small', {}, sub)));
      box.classList.add('cc-wide', 'cc-picker');
      box.append(h('div', { class: 'cc-head' }, 'Indicators'), h('div', { class: 'cc-cats' },
        cat('Averages', ind('ema'), ind('sma'), ind('vwap'), ind('rvwap'), ind('bb'), ind('amtvwap'), ind('hull')),
        h('div', {}, cat('Oscillators', ind('rsi'), ind('stochrsi'), ind('macd')),
        cat('Levels',
          check('Key levels', 'Previous day, week and month highs and lows, the day\'s open: the dotted lines across the chart.', s.keyLevels.on, flipState(() => ({ keyLevels: { ...store.state.keyLevels, on: !store.state.keyLevels.on } }))))),
        h('div', {}, cat('Volume',
          check('Volume', 'Volume bars under the candles.', s.show.volume, showOn('volume')),
          check('Volume Profile', 'Volume traded at each price, beside the price scale.', s.show.profile, showOn('profile')),
          check('Orderbook Heatmap', 'Resting orders across the venues, behind the candles.', !heatOff(), v => { setHeatOff(!v); host.redraw(); paintCounts(); })),
        cat('Members',
          locked('CVD and delta', 'Taker buying and selling on every exchange.'),
          locked('Order-flow signals', 'Absorption, exhaustion and stacked imbalances, marked.'),
          locked('Footprint and TPO', 'Bid × ask inside each candle; market profile by session.'),
          locked('Liquidations', 'Prints and liquidation levels on the chart.'),
          locked('Open interest and funding', 'Derivatives panes under the chart.')))));
      box.append(h('p', { class: 'cc-note' }, `Free chart: ${freeDelayMinutes()} minutes behind the market. Members get every tool, live.`));
      return;
    }
    box.classList.add('cc-wide', 'cc-picker');
    box.append(h('div', { class: 'cc-head' }, 'Indicators'), h('div', { class: 'cc-cats' },
      cat('Setups',
        check('CVD on every exchange', 'Cumulative taker delta of each venue, in the flow column left of the chart.', s.show.cvd, showOn('cvd')),
        check('Delta on every exchange', 'Taker delta and CVD by candle, in a pane under the chart.', s.show.delta, showOn('delta')),
        check('CVD by order size', 'Market orders by size, liquidations and open interest change per candle (Flow history).', s.show.sizes, showOn('sizes'))),
      cat('Averages', ind('ema'), ind('sma'), ind('vwap'), ind('rvwap'), ind('bb'), ind('amtvwap'), ind('hull')),
      cat('Reversals', ind('ofsig'), ind('leledc')),
      cat('Oscillators', ind('rsi'), ind('stochrsi'), ind('macd')),
      cat('Profiles',
        check('Volume Profile', 'Volume traded at each price, beside the price scale.', s.show.profile, showOn('profile')),
        check('Session Profile', 'Each session\'s traded volume drawn over its own time, with its POC and value area.', s.traded.profiles === 'sessions',
          v => { store.set({ traded: { ...store.state.traded, profiles: v ? 'sessions' : null, lines: v ? [...new Set([...store.state.traded.lines, 'sessions' as const])] : store.state.traded.lines.filter(k => k !== 'sessions') } }); paintCounts(); }),
        check('TPO Profile', 'Market profile by session: letters or blocks, value area, POC, single prints.', s.tpo.on, flipState(() => ({ tpo: { ...store.state.tpo, on: !store.state.tpo.on } })))),
      cat('Volume',
        check('Volume', 'Volume bars under the candles.', s.show.volume, showOn('volume')),
        check('Bar Statistics', 'Volume, delta, imbalances and more per candle, in a table under the chart.', s.show.stats, showOn('stats')),
        check('Footprint', 'Bid × ask volume inside each candle.', s.show.footprint, showOn('footprint')),
        check('Orderbook Heatmap', 'Resting orders across the venues, behind the candles.', !heatOff(), v => { setHeatOff(!v); host.redraw(); paintCounts(); })),
      cat('Derivatives',
        check('Open Interest', 'Open interest in a pane under the chart.', s.show.oi, showOn('oi')),
        check('OI Change', 'Open interest change per candle (Flow history).', s.show.sizes, showOn('sizes')),
        check('Funding', 'Premium and funding in a pane under the chart.', s.show.funding, showOn('funding')),
        check('Liquidations', 'Liquidations as they print, on the chart.', s.liquidations.on, flipState(() => ({ liquidations: { ...store.state.liquidations, on: !store.state.liquidations.on } })))),
      // Ryuu (2026-12-09): the dotted daily, weekly and monthly lines (PDH, PDL, DO, PDM...) can be switched off here.
      cat('Levels',
        check('Key levels', 'Previous day, week and month highs and lows, the day\'s open: the dotted lines across the chart.', s.keyLevels.on, flipState(() => ({ keyLevels: { ...store.state.keyLevels, on: !store.state.keyLevels.on } }))),
        check('Liquidation levels', 'Where Hyperliquid positions would be liquidated (BTC).', s.liqLevels.on, flipState(() => ({ liqLevels: { ...store.state.liqLevels, on: !store.state.liqLevels.on } }))))));
    box.append(h('p', { class: 'cc-note' }, 'Change an indicator\'s length or colours from its name in the chart\'s legend.'));
  });

  // Directive 15 §3.2 / §3.3: order flow at a click, without leaving the tab: absorption, the footprint in the candles (its imbalance ratio,
  // outlines, naked POCs and row size), the TPO by session, the AMT VWAP.
  const flow = h('button', { type: 'button', class: 'cc-btn', title: 'Order flow: absorption, footprint, TPO, AMT VWAP' }, icon('<path d="M4 20V10M9 20V4M14 20v-7M19 20V8"/>'), h('span', {}, 'Order Flow'), h('i', { class: 'cc-count' }));
  flow.dataset.id = 'flow';
  flow.onclick = () => menu(flow, box => {
    const s = store.state;
    const sel = (label: string, value: string, options: [string, string][], set: (v: string) => void): HTMLElement => {
      const x = h('select', {}); for (const [v, t] of options) x.append(h('option', { value: v, textContent: t, selected: v === value }));
      x.onchange = () => set(x.value);
      return h('label', { class: 'cc-field' }, h('span', {}, label), x);
    };
    const rowSize = h('input', { type: 'text', inputMode: 'decimal', placeholder: 'Auto', value: s.grouping === 'auto' ? '' : String(s.grouping) });
    rowSize.onchange = () => { const v = Number(rowSize.value); store.set({ grouping: rowSize.value.trim() === '' || !(v > 0) ? 'auto' : v }); };
    box.classList.add('cc-wide');
    box.append(h('div', { class: 'cc-head' }, 'Order Flow'),
      check('Absorption', 'Heavy market orders that did not move the price, marked where they hit.', s.absorption.on, flipState(() => ({ absorption: { ...store.state.absorption, on: !store.state.absorption.on } }))),
      check('Footprint in the candles', 'Sells × buys at each price inside each candle: sells left in red, buys right in green, the POC marked.', s.show.footprint, showOn('footprint')),
      h('div', { class: 'cc-sub' },
        sel('Imbalance', String(s.barStatOptions.imbRatio), [['1.5', '150%'], ['2', '200%'], ['3', '300%'], ['4', '400%'], ['5', '500%']], v => store.set({ barStatOptions: { ...store.state.barStatOptions, imbRatio: Number(v) } })),
        sel('Prints', s.footprint.text, [['split', 'Bid × Ask'], ['delta', 'Delta'], ['total', 'Total'], ['none', 'Bars only']], v => store.set({ footprint: { ...store.state.footprint, text: v as typeof s.footprint.text } })),
        h('label', { class: 'cc-field' }, h('span', {}, 'Row size'), rowSize),
        check('Outline diagonal imbalances', '', s.footprint.diagonal, v => store.set({ footprint: { ...store.state.footprint, diagonal: v } })),
        check('Naked POCs run on', 'Each candle\'s point of control extends until price trades back to it.', s.footprint.nakedPoc, v => store.set({ footprint: { ...store.state.footprint, nakedPoc: v } }))),
      check('TPO / Market Profile', 'Block or letter profile with value area (VAH / VAL), POC and single prints.', s.tpo.on, flipState(() => ({ tpo: { ...store.state.tpo, on: !store.state.tpo.on } }))),
      h('div', { class: 'cc-sub' },
        sel('Windows', s.tpo.period, [['sessions', 'Sessions (Asia, London, NY, CME)'], ['day', 'Days'], ['week', 'Weeks']], v => store.set({ tpo: { ...store.state.tpo, period: v as typeof s.tpo.period } })),
        sel('Look', s.tpo.look, [['auto', 'Auto'], ['blocks', 'Blocks'], ['letters', 'Letters']], v => store.set({ tpo: { ...store.state.tpo, look: v as typeof s.tpo.look } })),
        sel('Colour', s.tpo.colour, [['session', 'By session (Asia, London, NY, CME)'], ['time', 'By time'], ['count', 'By row length']], v => store.set({ tpo: { ...store.state.tpo, colour: v as typeof s.tpo.colour } })),
        check('CME session', 'The CME regular hours (08:30 to 15:00 Chicago) as a session of its own, in gold.', s.traded.sessions.some(d => d.name === 'CME' && d.on), v => {
          const list = store.state.traded.sessions, has = list.find(d => d.name === 'CME');
          const sessions = has ? list.map(d => d === has ? { ...d, on: v } : d) : v ? [...list, { ...SESSION_PRESETS.find(p => p.name === 'CME')!, id: `s${Date.now().toString(36)}`, on: true }] : list;
          store.set({ traded: { ...store.state.traded, sessions } });
        }),
        check('Single prints and extremes', '', s.tpo.calls, v => store.set({ tpo: { ...store.state.tpo, calls: v } })),
        check('Naked POCs extend', 'A point of control nobody has traded through since runs on to the right.', s.traded.naked, v => store.set({ traded: { ...store.state.traded, naked: v } }))),
      check('AMT VWAP', 'The VWAP as POC, its bands as VAH and VAL, the value area shaded.', active().has(indicatorId('amtvwap')), v => setIndicator('amtvwap', v)));
  });

  // Directive 15 §3.1: the chart's appearance: candle style, presets (Monochrome hollow among them), colours of one's own, the gridlines,
  // the crosshair and a tint of the theme behind the plot.
  const look = h('button', { type: 'button', class: 'cc-btn', title: 'Chart appearance: candles, colours, grid, crosshair' }, icon('<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h8"/>'), h('span', {}, 'Chart'));
  look.dataset.id = 'look';
  look.onclick = () => menu(look, box => {
    const s = store.state, p = paletteOf(s.theme);
    const preset = (name: string, colors: CandleColors, type: ChartType): HTMLElement => h('button', { type: 'button', class: 'cc-preset', textContent: name, onclick: () => { store.set({ candleColors: colors, chartType: type, show: { ...store.state.show, candles: true } }); host.redraw(); paint(); } });
    const mono = p.text, hollow = p.bg;
    const styles = h('div', { class: 'cc-seg' }, ...CHART_TYPES.filter(c => ((c !== 'tpo' && c !== 'footprint') || freeDelayMinutes() === 0) && (c !== 'footprint' || !switchedOff('fptype'))).map(c => h('button', { type: 'button', class: s.chartType === c ? 'on' : '', textContent: ({ candles: 'Solid', outline: 'Hollow', bars: 'Bars', line: 'Line', tpo: 'TPO', footprint: 'Footprint' } as const)[c], onclick: () => { store.set({ chartType: c, show: { ...store.state.show, candles: true } }); paint(); } })));
    const colour = (label: string, dir: 'up' | 'down', parts: ('body' | 'border' | 'wick')[]): HTMLElement => {
      const cur = store.state.candleColors[dir][parts[0]!] ?? (dir === 'up' ? p.candleUp : p.candleDown);
      const input = h('input', { type: 'color', value: cur });
      input.oninput = () => { const side = { ...store.state.candleColors[dir] }; for (const part of parts) side[part] = input.value; store.set({ candleColors: { ...store.state.candleColors, [dir]: side } }); host.redraw(); };
      return h('label', { class: 'cc-field' }, h('span', {}, label), input);
    };
    const range = (label: string, value: number, max: number, set: (v: number) => void): HTMLElement => {
      const r = h('input', { type: 'range', min: '0', max: String(max), step: String(max / 30), value: String(value) });
      r.oninput = () => { set(Number(r.value)); host.redraw(); };
      return h('label', { class: 'cc-field' }, h('span', {}, label), r);
    };
    const cross = h('select', {}); for (const c of CROSS_STYLES) cross.append(h('option', { value: c, textContent: c[0]!.toUpperCase() + c.slice(1), selected: c === chartLook().cross }));
    cross.onchange = () => { setChartLook({ cross: cross.value as CrossStyle }); host.redraw(); };
    let paint = (): void => {};
    const fill = (): void => {
      box.replaceChildren(h('div', { class: 'cc-head' }, 'Chart settings'),
        h('h5', { class: 'cc-sec' }, 'Candles'), styles,
        h('div', { class: 'cc-presets' },
          preset('Theme', CANDLE_COLORS_DEFAULT, 'candles'),
          preset('Monochrome hollow', { up: { body: hollow, border: mono, wick: mono }, down: { body: mono, border: mono, wick: mono } }, 'candles'),
          preset('Classic', { up: { body: '#26a69a', border: '#26a69a', wick: '#26a69a' }, down: { body: '#ef5350', border: '#ef5350', wick: '#ef5350' } }, 'candles')),
        h('div', { class: 'cc-sub cc-grid2' },
          colour('Up body', 'up', ['body']), colour('Up border & wick', 'up', ['border', 'wick']),
          colour('Down body', 'down', ['body']), colour('Down border & wick', 'down', ['border', 'wick'])),
        h('h5', { class: 'cc-sec' }, 'Chart'),
        range('Gridlines', chartLook().grid, 1, v => setChartLook({ grid: v })),
        h('label', { class: 'cc-field' }, h('span', {}, 'Crosshair'), cross),
        range('Background tint', chartLook().tint, 0.3, v => setChartLook({ tint: v })),
        h('p', { class: 'cc-note' }, 'Colours start from the active theme; Theme puts them back.'));
    };
    paint = () => { for (const [i, b] of [...styles.children].entries()) b.classList.toggle('on', CHART_TYPES[i] === store.state.chartType); fill(); };
    box.classList.add('cc-wide');
    fill();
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

  // Sprint 4 §3: one-click workflow presets. Scalp Footprint: footprint, absorption and CVD. AMT Session TPO: TPO, AMT VWAP value bands and
  // monochrome hollow candles. Clean PA: candles, the drawing rail and key levels, nothing else. The member's own candle colours are kept
  // aside while AMT's monochrome is on and come back with the other presets.
  const presets = h('button', { type: 'button', class: 'cc-btn', title: 'Presets: switch workflow in one click' }, icon('<path d="M4 6h16M4 12h10M4 18h6"/><circle cx="18" cy="15" r="3"/>'), h('span', {}, 'Presets'));
  presets.dataset.id = 'presets';
  const MONO = { up: { border: '#d6dae2', wick: '#d6dae2' }, down: { border: '#7a808c', wick: '#7a808c' } }, KEPT = 'ryuu-cc-colours-before-amt';
  const keepColours = (): void => { try { if (localStorage.getItem(KEPT) === null) localStorage.setItem(KEPT, JSON.stringify(store.state.candleColors)); } catch { /* storage off */ } };
  const ownColours = (): Store['state']['candleColors'] | null => { try { const v = localStorage.getItem(KEPT); if (v === null) return null; localStorage.removeItem(KEPT); return readCandleColors(JSON.parse(v)); } catch { return null; } };
  const GP = [indicatorId('gp'), indicatorId('gpvol')];
  const applyPreset = (name: 'scalp' | 'amt' | 'pa'): void => {
    const s = store.state;
    let recs = host.scripts.records.filter(r => (!r.id.startsWith('ryuu-ind-') || (name !== 'pa' && r.id !== indicatorId('amtvwap'))) && !GP.includes(r.id));
    if (name === 'amt') recs = withIndicator(recs, 'amtvwap', true);
    host.scripts.setRecords(recs);
    const colours = name === 'amt' ? (keepColours(), readCandleColors(MONO)) : ownColours();
    store.set({
      show: { ...s.show, candles: true, footprint: name === 'scalp', cvd: name === 'scalp' },
      absorption: { ...s.absorption, on: name === 'scalp' },
      tpo: { ...s.tpo, on: name === 'amt' },
      keyLevels: { ...s.keyLevels, on: name === 'pa' ? true : s.keyLevels.on },
      chartType: name === 'amt' ? 'outline' : 'candles',
      ...(colours ? { candleColors: colours } : {}),
    });
    if (name === 'scalp' || name === 'amt') host.scripts.showScripts();
    host.redraw(); paintCounts();
  };
  presets.onclick = () => menu(presets, (box, close) => {
    box.append(h('div', { class: 'cc-head' }, 'Presets'));
    for (const [key, title, sub] of [['scalp', 'Scalp Footprint', 'Bid × ask footprint, absorption and CVD'], ['amt', 'AMT Session TPO', 'Session TPO, AMT VWAP value bands, monochrome hollow candles'], ['pa', 'Clean PA', 'Candles, drawing tools and key levels only']] as const) {
      const b = h('button', { type: 'button', class: 'cc-item' }, h('span', {}, title), h('small', {}, sub));
      b.onclick = () => { applyPreset(key); close(); };
      box.append(b);
    }
  });

  // 2026-12-09 (the owner): Wall St is a theme, not a button. Its chart is the Line type (white over navy, heat-pane), chosen when the theme
  // is chosen; another theme brings the candles back. The GP scripts and hidden candles of the earlier GP preset are undone once.
  if (host.scripts.records.some(r => GP.includes(r.id))) {
    host.scripts.setRecords(host.scripts.records.filter(r => !GP.includes(r.id)));
    if (!store.state.show.candles) store.set({ show: { ...store.state.show, candles: true, volume: true } });
  }
  try { localStorage.removeItem('ryuu-cc-next-preset'); } catch { /* storage off */ }
  wallStLine(store);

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
  // Sprint 4 §2.4: Log Setup beside the screenshot button.
  const logSetup = h('button', { type: 'button', class: 'cc-icon ls-btn', title: 'Log Setup: snapshot this chart with its numbers, tag it and save it to your Trade Journal' }, icon('<path d="M3 8.5h3l1.6-2.5h5.8"/><path d="M17 12v7H3V8.5"/><circle cx="10" cy="13.4" r="3"/><path d="M19 3v6M16 6h6"/>'));
  logSetup.onclick = () => { void import('./log-setup.ts').then(m => m.logSetup()); };
  const gear = h('button', { type: 'button', class: 'cc-icon', title: 'All tools: show the full terminal toolbar under this bar' }, icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'));
  gear.onclick = () => { const all = !showAllTools(); setShowAllTools(all); document.documentElement.classList.toggle('clean-chart', !all); gear.setAttribute('aria-pressed', String(all)); dispatchEvent(new Event('resize')); };
  gear.setAttribute('aria-pressed', String(showAllTools()));
  const back = h('a', { class: 'cc-back', href: '/terminal/', textContent: '← Terminal', title: 'Back to the full Ryuu Terminal' });
  // Ryuu (2026-12-15, owner): the free chart has no way into the terminal (its notice offers the membership instead).
  if (freeDelayMinutes() > 0) { back.hidden = true; back.style.display = 'none'; gear.title = 'All tools: show every chart tool under this bar'; }
  back.onclick = e => { try { if (window.opener && !window.opener.closed && window.opener.location.pathname.startsWith('/terminal')) { e.preventDefault(); window.opener.focus(); } } catch { /* another origin: follow the link */ } };

  // Directive 20 §3.2 (2026-12-08): the Hyperliquid wallet-group layers (cohort-layers.ts), from free public data; each off until chosen.
  const cohortLayers = mountCohortLayers(store, host.chart);
  // Ryuu (2026-12-15): wallet bubbles (wallets/bubbles.ts), in the same menu; their lane steps left of the liquidity bars when both are on.
  const bubbles = mountWalletBubbles(store, host.chart, { barsOn: () => cohortLayers.on('bars') });
  const cohorts = h('button', { type: 'button', class: 'cc-btn ryuu-flag-cohortchart', title: 'Cohorts: If Price Gets Here, cohort liquidity bars, Winners vs Rekt flow, positioning strip' }, icon('<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M3 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5M13 15.2c.9-.5 1.9-.7 3-.7 2.2 0 4.2 1.5 5 4.5"/>'), h('span', {}, 'Cohorts'), h('i', { class: 'cc-count' }));
  cohorts.dataset.id = 'coh';
  const paintCohorts = (): void => { const n = PARTS.filter(x => cohortLayers.on(x.key)).length + Number(bubbles.on()); cohorts.querySelector('.cc-count')!.textContent = n ? String(n) : ''; };
  cohorts.onclick = () => menu(cohorts, box => {
    box.classList.add('cc-wide');
    box.append(h('div', { class: 'cc-head' }, 'Cohorts · Hyperliquid wallet groups'),
      ...PARTS.map(x => check(x.title, x.sub, cohortLayers.on(x.key), v => { cohortLayers.set(x.key, v); paintCohorts(); })),
      (() => { const w = bubblesMenuWords(), c = check(w.title, w.sub, bubbles.on(), v => { bubbles.set(v); paintCohorts(); }); c.classList.add('ryuu-flag-wbubbles'); return c; })(),
      h('p', { class: 'cc-note' }, 'The 30 largest accounts of each group (Money Printer to Giga-Rekt, Leviathan to Shrimp), read live from the Hyperliquid public API. Describes positioning; not a signal. Not financial advice.'));
  });
  paintCohorts();
  daySession(store, host, () => store.state.theme === 'desk' && store.state.chartType === 'line' && store.state.show.candles);
  if (free) {
    for (const p of PARTS) cohortLayers.set(p.key, false);
    bubbles.set(false);
    bar.append(market, h('span', { class: 'cc-sep' }), tfs, chartType, h('span', { class: 'cc-sep' }), indicators, look, h('span', { class: 'cc-fill' }), shot);
  } else bar.append(market, h('span', { class: 'cc-sep' }), tfs, chartType, h('span', { class: 'cc-sep' }), indicators, flow, overlays, cohorts, look, h('span', { class: 'cc-fill' }), presets, layouts, logSetup, shot, gear, back);
  if (isPhone()) {
    // What a phone's first screen has room for comes first: the timeframes, the indicators, drawing; the rest is a swipe away.
    bar.classList.add('cc-phone');
    const first: HTMLElement[] = [tfs, indicators];
    if (!free || half) {
      const draw = h('button', { type: 'button', class: 'cc-btn', title: 'Drawing tools' }, icon('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'), h('span', {}, 'Draw'));
      draw.onclick = () => host.openDraw();
      first.push(draw);
    }
    bar.prepend(...first);
  }
  app.prepend(bar);

  const paintCounts = (): void => {
    const n = active().size, s = store.state;
    const o = [!heatOff(), s.liqLevels.on, s.show.bubbles, s.show.profile, s.show.book, s.show.sizes].filter(Boolean).length;
    indicators.querySelector('.cc-count')!.textContent = n ? String(n) : '';
    overlays.querySelector('.cc-count')!.textContent = o ? String(o) : '';
    const f = [s.absorption.on, s.show.footprint, s.tpo.on, active().has(indicatorId('amtvwap'))].filter(Boolean).length;
    flow.querySelector('.cc-count')!.textContent = f ? String(f) : '';
  };
  const paint = (): void => {
    paintCounts();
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
  // On a phone the rail lies over the chart, so it waits for its button (review 2026-12-21: it opened over the lower chart, half under the notice).
  if (free && !half) host.rail.remove(); else if (!isPhone()) host.openDraw();
  const missing = coinChoice().notice;
  if (missing) toast(missing.reason === 'unreadable' ? t('The coin list could not be read, so only BTC is offered.') : t('{coin} is not on the coin list, so the page is on BTC.', { coin: missing.coin }), { ms: 12_000 });
  host.fit();
}

/** The free chart's state, set at every opening: candles and volume, the free indicators kept if chosen, everything else off. */
function freeChartOnly(store: Store, host: CleanHost, allowed: readonly string[]): void {
  const keep = new Set(allowed.map(k => indicatorId(k)));
  host.scripts.setRecords(host.scripts.records.filter(r => !r.id.startsWith('ryuu-ind-') || keep.has(r.id)).map(r => keep.has(r.id) ? r : { ...r, on: false }));
  const s = store.state, off = Object.fromEntries(Object.keys(s.show).map(k => [k, false])) as unknown as Store['state']['show'];
  store.set({
    show: { ...off, candles: true, volume: true, script: true },
    tpo: { ...s.tpo, on: false }, absorption: { ...s.absorption, on: false }, liqLevels: { ...s.liqLevels, on: false },
    liquidations: { ...s.liquidations, on: false }, keyLevels: { ...s.keyLevels, on: false }, highlight: { ...s.highlight, on: false },
    traded: { ...s.traded, profiles: null, lines: [] },
  });
  setHeatOff(true);
  setSignals(false); setChartNews(false);
  document.documentElement.classList.add('clean-chart');
}

/**
 * 2026-12-09: the Wall St theme and the chart type move together. Choosing Wall St draws the price as a line (the type in use is kept);
 * leaving it for another theme brings that type back, unless another was picked meanwhile. Either can still be changed by hand afterwards.
 */
const BEFORE_WALLST = 'ryuu-cc-type-before-wallst';
function wallStLine(store: Store): void {
  let theme = store.state.theme;
  store.subscribe?.(() => {
    const s = store.state; if (s.theme === theme) return;
    const was = theme; theme = s.theme;
    if (s.theme === 'desk' && was !== 'desk') {
      try { localStorage.setItem(BEFORE_WALLST, s.chartType); } catch { /* storage off */ }
      if (s.chartType !== 'line' || !s.show.candles) store.set({ chartType: 'line', show: { ...s.show, candles: true } });
    } else if (was === 'desk' && s.theme !== 'desk' && s.chartType === 'line') {
      let back: ChartType = 'candles';
      try { const v = localStorage.getItem(BEFORE_WALLST); if (v && (CHART_TYPES as readonly string[]).includes(v) && v !== 'line') back = v as ChartType; localStorage.removeItem(BEFORE_WALLST); } catch { /* storage off */ }
      store.set({ chartType: back });
    }
  });
}

/**
 * Directive 22 §3.1: the Day Session box of the GP chart: the last price, the day's high, average (volume-weighted) and low, from the
 * chart's own candles since 00:00 UTC, floating over the top left of the plot while the GP line is on.
 */
function daySession(store: Store, host: CleanHost, on: () => boolean): void {
  const box = h('aside', { class: 'cc-gpbox', ariaLabel: 'Day session' });
  document.body.append(box);
  const fmt = (v: number): string => !Number.isFinite(v) ? '-' : v.toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 1 : v >= 1 ? 3 : 6 });
  let last = '';
  const paint = (): void => {
    const rows = store.state.candles, shown = on() && rows.length > 0;
    box.hidden = !shown;
    if (!shown) return;
    const day = Math.floor(Date.now() / 86_400_000) * 86_400_000;
    let hi = -Infinity, lo = Infinity, pv = 0, vv = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i]!; if (r[0] < day && i < rows.length - 1) break;
      hi = Math.max(hi, r[2]); lo = Math.min(lo, r[3]); const v = Number(r[5]) || 0; pv += (r[2] + r[3] + r[4]) / 3 * v; vv += v;
    }
    const lastPx = rows[rows.length - 1]![4], key = `${lastPx}|${hi}|${lo}|${pv}`;
    if (key !== last) {
      last = key;
      box.replaceChildren(h('b', {}, 'Day Session'), ...([['Last Price', lastPx], ['High', hi], ['Average', vv > 0 ? pv / vv : NaN], ['Low', lo]] as const)
        .map(([k, v]) => h('div', { class: 'gp-row' }, h('span', {}, k), h('em', {}, fmt(v)))));
    }
    const p = host.chart.plotBox();
    // Top right of the plot, under its Layouts / Draw buttons: clear of the legend and the drawing rail on the left (2026-12-09).
    box.style.left = `${Math.round(p.left + p.width - (box.offsetWidth || 170) - 12)}px`; box.style.top = `${Math.round(p.top + 44)}px`;
  };
  paint();
  store.subscribe(paint);
  addEventListener('resize', paint);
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
      h('small', {}, 'Estimated, against the largest levels in view.'));
  };
  document.body.append(box);
  paint();
  let last = '';
  store.subscribe(() => { const k = `${store.state.liqLevels.on}|${store.state.theme}`; if (k !== last) { last = k; paint(); } });
}
