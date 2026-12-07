import type { SideArrays } from '../wire.ts';

/**
 * Ryuu Capital (directive 12 §2.3, 2026-12-07): order book statistics, read from the books the terminal already shows. Pure: the panel
 * (book-stats-panel.ts) feeds it each levels frame and draws what it returns.
 *
 * WHAT IT MEASURES. Displayed depth only: the books carry no order ids and no ages, so a "wall" is a price cell that holds far more than its
 * neighbours, its resting time is how long that cell has stayed a wall while the panel watched, and "pulled" is a wall that went away before
 * the price reached it. All of it is an estimate of what the books showed, never of who placed what.
 *  - Imbalance: USD resting on each side within `BAND` (2 %) of the mark, every book in scope (coarse ones too).
 *  - A wall: one venue's book, one cell `CELL_BP` (5 bp) wide, holding at least `WALL_MULTIPLE` (5×) that venue side's median non-empty
 *    cell within the band and at least `WALL_FLOOR_USD`. Coarse books (a few wide bands) are left out: a band is not a wall.
 *  - Placed / pulled / filled: a new wall (its money added since the last look, inside the band) that stands `CONFIRM_MS` is placed; walls
 *    there when counting began, or that come into the band or over the bar without money added, stand uncounted. A counted wall
 *    whose cell falls under half of what it held, and that did not just move a few cells, is gone: filled when the mark reached its price
 *    since the last look (within `TOUCH_BP`), pulled otherwise. A wall that drifts out of the band, or whose book leaves the frame, is
 *    forgotten without counting.
 */

export const BAND = 0.02, CELL_BP = 5, WALL_MULTIPLE = 5, WALL_FLOOR_USD = 100_000, TOUCH_BP = 1, GONE_SHARE = 0.5;

export type BookSide = 'bid' | 'ask';
/** What the statistics read of a book (a `LiveBook` is one). */
export interface StatsBook { id: string; venue: string; coarse: boolean; bids: SideArrays; asks: SideArrays }
export interface Imbalance { bid: number; ask: number; /** bid / (bid + ask), 0.5 when both are empty. */ share: number }
export interface Wall { key: string; id: string; venue: string; side: BookSide; price: number; usd: number; /** Signed distance from the mark, % of it. */ distPct: number }

/** The USD each side holds within `band` of `mark`, over `books`. A level counts at the middle of its span. */
export function imbalance(books: readonly StatsBook[], mark: number, band = BAND): Imbalance {
  let bid = 0, ask = 0;
  if (!(mark > 0)) return { bid, ask, share: 0.5 };
  const lo = mark * (1 - band), hi = mark * (1 + band);
  for (const book of books) {
    bid += sideSum(book.bids, lo, mark);
    ask += sideSum(book.asks, mark, hi);
  }
  return { bid, ask, share: bid + ask > 0 ? bid / (bid + ask) : 0.5 };
}

function sideSum(side: SideArrays, lo: number, hi: number): number {
  let sum = 0;
  for (let i = 0; i < side.usd.length; i++) {
    const p = (side.lo[i]! + side.hi[i]!) / 2, u = side.usd[i]!;
    if (p >= lo && p <= hi && u > 0) sum += u;
  }
  return sum;
}

/** The width of a cell at `mark`: `CELL_BP` basis points of it. */
export const cellWidth = (mark: number): number => mark * CELL_BP / 10_000;

/** One venue side's cells within the band: cell index (floor(price / width)) to USD. */
export function cellsOf(side: SideArrays, mark: number, width: number, which: BookSide, band = BAND): Map<number, number> {
  const cells = new Map<number, number>();
  const lo = which === 'bid' ? mark * (1 - band) : mark, hi = which === 'bid' ? mark : mark * (1 + band);
  for (let i = 0; i < side.usd.length; i++) {
    const p = (side.lo[i]! + side.hi[i]!) / 2, u = side.usd[i]!;
    if (!(u > 0) || p < lo || p > hi) continue;
    const c = Math.floor(p / width);
    cells.set(c, (cells.get(c) ?? 0) + u);
  }
  return cells;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The cells of `cells` that are walls: at least `WALL_MULTIPLE` × their median and `floor` USD. */
export function wallCells(cells: ReadonlyMap<number, number>, floor = WALL_FLOOR_USD): number[] {
  const bar = Math.max(floor, WALL_MULTIPLE * median([...cells.values()]));
  const out: number[] = [];
  for (const [c, u] of cells) if (u >= bar) out.push(c);
  return out;
}

/** Every wall in `books` (coarse books left out), nearest the mark first on each side. */
export function findWalls(books: readonly StatsBook[], mark: number, width = cellWidth(mark), floor = WALL_FLOOR_USD): Wall[] {
  const walls: Wall[] = [];
  if (!(mark > 0) || !(width > 0)) return walls;
  for (const book of books) {
    if (book.coarse) continue;
    for (const side of ['bid', 'ask'] as const) {
      const cells = cellsOf(side === 'bid' ? book.bids : book.asks, mark, width, side);
      for (const c of wallCells(cells, floor)) {
        const price = (c + 0.5) * width;
        walls.push({ key: `${book.id}|${side}|${c}`, id: book.id, venue: book.venue, side, price, usd: cells.get(c)!, distPct: (price / mark - 1) * 100 });
      }
    }
  }
  return walls.sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct));
}

