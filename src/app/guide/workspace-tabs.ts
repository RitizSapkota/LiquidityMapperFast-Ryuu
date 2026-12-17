import { el } from '../dom.ts';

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
export interface WsTab { id: string; kind: AppKind | 'terminal'; name?: string }
/** A tab's own name (double-click a tab to rename it): printable, at most 24 characters, or none. */
export const cleanName = (v: unknown): string | undefined => { const n = typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) : ''; return n || undefined; };
export interface WsState { tabs: WsTab[]; active: string; /** Directive 22 §3.3: the app tab shown on the right half beside the active one. */ split?: string }
const KEY = 'ryuu-ws-tabs-v1', TERMINAL: WsTab = { id: 'terminal', kind: 'terminal' }, MAX_TABS = 12;

/** The saved tabs, cleaned (exported for the tests): the terminal first and once, known apps only, single apps once, an active tab that exists. */
export function readWs(saved: unknown): WsState {
  const s = saved && typeof saved === 'object' ? saved as Partial<WsState> : {};
  const seen = new Set<string>(), tabs: WsTab[] = [{ ...TERMINAL }];
  const first = Array.isArray(s.tabs) ? s.tabs.find(t => t && t.id === 'terminal') : undefined, tn = cleanName(first?.name);
  if (tn) tabs[0]!.name = tn;
  for (const t of Array.isArray(s.tabs) ? s.tabs : []) {
    if (!t || typeof t.id !== 'string' || !(t.kind in APPS) || seen.has(t.id) || tabs.length >= MAX_TABS) continue;
    const info = APPS[t.kind as AppKind];
    if (!info.multi && tabs.some(x => x.kind === t.kind)) continue;
    seen.add(t.id); const name = cleanName(t.name); tabs.push(name ? { id: t.id, kind: t.kind, name } : { id: t.id, kind: t.kind });
  }
  const active = tabs.some(t => t.id === s.active) ? s.active! : 'terminal';
  const split = typeof s.split === 'string' && s.split !== active && tabs.some(t => t.id === s.split && t.kind !== 'terminal') ? s.split : undefined;
  return split ? { tabs, active, split } : { tabs, active };
}
/** Add (or, for a single app already open, find) a tab of `kind`; returns the state and the tab to show (exported for the tests). */
export function addTab(s: WsState, kind: AppKind, id: string): { state: WsState; tab: string } {
  const info = APPS[kind], have = info.multi ? undefined : s.tabs.find(t => t.kind === kind);
  if (have) return { state: { ...s, active: have.id }, tab: have.id };
  if (s.tabs.length >= MAX_TABS) return { state: s, tab: s.active };
  return { state: { tabs: [...s.tabs, { id, kind }], active: id }, tab: id };
}
/** Close a tab (never the terminal); the one to its left is shown when it was the active one (exported for the tests). */
export function closeTab(s: WsState, id: string): WsState {
  const at = s.tabs.findIndex(t => t.id === id);
  if (at <= 0) return s;
  const tabs = s.tabs.filter(t => t.id !== id);
  return { tabs, active: s.active === id ? tabs[at - 1]!.id : s.active };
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
function save(): void { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage off */ } changed?.(); }
/** Sprint 4 §3: the saved workspace (workspace-sync.ts) reads the open tabs, hears when they change, and puts back the account's copy. */
export const wsNow = (): WsState | null => state;
export function onWsChange(listener: () => void): void { changed = listener; }
export function restoreWs(saved: unknown): void {
  const next = readWs(saved);
  if (!bar || !state) { try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ } return; }
  for (const [id, v] of views) if (id !== 'terminal' && !next.tabs.some(t => t.id === id)) { v.querySelectorAll('iframe').forEach(f => frames.delete(f)); v.remove(); views.delete(id); }
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage off */ }
  show();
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
      url.searchParams.set('embed', '1');
      const f = el('iframe', { className: 'ws-frame', src: url.pathname + url.search, title: info.name });
      f.setAttribute('allow', 'clipboard-write; fullscreen');
      f.addEventListener('load', () => tellFrame(f));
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

