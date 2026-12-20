/**
 * Ryuu (2026-12-20, owner: "Yes for footprint and CVD"): the footprint, CVD and delta of a replay older than the recordings, from Binance's
 * public daily trade files (data.binance.vision): `data/spot/daily/aggTrades/<SYMBOL>/<SYMBOL>-aggTrades-<YYYY-MM-DD>.zip` and
 * `data/futures/um/daily/aggTrades/...`. They hold the same aggregate trades the live connectors read from Binance's `@aggTrade` streams
 * (shared/venues.ts `BinanceTrades`), one row each, oldest first; this file turns a row into the trade the live connector would have made of
 * it, and `VisionBook` puts them through the same recorders the live engine does (shared/engine.ts `#take`): the footprint, the flow and the
 * market orders built from the fills. What a replayed candle shows is then what the live recorder would have recorded.
 *
 * Measured 2026-12-20 against the live recorder's hour file for 2026-12-19 12:00-13:00 UTC (history service, the last 48 hours): Binance
 * USD-M BTCUSDT 47,281 rows, bought $103,986,246.75 and sold $139,387,769.06 from the file, $103,986,246.65 and $139,387,768.93 recorded;
 * spot 36,508 rows, delta $1,928,919.60 from the file, $1,928,919.55 recorded. The worst minute's delta differed by $0.10 (the recorder keeps
 * its minutes in 32-bit floats). tests/vision.test.mts holds five of those minutes.
 *
 * The files: CORS `*`, served by CloudFront from S3. A day's file is published the next morning (2026-12-18's at 07:21 UTC on the 19th), so
 * today's and, before then, yesterday's answer 404. BTCUSDT on 2026-12-18: 32.5 MB (futures) and 20.8 MB (spot) zipped, 178 MB and 127 MB of
 * text. One deflate stream a day: an hour late in the day can only be reached by reading the day up to it, so a day is read from its start,
 * as far as the replay needs and no further (`readVisionDay`), and the rest is read on when the replay gets there.
 *
 * The rows: futures `agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker` with that header and times in
 * milliseconds; spot without a header, times in microseconds since 2025-01-01 (milliseconds before), and an eighth column `is_best_match`.
 */
import { FootprintRecorder, type TradeLike } from './footprint.ts';
import { FlowRecorder, type FlowMinutesFrame } from './flow.ts';
import { OrderBuilder } from './orders.ts';

export const VISION_BASE = 'https://data.binance.vision/data';
export const DAY_MS = 86_400_000;
const MINUTE = 60_000;

/** Which file a market's trades are in: Binance's spot book (`binancespot:`) or its USD-M futures (`binance:`). */
export type VisionMarket = 'spot' | 'futures';
/** A market the files can answer for: its instrument id, its file, its symbol there, and its connector's unit (coins per listed unit). */
export interface VisionInstrument { id: string; market: VisionMarket; symbol: string; unit: number }

/** The market of a chart instrument id, or null for one Binance publishes no such file for (every other venue, and COIN-M). */
export function visionInstrument(id: string, unit = 1): VisionInstrument | null {
  const m = /^(binance|binancespot):([A-Z0-9]{2,30})$/.exec(id);
  if (!m) return null;
  const symbol = m[2]!;
  // USD-M only: COIN-M symbols are per contract (BTCUSD_PERP) and are left out by the pattern (no underscore).
  if (m[1] === 'binance' && !/(USDT|USDC)$/.test(symbol)) return null;
  return { id, market: m[1] === 'binance' ? 'futures' : 'spot', symbol, unit: unit > 0 ? unit : 1 };
}

/** The UTC day's file of a market. */
export function visionUrl(inst: Pick<VisionInstrument, 'market' | 'symbol'>, day: number): string {
  const date = new Date(day).toISOString().slice(0, 10), sym = encodeURIComponent(inst.symbol);
  return `${VISION_BASE}/${inst.market === 'futures' ? 'futures/um' : 'spot'}/daily/aggTrades/${sym}/${sym}-aggTrades-${date}.zip`;
}

/** A row as the live connector turns the stream's message into a trade (`BinanceTrades.onMessage`, `MarketConnector.emitTrade`). */
export interface VisionTrade { instrumentId: string; tradeId: string; side: 'buy' | 'sell'; price: number; notionalUsd: number; sourceTimestamp: number; agg: number }

/**
 * One line of a file as a trade, or null for the header, a blank line or one that does not read. Times in microseconds (spot from 2025) are
 * taken to the millisecond, as the stream stamps them. `is_buyer_maker` true: the taker sold. The price and the amount go through the
 * connector's unit (a "1000PEPE" listing is a thousand coins); the dollars are the listed price times the listed amount, as live.
 */
