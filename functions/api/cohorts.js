// Ryuu Capital (2026-12-09, directive 21 §5.2): GET /api/cohorts: the stored Smart Money & Cohorts snapshot (functions/_lib/cohorts.js).
// Members only (functions/_middleware.js, gate_cohorts). Cached 30 s at the edge so a busy minute costs one database read.
import { json } from '../_lib/stripe.js';
import { cohortSnapshot } from '../_lib/cohorts.js';

const KEY = new Request('https://ryuu-cache.internal/cohorts-snapshot');

export async function onRequestGet({ env }) {
  const hit = await caches.default.match(KEY).catch(() => null);
  if (hit) { const r = new Response(hit.body, hit); r.headers.set('Cache-Control', 'private, no-store'); return r; }
  const snap = await cohortSnapshot(env).catch((e) => { console.error('cohorts', e); return null; });
  if (!snap) return json({ ok: false, error: 'The cohort cache is not connected.' }, 503);
  const body = JSON.stringify({ ok: true, ...snap });
  await caches.default.put(KEY, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=30' } })).catch(() => {});
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });
}
