import type { Store } from '../store.ts';
import type { FlowBook } from '../flow-book.ts';
import { activeBooks, kindOf } from '../scope.ts';
import { instrumentShown } from '../cvd/ids.ts';
import { currentCoin } from '../coin.ts';
import { microNow, type Micro } from './micro.ts';

/**
 * Ryuu Capital (sprint 4 §2.3): Astraeus "Read This Chart". The live state of the coin on the map in one object: spot and perp CVD, the
 * change in open interest, funding, the nearest liquidation reading, a session TPO (time at price since 00:00 UTC: POC, VAH, VAL), OFI, VPIN,
 * liquidity fragility and the largest resting bid and ask walls. Astraeus turns it into three plain-English bullets; when Astraeus is not
 * live the same three bullets are written here from the numbers alone. Descriptions only: never a call to trade, never a price target.
 */

export const FOOTER = 'Data synthesis only · Not financial advice';

let source: { store: Store; flow: () => FlowBook | null } | null = null;
/** The toolbar hands over the page's store and flow once. */
export function setReadSource(store: Store, flow: () => FlowBook | null): void { source = { store, flow }; }
export const readSource = (): typeof source => source;

export interface ChartRead {
  coin: string; timeframe: string; price: number | null; timeUtc: string;
  cvd: { spot1h: number; perp1h: number; spot5m: number; perp5m: number };
  oi: { pct15m: number | null; pct1h: number | null };
  funding: { hourlyPct: number; aprPct: number } | null;
  liquidation: string | null;
  tpo: { poc: number; vah: number; val: number; since: string } | null;
  micro: Micro;
  walls: { bid: { price: number; usd: number } | null; ask: { price: number; usd: number } | null };
}

/** Session TPO from per-second prices: time spent at each price step; POC the most, the value area the 70% of time around it. */
export function tpoOf(prices: readonly number[], step: number): { poc: number; vah: number; val: number } | null {
  const counts = new Map<number, number>();
  let total = 0;
  for (const p of prices) if (p > 0) { const k = Math.round(p / step); counts.set(k, (counts.get(k) ?? 0) + 1); total++; }
  if (total < 60) return null;
  const keys = [...counts.keys()].sort((a, b) => a - b);
  let poc = keys[0]!;
  for (const k of keys) if (counts.get(k)! > counts.get(poc)!) poc = k;
  let lo = keys.indexOf(poc), hi = lo, inside = counts.get(poc)!;
  while (inside < total * 0.7 && (lo > 0 || hi < keys.length - 1)) {
    const down = lo > 0 ? counts.get(keys[lo - 1]!)! : -1, up = hi < keys.length - 1 ? counts.get(keys[hi + 1]!)! : -1;
    if (up >= down) inside += counts.get(keys[++hi]!)!; else inside += counts.get(keys[--lo]!)!;
  }
  return { poc: poc * step, vah: keys[hi]! * step, val: keys[lo]! * step };
}

const niceStep = (price: number): number => { const raw = price * 0.001, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) ?? raw; };