export function visionTrade(line: string, inst: VisionInstrument): VisionTrade | null {
  // agg id, price, quantity, first id, last id, time, buyer maker (, best match)
  const c1 = line.indexOf(','); if (c1 < 1) return null;
  const c2 = line.indexOf(',', c1 + 1), c3 = line.indexOf(',', c2 + 1), c4 = line.indexOf(',', c3 + 1), c5 = line.indexOf(',', c4 + 1), c6 = line.indexOf(',', c5 + 1);
  if (c6 < 0) return null;
  const agg = Number(line.slice(0, c1)), price = Number(line.slice(c1 + 1, c2)), qty = Number(line.slice(c2 + 1, c3));
  let t = Number(line.slice(c5 + 1, c6));
  if (!Number.isFinite(agg) || !(price > 0) || !(qty > 0) || !(t > 0)) return null;
  if (t > 1e14) t = Math.floor(t / 1000);
  const c7 = line.indexOf(',', c6 + 1), maker = line.slice(c6 + 1, c7 < 0 ? line.length : c7).trim().toLowerCase();
  if (maker !== 'true' && maker !== 'false') return null;
  const unit = inst.unit;
  return { instrumentId: inst.id, tradeId: String(agg), side: maker === 'true' ? 'sell' : 'buy', price: price / unit, notionalUsd: price * qty, sourceTimestamp: t, agg };
}

/**
 * The trades of a market put through the live engine's recorders (shared/engine.ts `#take` and `#record`): the footprint by price row with its
 * size statistics, the flow by second, and the market orders built from the fills (`OrderBuilder`, whose orders count in the statistics). The
 * minutes are kept for as long as the book is (no retention: a replay's days, however old).
 */
export class VisionBook {
  readonly footprints = new FootprintRecorder(null, () => Date.now(), Infinity);
  readonly flows = new FlowRecorder(null, () => Date.now(), Infinity, Infinity);
  readonly #orders = new OrderBuilder(() => 0);
  /** The newest agg id taken per market: a file read again from its start (a stream that broke) skips what is in already. */
  readonly #last = new Map<string, number>();
  /** Each market's trades reach this far without a gap (ms; every trade before it is in): the end of its contiguous run of rows. */
  readonly #through = new Map<string, number>();