function show(): void {
  if (!state || !list) return;
  const active = state.tabs.find(t => t.id === state!.active) ?? state.tabs[0]!;
  if (state.split && (state.split === active.id || !state.tabs.some(t => t.id === state!.split))) state = { tabs: state.tabs, active: state.active };
  const right = state.split ? state.tabs.find(t => t.id === state!.split) : undefined;
  for (const t of state.tabs) if (t.kind !== 'terminal') {
    const on = t.id === active.id || t.id === right?.id, v = on ? viewOf(t) : views.get(t.id);
    if (v) { v.hidden = !on; v.classList.toggle('ws-left', !!right && t.id === active.id); v.classList.toggle('ws-right', !!right && t.id === right.id); }
  }
  const desk = DESK_SCREEN[active.kind] ? active : right && DESK_SCREEN[right.kind] ? right : undefined;
  if (desk) { const v = views.get(desk.id); if (v) void import('./desk.ts').then(m => m.openScreen(DESK_SCREEN[desk.kind]!, v)); }
  document.documentElement.classList.toggle('ws-app', active.kind !== 'terminal' && !right);
  document.documentElement.classList.toggle('ws-split', !!right);
  document.documentElement.classList.toggle('ws-split-term', !!right && active.kind === 'terminal');
  splitBtn?.setAttribute('aria-pressed', String(!!right));
  list.replaceChildren(...state.tabs.map(t => {
    const b = el('button', { type: 'button', class: `ws-tab${t.id === active.id ? ' on' : ''}`, role: 'tab', ariaSelected: String(t.id === active.id), onclick: () => activate(t.id) },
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
  save();
  dispatchEvent(new Event('resize'));
}
let dragging: string | null = null;
let splitBtn: HTMLButtonElement | null = null;
/** Move tab `id` to where tab `to` stands (exported for the tests through `reorder`). */
export function reorder(s: WsState, id: string, to: string): WsState {
  const from = s.tabs.findIndex(t => t.id === id), at = s.tabs.findIndex(t => t.id === to);
  if (from < 0 || at < 0 || from === at) return s;
  const tabs = [...s.tabs], [moved] = tabs.splice(from, 1); tabs.splice(at, 0, moved!);
  return { ...s, tabs };
}
function moveTab(id: string, to: string): void { if (state) { state = reorder(state, id, to); show(); } }
/** The page a tab opens in a window of its own: chromeless (`popout=1`), the coin and theme following the window it came from. */
export function popOutUrl(kind: AppKind | 'terminal'): string {
  const path = kind === 'terminal' ? '/terminal/' : kind === 'chart' ? '/terminal/?chart=2' : DESK_SCREEN[kind] ? '/screener' : kind === 'news' ? '/terminal/' : APPS[kind].path!;
  const url = new URL(path, location.origin); url.searchParams.set('popout', '1');
  return url.pathname + url.search;
}
function popOut(t: WsTab): void {
  const w = open(popOutUrl(t.kind), `ryuu-${t.id}`, 'popup,width=1400,height=860');
  if (w && t.kind !== 'terminal') close(t.id);
}
/** Split view: the active tab on the left half and `id` (an app tab) on the right; none to go back to one. */
export function splitWith(id: string | null): void {
  if (!state) return;
  const other = id ?? state.tabs.find(t => t.kind !== 'terminal' && t.id !== state!.active)?.id;
  state = id === null || !other ? { tabs: state.tabs, active: state.active } : { ...state, split: other };
  show();
}
/** Rename a tab in place: Enter or leaving the box keeps the name, Escape keeps the old one, an empty box goes back to the usual name. */
function rename(t: WsTab, b: HTMLElement): void {
  const label = b.querySelector('.ws-name'); if (!label || b.querySelector('input')) return;
  const box = el('input', { type: 'text', class: 'ws-rename', value: t.name ?? '', placeholder: t.kind === 'terminal' ? 'Ryuu Desk' : APPS[t.kind].name, maxLength: 24, ariaLabel: 'Tab name' }) as HTMLInputElement;
  let done = false;
  const end = (keep: boolean): void => { if (done) return; done = true; if (keep) { const n = cleanName(box.value); if (n) t.name = n; else delete t.name; } show(); };
  box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
  box.addEventListener('blur', () => end(true));
  box.addEventListener('click', e => e.stopPropagation());
  label.replaceWith(box); box.focus(); box.select();
}
function placeViews(): void {
  if (!bar) return;
  const top = Math.round(bar.getBoundingClientRect().bottom);
  document.documentElement.style.setProperty('--ws-top', `${top}px`);
}
/** Show the terminal's own tab (the screener's GO opens a market there). */
export function showTerminal(): void { activate('terminal'); }
function activate(id: string): void { if (state && state.active !== id) { state = { ...state, active: id }; show(); } }
function close(id: string): void {
  if (!state) return;
  const v = views.get(id);
  if (v) { v.querySelectorAll('iframe').forEach(f => frames.delete(f)); v.remove(); views.delete(id); }
  const tab = state.tabs.find(t => t.id === id);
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
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* none */ }
  state = readWs(saved);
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
  splitBtn = el('button', { type: 'button', class: 'ws-split-btn', textContent: '◫', title: 'Split view: the active tab on the left, another app tab on the right', ariaLabel: 'Split view', onclick: () => splitWith(state?.split ? null : '') } as Partial<HTMLButtonElement>);
  // 2026-12-09 (the owner): the way back to the member area from any tab.
  const member = el('a', { class: 'ws-member', href: '/members', textContent: '← Member area', title: 'Back to your member area' });
  bar = el('nav', { class: 'ws-tabs', ariaLabel: 'Ryuu Terminal workspace' }, list, plus, splitBtn, member);
  document.body.append(pop);
  app.prepend(bar);
  document.documentElement.classList.add('ws-on');
  new ResizeObserver(placeViews).observe(bar);
  addEventListener('resize', placeViews);
  // The frames follow the theme as it changes.
  new MutationObserver(tellFrames).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-palette', 'data-frame', 'data-theme'] });
  show();
}
