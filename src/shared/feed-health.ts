/**
 * Whether a feed's trades, and its book, are alive, each judged on its own. One socket often carries both, so a book that keeps moving says
 * nothing about trades that were refused or stopped, and a heartbeat says nothing about either.
 *
 * Silence alone proves little: a small coin goes minutes without a trade. So the rule is, in order:
 *  1. The exchange's own word: a subscription it refuses is dead at once, and one it does not answer in `TRADE_ACK_MS` is too.
 *  2. Silence, measured against this market's own recent pace (`Cadence`): several times its longest recent wait, and never under a minute.
 *  3. A market too quiet to have a pace is never called dead for being quiet: its subscription is only asked for again now and then, and it
 *     is the answer to that which is judged.
 * What is dead is asked for again on the socket it has, with pauses that grow and vary, so the book beside it is not lost.
 */

/** Events closer together than this count as one: a burst is not a pace. */
const TOGETHER_MS = 1_000;
/** How many waits the pace is judged on. */
const WAITS = 256;

/** How often something comes: the waits between events, kept across reconnects (the pace is the market's, not the connection's). */
export class Cadence {
  readonly #waits: number[] = [];
  #next = 0; #at = 0;
  /** Something came at `now`; true when it ended a wait that counts. */
  mark(now: number): boolean {
    if (!this.#at || now < this.#at) { this.#at = now; return false; }
    const wait = now - this.#at;
    if (wait < TOGETHER_MS) return false;
    this.#waits[this.#next] = wait; this.#next = (this.#next + 1) % WAITS; this.#at = now;
    return true;
  }
  /** The time until the next event is no wait of the market's (a reconnect, a frozen page): it is not counted. */
  pause(): void { this.#at = 0; }
  /** Whether enough came to speak of a pace at all. */
  get known(): boolean { return this.#waits.length >= 3; }
  /**
   * How long a silence is beyond anything this pace explains: twenty mean waits (a random arrival waits that long once in half a billion) or
   * four times the longest one seen, whichever is more; never under `least`, and never under `early` until twenty waits over `span` are held.
   */
  limit(least: number, early: number, span = 120_000): number {
    let sum = 0, longest = 0;
    for (const w of this.#waits) { sum += w; if (w > longest) longest = w; }
    const n = this.#waits.length;
    return Math.max(n >= 20 && sum >= span ? least : early, n ? 20 * sum / n : 0, 4 * longest);
  }
}

/**
 * The silence after which a book is taken for frozen, by its own pace: half a minute at the least, `early` while the pace is still being learnt.
 */
export const BOOK_SILENCE_EARLY_MS = 300_000, BOOK_SILENCE_EARLY_MOST_MS = 1_800_000;
export const bookLimit = (pace: Cadence, early = BOOK_SILENCE_EARLY_MS): number => pace.limit(30_000, early, 30_000);

/** How long an exchange may take to answer a subscription (measured 2026-12-21: 0.03 to 1.3 s on all eight). */
export const TRADE_ACK_MS = 15_000;
/** The least silence that is ever called dead, and the least while the pace is still being learnt. */
export const TRADE_SILENCE_MS = 60_000, TRADE_SILENCE_EARLY_MS = 300_000;
/** A market with no pace has its subscription checked after this long without a trade, then after twice as long each time, up to the most. */
export const TRADE_CHECK_MS = 90_000, TRADE_CHECK_MOST_MS = 1_800_000;
/** The pause before dead trades are asked for again: this, doubling to the most, a quarter more or less at random. */
const RETRY_MS = 10_000, RETRY_MOST_MS = 300_000;
/** After this many unanswered tries on one socket a new socket is opened, once: the book is given up for a moment only when nothing else helped. */
const TRIES_BEFORE_REOPEN = 3;

/** A quarter more or less at random, so that feeds that failed together do not come back together. */
export const jittered = (ms: number, random: () => number = Math.random): number => ms * (0.75 + random() * 0.5);

/** `waiting`: subscribed, not proven yet; `live`: proven; `down`: refused, unanswered or silent beyond the market's pace. */
export type TradesState = 'waiting' | 'live' | 'down';
/** What to do now: ask for the trades again on this socket, or open a new one. */
export type TradesAction = { do: 'ask' } | { do: 'reopen'; reason: string };

/** The life of one connector's trades. It owns no socket and no timer: the connector says what came, and does what `check` answers. */
export class TradeWatch {
  state: TradesState = 'waiting';
  /** Why the trades are down (null while they are not). */
  trouble: string | null = null;
  readonly #pace = new Cadence();
  /** When a trade last came, when the subscription was asked for (0: answered), and from when silence is counted. */
  #lastTrade = 0; #askedAt = 0; #from = 0;
  /** Only a trade proves the trades live: after a silence no answer explains, or where the answer is weak. */
  #needsTrade: boolean;
  #refused = false; #tries = 0; #nextAt = 0; #reopened = false; #checks = 0;

  /**
   * `alone`: the socket carries nothing else, so asking again means a new socket. `weak`: the exchange's answer proves the connection and not
   * the trades (Binance repeats back even the name of a market that does not exist), so a trade is waited for before any time is counted.
   */
  constructor(readonly alone = false, readonly weak = false, private readonly random: () => number = Math.random) { this.#needsTrade = weak; }

  /** A connection opened and subscribed. Trades that were down stay so until they are proven. */
  opened(now: number): void {
    this.#askedAt = this.#from = now; this.#pace.pause(); this.#refused = false;
    if (this.weak) this.#needsTrade = true;
    this.state = this.trouble === null ? 'waiting' : 'down';
    if (this.state === 'down') this.#later(now);
  }
  /** The exchange confirmed the subscription, or sent its recent trades again (which shows the channel, not that the market trades). */
  answered(now: number): void {
    if (!this.#askedAt && this.state === 'live') return;
    this.#askedAt = 0;
    if (this.#needsTrade) return;
    if (this.state !== 'live') this.#from = now;
    this.#live();
  }
  /** A trade came. */
  traded(now: number): void {
    this.#lastTrade = this.#from = now; this.#askedAt = 0; this.#pace.mark(now);
    this.#needsTrade = false; this.#tries = this.#checks = 0; this.#reopened = false;
    this.#live();
  }
  /** The exchange refused the subscription. */
  refuse(reason: string, now: number): void { this.#refused = true; this.#askedAt = 0; this.#down(reason); this.#later(now); }
  /** The page or the loop stood still: the time until now is not the market's silence. */
  stalled(now: number): void { this.#pace.pause(); this.#from = Math.max(this.#from, now); if (this.#askedAt) this.#askedAt = now; }

  /** One look, while the connection is live. */
  check(now: number): TradesAction | null {
    if (this.#askedAt && now - this.#askedAt > TRADE_ACK_MS) {
      this.#askedAt = 0;
      if (this.state !== 'down') { this.#down('trades: subscription not answered'); this.#nextAt = now; }
    }
    if (this.state === 'down') return now >= this.#nextAt ? this.#again(now) : null;
    if (this.#askedAt) return null;
    const silent = now - this.#from;
    if (this.#pace.known) {
      const limit = this.#pace.limit(TRADE_SILENCE_MS, TRADE_SILENCE_EARLY_MS);
      if (silent <= limit) return null;
      this.#needsTrade = true; this.#down(`trades: none for ${Math.round(silent / 1000)} s`);
      return this.#again(now);
    }
    // A stream of its own that a trade has proven is only opened anew after the longest wait: that costs the trades of the moment, and its
    // connection is watched by its own answers meanwhile. Asking on a shared socket costs nothing.
    if (silent <= (this.alone && !this.#needsTrade ? TRADE_CHECK_MOST_MS : Math.min(TRADE_CHECK_MOST_MS, TRADE_CHECK_MS * 2 ** this.#checks))) return null;
    this.#checks++; this.#from = now;
    if (this.alone) return { do: 'reopen', reason: 'trades: none yet' };
    this.#askedAt = now;
    return { do: 'ask' };
  }
  /** Up to when the trades are known to have been listened to, while they are not live: their last one. 0: none came. */
  get lastTrade(): number { return this.#lastTrade; }

  #live(): void { this.state = 'live'; this.trouble = null; this.#refused = false; this.#tries = 0; }
  #down(reason: string): void { this.state = 'down'; this.trouble = reason.slice(0, 160); }
  #later(now: number): void { this.#nextAt = now + jittered(Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** Math.min(this.#tries++, 5)), this.random); }
  #again(now: number): TradesAction {
    const tried = this.#tries; this.#later(now);
    if (this.alone) return { do: 'reopen', reason: this.trouble ?? 'trades down' };
    // A new socket would be refused the same; one whose trades went silent may only have met a bad server.
    if (!this.#refused && !this.#reopened && tried >= TRIES_BEFORE_REOPEN) { this.#reopened = true; return { do: 'reopen', reason: this.trouble ?? 'trades down' }; }
    this.#askedAt = now;
    return { do: 'ask' };
  }
}
