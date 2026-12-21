// Ryuu Capital (2026-12-21): GET /api/levels/<coin>: one coin's liquidation levels from the tracked wallets (functions/_lib/liq-sample.js), in
// the levels file's format. Members (or everyone where Back Office > Access sets the cohorts to Full public), as /api/cohorts. Cached a minute.
import { json } from '../../_lib/stripe.js';
import { cohortSnapshot } from '../../_lib/cohorts.js';
import { sampleLevels } from '../../_lib/liq-sample.js';
import { readMember } from '../../_lib/member.js';
import { settings, gateMode } from '../../_lib/db.js';

export async function onRequestGet({ env, request, params }) {
  const set = await settings(env);
  if (set.flag_liqcoins === 'off') return json({ ok: false, error: 'off' }, 404);
  const coin = String(params.coin || '').toUpperCase();
  if (!/^[A-Z0-9]{1,12}$/.test(coin)) return json({ ok: false, error: 'coin' }, 400);
  if (gateMode(set, 'gate_cohorts') !== 'full' && !(await readMember(request, env).catch(() => ({ ok: false }))).ok) return json({ ok: false, error: 'members' }, 403);
  const key = new Request(`https://ryuu-cache.internal/levels/${coin}`);
  const hit = await caches.default.match(key).catch(() => null);
  if (hit) { const r = new Response(hit.body, hit); r.headers.set('Cache-Control', 'private, no-store'); return r; }
  const snap = await cohortSnapshot(env, { times: true }).catch((e) => { console.error('levels', e); return null; });
  if (!snap) return json({ ok: false, error: 'The cohort cache is not connected.' }, 503);
  const file = sampleLevels(snap, coin);
  // A coin no tracked wallet holds is kept a minute too (Tester, 2026-12-21: each ask read the whole snapshot again).
  const status = file ? 200 : 404, body = JSON.stringify(file ?? { ok: false, error: 'none' });
  await caches.default.put(key, new Response(body, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=60' } })).catch(() => {});
  return new Response(body, { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });
}
