// Ryuu Capital (2026-12-08, directive 16 §2.1): POST /api/cron/renewals: the daily 6-month renewal-reminder run (functions/_lib/lifecycle.js).
// Called once a day by the ryuu-renewal-cron Worker (services/renewal-cron). It is safe to call any number of times: each reminder is sent
// once (recorded in RYUU_DB and keyed in Resend), and a run starts at most once every 10 minutes. The answer is only ok; the counts are in Back Office, Health.
// The same run deletes daily usage figures older than 13 months (the Privacy Policy's retention period).
import { json } from '../../_lib/stripe.js';
import { purgeUsage, renewalRun } from '../../_lib/lifecycle.js';
import { cronAllowed, cronRecord } from '../../_lib/cron.js';
import { db } from '../../_lib/db.js';
import { siteOrigin } from '../../_lib/site.js';

const LOCK = new Request('https://ryuu-cron.internal/renewals');

export async function onRequestPost({ request, env }) {
  if (!(await cronAllowed(env, request))) return json({ ok: false }, 401);
  if (await caches.default.match(LOCK).catch(() => null)) return json({ ok: true, skipped: 'ran in the last 10 minutes' });
  await caches.default.put(LOCK, new Response('1', { headers: { 'Cache-Control': 'max-age=600' } })).catch(() => {});
  try {
    const purged = await purgeUsage(env).catch((e) => { console.error('purge', e); return 0; });   // the Privacy Policy's 13 months
    const out = { ...(await renewalRun(env, siteOrigin(env, request.url))), purged };
    console.log('renewals', JSON.stringify(out));
    await cronRecord(await db(env), 'renewals', !out.failed, `${out.checked} checked, ${out.reminded} reminded, ${out.failed} failed`);
    return json({ ok: true });
  } catch (err) {
    console.error('renewals', err);
    await cronRecord(await db(env).catch(() => null), 'renewals', false, err.message);
    return json({ ok: false }, 500);
  }
}
