/**
 * Ryuu (2026-12-15, owner): wallet bubbles. The tracked Hyperliquid wallets' open positions in the chart's coin, each a bubble at its entry
 * price: its size the position's value, its colour the wallet's all-time profit tier (Money Printer down to Giga-Rekt, data/cohorts.json),
 * a long filled and a short a ring. The member picks which tiers to show and can combine them into one colour and one total; their
 * favourite wallets (the same list as the Cohorts page's tracked wallets, /api/me/wallets) are drawn in their own colour with their own tag.
 * Free Hyperliquid public data only (guide/cohort-feed.ts). Describes positioning; never a call to buy or sell.
 *
 * This file is the pure part (no page), so the tests can run it: which bubbles are shown, their totals, their radius and where they sit.
 */

/** The eight profit tiers' colours, the most made first (0 to 3 made, 4 to 7 lost): emerald through gold to red. */
export const TIER_COLORS: readonly string[] = ['#14f195', '#5fdca6', '#9ccfa2', '#cfc98a', '#e8b04a', '#f08a4b', '#f0566a', '#c2264c'];
/** A wallet in no profit tier (only in a size tier). */
export const NO_TIER_COLOR = '#8a93a6';
/** A favourite with no colour of its own. */
export const FAVOURITE_COLOR = '#ffd166';
/** The colour of combined tiers. */
export const COMBINED_COLOR = '#3ad8ff';

export interface GroupLike { kind: 'profit' | 'size' | string; name: string }
export interface PositionLike { address: string; side: 'long' | 'short'; usd: number; entry: number; upnl: number | null; liq: number | null; leverage: number | null; groups: readonly number[] }
/** A member's own mark on a wallet: a favourite (it is in the list at all), with an optional label, tags and colour. */
export interface WalletMark { label?: string; tags?: string[]; color?: string }

export interface Bubble extends PositionLike { tier: number; favourite: boolean; tag: string; color: string }
export type SideShown = 'both' | 'long' | 'short';
export interface BubbleFilter { tiers: ReadonlySet<number>; favouritesOnly: boolean; side: SideShown; combine: boolean }

/** The profit tiers in file order (the most made first): each tier's index among the groups. */
export const profitTiers = (groups: readonly GroupLike[]): number[] => groups.flatMap((g, i) => g.kind === 'profit' ? [i] : []);

