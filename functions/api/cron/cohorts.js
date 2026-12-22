// Ryuu Capital (2026-12-09, directive 21 §5.2): POST /api/cron/cohorts: one run of the server-side Smart Money & Cohorts read
// (functions/_lib/cohorts.js), called every minute by the ryuu-cohort-cron Worker. Safe to call any number of times: a run starts at most
// once every 50 seconds. The answer is only ok.
import { json } from '../../_lib/stripe.js';
import { cohortRun } from '../../_lib/cohorts.js';
import { cronAllowed, cronRecord } from '../../_lib/cron.js';
import { db } from '../../_lib/db.js';
import { siteOrigin } from '../../_lib/site.js';
import { etfSync } from '../../_lib/etf-sync.js';

const LOCK = new Request('https://ryuu-cron.internal/cohorts');

export async function onRequestPost({ request, env }) {
  if (!(await cronAllowed(env, request))) return json({ ok: false }, 401);
  if (await caches.default.match(LOCK).catch(() => null)) return json({ ok: true, skipped: 'ran in the last 50 seconds' });
  await caches.default.put(LOCK, new Response('1', { headers: { 'Cache-Control': 'max-age=50' } })).catch(() => {});
  try {
    // 2026-12-09: the ETF flows first (one asset at most every 3 hours; nothing without SOSO_API_KEY). A minute that syncs one gives the
    // cohorts a rest: Cloudflare allows 50 outside requests a run, and the two together went past it.
    const etf = await etfSync(env).catch((e) => ({ ok: false, error: e.message }));
    if (etf && !etf.skipped) return json({ ok: true });
    const out = await cohortRun(env, siteOrigin(env, request.url));
    if (!out.read) throw new Error('no wallet could be read');
    return json({ ok: true });
  } catch (err) {
    console.error('cohorts', err);
    await cronRecord(await db(env).catch(() => null), 'cohorts', false, err.message);
    return json({ ok: false }, 500);
  }
}
