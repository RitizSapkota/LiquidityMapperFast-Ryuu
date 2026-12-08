import type { Store } from './store.ts';

/**
 * Ryuu Capital (2026-12-05): three small switches around the chart.
 *
 * - A second chart, independent of the first: the same page opened with `?chart=2`. Everything it keeps in this browser (settings, drawings,
 *   panes, recordings of its choices) is kept under keys of its own, so a coin, timeframe, drawing or layer chosen in one chart never moves the
 *   other. What is shared on purpose: the language, saved layouts, one's own themes, the tour and the backup's bookkeeping. It starts clean:
 *   candles and volume, no heatmap, nothing beside the map.
 * - The heatmap on or off: off leaves a plain candle chart to draw on, with every layer still at hand.
 * - Simple view: the bar keeps what a beginner needs (market, time, chart layers, help, themes); Pro brings back alerts, panels and the
 *   heatmap's settings. New visitors start in Simple.
 */
export const SECOND_CHART = typeof location !== 'undefined' && new URLSearchParams(location.search).get('chart') === '2';
/** Directive 15 §2.1: this page is a tab inside the terminal (a frame of workspace-tabs.ts): no tab bar of its own, no way back out. */
export const EMBEDDED = typeof window !== 'undefined' && window.top !== window.self && new URLSearchParams(location.search).get('embed') === '1';
const PREFIX = 'ryuu-c2:';
const SHARED = new Set(['hlm-lang', 'hlm-layouts-v1', 'hlm-themes-v1', 'hlm-tour-v1', 'hlm-restore-pending', 'hlm-restore-result', 'hlm-restored-at', 'hlm-stale', 'hlm-stale-reload']);
const HEAT_OFF = 'hlm-ryuu-heat-off', SIMPLE = 'hlm-ryuu-simple', STARTED = 'hlm-ryuu-started', ALL_TOOLS = 'hlm-ryuu-all-tools';
/** Read once and kept: the heatmap asks every frame. */
let heatIsOff: boolean | null = null;

/** Run before anything reads storage (boot.ts): in the second chart, its keys are its own. */
export function isolateSecondChart(): void {
  if (!SECOND_CHART || typeof Storage === 'undefined') return;
  let ls: Storage;
  try { ls = window.localStorage; } catch { return; }
  const own = (key: string): string => key.startsWith('hlm-') && !SHARED.has(key) ? PREFIX + key : key;
  const proto = Storage.prototype, get = proto.getItem, set = proto.setItem, remove = proto.removeItem;
  proto.getItem = function (this: Storage, key: string) { return get.call(this, this === ls ? own(String(key)) : key); };
  proto.setItem = function (this: Storage, key: string, value: string) { set.call(this, this === ls ? own(String(key)) : key, value); };
  proto.removeItem = function (this: Storage, key: string) { remove.call(this, this === ls ? own(String(key)) : key); };
  document.documentElement.classList.add('chart-2');
}

function read(key: string): string | null { try { return window.localStorage.getItem(key); } catch { return null; } }
function write(key: string, value: string | null): void { try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* storage unavailable */ } }

/** The heatmap off: not hidden only, its columns are not loaded, rastered or drawn (panes/heat-pane.ts). */
export function heatOff(): boolean { return heatIsOff ??= read(HEAT_OFF) === '1'; }
export function setHeatOff(off: boolean): void { heatIsOff = off; write(HEAT_OFF, off ? '1' : null); document.documentElement.classList.toggle('heat-off', off); if (typeof dispatchEvent === 'function') dispatchEvent(new Event('ryuu-heat')); }
/** The clean chart with the terminal's full toolbar shown under its bar. */
export function showAllTools(): boolean { return read(ALL_TOOLS) === '1'; }
export function setShowAllTools(on: boolean): void { write(ALL_TOOLS, on ? '1' : null); }
export function simpleView(): boolean { return read(SIMPLE) === '1'; }
export function setSimpleView(on: boolean): void { write(SIMPLE, on ? '1' : '0'); document.documentElement.classList.toggle('ryuu-simple', on); }

/** Before the page is built: a new visitor starts in Simple view; the second chart starts without the heatmap. */
export function applyStartingLook(): void {
  const firstVisit = read(SIMPLE) === null && read('hlm-app-v2') === null;
  if (firstVisit) write(SIMPLE, '1');
  if (SECOND_CHART && read(STARTED) === null) write(HEAT_OFF, '1');
  document.documentElement.classList.toggle('ryuu-simple', simpleView());
  document.documentElement.classList.toggle('heat-off', heatOff());
}

/** Once the store is made: the second chart's first opening is a clean chart. */
export function cleanSecondChart(store: Store, defaultShow: Store['state']['show']): void {
  if (!SECOND_CHART || read(STARTED) !== null) return;
  write(STARTED, '1');
  const off = Object.fromEntries(Object.keys(defaultShow).map(k => [k, false])) as unknown as Store['state']['show'];
  store.set({ show: { ...off, candles: true, volume: true, script: true } });
}

/** Open the clean chart in a tab of its own (or bring it forward); from the clean chart, the terminal. */
export function openOtherChart(): void {
  if (!SECOND_CHART && document.documentElement.classList.contains('ws-on')) { void import('./guide/workspace-tabs.ts').then(m => m.openApp('chart')); return; }
  const url = new URL(location.href);
  if (SECOND_CHART) url.searchParams.delete('chart'); else url.searchParams.set('chart', '2');
  const w = window.open(url.toString(), SECOND_CHART ? 'ryuu-chart-1' : 'ryuu-chart-2');
  w?.focus();
}
