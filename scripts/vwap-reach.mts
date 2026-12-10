// Ryuu (2026-12-10): how far back each venue's candles reach for an anchored VWAP (hourly to 400 days, daily beyond). Run: npm run build:tools, then node build/tools/scripts/vwap-reach.mjs
import { readCandles, webGet } from '../src/shared/history.ts';
const DAY = 86_400_000, now = Date.now();
for (const v of ['binance', 'binancespot', 'bybit', 'okx', 'coinbase']) {
  for (const [label, bar, days] of [['1h x 400d', 3_600_000, 400], ['1d x 600d', DAY, 600]] as const) {
    try {
      const r = await readCandles(`${v}:x`, bar, now - days * DAY, now, webGet, undefined, 32, { pageSize: 499, strict: true });
      const got = r.rows.length ? Math.round((now - r.rows[0]![0]) / DAY) : 0;
      console.log(v.padEnd(12), label, '->', got, 'days', r.stop);
    } catch (e) { console.log(v, label, 'ERR', String(e).slice(0, 80)); }
  }
}
