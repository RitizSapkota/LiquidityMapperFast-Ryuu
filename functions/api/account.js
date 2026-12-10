// Ryuu Capital (2026-12-06): the signed-in person's account.
// GET /api/account: { signedIn, owner, review, email, name, displayName, session, hasPassword, passwords, billing }
//   name: what the greetings call them: the name they chose ("What should we call you?", directive 16 §1), else the first name on the
//   membership, else the email's first letters, else "Trader". displayName: the name they chose, '' when none yet. session: when this sign-in
//   began, so the welcome shows once per sign-in. billing: 'stripe' (a paid membership: the Stripe portal manages and cancels it), 'granted'
//   (free access), 'lifetime' (a paid one-time Lifetime membership, directive 23), 'owner' or 'review'.
// POST /api/account { displayName?, password? }: save the name and/or set or change the password (members and granted accounts; the owner's
// password lives in Cloudflare). A review session (directive 16 §4) is read-only: nothing is saved.
import { json, stripe } from '../_lib/stripe.js';
import { readMember } from '../_lib/member.js';
import { audit, cleanName, db, hashPassword, normEmail, passwordProblem, settings } from '../_lib/db.js';

// Ryuu (2026-12-10): this browser's member has a password (read by the password-first check in functions/_middleware.js).
const PW_COOKIE = 'ryuu_pw=1; Path=/; Max-Age=31536000; Secure; SameSite=Lax';

async function who(env, m) {
  if (m.email) return { email: m.email, customer: null, name: '' };
  if (m.customer && !m.customer.startsWith('user:')) {
    const c = await stripe(env, 'GET', `/customers/${encodeURIComponent(m.customer)}`, null, { version: '' });
    return { email: normEmail(c.email), customer: m.customer, name: String(c.name || '') };
  }
  return { email: '', customer: null, name: '' };
}

/** A first name for the greeting: the first word of the name on the membership, else the email's first letters ("alex.k@" → "Alex"). */
export function firstName(name, email) {
  const word = String(name || '').trim().split(/\s+/)[0] || String(email || '').split('@')[0].split(/[._+\-\d]/).filter(Boolean)[0] || '';
  const clean = word.replace(/[^\p{L}'-]/gu, '').slice(0, 20);
  return clean ? clean[0].toUpperCase() + clean.slice(1).toLowerCase() : '';
}

/** What the greetings call someone: their chosen name, else a first name from the membership or the email, else "Trader". */
export const greetingName = (displayName, name, email) => cleanName(displayName) || firstName(name, email) || 'Trader';

export async function onRequestGet({ request, env }) {
  const m = await readMember(request, env);
  if (!m.ok) return json({ signedIn: false });
  const session = String(m.login || '');
  if (m.owner) return json({ signedIn: true, owner: true, name: 'Ryuu', displayName: 'Ryuu', session, passwords: !!env.RYUU_DB, billing: 'owner' });
  if (m.review) return json({ signedIn: true, owner: false, review: true, name: 'Reviewer', displayName: 'Reviewer', email: '', session, hasPassword: false, passwords: false, billing: 'review' });
  const d = await db(env).catch(() => null);
  let email = '', name = '', hasPassword = false, displayName = '';
  try {
    ({ email, name } = await who(env, m));
    const u = d && email ? await d.prepare('SELECT pass, display_name FROM users WHERE email = ?').bind(email).first() : null;
    hasPassword = !!u?.pass; displayName = cleanName(u?.display_name);
  } catch (e) { console.error('account', e); }
  const res = json({ signedIn: true, owner: false, email, name: greetingName(displayName, name, email), displayName, session, hasPassword, passwords: !!d,
    passwordFirst: (await settings(env)).password_first !== 'off', billing: m.lifetime ? 'lifetime' : m.granted ? 'granted' : 'stripe' });
  // Ryuu (2026-12-10): a password exists, so the password-first check (functions/_middleware.js) need not look again in this browser.
  if (hasPassword) res.headers.append('Set-Cookie', PW_COOKIE);
  return res;
}

export async function onRequestPost({ request, env }) {
  const m = await readMember(request, env);
  if (!m.ok) return json({ error: 'Sign in first.' }, 401);
  if (m.review) return json({ error: 'This is a read-only review session: nothing can be changed.' }, 403);
  let body = {};
  try { body = await request.json(); } catch { /* empty */ }
  const wantsName = typeof body.displayName === 'string', wantsPassword = typeof body.password === 'string' && body.password !== '';
  if (m.owner) return json({ error: wantsPassword ? 'The owner password is the OWNER_PASSCODE secret in Cloudflare. Change it there.' : 'The owner is greeted as Ryuu.' }, 400);
  const d = await db(env).catch(() => null);
  if (!d) return json({ error: 'Accounts are being set up. Please try again later.' }, 503);
  if (!wantsName && !wantsPassword) return json({ error: 'Nothing to save.' }, 400);
  const displayName = wantsName ? cleanName(body.displayName) : '';
  if (wantsName && !displayName) return json({ error: 'Type the name we should call you (letters, numbers, spaces).', field: 'name' }, 400);
  const problem = wantsPassword ? passwordProblem(String(body.password)) : '';
  if (problem) return json({ error: problem, field: 'password' }, 400);
  try {
    const { email, customer } = await who(env, m);
    if (!email) return json({ error: 'We could not find the email on your membership. Contact support.' }, 400);
    const pass = wantsPassword ? await hashPassword(String(body.password)) : null;
    await d.prepare(`INSERT INTO users (email, pass, customer, display_name, created) VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT(email) DO UPDATE SET pass = COALESCE(?2, users.pass), customer = COALESCE(?3, users.customer), display_name = COALESCE(?4, users.display_name)`)
      .bind(email, pass, customer, wantsName ? displayName : null, Date.now()).run();
    if (wantsPassword) await audit(env, 'password set', email, 'by the member');
    if (wantsName) await audit(env, 'name set', email, displayName);
    const message = wantsName && wantsPassword ? `Saved. We will call you ${displayName}, and next time you can sign in with your email and this password.`
      : wantsPassword ? 'Password saved. Next time, sign in with your email and this password.' : `Saved. We will call you ${displayName}.`;
    const res = json({ ok: true, message, displayName: wantsName ? displayName : undefined });
    if (wantsPassword) res.headers.append('Set-Cookie', PW_COOKIE);
    return res;
  } catch (err) {
    console.error('account', err);
    return json({ error: 'Could not save just now. Please try again.' }, 502);
  }
}
