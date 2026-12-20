import type { ProfileAnswer } from '../../shared/footprint.ts';
import { rowOf } from '../../shared/profile.ts';

/**
 * Ryuu Capital (2026-12-20, owner: "HVN/LVN indicator"): the volume profile's high and low volume nodes. A high volume node (HVN) is a price
 * where much traded: a peak of the profile, where price spent time and buyers and sellers agreed. A low volume node (LVN) is a valley between
 * two such peaks: a price that traded little, which price tends to cross quickly. Both are read from the same rows as the point of control
 * (every price that traded in the window, on rows of one fixed step), never from the rows a screen shows, so zooming does not move them.
 *
 * The rule:
 *  - The rows are smoothed with a triangular kernel `smooth` rows each way (a profile row by row is jagged: one busy row is not a node).
 *  - A peak is a row at least as high as its neighbours. Its prominence is how far it stands above the higher of the two lowest points
 *    between it and a higher peak (or the profile's end) on each side: a small bump on a big hill has little. Of two equal tops the right one
 *    counts as the higher; a peak on the profile's first or last row is measured on its one side.
 *  - HVNs are the peaks whose prominence is at least `minShare` of the highest smoothed row, the most prominent `max` of them.
 *  - LVNs are the lowest row between two neighbouring HVNs, kept when it lies at least `minShare` of the highest row under the lower of the
 *    two, the deepest `max` of them. A valley at the profile's edge is not one (price never came back across it).
 * Strength (0 to 1) is that prominence or depth over the highest row: what the chart draws stronger. A reading, not advice.
 */

export interface VolumeNode { price: number; strength: number }
export interface VolumeNodes { hvn: VolumeNode[]; lvn: VolumeNode[] }
export interface NodeOptions { smooth: number; minShare: number; max: number }
export const NODE_DEFAULTS: Readonly<NodeOptions> = { smooth: 3, minShare: 0.1, max: 4 };

/**
 * What the chart draws (kept in the volume profile's settings, so layouts and workspaces carry it): whether the nodes show, which kinds,
 * how many of each, how much the rows are smoothed and how prominent a node must be (percent of the highest row). Off on a first visit.
 */
export interface NodeSettings { on: boolean; hvn: boolean; lvn: boolean; max: number; smooth: number; minPct: number; labels: boolean }
export const NODES_OFF: Readonly<NodeSettings> = { on: false, hvn: true, lvn: true, max: 4, smooth: 3, minPct: 10, labels: true };
export const NODE_LIMITS = { max: { min: 1, max: 10 }, smooth: { min: 0, max: 10 }, minPct: { min: 2, max: 50 } } as const;
const whole = (v: unknown, lo: number, hi: number, fallback: number): number => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;
const yes = (v: unknown, fallback: boolean): boolean => typeof v === 'boolean' ? v : fallback;
/** Saved node settings, each field checked (anything else is the default). */
export function readNodes(saved: unknown): NodeSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>, d = NODES_OFF, L = NODE_LIMITS;
  return {
    on: yes(s.on, d.on), hvn: yes(s.hvn, d.hvn), lvn: yes(s.lvn, d.lvn), labels: yes(s.labels, d.labels),
    max: whole(s.max, L.max.min, L.max.max, d.max), smooth: whole(s.smooth, L.smooth.min, L.smooth.max, d.smooth), minPct: whole(s.minPct, L.minPct.min, L.minPct.max, d.minPct),
  };
}
/** Whether the back office has the nodes off (`flag_nodes`, `data-ryuu-off~="nodes"`); never outside a page. */
export function nodesOff(): boolean {
  return typeof document !== 'undefined' && (document.documentElement.dataset.ryuuOff ?? '').split(' ').includes('nodes');
}
/** The options the reading takes from the settings. */
export const nodeOptions = (s: NodeSettings): NodeOptions => ({ smooth: s.smooth, minShare: s.minPct / 100, max: s.max });

/** The volumes smoothed with a triangular kernel `r` rows each way (weights r+1, r, …, 1), each row over the weights that fall inside. */
export function smoothRows(v: ArrayLike<number>, r: number): Float64Array {
  const n = v.length, out = new Float64Array(n), k = Math.max(0, Math.floor(r));
  for (let i = 0; i < n; i++) {
    let sum = 0, w = 0;
    for (let j = -k; j <= k; j++) { const at = i + j; if (at < 0 || at >= n) continue; const wj = k + 1 - Math.abs(j); sum += wj * v[at]!; w += wj; }
    out[i] = w ? sum / w : 0;
  }
  return out;
}

/**
 * Each peak's row and prominence (see the module comment), in row order. A plateau is one peak, at its middle. Each side's base: the lowest
 * row before a higher one (to the left, a strictly higher one; to the right, one at least as high, so of two equal tops one is the higher and
 * the other is measured against it), or before the profile's end. A side with no rows at all (the peak is the first or last row) has no base
 * and is left out; with neither, the peak stands its whole height. The higher rows are found with a stack and the lowest between with a
 * table of minimums, so a long jagged profile costs n log n, not n² (Tester, 2026-12-20: 200,000 rising zig-zag rows took 10 s scanning out).
 */
