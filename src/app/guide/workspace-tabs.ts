import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { switchedOff } from './announce.ts';
import { toast } from '../toast.ts';
import { RESTORED_KEY, WS_VIEW_KEY } from '../backup.ts';
import { KEPT_KEY, addKept, packKept, putSlot, readKept, slotValues, unpackKept, type Kept, type KeptWhy } from './workspace-keep.ts';
import { arrangePanes, cellRects, isLayout, placeInPane, slotPrefix, readNamed, saveNamed, packCharts, chartsOf, dropNamed, cleanWsName, staleSlotKeys, fitLayout, MAX_NAMED, PRESET_KEYS, GRID_LAYOUTS, DESK_LAYOUTS, type GridLayout, type NamedWs, type ChartSettings } from './workspace-grid.ts';

/**
 * Ryuu Capital (directive 15 §2.1, 2026-12-08): the terminal's own tab bar. The Clean Chart, the Screener and the intelligence apps (Money
 * Flow, ETF Flows, Whales, Wallet Cohorts, Market Heatmap, Asset Compare, Returns) open as tabs inside the terminal, never as a browser tab
 * or a floating window. The terminal is the first tab and cannot be closed; `+` adds a chart or an app; the others close with ×. A tab keeps
 * its state while another is shown (a page in a frame is kept, hidden, not reloaded), and the open tabs come back with the page.
 *
 * The frames take the terminal's theme as it changes: every colour, the corner radius and the frame's type (`ryuu-theme` messages; the
 * site's pages read them in embed mode, site.js; a clean chart in a frame switches to the same theme, main.ts). English, like Ryuu's other
 * panels under guide/.
 */

export type AppKind = 'chart' | 'screener' | 'movers' | 'events' | 'news' | 'calendar' | 'flows' | 'etf' | 'whales' | 'cohorts' | 'heatmap' | 'compare' | 'returns';
export interface AppInfo { name: string; about: string; path?: string; multi?: boolean; flag?: string }
export const APPS: Readonly<Record<AppKind, AppInfo>> = {
  chart: { name: 'Chart', about: 'A candle chart of its own: coin, timeframe, indicators, drawings', path: '/terminal/?chart=2', multi: true },
  screener: { name: 'Screener', about: 'Find markets by your rules (Hyperliquid, Binance, Bybit)' },
  movers: { name: 'Movers', about: 'Top gainers and losers, most traded, most one-sided funding' },
  events: { name: 'Calendar', about: 'The times that move crypto, with a countdown' },
  news: { name: 'News', about: 'Live crypto and macro headlines, full screen' },
  calendar: { name: 'Economic Calendar', about: 'Fed decisions, CPI and jobs reports in your time zone, with past figures', path: '/calendar' },
  flows: { name: 'Money Flow', about: 'Live taker flow between stablecoins and coins', path: '/flows', flag: 'flows' },
  etf: { name: 'ETF Flows', about: 'US spot BTC, ETH, SOL ETF flows', path: '/etf', flag: 'etf' },
  whales: { name: 'Whales', about: 'The largest live trades and liquidations', path: '/whales' },
  cohorts: { name: 'Wallet Cohorts', about: 'How the biggest Hyperliquid traders are positioned', path: '/cohorts', flag: 'cohorts' },
  heatmap: { name: 'Market Heatmap', about: 'Markets sized by volume, coloured by change', path: '/heatmap' },
  compare: { name: 'Asset Compare', about: 'Overlay coins on one scale', path: '/compare' },
  returns: { name: 'Returns', about: 'Monthly and yearly returns', path: '/returns' },
};
export const APP_ORDER: readonly AppKind[] = ['chart', 'screener', 'movers', 'events', 'news', 'calendar', 'flows', 'etf', 'whales', 'cohorts', 'heatmap', 'compare', 'returns'];

/**
 * Ryuu (2026-12-17, owner: "only keep the yellow section as the tab"): the desk's three screens are tabs of their own in the one bar, each
 * closed with × and added back with +; they share the desk's one screen (desk.ts), moved into the tab shown.
 */
export const DESK_SCREEN: Partial<Record<AppKind | 'terminal', 'MON' | 'MOV' | 'CAL'>> = { screener: 'MON', movers: 'MOV', events: 'CAL' };
const deskKind = (w: 'MON' | 'MOV' | 'CAL'): AppKind => w === 'MOV' ? 'movers' : w === 'CAL' ? 'events' : 'screener';
/** `own`: a Chart tab that keeps its settings under a slot of its own (its id); without it, the old shared chart keys (workspace-grid.ts). */
export interface WsTab { id: string; kind: AppKind | 'terminal'; name?: string; own?: true }
/** A tab's own name (double-click a tab to rename it): printable, at most 24 characters, or none. */
export const cleanName = (v: unknown): string | undefined => { const n = typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) : ''; return n || undefined; };
/**
 * `grid` (2026-12-20): the tabs on the screen at once, in the cells of a layout (workspace-grid.ts); the active tab is the focused cell.
 * `split` is the older two-up view (directive 22 §3.3), read as a side-by-side layout.
 */
export interface WsState { tabs: WsTab[]; active: string; grid?: { layout: GridLayout; panes: string[] }; split?: string }
const KEY = 'ryuu-ws-tabs-v1', TERMINAL: WsTab = { id: 'terminal', kind: 'terminal' }, MAX_TABS = 12;
/** The most a saved list is read with: two windows' tabs together can pass MAX_TABS, and cutting them there would close tabs unasked. */
const READ_TABS = MAX_TABS * 2;

