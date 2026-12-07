import { el } from '../dom.ts';
import type { Store } from '../store.ts';
import { currentCoin, loadCatalogue, switchCoin } from '../coin.ts';
import type { VenueControl } from '../source.ts';
import { venueSummary } from '../statusbar.ts';

/**
 * Ryuu Capital (2026-12-06): RYUU DESK, the trading-desk mode of the terminal. With the RYUU DESK theme on, a strip under the toolbar carries
 * a green GO key (the RYUU> command line), amber function keys (F1 HELP, F2 MON, F3 MOV, F4 NEWS, F6 FLOW, F7 AI, F8 ALRT, F9 CAL; F5 is left
 * to reload the page), a live tape of the busiest markets and a UTC clock. The screens open over the chart:
 *   MON  market monitor: every Hyperliquid perp with last, 24h change, 24h volume, open interest and funding (sortable, click a row to open it).
 *   MOV  movers: top gainers, losers, the busiest, and the funding extremes.
 *   CAL  the crypto calendar worked out from the venues' own rules: funding times, Deribit expiries, CME month-end expiry, the CME weekend
 *        close and reopen, and the US cash open. Macro releases come from NEWS (MACRO); nothing here is guessed.
 * One Hyperliquid read (`metaAndAssetCtxs`, every market at once) feeds the tape and the screens, every 15 s, only while one is showing.
 * Directive 12 §2.1 (2026-12-07): the strip is also the desk's status line: the benchmark tickers BTC, ETH, HYPE and SOL pinned before the
 * tape, how many of the chosen venues are live (`11/11 LIVE`, from the same count as the status bar), and the world clocks UTC, NYC, LDN, TYO.
 */

export interface DeskRow { coin: string; last: number; chg: number; vol: number; oi: number; funding: number; apr: number }

/** The rows of Hyperliquid's `metaAndAssetCtxs` answer (exported for the tests). */
export function rowsFrom(answer: unknown): DeskRow[] {
  if (!Array.isArray(answer) || answer.length < 2) return [];
  const universe = (answer[0] as { universe?: { name: string; isDelisted?: boolean }[] })?.universe ?? [], ctxs = answer[1] as Record<string, string>[];
  const rows: DeskRow[] = [];
  universe.forEach((u, i) => {
    const c = ctxs?.[i]; if (!c || u.isDelisted) return;
    const last = Number(c.markPx), prev = Number(c.prevDayPx), funding = Number(c.funding);
    if (!(last > 0)) return;
    rows.push({ coin: u.name, last, chg: prev > 0 ? (last / prev - 1) * 100 : 0, vol: Number(c.dayNtlVlm) || 0, oi: (Number(c.openInterest) || 0) * last, funding: funding || 0, apr: (funding || 0) * 24 * 365 * 100 });
  });
  return rows;
}

/** Gainers, losers, busiest and funding extremes, among markets with at least $1M traded in 24 h (exported for the tests). */
export function movers(rows: readonly DeskRow[], n = 8): { up: DeskRow[]; down: DeskRow[]; busy: DeskRow[]; payLong: DeskRow[]; payShort: DeskRow[] } {
  const live = rows.filter(r => r.vol >= 1e6), by = (f: (r: DeskRow) => number): DeskRow[] => [...live].sort((a, b) => f(b) - f(a));
  return { up: by(r => r.chg).slice(0, n), down: by(r => -r.chg).slice(0, n), busy: by(r => r.vol).slice(0, n), payLong: by(r => r.funding).slice(0, n), payShort: by(r => -r.funding).slice(0, n) };
}

export interface DeskEvent { at: number; what: string; venue: string }
const H = 3_600_000, D = 24 * H;

/** The UTC instant of a wall-clock time in a time zone (handles daylight saving through Intl). */
function zoned(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const guess = Date.UTC(y, m, d, hh, mm);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess));
  const get = (t: string): number => Number(parts.find(p => p.type === t)?.value);
  const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return guess + (guess - shown);
}
function lastFriday(y: number, m: number): number { const end = new Date(Date.UTC(y, m + 1, 0)); return end.getUTCDate() - ((end.getUTCDay() + 2) % 7); }

