// Ryuu Capital (2026-12-07): GET /api/etf?asset=btc|eth|sol&days=60: US spot ETF daily net flows (US$ millions) the owner pasted from
// Farside Investors in the back office. Shown with the credit "Data: Farside Investors" (Farside's condition for using its data).
import { db } from '../_lib/db.js';

const ASSETS = ['btc', 'eth', 'sol'];
const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store' } });

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const asset = ASSETS.includes(url.searchParams.get('asset')) ? url.searchParams.get('asset') : 'btc';
  const days = Math.min(400, Math.max(5, Number(url.searchParams.get('days')) || 60));
  const credit = { name: 'Farside Investors', url: 'https://farside.co.uk/' };
  let d;
  try { d = await db(env); } catch { d = null; }
  if (!d) return out({ asset, rows: [], have: [], credit });
  const [rows, have] = await Promise.all([
    d.prepare('SELECT day, total, funds FROM etf WHERE asset = ? ORDER BY day DESC LIMIT ?').bind(asset, days).all(),
    d.prepare('SELECT asset, MAX(day) last FROM etf GROUP BY asset').all(),
  ]);
  return out({
    asset, credit,
    have: (have.results ?? []).map((r) => ({ asset: r.asset, last: r.last })),
    rows: (rows.results ?? []).reverse().map((r) => ({ d: r.day, total: r.total, funds: JSON.parse(r.funds || '{}') })),
  });
}
