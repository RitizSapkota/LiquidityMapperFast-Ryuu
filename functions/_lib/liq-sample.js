// Ryuu Capital (2026-12-21, owner: "Why is the Liq level only available for BTC? Lets do it for ETH, HYPE and other majors where possible."):
// liquidation levels for any Hyperliquid coin, from the positions of the tracked wallets the cohort cron reads (functions/_lib/cohorts.js:
// the wallet groups of Hyperliquid's public leaderboard, free public data). In the levels file's own format (v2, as
// https://levels.liquiditymapper.com/v1/btc/liquidations.json), so the chart draws them as it draws BTC's. A sample: the tracked wallets'
// positions only, never the whole market, and said so in the file (`sample`) and on the chart. BTC keeps the full file.

/** The attribution the page knows these files by (liq-url.ts `SAMPLE_ATTRIBUTION`). */
export const SAMPLE_ATTRIBUTION = 'ryuu-tracked-wallets';

/** A round step near a 4,000th of the price: 1, 2 or 5 times a power of ten. */
export function stepFor(mark) {
  const raw = mark / 4000, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return Number(((m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p).toPrecision(6));
}

/**
 * One coin's levels from a cohort snapshot (`cohortSnapshot`: positions by address as [coin, size, value, liquidation price, …]). Null when
 * no tracked wallet holds a position in the coin with a liquidation price.
 */
export function sampleLevels(snap, coin, now = Date.now()) {
  const rows = [];
  let value = 0, size = 0, wallets = 0;
  // Hyperliquid lists some coins in thousands (kPEPE, kSHIB, kBONK…: the price of 1,000 coins, sizes in thousands; Tester, 2026-12-21): read
  // under that name, and put back to one coin's price and size, as the page shows the coin.
  const accounts = Object.entries(snap.pos || {}), lists = accounts.map(([, list]) => list), held = (name) => lists.some((list) => (list || []).some((x) => x[0] === name));
  const name = held(coin) ? coin : held(`k${coin}`) ? `k${coin}` : coin, unit = name === coin ? 1 : 1000;
  let oldest = Infinity;
  for (const [address, list] of accounts) {
    const p = (list || []).find((x) => x[0] === name);
    if (!p) continue;
    const szi = (Number(p[1]) || 0) * unit, usd = Math.abs(Number(p[2]) || 0), lp = Number(p[3]) / unit;
    if (!szi || !usd) continue;
    // When this wallet was read: the file stands as of the oldest of those it holds, so a level the price crossed since is taken away by the
    // page's own candles, never kept because another wallet was read later (review 2026-12-21).
    oldest = Math.min(oldest, Number(snap.posTimes?.[address]) || Infinity);
    wallets++; value += usd; size += Math.abs(szi);
    if (lp > 0 && Number.isFinite(lp)) rows.push([lp, usd, szi > 0]);
  }
  if (!rows.length || !(size > 0)) return null;
  const mark = value / size, step = stepFor(mark), bins = new Map();
  for (const [lp, usd, long] of rows) {
    const k = Math.floor(lp / step);
    // A liquidation price over 100 times the mark is no level price can reach (a short with next to no margin used: SHIB's at 44.52 near
    // 0.000003; Tester, 2026-12-21), and its bin would not fit the page's 32-bit bins: left out.
    if (k < 0 || k * step > 1e9 || k > 2_147_483_647 || lp > mark * 100) continue;
    const b = bins.get(k) || [k, 0, 0, 0, 0, 0, 0, 0, 0];
    // The cohort cron keeps no margin mode: every position is put with cross margin (the levels file's second and fourth parts).
    if (long) { b[2] += usd; b[5]++; b[7] = Math.max(b[7], usd); } else { b[4] += usd; b[6]++; b[8] = Math.max(b[8], usd); }
    bins.set(k, b);
  }
  const at = Number.isFinite(oldest) ? oldest : snap.positionsAt || snap.at || now;
  return {
    v: 2, coin, venue: 'hyperliquid', attribution: SAMPLE_ATTRIBUTION,
    sample: { wallets: snap.total || 0, read: snap.read || 0, holding: wallets },
    snapshot: { id: `ryuu${at}`, asOf: at, createdAt: at, completedAt: at, fetchedAt: Math.max(at, now) },
    mark: Number(mark.toPrecision(8)), positions: rows.length, withLiquidation: rows.length, step,
    bins: [...bins.values()].sort((a, b) => a[0] - b[0]).map((b) => b.map((x, i) => (i >= 1 && i <= 4) || i >= 7 ? Math.round(x) : x)),
  };
}
