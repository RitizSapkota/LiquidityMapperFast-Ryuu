import type { CandleRow } from '../store.ts';
import { barCeil, barStart } from '../../shared/series.ts';

/**
 * Replay: the page's display clock (`pageNow`) runs from a moment in the past at a chosen speed, and everything drawn takes it as now.
 * What the page holds and asks for keeps the real clock (`Date.now()`): replay moves what is shown, never what is loaded. The moving time
 * lives here, not in the store (it would wake every subscriber several times a second); the store holds only what the controls show.
 * It never passes real time: a replay that catches up is live again.
 */

/**
 * Ryuu (2026-12-20, owner: "1x/2x/5x/10x like ATAS"): the slow speeds for reading a move bar by bar, and 60x and 300x kept for whole sessions
 * (the marketing reels play at 300x).
 */
export const REPLAY_SPEEDS = [1, 2, 5, 10, 60, 300] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
/** What the controls show (the store's `replay`); never saved, so a page always opens live. */
export interface ReplayView { from: number; speed: ReplaySpeed; playing: boolean }

interface Clock { from: number; at: number; speed: ReplaySpeed; playing: boolean; startedPerf: number }
let clock: Clock | null = null;
let perf = (): number => performance.now();
let real = (): number => Date.now();

/** Tests drive the clocks by hand. */
export function useClocks(perfNow: () => number, realNow: () => number): void { perf = perfNow; real = realNow; }

/**
 * Ryuu (2026-12-14): the free chart's delay. With it on, the page's now is always that far behind the real time (a replay can look further
 * back but never past it), and the page counts as replaying, so every pane, the book and the flow draw the past, not the live edge.
 */
let delayMs = 0;
export function startDelay(ms: number): void { delayMs = Math.max(0, ms); }
export const delayed = (): boolean => delayMs > 0;
export const delayOf = (): number => delayMs;

export const replaying = (): boolean => clock !== null || delayMs > 0;

/** Now, as the page shows it: the replay's moment while replaying, else the real time. */
export function pageNow(): number {
  const edge = real() - delayMs;
  if (!clock) return edge;
  const t = clock.playing ? clock.at + (perf() - clock.startedPerf) * clock.speed : clock.at;
  return Math.min(t, edge);
}

export function startReplay(from: number, speed: ReplaySpeed = 10): void { clock = { from, at: from, speed, playing: true, startedPerf: perf() }; }
export function pauseReplay(): void { if (clock?.playing) { clock.at = pageNow(); clock.playing = false; } }
export function playReplay(): void { if (clock && !clock.playing) { clock.startedPerf = perf(); clock.playing = true; } }
/** A new speed from where the replay is now (the moment shown does not jump). */
export function setReplaySpeed(speed: ReplaySpeed): void { if (!clock) return; clock.at = pageNow(); clock.startedPerf = perf(); clock.speed = speed; }
export function stopReplay(): void { clock = null; }
/**
 * Ryuu (2026-12-20): jump the replay to `t` (never past the edge), paused or playing as it was. The moment shown is `t` at once.
 */
export function seekReplay(t: number): void {
  if (!clock) return;
  clock.at = Math.min(t, real() - delayMs); clock.startedPerf = perf();
}
/**
 * Ryuu (2026-12-20): where one step of a bar-by-bar replay goes from `at`. Forward: the end of the candle under way (the next candle start
 * after `at`), so the candle is shown whole. Back: the start of the candle under way, or the one before when `at` is already on a start.
 * The same grid as the chart's candles (`barStart`: 3d and 1w on Binance's). Never before `floor`, nor after `ceil`. A floor later than `at`
 * holds a step back where it is, and never moves the moment on (review 2026-12-21: a replay started days back on 1h and switched to 1m, whose
 * candles begin later than its moment, jumped days ahead at a step either way).
 */
