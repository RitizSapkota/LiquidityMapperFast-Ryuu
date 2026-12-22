import type { Store } from '../store.ts';
import type { RiskChart } from './risk-calc.ts';
import { paletteOf } from '../theme.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { switchedOff } from './announce.ts';
import { t } from '../i18n.ts';
import { isPhone } from '../device.ts';
import { price as fmtPrice } from '../format.ts';
import type { CandleRow } from '../types.ts';
import { onTheWay, standingBelow, type LiqSample, type LiqStanding } from '../liq-levels.ts';
import { setMatrixWants } from '../liq-view.ts';
import { useCohorts, cohortView, cohortVersion, setCohortCoin, mostly, groupIndex, usd, type CohortView, type Exposure, type Trigger } from './cohort-feed.ts';

/**
 * Ryuu Capital (2026-12-08, directive 20 §3.2, built on free Hyperliquid data): the Clean Chart's cohort layers, each switched from its
 * Cohorts menu and all off at first.
 * - If Price Gets Here: a floating table from +10 % to −15 %: the liquidations, stops and take-profits of the tracked accounts that the move
 *   would set off, which group they mostly belong to, the ratio of forced flow (liquidations + stops) to take-profits, and a badge where the
 *   dollars bunch up (Overweight: twice the average per 1 % of move on that side; Extreme: four times and $1M or more).
 * - Cohort liquidity bars: horizontal bars on the right of the price axis, coloured Liq | Stops | TP, the largest labelled with their size
 *   and the group most behind them.
 * - Winners vs Rekt: net market buying of the winning groups (Money Printer, Smart Money) minus the losing ones (Full Rekt, Giga-Rekt), by
 *   minute over the last hour, with Winners buy / Winners sell markers where it runs well above its average.
 * - Cohort positioning: a strip under the chart with the long / short split of five groups and how many dollars of liquidations sit 2 % above
 *   and below the price.
 * Every number covers the 30 largest accounts of each group (cohort-feed.ts), says so, and describes; none of it is a call to buy or sell.
 */

export type Part = 'matrix' | 'bars' | 'winners' | 'sentiment';
export const PARTS: readonly { key: Part; title: string; sub: string }[] = [
  { key: 'matrix', title: 'If Price Gets Here', sub: 'What a move of +10 % to −15 % would set off: liquidations, stops and take-profits, by group.' },
  { key: 'bars', title: 'Cohort liquidity bars', sub: 'Liq, stops and take-profits by price on the right, labelled with size and the group behind them.' },
  { key: 'winners', title: 'Winners vs Rekt flow', sub: 'Winning groups\' net buying minus the losing groups\', by minute over the last hour.' },
  { key: 'sentiment', title: 'Cohort positioning strip', sub: 'Long / short split of five groups and the liquidations 2 % either side, under the chart.' },
];
const KEY = 'ryuu-cc-cohorts-v1';
type Saved = Record<Part, boolean> & { mx?: number; my?: number; /** Ryuu (2026-12-21): the table floats over the chart (folded or not) only when asked; else it is a pane under the chart. */ float?: boolean; fold?: boolean; /** On a phone the table starts folded; opened there by a tap. */ phoneOpen?: boolean };
const STEPS = [10, 7.5, 5, 3, 2, 1, -1, -2, -3, -5, -7.5, -10, -12.5, -15];
const STRIP = ['printer', 'smart', 'leviathan', 'tidal', 'giga'];
const LIQ = '#e0a526';

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e;
}
// The chart's own price format, so a row reads as the price tag on the axis does (review 2026-12-21: 48,147 here, 48,146.9 there).
const fmtPx = (x: number): string => fmtPrice(x);
const sum = (a: readonly { usd: number }[]): number => a.reduce((t, x) => t + x.usd, 0);
const ago = (t: number): string => { if (!t) return 'reading…'; const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'just now' : `${m} min ago`; };

export interface MatrixRow { /** A level named on the chart (Ryuu, 2026-12-21): its name and colour; a plain step has none. */ name?: string; color?: string; step: number; price: number; liq: number; coin: number; mostly: { name: string; pct: number } | null; /** The wallet group behind the stops (Ryuu, 2026-12-21). */ stopsMostly?: { name: string; pct: number } | null; stops: number; tp: number; /** The orders behind `stops` and `tp`, where they are counted (the wallets' own orders). */ stopsN?: number; tpN?: number; ratio: number | null; badge: '' | 'Overweight' | 'Extreme' }

