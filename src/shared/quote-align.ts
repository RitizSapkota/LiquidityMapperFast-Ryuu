/**
 * Ryuu (2026-12-10): stablecoin price alignment ("Prices: Raw | USD-aligned", the Mix menu). With it on, each venue's prices are turned into
 * the chart market's own quote (USDT, USDC or USD) at live rates, so a Coinbase USD wall and a Binance USDT wall at the same economic price sit
 * on the same row. The chart market itself is never moved (its factor is 1), so its candles and the map stay together.
 *
 * Rates: the median of three independent free public sources each (browser-readable, CORS checked 2026-12-10): Coinbase, Kraken and
 * Gemini, each rate from one exchange's own prices. A source more than 2% from the median of all of them is a glitch and is
 * dropped; with fewer than two good sources, or rates older than RATE_STALE_MS, the factor falls back to 1 (raw) and `stale` says so.
 */
export type QuoteRates = { USDT: number; USDC: number; at: number };

export const RATE_STALE_MS = 5 * 60_000;
const GLITCH = 0.02;

/** The median of the sources that agree (each within 2% of the median of all of them); null with fewer than two good ones. */
export function guardedMedian(values: readonly number[]): number | null {
  const ok = values.filter(v => Number.isFinite(v) && v > 0.5 && v < 1.5);
  const med = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
  if (ok.length < 2) return null;
  // Each source against the median of all of them: with three, that median is a sound one even when one source glitches.
  const mid = med(ok), good = ok.filter(v => Math.abs(v / mid - 1) <= GLITCH);
  return good.length >= 2 ? med(good) : null;
}

/** USD per unit of `quote` (USD, USDT, USDC; anything else counts as USD). */
export function usdPer(quote: string, rates: QuoteRates | null): number {
  if (!rates) return 1;
  const q = quote.toUpperCase();
  return q === 'USDT' ? rates.USDT : q === 'USDC' ? rates.USDC : 1;
}

let on = false, target = 'USDT', rates: QuoteRates | null = null;

/** Switch alignment and say which quote the chart market is in. */
export function setAlign(enabled: boolean, chartQuote: string): void { on = enabled; target = chartQuote || 'USDT'; }
export function setRates(r: QuoteRates | null): void { rates = r; }
export function alignState(now = Date.now()): { on: boolean; stale: boolean; rates: QuoteRates | null } {
  return { on, stale: on && (!rates || now - rates.at > RATE_STALE_MS), rates };
}

/** What a price quoted in `quote` is multiplied by to be in the chart market's quote: 1 while off or stale. */
export function priceFactor(quote: string, now = Date.now()): number {
  if (!on || !rates || now - rates.at > RATE_STALE_MS) return 1;
  const f = usdPer(quote, rates) / usdPer(target, rates);
  return Number.isFinite(f) && f > 0.9 && f < 1.1 ? f : 1;
}

/**
 * Read the three sources once. Never throws: a failed source is left out. Each provider's rate uses its own prices only (Ryuu, 2026-12-10,
 * review: no rate mixes two exchanges), so the two good sources the median needs are always two independent exchanges:
 * Coinbase (USDT-USD, and USDC through its USDT-USDC book), Kraken (USDT/USD, USDC/USD), Gemini (USDT/USD, USDC/USD, bid/ask mid).
 */
export async function fetchRates(get: (url: string) => Promise<unknown> = (u) => fetch(u).then(r => r.json())): Promise<QuoteRates | null> {
  const num = (v: unknown): number => typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN;
  const price = (j: unknown): number => num((j as { price?: unknown }).price);
  const mid = (j: unknown): number => { const t = j as { bid?: unknown; ask?: unknown }; return (num(t.bid) + num(t.ask)) / 2; };
  const [cb, kr, gm] = await Promise.all([
    Promise.all([get('https://api.exchange.coinbase.com/products/USDT-USD/ticker').then(price), get('https://api.exchange.coinbase.com/products/USDT-USDC/ticker').then(price)])
      .then(([usdt, perUsdc]) => ({ usdt, usdc: usdt / perUsdc })).catch(() => ({ usdt: NaN, usdc: NaN })),
    get('https://api.kraken.com/0/public/Ticker?pair=USDTUSD,USDCUSD').then(j => {
      const r = (j as { result?: Record<string, { c?: unknown[] }> }).result ?? {};
      return { usdt: num(r.USDTZUSD?.c?.[0]), usdc: num(r.USDCUSD?.c?.[0]) };
    }).catch(() => ({ usdt: NaN, usdc: NaN })),
    Promise.all([get('https://api.gemini.com/v1/pubticker/usdtusd').then(mid).catch(() => NaN), get('https://api.gemini.com/v1/pubticker/usdcusd').then(mid).catch(() => NaN)])
      .then(([usdt, usdc]) => ({ usdt, usdc })),
  ]);
  const usdt = guardedMedian([cb.usdt, kr.usdt, gm.usdt]);
  const usdc = guardedMedian([cb.usdc, kr.usdc, gm.usdc]);
  return usdt === null || usdc === null ? null : { USDT: usdt, USDC: usdc, at: Date.now() };
}