  /** Rows of one market in file order. Returns how many were new. */
  add(trades: readonly VisionTrade[]): number {
    if (!trades.length) return 0;
    const id = trades[0]!.instrumentId, last = this.#last.get(id) ?? -1;
    const fresh = trades.filter(tr => tr.agg > last);
    if (!fresh.length) return 0;
    this.flows.ingest(fresh as readonly TradeLike[]);
    this.footprints.ingest(fresh as readonly TradeLike[]);
    // A fill joins its order by the trade's own clock: Binance's fills of one order share its millisecond and side (`venueOrderKey` none).
    for (const tr of fresh) this.#orders.add([tr], tr.sourceTimestamp);
    const end = fresh[fresh.length - 1]!;
    this.footprints.countOrders(this.#orders.drain(false, end.sourceTimestamp));
    this.#last.set(id, end.agg);
    return fresh.length;
  }

  /** The orders still open are complete (the file ended, or its reading paused where the replay is). */
  settle(): void { this.footprints.countOrders(this.#orders.drain(true)); }

  /** Everything of `id` before `t` is in (a day's file read up to there). */
  reached(id: string, t: number): void { if (t > (this.#through.get(id) ?? -Infinity)) this.#through.set(id, t); }
  through(id: string): number { return this.#through.get(id) ?? -Infinity; }
  lastAgg(id: string): number { return this.#last.get(id) ?? -1; }
  holds(id: string): boolean { return this.#last.has(id); }

  footprint(ids: readonly string[], from: number, to: number, tfMs: number, rowStep: number, cuts: readonly number[] = [], budget = Infinity, byVenue = false, sums = false): ReturnType<FootprintRecorder['queryMany']> {
    return this.footprints.queryMany(ids.filter(id => this.holds(id)), from, to, tfMs, rowStep, cuts, budget, byVenue, sums);
  }
  minutes(ids: readonly string[], from: number, to: number): FlowMinutesFrame { return this.flows.minutes(ids.filter(id => this.holds(id)), from, to); }
}

/** How far a day's file has been read. */
export interface VisionProgress {
  /** Every row before this moment is in (ms). */
  reached: number;
  /** Compressed bytes read, and the file's (0 until the answer says). */
  bytes: number; total: number;
  done: boolean;
}

/** A file Binance has not published (a day still to come out, or a market it does not list). */
export class VisionMissing extends Error {}

/**
 * The deflate stream of a ZIP's first file (the files hold one, its sizes in the local header): the 30-byte header and its name and extra
 * field cut off, and nothing read past the compressed size (the central directory after it is no part of the stream).
 */
function firstEntry(): TransformStream<Uint8Array, Uint8Array> {
  let head = new Uint8Array(0), left = -1;
  return new TransformStream({
    transform(chunk, out) {
      if (left < 0) {
        const joined = new Uint8Array(head.length + chunk.length); joined.set(head); joined.set(chunk, head.length); head = joined;
        if (head.length < 30) return;
        const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
        if (view.getUint32(0, true) !== 0x04034b50) throw new Error('binance file: not a zip');
        if (view.getUint16(8, true) !== 8) throw new Error('binance file: not deflated');
        const at = 30 + view.getUint16(26, true) + view.getUint16(28, true);
        if (head.length < at) return;
        // Sizes after the data (bit 3) would leave the length unknown: read to the stream's end then.
        left = view.getUint16(6, true) & 8 ? Infinity : view.getUint32(18, true);
        chunk = head.subarray(at); head = new Uint8Array(0);
      }
      if (left <= 0) return;
      const part = chunk.length > left ? chunk.subarray(0, left) : chunk;
      left -= part.length;
      if (part.length) out.enqueue(part);
    },
  });
}

/** Get a file: `fetch` by default; tests hand it bytes. */
export type VisionFetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * A day's file, read as far as asked: `onRows` gets each run of rows (one market's, in order), and the reading stops once a row at or past
 * `until()` has been read (asked again each run, so a replay that moved on reads further), or the file ends. The answer says how far the rows
 * reach. A day with no file throws `VisionMissing`. `signal` stops it (the replay ended or moved to another day).
 *
 * The reading holds the answer's stream open between calls of `resume`: the rows are read on from where they stopped, never again from the start.
 */
export class VisionDayReader {
  #text: ReadableStreamDefaultReader<string> | null = null;
  #rest = '';
  #bytes = 0;
  #total = 0;
  #reached = -Infinity;
  #done = false;
  #busy: Promise<VisionProgress> | null = null;

  constructor(readonly inst: VisionInstrument, readonly day: number, private readonly get: VisionFetch = (u, i) => fetch(u, i), private readonly signal?: AbortSignal) {}

  get progress(): VisionProgress { return { reached: this.#reached, bytes: this.#bytes, total: this.#total, done: this.#done }; }

  /** Read on until a row at or past `until()` or the file's end. One reading at a time: a second call waits for the first and reads on. */
  read(until: () => number, onRows: (rows: VisionTrade[]) => void): Promise<VisionProgress> {
    const run = (this.#busy ?? Promise.resolve(this.progress)).then(() => this.#read(until, onRows));
    this.#busy = run.catch(() => this.progress);
    return run;
  }

  async #open(): Promise<ReadableStreamDefaultReader<string>> {
    const res = await this.get(visionUrl(this.inst, this.day), { signal: this.signal ?? null });
    if (res.status === 404 || res.status === 403) { await res.body?.cancel().catch(() => undefined); throw new VisionMissing(`no file for ${new Date(this.day).toISOString().slice(0, 10)}`); }
    if (!res.ok || !res.body) throw new Error(`binance file: HTTP ${res.status}`);
    this.#total = Number(res.headers.get('content-length')) || 0;
    const count = new TransformStream<Uint8Array, Uint8Array>({ transform: (chunk, out) => { this.#bytes += chunk.length; out.enqueue(chunk); } });
    return res.body.pipeThrough(count).pipeThrough(firstEntry()).pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>).pipeThrough(new TextDecoderStream()).getReader();
  }

  async #read(until: () => number, onRows: (rows: VisionTrade[]) => void): Promise<VisionProgress> {
    if (this.#done || this.#reached >= until()) return this.progress;
    this.#text ??= await this.#open();
    const inst = this.inst, end = this.day + DAY_MS;
    while (this.#reached < until()) {
      const { value, done } = await this.#text.read();
      if (done) {
        const last = this.#rest.trim(); this.#rest = '';
        const tr = last ? visionTrade(last, inst) : null;
        if (tr) onRows([tr]);
        this.#done = true; this.#reached = end; this.#text = null;
        break;
      }
      const lines = (this.#rest + value).split('\n');
      this.#rest = lines.pop() ?? '';
      const rows: VisionTrade[] = [];
      for (const line of lines) { const tr = visionTrade(line, inst); if (tr) rows.push(tr); }
      if (!rows.length) continue;
      onRows(rows);
      // Rows of one millisecond can run on into the next run: the moment before the last row read is wholly in.
      this.#reached = Math.max(this.#reached, rows[rows.length - 1]!.sourceTimestamp);
    }
    return this.progress;
  }

  /** Stop reading and let the answer go. */
  close(): void { void this.#text?.cancel().catch(() => undefined); this.#text = null; }
}

/** The whole minutes of a run that is in up to `reached`: those before its minute. */
export const wholeBefore = (reached: number): number => Math.floor(reached / MINUTE) * MINUTE;