/** The saved tabs, cleaned (exported for the tests): the terminal first and once, known apps only, single apps once, an active tab that exists. */
export function readWs(saved: unknown): WsState {
  const s = saved && typeof saved === 'object' ? saved as Partial<WsState> : {};
  const seen = new Set<string>(), tabs: WsTab[] = [{ ...TERMINAL }];
  const first = Array.isArray(s.tabs) ? s.tabs.find(t => t && t.id === 'terminal') : undefined, tn = cleanName(first?.name);
  if (tn) tabs[0]!.name = tn;
  for (const t of Array.isArray(s.tabs) ? s.tabs : []) {
    if (!t || typeof t.id !== 'string' || !(t.kind in APPS) || seen.has(t.id) || tabs.length >= READ_TABS) continue;
    const info = APPS[t.kind as AppKind];
    if (!info.multi && tabs.some(x => x.kind === t.kind)) continue;
    seen.add(t.id); const name = cleanName(t.name), tab: WsTab = name ? { id: t.id, kind: t.kind, name } : { id: t.id, kind: t.kind };
    // One Chart tab at most on the old shared keys (the first that has no slot); any other gets its own, so no two charts fight.
    if (t.kind === 'chart' && (t.own === true || tabs.some(x => x.kind === 'chart' && !x.own))) tab.own = true;
    tabs.push(tab);
  }
  const active = tabs.some(t => t.id === s.active) ? s.active! : 'terminal';
  const g = s.grid && typeof s.grid === 'object' ? s.grid : null;
  const split = typeof s.split === 'string' && s.split !== active && tabs.some(t => t.id === s.split && t.kind !== 'terminal') ? s.split : undefined;
  const layout: GridLayout | null = g && isLayout(g.layout) ? g.layout : split ? '2v' : null;
  if (!layout || layout === '1') return { tabs, active };
  const panes = g && Array.isArray(g.panes) ? g.panes.filter((x): x is string => typeof x === 'string') : [active, split!];
  const r = arrangePanes(layout, panes, tabs.map(t => t.id), active);
  if (r.layout === '1') return { tabs, active: r.panes[0] ?? active };
  return { tabs, active: r.panes.includes(active) ? active : r.panes[0]!, grid: r };
}
/** Add (or, for a single app already open, find) a tab of `kind`; returns the state and the tab to show (exported for the tests). */
export function addTab(s: WsState, kind: AppKind, id: string): { state: WsState; tab: string } {
  const info = APPS[kind], have = info.multi ? undefined : s.tabs.find(t => t.kind === kind);
  if (have) return { state: { ...s, active: have.id }, tab: have.id };
  if (s.tabs.length >= MAX_TABS) return { state: s, tab: s.active };
  const tab: WsTab = { id, kind };
  if (kind === 'chart' && s.tabs.some(t => t.kind === 'chart' && !t.own)) tab.own = true;
  const grid = s.grid ? { layout: s.grid.layout, panes: placeInPane(s.grid.panes, s.active, id) } : undefined;
  return { state: grid ? { tabs: [...s.tabs, tab], active: id, grid } : { tabs: [...s.tabs, tab], active: id }, tab: id };
}
/** Close a tab (never the terminal); the one to its left is shown when it was the active one (exported for the tests). */
export function closeTab(s: WsState, id: string): WsState {
  const at = s.tabs.findIndex(t => t.id === id);
  if (at <= 0) return s;
  const tabs = s.tabs.filter(t => t.id !== id), active = s.active === id ? tabs[at - 1]!.id : s.active;
  return readWs({ tabs, active, grid: s.grid ? { layout: s.grid.layout, panes: s.grid.panes.filter(p => p !== id) } : undefined });
}
/**
 * Two windows of the terminal share one tab list (review 2026-12-21: each wrote its whole list over the other's). `base` is the list this
 * window last read or wrote, `mine` what it shows now, `theirs` what is saved now. A tab either window opened stays, a tab either closed
 * goes (one missing from `theirs` that `base` had was closed there, and does not come back from here), and a name or an order changed here
 * is kept, else theirs. The tab on the screen and the layout are this window's own.
 */
export function mergeWs(base: WsState, mine: WsState, theirs: WsState): WsState {
  const was = new Map(base.tabs.map(t => [t.id, t])), now = new Map(theirs.tabs.map(t => [t.id, t])), here = new Set(mine.tabs.map(t => t.id));
  const kept = mine.tabs.filter(t => now.has(t.id) || !was.has(t.id)).map((t): WsTab => {
    const o = now.get(t.id), b = was.get(t.id);
    return o ? { ...o, name: b && t.name === b.name ? o.name : t.name } : t;
  });
  const opened = theirs.tabs.filter(t => !here.has(t.id) && !was.has(t.id));
  const order = (tabs: readonly WsTab[], among: ReadonlySet<string>): string => tabs.filter(t => among.has(t.id)).map(t => t.id).join('|');
  const both = new Set(mine.tabs.filter(t => was.has(t.id)).map(t => t.id));
  let tabs = [...kept, ...opened];
  if (order(mine.tabs, both) === order(base.tabs, both)) {
    const by = new Map(tabs.map(t => [t.id, t]));
    tabs = [...theirs.tabs.map(t => by.get(t.id)).filter((t): t is WsTab => !!t), ...tabs.filter(t => !now.has(t.id))];
  }
  return readWs({ tabs, active: mine.active, grid: mine.grid });
}
/** A tab's label: numbered (`2) Clean Chart`), charts after the first counted (`Clean Chart 2`) (exported for the tests). */
export function tabLabel(s: WsState, tab: WsTab): string {
  const n = s.tabs.indexOf(tab) + 1;
  if (tab.name) return `${n}) ${tab.name}`;
  if (tab.kind === 'terminal') return `${n}) Ryuu Desk`;
  const same = s.tabs.filter(t => t.kind === tab.kind), k = same.indexOf(tab);
  return `${n}) ${APPS[tab.kind].name}${same.length > 1 && k > 0 ? ` ${k + 1}` : ''}`;
}

// ---- the bar --------------------------------------------------------------------------------------------------------------------------------

let state: WsState | null = null, bar: HTMLElement | null = null, list: HTMLElement | null = null;
const views = new Map<string, HTMLElement>();
const frames = new Set<HTMLIFrameElement>();

