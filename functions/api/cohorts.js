// Ryuu Capital (2026-12-09, directive 21 §5.2): GET /api/cohorts: the stored Smart Money & Cohorts snapshot (functions/_lib/cohorts.js).
// Members (and everyone when Back Office > Access sets it to Full public); anyone else gets the preview below (directive 25 §2). Cached 30 s at the edge so a busy minute costs one database read.
import { json } from '../_lib/stripe.js';
import { cohortSnapshot } from '../_lib/cohorts.js';
import { readMember } from '../_lib/member.js';
import { settings, gateMode } from '../_lib/db.js';

// Directive 25 §2: what the public preview gets: BTC only, the summary across every tracked account and three sample groups. Worked out
// here, so the wallet list, the other groups, liquidations, stops and position changes never reach a visitor's browser.
const PREVIEW_KEY = new Request('https://ryuu-cache.internal/cohorts-preview');
async function preview(env, request) {
  const hit = await caches.default.match(PREVIEW_KEY).catch(() => null);
  if (hit) return hit.text();
  const snap = await cohortSnapshot(env).catch(() => null);
  const file = env.ASSETS ? await env.ASSETS.fetch(new URL('/data/cohorts.json', request.url)).then((r) => r.ok ? r.json() : null).catch(() => null) : null;
  if (!snap || !file || !snap.read) return null;   // nothing read yet: say it is refreshing, never show $0
  const btc = (i) => (snap.pos[`0x${file.wallets[i]}`] || []).find((p) => p[0] === 'BTC');
  const sum = (idx) => { let long = 0, short = 0, n = 0; for (const i of idx) { const p = btc(i); if (!p) continue; n++; const v = Math.abs(Number(p[2]) || 0); if (Number(p[1]) > 0) long += v; else if (Number(p[1]) < 0) short += v; } return { long, short, n }; };
  const all = sum([...new Set(file.groups.flatMap((g) => g.pos))]);
  const pick = [file.groups.find((g) => g.kind === 'profit'), file.groups.filter((g) => g.kind === 'profit')[1], file.groups.find((g) => g.kind !== 'profit')].filter(Boolean);
  const body = JSON.stringify({ ok: true, preview: true, coin: 'BTC', built: file.built, groups: file.groups.length, accounts: snap.read, at: snap.positionsAt || snap.at,
    summary: { long: Math.round(all.long), short: Math.round(all.short), holders: all.n },
    rows: pick.map((g) => { const t = sum(g.pos); return { name: g.name, rule: g.rule, count: g.count, kind: g.kind, holders: t.n, sampled: g.pos.length, long: Math.round(t.long), short: Math.round(t.short) }; }) });
  await caches.default.put(PREVIEW_KEY, new Response(body, { headers: { 'Cache-Control': 'max-age=30' } })).catch(() => {});
  return body;
}

const KEY = new Request('https://ryuu-cache.internal/cohorts-snapshot');

export async function onRequestGet({ env, request }) {
  if (gateMode(await settings(env), 'gate_cohorts') !== 'full' && !(await readMember(request, env).catch(() => ({ ok: false }))).ok) {
    const body = await preview(env, request);
    if (!body) return json({ ok: false, preview: true, error: 'The cohort data is being refreshed.' });
    return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });
  }
  const hit = await caches.default.match(KEY).catch(() => null);
  if (hit) { const r = new Response(hit.body, hit); r.headers.set('Cache-Control', 'private, no-store'); return r; }
  const snap = await cohortSnapshot(env).catch((e) => { console.error('cohorts', e); return null; });
  if (!snap) return json({ ok: false, error: 'The cohort cache is not connected.' }, 503);
  const body = JSON.stringify({ ok: true, ...snap });
  await caches.default.put(KEY, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=30' } })).catch(() => {});
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });
}
