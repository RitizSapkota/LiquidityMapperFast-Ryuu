import { switchedOff } from './announce.ts';
import { t } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { openSheet } from '../sheet.ts';
import { CHART_TYPES, chartTypeName, type ChartType } from '../chart-type.ts';
import { openTools, toolsOn, type ToolRow } from './phone-tools.ts';

/**
 * Ryuu (2026-12-16, owner: "on phone I want the terminal as easy as TradingView, with every feature"): a phone's bar at the foot of the
 * map: the coin and its timeframe in one pill (tap the coin to change it, the timeframe for a list), the pen, the drawing tools and an
 * Analysis hub ("…") holding everything else in one sheet: chart type, indicators and panels, alerts, go to a date, screenshot, recentre,
 * remove all drawings or indicators, settings. Shown on the Map tab of a phone only; the page hands over what each control does.
 * 2026-12-18 (owner, a charting app's phone layout: "easy to see and use"): one full-width bar along the foot of the chart: the coin and timeframe,
 * Tools (every study and indicator in groups, guide/phone-tools.ts, with a count of those on), the chart type, a star for the watchlist,
 * the pen and the hub.
 */
export interface PhoneBarHost {
  coin(): string;
  timeframe(): string;
  timeframes: readonly string[];
  setTimeframe(tf: string): void;
  chartType(): ChartType;
  setChartType(c: ChartType): void;
  openCoin(): void;
  togglePen(): void;
  penOn(): boolean;
  openDraw(): void;
  openSettings(): void;
  goTo(): void;
  /** Ryuu (2026-12-20): the Replay sheet (a past moment bar by bar or at a speed, with practice trades). */
  replay(): void;
  screenshot(): void;
  recenter(): void;
  clearDrawings(): void;
  clearIndicators(): void;
  shown(): boolean;
  tools(): ToolRow[];
  starred(): boolean;
  toggleStar(): void;
  openDrawings(): void;
  drawArmed(): boolean;
}

/** The hub's rows, in order (exported for the tests): id and label. */
export function hubRows(): { id: string; label: string; danger?: boolean }[] {
  return [
    { id: 'type', label: t('Chart type') },
    { id: 'settings', label: t('Indicators, panels and alerts') },
    { id: 'draw', label: t('Drawing tools') },
    { id: 'goto', label: t('Go to date…') },
    ...(switchedOff('replaypro') ? [] : [{ id: 'replay', label: t('Replay…') }]),
    { id: 'shot', label: t('Screenshot') },
    { id: 'recenter', label: t('Reset chart view') },
    { id: 'clear-draw', label: t('Remove all drawings'), danger: true },
    { id: 'clear-ind', label: t('Remove all indicators'), danger: true },
  ];
}