/** A wallet's profit tier, 0 to 7 (its place among the profit tiers), or -1 where it is in none. */
export function tierOf(groups: readonly number[], tiers: readonly number[]): number {
  for (const g of groups) { const k = tiers.indexOf(g); if (k >= 0) return k; }
  return -1;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** A colour a member chose, if it is a plain #rrggbb; else none. */
export const safeColor = (c: unknown): string | null => typeof c === 'string' && HEX.test(c) ? c : null;
/** The words a favourite is labelled with on the chart: its first tag, else its label, else none. */
export const tagOf = (m: WalletMark | undefined): string => (m?.tags?.find(t => t.trim()) ?? m?.label ?? '').trim().slice(0, 24);

/** The bubbles shown: positions of the chosen tiers (favourites always, unless their side is hidden), coloured and marked. */
export function pickBubbles(list: readonly PositionLike[], groups: readonly GroupLike[], filter: BubbleFilter, marks: ReadonlyMap<string, WalletMark>): Bubble[] {
  const tiers = profitTiers(groups), out: Bubble[] = [];
  for (const p of list) {
    if (filter.side !== 'both' && p.side !== filter.side) continue;
    const mark = marks.get(p.address.toLowerCase()), favourite = mark !== undefined, tier = tierOf(p.groups, tiers);
    if (filter.favouritesOnly ? !favourite : !(favourite || filter.tiers.has(tier))) continue;
    const color = favourite ? safeColor(mark.color) ?? FAVOURITE_COLOR : filter.combine ? COMBINED_COLOR : tier >= 0 ? TIER_COLORS[tier] ?? NO_TIER_COLOR : NO_TIER_COLOR;
    out.push({ ...p, tier, favourite, tag: tagOf(mark), color });
  }
  return out;
}

export interface SideTotal { usd: number; average: number | null; wallets: number }
export interface Totals { long: SideTotal; short: SideTotal; wallets: number }
/** The longs' and shorts' value and value-weighted average entry, and how many wallets hold them. */
export function totalsOf(list: readonly { side: 'long' | 'short'; usd: number; entry: number; address: string }[]): Totals {
  const side = (s: 'long' | 'short'): SideTotal => {
    const l = list.filter(p => p.side === s), usd = l.reduce((t, p) => t + p.usd, 0);
    return { usd, average: usd ? l.reduce((t, p) => t + p.entry * p.usd, 0) / usd : null, wallets: new Set(l.map(p => p.address)).size };
  };
  return { long: side('long'), short: side('short'), wallets: new Set(list.map(p => p.address)).size };
}

/** A bubble's radius in pixels: by the square root of its value against the largest shown, so area follows dollars. */
export function radiusOf(usd: number, largest: number, min = 3, max = 20): number {
  if (!(largest > 0) || !(usd > 0)) return min;
  return min + (max - min) * Math.sqrt(Math.min(1, usd / largest));
}

export interface Placed { x: number; y: number; r: number }
/**
 * Places circles in a lane from `right` leftwards to `left`, each at its own height `y`: the first as far right as it goes, every next one
 * slid left just past the circles it would touch. A circle that finds no room in the lane is left out (null), so the order given decides
 * who gets the room: the caller puts favourites and the largest first.
 */
export function packLane(items: readonly { y: number; r: number }[], left: number, right: number, gap = 1): (Placed | null)[] {
  const placed: Placed[] = [];
  return items.map(({ y, r }) => {
    let x = right - r;
    for (let guard = 0; guard < 400; guard++) {
      let moved = false;
      for (const o of placed) {
        const dy = Math.abs(o.y - y), reach = o.r + r + gap;
        if (dy >= reach) continue;
        const dx = Math.sqrt(reach * reach - dy * dy);
        if (x > o.x - dx && x < o.x + dx) { x = o.x - dx; moved = true; }
      }
      if (!moved) break;
    }
    if (x - r < left) return null;
    const p = { x, y, r }; placed.push(p); return p;
  });
}

/** The order bubbles get room in: favourites first, then the largest. */
export const byRoom = (a: Bubble, b: Bubble): number => Number(b.favourite) - Number(a.favourite) || b.usd - a.usd;

/** A wallet address shortened for a label: 0x1234…abcd. */
export const shortAddress = (a: string): string => a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;

/**
 * Ryuu (2026-12-15, owner): liquidation clusters. Where the shown positions would be liquidated, in price bins, split between positions in
 * loss (unrealised PnL below zero) and in profit; and, on each side of the price, the band of up to three neighbouring bins where the
 * positions in loss would lose the most dollars: the "losing traders' liquidations sit here" level. Free Hyperliquid data, as the bubbles.
 */
export interface LiqBin { lo: number; hi: number; side: 'long' | 'short'; loss: number; profit: number }
export interface LiqCluster { side: 'long' | 'short'; lo: number; hi: number; usd: number; wallets: number; share: number }
export function liqClusters(list: readonly { side: 'long' | 'short'; usd: number; liq: number | null; upnl: number | null; address: string }[], price: number, binPct = 0.25, reach = 0.15): { bins: LiqBin[]; clusters: LiqCluster[] } {
  if (!(price > 0)) return { bins: [], clusters: [] };
  const step = price * binPct / 100, map = new Map<number, LiqBin & { who: Set<string>; lossWho: Set<string> }>();
  for (const p of list) {
    const l = p.liq;
    if (l == null || !(l > 0) || Math.abs(l - price) / price > reach) continue;
    // A long is liquidated below the price, a short above it; one on the wrong side is already past its level and is left out.
    if ((p.side === 'long') !== (l < price)) continue;
    const k = Math.floor(l / step);
    let b = map.get(k * 2 + (p.side === 'long' ? 0 : 1));
    if (!b) { b = { lo: k * step, hi: (k + 1) * step, side: p.side, loss: 0, profit: 0, who: new Set(), lossWho: new Set() }; map.set(k * 2 + (p.side === 'long' ? 0 : 1), b); }
    if ((p.upnl ?? 0) < 0) { b.loss += p.usd; b.lossWho.add(p.address); } else b.profit += p.usd;
    b.who.add(p.address);
  }
  const all = [...map.values()].sort((a, b) => a.lo - b.lo);
  const clusters: LiqCluster[] = [];
  for (const side of ['long', 'short'] as const) {
    const s = all.filter(b => b.side === side), total = s.reduce((a, b) => a + b.loss, 0);
    if (!total) continue;
    let best: { i: number; n: number; usd: number } | null = null;
    for (let i = 0; i < s.length; i++) {
      let usd = 0;
      for (let n = 0; n < 3 && i + n < s.length; n++) {
        if (n && s[i + n]!.lo - s[i + n - 1]!.hi > step * 0.01) break;
        usd += s[i + n]!.loss;
        if (!best || usd > best.usd) best = { i, n: n + 1, usd };
      }
    }
    if (!best) continue;
    const run = s.slice(best.i, best.i + best.n), who = new Set(run.flatMap(b => [...b.lossWho]));
    clusters.push({ side, lo: run[0]!.lo, hi: run[run.length - 1]!.hi, usd: best.usd, wallets: who.size, share: best.usd / total });
  }
  return { bins: all.map(({ who: _w, lossWho: _l, ...b }) => b), clusters };
}
