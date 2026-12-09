// Ryuu Capital (2026-12-05): membership access. A paying member carries a signed cookie naming their Stripe customer and subscription; it is
// re-checked against Stripe once a day, so a cancelled membership loses access within a day of ending. The signing key is SESSION_SECRET when
// set, else derived from STRIPE_SECRET_KEY, so nothing extra has to be configured. No key at all: nobody gets in (fail closed).
import { stripe } from './stripe.js';
import { db, grantCurrent, sameText, settings } from './db.js';

export const COOKIE = 'ryuu_member';
const DAY = 86_400_000, COOKIE_DAYS = 30, RECHECK_MS = DAY;
const ACTIVE = new Set(['active', 'trialing', 'past_due']);

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function key(env) {
  const secret = env.SESSION_SECRET || (env.STRIPE_SECRET_KEY ? `ryuu-member-v1:${env.STRIPE_SECRET_KEY}` : '');
  if (!secret) return null;
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** A signed token: base64url(JSON).base64url(HMAC). */
export async function sign(env, data) {
  const k = await key(env); if (!k) throw new Error('no signing key');
  const body = b64u(new TextEncoder().encode(JSON.stringify(data)));
  return `${body}.${b64u(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body)))}`;
}
export async function unsign(env, token) {
  const k = await key(env); if (!k || !token) return null;
  const [body, mac] = String(token).split('.');
  if (!body || !mac) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', k, unb64u(mac), new TextEncoder().encode(body)))) return null;
    return JSON.parse(new TextDecoder().decode(unb64u(body)));
  } catch { return null; }
}

export function readCookie(request, name = COOKIE) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

export async function memberCookie(env, customer, subscription, login) {
  const now = Date.now();
  const token = await sign(env, { c: customer, s: subscription, v: now, l: login || now, e: now + COOKIE_DAYS * DAY });
  return `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** Whether a subscription is one that gives access. */
export async function subscriptionActive(env, subscriptionId) {
  if (!subscriptionId) return false;
  const sub = await stripe(env, 'GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`, null, { version: '' });
  return ACTIVE.has(sub.status);
}

/** The member behind this request: { ok, customer, refresh? } where refresh is a new cookie after the daily re-check. */
export async function readMember(request, env) {
  const data = await unsign(env, readCookie(request));
  const now = Date.now();
  if (!data || !(data.e > now)) return { ok: false };
  // The owner: no subscription, valid while OWNER_PASSCODE is unchanged (changing it signs every owner cookie out).
  const login = data.l || data.v || 0;
  if (data.o) return { ok: !!env.OWNER_PASSCODE && data.p === (await passcodeTag(env.OWNER_PASSCODE)), owner: true, who: 'owner', login };
  // A product-review session (directive 16 §4): member pages, read-only, while the review link is on and its token unchanged.
  if (data.rv) {
    const live = await reviewToken(env).catch(() => '');
    return live && data.rv === (await reviewTag(live)) ? { ok: true, review: true, who: 'review', customer: null, login } : { ok: false, ended: true };
  }
  // Free access the owner granted in the back office (an account in RYUU_DB): checked on every request, so taking it away is immediate.
  if (data.g) {
    try {
      const d = await db(env), u = d && await d.prepare('SELECT id, email, access, until, paused, (SELECT before FROM revoked WHERE who = ?2) cut FROM users WHERE id = ?1').bind(data.g, `user:${data.g}`).first();
      if (u && u.cut && login < u.cut) return { ok: false, ended: true, revoked: true };
      return grantCurrent(u, now) ? { ok: true, customer: `user:${u.id}`, user: u.id, email: u.email, granted: true, lifetime: u.access === 'lifetime', who: `user:${u.id}`, login } : { ok: false, ended: true };
    } catch { return { ok: false }; }
  }
  if (!data.c) return { ok: false };
  // An account the owner paused in the back office loses access at once, whatever Stripe says; so do sign-ins made before a revoke.
  try {
    const d = await db(env), u = d && await d.prepare('SELECT (SELECT 1 FROM users WHERE customer = ?1 AND paused = 1 LIMIT 1) paused, (SELECT before FROM revoked WHERE who = ?1) cut').bind(data.c).first();
    if (u?.paused) return { ok: false, ended: true, blocked: true };
    if (u?.cut && login < u.cut) return { ok: false, ended: true, revoked: true };
  } catch { /* the database is unreachable: Stripe decides */ }
  const me = { ok: true, customer: data.c, who: data.c, login };
  if (now - (data.v || 0) < RECHECK_MS) return me;
  try {
    if (!(await subscriptionActive(env, data.s))) return { ok: false, ended: true };
    return { ...me, refresh: await memberCookie(env, data.c, data.s, login) };
  } catch {
    // Stripe unreachable: keep the member in for now and try again on the next request.
    return me;
  }
}

