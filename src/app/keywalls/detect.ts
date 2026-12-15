import type { CommittedView } from '../../shared/persistence.ts';

/**
 * Ryuu Capital (2026-12-14): Key walls. The heatmap shows every resting order; this picks out the few that matter most right now and names
 * them: the largest walls near the price that have stood (persistent), not the ones that come and go (flickering). It reads the Committed
 * Book (shared/persistence.ts): each price tick's resting dollars and its persistence weight (0..1, high for a wall that has stood and is not
 * pulled without trading). It describes the book, not anyone's intent, and it is not advice.
 *
 * A wall is a run of ticks, each holding at least `minRatio` times the typical tick near the price (the median of the ticks with anything on
 * them within `reach`), joined when no more than `joinTicks` apart. Its persistence is the dollar-weighted weight of its ticks.
 */
export type WallSide = 'bid' | 'ask';
export interface Wall {
  side: WallSide;
  /** Its dollar-weighted middle price. */
  price: number;
  lo: number; hi: number;
  /** Dollars resting in it. */
  usd: number;
  /** Dollar-weighted persistence, 0..1. */
  persistence: number;
  /** Its largest tick against the typical tick near the price. */
  ratio: number;
}
export interface WallOptions {
  /** Walls per side. */
  perSide: number;
  /** How far from the price to look, as a share of it. */
  reach: number;
  /** How many times the typical tick a tick must hold to count. */
  minRatio: number;
  /** The least persistence a wall must have to be named. */
  minPersist: number;
  /** Ticks of gap allowed inside one wall. */
  joinTicks: number;
}
export const WALL_DEFAULTS: Readonly<WallOptions> = Object.freeze({ perSide: 3, reach: 0.03, minRatio: 4, minPersist: 0.6, joinTicks: 2 });

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function findWalls(v: CommittedView | null, mid: number, o: WallOptions = WALL_DEFAULTS): Wall[] {
  if (!v || !(v.tick > 0) || !(mid > 0)) return [];
  const n = Math.min(v.wall.length, v.weight.length);
  const b0 = Math.max(0, Math.floor(mid * (1 - o.reach) / v.tick) - v.origin), b1 = Math.min(n - 1, Math.ceil(mid * (1 + o.reach) / v.tick) - v.origin);
  if (b1 <= b0) return [];
  const sizes: number[] = [];
  for (let b = b0; b <= b1; b++) if (v.wall[b]! > 0) sizes.push(v.wall[b]!);
  const typical = median(sizes);
  if (!(typical > 0)) return [];
  const bar = typical * o.minRatio, midBin = mid / v.tick - v.origin;
  const walls: Wall[] = [];
  let run: { first: number; last: number; usd: number; px: number; w: number; top: number } | null = null;
  const close = (): void => {
    if (!run) return;
    const price = run.px / run.usd, side: WallSide = price < mid ? 'bid' : 'ask';
    // A run that straddles the price is the touch itself, not a wall on one side.
    if (!(run.first - 0.5 < midBin && midBin < run.last + 0.5)) {
      walls.push({ side, price, lo: (run.first + v.origin - 0.5) * v.tick, hi: (run.last + v.origin + 0.5) * v.tick, usd: run.usd, persistence: run.w / run.usd, ratio: run.top / typical });
    }
    run = null;
  };
  for (let b = b0; b <= b1; b++) {
    const usd = v.wall[b]!;
    if (!(usd >= bar)) { if (run && b - run.last > o.joinTicks) close(); continue; }
    const px = (b + v.origin) * v.tick;
    if (run && (b - run.last > o.joinTicks || (px - mid) * ((run.px / run.usd) - mid) < 0)) close();
    if (!run) run = { first: b, last: b, usd: 0, px: 0, w: 0, top: 0 };
    run.last = b; run.usd += usd; run.px += px * usd; run.w += usd * v.weight[b]!; run.top = Math.max(run.top, usd);
  }
  close();
  const kept = walls.filter(w => w.persistence >= o.minPersist);
  const top = (side: WallSide): Wall[] => kept.filter(w => w.side === side).sort((a, b) => b.usd - a.usd).slice(0, o.perSide);
  return [...top('bid'), ...top('ask')];
}

/** What became of a wall that was named and is gone: pulled while the price was away from it, or traded through (taken). */
export type WallEnd = 'pulled' | 'taken';
export interface TrackedWall extends Wall { since: number }
export interface GoneWall { side: WallSide; price: number; usd: number; end: WallEnd; at: number }

/**
 * Keeps each named wall's age (since it was first named, matched by price within `matchTicks` ticks) and what became of the ones that went:
 * a wall gone while the price stayed on its side was pulled; one the price reached or crossed was taken. A gone wall is kept `keepMs`.
 */
export class WallTracker {
  #live: TrackedWall[] = [];
  #gone: GoneWall[] = [];
  #key = '';
  constructor(readonly matchTicks = 3, readonly keepMs = 90_000) {}

  /** `resting(lo, hi)`: the dollars resting in [lo, hi] now, to tell a wall that is gone from one that only dropped out of the named few. */
  update(key: string, walls: readonly Wall[], mid: number, tick: number, now: number, resting: (lo: number, hi: number) => number): { live: readonly TrackedWall[]; gone: readonly GoneWall[] } {
    if (key !== this.#key) { this.#key = key; this.#live = []; this.#gone = []; }
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= this.matchTicks * tick;
    const next: TrackedWall[] = walls.map(w => {
      const was = this.#live.find(l => l.side === w.side && near(l.price, w.price));
      return { ...w, since: was ? was.since : now };
    });
    for (const l of this.#live) {
      if (next.some(w => w.side === l.side && near(w.price, l.price))) continue;
      // Taken when the price came to it (within a tick) or past it; otherwise pulled.
      const reached = l.side === 'bid' ? mid <= l.hi + tick : mid >= l.lo - tick;
      // A wall still mostly standing (outranked by bigger ones, or a dip in its persistence) is neither: it is dropped quietly.
      if (!reached && resting(l.lo, l.hi) >= 0.5 * l.usd) continue;
      this.#gone.push({ side: l.side, price: l.price, usd: l.usd, end: reached ? 'taken' : 'pulled', at: now });
    }
    this.#gone = this.#gone.filter(g => now - g.at < this.keepMs);
    this.#live = next;
    return { live: this.#live, gone: this.#gone };
  }
}

/** The dollars resting in [lo, hi] in a Committed Book view (0 without one). */
export function restingIn(v: CommittedView | null, lo: number, hi: number): number {
  if (!v || !(v.tick > 0)) return 0;
  const b0 = Math.max(0, Math.ceil(lo / v.tick) - v.origin), b1 = Math.min(v.wall.length - 1, Math.floor(hi / v.tick) - v.origin);
  let s = 0;
  for (let b = b0; b <= b1; b++) s += v.wall[b]!;
  return s;
}
