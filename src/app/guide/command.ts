import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import type { AppKind } from './workspace-tabs.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';

/**
 * Ryuu Capital (2026-12-06): the RYUU> command bar. "/" or Ctrl/Cmd+K opens it over the terminal; a word takes you somewhere. A coin's
 * symbol opens it (BTC, ETH, SOL…), and CHART, NEWS, FLOW, AI, ALERTS, MEMBER, DESK, a timeframe (1m to 1d) and HELP do what they say.
 * Directive 12 §2.1 (2026-12-07): a coin and a function, desk style: `BTC GP` (price graph), `HYPE OB` (its order book), `SOL FLOW` (its flow
 * history); and the product screens SCR, WHAL, HEAT, CMP, RET open in a new tab. Enter is <GO>; Esc clears the line, and closes it when empty.
 */

interface Command { word: string; hint: string; run: (store: Store) => void }

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
/** Directive 15 §2.1: apps open as tabs inside the terminal (workspace-tabs.ts), never as a browser tab. */
const tab = (kind: AppKind, screen?: 'MON' | 'MOV' | 'CAL') => (): void => { void import('./workspace-tabs.ts').then(m => m.openApp(kind, screen)); };
/** What a coin can be followed by (`BTC GP`), and what each does after the coin is open. */
export const COIN_FUNCTIONS: readonly { fn: string; hint: string }[] = [
  { fn: 'GP', hint: 'price graph' }, { fn: 'HEAT', hint: 'liquidity heatmap' }, { fn: 'OB', hint: 'order book' }, { fn: 'FLOW', hint: 'flow history' },
];
const COMMANDS: readonly Command[] = [
  { word: 'CHART', hint: 'Open a clean chart tab', run: tab('chart') },
  { word: 'TERMINAL', hint: 'Back to the full terminal', run: () => { location.href = '/terminal/'; } },
  { word: 'MON', hint: 'Market monitor: every perp, price, change, volume, open interest, funding', run: tab('screener', 'MON') },
  { word: 'MOV', hint: 'Top movers: gainers, losers, most traded, funding extremes', run: tab('screener', 'MOV') },
  { word: 'CAL', hint: 'Crypto calendar: funding times, options and futures expiries, CME weekend gap', run: tab('screener', 'CAL') },
  { word: 'NEWS', hint: 'Show the live news panel', run: () => { void import('./news.ts').then(m => m.toggleNews(true)); } },
  { word: 'FLOW', hint: 'Show Flow history (liquidations, OI change, orders by size)', run: s => s.set({ show: { ...s.state.show, sizes: true } }) },
  { word: 'AI', hint: 'Ask Astraeus, the AI analyst', run: s => { void import('./ai.ts').then(m => m.toggleAsk(s, true)); } },
  { word: 'WALLS', hint: 'Order book statistics: imbalance, nearest walls, placed vs pulled', run: () => { (document.querySelector('.walls-btn') as HTMLButtonElement | null)?.click(); } },
  { word: 'ALERTS', hint: 'Open Astraeus Alerts', run: () => { (document.querySelector('.al-btn') as HTMLButtonElement | null)?.click(); } },
  { word: 'DESK', hint: 'Switch to the Wall St theme', run: s => s.set({ theme: 'desk', themePicked: true }) },
  { word: 'WALLST', hint: 'Auto-Build: Wall St desk: theme, GP chart beside the market matrix, top trades', run: s => { s.set({ theme: 'desk', themePicked: true }); void import('./workspace-tabs.ts').then(m => m.autoBuildWallSt()); } },
  { word: 'SPLIT', hint: 'Split view on or off: the active tab beside another app tab', run: () => { void import('./workspace-tabs.ts').then(m => m.splitWith(document.documentElement.classList.contains('ws-split') ? null : '')); } },
  { word: 'LINK', hint: 'Link or unlink this browser\'s Ryuu windows (theme and coin follow across monitors)', run: () => { void import('./cross-window.ts').then(m => { m.setLinked(!m.linked()); }); } },
  { word: 'PRIVACY', hint: 'Streamer mode on or off: hides the account links and tracked wallets while you record', run: () => { togglePrivacy(); } },
  { word: 'SCR', hint: 'Confluence screener', run: tab('screener', 'MON') },
  { word: 'ETF', hint: 'US spot ETF flows', run: tab('etf') },
  { word: 'COH', hint: 'Wallet cohorts: how the biggest Hyperliquid traders are positioned', run: tab('cohorts') },
  { word: 'MFLOW', hint: 'Money flow between stablecoins and coins', run: tab('flows') },
  { word: 'WHAL', hint: 'Whale tracker: the largest live trades', run: tab('whales') },
  { word: 'HEAT', hint: 'Market heatmap', run: tab('heatmap') },
  { word: 'CMP', hint: 'Compare assets', run: tab('compare') },
  { word: 'RET', hint: 'Returns by month and year', run: tab('returns') },
  { word: 'MEMBER', hint: 'Go to the member area', run: () => { location.href = '/members'; } },
  { word: 'HELP', hint: 'List the commands', run: () => {} },
];

