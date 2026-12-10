/**
 * Ryuu (2026-12-10, Epic 2 item 2): iceberg refill and efficiency at an absorption price. While market orders trade into one price on one
 * venue, that same venue's displayed size at that price is sampled: each time it falls and then comes back while the price still trades there
 * is a refill; how far it fell in all is the drop. Efficiency = traded ÷ drop: about 1 when what traded was what was shown, above 1 when more
 * traded than the display ever lost (size reloading that was not shown). A drop near zero (under 2 % of what traded) is not divided by: it is
 * read as "hidden reload" outright. Only the fill's own venue is read, never another venue's book. A description of the book, not of intent.
 */
export interface IcebergEpisode {
  id: string; side: 'buy' | 'sell'; price: number; t0: number; t1: number;
  /** USD traded at the price on this venue. */
  traded: number;
  /** USD the displayed size fell by, summed over every fall. */
  drop: number;
  /** Times the displayed size came back after falling. */
  refills: number;
  /** traded ÷ drop, or null when the drop is too small to divide by (`hidden`). */
  eff: number | null;
  hidden: boolean;
}

interface Watch { id: string; side: 'buy' | 'sell'; price: number; t0: number; t1: number; traded: number; last: number | null; drop: number; refills: number; falling: boolean }

/** Under this share of what traded, a drop is "no visible drop": hidden size reloading. */
export const HIDDEN_DROP = 0.02;

/** Efficiency of an episode: null (hidden reload) when the drop is under HIDDEN_DROP of what traded. */
export function efficiency(traded: number, drop: number): number | null {
  return traded > 0 && drop > HIDDEN_DROP * traded ? traded / drop : null;
}

/**
 * The tracker the engine feeds: `fill` for each fill (taker side, price, USD), `sample` with a reader of the fill venue's displayed size, `take`
 * for the episodes closed since. Bounded: at most `maxWatch` prices watched at once (the oldest closes first) and `maxOut` episodes waiting.
 */
export class IcebergTracker {
  readonly #watch = new Map<string, Watch>();
  #out: IcebergEpisode[] = [];
  #sampledAt = -Infinity;
  constructor(readonly floorUsd = 25_000, readonly holdMs = 2_000, readonly maxWatch = 64, readonly maxOut = 256, readonly everyMs = 200) {}

  fill(id: string, side: 'buy' | 'sell', price: number, usd: number, t: number, displayed: number | null): void {
    if (!(price > 0 && usd > 0)) return;
    const key = `${id}|${side}|${price}`;
    let w = this.#watch.get(key);
    if (!w) {
      if (this.#watch.size >= this.maxWatch) { const oldest = this.#watch.keys().next().value!; this.#close(this.#watch.get(oldest)!); this.#watch.delete(oldest); }
      w = { id, side, price, t0: t, t1: t, traded: 0, last: displayed, drop: 0, refills: 0, falling: false };
      this.#watch.set(key, w);
    }
    w.traded += usd; w.t1 = Math.max(w.t1, t);
    if (w.last === null && displayed !== null) w.last = displayed;
  }

  /** Read each watched price's displayed USD on its own venue (`read`: null when that book cannot say), at most every `everyMs`. */
  sample(read: (id: string, side: 'buy' | 'sell', price: number) => number | null, now: number): void {
    if (now - this.#sampledAt < this.everyMs) return;
    this.#sampledAt = now;
    for (const [key, w] of this.#watch) {
      const d = read(w.id, w.side, w.price);
      if (d !== null && Number.isFinite(d)) {
        if (w.last !== null) {
          if (d < w.last) { w.drop += w.last - d; w.falling = true; }
          else if (d > w.last && w.falling) { w.refills++; w.falling = false; }
        }
        w.last = d;
      }
      if (now - w.t1 > this.holdMs) { this.#close(w); this.#watch.delete(key); }
    }
  }

  #close(w: Watch): void {
    if (w.traded < this.floorUsd) return;
    const eff = efficiency(w.traded, w.drop);
    this.#out.push({ id: w.id, side: w.side, price: w.price, t0: w.t0, t1: w.t1, traded: w.traded, drop: w.drop, refills: w.refills, eff, hidden: eff === null });
    if (this.#out.length > this.maxOut) this.#out.splice(0, this.#out.length - this.maxOut);
  }

  take(): IcebergEpisode[] { const out = this.#out; this.#out = []; return out; }
  get watching(): number { return this.#watch.size; }
}

// --- The page's side: the latest episodes, for the absorption marks' hover -------------------------------------------------------------------

const KEEP = 2_000;
let episodes: IcebergEpisode[] = [];
export function addEpisodes(list: readonly IcebergEpisode[]): void {
  episodes.push(...list);
  if (episodes.length > KEEP) episodes = episodes.slice(episodes.length - KEEP);
}
/** The episode of a mark: same venue, side and price, its time inside the episode's (with 1 s either side). */
export function episodeFor(id: string, side: 'buy' | 'sell', price: number, t: number, list: readonly IcebergEpisode[] = episodes): IcebergEpisode | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i]!;
    if (e.id === id && e.side === side && Math.abs(e.price - price) <= price * 1e-9 && t >= e.t0 - 1_000 && t <= e.t1 + 1_000) return e;
  }
  return null;
}
