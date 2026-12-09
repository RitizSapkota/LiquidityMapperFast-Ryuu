// Ryuu Capital (2026-12-09): automatic US spot ETF flows from SoSoValue's official API (https://sosovalue.gitbook.io/soso-value-api-doc),
// free key from https://sosovalue.com/developer/dashboard, stored as the Cloudflare secret SOSO_API_KEY. Replaces the daily paste from
// Farside (which blocks automated access). Called by the every-minute ryuu-cohort-cron run (functions/api/cron/cohorts.js) and by
// Back office > Site > "Sync ETF flows now". One asset per call, each asset at most once every 3 hours, so a call stays far under the
// key's 20 requests a minute (a list, a summary and one history per fund: 14 for BTC).
// Figures are written in US$ millions into the same tables the pasted tables use (etf, etf_cum); pasting still works and a later sync
// overwrites the same days with SoSoValue's settled figures. The newest row (T+1, flows still null) is skipped until it settles.
import { db } from './db.js';

const BASE = 'https://openapi.sosovalue.com/openapi/v1';
export const ETF_ASSETS = ['btc', 'eth', 'sol'];
const EVERY_MS = 3 * 3600_000;
const lockKey = (a) => new Request(`https://ryuu-cron.internal/etf2-${a}`);
const m = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) / 1e5) / 10);   // USD -> US$ millions, 1 decimal

async function soso(env, path) {
  const r = await fetch(BASE + path, { headers: { 'x-soso-api-key': env.SOSO_API_KEY, Accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || (j.code !== 0 && j.code !== undefined)) throw new Error(`SoSoValue ${r.status}: ${j?.message || 'no answer'}`);
  return j.data ?? j;
}

/** Turns SoSoValue's answers into rows { d, total, funds } (oldest first) and the cumulative-since-launch figure. Pure: tested. */
export function rowsFromSoso(summary, histories) {
  const days = new Map();
  for (const s of summary || []) {
    if (s?.date && s.total_net_inflow != null) days.set(s.date, { d: s.date, total: m(s.total_net_inflow), funds: {} });
  }
  const cumFunds = {};
  for (const [ticker, hist] of Object.entries(histories || {})) {
    let newest = null;
    for (const h of hist || []) {
      if (!h?.date || h.net_inflow == null) continue;
      const row = days.get(h.date) ?? (days.set(h.date, { d: h.date, total: null, funds: {} }), days.get(h.date));
      row.funds[ticker] = m(h.net_inflow);
      if (h.cum_inflow != null && (!newest || h.date > newest.date)) newest = h;
    }
    if (newest) cumFunds[ticker] = m(newest.cum_inflow);
  }
  const rows = [...days.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  for (const r of rows) if (r.total == null) r.total = Math.round(Object.values(r.funds).reduce((s, v) => s + (v || 0), 0) * 10) / 10;
  const top = (summary || []).filter((s) => s?.cum_net_inflow != null).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const cumulative = top ? { asof: top.date, total: m(top.cum_net_inflow), funds: cumFunds } : null;
  return { rows, cumulative };
}

/** One sync step. force: sync this asset now (the back-office button). Answers what it did; never throws. */
export async function etfSync(env, { asset = null, force = false } = {}) {
  if (!env.SOSO_API_KEY) return { ok: false, skipped: 'SOSO_API_KEY is not set' };
  const d = await db(env).catch(() => null);
  if (!d) return { ok: false, skipped: 'no database' };
  let pick = asset && ETF_ASSETS.includes(asset) ? asset : null;
  if (!pick) {
    for (const a of ETF_ASSETS) if (!(await caches.default.match(lockKey(a)).catch(() => null))) { pick = a; break; }
  } else if (!force && (await caches.default.match(lockKey(pick)).catch(() => null))) pick = null;
  if (!pick) return { ok: true, skipped: 'all assets synced in the last 3 hours' };
  await caches.default.put(lockKey(pick), new Response('1', { headers: { 'Cache-Control': `max-age=${EVERY_MS / 1000}` } })).catch(() => {});
  try {
    const sym = pick.toUpperCase();
    // The fund list is needed; the day totals are not (they are the funds' sum when the summary is refused).
    const list = await soso(env, `/etfs?symbol=${sym}&country_code=US`);
    const errs = [];
    const summary = await soso(env, `/etfs/summary-history?symbol=${sym}&country_code=US&limit=300`).catch((e) => { errs.push(`summary: ${e.message}`); return []; });
    const tickers = (Array.isArray(list) ? list : list?.list || []).map((e) => e.ticker).filter((t) => /^[A-Z0-9.]{1,8}$/.test(t || '')).slice(0, 16);
    const histories = {};
    for (const t of tickers) histories[t] = await soso(env, `/etfs/${encodeURIComponent(t)}/history`).catch((e) => { errs.push(`${t}: ${e.message}`); return []; });
    const { rows, cumulative } = rowsFromSoso(summary, histories);
    if (!rows.length) {
      // Nothing usable (a per-minute limit, or no settled day yet): try again in 5 minutes, not 3 hours.
      await caches.default.put(lockKey(pick), new Response('1', { headers: { 'Cache-Control': 'max-age=300' } })).catch(() => {});
      return await remember(d, { ok: false, asset: pick, error: `No settled days from SoSoValue (${tickers.length} funds listed)${errs.length ? `: ${errs.slice(0, 2).join('; ')}` : ''}`.slice(0, 300) });
    }
    for (let i = 0; i < rows.length; i += 50) {
      await d.batch(rows.slice(i, i + 50).map((r) => d.prepare('INSERT INTO etf (asset, day, total, funds) VALUES (?, ?, ?, ?) ON CONFLICT(asset, day) DO UPDATE SET total = excluded.total, funds = excluded.funds')
        .bind(pick, r.d, r.total, JSON.stringify(r.funds))));
    }
    if (cumulative) await d.prepare('INSERT INTO etf_cum (asset, asof, total, funds) VALUES (?, ?, ?, ?) ON CONFLICT(asset) DO UPDATE SET asof = excluded.asof, total = excluded.total, funds = excluded.funds WHERE excluded.asof >= etf_cum.asof')
      .bind(pick, cumulative.asof, cumulative.total, JSON.stringify(cumulative.funds)).run();
    return await remember(d, { ok: true, asset: pick, days: rows.length, last: rows[rows.length - 1].d, funds: tickers.length });
  } catch (err) {
    await caches.default.delete(lockKey(pick)).catch(() => {});
    // A failed key or limit waits 5 minutes before the next try, not 3 hours.
    await caches.default.put(lockKey(pick), new Response('1', { headers: { 'Cache-Control': 'max-age=300' } })).catch(() => {});
    return await remember(d, { ok: false, asset: pick, error: String(err.message || err).slice(0, 200) });
  }
}

/** Kept for Back office > Site: the last sync of each asset and what it said. */
async function remember(d, out) {
  const note = out.ok ? `${out.days} days to ${out.last}, ${out.funds} funds` : out.error;
  await d.prepare('INSERT INTO etf_sync (asset, at, ok, note) VALUES (?, ?, ?, ?) ON CONFLICT(asset) DO UPDATE SET at = excluded.at, ok = excluded.ok, note = excluded.note')
    .bind(out.asset, Date.now(), out.ok ? 1 : 0, note).run().catch(() => {});
  return out;
}