/** The If Price Gets Here rows: everything between the price and each level, on that side (exported for the tests). */
export function matrixRows(v: Pick<CohortView, 'price' | 'liqs' | 'triggers'> & Partial<CohortView>, steps: readonly number[] = STEPS): MatrixRow[] {
  const px = v.price, rows: MatrixRow[] = [];
  for (const s of steps) {
    const level = px * (1 + s / 100);
    const inRange = (p: number): boolean => s > 0 ? p > px && p <= level : p < px && p >= level;
    const l: Exposure[] = v.liqs.filter(x => inRange(x.price)), t: Trigger[] = v.triggers.filter(x => inRange(x.price));
    const stopOrders = t.filter(x => x.kind === 'stop'), tpOrders = t.filter(x => x.kind === 'tp');
    const liq = sum(l), stops = sum(stopOrders), tp = sum(tpOrders);
    rows.push({ step: s, price: level, liq, coin: level ? liq / level : 0, mostly: v.groups ? mostly(v as CohortView, l) : null, stopsMostly: v.groups ? mostly(v as CohortView, stopOrders) : null, stops, tp, stopsN: stopOrders.length, tpN: tpOrders.length, ratio: tp ? (liq + stops) / tp : null, badge: '' });
  }
  markBadges(rows);
  return rows;
}

/**
 * Ryuu (2026-12-18, owner: "our if price gets here don't work"): the table from the chart's own levels (liq-levels.ts `matrixStandings`):
 * every tracked trader's liquidations and stops a move would set off, and the take profits it would fill on the way, at once and in full,
 * where the wallet groups' 30 largest accounts each left most rows empty and took minutes to read. Exported for the tests.
 */
export interface LevelStandings { liq: LiqStanding | null; stops: LiqStanding | null; takes: LiqStanding | null; /** The tracked wallets behind the liquidations where the levels are a sample (any coin but BTC). */ sample?: LiqSample | null }
export function levelRows(st: LevelStandings, px: number, steps: readonly number[] = STEPS): MatrixRow[] {
  const both = (s: LiqStanding | null, lo: number, hi: number): number => s
    ? Math.max(0, standingBelow(s, 'long', hi) - standingBelow(s, 'long', lo)) + Math.max(0, standingBelow(s, 'short', hi) - standingBelow(s, 'short', lo)) : 0;
  const rows = steps.map((s): MatrixRow => {
    const level = px * (1 + s / 100);
    const liq = st.liq ? onTheWay(st.liq, px, level)?.usd ?? 0 : 0, stops = st.stops ? onTheWay(st.stops, px, level)?.usd ?? 0 : 0;
    const tp = both(st.takes, Math.min(px, level), Math.max(px, level));
    return { step: s, price: level, liq, coin: level ? liq / level : 0, mostly: null, stops, tp, ratio: tp ? (liq + stops) / tp : null, badge: '' };
  });
  markBadges(rows);
  return rows;
}

/**
 * Ryuu (2026-12-21, owner: the table of a reference picture, "1% ≈ $X of net buying"): how many dollars of net taker buying a 1 % move has
 * taken, measured on this chart's own candles: each candle's move in percent against its net taker dollars (bought minus sold, the venue's
 * own split of its volume, Binance's here), over the last `keep` candles that carry the split: flow fitted on the move through zero,
 * Σ(move × flow) ÷ Σ(move²), the flow a move of that size went with. (The fit of the move on the flow, turned over, read 1.4 to 2.3 times
 * what such moves had really taken: review 2026-12-21.) A measure of the past on one venue's flow, not a law: none where fewer than `least` candles carry it, or where buying did not go with rising prices. Exported for
 * the tests.
 */
export function netBuyPerPct(candles: readonly CandleRow[], keep = 500, least = 50): { usd: number; bars: number } | null {
  const rows: [number, number][] = [];
  for (let i = candles.length - 1; i >= 0 && rows.length < keep; i--) {
    const c = candles[i]!, open = c[1], close = c[4], quote = c[9], bought = c[10];
    if (!(open > 0) || !(close > 0) || quote === undefined || bought === undefined || !(quote > 0) || !(bought >= 0) || bought > quote) continue;
    rows.push([(close / open - 1) * 100, 2 * bought - quote]);
  }
  if (rows.length < least) return null;
  let rf = 0, rr = 0;
  for (const [r, f] of rows) { rf += r * f; rr += r * r; }
  if (!(rr > 0) || !(rf > 0)) return null;
  return { usd: rf / rr, bars: rows.length };
}

/**
 * Ryuu (2026-12-21, owner: To reach as in the reference, which grows faster than the move): the net taker dollars a move of x % has taken,
 * as a curve $ = a·x^b, measured on the same candles over longer stretches: for k = 1, 2, 4, 8, 16 candles, the moves of non-overlapping
 * stretches of k candles against their net taker dollars, each fitted through zero (dollars per 1 % at that stretch's typical move), then a
 * straight line through those points on log scales. None (the straight line is used) where fewer than 3 stretch lengths have at least `least`
 * stretches, or where buying did not go with rising prices at one of them. Exported for the tests.
 */