/** The chart type button's mark for each type (a candle by default). */
const svg = (body: string, fill = 'none'): string => `<svg viewBox="0 0 24 24" width="22" height="22" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
/** The bar's icons, drawn in one stroke so they sit together (2026-12-18, owner: "make it neat and nice"). */
const ICON = {
  tools: svg('<path d="M4 19h16"/><path d="M6 16v-3M10 16v-6M14 16v-4M18 16V8"/><path d="M4 9c3-4 6 1 9-2s4-3 7-4"/>'),
  candles: svg('<path d="M8 3v3M8 16v5M16 2v4M16 14v4"/><rect x="5.5" y="6" width="5" height="10" rx="1"/><rect x="13.5" y="6" width="5" height="8" rx="1"/>'),
  bars: svg('<path d="M8 4v16M5 8h3M8 15h3M16 3v15M13 6h3M16 13h3"/>'),
  line: svg('<path d="M3 17l5-6 4 3 4-7 5 4"/>'),
  tpo: svg('<path d="M5 5h6M5 9h11M5 13h14M5 17h8M5 21h4"/>'),
  footprint: svg('<path d="M12 3v18"/><path d="M10 6H6M10 10H4M10 14H7M10 18H5M14 6h3M14 10h6M14 14h4M14 18h2" stroke-width="2.6"/>'),
  star: svg('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>'),
  starOn: svg('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>', 'currentColor'),
  draw: svg('<path d="M4 20l4.5-1L19 8.5 15.5 5 5 15.5z"/><path d="M13.5 7l3.5 3.5"/><path d="M14 20h6"/>'),
  more: svg('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>'),
};
const svgIcon = (html: string): HTMLElement => { const s = el('span', { class: 'pb-ico' }); s.innerHTML = html; return s; };
const TYPE_ICON: Partial<Record<ChartType, string>> = { candles: ICON.candles, outline: ICON.candles, bars: ICON.bars, line: ICON.line, tpo: ICON.tpo, footprint: ICON.footprint };

export function mountPhoneBar(host: PhoneBarHost): HTMLElement {
  const coinB = el('button', { type: 'button', class: 'pb-coin', onclick: () => host.openCoin() });
  const tfB = el('button', { type: 'button', class: 'pb-tf', onclick: () => pickTf() });
  const pen = el('button', { type: 'button', class: 'pb-btn pb-pen', ariaLabel: t('Drawings'), tip: t('Drawings: lines, Fibonacci, positions, ranges, the brush'), onclick: () => host.openDrawings() });
  pen.innerHTML = ICON.draw;
  const badge = el('span', { class: 'pb-badge' });
  const tools = el('button', { type: 'button', class: 'pb-btn pb-tools', ariaLabel: t('Tools'), tip: t('Tools: studies and indicators'), onclick: () => openTools(host.tools(), sync) }, svgIcon(ICON.tools), badge);
  const typeB = el('button', { type: 'button', class: 'pb-btn pb-type', ariaLabel: t('Chart type'), tip: t('Chart type'), onclick: () => pickType() });
  const star = el('button', { type: 'button', class: 'pb-btn pb-star', ariaLabel: t('Watchlist'), tip: t('Add to or remove from the watchlist'), onclick: () => { host.toggleStar(); sync(); } });
  const more = el('button', { type: 'button', class: 'pb-btn', ariaLabel: t('Analysis hub'), tip: t('Analysis hub: chart type, indicators, alerts and more'), onclick: () => hub() });
  more.innerHTML = ICON.more;
  const bar = el('div', { class: 'phone-bar', role: 'toolbar', ariaLabel: t('Chart') }, el('div', { class: 'pb-pill' }, coinB, tfB), el('div', { class: 'pb-icons' }, tools, typeB, star, pen, more));
  const pickTf = (): void => {
    const s = openSheet(t('Timeframe'), body => {
      body.append(el('div', { class: 'pb-grid' }, ...host.timeframes.map(tf => el('button', { type: 'button', class: `pb-cell${tf === host.timeframe() ? ' on' : ''}`, textContent: tf, onclick: () => { host.setTimeframe(tf); s.close(); sync(); } }))));
    });
  };
  const pickType = (): void => {
    const s = openSheet(t('Chart type'), body => {
      body.append(el('div', { class: 'pb-list' }, ...CHART_TYPES.filter(c => c !== 'footprint' || !switchedOff('fptype')).map(c => el('button', { type: 'button', class: `pb-row${c === host.chartType() ? ' on' : ''}`, textContent: chartTypeName(c), onclick: () => { host.setChartType(c); s.close(); } }))));
    });
  };
  const hub = (): void => {
    const s = openSheet(t('Analysis hub'), body => {
      body.append(el('div', { class: 'pb-list' }, ...hubRows().map(r => el('button', { type: 'button', class: `pb-row${r.danger ? ' danger' : ''}`, textContent: r.label, onclick: () => {
        s.close();
        if (r.id === 'type') pickType();
        else if (r.id === 'settings') host.openSettings();
        else if (r.id === 'draw') host.openDraw();
        else if (r.id === 'goto') host.goTo();
        else if (r.id === 'replay') host.replay();
        else if (r.id === 'shot') host.screenshot();
        else if (r.id === 'recenter') host.recenter();
        else if (r.id === 'clear-draw') host.clearDrawings();
        else if (r.id === 'clear-ind') host.clearIndicators();
      } }))), el('p', { class: 'pb-note', textContent: t('Not financial advice.') }));
    });
  };
  const sync = (): void => {
    const shown = host.shown(); setHidden(bar, !shown);
    // The page leaves room for the bar under the chart (styles.css `.pb-on`), so it covers none of it.
    document.documentElement.classList.toggle('pb-on', shown);
    // The drawing tools open as a row at the foot of a phone's map: the bar sits above them while they are out.
    const rail = document.querySelector<HTMLElement>('.draw-rail'), top = rail && rail.getClientRects().length ? rail.getBoundingClientRect().top : 0;
    // Otherwise it sits flush on the dock's tabs, whatever their height.
    const dock = document.querySelector<HTMLElement>('nav.dock'), base = dock && dock.getClientRects().length ? `${Math.round(innerHeight - dock.getBoundingClientRect().top)}px` : '';
    const lift = top > innerHeight / 2 ? `${Math.round(innerHeight - top)}px` : base;
    if (bar.style.bottom !== lift) bar.style.bottom = lift;
    const coin = `${host.coin()} ▾`; if (coinB.textContent !== coin) coinB.textContent = coin;
    const tf = `${host.timeframe()} ▾`; if (tfB.textContent !== tf) tfB.textContent = tf;
    pen.classList.toggle('on', host.penOn() || host.drawArmed());
    const n = toolsOn(host.tools()), nt = n ? String(n) : ''; if (badge.textContent !== nt) badge.textContent = nt;
    const ty = TYPE_ICON[host.chartType()] ?? ICON.candles; if (typeB.dataset.icon !== ty) { typeB.dataset.icon = ty; typeB.innerHTML = ty; }
    const st = host.starred(), sg = st ? ICON.starOn : ICON.star; star.classList.toggle('on', st); if (star.dataset.icon !== sg) { star.dataset.icon = sg; star.innerHTML = sg; }
  };
  sync();
  setInterval(sync, 500);
  return bar;
}