export function peaks(s: ArrayLike<number>): { row: number; prominence: number }[] {
  const n = s.length, out: { row: number; prominence: number }[] = [];
  if (!n) return out;
  // Nearest strictly higher row to the left of each row, and nearest at least as high to the right (-1 / n for none).
  const left = new Int32Array(n), right = new Int32Array(n), stack: number[] = [];
  for (let i = 0; i < n; i++) { while (stack.length && s[stack[stack.length - 1]!]! <= s[i]!) stack.pop(); left[i] = stack.length ? stack[stack.length - 1]! : -1; stack.push(i); }
  stack.length = 0;
  for (let i = n - 1; i >= 0; i--) { while (stack.length && s[stack[stack.length - 1]!]! < s[i]!) stack.pop(); right[i] = stack.length ? stack[stack.length - 1]! : n; stack.push(i); }
  // Minimum of rows a..b (inclusive) from a sparse table.
  const levels: Float64Array[] = [Float64Array.from({ length: n }, (_, i) => s[i]!)];
  for (let k = 1; (1 << k) <= n; k++) {
    const prev = levels[k - 1]!, half = 1 << (k - 1), row = new Float64Array(n - (1 << k) + 1);
    for (let i = 0; i < row.length; i++) row[i] = Math.min(prev[i]!, prev[i + half]!);
    levels.push(row);
  }
  const minOf = (a: number, b: number): number => { if (a > b) return Infinity; const k = 31 - Math.clz32(b - a + 1), t = levels[k]!; return Math.min(t[a]!, t[b - (1 << k) + 1]!); };
  for (let i = 0; i < n; i++) {
    const h = s[i]!;
    if (!(h > 0) || (i > 0 && s[i - 1]! >= h)) continue;
    let end = i; while (end + 1 < n && s[end + 1] === h) end++;
    if (end + 1 < n && s[end + 1]! > h) { i = end; continue; }
    const sides: number[] = [];
    if (i > 0) sides.push(minOf(left[i]! + 1, i - 1));
    if (end + 1 < n) sides.push(minOf(end + 1, right[end]! - 1));
    const base = sides.length ? Math.max(...sides) : 0;
    out.push({ row: Math.floor((i + end) / 2), prominence: h - base });
    i = end;
  }
  return out;
}

/** The nodes of volumes on consecutive rows (index 0 the lowest price); `priceOf` gives a row's middle price. */
export function nodesOf(volumes: ArrayLike<number>, priceOf: (row: number) => number, o: NodeOptions = NODE_DEFAULTS): VolumeNodes {
  // A row that is not a volume (not a number, below 0) counts as none, so one bad row does not blank the profile's nodes.
  const clean = Float64Array.from({ length: volumes.length }, (_, i) => { const x = volumes[i]!; return Number.isFinite(x) && x > 0 ? x : 0; });
  const s = smoothRows(clean, o.smooth);
  let top = 0; for (let i = 0; i < s.length; i++) if (s[i]! > top) top = s[i]!;
  if (!(top > 0)) return { hvn: [], lvn: [] };
  const floor = top * Math.max(0, o.minShare), max = Math.max(0, Math.floor(o.max));
  const kept = peaks(s).filter(p => p.prominence >= floor).sort((a, b) => b.prominence - a.prominence || a.row - b.row).slice(0, max);
  const hvn = kept.map(p => ({ price: priceOf(p.row), strength: p.prominence / top }));
  const byRow = [...kept].sort((a, b) => a.row - b.row), valleys: { row: number; depth: number }[] = [];
  for (let k = 0; k + 1 < byRow.length; k++) {
    const a = byRow[k]!.row, b = byRow[k + 1]!.row;
    let at = -1; for (let i = a + 1; i < b; i++) if (at < 0 || s[i]! < s[at]!) at = i;
    if (at < 0) continue;
    const depth = Math.min(s[a]!, s[b]!) - s[at]!;
    if (depth >= floor) valleys.push({ row: at, depth });
  }
  const lvn = valleys.sort((x, y) => y.depth - x.depth || x.row - y.row).slice(0, max).map(v => ({ price: priceOf(v.row), strength: v.depth / top }));
  return { hvn, lvn };
}

/** The nodes of a column's answer on rows of `step` (as `answerLevels` reads the point of control): every instrument's rows added up. */
export function answerNodes(answer: ProfileAnswer, step: number, o: NodeOptions = NODE_DEFAULTS): VolumeNodes {
  const rows = new Map<number, number>();
  for (const inst of answer.instruments) for (const [low, buy, sell] of inst.rows) {
    const key = rowOf(low + inst.step / 2, step);
    rows.set(key, (rows.get(key) ?? 0) + buy + sell);
  }
  let lo = Infinity, hi = -Infinity;
  for (const [key, v] of rows) if (v > 0) { if (key < lo) lo = key; if (key > hi) hi = key; }
  if (!Number.isFinite(lo) || hi - lo > 1_000_000) return { hvn: [], lvn: [] };
  const volumes = new Float64Array(hi - lo + 1);
  for (const [key, v] of rows) if (v > 0) volumes[key - lo] += v;
  return nodesOf(volumes, row => (lo + row + 0.5) * step, o);
}