export function netBuyCurve(candles: readonly CandleRow[], keep = 1000, least = 30): { a: number; b: number; bars: number; upTo: number } | null {
  const rows: [number, number, number][] = [];
  for (let i = candles.length - 1; i >= 0 && rows.length < keep; i--) {
    const c = candles[i]!, open = c[1], close = c[4], quote = c[9], bought = c[10];
    if (!(open > 0) || !(close > 0) || quote === undefined || bought === undefined || !(quote > 0) || !(bought >= 0) || bought > quote) continue;
    rows.push([open, close, 2 * bought - quote]);
  }
  rows.reverse();
  const pts: [number, number][] = [];
  for (const k of [1, 2, 4, 8, 16]) {
    let rf = 0, rr = 0, moved = 0, n = 0;
    for (let i = rows.length - k; i >= 0; i -= k) {
      const r = (rows[i + k - 1]![1] / rows[i]![0] - 1) * 100;
      let f = 0; for (let j = i; j < i + k; j++) f += rows[j]![2];
      rf += r * f; rr += r * r; moved += Math.abs(r); n++;
    }
    if (n < least) continue;
    if (!(rr > 0) || !(rf > 0)) return null;
    pts.push([Math.log(moved / n), Math.log(rf / rr)]);
  }
  if (pts.length < 3) return null;
  const mx = pts.reduce((t, p) => t + p[0], 0) / pts.length, my = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  let sxy = 0, sxx = 0; for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  if (!(sxx > 0)) return null;
  if (!Number.isFinite(sxy)) return null;
  // Five noisy points can tilt the line far (HYPE's 4h read 2.11 one day and 0.65 another, half of what its moves took): the exponent is
  // kept from 1 (in proportion) to 1.5, and the line still runs through the middle of the points.
  const g = Math.min(0.5, Math.max(0, sxy / sxx)), b = 1 + g;
  return { a: Math.exp(my - g * mx), b, bars: rows.length, upTo: Math.exp(Math.max(...pts.map(p => p[0]))) };
}
/**
 * The net taker dollars a move of `pct` % has taken on the curve (`netBuyCurve`). Past the largest move measured (`upTo`) the curve is not
 * carried on: from there the dollars grow with the move, at the rate measured there (an exponent of 2 fitted under 2 % made 10 % ten times
 * the straight line's: review 2026-12-21).
 */
export const curveReach = (c: { a: number; b: number; upTo?: number }, pct: number): number => {
  const x = Math.abs(pct), top = c.upTo ?? Infinity;
  return x <= top ? c.a * x ** c.b : c.a * top ** c.b * (x / top);
};

/** A level the chart names at its right edge (heat-pane.ts `namedNow`). */
export interface NamedLevel { name: string; price: number; color: string }
/**
 * Ryuu (2026-12-21, owner: the table and the lines must match one to one): the steps of the table and the chart's named levels in one list,
 * from the highest price down. A named level's row is computed as a step at its own distance from the price; a step within 0.05 % of a named
 * level is left out (the name says more). Exported for the tests.
 */
export function withNamed(rowsFor: (steps: readonly number[]) => MatrixRow[], named: readonly NamedLevel[], px: number, steps: readonly number[] = STEPS): MatrixRow[] {
  const at = named.filter(n => n.price > 0 && px > 0 && n.price !== px).map(n => ({ n, step: (n.price / px - 1) * 100 }));
  const plain = steps.filter(st => !at.some(a => Math.abs(a.step - st) < 0.05));
  const all = [...plain.map(step => ({ step, n: null as NamedLevel | null })), ...at].sort((a, b) => b.step - a.step);
  const rows = rowsFor(all.map(x => x.step));
  all.forEach((x, i) => { const r = rows[i]!; if (x.n) { r.name = x.n.name; r.color = x.n.color; r.price = x.n.price; } });
  return rows;
}

/**
 * Which of the order columns have anything to show (review 2026-12-21: with few resting orders near the price, +Stops, its group and
 * Stops ÷ TP stood empty on every row): an empty one is left out, and comes back with its first order. Exported for the tests.
 */
export function orderColumns(rows: readonly MatrixRow[], oneSource: boolean, ownTakes: boolean): { stops: boolean; tp: boolean; ratio: boolean; stopsTp: boolean } {
  const stops = rows.some(r => r.stops > 0), tp = rows.some(r => r.tp > 0);
  return { stops, tp, ratio: ownTakes && rows.some(r => r.liq + r.stops > 0), stopsTp: oneSource && rows.some(r => r.stops > 0 && r.tp > 0) };
}

/** Density of forced flow per 1 % of move, step by step from the price outwards on each side; badges against that side's average. */
function markBadges(rows: MatrixRow[]): void {
  for (const dir of [1, -1]) {
    const side = rows.filter(r => Math.sign(r.step) === dir).sort((a, b) => Math.abs(a.step) - Math.abs(b.step));
    let prevStep = 0, prevFuel = 0;
    const dens = side.map(r => { const fuel = r.liq + r.stops, d = (fuel - prevFuel) / Math.max(0.5, Math.abs(r.step) - prevStep); const inc = fuel - prevFuel; prevStep = Math.abs(r.step); prevFuel = fuel; return { r, d, inc }; });
    const live = dens.filter(x => x.d > 0), mean = live.length ? live.reduce((a, x) => a + x.d, 0) / live.length : 0;
    for (const x of dens) if (mean && x.d >= 4 * mean && x.inc >= 1e6) x.r.badge = 'Extreme'; else if (mean && x.d >= 2 * mean && x.inc >= 250_000) x.r.badge = 'Overweight';
  }
}

