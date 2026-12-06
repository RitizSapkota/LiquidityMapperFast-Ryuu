// Ryuu Capital (2026-12-06): the signed-in person's account.
// GET /api/account: { signedIn, owner, email, name, session, hasPassword, passwords } (passwords: whether password sign-in is set up; name:
// a first name for the greeting, from Stripe or else the email; session: when this sign-in began, so the welcome shows once per sign-in).
// POST /api/account { password }: set or change the password (members and granted accounts; the owner's lives in Cloudflare).
import { json, stripe } from '../_lib/stripe.js';
import { readMember } from '../_lib/member.js';
import { audit, db, hashPassword, normEmail, passwordProblem } from '../_lib/db.js';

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

export async function onRequestGet({ request, env }) {
  const m = await readMember(request, env);
  if (!m.ok) return json({ signedIn: false });
  const session = String(m.login || '');
  if (m.owner) return json({ signedIn: true, owner: true, name: 'Ryuu', session, passwords: !!env.RYUU_DB });
  const d = await db(env).catch(() => null);
  let email = '', name = '', hasPassword = false;
  try {
    ({ email, name } = await who(env, m));
    if (d && email) hasPassword = !!(await d.prepare('SELECT pass FROM users WHERE email = ?').bind(email).first())?.pass;
  } catch (e) { console.error('account', e); }
  return json({ signedIn: true, owner: false, email, name: firstName(name, email), session, hasPassword, passwords: !!d });
}

export async function onRequestPost({ request, env }) {
  const m = await readMember(request, env);
  if (!m.ok) return json({ error: 'Sign in first.' }, 401);
  if (m.owner) return json({ error: 'The owner password is the OWNER_PASSCODE secret in Cloudflare. Change it there.' }, 400);
  const d = await db(env).catch(() => null);
  if (!d) return json({ error: 'Passwords are being set up. Please try again later.' }, 503);
  let password = '';
  try { password = String((await request.json()).password || ''); } catch { /* empty */ }
  const problem = passwordProblem(password);
  if (problem) return json({ error: problem }, 400);
  try {
    const { email, customer } = await who(env, m);
    if (!email) return json({ error: 'We could not find the email on your membership. Contact support.' }, 400);
    await d.prepare(`INSERT INTO users (email, pass, customer, created) VALUES (?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET pass = excluded.pass, customer = COALESCE(excluded.customer, users.customer)`).bind(email, await hashPassword(password), customer, Date.now()).run();
    await audit(env, 'password set', email, 'by the member');
    return json({ ok: true, message: 'Password saved. Next time, sign in with your email and this password.' });
  } catch (err) {
    console.error('account', err);
    return json({ error: 'Could not save the password just now. Please try again.' }, 502);
  }
}
