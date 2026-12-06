import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';

/**
 * Ryuu Capital (2026-12-06): the RYUU> command bar. "/" or Ctrl/Cmd+K opens it over the terminal; a word takes you somewhere. A coin's
 * symbol opens it (BTC, ETH, SOL…), and CHART, NEWS, FLOW, AI, ALERTS, MEMBER, DESK, a timeframe (1m to 1d) and HELP do what they say.
 */

interface Command { word: string; hint: string; run: (store: Store) => void }

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
const COMMANDS: readonly Command[] = [
  { word: 'CHART', hint: 'Open the clean chart', run: () => { location.href = '/chart'; } },
  { word: 'TERMINAL', hint: 'Back to the full terminal', run: () => { location.href = '/terminal/'; } },
  { word: 'MON', hint: 'Market monitor: every perp, price, change, volume, open interest, funding', run: () => { void import('./desk.ts').then(m => m.openScreen('MON')); } },
  { word: 'MOV', hint: 'Top movers: gainers, losers, most traded, funding extremes', run: () => { void import('./desk.ts').then(m => m.openScreen('MOV')); } },
  { word: 'CAL', hint: 'Crypto calendar: funding times, options and futures expiries, CME weekend gap', run: () => { void import('./desk.ts').then(m => m.openScreen('CAL')); } },
  { word: 'NEWS', hint: 'Show the live news panel', run: () => { void import('./news.ts').then(m => m.toggleNews(true)); } },
  { word: 'FLOW', hint: 'Show Flow history (liquidations, OI change, orders by size)', run: s => s.set({ show: { ...s.state.show, sizes: true } }) },
  { word: 'AI', hint: 'Ask Astraeus, the AI analyst', run: s => { void import('./ai.ts').then(m => m.toggleAsk(s, true)); } },
  { word: 'ALERTS', hint: 'Open Astraeus Alerts', run: () => { (document.querySelector('.al-btn') as HTMLButtonElement | null)?.click(); } },
  { word: 'DESK', hint: 'Switch to the RYUU DESK theme', run: s => s.set({ theme: 'desk', themePicked: true }) },
  { word: 'MEMBER', hint: 'Go to the member area', run: () => { location.href = '/members'; } },
  { word: 'HELP', hint: 'List the commands', run: () => {} },
];

/** What a typed line means: a command, a timeframe, a coin, or nothing (exported for the tests). */
export function parseCommand(line: string, coins: readonly string[]): { kind: 'command'; word: string } | { kind: 'timeframe'; tf: string } | { kind: 'coin'; coin: string } | null {
  const w = line.trim().replace(/^RYUU>\s*/i, '').split(/\s+/)[0] ?? '';
  if (!w) return null;
  const up = w.toUpperCase();
  if (COMMANDS.some(c => c.word === up)) return { kind: 'command', word: up };
  if (up === 'ASK' || up === 'ASTRAEUS') return { kind: 'command', word: 'AI' };
  if (up === 'HOME' || up === 'DASHBOARD') return { kind: 'command', word: 'MEMBER' };
  const alias: Record<string, string> = { MONITOR: 'MON', MOVERS: 'MOV', ECO: 'CAL', CALENDAR: 'CAL', EXP: 'CAL', ALRT: 'ALERTS' };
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

  const input = el('input', { type: 'text', class: 'rc-input', spellcheck: false, autocomplete: 'off', ariaLabel: 'Command', placeholder: 'BTC, ETH, MON, MOV, CAL, NEWS, FLOW, AI, HELP…' });
  const list = el('div', { class: 'rc-list', role: 'listbox' });
  const msg = el('div', { class: 'rc-msg' });
  box = el('div', { class: 'rc-wrap', role: 'dialog', ariaLabel: 'RYUU command bar' },
    el('div', { class: 'rc-bar' }, el('span', { class: 'rc-prompt', textContent: 'RYUU>' }), input, el('kbd', { textContent: 'Esc' })), list, msg);
  document.body.append(box);

  const close = (): void => { box!.hidden = true; input.value = ''; msg.textContent = ''; paint(); };
  const row = (word: string, hint: string, go: () => void): HTMLElement => el('button', { type: 'button', class: 'rc-row', onclick: go }, el('b', { textContent: word }), el('span', { textContent: hint }));
  const paint = (): void => {
    const q = input.value.trim().toUpperCase();
    const rows = COMMANDS.filter(c => !q || c.word.startsWith(q)).map(c => row(c.word, c.hint, () => { input.value = c.word; run(); }));
    const coinHits = q.length >= 2 ? coins.filter(c => c.startsWith(q)).slice(0, 5) : [];
    rows.push(...coinHits.map(c => row(c, c === currentCoin().coin ? 'Open now' : `Open the ${c} chart`, () => { input.value = c; run(); })));
    if (!q) rows.push(row('1m … 1d', 'Change the timeframe', () => { input.value = '1h'; input.focus(); }));
    list.replaceChildren(...rows);
  };
  const run = (): void => {
    const hit = parseCommand(input.value, coins);
    if (!hit) { msg.textContent = `Unknown command: ${input.value.trim()}. Type HELP for the list.`; return; }
    if (hit.kind === 'coin') { close(); if (hit.coin !== currentCoin().coin) switchCoin(hit.coin); return; }
    if (hit.kind === 'timeframe') { close(); store.set({ timeframe: hit.tf }); return; }
    if (hit.word === 'HELP') { input.value = ''; msg.textContent = 'Type a coin symbol to open it, a timeframe (1m to 1d), or one of the commands below.'; paint(); return; }
    close(); COMMANDS.find(c => c.word === hit.word)!.run(store);
  };
  input.oninput = () => { msg.textContent = ''; paint(); };
  input.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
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

/** "/" (not while typing) or Ctrl/Cmd+K opens the bar (toolbar.ts calls this once). */
export function listenForCommand(store: Store): void {
  addEventListener('keydown', e => {
    const target = e.target as HTMLElement | null, typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !document.querySelector('dialog[open]');
    const k = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
    if (!slash && !k) return;
    e.preventDefault();
    openCommand(store);
  });
}
