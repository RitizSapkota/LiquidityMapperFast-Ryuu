// Ryuu Capital (2026-12-05): a small Stripe client for Cloudflare Pages Functions (fetch + Web Crypto, no SDK).
// Managed Payments needs the preview API version below (Stripe's Managed Payments blueprint); Stripe then handles sales tax / VAT / GST,
// fraud screening and customer transaction support as the merchant of record.
export const MANAGED_PAYMENTS_VERSION = '2026-02-25.preview';

/** Form-encode nested params the way Stripe's API expects: a[b][0][c]=v. */
export function formEncode(params, prefix = '') {
  const out = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === 'object') out.push(formEncode(value, name));
    else out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
  }
  return out.filter(Boolean).join('&');
}

/** Call the Stripe API. Throws with Stripe's message when it answers with an error. */
export async function stripe(env, method, path, params, { version = MANAGED_PAYMENTS_VERSION, idempotencyKey } = {}) {
  if (!env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set');
  const headers = { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' };
  if (version) headers['Stripe-Version'] = version;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const query = method === 'GET' && params ? `?${formEncode(params)}` : '';
  const res = await fetch(`https://api.stripe.com/v1${path}${query}`, { method, headers, body: method === 'GET' ? undefined : formEncode(params ?? {}) });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? `Stripe answered ${res.status}`);
  return body;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verify a webhook's Stripe-Signature header (t=timestamp,v1=hex HMAC-SHA256 of `${t}.${payload}` with the endpoint secret), within
 * `toleranceSec` of now. Returns the parsed event, or throws.
 */
export async function verifyWebhook(payload, header, secret, toleranceSec = 300, now = Date.now()) {
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET is not set');
  const parts = Object.fromEntries((header ?? '').split(',').map((kv) => kv.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const signatures = (header ?? '').split(',').filter((kv) => kv.trim().startsWith('v1=')).map((kv) => kv.trim().slice(3));
  const t = Number(parts.t);
  if (!t || !signatures.length) throw new Error('bad signature header');
  if (Math.abs(now / 1000 - t) > toleranceSec) throw new Error('timestamp outside the tolerance');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)));
  if (!signatures.some((s) => safeEqual(s, expected))) throw new Error('signature does not match');
  return JSON.parse(payload);
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Directive 22 §1.1: what a Stripe Payment Link charges: { cents, currency, interval } of its first line, found by the link's address
 *  among this account's active payment links. Throws when Stripe has no such link. */
export async function payLinkPrice(env, url) {
  let after = '';
  for (let page = 0; page < 5; page++) {
    const list = await stripe(env, 'GET', '/payment_links', { active: 'true', limit: '100', ...(after ? { starting_after: after } : {}) }, { version: '' });
    const hit = (list.data ?? []).find((l) => l.url === url);
    if (hit) {
      const items = await stripe(env, 'GET', `/payment_links/${encodeURIComponent(hit.id)}/line_items`, { limit: '1' }, { version: '' });
      const pr = items.data?.[0]?.price ?? {};
      return { cents: pr.unit_amount ?? null, currency: String(pr.currency || ''), interval: pr.recurring?.interval || '' };
    }
    if (!list.has_more || !list.data?.length) break;
    after = list.data[list.data.length - 1].id;
  }
  throw new Error('Stripe has no active Payment Link with this address');
}

/** Directive 23: the two plans as the back office set them. */
export const PLANS = {
  month: { label: 'Monthly', price: 'price_usd', link: 'pay_link', id: 'price_id_month', interval: 'month' },
  life: { label: 'Lifetime', price: 'price_life_usd', link: 'pay_link_life', id: 'price_id_life', interval: '' },
};
/** Whether the Lifetime plan is on sale (it has a Price ID or a Payment Link). */
export const lifeOffered = (s) => !!(s.price_id_life || s.pay_link_life);
/** '' when a plan's Price ID and Payment Link (whichever are set) charge exactly the price the site shows, in US dollars, monthly for
 *  Monthly and once for Lifetime; otherwise what is wrong, in words. */
export async function planProblem(env, s, plan) {
  const p = PLANS[plan], want = Math.round(Number(s[p.price]) * 100), shown = `$${s[p.price]}${p.interval ? '/month' : ' one-time'}`;
  const bad = (what, cents, cur, every) => `the ${p.label} ${what} charges ${cents == null ? 'an unknown amount' : `${(cents / 100).toFixed(2)} ${String(cur).toUpperCase()}`}${every ? ` a ${every}` : ' once'}, the site shows ${shown}`;
  if (s[p.id]) {
    const pr = await stripe(env, 'GET', `/prices/${encodeURIComponent(s[p.id])}`, null, { version: '' });
    const every = pr.recurring?.interval || '';
    if (!pr.active) return `the ${p.label} Price ID is archived in Stripe`;
    if (pr.unit_amount !== want || pr.currency !== 'usd' || every !== p.interval) return bad('Price ID', pr.unit_amount, pr.currency, every);
  }
  if (s[p.link]) {
    const g = await payLinkPrice(env, s[p.link]);
    if (g.cents !== want || g.currency !== 'usd' || g.interval !== p.interval) return bad('Payment Link', g.cents, g.currency, g.interval);
  }
  if (!s[p.id] && !s[p.link]) return plan === 'month' ? 'no Price ID or Payment Link is set for Monthly' : '';
  return '';
}
