// Ryuu Capital (2026-12-08, directive 15 §1.2): GET /api/longshort: the top traders' long/short position ratio on OKX for BTC, ETH and
// SOL, for the public market dashboard (homepage and /markets). OKX publishes it free (Trading Data, "rubik" endpoints) but without the
// header a browser needs to read it from another site, so it is read here and cached for two minutes. Binance's own top-trader ratio
// the page reads straight from Binance.
const COINS = ['BTC', 'ETH', 'SOL'];

async function ratio(coin) {
  const r = await fetch(`https://www.okx.com/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader?instId=${coin}-USDT-SWAP&period=5m&limit=1`, { headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  const row = j && j.code === '0' && Array.isArray(j.data) ? j.data[0] : null;
  return row ? { ratio: Number(row[1]), ts: Number(row[0]) } : null;
}

export async function onRequestGet({ request }) {
  const cache = caches.default, key = new Request(new URL('/api/longshort', request.url).toString());
  const hit = await cache.match(key); if (hit) return hit;
  const list = await Promise.all(COINS.map((c) => ratio(c).catch(() => null)));
  const body = { source: 'OKX top traders, position long/short ratio (USDT perpetual swaps)', okx: Object.fromEntries(COINS.map((c, i) => [c, list[i]])), asOf: Date.now() };
  const res = new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=120' } });
  await cache.put(key, res.clone());
  return res;
}