/** What a typed line means: a command, a timeframe, a coin, or nothing (exported for the tests). */
export function parseCommand(line: string, coins: readonly string[]): { kind: 'command'; word: string } | { kind: 'timeframe'; tf: string } | { kind: 'coin'; coin: string; fn?: string } | null {
  const words = line.trim().replace(/^RYUU>\s*/i, '').replace(/\s*<?GO>?$/i, '').split(/\s+/), w = words[0] ?? '';
  if (!w) return null;
  const up = w.toUpperCase();
  const second = (words[1] ?? '').toUpperCase();
  if (second) {
    const coin = up.replace(/[-/]?(USDT|USDC|USD|PERP)$/, '');
    const fn = COIN_FUNCTIONS.find(f => f.fn === second || (second === 'BOOK' && f.fn === 'OB') || (second === 'CHART' && f.fn === 'GP'))?.fn;
    return coins.includes(coin) && fn ? { kind: 'coin', coin, fn } : null;
  }
  if (COMMANDS.some(c => c.word === up)) return { kind: 'command', word: up };
  if (up === 'ASK' || up === 'ASTRAEUS') return { kind: 'command', word: 'AI' };
  if (up === 'HOME' || up === 'DASHBOARD') return { kind: 'command', word: 'MEMBER' };
  const alias: Record<string, string> = { 'WALL ST': 'WALLST', BLOOMBERG: 'WALLST', AUTOBUILD: 'WALLST', STREAMER: 'PRIVACY', STREAM: 'PRIVACY', COHORT: 'COH', COHORTS: 'COH', MONITOR: 'MON', MOVERS: 'MOV', ECO: 'CAL', CALENDAR: 'CAL', EXP: 'CAL', ALRT: 'ALERTS', SCREENER: 'SCR', WHALES: 'WHAL', WHALE: 'WHAL', HEATMAP: 'HEAT', COMPARE: 'CMP', RETURNS: 'RET', OBS: 'WALLS', WALL: 'WALLS' };
  if (alias[up]) return { kind: 'command', word: alias[up] };
  const tf = TIMEFRAMES.find(t => t === w.toLowerCase());
  if (tf) return { kind: 'timeframe', tf };
  const coin = up.replace(/[-/]?(USDT|USDC|USD|PERP)$/, '');
  if (coins.includes(coin)) return { kind: 'coin', coin };
  return null;
}

let box: HTMLElement | null = null;