/** Everything the reading needs, now. */
export async function readChart(): Promise<ChartRead | null> {
  if (!source) return null;
  const { store } = source, flow = source.flow(), state = store.state, coin = currentCoin().coin;
  const nowS = Math.floor(Date.now() / 1000) - 1, shown = instrumentShown(state);
  const cvd = { spot1h: 0, perp1h: 0, spot5m: 0, perp5m: 0 };
  let tpo: ChartRead['tpo'] = null;
  if (flow) {
    for (const id of flow.ids) {
      const s = flow.get(id), kind = kindOf(state.markets, id);
      if (!s || s.empty || !kind || !shown(id)) continue;
      const h = s.delta(nowS - 3599, nowS), m = s.delta(nowS - 299, nowS);
      if (kind === 'spot') { cvd.spot1h += h; cvd.spot5m += m; } else { cvd.perp1h += h; cvd.perp5m += m; }
    }
    const main = flow.get(state.marketId);
    if (main && !main.empty) {
      const day = nowS - (nowS % 86400), from = Math.max(day, nowS - 86400), prices: number[] = [];
      let first = 0;
      for (let t = from; t <= nowS; t++) { const p = main.ownPrice(t) || (prices.length ? prices[prices.length - 1]! : 0); if (p > 0 && !first) first = t; if (first) prices.push(p); }
      const last = prices[prices.length - 1] ?? 0, v = last > 0 ? tpoOf(prices, niceStep(last)) : null;
      if (v && first) tpo = { ...v, since: new Date(first * 1000).toISOString().slice(11, 16) + ' UTC' };
    }
  }
  // Open interest: [start, open, high, low, close] bars of the chart's timeframe.
  const bars = state.oi, n = bars.length, lastBar = bars[n - 1];
  const oiBack = (mins: number): number | null => {
    if (!lastBar || n < 2 || !(lastBar[4] > 0)) return null;
    const barMs = Math.max(60_000, lastBar[0] - bars[n - 2]![0]), back = Math.min(n - 1, Math.max(1, Math.round(mins * 60_000 / barMs))), prev = bars[n - 1 - back]!;
    return prev[4] > 0 ? (lastBar[4] / prev[4] - 1) * 100 : null;
  };
  // The largest resting bid and ask within 3% of the price, across the books on the map, by price step.
  const mark = state.mark.price, walls: ChartRead['walls'] = { bid: null, ask: null };
  if (mark > 0) {
    const step = niceStep(mark) * 2, bid = new Map<number, number>(), ask = new Map<number, number>();
    for (const b of activeBooks(state)) {
      for (const [side, into, lo, hi] of [[b.bids, bid, mark * 0.97, mark], [b.asks, ask, mark, mark * 1.03]] as const) {
        for (let i = 0; i < side.usd.length; i++) {
          const p = (side.lo[i]! + side.hi[i]!) / 2, u = side.usd[i]!;
          if (p >= lo && p <= hi && u > 0) { const k = Math.round(p / step); into.set(k, (into.get(k) ?? 0) + u); }
        }
      }
    }
    const top = (m: Map<number, number>): { price: number; usd: number } | null => { let best: [number, number] | null = null; for (const e of m) if (!best || e[1] > best[1]) best = e; return best ? { price: best[0] * step, usd: best[1] } : null; };
    walls.bid = top(bid); walls.ask = top(ask);
  }
  // Funding from Hyperliquid's public API (hourly rate), where it lists the coin.
  let funding: ChartRead['funding'] = null;
  try {
    const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }), signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const [meta, ctxs] = await r.json() as [{ universe: { name: string }[] }, { funding: string }[]];
      const i = meta.universe.findIndex(u => u.name === coin);
      if (i >= 0 && ctxs[i]) { const f = Number(ctxs[i]!.funding) * 100; funding = { hourlyPct: f, aprPct: f * 24 * 365 }; }
    }
  } catch { /* said as not available */ }
  const verdict = [...document.querySelectorAll<HTMLElement>('.liq-verdict')].find(x => x.offsetHeight > 0)?.innerText.trim().replace(/\s+/g, ' ') ?? null;
  return {
    coin, timeframe: state.timeframe, price: mark > 0 ? mark : null, timeUtc: new Date().toISOString().slice(0, 16).replace('T', ' '),
    cvd, oi: { pct15m: oiBack(15), pct1h: oiBack(60) }, funding, liquidation: verdict ? verdict.slice(0, 400) : null, tpo, micro: microNow(), walls,
  };
}

