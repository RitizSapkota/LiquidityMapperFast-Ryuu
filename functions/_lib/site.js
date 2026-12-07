// Ryuu Capital (directive 14 §0, 2026-12-07): the site's home is https://ryuucapital.xyz (Cloudflare Pages custom domain, verified in Resend).
// Links that leave the page (emails, Stripe's return) point there whichever address the request came in on; a local test server keeps its own
// address so a link made there opens there. SITE_URL in Cloudflare Pages overrides the home, EMAIL_FROM the sender.
export const SITE = 'https://ryuucapital.xyz';
export const DEFAULT_FROM = 'Ryuu Capital <noreply@ryuucapital.xyz>';

/** Where a link sent out of this request should point. */
export function siteOrigin(env, requestUrl) {
  const u = new URL(requestUrl);
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) || u.hostname.endsWith('.localhost')) return u.origin;
  return String(env?.SITE_URL || SITE).replace(/\/+$/, '');
}
