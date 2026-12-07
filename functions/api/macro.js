// Ryuu Capital (2026-12-07, directive 12 §1.4): GET /api/macro: the released figures behind the economic calendar, from the official
// sources only. US Bureau of Labor Statistics public API (v1, no key): CPI all items (not seasonally adjusted, for the year-on-year rate,
// and seasonally adjusted, for the month-on-month rate), core CPI, nonfarm payrolls and the unemployment rate. Federal Reserve Bank of
// New York: the federal funds target range by day (from its EFFR publication), which shows what each FOMC meeting decided. Cached 6 hours
// at the edge: BLS allows few keyless requests a day. Consensus forecasts are licensed data and are not included.
const BLS = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
const SERIES = { cpi: 'CUUR0000SA0', cpiSa: 'CUSR0000SA0', core: 'CUUR0000SA0L1E', nfp: 'CES0000000001', unemp: 'LNS14000000' };

async function bls() {
  const y = new Date().getUTCFullYear();
  const r = await fetch(BLS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: Object.values(SERIES), startyear: String(y - 2), endyear: String(y) }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS answered ${r.status}${j?.message?.[0] ? `: ${j.message[0]}` : ''}`);
  const by = {};
  for (const s of j.Results.series) {
    const m = {};
    for (const d of s.data) if (/^M(0[1-9]|1[0-2])$/.test(d.period) && d.value !== '-') m[`${d.year}-${d.period.slice(1)}`] = Number(d.value);
    by[s.seriesID] = m;
  }
  const prev = (k, n) => { const [yy, mm] = k.split('-').map(Number), t = new Date(Date.UTC(yy, mm - 1 - n, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
  const round = (v, d) => v == null || !Number.isFinite(v) ? null : Number(v.toFixed(d));
  const out = { cpi: {}, nfp: {} };
  for (const k of Object.keys(by[SERIES.cpi] || {})) {
    const a = by[SERIES.cpi], c = by[SERIES.core] || {}, sa = by[SERIES.cpiSa] || {};
    out.cpi[k] = {
      yoy: a[prev(k, 12)] ? round((a[k] / a[prev(k, 12)] - 1) * 100, 1) : null,
      mom: sa[k] && sa[prev(k, 1)] ? round((sa[k] / sa[prev(k, 1)] - 1) * 100, 1) : null,
      core: c[k] && c[prev(k, 12)] ? round((c[k] / c[prev(k, 12)] - 1) * 100, 1) : null,
    };
  }
  for (const k of Object.keys(by[SERIES.nfp] || {})) {
    const n = by[SERIES.nfp], u = by[SERIES.unemp] || {};
    out.nfp[k] = { change: n[prev(k, 1)] != null ? Math.round(n[k] - n[prev(k, 1)]) : null, unemp: u[k] ?? null };   // payrolls in thousands
  }
  return out;
}

async function fedRange() {
  const r = await fetch('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json', { headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.refRates) throw new Error(`New York Fed answered ${r.status}`);
  return j.refRates.map((x) => [x.effectiveDate, x.targetRateFrom, x.targetRateTo]).filter((x) => x[1] != null).sort((a, b) => a[0] < b[0] ? -1 : 1);
}

export async function onRequestGet({ request }) {
  const cache = caches.default, key = new Request(new URL('/api/macro', request.url).toString());
  const hit = await cache.match(key); if (hit) return hit;
  const body = { asOf: Date.now(), sources: { bls: 'https://www.bls.gov/developers/', fed: 'https://www.newyorkfed.org/markets/reference-rates/effr' }, errors: [] };
  await Promise.all([
    bls().then((v) => Object.assign(body, v)).catch((e) => body.errors.push(e.message)),
    fedRange().then((v) => { body.fed = v; }).catch((e) => body.errors.push(e.message)),
  ]);
  const ok = !body.errors.length;
  const res = new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${ok ? 3600 : 120}` } });
  if (ok) { const keep = new Response(res.clone().body, res); keep.headers.set('Cache-Control', 'public, max-age=21600'); await cache.put(key, keep).catch(() => {}); }
  return res;
}
