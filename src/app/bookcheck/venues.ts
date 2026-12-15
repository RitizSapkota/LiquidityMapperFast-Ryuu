/**
 * Book check (Ryuu, 2026-12-15, owner: "prove the heatmap is accurate"): each exchange's own order book, read once from its public REST API in
 * this browser, as [price, USD] levels per side. Pure parsing (`parse*`) apart from the fetches, so the parsers are tested on recorded answers.
 */
export type Level = [price: number, usd: number];
export interface Snapshot { bids: Level[]; asks: Level[]; /** The exchange answers with only part of its book (Hyperliquid: 20 levels a side). */ shallow?: boolean }

const num = (x: unknown): number => typeof x === 'number' ? x : parseFloat(String(x));
/** [price, base size] rows (Binance, Bybit, Bitget, Coinbase, OKX spot) to [price, USD]. */
export const fromBase = (rows: unknown[][] | undefined, mult = 1): Level[] => (rows ?? []).map(r => [num(r[0]), num(r[0]) * num(r[1]) * mult] as Level).filter(([p, u]) => p > 0 && u > 0);
/** Deribit's inverse perpetual: [price, USD amount]. */
export const fromUsd = (rows: unknown[][] | undefined): Level[] => (rows ?? []).map(r => [num(r[0]), num(r[1])] as Level).filter(([p, u]) => p > 0 && u > 0);

async function json(url: string, init?: RequestInit): Promise<any> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(url, { ...init, signal: ctl.signal, cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status)); return await r.json(); }
  finally { clearTimeout(timer); }
}

const okxCtVal = new Map<string, number>();
/** The exchange's book for one of the terminal's market ids (`venue:SYMBOL`), or null for a venue it cannot read. */
export async function snapshotOf(id: string): Promise<Snapshot | null> {
  const [venue, sym] = id.split(':') as [string, string];
  switch (venue) {
    case 'binance': { const j = await json(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=1000`); return { bids: fromBase(j.bids), asks: fromBase(j.asks) }; }
    case 'binancespot': { const j = await json(`https://api.binance.com/api/v3/depth?symbol=${sym}&limit=5000`); return { bids: fromBase(j.bids), asks: fromBase(j.asks) }; }
    case 'bybit': case 'bybitspot': { const j = await json(`https://api.bybit.com/v5/market/orderbook?category=${venue === 'bybit' ? 'linear' : 'spot'}&symbol=${sym}&limit=${venue === 'bybit' ? 500 : 200}`); return { bids: fromBase(j.result?.b), asks: fromBase(j.result?.a) }; }
    case 'okx': case 'okxspot': {
      let mult = 1;
      if (venue === 'okx') {
        if (!okxCtVal.has(sym)) { const i = await json(`https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=${sym}`); okxCtVal.set(sym, num(i.data?.[0]?.ctVal) || 1); }
        mult = okxCtVal.get(sym)!;
      }
      const j = await json(`https://www.okx.com/api/v5/market/books-full?instId=${sym}&sz=5000`);
      return { bids: fromBase(j.data?.[0]?.bids, mult), asks: fromBase(j.data?.[0]?.asks, mult) };
    }
    case 'bitget': { const j = await json(`https://api.bitget.com/api/v2/mix/market/merge-depth?symbol=${sym}&productType=usdt-futures&limit=max`); return { bids: fromBase(j.data?.bids), asks: fromBase(j.data?.asks) }; }
    case 'bitgetspot': { const j = await json(`https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${sym}&type=step0&limit=150`); return { bids: fromBase(j.data?.bids), asks: fromBase(j.data?.asks) }; }
    case 'coinbase': { const j = await json(`https://api.exchange.coinbase.com/products/${sym}/book?level=2`); return { bids: fromBase(j.bids), asks: fromBase(j.asks) }; }
    case 'deribit': { const j = await json(`https://www.deribit.com/api/v2/public/get_order_book?instrument_name=${sym}&depth=10000`); return { bids: fromUsd(j.result?.bids), asks: fromUsd(j.result?.asks) }; }
    case 'hyperliquid': {
      const j = await json('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'l2Book', coin: sym.replace(/-PERP$/, '') }) });
      const side = (rows: { px: string; sz: string }[] | undefined): Level[] => (rows ?? []).map(r => [num(r.px), num(r.px) * num(r.sz)] as Level);
      return { bids: side(j.levels?.[0]), asks: side(j.levels?.[1]), shallow: true };
    }
    default: return null;
  }
}

/** USD resting on one side within [lo, hi], and whether the snapshot reaches the band's far edge (else the exchange's own figure is partial). */
export function sumIn(levels: readonly Level[], lo: number, hi: number, side: 'bid' | 'ask'): { usd: number; reaches: boolean; far: number } {
  let usd = 0, far = side === 'bid' ? Infinity : -Infinity;
  for (const [p, u] of levels) {
    if (p >= lo && p <= hi) usd += u;
    far = side === 'bid' ? Math.min(far, p) : Math.max(far, p);
  }
  return { usd, reaches: side === 'bid' ? far <= lo : far >= hi, far };
}

/** How closely two figures agree, 0..1 (1: the same; both nothing: 1). */
export const agreement = (a: number, b: number): number => { const m = Math.max(a, b); return m > 0 ? 1 - Math.abs(a - b) / m : 1; };
