/**
 * Ryuu (2026-12-15, owner): order-flow signals for the main chart, institutional reads only: no candlestick patterns, no oscillator divergence.
 * Pure: candles ([t, open, high, low, close, ...]) and each bar's market buying and selling in dollars (the Flow history's bars).
 *
 * - Delta divergence: a swing high above the last one while the buying behind it (the delta of the swing's bars) is weaker than at the last
 *   one, or a swing low below the last one while the selling behind it is weaker. The move is going on with less aggression behind it.
 * - Exhaustion: a swing high or low on a volume climax (at least `climax` times the median bar volume before it), whose aggression turns over
 *   on the next bar (delta changes sign). The side pushing the extreme ran out of market orders there.
 *
 * A swing is known only once `pivot` bars after it have closed: `at` is the last of those bars, and the mark stands there, never back at the
 * high or low as if it had been known then (2026-12-21).
 *
 * Each is a description of what traded, not a forecast.
 */
export type SignalKind = 'div-bear' | 'div-bull' | 'exh-top' | 'exh-bottom';
/** `t` and `price`: the swing's bar and its high or low; `at`: the bar whose close confirmed it. */
export interface Signal { t: number; at: number; price: number; kind: SignalKind; delta: number; volume: number }
export interface Flow { buy: number; sell: number }
export interface SignalOptions { pivot: number; lookback: number; climax: number; window: number }
export const SIGNAL_DEFAULTS: SignalOptions = { pivot: 3, lookback: 40, climax: 2, window: 3 };

type Candle = readonly (number | undefined)[];

const median = (xs: number[]): number => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

export function detectSignals(candles: readonly Candle[], flowAt: (t: number) => Flow | null, o: SignalOptions = SIGNAL_DEFAULTS): Signal[] {
  const n = candles.length, out: Signal[] = [];
  if (n < o.pivot * 2 + 2) return out;
  const flow = candles.map(c => flowAt(c[0]!));
  const delta = (i: number): number | null => { const f = flow[i]; return f ? f.buy - f.sell : null; };
  const vol = (i: number): number | null => { const f = flow[i]; return f ? f.buy + f.sell : null; };
  // The delta of a swing: its bar and the `window - 1` before it, where all are known.
  const swingDelta = (i: number): number | null => {
    let sum = 0;
    for (let k = Math.max(0, i - o.window + 1); k <= i; k++) { const d = delta(k); if (d == null) return null; sum += d; }
    return sum;
  };
  const isHigh = (i: number): boolean => { const h = candles[i]![2]!; for (let k = i - o.pivot; k <= i + o.pivot; k++) if (k !== i && candles[k]![2]! >= h) return false; return true; };
  const isLow = (i: number): boolean => { const l = candles[i]![3]!; for (let k = i - o.pivot; k <= i + o.pivot; k++) if (k !== i && candles[k]![3]! <= l) return false; return true; };
  let lastHigh = -1, lastLow = -1;
  for (let i = o.pivot; i < n - o.pivot; i++) {
    const c = candles[i]!, d = delta(i), v = vol(i);
    if (isHigh(i)) {
      const sd = swingDelta(i);
      if (lastHigh >= 0 && i - lastHigh <= o.lookback && c[2]! > candles[lastHigh]![2]!) {
        const prev = swingDelta(lastHigh);
        if (sd != null && prev != null && sd < prev) out.push({ t: c[0]!, at: candles[i + o.pivot]![0]!, price: c[2]!, kind: 'div-bear', delta: sd, volume: v ?? 0 });
      }
      lastHigh = i;
      if (exhausted(i, 1)) out.push({ t: c[0]!, at: candles[i + o.pivot]![0]!, price: c[2]!, kind: 'exh-top', delta: d ?? 0, volume: v ?? 0 });
    }
    if (isLow(i)) {
      const sd = swingDelta(i);
      if (lastLow >= 0 && i - lastLow <= o.lookback && c[3]! < candles[lastLow]![3]!) {
        const prev = swingDelta(lastLow);
        if (sd != null && prev != null && sd > prev) out.push({ t: c[0]!, at: candles[i + o.pivot]![0]!, price: c[3]!, kind: 'div-bull', delta: sd, volume: v ?? 0 });
      }
      lastLow = i;
      if (exhausted(i, -1)) out.push({ t: c[0]!, at: candles[i + o.pivot]![0]!, price: c[3]!, kind: 'exh-bottom', delta: d ?? 0, volume: v ?? 0 });
    }
  }
  return out;

  /** A climax bar at a swing (`dir` 1 for a high, -1 for a low) whose aggression, in the swing's direction, turns over on the next bar. */
  function exhausted(i: number, dir: 1 | -1): boolean {
    const v = vol(i), d = delta(i), next = delta(i + 1);
    if (v == null || d == null || next == null) return false;
    const before: number[] = [];
    for (let k = Math.max(0, i - 20); k < i; k++) { const x = vol(k); if (x != null) before.push(x); }
    if (before.length < 5) return false;
    return v >= o.climax * median(before) && Math.sign(d) === dir && Math.sign(next) === -dir;
  }
}

/**
 * Which buying and selling the signals read, one kind for the whole chart (bars of every venue and of one do not compare): what the page
 * recorded, where at least 70 % of the candles have it; else the exchange's own taker split (Binance's candles), where that covers them; else
 * an estimate from the candle's shape, which `estimated` says so the marks carry "≈".
 */
export function flowSource(closed: readonly Candle[], recorded: (t: number) => Flow | null, taker: ReadonlyMap<number, Candle> | null): { at: (t: number) => Flow | null; estimated: boolean; kind: 'recorded' | 'taker' | 'estimated' } {
  const enough = (n: number): boolean => n >= closed.length * 0.7;
  if (enough(closed.filter(c => recorded(c[0]!)).length)) return { at: recorded, estimated: false, kind: 'recorded' };
  const split = (t: number): Flow | null => {
    const c = taker?.get(t); if (!c) return null;
    const vol = c[5], buy = c[7]; if (vol === undefined || buy === undefined || !(vol >= 0) || !(buy >= 0)) return null;
    const px = c[4]!; return { buy: buy * px, sell: Math.max(0, vol - buy) * px };
  };
  if (taker && enough(closed.filter(c => split(c[0]!)).length)) return { at: split, estimated: false, kind: 'taker' };
  const byT = new Map(closed.map(c => [c[0]!, c]));
  return { estimated: true, kind: 'estimated', at: t => {
    const c = byT.get(t); if (!c) return null;
    const [, o, h, l, cl, vol] = c as number[]; if (!(vol! > 0) || !(h! >= l!)) return null;
    const usd = vol! * cl!, pos = h! > l! ? (cl! - l!) / (h! - l!) : 0.5, body = h! > l! ? (cl! - o!) / (h! - l!) : 0, buy = usd * Math.min(1, Math.max(0, 0.5 * pos + 0.25 + 0.25 * body));
    return { buy, sell: usd - buy };
  } };
}
