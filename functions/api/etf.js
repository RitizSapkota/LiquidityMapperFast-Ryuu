// Ryuu Capital (2026-12-07): GET /api/etf?asset=btc|eth|sol&days=60: US spot ETF daily net flows (US$ millions) from Farside Investors,
// pasted by the owner in the back office (Site tab). Shown with the credit "Data: Farside Investors" (Farside's condition for using its data).
// Answers the latest completed session's date, the daily rows (oldest first) and the all-time cumulative: Farside's own Total row when it
// was pasted, else the sum of the days stored.
import { db, settings, gateMode } from '../_lib/db.js';
import { readMember } from '../_lib/member.js';

// Directive 10 / 2.1: visitors get the headline (latest session, 7-day, 30-day, cumulative) and the last 3 trading days of totals;
// the full daily history and the fund-by-fund split are for members and the owner. Enforced here, not only blurred on the page.
const PREVIEW_DAYS = 3;

const ASSETS = ['btc', 'eth', 'sol'];
const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const asset = ASSETS.includes(url.searchParams.get('asset')) ? url.searchParams.get('asset') : 'btc';
  const days = Math.min(400, Math.max(5, Number(url.searchParams.get('days')) || 60));
  // 2026-12-09: filled automatically from SoSoValue's API once SOSO_API_KEY is set (functions/_lib/etf-sync.js); before that, pasted from Farside.
  const credit = env.SOSO_API_KEY ? { name: 'SoSoValue', url: 'https://sosovalue.com/assets/etf/us-btc-spot' } : { name: 'Farside Investors', url: 'https://farside.co.uk/' };
  let d;
  try { d = await db(env); } catch { d = null; }
  if (!d) return out({ asset, rows: [], have: [], cumulative: null, credit });
  const [rows, have, cum, sum] = await Promise.all([
    d.prepare('SELECT day, total, funds FROM etf WHERE asset = ? AND total IS NOT NULL ORDER BY day DESC LIMIT ?').bind(asset, days).all(),
    d.prepare('SELECT asset, MAX(day) last FROM etf WHERE total IS NOT NULL GROUP BY asset').all(),
    d.prepare('SELECT asof, total, funds FROM etf_cum WHERE asset = ?').bind(asset).first(),
    d.prepare('SELECT SUM(total) total, MIN(day) since, MAX(day) last FROM etf WHERE asset = ? AND total IS NOT NULL').bind(asset).first(),
  ]);
  let list = (rows.results ?? []).reverse().map((r) => ({ d: r.day, total: r.total, funds: JSON.parse(r.funds || '{}') }));
  const latest = list.length ? list[list.length - 1].d : null;
  const net = (n) => list.slice(-n).reduce((s, r) => s + (r.total || 0), 0);
  const summary = { d7: net(7), d30: net(30), n30: Math.min(30, list.length) };
  const member = await readMember(request, env).catch(() => ({ ok: false }));
  // Directive 25 §2: the preview unless the owner opened it fully (Back Office > Access).
  const locked = !member.ok && gateMode(await settings(env), 'gate_etf') !== 'full';
  if (locked) list = list.slice(-PREVIEW_DAYS).map((r) => ({ d: r.d, total: r.total, funds: {} }));
  // Farside's Total row, moved forward by any day stored after it was pasted; else the stored days alone.
  let cumulative = null;
  if (cum) {
    const later = await d.prepare('SELECT COALESCE(SUM(total), 0) t FROM etf WHERE asset = ? AND day > ? AND total IS NOT NULL').bind(asset, cum.asof).first();
    cumulative = { total: cum.total + (later?.t || 0), since: 'launch', asof: latest || cum.asof, funds: locked ? {} : JSON.parse(cum.funds || '{}') };
  } else if (sum?.total != null) cumulative = { total: sum.total, since: sum.since, asof: sum.last };
  return out({ asset, credit, latest, locked, preview: locked ? PREVIEW_DAYS : null, summary, cumulative, have: (have.results ?? []).map((r) => ({ asset: r.asset, last: r.last })), rows: list });
}
