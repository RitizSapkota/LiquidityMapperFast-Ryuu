// Ryuu Capital (2026-12-06): POST /api/login { email, password }: sign in with email and password.
// - The owner's email with the owner password (the OWNER_PASSCODE secret in Cloudflare) opens the owner account and the back office.
// - A member's account (RYUU_DB): the password is checked, then access: free access granted in the back office, or an active Stripe membership.
// Wrong tries are slowed and, after 8 in 15 minutes for one email or 30 from one address, refused for a while. The answer never says whether
// an email has an account. A browser the owner has signed in from before has a count of its own for the owner's email (2026-12-22), just as
// strict, so tries made elsewhere do not keep the owner out.
import { json } from '../_lib/stripe.js';
import { HUMAN_ERROR, humanOk } from '../_lib/human.js';
import { activeByEmail, activeOf, grantCookie, joinWork, knownBrowser, knownCookie, memberCookie, ownerCookie, passTag, subscriptionActive } from '../_lib/member.js';
import { db, grantCurrent, isOwnerEmail, normEmail, sameText, validEmail, verifyPassword } from '../_lib/db.js';

const WINDOW_S = 900;
const bucket = (k) => new Request(`https://ryuu-login.internal/${encodeURIComponent(k)}`);
async function fails(k) { const r = await caches.default.match(bucket(k)).catch(() => null); return r ? Number(await r.text()) || 0 : 0; }
async function addFail(k) { const n = (await fails(k)) + 1; await caches.default.put(bucket(k), new Response(String(n), { headers: { 'Cache-Control': `max-age=${WINDOW_S}` } })).catch(() => {}); }
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

const WRONG = 'That email and password do not match.';

/** A same-site path to go to after signing in, or ''. */
export function safeNext(next) {
  const n = String(next || '');
  return /^\/(?!\/)[\w\-./?=&%#]*$/.test(n) && !n.startsWith('/api/') ? n : '';
}

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch { /* empty */ }
  const email = normEmail(body.email), password = String(body.password || ''), next = safeNext(body.next);
  if (!validEmail(email) || !password) return json({ error: 'Enter your email and password.' }, 400);
  // Ryuu (2026-12-10): the "I am human" check, never in the owner's way.
  const owner = await isOwnerEmail(env, email);
  if (!owner && !(await humanOk(env, request, body.human))) return json({ error: HUMAN_ERROR }, 400);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const known = owner ? await knownBrowser(request, env).catch(() => '') : '';
  const counts = known ? [[`k:${known}`, 8]] : [[`e:${email}`, 8], [`i:${ip}`, 30]];
  for (const [k, max] of counts) if ((await fails(k)) >= max) return json({ error: 'Too many tries. Wait 15 minutes, or use "Email me a sign-in link".' }, 429);
  const wrong = async () => { await Promise.all(counts.map(([k]) => addFail(k))); await nap(800); return json({ error: WRONG }, 401); };
  // Directive 25 §1.2 (2026-12-09): signing a sign-in needs SESSION_SECRET (or STRIPE_SECRET_KEY). Without either, a right password used
  // to crash the function, and the page said "Could not reach the server". Say what is missing instead.
  const noKey = () => json({ error: 'Sign-in is not switched on yet: the SESSION_SECRET secret is missing in Cloudflare. The owner can see this in Back office > Health.' }, 503);
  if (!env.SESSION_SECRET && !env.STRIPE_SECRET_KEY) {
    const right = owner ? env.OWNER_PASSCODE && await sameText(password, env.OWNER_PASSCODE) : false;
    if (right) return noKey();
  }
  const ok = (cookie, to) => new Response(JSON.stringify({ ok: true, next: to }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': cookie } });

  // The owner.
  if (owner) {
    if (!env.OWNER_PASSCODE || env.OWNER_PASSCODE.length < 12) return json({ error: 'The owner password is not set yet (OWNER_PASSCODE in Cloudflare).' }, 503);
    if (!(await sameText(password, env.OWNER_PASSCODE))) return wrong();
    const res = ok(await ownerCookie(env), next || '/office');
    if (!known) res.headers.append('Set-Cookie', await knownCookie(env));
    return res;
  }

  const d = await db(env).catch(() => null);
  if (!d) return json({ error: 'Password sign-in is being set up. Use "Email me a sign-in link" for now.' }, 503);
  const u = await d.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (!(await verifyPassword(password, u?.pass))) return wrong();

  if (u.paused) return json({ error: 'This account is paused. Contact support.' }, 403);
  const touch = () => d.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(Date.now(), u.id).run();
  if (grantCurrent(u)) { await touch(); return ok(await grantCookie(env, u.id, 0, { p: await passTag(u.pass) }), next || '/members'); }
  try {
    let m = u.subscription && u.customer && await subscriptionActive(env, u.subscription) ? { customer: u.customer, subscription: u.subscription } : null;
    // An account whose email nobody has confirmed answers only for the membership that made it, not for others with the same email.
    m ??= u.email_ok === 0 ? await activeOf(env, u.customer) : await activeByEmail(env, email, u.customer || '');
    if (!m) return json({ error: 'Your membership is not active. Join again to get back in.', code: 'ended' }, 403);
    await touch(); await joinWork(d, u, m.customer);
    return ok(await memberCookie(env, m.customer, m.subscription, 0, u.id, await passTag(u.pass)), next || '/members');
  } catch (err) {
    console.error('login', err);
    return json({ error: 'We could not reach the payment service. Please try again in a minute.' }, 502);
  }
}