/** The calendar's events from `now` for `days` days, soonest first (exported for the tests). */
export function calendar(now: number, days = 14): DeskEvent[] {
  const out: DeskEvent[] = [], end = now + days * D;
  const add = (at: number, what: string, venue: string): void => { if (at > now && at <= end) out.push({ at, what, venue }); };
  add((Math.floor(now / H) + 1) * H, 'Funding (hourly)', 'Hyperliquid');
  const day0 = Math.floor(now / D) * D;
  for (let t = day0; t <= end; t += D) {
    const dt = new Date(t), y = dt.getUTCFullYear(), m = dt.getUTCMonth(), d = dt.getUTCDate(), wd = dt.getUTCDay();
    for (const h of [0, 8, 16]) if (t + h * H > now && out.filter(e => e.what.startsWith('Funding (8h')).length < 3) add(t + h * H, 'Funding (8h, most USDT perps)', 'Binance · Bybit · OKX');
    if (wd === 5) {
      const monthly = d === lastFriday(y, m), quarterly = monthly && m % 3 === 2;
      add(t + 8 * H, quarterly ? 'Options expiry: quarterly' : monthly ? 'Options expiry: monthly' : 'Options expiry: weekly', 'Deribit');
      if (monthly) add(zoned(y, m, d, 16, 0, 'Europe/London'), 'Bitcoin & Ether futures: monthly expiry', 'CME');
      add(zoned(y, m, d, 16, 0, 'America/Chicago'), 'Crypto futures close for the weekend', 'CME');
    }
    if (wd === 0) add(zoned(y, m, d, 17, 0, 'America/Chicago'), 'Crypto futures reopen (weekend gap)', 'CME');
    if (wd >= 1 && wd <= 5) add(zoned(y, m, d, 9, 30, 'America/New_York'), 'US cash equities open', 'NYSE · Nasdaq');
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---- data ----------------------------------------------------------------------------------------------------------------------------------

let rows: DeskRow[] = [], fetchedAt = 0, timer = 0, failed = false;
const listeners = new Set<() => void>();
async function pull(): Promise<void> {
  try {
    const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) });
    const got = rowsFrom(await r.json());
    if (got.length) { rows = got; fetchedAt = Date.now(); failed = false; } else failed = true;
  } catch { failed = true; }
  listeners.forEach(f => f());
}
function wanted(): boolean { return document.documentElement.dataset.palette === 'desk' || !!screen && !screen.hidden; }
function poll(): void {
  clearTimeout(timer);
  if (!wanted() || document.hidden) { timer = window.setTimeout(poll, 5_000); return; }
  void pull().finally(() => { timer = window.setTimeout(poll, 15_000); });
}

// ---- formatting ----------------------------------------------------------------------------------------------------------------------------

