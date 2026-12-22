import type { Store } from './store.ts';
import { CHART_COIN_KEYS, cleanSlot, slotPrefix } from './guide/workspace-grid.ts';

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
/**
 * 2026-12-20 (owner: "each window its own coin, timeframe, chart type and indicators"): a Chart tab opened with `&slot=<its tab id>` keeps
 * its keys under a prefix of its own (`ryuu-c2@<slot>:`); without a slot, the old shared prefix (the first Chart tab, and /chart).
 */
const SLOT = typeof location !== 'undefined' && SECOND_CHART ? cleanSlot(new URLSearchParams(location.search).get('slot')) : null;
const PREFIX = slotPrefix(SLOT);
const SHARED = new Set(['hlm-lang', 'hlm-layouts-v1', 'hlm-themes-v1', 'hlm-tour-v1', 'hlm-restore-pending', 'hlm-restore-result', 'hlm-restored-at', 'hlm-stale', 'hlm-stale-reload']);
const HEAT_OFF = 'hlm-ryuu-heat-off', SIMPLE = 'hlm-ryuu-simple', STARTED = 'hlm-ryuu-started', ALL_TOOLS = 'hlm-ryuu-all-tools';
/** Read once and kept: the heatmap asks every frame. */
let heatIsOff: boolean | null = null;

/** A key as this chart keeps it in the browser: what another window's `storage` event names (its own reads and writes are given the prefix). */
export const storedAs = (key: string): string => SECOND_CHART ? ownKey(key) : key;
function ownKey(key: string): string { return (key.startsWith('hlm-') && !SHARED.has(key)) || CHART_COIN_KEYS.includes(key) ? PREFIX + key : key; }

/** The page's own storage read without the second chart's prefix (the Desk's keys, for `syncVenues`). */
let rawGet: ((key: string) => string | null) | null = null;
/** Run before anything reads storage (boot.ts): in the second chart, its keys are its own. */
export function isolateSecondChart(): void {
  if (!SECOND_CHART || typeof Storage === 'undefined') return;
  let ls: Storage;
  try { ls = window.localStorage; } catch { return; }
  // Ryuu (2026-12-20, Tester): the coin too, so each Chart tab keeps its own after a reload (the coin list and its open times stay shared).
  const own = ownKey;
  const proto = Storage.prototype, get = proto.getItem, set = proto.setItem, remove = proto.removeItem;
  // Ryuu (2026-12-15, owner): the free chart (a visitor with no account; the server marks the page `data-access="delayed"`) keeps its
  // settings for this visit only: nothing is written to the browser, so every visit starts from the defaults. Members' pages save as usual.
  if (document.documentElement.dataset.access === 'delayed') {
    const memory = new Map<string, string>();
    proto.getItem = function (this: Storage, key: string) { return this === ls ? memory.get(String(key)) ?? null : get.call(this, key); };
    proto.setItem = function (this: Storage, key: string, value: string) { if (this === ls) memory.set(String(key), String(value)); else set.call(this, key, value); };
    proto.removeItem = function (this: Storage, key: string) { if (this === ls) memory.delete(String(key)); else remove.call(this, key); };
    document.documentElement.classList.add('chart-2');
    return;
  }
  rawGet = key => get.call(ls, key);
  whole = { get length() { return ls.length; }, key: i => ls.key(i), getItem: key => get.call(ls, key), setItem: (key, value) => set.call(ls, key, value), removeItem: key => remove.call(ls, key) };
  // Ryuu (2026-12-15, owner): Chart tabs that kept settings from older versions read only the perpetual venues. Once, those settings are
  // cleared (drawings kept), so the tab starts fresh and takes the Desk's venues (`syncVenues`). Not a slot's: slots came later (2026-12-20),
  // and one put back by a saved workspace has no mark, so its settings were cleared as it opened (review 2026-12-21).
  const RESET = PREFIX + 'ryuu-reset-2026-12-15';
  if (!SLOT && get.call(ls, RESET) === null) {
    const keep = new Set([PREFIX + 'hlm-drawings-v1', PREFIX + 'hlm-ryuu-clean-layouts']), gone: string[] = [];
    for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(PREFIX) && !keep.has(k)) gone.push(k); }
    for (const k of gone) remove.call(ls, k);
    try { set.call(ls, RESET, '1'); } catch { /* full: asked again at the next opening */ }
  }
  // A chart that has no coin of its own yet (new, or from before the coin was its own) starts on the Desk's.
  for (const k of CHART_COIN_KEYS) { const desk = get.call(ls, k); if (get.call(ls, PREFIX + k) === null && desk !== null) try { set.call(ls, PREFIX + k, desk); } catch { /* full: this visit reads the default */ } }
  proto.getItem = function (this: Storage, key: string) { return get.call(this, this === ls ? own(String(key)) : key); };
  proto.setItem = function (this: Storage, key: string, value: string) { set.call(this, this === ls ? own(String(key)) : key, value); };
  proto.removeItem = function (this: Storage, key: string) { remove.call(this, this === ls ? own(String(key)) : key); };
  document.documentElement.classList.add('chart-2');
}

