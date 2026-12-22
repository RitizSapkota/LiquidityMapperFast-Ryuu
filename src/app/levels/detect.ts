/**
 * Ryuu (2026-12-17, owner: "a few clear lines at the main levels, like the usual liquidity maps"): the Levels view. Instead of colouring
 * every resting order, the heatmap's own grid (each column's resting dollars per price row) is read for the few walls that matter: a row
 * that is a peak of its column, holds at least `ratio` times the column's typical row and at least `minUsd`. A peak followed from column
 * to column (one row of drift, `gapCols` columns of gap) becomes a line from when the wall appeared to when it went. A read of the book,
 * nothing predicted; not financial advice.
 */
export type LevelSide = 'bid' | 'ask';
export interface LevelGrid {
  /** Two values a cell (bid, ask), row-major from the lowest price row. */
  data: ArrayLike<number>;
  w: number; h: number;
  t0: number; t1: number; p0: number; p1: number;
  /** Dollars a unit of `data` (1 for a grid in dollars). */
  unit: number;
}
export interface LevelLine {
  side: LevelSide;
  price: number;
  t0: number; t1: number;
  /** Dollars at its last column, and its largest. */
  usd: number; maxUsd: number;
  /** Columns it was seen in. */
  cols: number;
  /** Still standing at the grid's newest column. */
  live: boolean;
}
export interface LevelOptions {
  /** The current price, and how far from it a line may be (share of it). */
  mid: number; range: number;
  minUsd: number; ratio: number;
  perSide: number; minCols: number; gapCols: number;
  /** Now: the grid may run past it into the empty right margin; a line seen up to here is live (default: the grid's end). */
  now?: number;
}
export type LevelPreset = 'scalp' | 'intraday' | 'swing';
/** `bin`: the price bucket a level is read in (share of the price), so a wall spread over a few rows counts once, in full. */
export const LEVEL_PRESETS: Readonly<Record<LevelPreset, { range: number; mult: number; perSide: number; bin: number }>> = Object.freeze({
  // Ryuu (2026-12-17, fix): the floor is a small multiple of the typical bucket. On the aggregated book (11 venues) a bucket is already deep,
  // and 4-10x left nearly every real wall under it: the ranking (largest, longest-standing, top N a side) is what keeps the lines few.
  scalp: { range: 0.007, mult: 1.5, perSide: 6, bin: 0.0001 },
  intraday: { range: 0.02, mult: 2, perSide: 8, bin: 0.0002 },
  swing: { range: 0.06, mult: 3, perSide: 10, bin: 0.0005 },
});

/** The grid with every `k` rows summed into one (the top rows that do not fill a bucket left out). */
export function binGrid(g: LevelGrid, k: number): LevelGrid {
  k = Math.max(1, Math.floor(k));
  if (k === 1) return g;
  const h = Math.floor(g.h / k), w = g.w, data = new Float32Array(w * h * 2);
  for (let r = 0; r < h * k; r++) {
    const o = ((r / k) | 0) * w * 2, i0 = r * w * 2;
    for (let c = 0; c < w * 2; c++) data[o + c] += g.data[i0 + c] ?? 0;
  }
  return { ...g, data, h, p1: g.p0 + (g.p1 - g.p0) * (h * k) / g.h };
}
export const readLevelPreset = (v: unknown): LevelPreset => v === 'scalp' || v === 'swing' ? v : 'intraday';

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  xs.sort((a, b) => a - b);
  const m = xs.length >> 1;
  return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2;
};

/** The least dollars a line needs: `mult` times the typical non-empty row across the grid (so it follows the coin and the zoom). */
export const levelFloor = (g: LevelGrid, mult: number): number => readFloor(g, mult).usd;
/** `levelFloor`, with the share of the grid's cells that held anything when it was read and the dollars a cell held on average (`mean`). */
export function readFloor(g: LevelGrid, mult: number): FloorRead {
  const xs: number[] = [], step = Math.max(1, Math.floor(g.w / 64));
  let cells = 0, sum = 0;
  for (let c = 0; c < g.w; c += step) for (let r = 0; r < g.h; r++) {
    cells++;
    const i = (r * g.w + c) * 2, v = ((g.data[i] ?? 0) + (g.data[i + 1] ?? 0)) * g.unit;
    if (v > 0) { xs.push(v); sum += v; }
  }
  return { filled: cells ? xs.length / cells : 0, mean: cells ? sum / cells : 0, usd: median(xs) * mult };
}

export interface FloorRead { usd: number; filled: number; mean: number }
/** A floor in use: the grid it was last judged on (`gen`), how full the grid it was read from was, and when this key's first one was read. */
export interface HeldFloor extends FloorRead { key: string; gen: number; at: number; first: number }
/** A floor is kept this long, so a size keeps its colour while the chart is moved. */
export const FLOOR_KEPT_MS = 600_000;
/**
 * While a map is new, any grid holding more money sets the floor again (more of the day, or another venue in the same cells); later only one
 * with half as many cells again filled (the rest of a slow load), so moving the chart to a deeper part of the book does not.
 */
