/**
 * Ryuu (2026-12-10, Epic 2 item 1): the Committed Book. Each canonical price tick of the live book carries how long its wall has stood and how
 * much of it was pulled without trading; its weight (0..1) is high for a wall that has stood and is not flickering. "Persistent only" draws
 * the book by that weight, so walls that come and go fade. Words: persistent / flickering; it describes the book, not anyone's intent.
 *
 *  - `persistenceUpdate` is the TypeScript twin of crates/hlm-kernels `persistence_update` (same steps, same order; the parity test checks).
 *  - `PersistenceBook` owns the fixed arrays: `BINS` ticks on a canonical grid (a tick is a fixed step for the coin, `canonicalTick`, never the
 *    view's grouping), anchored to an integer tick index. When the price walks out of the middle half the arrays shift by whole ticks, so a
 *    wall keeps its age when the chart scrolls or the rows are grouped differently. Memory never grows: four Float32Arrays of BINS.
 */
export function persistenceUpdate(age: Float32Array, prev: Float32Array, churn: Float32Array, cur: ArrayLike<number>, traded: ArrayLike<number>, dt: number, decay: number, fullAge: number): Float32Array {
  const n = Math.min(age.length, prev.length, churn.length, cur.length, traded.length), w = new Float32Array(n);
  const f = Math.fround, fdt = f(dt), fdecay = f(decay), ffull = f(fullAge);
  for (let i = 0; i < n; i++) {
    const c = cur[i]! > 0 ? f(cur[i]!) : 0, p = prev[i]!, tr = traded[i]! > 0 ? f(traded[i]!) : 0;
    const removed = p > c ? f(p - c) : 0, pulled = removed > tr ? f(removed - tr) : 0;
    const ch = f(f(churn[i]! * fdecay) + pulled);
    const a = c <= 0 || pulled > f(0.5 * p) ? 0 : f(age[i]! + fdt);
    const wall = c > p ? c : p, ratio = wall > 0 ? f(ch / wall) : 0;
    const held = ffull > 0 ? Math.min(1, f(a / ffull)) : 1;
    w[i] = c > 0 ? f(held * Math.max(0, f(1 - ratio))) : 0;
    age[i] = a; prev[i] = c; churn[i] = ch;
  }
  return w;
}

/** A kernel with the update's signature (the WASM one, or the twin). */
export type PersistenceKernel = typeof persistenceUpdate;

/** A fixed tick for a coin at this price: 1, 2 or 5 × 10^k, about 1 bp of it (so BTC at $90k ticks $10, a $0.50 coin $0.00005). */
export function canonicalTick(price: number): number {
  if (!(price > 0)) return 1;
  const x = price * 1e-4, k = Math.pow(10, Math.floor(Math.log10(x))), r = x / k;
  return (r >= 5 ? 5 : r >= 2 ? 2 : 1) * k;
}

export const BINS = 4096, DECAY_PER_S = 0.95, FULL_AGE_S = 30;

export class PersistenceBook {
  readonly age = new Float32Array(BINS);
  readonly prev = new Float32Array(BINS);
  readonly churn = new Float32Array(BINS);
  weight = new Float32Array(BINS);
  readonly #cur = new Float32Array(BINS);
  readonly #traded = new Float32Array(BINS);
  tick = 0;
  /** The tick index of bin 0. */
  origin = 0;
  #at = 0;
  #key = '';

  constructor(private kernel: PersistenceKernel = persistenceUpdate) {}
  setKernel(kernel: PersistenceKernel): void { this.kernel = kernel; }
  /** What the page needs to draw by it (copies: the arrays here keep changing). */
  view(): CommittedView { return { tick: this.tick, origin: this.origin, weight: this.weight.slice(), wall: this.prev.slice() }; }

  /** Start again (a new coin or market): every wall's age is of the book it was. */
  reset(key: string, mid: number): void {
    this.#key = key; this.tick = canonicalTick(mid); this.origin = Math.round(mid / this.tick) - BINS / 2; this.#at = 0;
    this.age.fill(0); this.prev.fill(0); this.churn.fill(0); this.weight.fill(0);
  }