/** The wall on `side` nearest the mark, or null. */
export const nearestWall = (walls: readonly Wall[], side: BookSide): Wall | null => walls.find(w => w.side === side) ?? null;

export interface WallCounts { placed: number; pulled: number; filled: number }
export interface ActiveWall extends Wall { since: number; /** It has stood `CONFIRM_MS` (or was there when counting began): it is counted. */ confirmed: boolean; /** Born within `QUOTE_PCT` of the mark: a quote, never counted. */ quote: boolean }

/** A new wall is counted (placed) once it has stood this long; one gone sooner was never counted. */
export const CONFIRM_MS = 3_000;
/** A wall that goes while one of its book and side, of a like size (`HOP_SIZE`), comes within this many cells has moved, not gone. */
export const HOP_CELLS = 4, HOP_SIZE = 1.6;
/** Walls born this close to the mark (%) are the market makers' quotes moving with each tick: shown, never counted placed or pulled. */
export const QUOTE_PCT = 0.1;

/**
 * Walls over time, while the panel is open: when each was first seen (its resting time), and how the ones that went away went. Walls already
 * standing at the first look are where counting starts (never "placed"); a new one is placed once it has stood `CONFIRM_MS`; one that moves a
 * few cells (a merged far bucket is reported at its farthest member and hops as members come and go) keeps its age and is not counted twice.
 * Started afresh (`reset`) for another coin; its cell width is fixed by the first look, so a cell keeps its key as the mark moves.
 */
export class WallTracker {
  #width = 0;
  #started = 0;
  #lastMark = 0;
  readonly #active = new Map<string, ActiveWall>();
  #counts: WallCounts = { placed: 0, pulled: 0, filled: 0 };

