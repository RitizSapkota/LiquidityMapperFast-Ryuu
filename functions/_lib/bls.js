// Ryuu Capital (2026-12-07, directive 12 §1.4): released US figures from the Bureau of Labor Statistics public API, shared by /api/macro and
// the publish script (scripts/ryuu-macro.mjs). With a registration key (free from bls.gov) it uses API v2 (500 requests a day per key);
// without one v1, whose small keyless daily allowance can run out on shared servers.

const SERIES = { cpi: 'CUUR0000SA0', cpiSa: 'CUSR0000SA0', core: 'CUUR0000SA0L1E', nfp: 'CES0000000001', unemp: 'LNS14000000' };

export async function bls(key) {
  const y = new Date().getUTCFullYear();
  const url = `https://api.bls.gov/publicAPI/${key ? 'v2' : 'v1'}/timeseries/data/`;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: Object.values(SERIES), startyear: String(y - 2), endyear: String(y), ...(key ? { registrationkey: key } : {}) }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || j?.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS answered ${r.status}${j?.message?.[0] ? `: ${j.message[0].replace(/\s+/g, ' ')}` : ''}`);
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
  out.at = Date.now();
  return out;
}

