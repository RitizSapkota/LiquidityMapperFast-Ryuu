/**
 * The replay's answers from Binance's files (before `split`) and the source's own (from `split`) made one: the footprint's bars, a bar both
 * hold added up, and the flow's minutes run on. Pure.
 */
import type { Bar, Row } from '../footprint/types.ts';
import type { FootprintResponse } from '../source.ts';
import type { FlowMinutesFrame, FlowMinutesSeries } from '../../shared/flow.ts';

const MINUTE = 60_000;

/** A bar's rows moved onto a coarser step (`to` a whole multiple of the step they are on, as one recorded step per coin makes it). */
function restep(rows: readonly Row[], to: number): Row[] {
  const out = new Map<number, Row>();
  for (const [price, buy, sell] of rows) {
    const k = Math.floor(price / to * (1 + 1e-12)) * to, row = out.get(k);
    if (row) { row[1] += buy; row[2] += sell; } else out.set(k, [k, buy, sell]);
  }
  return [...out.values()].sort((a, b) => a[0] - b[0]);
}

/** `bar`'s markets by name, from the answer's `venues`. */
const partsOf = (bar: Bar, venues: readonly string[] | undefined): Map<number, Map<string, [number, number]>> => {
  const out = new Map<number, Map<string, [number, number]>>();
  bar.rows.forEach((row, i) => {
    const parts = bar.venueRows?.[i]; if (!parts || !venues) return;
    const m = new Map<string, [number, number]>();
    for (let k = 0; k + 2 < parts.length; k += 3) { const id = venues[parts[k]!]; if (id) m.set(id, [parts[k + 1]!, parts[k + 2]!]); }
    out.set(row[0], m);
  });
  return out;
};

/**
 * The files' answer (`older`, before `split`) and the source's (`own`, from `split`) as one, on the source's row step where it has bars. A bar
 * both hold (the one `split` falls in) has its rows, dollars, coins, minutes and statistics added up; its statistics stay only where both have
 * them. With markets per row (`venues`), the answer names every market either names.
 */