/** The browser's storage by its real key names, for the backup: a Chart tab's own reads and writes are given its prefix (`isolateSecondChart`). */
export function wholeStorage(): Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'> { return whole ?? window.localStorage; }
let whole: ReturnType<typeof wholeStorage> | null = null;
function read(key: string): string | null { try { return window.localStorage.getItem(key); } catch { return null; } }
function write(key: string, value: string | null): void { try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* storage unavailable */ } }

/** The heatmap off: not hidden only, its columns are not loaded, rastered or drawn (panes/heat-pane.ts). */
export function heatOff(): boolean { return heatIsOff ??= read(HEAT_OFF) === '1'; }
export function setHeatOff(off: boolean): void { heatIsOff = off; write(HEAT_OFF, off ? '1' : null); document.documentElement.classList.toggle('heat-off', off); if (typeof dispatchEvent === 'function') dispatchEvent(new Event('ryuu-heat')); }
/** The clean chart with the terminal's full toolbar shown under its bar. */
// Ryuu (2026-12-15, owner): a Chart tab has every Desk tool, so the full toolbar is shown unless the member hid it.
export function showAllTools(): boolean { return read(ALL_TOOLS) !== '0'; }
export function setShowAllTools(on: boolean): void { write(ALL_TOOLS, on ? '1' : '0'); }
export function simpleView(): boolean { return read(SIMPLE) === '1'; }
export function setSimpleView(on: boolean): void { write(SIMPLE, on ? '1' : '0'); document.documentElement.classList.toggle('ryuu-simple', on); }

/** Before the page is built: a new visitor starts in Simple view; the second chart starts without the heatmap. */
export function applyStartingLook(): void {
  const firstVisit = read(SIMPLE) === null && read('hlm-app-v2') === null;
  if (firstVisit) write(SIMPLE, '1');
  if (SECOND_CHART && read(STARTED) === null) {
    write(HEAT_OFF, '1');
    // A slot whose settings a workspace or the account put here has been started before: its panes and layers are the member's, not to be
    // cleared as a new chart's (review 2026-12-21).
    if (SLOT && read('hlm-app-v2') !== null) write(STARTED, '1');
  }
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

/**
 * Ryuu (2026-12-15, owner): the venues switched on and Both / Spot / Perp are one choice for the terminal's tabs. The Chart tab keeps its
 * other settings apart (`isolateSecondChart`), but it reads the Desk's venues when it opens and both follow each other's changes after,
 * so the tape, the flow and the book count the same markets in every tab (a Chart tab with its own older choice had lost the spot venues).
 */
type VenueChoice = Pick<Store['state'], 'disabledVenues' | 'scope'>;
const DESK_KEY = 'hlm-app-v2', CHART_KEY = PREFIX + 'hlm-app-v2';
function venueChoice(text: string | null): VenueChoice | null {
  try {
    const v = text ? JSON.parse(text) as Partial<VenueChoice> : null;
    if (!v || !Array.isArray(v.disabledVenues) || !v.disabledVenues.every(x => typeof x === 'string')) return null;
    return { disabledVenues: v.disabledVenues, scope: v.scope === 'spot' || v.scope === 'perp' ? v.scope : 'all' };
  } catch { return null; }
}
export function syncVenues(store: Store): void {
  if (EMBEDDED && !SECOND_CHART) return;
  const fromOther = (key: string | null): boolean => SECOND_CHART ? key === DESK_KEY : key === CHART_KEY || /^ryuu-c2@[A-Za-z0-9-]{1,40}:hlm-app-v2$/.test(key ?? '');
  const apply = (c: VenueChoice | null): void => {
    if (!c) return;
    const s = store.state, same = s.scope === c.scope && s.disabledVenues.length === c.disabledVenues.length && s.disabledVenues.every(v => c.disabledVenues.includes(v));
    if (!same) store.set({ disabledVenues: [...c.disabledVenues], scope: c.scope });
  };
  // The Chart tab opens on the Desk's choice; storage reads the raw key (the second chart's own reads are prefixed).
  if (SECOND_CHART && rawGet) { try { apply(venueChoice(rawGet(DESK_KEY))); } catch { /* storage off */ } }
  addEventListener('storage', e => { if (fromOther(e.key)) apply(venueChoice(e.newValue)); });
}