  get started(): number { return this.#started; }
  get counts(): Readonly<WallCounts> { return this.#counts; }
  get width(): number { return this.#width; }

  reset(): void { this.#prevCells = new Map(); this.#width = 0; this.#started = 0; this.#lastMark = 0; this.#active.clear(); this.#counts = { placed: 0, pulled: 0, filled: 0 }; }

  /** Each venue side's cells at the last look (`${id}|${side}`), and the mark then: what a new wall is told apart from one that was there. */
  #prevCells = new Map<string, Map<number, number>>();

  /** Look at the books once more; `now` in ms. Returns the walls standing now. */
  observe(books: readonly StatsBook[], mark: number, now: number): Wall[] {
    if (!(mark > 0)) return [];
    const first = this.#width === 0;
    if (first) { this.#width = cellWidth(mark); this.#started = now; this.#lastMark = mark; }
    const width = this.#width, prevMark = this.#lastMark;
    // Every venue side's cells, once: the walls are read from them, and so is whether a wall gone has really gone.
    const cellsBy = new Map<string, Map<number, number>>(), walls: Wall[] = [];
    for (const book of books) {
      if (book.coarse) continue;
      for (const side of ['bid', 'ask'] as const) {
        const cells = cellsOf(side === 'bid' ? book.bids : book.asks, mark, width, side);
        cellsBy.set(`${book.id}|${side}`, cells);
        for (const c of wallCells(cells)) {
          const price = (c + 0.5) * width;
          walls.push({ key: `${book.id}|${side}|${c}`, id: book.id, venue: book.venue, side, price, usd: cells.get(c)!, distPct: (price / mark - 1) * 100 });
        }
      }
    }
    walls.sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct));
    const fresh: Wall[] = [], seen = new Set<string>();
    for (const w of walls) {
      seen.add(w.key);
      const was = this.#active.get(w.key);
      if (was) { was.usd = w.usd; was.distPct = w.distPct; } else fresh.push(w);
    }
    const lowMark = Math.min(prevMark, mark), highMark = Math.max(prevMark, mark), touch = TOUCH_BP / 10_000;
    const present = new Set(books.filter(b => !b.coarse).map(b => b.id)), taken = new Set<Wall>();
    for (const [key, w] of [...this.#active]) {
      if (seen.has(key)) continue;
      if (!present.has(w.id) || Math.abs(w.price / mark - 1) > BAND) { this.#active.delete(key); continue; }
      const cell = Math.floor(w.price / width);
      if ((cellsBy.get(`${w.id}|${w.side}`)?.get(cell) ?? 0) >= w.usd * GONE_SHARE) continue; // Still there, just under the bar this moment.
      this.#active.delete(key);
      const hop = fresh.find(f => !taken.has(f) && f.id === w.id && f.side === w.side && Math.abs(Math.floor(f.price / width) - cell) <= HOP_CELLS
        && f.usd <= w.usd * HOP_SIZE && f.usd * HOP_SIZE >= w.usd);
      if (hop) { taken.add(hop); this.#active.set(hop.key, { ...hop, since: w.since, confirmed: w.confirmed, quote: w.quote }); continue; }
      if (!w.confirmed || w.quote) continue; // Never stood long enough to be counted, or a quote at the touch.
      const reached = w.side === 'bid' ? lowMark <= w.price * (1 + touch) : highMark >= w.price * (1 - touch);
      if (reached) this.#counts.filled++; else this.#counts.pulled++;
    }
    for (const f of fresh) {
      if (taken.has(f)) continue;
      // New only where the money was added: inside the band at the last look, its cell then under half of what it holds now. A cell that comes
      // into the band as the price moves, or crosses the bar as the venue's median moves, was there before: it stands, uncounted.
      const before = this.#prevCells.get(`${f.id}|${f.side}`), inBefore = !first && before !== undefined && Math.abs(f.price / prevMark - 1) <= BAND;
      const added = inBefore && (before.get(Math.floor(f.price / width)) ?? 0) < f.usd * GONE_SHARE;
      const quote = Math.abs(f.distPct) < QUOTE_PCT;
      this.#active.set(f.key, { ...f, since: now, confirmed: !added || quote, quote });
    }
    for (const w of this.#active.values()) if (!w.confirmed && now - w.since >= CONFIRM_MS) { w.confirmed = true; this.#counts.placed++; }
    this.#prevCells = cellsBy;
    this.#lastMark = mark;
    return walls;
  }

  /** The largest counted wall standing, with when it was first seen. */
  largest(): ActiveWall | null {
    let best: ActiveWall | null = null;
    for (const w of this.#active.values()) if (w.confirmed && (!best || w.usd > best.usd)) best = w;
    return best;
  }
}

/** "4m 12s", "1h 05m", "38s". */
export function restingText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/**
 * Directive 14 §1.3: the depth barometer's memory. The dollars resting within 0.1 % of the mark, one sample a second over the last
 * `DEPTH_MEMORY_MS`; the book is "thin" when what rests now is under `THIN_SHARE` of the median of that time (a thinning book before a
 * fast move), "deep" when it is over `DEEP_SHARE` of it. Read from displayed depth: a description, not a signal.
 */
export const DEPTH_MEMORY_MS = 5 * 60_000, THIN_SHARE = 0.6, DEEP_SHARE = 1.5;
export class DepthMemory {
  #samples: { t: number; usd: number }[] = [];
  /** Keep `usd` at `now` (at most one sample a second) and say how it compares with the last five minutes. */
  push(usd: number, now: number): { median: number; state: 'thin' | 'deep' | 'normal' | 'learning' } {
    const last = this.#samples[this.#samples.length - 1];
    if (!last || now - last.t >= 1000) this.#samples.push({ t: now, usd });
    while (this.#samples.length && now - this.#samples[0]!.t > DEPTH_MEMORY_MS) this.#samples.shift();
    const m = median(this.#samples.map(s => s.usd));
    if (this.#samples.length < 30 || !(m > 0)) return { median: m, state: 'learning' };
    return { median: m, state: usd < m * THIN_SHARE ? 'thin' : usd > m * DEEP_SHARE ? 'deep' : 'normal' };
  }
  clear(): void { this.#samples = []; }
}