export function barStep(at: number, tfMs: number, dir: 1 | -1, floor = -Infinity, ceil = Infinity): number {
  const to = dir > 0 ? barStart(at, tfMs) + tfMs : barCeil(at, tfMs) - tfMs;
  return Math.max(Math.min(floor, at), Math.min(ceil, to));
}
/** Where a jump to `t` lands from `at`: never before `floor`, unless the replay already is; a floor never takes it later than both asked and shown. */
export const seekTo = (t: number, at: number, floor = -Infinity): number => Math.max(Math.min(floor, at), t);
/** A step of the replay: paused where it lands (a bar-by-bar reading moves only when asked). */
export function stepReplay(tfMs: number, dir: 1 | -1, floor = -Infinity): number | null {
  if (!clock) return null;
  const to = barStep(pageNow(), tfMs, dir, floor, real() - delayMs);
  clock.at = to; clock.playing = false; clock.startedPerf = perf();
  return to;
}
/** How many times as fast as the clock the replay plays: 0 while it is paused, null with none. */
export function replayPace(): number | null { return clock ? (clock.playing ? clock.speed : 0) : null; }
export function replayView(): ReplayView | null {
  return clock ? { from: clock.from, speed: clock.speed, playing: clock.playing } : delayMs ? { from: -delayMs, speed: 1, playing: true } : null;
}
/** The replay has reached the real time (within a second). */
export function caughtUp(): boolean { return clock !== null && pageNow() >= real() - delayMs - 1_000; }

/** What `formingCandle` reads of a market's flow (cvd/track.ts `FlowTrack`). */
export interface PriceTrack {
  priceAt(sec: number): number; cumGross?(sec: number): number; settled?(sec: number): number;
  priceColumns?(from: number, to: number, columns: number, out: Float64Array): void;
}
/** The seconds' prices of the candle under way, one array kept from one rebuilding to the next (a day's candle has 86,400). */
let seconds = new Float64Array(0);
/**
 * The candle under way at `at`, rebuilt from a price a second (the flow recording's): its open at the candle's start, its close at `at`,
 * its high and low the extremes of every second in between, its volume the recorded gross over the close (in coins, as a candle's
 * volume is). The recorded candle would carry its whole future; null without prices. Every second is read (review 2026-12-21: at most 600
 * were, so a candle longer than ten minutes missed the wicks between them), in one pass (`priceColumns`); where the flow is held by the
 * minute, each minute's one price.
 */
export function formingCandle(track: PriceTrack, start: number, at: number): CandleRow | null {
  // Up to the last second known exactly at `at` (in minute history, the last minute over).
  const s0 = Math.floor(start / 1000), s1 = track.settled ? track.settled(Math.floor(at / 1000) - 1) : Math.floor(at / 1000) - 1;
  if (s1 < s0) return null;
  let open = NaN, high = -Infinity, low = Infinity, close = NaN;
  const reach = (p: number): void => { if (!(p > 0)) return; if (open !== open) open = p; if (p > high) high = p; if (p < low) low = p; };
  // The minutes first (they come before the seconds): each at its end, the only second of it that has a price.
  let s = s0;
  while (s <= s1 && track.settled && track.settled(s) !== s) { const end = track.settled(s) + 60; if (end <= s1) reach(track.priceAt(end)); s = end + 1; }
  const n = s1 - s + 1;
  if (n > 0 && track.priceColumns) {
    if (seconds.length < n) seconds = new Float64Array(n);
    track.priceColumns(s, s1 + 1, n, seconds);
    for (let i = 0; i < n; i++) reach(seconds[i]!);
  } else for (; s <= s1; s++) reach(track.priceAt(s));
  const last = track.priceAt(s1);
  if (last > 0) { close = last; high = Math.max(high, last); low = Math.min(low, last); }
  if (!(open === open && close === close)) return null;
  const gross = track.cumGross ? track.cumGross(s1) - track.cumGross(s0 - 1) : 0;
  return [start, open, high, low, close, gross > 0 ? gross / close : 0];
}

/**
 * The candles as they were at `at`: those that closed by then, and the one under way rebuilt (`forming`, or left out when it cannot be).
 * Anything that started after `at` is the future. The one under way is there even when `candles` do not reach it (review 2026-12-21: in a
 * replay older than the chart's 500 candles it was left out, so the price shown, and a practice fill's, was the last closed candle's).
 */
export function candlesAt(candles: readonly CandleRow[], tfMs: number, at: number, forming: CandleRow | null): CandleRow[] {
  const out: CandleRow[] = [];
  for (const c of candles) {
    if (c[0] + tfMs <= at) out.push(c);
    else if (c[0] < at && forming) out.push(forming);
  }
  if (forming && forming[0] < at && forming[0] + tfMs > at && !out.includes(forming) && !(out.length && out[out.length - 1]![0] >= forming[0])) out.push(forming);
  return out;
}