export function mergeFootprint(older: FootprintResponse, own: FootprintResponse): FootprintResponse {
  if (!older.bars.length) return own;
  if (!own.bars.length) return { ...own, step: older.step, fine: older.fine, bars: older.bars, ...(older.venues ? { venues: older.venues } : {}), from: Math.min(older.from ?? Infinity, own.from ?? Infinity) };
  const step = own.step || older.step;
  const coarse = step > older.step + 1e-12;
  const venues = older.venues || own.venues ? [...new Set([...(own.venues ?? []), ...(older.venues ?? [])])] : undefined;
  const place = (id: string): number => venues!.indexOf(id);
  const bars = new Map<number, Bar>();
  const put = (bar: Bar, names: readonly string[] | undefined, moved: boolean): void => {
    const rows = moved ? restep(bar.rows, step) : bar.rows.map(r => [...r] as Row);
    const parts = venues ? partsOf(bar, names) : null;
    const held = bars.get(bar.t);
    if (!held) {
      const b: Bar = { ...bar, rows };
      if (venues) {
        // Parts on the new step and the merged answer's places.
        const byRow = new Map<number, Map<string, [number, number]>>();
        for (const [price, m] of parts!) {
          const k = moved ? Math.floor(price / step * (1 + 1e-12)) * step : price;
          let into = byRow.get(k); if (!into) { into = new Map(); byRow.set(k, into); }
          for (const [id, [buy, sell]] of m) { const was = into.get(id) ?? [0, 0]; into.set(id, [was[0] + buy, was[1] + sell]); }
        }
        b.venueRows = rows.map(r => [...(byRow.get(r[0]) ?? new Map())].flatMap(([id, [buy, sell]]) => [place(id), buy, sell]));
        delete b.parts;
      }
      bars.set(bar.t, b);
      return;
    }
    // The bar both hold: added up.
    const at = new Map(held.rows.map((r, i) => [r[0], i]));
    const venueAt = venues ? held.venueRows ?? held.rows.map(() => []) : null;
    for (const r of rows) {
      let i = at.get(r[0]);
      if (i === undefined) { i = held.rows.push([r[0], 0, 0]) - 1; at.set(r[0], i); venueAt?.push([]); }
      held.rows[i]![1] += r[1]; held.rows[i]![2] += r[2];
    }
    if (venueAt && parts) for (const [price, m] of parts) {
      const k = moved ? Math.floor(price / step * (1 + 1e-12)) * step : price, i = at.get(k);
      if (i !== undefined) for (const [id, [buy, sell]] of m) venueAt[i]!.push(place(id), buy, sell);
    }
    const order = held.rows.map((r, i) => [r, venueAt?.[i]] as const).sort((a, b) => a[0][0] - b[0][0]);
    held.rows = order.map(o => o[0]);
    if (venueAt) held.venueRows = order.map(o => o[1] ?? []);
    held.buyUsd += bar.buyUsd; held.sellUsd += bar.sellUsd;
    held.minutes = (held.minutes ?? 0) + (bar.minutes ?? 0);
    if (held.buyCoin !== undefined || bar.buyCoin !== undefined) { held.buyCoin = (held.buyCoin ?? 0) + (bar.buyCoin ?? 0); held.sellCoin = (held.sellCoin ?? 0) + (bar.sellCoin ?? 0); }
    if (held.stats && bar.stats) held.stats = { buyN: held.stats.buyN + bar.stats.buyN, sellN: held.stats.sellN + bar.stats.sellN, buy: held.stats.buy.map((v, i) => v + (bar.stats!.buy[i] ?? 0)), sell: held.stats.sell.map((v, i) => v + (bar.stats!.sell[i] ?? 0)) };
    else delete held.stats;
    if (held.over && bar.over && held.over.length === bar.over.length) held.over = held.over.map((v, i) => v + bar.over![i]!); else delete held.over;
  };
  for (const bar of own.bars) put(bar, own.venues, false);
  for (const bar of older.bars) put(bar, older.venues, coarse);
  return {
    ...own, step, fine: Math.max(own.fine, older.fine), bars: [...bars.values()].sort((a, b) => a.t - b.t),
    from: Math.min(older.from ?? Infinity, own.from ?? Infinity),
    ...(venues ? { venues } : {}),
    ...(own.totals && older.totals ? { totals: true } : {}), ...(own.coins && older.coins ? { coins: true } : {}),
  };
}

/** The files' minutes (before `split`) and the source's (from `split`), each market's run on into one series; a market in one only, as it is. */
export function mergeMinutes(older: FlowMinutesFrame, own: FlowMinutesFrame, from: number, to: number, split: number): FlowMinutesFrame {
  const start = Math.floor(from / MINUTE) * MINUTE, end = Math.ceil(to / MINUTE) * MINUTE;
  const mine = new Map(own.instruments.map(s => [s.id, s])), out: FlowMinutesSeries[] = [];
  for (const s of older.instruments) {
    const after = mine.get(s.id);
    if (!after) { out.push(s); continue; }
    mine.delete(s.id);
    const t0 = Math.min(s.t0, after.t0), n = Math.max(0, (end - t0) / MINUTE);
    const joined: FlowMinutesSeries = { id: s.id, t0, buy: new Float32Array(n), sell: new Float32Array(n), px: new Float32Array(n), lo: new Float32Array(n), hi: new Float32Array(n) };
    for (const [src, cut] of [[s, split], [after, Infinity]] as const) {
      const at = (src.t0 - t0) / MINUTE;
      for (let i = 0; i < src.buy.length && at + i < n; i++) {
        const t = src.t0 + i * MINUTE;
        if (src === s ? t >= cut : t < split) continue;
        for (const k of ['buy', 'sell', 'px', 'lo', 'hi'] as const) joined[k][at + i] = src[k][i]!;
      }
    }
    out.push(joined);
  }
  out.push(...mine.values());
  return { from: start, to: end, instruments: out };
}
