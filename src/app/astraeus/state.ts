/**
 * Ryuu Capital (2026-12-06): Astraeus Alerts' decisions, with no DOM and no clock of their own (tests/ryuu-alerts.test.mts).
 *
 * The terminal's own rules find each unusual thing (a wall that appears or is pulled, a burst of taker flow, a candle that closed with a large
 * net delta, an unusual change in open interest; sound/alerts.ts) and a cascade of liquidations is added up here (`Cascades`). Each is a
 * signal. One signal is news; several different kinds of them on one coin within a short while is a market in an unusual state, and that is
 * the rare alert (`MarketState`). It says what happened, never what to do: no direction to trade, no entry, no target.
 */

export type SignalType = 'flow' | 'wall' | 'bars' | 'oi' | 'liq' | 'depth';
export interface Signal { at: number; type: SignalType; side: 'buy' | 'sell' | null; text: string }

/** Words for each kind, as the market-state alert lists them. */
export const TYPE_WORDS: Readonly<Record<SignalType, string>> = { flow: 'taker flow burst', wall: 'order-book wall', bars: 'heavy candle delta', oi: 'open interest jump', liq: 'liquidation cascade', depth: 'book imbalance' };

export const STATE_PARAMS = Object.freeze({
  /** The signals looked at together. */
  windowMs: 15 * 60_000,
  /** Different kinds needed among them. */
  need: 3,
  /** After one market-state alert, the next waits at least this long. */
  coolMs: 60 * 60_000,
});

export interface StateAlert { at: number; types: SignalType[]; count: number; lean: 'buy' | 'sell' | 'mixed' }

/** Several different kinds of signal within `windowMs`: the market is in an unusual state. */
export class MarketState {
  #recent: Signal[] = [];
  #last = Number.NEGATIVE_INFINITY;
  constructor(private p: { windowMs: number; need: number; coolMs: number } = STATE_PARAMS) {}

  add(sig: Signal): StateAlert | null {
    this.#recent = this.#recent.filter(s => sig.at - s.at <= this.p.windowMs);
    this.#recent.push(sig);
    const types = [...new Set(this.#recent.map(s => s.type))];
    if (types.length < this.p.need || sig.at - this.#last < this.p.coolMs) return null;
    this.#last = sig.at;
    let buy = 0, sell = 0;
    for (const s of this.#recent) { if (s.side === 'buy') buy++; else if (s.side === 'sell') sell++; }
    const lean = buy >= 2 * Math.max(1, sell) ? 'buy' : sell >= 2 * Math.max(1, buy) ? 'sell' : 'mixed';
    return { at: sig.at, types, count: this.#recent.length, lean };
  }

  reset(): void { this.#recent = []; this.#last = Number.NEGATIVE_INFINITY; }
}

/** The market-state alert as a sentence: what happened, and that it is not a call. */
export function stateText(coin: string, a: StateAlert): string {
  const lean = a.lean === 'buy' ? ' Pressure leaned to buyers.' : a.lean === 'sell' ? ' Pressure leaned to sellers.' : ' Pressure was two-sided.';
  return `Abnormal market state on ${coin}: ${a.count} unusual signals in ${Math.round(STATE_PARAMS.windowMs / 60_000)} min (${a.types.map(t => TYPE_WORDS[t]).join(', ')}).${lean} Not a trade call.`;
}

export const CASCADE_PARAMS = Object.freeze({
  /** Liquidations of one side added up over this long. */
  windowMs: 10_000,
  /** A side that cascaded is quiet for this long. */
  coolMs: 2 * 60_000,
  /** BTC-sized total that counts as a cascade (scaled to the coin on screen by the caller). */
  usd: 5_000_000,
});

export interface Cascade { side: 'long' | 'short'; usd: number; n: number }

/** Liquidations of one side that add up to `min` dollars within `windowMs` of each other, as they arrive. */
export class Cascades {
  #items: { at: number; side: 'long' | 'short'; usd: number }[] = [];
  #cool: Record<'long' | 'short', number> = { long: Number.NEGATIVE_INFINITY, short: Number.NEGATIVE_INFINITY };
  constructor(private p: { windowMs: number; coolMs: number } = CASCADE_PARAMS) {}

  add(now: number, side: 'long' | 'short', usd: number, min: number): Cascade | null {
    this.#items = this.#items.filter(i => now - i.at <= this.p.windowMs);
    this.#items.push({ at: now, side, usd });
    if (now - this.#cool[side] < this.p.coolMs) return null;
    const mine = this.#items.filter(i => i.side === side), total = mine.reduce((a, i) => a + i.usd, 0);
    if (total < min) return null;
    this.#cool[side] = now;
    this.#items = this.#items.filter(i => i.side !== side);
    return { side, usd: total, n: mine.length };
  }

  reset(): void { this.#items = []; this.#cool = { long: Number.NEGATIVE_INFINITY, short: Number.NEGATIVE_INFINITY }; }
}
