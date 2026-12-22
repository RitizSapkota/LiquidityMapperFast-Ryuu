// Ryuu Capital (2026-12-09, directive 21 §5.2): a tiny scheduled Worker. Every minute it asks the site to read the next slice of the
// Hyperliquid wallet groups (POST https://ryuucapital.xyz/api/cron/cohorts). Its one optional secret is CRON_SECRET (the same as the site's). It has no public address (workers_dev
// off): the site does the work. Deploy: npx wrangler deploy -c services/cohort-cron/wrangler.toml
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const res = await fetch(`${env.SITE_URL || 'https://ryuucapital.xyz'}/api/cron/cohorts`, { method: 'POST', headers: { 'User-Agent': 'ryuu-cohort-cron', ...(env.CRON_SECRET ? { Authorization: `Bearer ${env.CRON_SECRET}` } : {}) } });
      console.log('cohorts', res.status, await res.text());
      if (!res.ok) throw new Error(`the site answered ${res.status}`);   // shows as a failed run in Cloudflare
    })());
  },
};