  /** The bin of a price, or −1 outside the window. */
  binOf(price: number): number { const b = Math.round(price / this.tick) - this.origin; return b >= 0 && b < BINS ? b : -1; }

  /** Move the window by whole ticks so `mid` is in its middle half again; what stays in the window keeps its state. */
  #anchor(mid: number): void {
    const b = Math.round(mid / this.tick) - this.origin;
    if (b >= BINS / 4 && b < (BINS * 3) / 4) return;
    const shift = b - BINS / 2;
    for (const a of [this.age, this.prev, this.churn, this.weight]) {
      if (Math.abs(shift) >= BINS) a.fill(0);
      else if (shift > 0) { a.copyWithin(0, shift); a.fill(0, BINS - shift); }
      else { a.copyWithin(-shift, 0, BINS + shift); a.fill(0, 0, -shift); }
    }
    this.origin += shift;
  }

  /**
   * One update from the levels now (`levels`: price, USD pairs, any side; each counted at its tick) and the trades since the last one (`trades`:
   * price, USD pairs). `key` names the coin and market: another one resets.
   */
  update(key: string, mid: number, levels: ArrayLike<number>, trades: ArrayLike<number>, now: number): Float32Array {
    if (key !== this.#key || !(this.tick > 0)) this.reset(key, mid);
    this.#anchor(mid);
    this.#cur.fill(0); this.#traded.fill(0);
    for (let i = 0; i + 1 < levels.length; i += 2) { const b = this.binOf(levels[i]!); if (b >= 0 && levels[i + 1]! > 0) this.#cur[b]! += levels[i + 1]!; }
    for (let i = 0; i + 1 < trades.length; i += 2) { const b = this.binOf(trades[i]!); if (b >= 0 && trades[i + 1]! > 0) this.#traded[b]! += trades[i + 1]!; }
    const dt = this.#at ? Math.min(10, Math.max(0, (now - this.#at) / 1000)) : 0;
    this.#at = now;
    this.weight = this.kernel(this.age, this.prev, this.churn, this.#cur, this.#traded, dt, Math.pow(DECAY_PER_S, dt), FULL_AGE_S);
    return this.weight;
  }

  /** The weight of the walls inside [lo, hi): their USD-weighted mean, 1 where nothing is known (never hides what it cannot judge). */
  weightIn(lo: number, hi: number): number {
    let s = 0, u = 0;
    const b0 = Math.max(0, Math.round(lo / this.tick) - this.origin), b1 = Math.min(BINS - 1, Math.round(hi / this.tick) - this.origin);
    for (let b = b0; b <= b1; b++) { const v = this.prev[b]!; if (v > 0) { s += v * this.weight[b]!; u += v; } }
    return u > 0 ? s / u : 1;
  }
}

/** The Committed Book as the page holds it: the grid, each tick's weight and its wall (displayed USD at the last update). */
export interface CommittedView { tick: number; origin: number; weight: Float32Array; wall: Float32Array }

let latest: CommittedView | null = null, latestAt = 0;
export function setCommitted(v: CommittedView): void { latest = v; latestAt = Date.now(); }
/** The USD-weighted weight of the walls in [lo, hi) from the latest view; 1 when there is none or it is stale (nothing is dimmed unknowingly). */
export function committedWeightIn(lo: number, hi: number, v: CommittedView | null = Date.now() - latestAt < 5_000 ? latest : null): number {
  if (!v || !(v.tick > 0)) return 1;
  const b0 = Math.max(0, Math.ceil(lo / v.tick - 0.5) - v.origin), b1 = Math.min(v.weight.length - 1, Math.ceil(hi / v.tick - 0.5) - 1 - v.origin);
  let s = 0, u = 0;
  for (let b = b0; b <= b1; b++) { const w = v.wall[b]!; if (w > 0) { s += w * v.weight[b]!; u += w; } }
  return u > 0 ? s / u : 1;
}
const KEY = 'ryuu-committed';
/** Liquidity: All (false) or Persistent only (true), kept per browser. */
export function persistentOnly(): boolean { try { return globalThis.localStorage?.getItem(KEY) === '1'; } catch { return false; } }
export function setPersistentOnly(on: boolean): void { try { globalThis.localStorage?.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ } }
