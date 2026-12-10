/**
 * Ryuu (2026-12-10, Epic 2 item 3): average order size from true order counts, only where a venue publishes them (Hyperliquid's `n`, OKX's
 * books, both perp and spot). For a hovered price range: sum the USD and sum the orders of every counted level inside it, then divide
 * (sum(usd) ÷ sum(orders), never an average of averages), so a grouped row is right however the levels fall in it.
 *
 * Whale vs crowd is judged against this coin's own book, not a fixed dollar line: the levels' own average order sizes give a median and a
 * 90th percentile, and a range is "few large orders" when its average is at least 8× the median and above the 90th percentile, "many small
 * orders" when it holds 20 or more orders averaging under half the median. A description of the book now, not of who placed the orders.
 */
export interface OrderBook { id: string; bids: number[]; asks: number[] }

let books: OrderBook[] = [];
let stats: { median: number; p90: number } | null = null;

/** The latest counted books (the worker's 'orders' message), replacing the last. */
export function setOrderBooks(next: OrderBook[]): void { books = next; stats = statsOf(next); }
export const orderBooks = (): readonly OrderBook[] => books;

/** Median and 90th percentile of the levels' own average order sizes (USD per order). */
export function statsOf(list: readonly OrderBook[]): { median: number; p90: number } | null {
  const avgs: number[] = [];
  for (const b of list) for (const side of [b.bids, b.asks]) for (let i = 0; i + 2 < side.length; i += 3) { const u = side[i + 1]!, n = side[i + 2]!; if (u > 0 && n > 0) avgs.push(u / n); }
  if (avgs.length < 10) return null;
  avgs.sort((a, b) => a - b);
  return { median: avgs[avgs.length >> 1]!, p90: avgs[Math.floor(avgs.length * 0.9)]! };
}

export type Concentration = 'few-large' | 'many-small' | 'mixed';
export interface RangeOrders { usd: number; orders: number; avg: number; venues: string[]; kind: Concentration }

/** The counted orders resting in [p0, p1] (either side), summed over the venues that publish counts; null when none are there. */
export function ordersIn(p0: number, p1: number, list: readonly OrderBook[] = books, s = stats): RangeOrders | null {
  const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
  let usd = 0, orders = 0;
  const venues = new Set<string>();
  for (const b of list) for (const side of [b.bids, b.asks]) for (let i = 0; i + 2 < side.length; i += 3) {
    const p = side[i]!, u = side[i + 1]!, n = side[i + 2]!;
    if (p >= lo && p <= hi && u > 0 && n > 0) { usd += u; orders += n; venues.add(b.id.split(':')[0]!); }
  }
  if (!(orders > 0)) return null;
  const avg = usd / orders;
  const kind: Concentration = s && avg >= 8 * s.median && avg >= s.p90 ? 'few-large' : s && orders >= 20 && avg <= 0.5 * s.median ? 'many-small' : 'mixed';
  return { usd, orders, avg, venues: [...venues], kind };
}