const FLOOR_NEW_MS = 60_000, FULLER_NEW = 1.02, FULLER_LATER = 1.5;
/**
 * The floor to draw with (Ryuu, 2026-12-22). The first grid of a visit may hold a few minutes or one venue: a floor read from it was kept for
 * ten minutes, a hundred times too low, and every wall wore the top colour. A fuller grid takes its place; an emptier one never does.
 */
export function holdFloor(held: HeldFloor | null, key: string, gen: number, now: number, read: () => FloorRead): HeldFloor | null {
  const same = held?.key === key && now - held.at <= FLOOR_KEPT_MS ? held : null;
  if (same && same.gen === gen) return same;
  const got = read();
  if (!same) return got.usd > 0 ? { key, ...got, gen, at: now, first: now } : null;
  const fuller = got.usd > 0 && (now - same.first <= FLOOR_NEW_MS ? got.mean > same.mean * FULLER_NEW : got.filled > same.filled * FULLER_LATER);
  return fuller ? { ...same, ...got, gen, at: now } : { ...same, gen };
}

/** Which of the five colour steps a size is in, from the floor up: x1, x2, x5, x10, x20 (fixed, so a size keeps its colour). */
export const LEVEL_STEPS = [1, 2, 5, 10, 20] as const;
export function levelStep(usd: number, floor: number): number {
  let s = 0;
  for (let k = 1; k < LEVEL_STEPS.length; k++) if (usd >= floor * LEVEL_STEPS[k]!) s = k;
  return s;
}

export function findLevels(g: LevelGrid, o: LevelOptions): LevelLine[] {
  const { w, h } = g;
  if (!(w > 0) || !(h > 0) || !(o.mid > 0) || !(g.p1 > g.p0)) return [];
  const dt = (g.t1 - g.t0) / w, dp = (g.p1 - g.p0) / h;
  const r0 = Math.max(0, Math.floor((o.mid * (1 - o.range) - g.p0) / dp)), r1 = Math.min(h - 1, Math.ceil((o.mid * (1 + o.range) - g.p0) / dp));
  if (r1 <= r0) return [];
  interface Run { row: number; side: LevelSide; first: number; last: number; usd: number; max: number; maxRow: number; cols: number }
  const open: Run[] = [], done: Run[] = [], col = new Float64Array(h);
  for (let c = 0; c < w; c++) {
    const xs: number[] = [];
    for (let r = r0; r <= r1; r++) { const i = (r * w + c) * 2, v = ((g.data[i] ?? 0) + (g.data[i + 1] ?? 0)) * g.unit; col[r] = v; if (v > 0) xs.push(v); }
    const bar = Math.max(o.minUsd, median(xs) * o.ratio);
    for (let r = r0; r <= r1; r++) {
      const v = col[r]!;
      if (!(v >= bar) || (r > r0 && col[r - 1]! > v) || (r < r1 && col[r + 1]! >= v)) continue;
      const i = (r * w + c) * 2, side: LevelSide = (g.data[i] ?? 0) >= (g.data[i + 1] ?? 0) ? 'bid' : 'ask';
      let run = open.find(x => x.side === side && Math.abs(x.row - r) <= 1 && x.last < c);
      if (!run) { run = { row: r, side, first: c, last: c, usd: v, max: 0, maxRow: r, cols: 0 }; open.push(run); }
      run.row = r; run.last = c; run.usd = v; run.cols++;
      if (v > run.max) { run.max = v; run.maxRow = r; }
    }
    for (let k = open.length - 1; k >= 0; k--) if (c - open[k]!.last > o.gapCols) done.push(...open.splice(k, 1));
  }
  done.push(...open);
  const lines: LevelLine[] = done.filter(x => x.cols >= o.minCols).map(x => ({
    side: x.side, price: g.p0 + (x.maxRow + 0.5) * dp, t0: g.t0 + x.first * dt, t1: g.t0 + (x.last + 1) * dt,
    usd: x.usd, maxUsd: x.max, cols: x.cols, live: x.last >= Math.min(w, Math.floor(((o.now ?? g.t1) - g.t0) / dt)) - 1 - o.gapCols,
  }));
  // The few that matter: the largest, weighted by how long they stood; the live ones first among equals.
  const rank = (l: LevelLine): number => l.maxUsd * Math.sqrt(l.cols) * (l.live ? 1.5 : 1);
  const top = (side: LevelSide): LevelLine[] => lines.filter(l => l.side === side).sort((a, b) => rank(b) - rank(a)).slice(0, o.perSide);
  return [...top('bid'), ...top('ask')];
}

/** How a line that went ended: traded through (`taken`, the price reached it just after) or pulled without trading. */
export function levelEnd(l: LevelLine, candles: readonly (readonly (number | undefined)[])[], tfMs: number, slackMs: number): 'taken' | 'pulled' {
  for (const k of candles) {
    if (k[0]! + tfMs < l.t1 - slackMs || k[0]! > l.t1 + slackMs) continue;
    if (k[3]! <= l.price && l.price <= k[2]!) return 'taken';
  }
  return 'pulled';
}

/** A dollar size in short form: $850, $12K, $4.8M, $25M, $1.2B. */
export function usdShort(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return '$' + (v / 1e9).toFixed(1) + 'B';
  if (a >= 1e6) return '$' + (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e3) return '$' + Math.round(v / 1e3) + 'K';
  return '$' + Math.round(v);
}
