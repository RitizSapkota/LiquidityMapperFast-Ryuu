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
  screenshot(): void;
  recenter(): void;
  clearDrawings(): void;
  clearIndicators(): void;
  shown(): boolean;
  tools(): ToolRow[];
  starred(): boolean;
  toggleStar(): void;
}

/** The hub's rows, in order (exported for the tests): id and label. */
export function hubRows(): { id: string; label: string; danger?: boolean }[] {
  return [
    { id: 'type', label: t('Chart type') },
    { id: 'settings', label: t('Indicators, panels and alerts') },
    { id: 'draw', label: t('Drawing tools') },
    { id: 'goto', label: t('Go to date…') },
    { id: 'shot', label: t('Screenshot') },
    { id: 'recenter', label: t('Reset chart view') },
    { id: 'clear-draw', label: t('Remove all drawings'), danger: true },
    { id: 'clear-ind', label: t('Remove all indicators'), danger: true },
  ];
}

/** The chart type button's mark for each type (a candle by default). */
const TYPE_ICON: Partial<Record<ChartType, string>> = { candles: '▥', outline: '▯', bars: '┤', line: '⟋', tpo: '▤' };

export function mountPhoneBar(host: PhoneBarHost): HTMLElement {
  const coinB = el('button', { type: 'button', class: 'pb-coin', onclick: () => host.openCoin() });
  const tfB = el('button', { type: 'button', class: 'pb-tf', onclick: () => pickTf() });
  const pen = el('button', { type: 'button', class: 'pb-btn pb-pen', ariaLabel: t('Pen'), tip: t('Pen: draw freehand on the chart; tap again to stop'), textContent: '✎', onclick: () => { host.togglePen(); sync(); } });
  const badge = el('span', { class: 'pb-badge' });
  const tools = el('button', { type: 'button', class: 'pb-btn pb-tools', ariaLabel: t('Tools'), tip: t('Tools: studies and indicators'), onclick: () => openTools(host.tools(), sync) }, el('span', { class: 'pb-ico', textContent: 'ƒx' }), badge);
  const typeB = el('button', { type: 'button', class: 'pb-btn pb-type', ariaLabel: t('Chart type'), tip: t('Chart type'), onclick: () => pickType() });
  const star = el('button', { type: 'button', class: 'pb-btn pb-star', ariaLabel: t('Watchlist'), tip: t('Add to or remove from the watchlist'), onclick: () => { host.toggleStar(); sync(); } });
  const more = el('button', { type: 'button', class: 'pb-btn', ariaLabel: t('Analysis hub'), tip: t('Analysis hub: chart type, indicators, alerts and more'), textContent: '⋯', onclick: () => hub() });
  const bar = el('div', { class: 'phone-bar', role: 'toolbar', ariaLabel: t('Chart') }, el('div', { class: 'pb-pill' }, coinB, tfB), tools, typeB, star, pen, more);
  const pickTf = (): void => {
    const s = openSheet(t('Timeframe'), body => {
      body.append(el('div', { class: 'pb-grid' }, ...host.timeframes.map(tf => el('button', { type: 'button', class: `pb-cell${tf === host.timeframe() ? ' on' : ''}`, textContent: tf, onclick: () => { host.setTimeframe(tf); s.close(); sync(); } }))));
    });
  };
  const pickType = (): void => {
    const s = openSheet(t('Chart type'), body => {
      body.append(el('div', { class: 'pb-list' }, ...CHART_TYPES.map(c => el('button', { type: 'button', class: `pb-row${c === host.chartType() ? ' on' : ''}`, textContent: chartTypeName(c), onclick: () => { host.setChartType(c); s.close(); } }))));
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
    pen.classList.toggle('on', host.penOn());
    const n = toolsOn(host.tools()), nt = n ? String(n) : ''; if (badge.textContent !== nt) badge.textContent = nt;
    const ty = TYPE_ICON[host.chartType()] ?? '▥'; if (typeB.textContent !== ty) typeB.textContent = ty;
    const st = host.starred(); star.classList.toggle('on', st); const sg = st ? '★' : '☆'; if (star.textContent !== sg) star.textContent = sg;
  };
  sync();
  setInterval(sync, 500);
  return bar;
}