export interface CohortLayers { on(part: Part): boolean; set(part: Part, on: boolean): void }

/** Ryuu (2026-12-21): where the table docks, a pane under the chart (main.ts hands the layout's `addStrip` / `removeStrip`). */
export interface MatrixDock { add(root: HTMLElement, head: HTMLElement): void; remove(): void }

export function mountCohortLayers(store: Store, chart: RiskChart, levels?: () => LevelStandings | null, named?: () => readonly NamedLevel[], dock?: MatrixDock): CohortLayers {
  const saved: Saved = (() => { try { return { matrix: false, bars: false, winners: false, sentiment: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as Saved; } catch { return { matrix: false, bars: false, winners: false, sentiment: false }; } })();
  const write = (): void => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage off */ } };

  const root = h('div', 'co-layers ryuu-flag-cohortchart');
  const bars = h('canvas', 'co-bars'), legend = h('div', 'co-legend');
  const matrix = h('section', 'co-matrix'), mHead = h('header', 'co-mhead'), mTitle = h('strong'), mClose = h('button', 'co-x', '×'), mBody = h('div', 'co-mbody'), mFoot = h('p', 'co-foot');
  mClose.type = 'button'; mClose.title = t('Hide If price gets here'); mClose.onclick = () => set('matrix', false);
  // Ryuu (2026-12-21, owner: the table "floating over the chart and covering it"): docked as a pane under the chart unless asked to float;
  // floating, it folds to its title bar.
  const mFloat = h('button', 'co-x co-float'), mFold = h('button', 'co-x co-fold');
  mFloat.type = 'button'; mFold.type = 'button';
  mFloat.onclick = () => { saved.float = !saved.float; write(); placeMatrix(); };
  mFold.onclick = () => { if (isPhone()) saved.phoneOpen = !saved.phoneOpen; else saved.fold = !saved.fold; write(); placeMatrix(); };
  const mTools = h('span', 'co-mtools'); mTools.append(mFold, mFloat, mClose);
  mHead.append(mTitle, mTools); matrix.append(mHead, mBody, mFoot);
  const win = h('section', 'co-win'), wHead = h('header', 'co-whead'), wCanvas = h('canvas', 'co-wchart'), wFoot = h('p', 'co-foot');
  win.append(wHead, wCanvas, wFoot);
  const strip = h('section', 'co-strip');
  root.append(bars, legend, matrix, win, strip);
  document.body.append(root);

  // The matrix moves by its header; where it was left is kept.
  mHead.onpointerdown = e => {
    if ((e.target as HTMLElement).closest('button') || docked) return;
    const r = matrix.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    mHead.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => { saved.mx = ev.clientX - dx - chart.plotBox().left; saved.my = ev.clientY - dy - chart.plotBox().top; place(); };
    const up = (): void => { mHead.removeEventListener('pointermove', move); mHead.removeEventListener('pointerup', up); write(); };
    mHead.addEventListener('pointermove', move); mHead.addEventListener('pointerup', up);
  };

  let stopFeed: (() => void) | null = null, raf = 0, lastKey = '', lastTable = 0, lastVersion = -1;
  const any = (): boolean => saved.matrix || saved.bars || saved.winners || saved.sentiment;
  const live = (): boolean => any() && !switchedOff('cohortchart');

  // Docked: the table is the layout's pane (its header drags it among the panes under the chart, the layout's × closes it).
  let docked = false, dockHead: HTMLElement | null = null;
  function placeMatrix(): void {
    // A phone has no room for a pane under the chart: there the table floats, folded to its title bar until it is opened.
    const phone = isPhone(), want = !!dock && saved.matrix && live() && !saved.float && !phone && !switchedOff('namedlevels');
    if (want !== docked) {
      docked = want;
      // Docked, the layout dresses a header of its own (its grip, its buttons, its drag): a fresh one each time, taken away whole when the
      // table floats again, so nothing of the layout's stays on the floating table (review 2026-12-21).
      if (docked) { dockHead = h('header', 'co-mhead'); dockHead.append(mTitle, mTools); mHead.replaceWith(dockHead); matrix.classList.add('docked'); matrix.style.left = ''; matrix.style.top = ''; dock!.add(matrix, dockHead); }
      else { dock?.remove(); if (dockHead) { mHead.append(mTitle, mTools); dockHead.replaceWith(mHead); dockHead = null; } matrix.classList.remove('docked'); root.insertBefore(matrix, win); }
    }
    const fold = phone ? saved.phoneOpen !== true : !!saved.fold;
    matrix.classList.toggle('folded', !docked && fold);
    mFloat.textContent = docked ? '⇱' : '⇲'; mFloat.title = docked ? t('Float the table over the chart') : t('Dock the table under the chart');
    mFold.hidden = docked; mFold.textContent = fold ? '▢' : '_'; mFold.title = fold ? t('Open the table') : t('Fold the table to its title'); mFloat.hidden = phone;
    mClose.hidden = docked;
  }

  function place(): void {
    const b = chart.plotBox();
    root.style.left = `${b.left}px`; root.style.top = `${b.top}px`; root.style.width = `${b.width}px`; root.style.height = `${b.height}px`;
    const mw = matrix.offsetWidth || 470, mh = matrix.offsetHeight || 300;
    if (!docked) {
      const x = Math.max(0, Math.min(b.width - mw, saved.mx ?? 12)), y = Math.max(0, Math.min(b.height - mh, saved.my ?? 40));
      matrix.style.left = `${x}px`; matrix.style.top = `${y}px`;
    }
    win.style.bottom = `${saved.sentiment ? 44 : 10}px`;
  }

  function paintBars(v: CohortView | null, b: ReturnType<RiskChart['plotBox']>): void {
    const dpr = pixelRatio(), W = Math.round(b.width), H = Math.round(b.height);
    if (bars.width !== W * dpr || bars.height !== H * dpr) { bars.width = W * dpr; bars.height = H * dpr; bars.style.width = `${W}px`; bars.style.height = `${H}px`; }
    const c = bars.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (!v || !v.price) return;
    const p = paletteOf(store.state.theme), px = v.price, raw = px * 0.0025, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
    type Bucket = { lo: number; liq: number; stop: number; tp: number; items: { usd: number; groups: number[] }[] };
    const buckets = new Map<number, Bucket>();
    const add = (price: number, kind: 'liq' | 'stop' | 'tp', amount: number, groups: number[]): void => {
      if (price < px * 0.85 || price > px * 1.15 || !amount) return;
      const k = Math.floor(price / step), bk = buckets.get(k) ?? { lo: k * step, liq: 0, stop: 0, tp: 0, items: [] };
      bk[kind] += amount; bk.items.push({ usd: amount, groups }); buckets.set(k, bk);
    };
    for (const l of v.liqs) add(l.price, 'liq', l.usd, l.groups);
    for (const t of v.triggers) add(t.price, t.kind, t.usd, t.groups);
    const top = b.top;
    const seen = [...buckets.values()].map(bk => ({ bk, y0: chart.yOfPrice(bk.lo + step) - top, y1: chart.yOfPrice(bk.lo) - top, total: bk.liq + bk.stop + bk.tp })).filter(x => x.y1 >= 0 && x.y0 <= H);
    if (!seen.length) return;
    const max = Math.max(...seen.map(x => x.total)), room = Math.min(220, W * 0.22);
    for (const x of seen) {
      const hgt = Math.max(2, Math.abs(x.y1 - x.y0) - 1), y = Math.min(x.y0, x.y1) + 0.5;
      let right = W - 2;
      for (const [v2, col] of [[x.bk.liq, LIQ], [x.bk.stop, p.candleDown], [x.bk.tp, p.candleUp]] as const) {
        if (!v2) continue;
        const w = Math.max(1.5, v2 / max * room);
        c.globalAlpha = 0.78; c.fillStyle = col; c.fillRect(right - w, y, w, hgt); right -= w;
      }
      c.globalAlpha = 1;
    }
    // Labels on the five largest in view, left of their bar.
    c.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace'; c.textAlign = 'right'; c.textBaseline = 'middle';
    const used: number[] = [];
    for (const x of [...seen].sort((a, b2) => b2.total - a.total).slice(0, 5)) {
      const yMid = (x.y0 + x.y1) / 2;
      if (used.some(u => Math.abs(u - yMid) < 13)) continue;
      used.push(yMid);
      const m = mostly(v, x.bk.items), text = `${usd(x.total)}${m ? ` · ${m.name} ${m.pct}%` : ''}`, xr = W - 6 - x.total / max * room;
      const tw = c.measureText(text).width;
      c.fillStyle = p.panel; c.globalAlpha = 0.82; c.fillRect(xr - tw - 5, yMid - 8, tw + 8, 16); c.globalAlpha = 1;
      c.fillStyle = p.text; c.fillText(text, xr, yMid);
    }
  }

  function paintMatrix(v: CohortView | null): void {
    const coin = chart.coin(), px = chart.mark() || v?.price || 0, st = levels?.() ?? null;
    const sampleOf = st?.sample ?? null;
    mTitle.textContent = `${t('If price gets here')} · ${coin}${sampleOf ? ` · ${t('sample: {n} wallets', { n: String(sampleOf.holding) })}` : ''}`;
    const fromLevels = !!st && !!(st.liq || st.stops || st.takes) && px > 0;
    if (!fromLevels && (!v || !v.price)) { mBody.replaceChildren(h('p', 'co-empty', t('Reading the levels…'))); mFoot.textContent = ''; return; }
    const list = named?.() ?? [], base = fromLevels ? px : v!.price;
    const rows = withNamed(steps => fromLevels ? levelRows(st!, px, steps) : matrixRows(v!, steps), list, base);
    // Which wallet group stands behind the liquidations of each row, where the groups are read (cohort-feed.ts): the levels have no names.
    // Without Plus's stop and take-profit levels, the open stops and take profits of the most active tracked wallets fill those columns, said as a
    // sample (owner, 2026-12-21: "the TP and SL data like on the pic"; cohorts.js reads the trigger orders of the 48 most active accounts).
    const ordersFromSample = fromLevels && !(st!.stops && st!.takes) && !!v?.price && !!v.triggers.length && !switchedOff('levelorders');
    // Ratio and the badges stay on the levels' own figures: a sample's orders are never set against the whole market's liquidations
    // (Tester, 2026-12-21: $78.3M of liquidations over a $946k sample take profit read "82.7×"). Stops ÷ TP only where both are of one source.
    const ownStops = rows.map(r => r.stops);
    let oneSource = true;
    if (fromLevels && v?.price && v.groups) {
      const byGroup = matrixRows(v, rows.map(r => r.step));
      oneSource = !ordersFromSample || (!st!.stops && !st!.takes);
      rows.forEach((r, i) => {
        const g = byGroup[i]; r.mostly = g?.mostly ?? null; r.stopsMostly = g?.stopsMostly ?? null;
        if (ordersFromSample && g) { if (!st!.stops) { r.stops = g.stops; r.stopsN = g.stopsN; } if (!st!.takes) { r.tp = g.tp; r.tpN = g.tpN; } }
      });
    }
    // Ratio needs take profits of the same source as the liquidations: without them it said "no TP" beside a sample's take profit.
    const show = orderColumns(rows, oneSource, !fromLevels || !!st!.takes);
    // The net buying (or selling) a move that far has taken, from this chart's own candles. (What the liquidations "pay back" of it is gone:
    // tracked Hyperliquid positions over Binance's flow set two markets against each other; review 2026-12-21.)
    const perPct = netBuyPerPct(store.state.candles), curve = switchedOff('levelorders') ? null : netBuyCurve(store.state.candles);
    const tb = h('table', 'co-table'), head = h('tr');
    for (const c of [t('Level'), '%', t('Price'), t('Liq $'), t('Liq coin'), t('Mostly'), ...(show.stops ? [t('+Stops'), t('Mostly')] : []), ...(show.tp ? [t('−TP')] : []), t('To reach'), ...(show.ratio ? [t('Ratio')] : []), ...(show.stopsTp ? [t('Stops ÷ TP')] : []), '']) head.append(h('th', '', c));
    const columns = head.childElementCount, orders = (amount: string, n?: number): string => n ? `${amount} (${n})` : amount;
    tb.append(head);
    const coinFmt = (n: number): string => n > 0 && n < 0.01 ? '<0.01' : n >= 100 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    const badgeWord = (b: MatrixRow['badge']): string => b === 'Extreme' ? t('Extreme') : t('Overweight');
    rows.forEach((r, i) => {
      if (i > 0 && rows[i - 1]!.step > 0 && r.step < 0) { const now = h('tr', 'co-now'), td = h('td', '', t('Price now {price}', { price: fmtPx(px) })); td.colSpan = columns; now.append(td); tb.append(now); }
      const tr = h('tr', `${r.step > 0 ? 'up' : 'down'}${r.name ? ' named' : ''}`);
      const pct = `${r.step > 0 ? '+' : '−'}${r.name ? Math.abs(r.step).toFixed(2) : Math.abs(r.step)}%`, lvl = h('td', 'co-lvl');
      if (r.name) { const nm = h('b', 'co-name', r.name); if (r.color) nm.style.color = r.color; lvl.append(nm); }
      const reach = curve ? curveReach(curve, r.step) : perPct ? Math.abs(r.step) * perPct.usd : 0, own = r.liq + (fromLevels ? ownStops[i] ?? 0 : r.stops);
      const far = !!curve && Math.abs(r.step) > curve.upTo;
      tr.append(lvl, h('td', 'co-pct', pct), h('td', '', fmtPx(r.price)), h('td', 'co-liq', r.liq ? usd(r.liq) : '–'), h('td', '', r.liq ? coinFmt(r.coin) : '–'),
        h('td', 'co-who', r.mostly ? `${r.mostly.name} ${r.mostly.pct}%` : '–'));
      if (show.stops) tr.append(h('td', 'co-stop', r.stops ? orders(`+${usd(r.stops)}`, r.stopsN) : '–'), h('td', 'co-who', r.stopsMostly ? `${r.stopsMostly.name} ${r.stopsMostly.pct}%` : '–'));
      if (show.tp) tr.append(h('td', 'co-tp', r.tp ? orders(`−${usd(r.tp)}`, r.tpN) : '–'));
      tr.append(h('td', far ? 'co-reach far' : 'co-reach', reach ? `≈${usd(reach)}${far ? ' *' : ''}` : '–'));
      if (show.ratio) tr.append(h('td', '', !own ? '–' : r.ratio == null ? t('no TP') : `${r.ratio.toFixed(1)}×`));
      if (show.stopsTp) tr.append(h('td', '', r.tp && r.stops ? `${(r.stops / r.tp).toFixed(2)}×` : '–'));
      const badge = h('td'); badge.append(r.badge ? h('span', `co-badge ${r.badge.toLowerCase()}`, badgeWord(r.badge)) : h('span', 'co-badge neutral', t('Neutral'))); tr.append(badge);
      tb.append(tr);
    });
    mBody.replaceChildren(tb);
    if (list.length) mBody.append(h('p', 'co-named-note', t('Named rows are the levels drawn and named at the chart\'s right edge.')));
    const said = [t('Running totals from the price to each level. Overweight / Extreme: 2× / 4× the average dollars per 1 % of move on that side.')];
    if (show.ratio) said.push(t('Ratio: (liquidations + stops) ÷ take profits.'));
    if (show.stops) said.push(t('+Stops: stop orders the move would set off on the way; they buy going up and sell going down, so they add to the move.'));
    if (show.tp) said.push(t('−TP: take-profit orders the move would fill on the way; they trade against it.'));
    if (show.stopsTp) said.push(t('Stops ÷ TP: the first against the second.'));
    said.push(perPct
      ? t('To reach: the net taker buying (above) or selling (below) that went with moves of that size, on average, over this chart\'s last {n} {tf} candles on Binance. It changes with the timeframe, and single moves took far more or far less.', { n: String(curve ? curve.bars : perPct.bars), tf: store.state.timeframe })
      : t('To reach waits for candles that carry the taker buys (Binance).'));
    if (curve) said.push(t('* Farther than the moves measured here (typically up to {upTo} %): carried on in proportion, so read it as a rough guide.', { upTo: curve.upTo.toFixed(2) }));
    if (fromLevels) {
      said.push(sampleOf
        ? t('Liquidations: a sample, the {holding} tracked Hyperliquid wallets that hold {coin}, not the whole market.', { holding: String(sampleOf.holding), coin })
        : t('From the chart\'s liquidation, stop and take-profit levels (the traders chosen in Liq levels).'));
      if (v?.groups) said.push(t('Mostly: the Hyperliquid wallet group behind the liquidations.'));
    } else said.push(t('The 30 largest accounts of each Hyperliquid wallet group ({read} of {total} read).', { read: String(v!.accountsRead), total: String(v!.accountsTotal) }));
    // Whose orders fill the columns, or why they are not there.
    const orderSample = !switchedOff('levelorders') && !!v?.price && !(fromLevels && st!.stops && st!.takes);
    if (orderSample && (show.stops || show.tp)) said.push(t('+Stops and −TP: a sample, the open stop and take-profit orders of the {n} most active tracked Hyperliquid wallets, not the whole market. In brackets: how many orders.', { n: '48' }));
    if (orderSample && !show.stops && !show.tp && v!.ordersAt) said.push(t('No stop or take-profit order of the {n} most active tracked wallets lies within these levels now; their columns show when one does.', { n: '48' }));
    mFoot.textContent = `${said.join(' ')} ${t('A read of the levels, not a forecast. Not financial advice.')}`;
    // The line under the table, as the reference keeps it in view: whose liquidations stand where, and the size of a 1 % move in dollars.
    const lead = h('p', 'co-mlead', `${t('Shorts above, longs below')}${perPct ? ` · ${t('1% ≈ {usd} of net buying', { usd: usd(curve ? curveReach(curve, 1) : perPct.usd) })} (${store.state.timeframe})` : ''}`);
    mBody.append(lead);
  }

  function paintWinners(v: CohortView | null): void {
    const dpr = pixelRatio(), W = 300, H = 74;
    if (wCanvas.width !== W * dpr) { wCanvas.width = W * dpr; wCanvas.height = H * dpr; wCanvas.style.width = `${W}px`; wCanvas.style.height = `${H}px`; }
    const c = wCanvas.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (!v) { wHead.textContent = 'Winners vs Rekt · loading…'; return; }
    const W1 = [groupIndex(v, 'printer'), groupIndex(v, 'smart')], R1 = [groupIndex(v, 'full'), groupIndex(v, 'giga')];
    const a = v.flowSeries(W1, 60), r = v.flowSeries(R1, 60), net = a.map((x, i) => x - r[i]!);
    const p = paletteOf(store.state.theme), max = Math.max(1, ...net.map(Math.abs)), mid = H / 2, bw = W / 60;
    c.strokeStyle = p.line; c.beginPath(); c.moveTo(0, mid + 0.5); c.lineTo(W, mid + 0.5); c.stroke();
    const meanAbs = net.reduce((t, x) => t + Math.abs(x), 0) / Math.max(1, net.filter(Boolean).length);
    net.forEach((x, i) => {
      if (!x) return;
      const hh = Math.max(1, Math.abs(x) / max * (mid - 8));
      c.fillStyle = x > 0 ? p.candleUp : p.candleDown; c.fillRect(i * bw + 0.5, x > 0 ? mid - hh : mid, bw - 1, hh);
      if (Math.abs(x) >= 2 * meanAbs && Math.abs(x) >= 50_000) {   // a marker where the gap runs well above its average
        const y = x > 0 ? mid - hh - 4 : mid + hh + 4, cx = i * bw + bw / 2;
        c.beginPath(); c.moveTo(cx - 3, y); c.lineTo(cx + 3, y); c.lineTo(cx, x > 0 ? y - 4 : y + 4); c.closePath(); c.fill();
      }
    });
    const last15 = net.slice(-15).reduce((t, x) => t + x, 0), minutes = Math.min(60, Math.round((Date.now() - v.flowSince) / 60_000));
    wHead.replaceChildren(h('b', '', `Winners vs Rekt · ${v.coin}`), h('span', last15 > 0 ? 'co-up' : last15 < 0 ? 'co-down' : '', last15 ? `${last15 > 0 ? 'Winners buy' : 'Winners sell'} ${usd(last15)} (15m)` : 'No net flow yet'));
    wFoot.textContent = `Net market buying of Money Printer + Smart Money minus Full Rekt + Giga-Rekt, by minute. Counting for ${minutes} min (up to 60). ▲▼ marks a minute at 2× the average or more.`;
  }

  function paintStrip(v: CohortView | null): void {
    strip.replaceChildren();
    if (!v) { strip.append(h('span', 'co-empty', 'Loading the wallet groups…')); return; }
    for (const id of STRIP) {
      const g = groupIndex(v, id); if (g < 0) continue;
      const hd = v.holdings[g]!, tot = hd.long + hd.short, pct = tot ? Math.round(hd.long / tot * 100) : null;
      const chip = h('span', 'co-chip'), bar = h('i', 'co-mini'), l = h('i', 'l');
      l.style.width = `${pct ?? 0}%`; bar.append(l); if (pct === null) bar.classList.add('none');
      chip.title = tot ? `${v.groups[g]!.name}: ${usd(hd.long)} long, ${usd(hd.short)} short in ${v.coin}` : `${v.groups[g]!.name}: no ${v.coin} positions among the accounts read`;
      chip.append(h('b', '', v.groups[g]!.name), bar, h('span', pct === null ? '' : pct >= 50 ? 'co-up' : 'co-down', pct === null ? '–' : pct >= 50 ? `${pct}% L` : `${100 - pct}% S`));
      strip.append(chip);
    }
    if (v.price) {
      const up = sum(v.liqs.filter(x => x.price > v.price && x.price <= v.price * 1.02)), dn = sum(v.liqs.filter(x => x.price < v.price && x.price >= v.price * 0.98));
      strip.append(h('span', 'co-sum', `If price gets here: +2% ${usd(up)} shorts | −2% ${usd(dn)} longs`));
    }
    strip.append(h('small', 'co-src', `Now · largest 30 accounts per group · ${ago(v.positionsAt)}`));
  }

  function frame(): void {
    raf = 0;
    setMatrixWants(!!levels && saved.matrix && live());
    if (!live()) { root.hidden = true; return; }
    root.hidden = false;
    setCohortCoin(chart.coin(), chart.mark);
    const b = chart.plotBox(), v = cohortView(), ver = cohortVersion();
    placeMatrix(); place();
    bars.hidden = !saved.bars; legend.hidden = !saved.bars; matrix.hidden = !saved.matrix; win.hidden = !saved.winners; strip.hidden = !saved.sentiment;
    if (saved.bars) {
      const key = `${b.left}|${b.top}|${b.width}|${b.height}|${Math.round(chart.yOfPrice(v?.price || 1))}|${Math.round(chart.yOfPrice((v?.price || 1) * 1.01))}|${ver}|${store.state.theme}`;
      if (key !== lastKey) { lastKey = key; paintBars(v, b); }
    }
    if (ver !== lastVersion || Date.now() - lastTable > 5000) {
      lastVersion = ver; lastTable = Date.now();
      if (saved.bars) legend.replaceChildren(h('b', '', 'Cohort liquidity'), h('span', 'k-liq', 'Liq'), h('span', 'k-stop', 'Stops'), h('span', 'k-tp', 'TP'), h('small', '', 'Largest 30 accounts per group · Hyperliquid'));
      if (saved.matrix) paintMatrix(v);
      if (saved.winners) paintWinners(v);
      if (saved.sentiment) paintStrip(v);
    }
    raf = requestAnimationFrame(frame);
  }
  const run = (): void => {
    if (live()) { stopFeed ??= useCohorts(() => { /* painted on the next frame */ }); if (!raf) raf = requestAnimationFrame(frame); }
    else { if (stopFeed) { stopFeed(); stopFeed = null; } root.hidden = true; }
    placeMatrix();
    lastKey = ''; lastVersion = -1;
  };
  function set(part: Part, on: boolean): void { saved[part] = on; write(); run(); }
  // The owner's switch can arrive after the chart opens: look again now and then.
  setInterval(() => { if (any() && (live() !== !!stopFeed)) run(); }, 3000);
  // The Office switch for the named levels arrives a moment after the page starts, and may change: the table docks or floats with it.
  new MutationObserver(() => placeMatrix()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ryuu-off'] });
  run();
  return { on: part => saved[part], set };
}
