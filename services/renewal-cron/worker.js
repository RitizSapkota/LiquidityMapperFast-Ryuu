// Ryuu Capital (2026-12-08, directive 16 §2.1): a tiny scheduled Worker. Once a day it asks the site to send the 6-month subscription
// reminders that are due (POST https://ryuucapital.xyz/api/cron/renewals). Its one optional secret is CRON_SECRET (the same as the site's). It has no public address (workers_dev off):
// the site does the work and never sends a reminder twice. Deploy: npx wrangler deploy -c services/renewal-cron/wrangler.toml
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const res = await fetch(`${env.SITE_URL || 'https://ryuucapital.xyz'}/api/cron/renewals`, { method: 'POST', headers: { 'User-Agent': 'ryuu-renewal-cron', ...(env.CRON_SECRET ? { Authorization: `Bearer ${env.CRON_SECRET}` } : {}) } });
      console.log('renewals', res.status, await res.text());
      if (!res.ok) throw new Error(`the site answered ${res.status}`);   // shows as a failed run in Cloudflare
    })());
  },
};
