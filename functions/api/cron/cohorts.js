// Ryuu Capital (2026-12-09, directive 21 §5.2): POST /api/cron/cohorts: one run of the server-side Smart Money & Cohorts read
// (functions/_lib/cohorts.js), called every minute by the ryuu-cohort-cron Worker. Safe to call any number of times: a run starts at most
// once every 50 seconds. The answer is counts only.
import { json } from '../../_lib/stripe.js';
import { cohortRun } from '../../_lib/cohorts.js';
import { siteOrigin } from '../../_lib/site.js';

const LOCK = new Request('https://ryuu-cron.internal/cohorts');

export async function onRequestPost({ request, env }) {
  if (await caches.default.match(LOCK).catch(() => null)) return json({ ok: true, skipped: 'ran in the last 50 seconds' });
  await caches.default.put(LOCK, new Response('1', { headers: { 'Cache-Control': 'max-age=50' } })).catch(() => {});
  try {
    const out = await cohortRun(env, siteOrigin(env, request.url));
    return json({ ok: true, ...out });
  } catch (err) {
    console.error('cohorts', err);
    return json({ ok: false, error: err.message }, 500);
  }
}
