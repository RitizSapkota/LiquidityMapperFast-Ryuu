// Ryuu Capital (2026-12-05): membership access. A paying member carries a signed cookie naming their Stripe customer and subscription; it is
// re-checked against Stripe once a day, so a cancelled membership loses access within a day of ending. The signing key is SESSION_SECRET when
// set, else derived from STRIPE_SECRET_KEY, so nothing extra has to be configured. No key at all: nobody gets in (fail closed).
import { stripe } from './stripe.js';
import { db, flag, grantCurrent, normEmail, sameText, settings, WORK_LOG } from './db.js';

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
  try { return m ? decodeURIComponent(m[1]) : ''; } catch { return ''; }   // one that cannot be read is no cookie
}

/** A mark of the account's present password, for the session that set it or signed in with it. It stops matching when the password changes. */
export async function passTag(pass) {
  return pass ? b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ryuu-pass:${pass}`))).slice(0, 22) : '';
}
/** user: the account this sign-in has shown is its own (by password, emailed link, or by making it). tag: passTag, when it knows the password. */
export async function memberCookie(env, customer, subscription, login, user, tag) {
  const now = Date.now();
  const token = await sign(env, { c: customer, s: subscription, ...(user ? { u: user } : {}), ...(tag ? { p: tag } : {}), v: now, l: login || now, e: now + COOKIE_DAYS * DAY });
  return `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** Whether a subscription is one that gives access. */
export async function subscriptionActive(env, subscriptionId) {
  if (!subscriptionId) return false;
  const sub = await stripe(env, 'GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`, null, { version: '' });
  return ACTIVE.has(sub.status);
}

/** One sign-in, the same through every renewal of its cookie: whose it is and when it began. '' for what is not a sign-in. An ended one is a row
 *  of its own in `revoked` under this name, so the database needed no change (2026-12-22). */
function sessionId(data) {
  const who = data?.o ? 'owner' : data?.rv ? 'review' : data?.k ? '' : data?.g ? `user:${data.g}` : data?.c || '';
  return who ? `one:${who}@${data.l || data.v || 0}` : '';
}
/** Ends the sign-in behind this request, every copy of its cookie included. False when there is no database to note it in. */
export async function endSession(request, env) {
  const data = await unsign(env, readCookie(request)), sid = sessionId(data);
  if (!sid || !(data.e > Date.now())) return true;
  recent.delete(`${data.g}:${data.l || data.v || 0}`);
  const d = await db(env); if (!d) return false;
  await d.prepare('INSERT OR IGNORE INTO revoked (who, before) VALUES (?, ?)').bind(sid, Date.now()).run();
  return true;
}
/** Ends every sign-in made before now of the person `m` (readMember); endSession ends the one asking. False when there is no database to note it in. */
export async function endAll(env, m) {
  const d = await db(env); if (!d) return false;
  const u = m.user ? await d.prepare('SELECT customer FROM users WHERE id = ?').bind(m.user).first() : null, now = Date.now();
  await d.batch([...new Set([m.who, m.customer, u?.customer, m.user ? `user:${m.user}` : ''])].filter(Boolean).map((k) => signOutOlder(d, k, now)));
  if (m.user) for (const k of recent.keys()) if (k.startsWith(`${m.user}:`)) recent.delete(k);
  return true;
}
/** Whether an owner's or a review sign-in has been ended. With the database unreachable it stands, as members' do. */
async function endedAlready(env, data, who) {
  try {
    const d = await db(env); if (!d) return false;
    const r = await d.prepare('SELECT (SELECT 1 FROM revoked WHERE who = ?1) x, (SELECT before FROM revoked WHERE who = ?2) cut').bind(sessionId(data), who).first();
    return !!r?.x || (data.l || data.v || 0) < (r?.cut ?? 0);
  } catch (e) { console.error('member', e); return false; }
}

/** The member behind this request: { ok, customer, refresh? } where refresh is a new cookie after the daily re-check. */
export async function readMember(request, env) {
  const data = await unsign(env, readCookie(request));
  const now = Date.now();
  if (!data || !(data.e > now)) return { ok: false };
  // The owner: no subscription, valid while OWNER_PASSCODE is unchanged (changing it signs every owner cookie out).
  const login = data.l || data.v || 0;
  if (data.o) {
    const right = !!env.OWNER_PASSCODE && data.p === (await passcodeTag(env.OWNER_PASSCODE));
    return right && await endedAlready(env, data, 'owner') ? { ok: false, ended: true } : { ok: right, owner: true, who: 'owner', login };
  }
  // A product-review session (directive 16 §4): member pages, read-only, while the review link is on and its token unchanged.
  if (data.rv) {
    const live = await reviewToken(env).catch(() => '');
    return live && data.rv === (await reviewTag(live)) && !(await endedAlready(env, data, '')) ? { ok: true, review: true, who: 'review', customer: null, login } : { ok: false, ended: true };
  }
  // An emailed link's token is not a session.
  if (data.k) return { ok: false };
  // Free access the owner granted in the back office, or Lifetime (an account in RYUU_DB): checked on every request, so taking it away is immediate.
  if (data.g) {
    try {
      const d = await db(env), u = d && await accountOf(d, data);
      if (u && (u.over || u.cut && login < u.cut)) return { ok: false, ended: true, revoked: true };
      if (!grantCurrent(u, now)) { recent.delete(`${data.g}:${login}`); return { ok: false, ended: true }; }
      const me = { ok: true, customer: `user:${u.id}`, user: u.id, email: u.email, emailOk: u.email_ok !== 0, granted: true, lifetime: u.access === 'lifetime', who: await permanentId(d, u, data), login, tag: data.p || '' };
      if (recent.size > 500) recent.clear();
      recent.set(`${data.g}:${login}`, { at: now, me });
      return now - (data.v || 0) > REFRESH_MS ? { ...me, refresh: await grantCookie(env, u.id, login, { w: me.who, m: u.email, ...(me.lifetime ? { f: 1 } : {}), ...(data.p ? { p: data.p } : {}) }) } : me;
    } catch (e) {
      // The database is unreachable: someone checked in the last few hours stays in (2026-12-21).
      console.error('member', e);
      const r = recent.get(`${data.g}:${login}`);
      if (r && now - r.at < GRACE_MS) return { ...r.me, tag: data.p || '' };
      return now - (data.v || 0) < GRACE_MS ? { ok: true, customer: `user:${data.g}`, user: data.g, email: data.m || '', emailOk: false, granted: true, lifetime: !!data.f, who: data.w || `user:${data.g}`, login } : { ok: false };
    }
  }
  if (!data.c) return { ok: false };
  // An account the owner paused in the back office loses access at once, whatever Stripe says; so do sign-ins made before a revoke.
  let mine = {};
  try {
    const d = await db(env);
    if (d) {
      const u = await accountOf(d, data);
      if (u.paused) return { ok: false, ended: true, blocked: true };
      if (u.over || u.cut && login < u.cut) return { ok: false, ended: true, revoked: true };
      if (u.id) mine = { user: u.id, email: u.email, emailOk: u.email_ok !== 0, who: await permanentId(d, u, data) };
    }
  } catch (e) { console.error('member', e); /* the database is unreachable: Stripe decides */ }
  const me = { ok: true, customer: data.c, subscription: data.s, who: data.c, login, tag: data.p || '', ...mine };
  if (now - (data.v || 0) < RECHECK_MS) return me;
  try {
    if (!(await subscriptionActive(env, data.s))) return { ok: false, ended: true };
    return { ...me, refresh: await memberCookie(env, data.c, data.s, login, data.u, data.p) };
  } catch {
    // Stripe unreachable: keep the member in for now and try again on the next request.
    return me;
  }
}

// ---- whose account (2026-12-21) ----
// The email on a Stripe payment is only what the buyer typed, so on its own it never opens an account that is already there. A session is an
// account's own when it carries the account (g, u), or when that account was made with this Stripe customer.
const GRACE_MS = 6 * 3600_000, REFRESH_MS = 3600_000;
const recent = new Map();   // the last good check of each free or Lifetime session in this worker
async function accountOf(d, data) {
  const id = data.g || data.u || 0, c = data.c || '';
  const u = await d.prepare(`SELECT id, email, customer, access, until, paused, who, email_ok FROM users
    WHERE id = ?1 OR (?1 = 0 AND ?2 != '' AND customer = ?2 AND COALESCE(email_ok, 0) = 0) ORDER BY pass IS NULL, id LIMIT 1`).bind(id, c).first();
  const x = await d.prepare(`SELECT (SELECT MAX(before) FROM revoked WHERE who IN (?1, ?2, ?3)) cut, (SELECT 1 FROM users WHERE customer = ?1 AND paused = 1 LIMIT 1) stop,
    (SELECT 1 FROM revoked WHERE who = ?4) over`).bind(c, u ? `user:${u.id}` : '', u?.who || '', sessionId(data)).first();
  if (!u && data.g) return null;
  return { ...(u ?? {}), paused: u?.paused || (c && x?.stop) ? 1 : 0, cut: x?.cut ?? 0, over: !!x?.over };
}
/** Copies saved work kept under one id to another, once: the copy and its mark, to run in one batch (all of it happens, or none and the next
 *  sign-in tries again). Only work changed since the last mark is copied; nothing already there is replaced, nothing the member deleted
 *  there since comes back, and the old rows stay. */
export const copyWork = (d, from, to) => [
  d.prepare(`INSERT OR IGNORE INTO member_data (who, kind, key, value, updated)
    SELECT ?2, m.kind, m.key, m.value, m.updated FROM member_data m WHERE m.who = ?1
      AND m.updated > COALESCE((SELECT at FROM work_log WHERE who = ?2 AND what = 'from:' || ?1), -1)
      AND NOT EXISTS (SELECT 1 FROM work_log g WHERE g.who = ?2 AND g.what = 'gone:' || m.kind || ':' || m.key AND g.at >= m.updated)`).bind(from, to),
  d.prepare(`INSERT INTO work_log (who, what, at) SELECT ?2, 'from:' || ?1, COALESCE(MAX(updated), 0) FROM member_data WHERE who = ?1
    ON CONFLICT(who, what) DO UPDATE SET at = MAX(work_log.at, excluded.at)`).bind(from, to),
];
/** Runs a batch that brings work together. When it fails the person is let in all the same, and the next sign-in tries again. */
export async function tryWork(d, list) {
  try { await d.batch(list); return true; } catch (e) {
    console.error('saved work not brought together yet', e);
    await d.prepare(WORK_LOG).run().catch(() => null);   // the usual reason: its table could not be made before
    return false;
  }
}
/** The account's one id for saved work, chat and usage. An older account keeps the id it is using now, with the work under its other ids
 *  (its first Stripe customer, the one it signs in with now, its own number) added. */
async function permanentId(d, u, data) {
  if (u.who) return u.who;
  const own = `user:${u.id}`, who = data.g || u.customer !== data.c ? own : data.c;
  const others = [...new Set([own, u.customer, data.c])].filter((x) => x && x !== who);
  if (!(await tryWork(d, [...others.flatMap((x) => copyWork(d, x, who)), d.prepare('UPDATE users SET who = ?1 WHERE id = ?2 AND who IS NULL').bind(who, u.id)]))) return who;
  return (await d.prepare('SELECT who FROM users WHERE id = ?').bind(u.id).first())?.who || who;
}
/** The account for an email whose owner just opened an emailed link: made when there is none. The first time, every sign-in made before ends,
 *  and so does the password, which whoever paid with this address may have set. It is kept only when `me`, the session in the browser that
 *  opened the link, set that very password or signed in with it: being signed in is not enough, a payment link sent on does that too.
 *  cleared: a password ended here, and its owner has to be told. */
export async function confirmedAccount(d, email, customer, me = {}) {
  const now = Date.now();
  await d.prepare('INSERT INTO users (email, customer, email_ok, created) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(email, customer ?? null, now, now).run();
  const u = await d.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  const shown = !!u.pass && me.ok === true && me.user === u.id && !!me.tag && await sameText(me.tag, await passTag(u.pass));
  if (u.email_ok === 0) {
    await d.batch([
      d.prepare('UPDATE users SET email_ok = ?1, pass = CASE WHEN pass = ?2 THEN pass ELSE NULL END WHERE id = ?3').bind(now, shown ? u.pass : null, u.id),
      ...[...new Set([`user:${u.id}`, u.who, u.customer])].filter(Boolean).map((who) => signOutOlder(d, who, now)),
    ]);
    u.email_ok = now;
    if (!shown) { u.cleared = !!u.pass; u.pass = null; }
  }
  return { ...u, tag: shown ? me.tag : '' };
}
/** Ends every sign-in made before `now` for an id. */
export const signOutOlder = (d, who, now = Date.now()) => d.prepare('INSERT INTO revoked (who, before) VALUES (?, ?) ON CONFLICT(who) DO UPDATE SET before = excluded.before').bind(who, now);
/** A sign-in shown to be account u's: gives it its permanent id and brings over work saved under this Stripe customer before. */
export async function joinWork(d, u, customer) {
  const who = await permanentId(d, u, { u: u.id, c: customer });
  if (customer && customer !== who) await tryWork(d, copyWork(d, customer, who));
  return who;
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

// ---- a browser the owner has signed in from (2026-12-22) ----
export const KNOWN = 'ryuu_known';
/** Marks this browser as one the owner has signed in from. It opens nothing: it only gives the browser its own count of wrong passwords, so
 *  wrong tries made elsewhere do not keep the owner out (functions/api/login.js). */
export async function knownCookie(env) {
  const token = await sign(env, { k: 'known', n: b64u(crypto.getRandomValues(new Uint8Array(12))), e: Date.now() + 365 * DAY });
  return `${KNOWN}=${token}; Path=/; Max-Age=${365 * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
/** The mark's own id, or ''. */
export async function knownBrowser(request, env) {
  const data = await unsign(env, readCookie(request, KNOWN)).catch(() => null);
  return data?.k === 'known' && data.n && data.e > Date.now() ? String(data.n) : '';
}

/** The cookie for an account with free access granted in the back office. */
export async function grantCookie(env, userId, login, extra = {}) {
  const now = Date.now();
  const token = await sign(env, { g: userId, ...extra, v: now, l: login || now, e: now + COOKIE_DAYS * DAY });
  return `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

const planOf = (sub) => ({ status: sub.status, cancelling: !!(sub.cancel_at_period_end || sub.cancel_at), renews: 1000 * (sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? 0) });
/** A Stripe customer's active subscription: { customer, subscription, plan } or null. */
export async function activeOf(env, customer) {
  if (!/^cus_/.test(customer || '')) return null;
  const subs = await stripe(env, 'GET', '/subscriptions', { customer, status: 'all', limit: 10 }, { version: '' });
  const sub = (subs.data ?? []).find((x) => ACTIVE.has(x.status));
  return sub ? { customer, subscription: sub.id, plan: planOf(sub) } : null;
}
/** The active subscription of a Stripe customer found by email, the one named in `first` before any other. */
export async function activeByEmail(env, email, first = '') {
  const mine = first ? await activeOf(env, first).catch(() => null) : null;
  if (mine) return mine;
  const customers = await stripe(env, 'GET', '/customers', { email, limit: 10 }, { version: '' });
  for (const c of customers.data ?? []) { const m = await activeOf(env, c.id); if (m) return m; }
  return null;
}
/** The subscription behind a signed-in member, Lifetime and free access included (a monthly plan can still be running beside them): as
 *  activeOf, or null. Found by email only once the member has confirmed the email is theirs. */
export async function memberPlan(env, m) {
  if (!m.granted) {
    const sub = await stripe(env, 'GET', `/subscriptions/${encodeURIComponent(m.subscription)}`, null, { version: '' });
    return { customer: m.customer, subscription: m.subscription, plan: planOf(sub) };
  }
  const d = await db(env), u = d && await d.prepare('SELECT customer FROM users WHERE id = ?').bind(m.user).first();
  return m.emailOk && m.email ? activeByEmail(env, m.email, u?.customer || '') : activeOf(env, u?.customer);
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
  if (!data || data.k || !(data.e > Date.now())) return 'out';
  if (data.o) return env.OWNER_PASSCODE && data.p === (await passcodeTag(env.OWNER_PASSCODE)) ? 'owner' : 'out';
  if (data.rv) return 'review';
  return data.c || data.g ? 'member' : 'out';
}

/** Whether a one-time checkout bought Lifetime (2026-12-22): made by the join page (/api/checkout marks it), or by the Lifetime Payment Link, or
 *  at the Lifetime price, as the Back Office has them. Throws when Stripe cannot be asked: the caller tries again. */
async function boughtLifetime(env, session) {
  if (session.metadata?.plan === 'life') return true;
  const s = await settings(env), link = typeof session.payment_link === 'string' ? session.payment_link : session.payment_link?.id;
  if (link && s.pay_link_life && (await stripe(env, 'GET', `/payment_links/${encodeURIComponent(link)}`, null, { version: '' })).url === s.pay_link_life) return true;
  if (!s.price_id_life) return false;
  const items = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(session.id)}/line_items`, { limit: 100 }, { version: '' });
  return (items.data ?? []).some((x) => x.price?.id === s.price_id_life);
}

/** Directive 23: a paid one-time Lifetime purchase (a Checkout Session in payment mode) gives permanent access: the buyer's account in
 *  RYUU_DB gets access 'lifetime' and no end date. Each session counts once (the activate redirect and the webhook both call this), so an old
 *  link cannot bring back access the owner ended. Returns { id, email, made, on, monthly }: made when this purchase made the account, on while it has access, monthly
 *  when a monthly plan is still running beside it; or null when the session is not a paid one-time payment; or { other: true, fresh } when it paid
 *  for something else, which is put to the owner (fresh: just now). */
export async function grantLifetime(env, session) {
  const paid = session?.mode === 'payment' && session.status === 'complete' && session.payment_status === 'paid';
  const email = normEmail(session?.customer_details?.email || session?.customer_email);
  if (!paid || !email) return null;
  const d = await db(env); if (!d) throw new Error('no database');
  const find = () => d.prepare('SELECT id, access, until, paused, born, email_ok, customer FROM users WHERE email = ?').bind(email).first();
  const answer = (u, monthly = null) => (u ? { id: u.id, email, made: u.born === session.id && u.email_ok === 0, on: !u.paused && grantCurrent(u), monthly } : null);
  if ((await d.prepare('SELECT at FROM checkouts WHERE id = ?').bind(session.id).first())?.at) return answer(await find());
  if (!(await boughtLifetime(env, session))) {
    const has = await find();
    if (has?.access === 'lifetime') return answer(has);   // theirs already, bought before the link or price was changed
    const fresh = await flag(d, `other:${session.id}`, 'One-time payment, not Lifetime', { email, customer: typeof session.customer === 'string' ? session.customer : session.customer?.id || '', detail: `${((Number(session.amount_total) || 0) / 100).toFixed(2)} ${String(session.currency || '').toUpperCase()} · no access given` });
    return { other: true, fresh };
  }
  const now = Date.now(), customer = typeof session.customer === 'string' ? session.customer : session.customer?.id || null;
  const name = String(session.metadata?.display_name || '').replace(/[<>]/g, '').trim().slice(0, 32) || null;
  const before = await find(), old = session.created && now - session.created * 1000 > 4 * DAY;
  // A purchase from before checkouts were recorded, whose account is no longer Lifetime: the owner ended it. Stripe retries for 3 days.
  if (!(old && before && before.access !== 'lifetime')) {
    await d.prepare(`INSERT INTO users (email, customer, access, until, note, display_name, created, email_ok, born) VALUES (?1, ?2, 'lifetime', NULL, ?3, ?4, ?5, 0, ?6)
      ON CONFLICT(email) DO UPDATE SET access = 'lifetime', until = NULL, note = COALESCE(users.note, ?3), display_name = COALESCE(users.display_name, ?4)`)
      .bind(email, customer, `Lifetime · ${session.id}`, name, now, session.id).run();
  }
  const first = (await d.prepare('INSERT INTO checkouts (id, at) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET at = ?2 WHERE checkouts.at IS NULL').bind(session.id, now).run()).meta?.changes > 0;
  // A monthly plan that is still running keeps charging: tell the owner here and the member by email (the webhook and activate send it).
  const monthly = first ? await activeByEmail(env, email, before?.customer || '').catch(() => null) : null;
  if (monthly && !monthly.plan.cancelling) await flag(d, `both:${session.id}`, 'Lifetime bought, monthly still running', { email, customer: monthly.customer, detail: monthly.subscription }).catch((e) => console.error('flag', e));
  return answer(await find(), monthly && !monthly.plan.cancelling ? monthly : null);
}

/** Whether a checkout's return link may sign this browser in: once, and again for an hour (a reload). */
export async function useCheckout(env, session) {
  const d = await db(env).catch(() => null); if (!d) return true;
  const now = Date.now(), r = await d.prepare('SELECT used FROM checkouts WHERE id = ?').bind(session.id).first();
  if (r?.used) return now - r.used < 3600_000;
  if (session.created && now - session.created * 1000 > DAY) return false;
  await d.prepare('INSERT INTO checkouts (id, used) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET used = COALESCE(checkouts.used, ?2)').bind(session.id, now).run();
  return true;
}