/** Whether the tab bar is on this page (the terminal on a desktop; not in a frame, not the stand-alone clean chart, not on a phone). */
export const tabsOn = (): boolean => !!bar && !document.documentElement.dataset.layout?.startsWith('phone');

let changed: (() => void) | null = null;
/** 2026-12-20 (owner): a visitor's (the free chart's) tabs and layout are for this visit only; every visit starts from the default. */
const visitor = (): boolean => document.documentElement.dataset.access === 'delayed';
function store(key: string, value: unknown): void { if (!visitor()) try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage off */ } }
/** What this window last read from storage or wrote there: the list the next merge is made from (`mergeWs`), and its text. */
let base: WsState = readWs(null), baseText: string | null = null;
/** Set when another window restores a backup: this one is about to reload and must write nothing over it. */
let frozen = false;
/** When a workspace was last opened (or a copy put back) in any window: the other windows' charts then load afresh. */
let openedAt = 0;
const copyOf = (s: WsState): WsState => ({ ...s, tabs: s.tabs.map(t => ({ ...t })) });
function parsed(text: string | null): unknown { try { return JSON.parse(text ?? 'null'); } catch { return null; } }
function save(): void {
  if (state && !visitor() && !frozen) {
    const text = JSON.stringify(openedAt ? { ...state, opened: openedAt } : state);
    // Not written (the browser is full): the last read stays the base, or the next look would take this window's new tab for one closed elsewhere.
    if (text === baseText || rawSet(KEY, text)) { baseText = text; base = copyOf(state); }
    // The tab and layout this window shows, for its own reload: the saved list carries the last window's.
    try { sessionStorage.setItem(WS_VIEW_KEY, JSON.stringify({ active: state.active, grid: state.grid })); } catch { /* storage off */ }
  }
  changed?.();
}
/** Take in what another window did to the tabs since this one last read or wrote them (at its `storage` event, and before every change here is saved). */
function takeOthers(): void {
  if (!state || visitor() || frozen) return;
  const text = rawGet(KEY);
  // Nothing saved: a first visit, or a restore under way; never read as every tab closed.
  if (text === null || text === baseText) return;
  const saved = parsed(text), theirs = readWs(saved), next = mergeWs(base, state, theirs), at = Number((saved as { opened?: unknown } | null)?.opened) || 0;
  const reopened = at > openedAt, before = new Map(state.tabs.map(t => [t.id, t]));
  openedAt = Math.max(openedAt, at);
  for (const t of next.tabs) if (t.own && before.has(t.id) && !before.get(t.id)!.own) {
    // Both windows opened a first Chart tab on the shared keys: this one's becomes a chart of its own, with what it has.
    try { if (!Object.keys(slotValues(localStorage, t.id)).length) putSlot(localStorage, t.id, slotValues(localStorage, '')); } catch { /* storage off */ }
    dropView(t.id);
  }
  for (const [id, t] of before) if (id !== 'terminal' && (!next.tabs.some(x => x.id === id) || (reopened && t.kind === 'chart'))) dropView(id);
  if ([...before.values()].some(t => DESK_SCREEN[t.kind]) && !next.tabs.some(t => DESK_SCREEN[t.kind])) void import('./desk.ts').then(m => m.dropScreen());
  state = next; base = copyOf(theirs); baseText = text;
}
/** Sprint 4 §3: the saved workspace (workspace-sync.ts) reads the open tabs, hears when they change, and puts back the account's copy. */
export const wsNow = (): WsState | null => state;
export function onWsChange(listener: () => void): void { changed = listener; }
export function restoreWs(saved: unknown): void {
  const next = readWs(saved);
  if (!bar || !state) { store(KEY, next); return; }
  takeOthers();
  // The account's tabs in place of these: a Chart tab that would go is kept as a copy first, in case it was only ever here.
  if (state.tabs.some(t => t.kind === 'chart' && !next.tabs.some(x => x.id === t.id))) keepOpen('account');
  for (const [id, v] of views) if (id !== 'terminal' && !next.tabs.some(t => t.id === id)) { v.querySelectorAll('iframe').forEach(f => frames.delete(f)); v.remove(); views.delete(id); }
  state = next;
  show();
}

// ---- named workspaces (2026-12-20) -------------------------------------------------------------------------------------------------------------

const NAMED_KEY = 'ryuu-ws-named-v1';
let named: NamedWs<WsState>[] = [];
/** The member's named workspaces (workspace-sync.ts saves them to the account with the open tabs). */
export const namedNow = (): NamedWs<WsState>[] => readSaved();
/** The list as saved now: another window may have saved or deleted one since (review 2026-12-21), so every change starts from it. */
function readSaved(): NamedWs<WsState>[] {
  if (visitor()) return named;
  const text = rawGet(NAMED_KEY);
  // Nothing saved where something was: storage off or cleared; what is held here stands.
  return text === null ? named : named = readNamed(parsed(text), readWs);
}
function storeNamed(next: NamedWs<WsState>[]): void { named = next; if (!frozen) store(NAMED_KEY, named); }
/** The account's list in place of this browser's; one saved here after `since` (the last time the two were the same) is kept with it. */
export function restoreNamed(saved: unknown, since = Infinity): void {
  const own = readSaved().filter(w => w.at > since), account = Array.isArray(saved) ? saved : [];
  storeNamed(readNamed([...own, ...account], readWs));
}

// ---- what was open before (workspace-keep.ts) ---------------------------------------------------------------------------------------------------

/** Copies this browser had no room to keep: for this visit only. */
let unsaved: Kept<WsState>[] = [];
export const keptNow = (): Kept<WsState>[] => visitor() ? [] : [...unsaved, ...readKept(parsed(rawGet(KEPT_KEY)), readWs)].sort((a, b) => b.at - a.at);
function storeKept(list: readonly Kept<WsState>[]): boolean { try { localStorage.setItem(KEPT_KEY, JSON.stringify(list)); return true; } catch { return false; } }
/**
 * Keep a copy of the open tabs, their layout and all their charts keep, before they are replaced; `also`, the slots about to be written over.
 * The copy's id, or null where there is nothing to lose (the Desk alone and no chart's settings to write over) or nothing is kept (a visitor).
 */