/** The active subscription of a Checkout Session (Payment Link), or null. */
export async function subscriptionOfSession(env, sessionId) {
  const session = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(sessionId)}`, null, { version: '' });
  const paid = session.status === 'complete' && (session.payment_status === 'paid' || session.payment_status === 'no_payment_required');
  if (!paid || !session.customer || !session.subscription) return null;
  const subscription = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
  const customer = typeof session.customer === 'string' ? session.customer : session.customer.id;
  return (await subscriptionActive(env, subscription)) ? { customer, subscription, email: session.customer_details?.email ?? '' } : null;
}

/** A short fingerprint of the owner passcode, kept in the owner's cookie so a new passcode revokes old cookies. */
export async function passcodeTag(passcode) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ryuu-owner:${passcode}`));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function ownerCookie(env) {
  const now = Date.now();
  const token = await sign(env, { o: 1, p: await passcodeTag(env.OWNER_PASSCODE), v: now, l: now, e: now + COOKIE_DAYS * DAY });
  return `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

/** The cookie for an account with free access granted in the back office. */
export async function grantCookie(env, userId) {
  const now = Date.now();
  const token = await sign(env, { g: userId, v: now, l: now, e: now + COOKIE_DAYS * DAY });
  return `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

/** The active subscription of a Stripe customer found by email: { customer, subscription } or null. */
export async function activeByEmail(env, email) {
  const customers = await stripe(env, 'GET', '/customers', { email, limit: 10 }, { version: '' });
  for (const c of customers.data ?? []) {
    const subs = await stripe(env, 'GET', '/subscriptions', { customer: c.id, status: 'all', limit: 10 }, { version: '' });
    const sub = (subs.data ?? []).find((x) => ACTIVE.has(x.status));
    if (sub) return { customer: c.id, subscription: sub.id };
  }
  return null;
}

// ---- the product review link (directive 16 §4) ----
const REVIEW_DAYS = 7;
/** When the review link stops working (ms), from the back office's review_until (YYYY-MM-DD, through that day, UTC); 0: no end date. */
export const reviewUntil = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s?.review_until || '') ? Date.parse(`${s.review_until}T23:59:59Z`) : 0);
/** The live review token, or '' when the link is off, expired, never made, or REVIEW_LINK = off in Cloudflare. */
export async function reviewToken(env, now = Date.now()) {
  if (String(env.REVIEW_LINK || '').toLowerCase() === 'off') return '';
  const s = await settings(env);
  if (s.review_on !== 'on' || !/^[A-Za-z0-9_-]{24,64}$/.test(s.review_token || '')) return '';
  const until = reviewUntil(s);
  return until && until <= now ? '' : s.review_token;
}
/** A fingerprint of the token kept in the review cookie: a new token (or the link switched off) ends every review session. */
export async function reviewTag(token) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ryuu-review:${token}`));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** The review cookie when `token` is the live one, else null. Lasts 7 days at most, and never past the link's end date. */
export async function reviewCookie(env, token) {
  const live = await reviewToken(env);
  if (!live || !token || !(await sameText(String(token), live))) return null;
  const now = Date.now(), until = reviewUntil(await settings(env)) || Infinity, e = Math.min(until, now + REVIEW_DAYS * DAY);
  const signed = await sign(env, { rv: await reviewTag(live), v: now, l: now, e });
  return `${COOKIE}=${signed}; Path=/; Max-Age=${Math.max(60, Math.floor((e - now) / 1000))}; HttpOnly; Secure; SameSite=Lax`;
}

/** Directive 22 §1.2: who is looking, for drawing a page's header: 'owner', 'member', 'review' or 'out'. Reads only the signed session
 *  cookie (no database or Stripe call), so every page can ask; the pages and APIs themselves still check access in full. */
export async function sessionHint(request, env) {
  const data = await unsign(env, readCookie(request)).catch(() => null);
  if (!data || !(data.e > Date.now())) return 'out';
  if (data.o) return env.OWNER_PASSCODE && data.p === (await passcodeTag(env.OWNER_PASSCODE)) ? 'owner' : 'out';
  if (data.rv) return 'review';
  return data.c || data.g ? 'member' : 'out';
}

/** Directive 23: a paid one-time Lifetime purchase (a Checkout Session in payment mode) gives permanent access: the buyer's account in
 *  RYUU_DB gets access 'lifetime' and no end date. Safe to call twice (the activate redirect and the webhook both do). Returns the
 *  account id, or null when the session is not a paid one-time payment. */
export async function grantLifetime(env, session) {
  const paid = session?.mode === 'payment' && session.status === 'complete' && session.payment_status === 'paid';
  const email = String(session?.customer_details?.email || session?.customer_email || '').trim().toLowerCase();
  if (!paid || !email) return null;
  const d = await db(env); if (!d) throw new Error('no database');
  const customer = typeof session.customer === 'string' ? session.customer : session.customer?.id || null;
  const name = String(session.metadata?.display_name || '').replace(/[<>]/g, '').trim().slice(0, 32) || null;
  await d.prepare(`INSERT INTO users (email, customer, access, until, note, display_name, created) VALUES (?1, ?2, 'lifetime', NULL, ?3, ?4, ?5)
    ON CONFLICT(email) DO UPDATE SET access = 'lifetime', until = NULL, customer = COALESCE(users.customer, ?2),
      note = COALESCE(users.note, ?3), display_name = COALESCE(users.display_name, ?4)`)
    .bind(email, customer, `Lifetime · ${session.id}`, name, Date.now()).run();
  return (await d.prepare('SELECT id FROM users WHERE email = ?').bind(email).first())?.id ?? null;
}
