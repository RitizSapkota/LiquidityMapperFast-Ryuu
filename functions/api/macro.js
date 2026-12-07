// Ryuu Capital (2026-12-07, directive 12 §1.4): GET /api/macro: the released figures behind the economic calendar, from the official
// sources only. US Bureau of Labor Statistics public API (v2 with the free BLS_API_KEY if set, else keyless v1): CPI all items (not seasonally adjusted, for the year-on-year rate,
// and seasonally adjusted, for the month-on-month rate), core CPI, nonfarm payrolls and the unemployment rate. Federal Reserve Bank of
// New York: the federal funds target range by day (from its EFFR publication), which shows what each FOMC meeting decided. Cached 6 hours
// at the edge: BLS allows few requests a day. Consensus forecasts are licensed data and are not included.
import { bls } from '../_lib/bls.js';
import { db } from '../_lib/db.js';

async function fedRange() {
  const r = await fetch('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json', { headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.refRates) throw new Error(`New York Fed answered ${r.status}`);
  return j.refRates.map((x) => [x.effectiveDate, x.targetRateFrom, x.targetRateTo]).filter((x) => x[1] != null).sort((a, b) => a[0] < b[0] ? -1 : 1);
}

// When BLS refuses (its keyless allowance is shared and runs out), the last good answer is used: kept in D1 on every success, and shipped
// with each publish in /data/macro.json. The answer then says when those figures were read.
async function lastGood(env, request, d) {
  const row = d ? await d.prepare("SELECT value FROM cache WHERE key = 'macro_bls'").first().catch(() => null) : null;
  const kept = row ? JSON.parse(row.value) : null;
  const r = await (env.ASSETS ? env.ASSETS.fetch(new URL('/data/macro.json', request.url)) : fetch(new URL('/data/macro.json', request.url))).catch(() => null);
  const shipped = r && r.ok ? await r.json().catch(() => null) : null;
  return [kept, shipped].filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;   // the newer of the two
}

export async function onRequestGet({ request, env }) {
  const cache = caches.default, key = new Request(new URL('/api/macro', request.url).toString());
  const hit = await cache.match(key); if (hit) return hit;
  const body = { asOf: Date.now(), sources: { bls: 'https://www.bls.gov/developers/', fed: 'https://www.newyorkfed.org/markets/reference-rates/effr' }, errors: [] };
  await Promise.all([
    (async () => {
      const d = await db(env).catch(() => null);
      try {
        const v = await bls(env.BLS_API_KEY);
        Object.assign(body, v);
        if (d) await d.prepare("INSERT INTO cache (key, at, value) VALUES ('macro_bls', ?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at, value = excluded.value").bind(Date.now(), JSON.stringify(v)).run().catch(() => {});
      } catch (e) {
        const old = await lastGood(env, request, d);
        if (old) { Object.assign(body, old); body.blsStale = old.at || null; } else body.errors.push(e.message);
      }
    })(),
    fedRange().then((v) => { body.fed = v; }).catch((e) => body.errors.push(e.message)),
  ]);
  const ok = !body.errors.length && !body.blsStale;
  const res = new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${ok ? 3600 : 120}` } });
  if (!body.errors.length) { const keep = new Response(res.clone().body, res); keep.headers.set('Cache-Control', `public, max-age=${ok ? 21600 : 3600}`); await cache.put(key, keep).catch(() => {}); }
  return res;
}