function keepOpen(why: KeptWhy, name?: string, also: readonly string[] = []): string | null {
  if (!state || visitor() || frozen) return null;
  const charts: Kept['charts'] = {};
  try { for (const slot of new Set([...state.tabs.filter(t => t.kind === 'chart').map(slotOf), ...also])) { const v = slotValues(localStorage, slot); if (Object.keys(v).length) charts[slot] = v; } } catch { /* storage off */ }
  if (state.tabs.length < 2 && !Object.keys(charts).length) return null;
  const at = Date.now(), item: Kept<WsState> = { id: `${at.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at, why, ...(name ? { name } : {}), ws: copyOf(state), charts };
  let list = addKept(readKept(parsed(rawGet(KEPT_KEY)), readWs), item);
  // Too full for them all: the oldest go first; with room for not even this one, it is held for this visit.
  while (!storeKept(list)) { if (list.length > 1) list = list.slice(0, -1); else { unsaved = [item, ...unsaved].slice(0, 1); break; } }
  return item.id;
}
/** Take every tab's page away, so nothing still running in one writes over what is put back. */
function dropCharts(): void { for (const id of [...views.keys()]) if (id !== 'terminal') dropView(id); }
/** Put a kept copy back as it was: its tabs, layout, and each chart's settings, drawings and alerts. What is open now is kept as a copy first. */
export function putBack(id: string): boolean {
  const k = keptNow().find(x => x.id === id);
  if (!k || !state) return false;
  takeOthers();
  dropCharts();
  keepOpen('back', undefined, Object.keys(k.charts));
  // Its own room in storage is given up first: a nearly full browser has none for both.
  unsaved = unsaved.filter(x => x.id !== id);
  storeKept(readKept(parsed(rawGet(KEPT_KEY)), readWs).filter(x => x.id !== id));
  try { for (const [slot, v] of Object.entries(k.charts)) putSlot(localStorage, slot, v); }
  catch { unsaved = [k, ...unsaved]; show(); toast(t('This browser did not let the page keep it.')); return false; }
  state = readWs(k.ws); openedAt = Date.now();
  pruneSlots();
  show();
  return true;
}
/** Say what happened, with the way back. */
function offerUndo(text: string, id: string | null): void {
  if (!id) return;
  toast(unsaved.some(k => k.id === id) ? `${text} ${t('This browser has no room to keep a copy: Undo works until this page is closed.')}` : text, { action: { label: t('Undo'), run: () => void putBack(id) }, ms: 15_000 });
}
/** The newest copy packed, for the account (workspace-sync.ts), and the account's put with this browser's. */
export async function keptPacked(): Promise<string | null> { const k = keptNow()[0]; return k ? packKept(k) : null; }
export async function restoreKept(z: unknown): Promise<void> {
  const [k] = readKept([await unpackKept(z)], readWs);
  if (!k || visitor() || frozen || keptNow().some(x => x.id === k.id)) return;
  storeKept(addKept(readKept(parsed(rawGet(KEPT_KEY)), readWs), k));
}
function rawGet(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function rawSet(key: string, value: string): boolean { try { localStorage.setItem(key, value); return true; } catch { return false; } }
const slotOf = (tab: WsTab): string => tab.own ? tab.id : '';
/** Save the open tabs, the layout and each chart's settings and indicators under `name` (replacing one of the same name). */
export async function saveWorkspace(name: string): Promise<'saved' | 'name' | 'full' | 'many'> {
  if (!state || !cleanWsName(name)) return 'name';
  const key = cleanWsName(name)!.toLowerCase();
  readSaved();
  if (named.length >= MAX_NAMED && !named.some(x => x.name.toLowerCase() === key)) return 'many';
  const charts: ChartSettings = {}, ws = state;
  for (const tab of ws.tabs) if (tab.kind === 'chart') {
    const pre = slotPrefix(slotOf(tab) || null), keep: ChartSettings[string] = {};
    for (const k of PRESET_KEYS) { const v = rawGet(pre + k); if (v !== null) keep[k] = v; }
    charts[slotOf(tab)] = keep;
  }
  // Packed (several times smaller), or as they are where the browser cannot pack.
  const z = await packCharts(charts);
  const next = saveNamed(readSaved(), z ? { name, at: Date.now(), ws, z } : { name, at: Date.now(), ws, charts });
  if (!next) return 'full';
  storeNamed(next); changed?.();
  return 'saved';
}
/**
 * Open a named workspace: its charts' settings go back under their slots, then its tabs and layout (chart frames load afresh). What was open
 * is kept as a copy first, and Undo is offered.
 */
export async function loadWorkspace(name: string): Promise<void> {
  const w = readSaved().find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!w || !state) return;
  const charts = await chartsOf(w);
  if (!state) return;
  takeOthers();
  dropCharts();
  const kept = keepOpen('open', w.name, Object.keys(charts));
  if (!visitor()) for (const [slot, keys] of Object.entries(charts)) for (const [k, v] of Object.entries(keys)) if (typeof v === 'string') rawSet(slotPrefix(slot || null) + k, v);
  // A browser whose shared chart was never opened would clear these as left from an older version (ryuu-extras.ts `isolateSecondChart`).
  if (!visitor() && charts['']) rawSet(slotPrefix(null) + 'ryuu-reset-2026-12-15', '1');
  state = readWs(w.ws); openedAt = Date.now();
  pruneSlots();
  show();
  offerUndo(t('Opened "{name}". The tabs open before are kept.', { name: w.name }), kept);
}
/**
 * Charts moved to windows of their own: their slots stay in use. Kept in the browser for a week (Tester, 2026-12-20: kept for the visit only,
 * a window opened on an earlier visit lost its settings at the next "Back to the default"), so a window still open keeps them.
 */
const POPPED_KEY = 'ryuu-ws-popped', POPPED_MS = 7 * 86_400_000;
const popped = new Set<string>();
function readPopped(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(POPPED_KEY) ?? '{}') as Record<string, number>, now = Date.now();
    for (const [id, at] of Object.entries(saved)) if (typeof at === 'number' && now - at < POPPED_MS) popped.add(id);
  } catch { /* none */ }
}
function notePopped(id: string): void {
  popped.add(id);
  try { const saved = JSON.parse(localStorage.getItem(POPPED_KEY) ?? '{}') as Record<string, number>, now = Date.now(), keep: Record<string, number> = {}; for (const [k, at] of Object.entries(saved)) if (typeof at === 'number' && now - at < POPPED_MS) keep[k] = at; keep[id] = now; localStorage.setItem(POPPED_KEY, JSON.stringify(keep)); } catch { /* storage off */ }
}
/** Remove the settings of Chart tabs no longer open (their copies live on in the saved workspaces). */
function pruneSlots(): void {
  // Not for a visitor: the slots in this browser may be a member's (a signed-out member on the free chart), and a visitor's own Chart tabs
  // are new each visit, their frames writing nothing (ryuu-extras.ts keeps a visitor's chart settings in memory), and closing one takes its keys.
  if (!state || visitor()) return;
  readPopped();
  const inUse = new Set([...popped, ...state.tabs.filter(t => t.own).map(t => t.id)]);
  try { const keys: string[] = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k) keys.push(k); } staleSlotKeys(keys, inUse).forEach(k => localStorage.removeItem(k)); } catch { /* storage off */ }
}
export function deleteWorkspace(name: string): void { storeNamed(dropNamed(readSaved(), name)); changed?.(); }
/** Back to the default: the Desk alone. The Chart tabs, with their settings and drawings, are kept as a copy, and Undo is offered. */
export function defaultWorkspace(): void {
  if (!state) return;
  takeOthers();
  dropCharts();
  const kept = state.tabs.length > 1 ? keepOpen('default') : null;
  state = readWs(null);
  pruneSlots();
  show();
  offerUndo(t('Back to the default. The tabs open before are kept.'), kept);
}

/** The theme as the frames need it: every custom property the terminal's theme sets, its corner radius, frame and palette name. */
export function themeMessage(): { type: 'ryuu-theme'; vars: Record<string, string>; palette: string; frame: string; dark: boolean } {
  const root = document.documentElement, vars: Record<string, string> = {};
  for (let i = 0; i < root.style.length; i++) { const k = root.style.item(i); if (k.startsWith('--')) vars[k] = root.style.getPropertyValue(k).trim(); }
  const cs = getComputedStyle(root);
  for (const k of ['--radius', '--field', '--strip', '--row-on']) vars[k] = cs.getPropertyValue(k).trim();
  return { type: 'ryuu-theme', vars, palette: root.dataset.palette ?? '', frame: root.dataset.frame ?? '', dark: root.dataset.theme !== 'light' };
}
function tellFrame(f: HTMLIFrameElement): void { try { f.contentWindow?.postMessage(themeMessage(), location.origin); } catch { /* gone */ } }
let telling = 0;
function tellFrames(): void { if (!telling) telling = requestAnimationFrame(() => { telling = 0; frames.forEach(tellFrame); }); }

function viewOf(tab: WsTab): HTMLElement {
  let v = views.get(tab.id);
  if (v) return v;
  v = el('section', { class: `ws-view ws-${tab.kind}`, hidden: true });
  v.dataset.tab = tab.id;
  if (tab.kind !== 'terminal') {
    const info = APPS[tab.kind];
    if (info.path) {
      const url = new URL(info.path, location.origin);
      if (tab.kind === 'chart' && tab.own) url.searchParams.set('slot', tab.id);
      url.searchParams.set('embed', '1');
      const f = el('iframe', { className: 'ws-frame', src: url.pathname + url.search, title: info.name });
      f.setAttribute('allow', 'clipboard-write; fullscreen');
      f.addEventListener('load', () => {
        tellFrame(f);
        // A press inside the frame focuses its cell (Tester, 2026-12-20: the top page's blur fires only when the focus leaves it, so moving
        // from one chart cell to another did not move the outline). The frames are this site's own pages; added again at each load.
        try { f.contentWindow?.addEventListener('pointerdown', () => focusCell(tab.id), true); } catch { /* not reachable */ }
      });
      frames.add(f);
      v.append(f);
    } else if (DESK_SCREEN[tab.kind]) {
      const w = DESK_SCREEN[tab.kind]!;
      void import('./desk.ts').then(m => m.openScreen(w, v));
    } else if (tab.kind === 'news') {
      void import('./news.ts').then(m => m.mountNewsIn(v));
    }
  }
  if (tab.kind !== 'terminal') document.body.append(v);
  views.set(tab.id, v);
  return v;
}

function dropView(id: string): void {
  const v = views.get(id);
  if (v) { v.querySelectorAll('iframe').forEach(f => frames.delete(f)); v.remove(); views.delete(id); }
}
/** The area under the tab bar, and the tab shown in each cell of the layout (one cell without a layout). */
function cells(): { id: string; left: number; top: number; width: number; height: number }[] {
  if (!state) return [];
  const top = Math.round(bar?.getBoundingClientRect().bottom ?? 30), w = innerWidth, h = Math.max(0, innerHeight - top);
  const phone = (document.documentElement.dataset.layout ?? '').startsWith('phone');
  // A phone shows the Desk alone (no tab bar): no other tab's frame is made, so none loads hidden in the background (Tester, 2026-12-20).
  if (phone) return [{ id: 'terminal', left: 0, top, width: w, height: h }];
  const g = state.grid, layout = g ? fitLayout(g.layout, w, phone) : '1';
  if (!g || layout === '1') return [{ id: state.active, left: 0, top, width: w, height: h }];
  // Drawn with fewer cells than chosen (a narrow screen): the focused tab stays on it.
  const panes = layout === g.layout ? g.panes : [...new Set([...g.panes.slice(0, 2), state.active])].slice(-2);
  return cellRects(layout, w, h).map((r, i) => ({ id: panes[i]!, ...r, top: r.top + top }));
}
/** In a layout, put the focus (the outline, where a clicked tab goes) on the cell of tab `id`, when it is on the screen. */
function focusCell(id: string | undefined): void { if (id && state?.grid && state.active !== id && state.grid.panes.includes(id)) { state = { ...state, active: id }; show(); } }
/** The tabs on the screen at the last `show`, in cell order. */
let drawnCells = '';
function show(keep = true): void {
  if (!state || !list) return;
  if (keep) takeOthers();
  if (state.grid || state.split) state = readWs(state);
  const active = state.tabs.find(t => t.id === state!.active) ?? state.tabs[0]!;
  const shown = cells(), on = new Set(shown.map(c => c.id)), multi = shown.length > 1;
  drawnCells = shown.map(c => c.id).join(',');
  for (const t of state.tabs) if (t.kind !== 'terminal') {
    const v = on.has(t.id) ? viewOf(t) : views.get(t.id);
    if (!v) continue;
    v.hidden = !on.has(t.id);
    const c = shown.find(x => x.id === t.id);
    v.classList.toggle('ws-cell', multi && !!c);
    v.classList.toggle('ws-focus', multi && t.id === active.id);
    if (multi && c) Object.assign(v.style, { left: `${c.left}px`, top: `${c.top}px`, width: `${c.width}px`, height: `${c.height}px`, right: 'auto', bottom: 'auto' });
    else for (const k of ['left', 'top', 'width', 'height', 'right', 'bottom'] as const) v.style[k] = '';
  }
  const deskCell = multi ? shown.find(c => c.id === 'terminal') : undefined;
  const desk = [active, ...shown.map(c => state!.tabs.find(t => t.id === c.id))].find(t => t && DESK_SCREEN[t.kind]);
  if (desk) { const v = views.get(desk.id); if (v) void import('./desk.ts').then(m => m.openScreen(DESK_SCREEN[desk.kind]!, v)); }
  const root = document.documentElement;
  root.classList.toggle('ws-app', !on.has('terminal'));
  root.classList.toggle('ws-split', multi);
  root.classList.toggle('ws-split-term', !!deskCell);
  root.style.setProperty('--ws-desk-w', deskCell ? `${deskCell.width}px` : '');
  root.classList.toggle('ws-desk-focus', !!deskCell && active.id === 'terminal');
  layoutBtn?.setAttribute('aria-pressed', String(multi));
  list.replaceChildren(...state.tabs.map(t => {
    const b = el('button', { type: 'button', class: `ws-tab${t.id === active.id ? ' on' : ''}${multi && on.has(t.id) ? ' shown' : ''}`, role: 'tab', ariaSelected: String(t.id === active.id), onclick: () => activate(t.id) },
      el('span', { class: 'ws-name', textContent: tabLabel(state!, t).replace(/^\d+\) /, '') }));
    b.dataset.kind = t.kind;
    if (t.kind !== 'terminal') b.append(el('i', { class: 'ws-x', textContent: '×', ariaLabel: `Close ${APPS[t.kind].name}`, onclick: (e: MouseEvent) => { e.stopPropagation(); close(t.id); } }));
    b.addEventListener('auxclick', e => { if (e.button === 1 && t.kind !== 'terminal') close(t.id); });
    b.title = 'Double-click to rename · drag to reorder · drag out of the window to pop it out';
    b.addEventListener('dblclick', e => { e.preventDefault(); rename(t, b); });
    // Directive 22 §3.3: pop the tab out to a window of its own (a second monitor), and drag tabs to reorder them or out to pop them out.
    b.append(el('i', { class: 'ws-out', textContent: '↗', title: `Pop out ${tabLabel(state!, t).replace(/^\d+\) /, '')} to a new window`, ariaLabel: 'Pop out', onclick: (e: MouseEvent) => { e.stopPropagation(); popOut(t); } }));
    b.draggable = true;
    b.addEventListener('dragstart', e => { dragging = t.id; e.dataTransfer?.setData('text/plain', t.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; });
    b.addEventListener('dragover', e => { if (dragging && dragging !== t.id) { e.preventDefault(); b.classList.add('ws-drop'); } });
    b.addEventListener('dragleave', () => b.classList.remove('ws-drop'));
    b.addEventListener('drop', e => { e.preventDefault(); b.classList.remove('ws-drop'); if (dragging) moveTab(dragging, t.id); dragging = null; });
    b.addEventListener('dragend', e => {
      const outside = e.screenX < screenX || e.screenX > screenX + outerWidth || e.screenY < screenY || e.screenY > screenY + outerHeight;
      if (dragging === t.id && outside && (e.screenX || e.screenY)) popOut(t);
      dragging = null;
    });
    return b;
  }));
  placeViews();
  // Drawn after another window's change: nothing of this one's to save (saved back, the two would answer each other for ever).
  if (keep) save();
  dispatchEvent(new Event('resize'));
}
let dragging: string | null = null;
let layoutBtn: HTMLButtonElement | null = null;
/** Move tab `id` to where tab `to` stands (exported for the tests through `reorder`). */
export function reorder(s: WsState, id: string, to: string): WsState {
  const from = s.tabs.findIndex(t => t.id === id), at = s.tabs.findIndex(t => t.id === to);
  if (from < 0 || at < 0 || from === at) return s;
  const tabs = [...s.tabs], [moved] = tabs.splice(from, 1); tabs.splice(at, 0, moved!);
  return { ...s, tabs };
}
function moveTab(id: string, to: string): void { if (state) { state = reorder(state, id, to); show(); } }
/** The page a tab opens in a window of its own: chromeless (`popout=1`), the coin and theme following the window it came from. */
export function popOutUrl(kind: AppKind | 'terminal', slot?: string): string {
  const path = kind === 'terminal' ? '/terminal/' : kind === 'chart' ? '/terminal/?chart=2' : DESK_SCREEN[kind] ? '/screener' : kind === 'news' ? '/terminal/' : APPS[kind].path!;
  const url = new URL(path, location.origin);
  if (kind === 'chart' && slot) url.searchParams.set('slot', slot);   // the chart keeps its own coin, timeframe and indicators in its window
  url.searchParams.set('popout', '1');
  return url.pathname + url.search;
}
function popOut(t: WsTab): void {
  const w = open(popOutUrl(t.kind, t.own ? t.id : undefined), `ryuu-${t.id}`, 'popup,width=1400,height=860');
  if (w && t.own) notePopped(t.id);
  if (w && t.kind !== 'terminal') close(t.id, true);
}
/** Split view: the active tab on the left half and `id` (an app tab, or the next one with '') on the right; null to go back to one. */
export function splitWith(id: string | null): void {
  if (!state) return;
  const other = id || state.tabs.find(t => t.kind !== 'terminal' && t.id !== state!.active)?.id;
  setLayout(id === null || !other ? '1' : '2v', other ? [state.active, other] : undefined);
}
/** Show the open tabs in `layout` (2026-12-20): the focused tab keeps its cell, the others fill in tab order unless `panes` says. */
export function setLayout(layout: GridLayout, panes?: string[]): void {
  if (!state) return;
  state = readWs({ tabs: state.tabs, active: state.active, grid: layout === '1' ? undefined : { layout, panes: panes ?? state.grid?.panes ?? [state.active] } });
  show();
}
export const layoutNow = (): GridLayout => state?.grid?.layout ?? '1';
/** Pick a layout from the menu: cells the open tabs cannot fill get new Chart tabs (each with its own coin and timeframe). */
export function pickLayout(layout: GridLayout): void {
  if (!state) return;
  const usable = state.tabs.filter(t => DESK_LAYOUTS.includes(layout) || t.kind !== 'terminal').length;
  let need = GRID_LAYOUTS[layout].length - usable;
  while (need-- > 0 && state.tabs.length < MAX_TABS) {
    const id = `chart-${Date.now().toString(36)}${need}`, r = addTab({ tabs: state.tabs, active: state.active }, 'chart', id);
    state = { ...r.state, active: state.active };
  }
  setLayout(layout, state.grid?.panes);
}
export const isVisitor = (): boolean => visitor();
/** Rename a tab in place: Enter or leaving the box keeps the name, Escape keeps the old one, an empty box goes back to the usual name. */
function rename(t: WsTab, b: HTMLElement): void {
  const label = b.querySelector('.ws-name'); if (!label || b.querySelector('input')) return;
  const box = el('input', { type: 'text', class: 'ws-rename', value: t.name ?? '', placeholder: t.kind === 'terminal' ? 'Ryuu Desk' : APPS[t.kind].name, maxLength: 24, ariaLabel: 'Tab name' }) as HTMLInputElement;
  let done = false;
  const end = (keep: boolean): void => { if (done) return; done = true; const cur = state?.tabs.find(x => x.id === t.id); if (keep && cur) { const n = cleanName(box.value); if (n) cur.name = n; else delete cur.name; } show(); };
  box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
  box.addEventListener('blur', () => end(true));
  box.addEventListener('click', e => e.stopPropagation());
  label.replaceWith(box); box.focus(); box.select();
}
function placeViews(): void {
  if (!bar) return;
  const top = Math.round(bar.getBoundingClientRect().bottom);
  document.documentElement.style.setProperty('--ws-top', `${top}px`);
  if (state?.grid) for (const c of cells()) {
    const v = views.get(c.id);
    if (v && !v.hidden) Object.assign(v.style, { left: `${c.left}px`, top: `${c.top}px`, width: `${c.width}px`, height: `${c.height}px` });
    if (c.id === 'terminal') document.documentElement.style.setProperty('--ws-desk-w', `${c.width}px`);
  }
}
/** Show the terminal's own tab (the screener's GO opens a market there). */
export function showTerminal(): void { activate('terminal'); }
/** Show tab `id`: in a layout, a tab on the screen takes the focus and any other takes the focused cell's place. */
function activate(id: string): void {
  if (!state || state.active === id) return;
  const g = state.grid;
  // The Desk in a layout that cannot show it (two stacked, four): beside the chart that had the focus, side by side (Tester, 2026-12-20).
  if (g && id === 'terminal' && !DESK_LAYOUTS.includes(g.layout)) { state = readWs({ tabs: state.tabs, active: id, grid: { layout: '2v', panes: ['terminal', state.active] } }); show(); return; }
  state = g && !g.panes.includes(id) ? readWs({ tabs: state.tabs, active: id, grid: { layout: g.layout, panes: placeInPane(g.panes, state.active, id) } }) : { ...state, active: id };
  show();
}
/** Close a tab. A Chart tab with a slot of its own takes its settings with it (kept on, `keep`, when it moved to a window of its own). */
function close(id: string, keep = false): void {
  if (!state) return;
  dropView(id);
  const tab = state.tabs.find(t => t.id === id);
  if (tab?.own && !keep) {
    const pre = slotPrefix(id), gone: string[] = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(pre)) gone.push(k); } gone.forEach(k => localStorage.removeItem(k)); } catch { /* storage off */ }
  }
  state = closeTab(state, id);
  if (tab && DESK_SCREEN[tab.kind] && !state.tabs.some(t => DESK_SCREEN[t.kind])) void import('./desk.ts').then(m => m.dropScreen());
  show();
}

/** Open `kind` in a tab of the terminal (the stand-alone way where there is no tab bar: the page itself, or the floating screen). */
export function openApp(kind: AppKind, screen?: 'MON' | 'MOV' | 'CAL'): void {
  if (!tabsOn() || !state) {
    if (DESK_SCREEN[kind]) { void import('./desk.ts').then(m => m.openScreen(screen ?? DESK_SCREEN[kind]!)); return; }
    if (kind === 'news') { void import('./news.ts').then(m => m.toggleNews(true)); return; }
    location.href = kind === 'chart' ? '/chart' : APPS[kind].path!;
    return;
  }
  if (kind === 'screener' && screen) kind = deskKind(screen);
  const r = addTab(state, kind, `${kind}-${Date.now().toString(36)}`);
  state = r.state;
  show();
}

/** Put the tab bar on the terminal (main.ts), once, above the toolbar. */
export function mountWorkspaceTabs(app: HTMLElement): void {
  if (bar) return;
  if (!visitor()) {
    baseText = rawGet(KEY);
    const saved = parsed(baseText) as (Partial<WsState> & { opened?: unknown }) | null;
    state = readWs(saved); base = copyOf(state); openedAt = Number(saved?.opened) || 0;
    // A reload of this window (another coin) opens on the tab and layout it had, not on the last window's.
    let view: Partial<WsState> | null = null;
    try { view = parsed(sessionStorage.getItem(WS_VIEW_KEY)) as Partial<WsState> | null; } catch { /* storage off */ }
    if (view && state.tabs.some(x => x.id === view.active)) state = readWs({ tabs: state.tabs, active: view.active, grid: view.grid });
    named = readNamed(parsed(rawGet(NAMED_KEY)), readWs);
    // Another window of the terminal changed the tabs or the saved workspaces.
    addEventListener('storage', e => {
      if (e.key === RESTORED_KEY) { frozen = true; return; }
      if (e.key === KEY && e.newValue !== null) { takeOthers(); show(false); }
      if (e.key === NAMED_KEY || e.key === KEPT_KEY) dispatchEvent(new Event('ryuu-ws-saved'));
    });
  } else state = readWs(null);
  list = el('div', { class: 'ws-list', role: 'tablist', ariaLabel: 'Workspace tabs' });
  const plus = el('button', { type: 'button', class: 'ws-plus', textContent: '+', tip: 'Open a chart or an app in a new tab', ariaHasPopup: 'menu' } as Partial<HTMLButtonElement> & { tip: string });
  const pop = el('div', { class: 'ws-pop', role: 'menu', hidden: true });
  pop.append(...APP_ORDER.map(k => {
    const b = el('button', { type: 'button', class: 'ws-pick', role: 'menuitem', onclick: () => { pop.hidden = true; openApp(k); } }, el('b', { textContent: APPS[k].name }), el('span', { textContent: APPS[k].about }));
    if (APPS[k].flag) b.classList.add(`rm-flag-${APPS[k].flag}`);
    return b;
  }));
  plus.onclick = () => {
    pop.hidden = !pop.hidden;
    if (!pop.hidden) { const r = plus.getBoundingClientRect(); pop.style.left = `${Math.round(Math.min(r.left, innerWidth - 300))}px`; pop.style.top = `${Math.round(r.bottom + 2)}px`; }
  };
  addEventListener('mousedown', e => { if (!pop.hidden && !pop.contains(e.target as Node) && e.target !== plus) pop.hidden = true; });
  addEventListener('keydown', e => { if (e.key === 'Escape') pop.hidden = true; });
  // 2026-12-09 (the owner): no Auto-Build button; Wall St is chosen in the theme menu like any other theme.
  // 2026-12-20 (owner): the split button became Layouts and workspaces: up to four tabs on the screen, and named workspaces (Office: Workspaces).
  layoutBtn = el('button', { type: 'button', class: 'ws-split-btn', textContent: '◫', ariaHasPopup: 'menu', onclick: () => {
    if (switchedOff('workspaces')) { splitWith(state?.grid ? null : ''); return; }
    void import('./workspace-menu.ts').then(m => m.toggleWorkspaceMenu(layoutBtn!));
  } } as Partial<HTMLButtonElement>);
  layoutBtn.title = t('Layouts and workspaces');
  layoutBtn.setAttribute('aria-label', t('Layouts and workspaces'));
  // 2026-12-09 (the owner): the way back to the member area from any tab.
  const member = el('a', { class: 'ws-member', href: '/members', textContent: '← Member area', title: 'Back to your member area' });
  bar = el('nav', { class: 'ws-tabs', ariaLabel: 'Ryuu Terminal workspace' }, list, plus, layoutBtn, member);
  document.body.append(pop);
  app.prepend(bar);
  document.documentElement.classList.add('ws-on');
  // 2026-12-20: in a layout, a click inside a cell focuses it (a frame takes the page's focus; the Desk and the desk screens take the click).
  addEventListener('blur', () => setTimeout(() => { const f = document.activeElement; if (f instanceof HTMLIFrameElement) focusCell((f.closest('.ws-view') as HTMLElement | null)?.dataset.tab); }, 0));
  addEventListener('mousedown', e => {
    const target = e.target as Element | null, view = target?.closest?.('.ws-view') as HTMLElement | null;
    if (view) focusCell(view.dataset.tab); else if (target && app.contains(target) && !bar!.contains(target)) focusCell('terminal');
  }, true);
  new ResizeObserver(placeViews).observe(bar);
  // A width that crosses NARROW_PX, or the phone layout, changes which tabs are on the screen: drawn again then, else only moved.
  addEventListener('resize', () => { if (cells().map(c => c.id).join(',') !== drawnCells) show(); else placeViews(); });
  // The frames follow the theme as it changes.
  new MutationObserver(tellFrames).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-palette', 'data-frame', 'data-theme'] });
  show();
}