export function openCommand(store: Store): void {
  if (box) { box.hidden = false; box.querySelector('input')!.focus(); return; }
  let coins: string[] = [];
  void loadCatalogue().then(c => { coins = c.coins.map(x => x.coin); }).catch(() => {});

  const input = el('input', { type: 'text', class: 'rc-input', spellcheck: false, autocomplete: 'off', ariaLabel: 'Command', placeholder: 'BTC GP, HYPE OB, BTC FLOW, NEWS, SCR, CAL, WHAL, HEAT, CMP, RET, HELP…' });
  const list = el('div', { class: 'rc-list', role: 'listbox' });
  const msg = el('div', { class: 'rc-msg' });
  box = el('div', { class: 'rc-wrap', role: 'dialog', ariaLabel: 'RYUU command bar' },
    el('div', { class: 'rc-bar' }, el('span', { class: 'rc-prompt', textContent: 'RYUU>' }), input, el('button', { type: 'button', class: 'rc-go', textContent: '<GO>', onclick: () => run() }), el('kbd', { textContent: 'Esc' })), list, msg);
  document.body.append(box);

  const close = (): void => { box!.hidden = true; input.value = ''; msg.textContent = ''; paint(); };
  const row = (word: string, hint: string, go: () => void): HTMLElement => el('button', { type: 'button', class: 'rc-row', onclick: go }, el('b', { textContent: word }), el('span', { textContent: hint }));
  const paint = (): void => {
    const q = input.value.trim().toUpperCase(), [first = '', rest] = q.split(/\s+/);
    const rows = rest === undefined ? COMMANDS.filter(c => !q || c.word.startsWith(q)).map(c => row(c.word, c.hint, () => { input.value = c.word; run(); })) : [];
    // A coin offers its functions as soon as it is typed (BTC → BTC GP, BTC OB, BTC FLOW), and a second word narrows them.
    const exact = coins.includes(first), coinHits = exact ? [first] : first.length >= 2 && rest === undefined ? coins.filter(c => c.startsWith(first)).slice(0, 4) : [];
    for (const c of coinHits) {
      if (rest === undefined) rows.push(row(c, c === currentCoin().coin ? 'Open now' : `Open the ${c} chart`, () => { input.value = c; run(); }));
      if (exact) rows.push(...COIN_FUNCTIONS.filter(f => !rest || f.fn.startsWith(rest)).map(f => row(`${c} ${f.fn}`, `${c} ${f.hint}`, () => { input.value = `${c} ${f.fn}`; run(); })));
    }
    if (!q) rows.push(row('1m … 1d', 'Change the timeframe', () => { input.value = '1h'; input.focus(); }));
    list.replaceChildren(...rows);
  };
  const run = (): void => {
    const hit = parseCommand(input.value, coins);
    if (!hit) { msg.textContent = `Unknown command: ${input.value.trim()}. Type HELP for the list.`; return; }
    if (hit.kind === 'coin') {
      close();
      if (hit.fn === 'OB') store.set({ show: { ...store.state.show, book: true } });
      if (hit.fn === 'FLOW') store.set({ show: { ...store.state.show, sizes: true } });
      if (hit.fn === 'HEAT') void import('../ryuu-extras.ts').then(m => { m.setHeatOff(false); void import('./workspace-tabs.ts').then(w => w.showTerminal()); });
      if (hit.coin !== currentCoin().coin) switchCoin(hit.coin);
      return;
    }
    if (hit.kind === 'timeframe') { close(); store.set({ timeframe: hit.tf }); return; }
    if (hit.word === 'HELP') { input.value = ''; msg.textContent = 'Type a coin symbol to open it, a timeframe (1m to 1d), or one of the commands below.'; paint(); return; }
    close(); COMMANDS.find(c => c.word === hit.word)!.run(store);
  };
  input.oninput = () => { msg.textContent = ''; paint(); };
  input.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); if (input.value) { input.value = ''; msg.textContent = ''; paint(); } else close(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(); }
    e.stopPropagation();
  };
  box.addEventListener('mousedown', e => { if (e.target === box) close(); });
  paint();
  input.focus();
}

/** Runs a command by its word (the RYUU DESK function keys call this). HELP opens the command line with its list. */
export function runCommand(store: Store, word: string): void {
  if (word === 'HELP') { openCommand(store); return; }
  COMMANDS.find(c => c.word === word)?.run(store);
}

const PRIVATE = 'ryuu-privacy';
/** Directive 22 §3.2: streamer / privacy mode: account links, tracked wallets and the risk calculator's sizes are hidden while on. */
export function togglePrivacy(on?: boolean): void {
  const next = on ?? !document.documentElement.classList.contains(PRIVATE);
  document.documentElement.classList.toggle(PRIVATE, next);
  try { if (next) localStorage.setItem(PRIVATE, '1'); else localStorage.removeItem(PRIVATE); } catch { /* storage off */ }
}

/** "/" (not while typing) or Ctrl/Cmd+K opens the bar (toolbar.ts calls this once). */
export function listenForCommand(store: Store): void {
  try { if (localStorage.getItem(PRIVATE)) togglePrivacy(true); } catch { /* storage off */ }
  addEventListener('ryuu-wallst', () => runCommand(store, 'WALLST'));
  void import('./cross-window.ts').then(m => m.linkWindows(store));
  addEventListener('keydown', e => {
    const target = e.target as HTMLElement | null, typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !document.querySelector('dialog[open]');
    const k = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
    if (!slash && !k) return;
    e.preventDefault();
    openCommand(store);
  });
}