const usd = (v: number): string => { const a = Math.abs(v), s = v < 0 ? '−' : '+'; return `${s}$${a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${Math.round(a / 1e3)}K` : Math.round(a)}`; };
const amt = (v: number): string => usd(v).slice(1);
const px = (v: number): string => v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v >= 1 ? v.toFixed(2) : v.toPrecision(4);
const pc = (v: number | null): string => v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;

/** Three bullets from the numbers alone (used when Astraeus is not live, and the shape Astraeus is asked to match). */
export function synthesize(r: ChartRead): string[] {
  const { cvd, oi, funding, tpo, micro, walls } = r, net = cvd.spot1h + cvd.perp1h;
  const lead = Math.abs(cvd.spot1h) > Math.abs(cvd.perp1h) ? 'spot' : 'perpetuals';
  const oiWord = oi.pct1h === null ? 'open interest n/a' : `open interest ${pc(oi.pct1h)} over 1 h${oi.pct1h > 0.3 ? (net > 0 ? ' (positions added alongside net buying)' : ' (positions added alongside net selling)') : oi.pct1h < -0.3 ? ' (positions closing)' : ''}`;
  const fund = funding ? `funding ${funding.hourlyPct.toFixed(4)}%/h (${funding.aprPct.toFixed(1)}% APR, ${funding.aprPct >= 0 ? 'longs pay shorts' : 'shorts pay longs'})` : 'funding n/a';
  const b1 = `**Flow:** taker flow ${net >= 0 ? 'net buying' : 'net selling'} over the last hour, led by ${lead} (spot CVD ${usd(cvd.spot1h)}, perp CVD ${usd(cvd.perp1h)}; last 5 min ${usd(cvd.spot5m + cvd.perp5m)}); ${oiWord}; ${fund}.`;
  const where = r.price && tpo ? (r.price > tpo.vah ? 'above the value area' : r.price < tpo.val ? 'below the value area' : 'inside the value area') : null;
  const b2 = `**Structure:** ${r.price ? `price ${px(r.price)}` : 'price n/a'}${tpo ? ` is ${where} (session TPO since ${tpo.since}: POC ${px(tpo.poc)}, VAH ${px(tpo.vah)}, VAL ${px(tpo.val)})` : ' (session TPO not available yet)'}. ${r.liquidation ? `Liquidation levels: ${r.liquidation.replace(/\.$/, '')}.` : 'Liquidation levels are off: switch them on in the Chart deck to include the nearest cluster.'}`;
  const wall = (w: { price: number; usd: number } | null, side: string): string => w && r.price ? `${side} ${amt(w.usd)} at ${px(w.price)} (${pc((w.price / r.price - 1) * 100)})` : `${side} n/a`;
  const ofi = micro.ofi === null ? 'OFI n/a' : `OFI ${micro.ofi >= 0 ? '+' : '−'}${Math.abs(micro.ofi).toFixed(2)} (${micro.ofiState === 'buy' ? 'pressure on the bid' : micro.ofiState === 'sell' ? 'pressure on the ask' : 'no clear side'})`;
  const vp = micro.vpin === null ? 'VPIN n/a' : `VPIN ${micro.vpin.toFixed(2)} (${micro.vpinState})`;
  const b3 = `**Liquidity:** largest resting walls within 3%: ${wall(walls.bid, 'bid')}, ${wall(walls.ask, 'ask')}. ${ofi}; ${vp}; liquidity ${micro.fragility ?? 'n/a'}.`;
  return [b1, b2, b3];
}

/**
 * Directive 20 §5.2 (2026-12-08): the "Investment Committee" form of Read This Chart. Three agents each read their part of the live state
 * (Orderflow: CVD, OFI, VPIN, walls; Cohorts: the Hyperliquid wallet groups, cohort-feed.ts; Structure: TPO, funding, open interest) and a
 * Committee section sums them up in three bullets. Astraeus writes it in one answer with these headings (functions/api/ai.js, mode
 * "committee"); when Astraeus is not live it is written here from the numbers alone. Descriptions, never calls.
 */
export const AGENTS = ['Orderflow Agent', 'Cohorts Agent', 'Structure Agent'] as const;
export const COMMITTEE = 'Committee';

export function committeeOffline(r: ChartRead, cohorts: Record<string, unknown> | null): string {
  const [flow, structure, liquidity] = synthesize(r);
  const strip = (b: string): string => b.replace(/^\*\*[^*]+\*\*\s*/, '');
  const c = cohorts as null | { winners: { long: number; short: number }; rekt: { long: number; short: number }; netFlow15m: { winners: number; rekt: number; countingSinceMin: number }; within3pctAbove: string | null; within3pctBelow: string | null; source: string };
  const pct = (s: { long: number; short: number }): string => s.long + s.short ? `${Math.round(s.long / (s.long + s.short) * 100)}% long (${amt(s.long)} long, ${amt(s.short)} short)` : 'no positions read';
  const cohortLines = c ? [
    `Winners (Money Printer, Smart Money): ${pct(c.winners)}; Rekt (Full Rekt, Giga-Rekt): ${pct(c.rekt)}.`,
    `Net market flow over 15 min (counting for ${c.netFlow15m.countingSinceMin} min): winners ${usd(c.netFlow15m.winners)}, rekt ${usd(c.netFlow15m.rekt)}.`,
    `Within 3% above: ${c.within3pctAbove ?? 'n/a'}. Within 3% below: ${c.within3pctBelow ?? 'n/a'}.`,
  ] : ['The wallet groups are still being read from Hyperliquid. Ask again in a minute for their positioning, flow and the liquidations near the price.'];
  const net = r.cvd.spot1h + r.cvd.perp1h;
  const where = r.price && r.tpo ? (r.price > r.tpo.vah ? 'above the session value area' : r.price < r.tpo.val ? 'below the session value area' : 'inside the session value area') : 'with no session TPO yet';
  const pos = c && c.winners.long + c.winners.short ? `winners ${Math.round(c.winners.long / (c.winners.long + c.winners.short) * 100)}% long${c.rekt.long + c.rekt.short ? ` against rekt ${Math.round(c.rekt.long / (c.rekt.long + c.rekt.short) * 100)}% long` : ''}` : 'wallet-group positioning not read yet';
  return [
    `### ${AGENTS[0]}`, `- ${strip(flow)}`, `- ${strip(liquidity)}`,
    `### ${AGENTS[1]}`, ...cohortLines.map(l => `- ${l}`),
    `### ${AGENTS[2]}`, `- ${strip(structure)}`,
    `### ${COMMITTEE}`,
    `- **Flow:** ${net >= 0 ? 'net taker buying' : 'net taker selling'} over the last hour (${usd(net)}).`,
    `- **Positioning:** ${pos}.`,
    `- **Structure:** price ${r.price ? px(r.price) : 'n/a'} ${where}.`,
  ].join('\n');
}