export function px(v: number): string { return v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4); }
export function usd(v: number): string { return v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v.toFixed(0); }
const pct = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
const tone = (v: number): string => v > 0 ? 'dk-up' : v < 0 ? 'dk-dn' : '';
const clock = (t: number): string => new Date(t).toISOString().slice(11, 19);
/** The benchmark markets the strip always shows first (directive 12: HYPE is Tier-1 beside BTC, ETH and SOL). */
export const BENCHMARKS = ['BTC', 'ETH', 'HYPE', 'SOL'] as const;
/** The world clocks: the desk's own label and the time zone it reads. */
export const CLOCKS: readonly [string, string][] = [['NYC', 'America/New_York'], ['LDN', 'Europe/London'], ['TYO', 'Asia/Tokyo']];
const hm = new Map(CLOCKS.map(([label, tz]) => [label, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })]));
/** `UTC 14:05:09 · NYC 09:05 · LDN 14:05 · TYO 23:05` (exported for the tests). */
export function worldClocks(t: number): [string, string][] { return [['UTC', clock(t)], ...CLOCKS.map(([label]) => [label, hm.get(label)!.format(t)] as [string, string])]; }
/** The venue lamp's words and state: `11/11 LIVE`, `9/11 LIVE` (some), `0/11 LIVE` (none) (exported for the tests). */
export function venueLamp(v: { live: number; total: number }): { text: string; state: 'ok' | 'some' | 'none' } {
  return { text: `${v.live}/${v.total} LIVE`, state: v.total && v.live === v.total ? 'ok' : v.live ? 'some' : 'none' };
}
function until(ms: number): string { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`; }

let known = new Set<string>();
void loadCatalogue().then(c => { known = new Set(c.coins.map(x => x.coin)); }).catch(() => {});
function open(coin: string): void { if (known.has(coin) && coin !== currentCoin().coin) switchCoin(coin); }

// ---- screens -------------------------------------------------------------------------------------------------------------------------------

export type DeskScreen = 'MON' | 'MOV' | 'CAL';
let screen: HTMLElement | null = null, showing: DeskScreen = 'MON', sortKey: keyof DeskRow = 'vol', sortDown = true, filter = '';

export function openScreen(which: DeskScreen): void {
  showing = which;
  screen ??= buildScreen();
  screen.hidden = false;
  const bar = [...document.querySelectorAll<HTMLElement>('#app > .cc-bar, #app > .toolbar')].filter(b => b.offsetHeight > 0).pop();
  screen.style.top = `${Math.min(innerHeight * 0.4, bar ? Math.round(bar.getBoundingClientRect().bottom) + 4 : 84)}px`;
  paintScreen();
  if (Date.now() - fetchedAt > 15_000) void pull();
  poll();
}
export function closeScreen(): void { if (screen) screen.hidden = true; }

function buildScreen(): HTMLElement {
  const s = el('section', { class: 'dk-screen', role: 'dialog', ariaLabel: 'RYUU DESK screen' });
  s.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeScreen(); } });
  document.body.append(s);
  listeners.add(() => { if (!s.hidden) paintScreen(); });
  return s;
}

function head(): HTMLElement {
  const tab = (w: DeskScreen, label: string): HTMLElement => el('button', { type: 'button', class: `dk-tab${w === showing ? ' on' : ''}`, onclick: () => openScreen(w) }, el('b', { textContent: w }), ` ${label}`);
  const status = failed ? 'FEED DELAYED' : fetchedAt ? `HYPERLIQUID · ${clock(fetchedAt)} UTC` : 'LOADING…';
  return el('header', { class: 'dk-head' }, el('span', { class: 'dk-brand', textContent: 'RYUU DESK' }), tab('MON', 'Monitor'), tab('MOV', 'Movers'), tab('CAL', 'Calendar'),
    el('span', { class: 'dk-sp' }), el('span', { class: `dk-feed${failed ? ' bad' : ''}`, textContent: status }), el('button', { type: 'button', class: 'dk-x', ariaLabel: 'Close', textContent: 'ESC ✕', onclick: closeScreen }));
}

function paintScreen(): void {
  if (!screen) return;
  const body = showing === 'MON' ? monitor() : showing === 'MOV' ? moversView() : calendarView();
  const keep = screen.querySelector<HTMLInputElement>('.dk-filter'), focused = keep && document.activeElement === keep, caret = keep?.selectionStart ?? null;
  screen.replaceChildren(head(), body, el('footer', { class: 'dk-foot', textContent: 'Market data, not advice. Click a market to open its chart. Type / for the RYUU> command line.' }));
  if (focused) { const f = screen.querySelector<HTMLInputElement>('.dk-filter')!; f.focus(); if (caret !== null) f.setSelectionRange(caret, caret); }
}

function monitor(): HTMLElement {
  const cols: [keyof DeskRow, string][] = [['coin', 'MARKET'], ['last', 'LAST'], ['chg', '24H %'], ['vol', '24H VOL $'], ['oi', 'OPEN INT $'], ['funding', 'FUND 1H'], ['apr', 'FUND APR']];
  const q = filter.trim().toUpperCase();
  const list = rows.filter(r => !q || r.coin.toUpperCase().includes(q)).sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
    return sortDown ? -c : c;
  });
  const th = cols.map(([k, label]) => el('th', { class: k === sortKey ? 'on' : '', onclick: () => { if (sortKey === k) sortDown = !sortDown; else { sortKey = k; sortDown = k !== 'coin'; } paintScreen(); } }, label + (k === sortKey ? (sortDown ? ' ▼' : ' ▲') : '')));
  const tr = list.slice(0, 200).map(r => el('tr', { class: known.has(r.coin) ? 'go' : '', onclick: () => open(r.coin) },
    el('td', { class: 'dk-coin', textContent: r.coin }), el('td', { textContent: px(r.last) }), el('td', { class: tone(r.chg), textContent: pct(r.chg) }),
    el('td', { textContent: usd(r.vol) }), el('td', { textContent: usd(r.oi) }), el('td', { class: tone(r.funding), textContent: `${(r.funding * 100).toFixed(4)}%` }), el('td', { class: tone(r.apr), textContent: `${r.apr.toFixed(1)}%` })));
  const input = el('input', { type: 'search', class: 'dk-filter', placeholder: 'FILTER  e.g. SOL', value: filter, spellcheck: false, autocomplete: 'off', ariaLabel: 'Filter markets' });
  input.oninput = () => { filter = input.value; paintScreen(); };
  input.onkeydown = e => e.stopPropagation();
  return el('div', { class: 'dk-body' }, el('div', { class: 'dk-bar' }, el('b', { textContent: `${list.length} PERPS` }), input),
    el('div', { class: 'dk-scroll' }, el('table', { class: 'dk-table' }, el('thead', {}, el('tr', {}, ...th)), el('tbody', {}, ...tr))));
}

function moversView(): HTMLElement {
  const m = movers(rows);
  const box = (title: string, list: DeskRow[], val: (r: DeskRow) => [string, string]): HTMLElement => el('div', { class: 'dk-box' }, el('h4', { textContent: title }),
    el('table', { class: 'dk-table' }, el('tbody', {}, ...list.map(r => { const [v, cls] = val(r); return el('tr', { class: known.has(r.coin) ? 'go' : '', onclick: () => open(r.coin) }, el('td', { class: 'dk-coin', textContent: r.coin }), el('td', { textContent: px(r.last) }), el('td', { class: cls, textContent: v })); }))));
  return el('div', { class: 'dk-body dk-grid' },
    box('TOP GAINERS 24H', m.up, r => [pct(r.chg), tone(r.chg)]), box('TOP LOSERS 24H', m.down, r => [pct(r.chg), tone(r.chg)]), box('MOST TRADED 24H', m.busy, r => [`$${usd(r.vol)}`, '']),
    box('LONGS PAY MOST (FUNDING APR)', m.payLong, r => [`${r.apr.toFixed(1)}%`, tone(r.apr)]), box('SHORTS PAY MOST (FUNDING APR)', m.payShort, r => [`${r.apr.toFixed(1)}%`, tone(r.apr)]),
    el('div', { class: 'dk-box dk-note' }, el('h4', { textContent: 'HOW TO READ IT' }), el('p', { textContent: 'Markets with under $1M traded in 24 h are left out. Funding APR is the hourly rate times 24 × 365: positive means longs pay shorts. Extreme funding shows a crowded side, not a direction.' })));
}

function calendarView(): HTMLElement {
  const now = Date.now(), list = calendar(now, 14).slice(0, 40);
  return el('div', { class: 'dk-body' }, el('div', { class: 'dk-scroll' }, el('table', { class: 'dk-table dk-cal' },
    el('thead', {}, el('tr', {}, ...['UTC', 'IN', 'EVENT', 'VENUE'].map(t => el('th', { textContent: t })))),
    el('tbody', {}, ...list.map(e => el('tr', {}, el('td', { textContent: new Date(e.at).toISOString().slice(5, 16).replace('T', ' ') }), el('td', { class: 'dk-in', textContent: until(e.at - now) }), el('td', { textContent: e.what }), el('td', { class: 'dk-venue', textContent: e.venue })))))),
    el('p', { class: 'dk-note', textContent: 'Worked out from each venue\'s published schedule. Exchange holidays can move CME and US equity times. Macro releases (CPI, FOMC, jobs) show in NEWS under MACRO.' }));
}

// ---- the strip -----------------------------------------------------------------------------------------------------------------------------

interface Key { key: string; label: string; code?: string; run: () => void }

/** Puts the GO key, function keys, benchmarks, tape, venue lamp and clocks under the toolbar; shown only in the RYUU DESK theme (toolbar.ts calls this once). */
export function mountDesk(store: Store, toolbar: HTMLElement, venues?: VenueControl): void {
  const command = (word: string): void => { void import('./command.ts').then(m => m.runCommand(store, word)); };
  const keys: Key[] = [
    { key: 'F1', label: 'HELP', code: 'F1', run: () => command('HELP') },
    { key: 'F2', label: 'MON', code: 'F2', run: () => openScreen('MON') },
    { key: 'F3', label: 'MOV', code: 'F3', run: () => openScreen('MOV') },
    { key: 'F4', label: 'NEWS', code: 'F4', run: () => command('NEWS') },
    { key: 'F6', label: 'FLOW', code: 'F6', run: () => command('FLOW') },
    { key: 'F7', label: 'AI', code: 'F7', run: () => command('AI') },
    { key: 'F8', label: 'ALRT', code: 'F8', run: () => command('ALERTS') },
    { key: 'F9', label: 'CAL', code: 'F9', run: () => openScreen('CAL') },
    { key: '', label: 'CHART', run: () => command('CHART') },
    { key: '', label: 'MEMBER', run: () => command('MEMBER') },
  ];
  const go = el('button', { type: 'button', class: 'dk-go', tip: 'RYUU> command line ( / or Ctrl+K )', onclick: () => { void import('./command.ts').then(m => m.openCommand(store)); } }, 'GO');
  const fkeys = keys.map(k => el('button', { type: 'button', class: 'dk-key', tip: k.key ? `${k.key}: ${k.label}` : k.label, onclick: k.run }, k.key ? el('i', { textContent: k.key }) : '', k.label));
  const tape = el('div', { class: 'dk-tape', ariaLabel: 'Live markets' }), track = el('div', { class: 'dk-track' });
  tape.append(track);
  const bench = el('div', { class: 'dk-bench', ariaLabel: 'Benchmarks' });
  const lamp = el('span', { class: 'dk-venues', tip: 'Venues streaming now, of the ones chosen', textContent: '–/– LIVE' });
  const time = el('span', { class: 'dk-clock' });
  const strip = el('div', { class: 'desk-strip' }, go, el('div', { class: 'dk-keys' }, ...fkeys), bench, tape, lamp, time);
  toolbar.append(strip);
  venues?.watch?.(entries => {
    const sum = venueSummary(entries), v = venueLamp(sum); lamp.textContent = v.text; lamp.dataset.state = v.state;
    // The welcome animation's owner telemetry reads it (site/assets/welcome-wave.js): N/11 VENUES LIVE.
    (window as unknown as { ryuuVenueLamp?: { live: number; total: number } }).ryuuVenueLamp = { live: sum.live, total: sum.total };
  });
  const paintBench = (): void => {
    bench.replaceChildren(...BENCHMARKS.map(c => {
      const r = rows.find(x => x.coin === c);
      return el('button', { type: 'button', class: 'dk-tick dk-bm', onclick: () => open(c) }, el('b', { textContent: c }), r ? ` ${px(r.last)} ` : ' … ', r ? el('span', { class: tone(r.chg), textContent: pct(r.chg) }) : '');
    }));
  };
  listeners.add(paintBench);
  paintBench();

  const paintTape = (): void => {
    const top = [...rows].filter(r => !(BENCHMARKS as readonly string[]).includes(r.coin)).sort((a, b) => b.vol - a.vol).slice(0, 16);
    if (!top.length) { track.replaceChildren(el('span', { class: 'dk-tick', textContent: failed ? 'FEED DELAYED' : 'LOADING MARKETS…' })); return; }
    const make = (): HTMLElement[] => top.map(r => el('button', { type: 'button', class: 'dk-tick', onclick: () => open(r.coin) }, el('b', { textContent: r.coin }), ` ${px(r.last)} `, el('span', { class: tone(r.chg), textContent: pct(r.chg) })));
    track.replaceChildren(...make(), ...make());
  };
  listeners.add(paintTape);
  paintTape();
  const tick = (): void => { time.replaceChildren(...worldClocks(Date.now()).map(([label, at]) => el('span', {}, el('i', { textContent: label }), ` ${at}`))); };
  setInterval(tick, 1000);
  tick();

  addEventListener('keydown', e => {
    if (document.documentElement.dataset.palette !== 'desk' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keys.find(x => x.code === e.key);
    if (!k) return;
    e.preventDefault();
    k.run();
  });
  new MutationObserver(() => { if (wanted()) { if (!fetchedAt || Date.now() - fetchedAt > 15_000) void pull(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette'] });
  poll();
}
