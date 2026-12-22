// Ryuu Capital (2026-12-06): the signed-in person's account.
// GET /api/account: { signedIn, owner, review, email, name, displayName, session, hasPassword, passwords, billing }
//   name: what the greetings call them: the name they chose ("What should we call you?", directive 16 §1), else the first name on the
//   membership, else the email's first letters, else "Trader". displayName: the name they chose, '' when none yet. session: when this sign-in
//   began, so the welcome shows once per sign-in. billing: 'stripe' (a paid membership: the Stripe portal manages and cancels it), 'granted'
//   (free access), 'lifetime' (a paid one-time Lifetime membership, directive 23), 'owner' or 'review'.
// POST /api/account { displayName?, password? }: save the name and/or set or change the password (members and granted accounts; the owner's
// password lives in Cloudflare). A review session (directive 16 §4) is read-only: nothing is saved. Changing a password signs out every other
// device.
// 2026-12-21. confirm: true: the email on this membership already has an account this sign-in has not shown to be its own (a new payment
// with an email used before): the account page offers a link by email, and nothing of that account is shown or changed until it is opened.
// ?plan=1 adds plan: { status, cancelling, renews } of the Stripe subscription, a monthly plan still running beside Lifetime included.
import { json, stripe } from '../_lib/stripe.js';
import { copyWork, grantCookie, memberCookie, memberPlan, passTag, readMember, signOutOlder, tryWork } from '../_lib/member.js';
import { displayName as chatName } from '../_lib/chat.js';
import { audit, cleanName, db, hashPassword, normEmail, passwordProblem, settings } from '../_lib/db.js';

// Ryuu (2026-12-10): this browser's member has a password (read by the password-first check in functions/_middleware.js).
const PW_COOKIE = 'ryuu_pw=1; Path=/; Max-Age=31536000; Secure; SameSite=Lax';

/** The account behind a session: { row, email, name, open, confirm }. open: no account uses this email yet, so this session may make it. */
async function find(env, d, m) {
  const cols = 'id, email, pass, display_name, customer, access, paused, email_ok';
  const row = d && m.user ? await d.prepare(`SELECT ${cols} FROM users WHERE id = ?`).bind(m.user).first() : null;
  let email = row?.email || m.email || '', name = '';
  if (/^cus_/.test(m.customer || '') && !(row && row.display_name)) {
    const c = await stripe(env, 'GET', `/customers/${encodeURIComponent(m.customer)}`, null, { version: '' });
    email ||= normEmail(c.email); name = String(c.name || '');
  }
  if (row || !d || !email) return { row, email, name, open: false, confirm: false };
  const taken = await d.prepare(`SELECT ${cols} FROM users WHERE email = ?`).bind(email).first();
  const open = !taken || (!taken.customer && !taken.pass && !taken.paused && taken.access === 'stripe');
  return { row: null, email, name, open, confirm: !open };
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
  let email = m.email || '', name = '', hasPassword = false, displayName = '', confirm = false, plan;
  try {
    const f = await find(env, d, m);
    ({ email, name, confirm } = f); hasPassword = !!f.row?.pass || confirm; displayName = cleanName(f.row?.display_name);
  } catch (e) { console.error('account', e); }
  const shown = await chatAs(d, m.who, displayName);
  if (new URL(request.url).searchParams.get('plan')) plan = await memberPlan(env, m).then((p) => p?.plan ?? null).catch((e) => { console.error('plan', e); return undefined; });
  const res = json({ signedIn: true, owner: false, email, name: greetingName(displayName, name, email), displayName, session, hasPassword, passwords: !!d,
    passwordFirst: (await settings(env)).password_first !== 'off', billing: m.lifetime ? 'lifetime' : m.granted ? 'granted' : 'stripe',
    ...(shown ? { chatAs: shown } : {}), ...(confirm ? { confirm } : {}), ...(m.granted && !m.emailOk ? { emailUnconfirmed: true } : {}), ...(plan !== undefined ? { plan } : {}) });
  // Ryuu (2026-12-10): a password exists, so the password-first check (functions/_middleware.js) need not look again in this browser.
  if (hasPassword) res.headers.append('Set-Cookie', PW_COOKIE);
  return res;
}

/** "Member 1a2b" when that is how the desk chat shows this person (no name yet, or one it cannot use), else ''. */
async function chatAs(d, who, name) {
  try {
    const p = d && await d.prepare('SELECT name FROM chat_people WHERE who = ?').bind(who).first().catch(() => null), shown = await chatName(name, who, p?.name);
    return shown !== name && /^Member \w+$/.test(shown) ? shown : '';
  } catch (e) { console.error('chat name', e); return ''; }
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
    const f = await find(env, d, m), email = f.email, now = Date.now(), CONFIRM = { error: 'This email already has an account. Open the link we email you to show it is yours, then try again.', code: 'confirm' };
    if (!email) return json({ error: 'We could not find the email on your membership. Contact support.' }, 400);
    if (f.confirm) return json(CONFIRM, 403);
    const pass = wantsPassword ? await hashPassword(String(body.password)) : null;
    let id = f.row?.id, cookie = '';
    if (!id) {
      // The account is made by this membership; its email stays unconfirmed until an emailed link is opened.
      const made = await d.prepare(`INSERT INTO users (email, customer, email_ok, created) VALUES (?1, ?2, 0, ?3)
        ON CONFLICT(email) DO UPDATE SET customer = ?2, email_ok = 0 WHERE users.customer IS NULL AND users.pass IS NULL AND users.access = 'stripe' RETURNING id`).bind(email, m.customer, now).first();
      if (!made) return json(CONFIRM, 403);
      id = made.id;
      await tryWork(d, [...copyWork(d, m.who, `user:${id}`), d.prepare('UPDATE users SET who = COALESCE(who, ?) WHERE id = ?').bind(`user:${id}`, id)]);
      cookie = await memberCookie(env, m.customer, m.subscription, m.login, id);
    }
    await d.prepare('UPDATE users SET pass = COALESCE(?1, pass), display_name = COALESCE(?2, display_name) WHERE id = ?3').bind(pass, wantsName ? displayName : null, id).run();
    if (wantsPassword) {
      // A changed password ends every other sign-in; this browser gets a new one, which knows the password.
      const changed = !!f.row?.pass, login = changed ? now : m.login, p = await passTag(pass);
      if (changed) await d.batch([...new Set([`user:${id}`, m.who, m.customer])].filter(Boolean).map((k) => signOutOlder(d, k, now)));
      cookie = m.granted ? await grantCookie(env, id, login, { p }) : await memberCookie(env, m.customer, m.subscription, login, id, p);
    }
    if (wantsPassword) await audit(env, 'password set', email, 'by the member');
    if (wantsName) await audit(env, 'name set', email, displayName);
    const message = wantsName && wantsPassword ? `Saved. We will call you ${displayName}, and next time you can sign in with your email and this password.`
      : wantsPassword ? `Password saved. Next time, sign in with your email and this password.${f.row?.pass ? ' Your other devices are signed out.' : ''}` : `Saved. We will call you ${displayName}.`;
    const shown = wantsName ? await chatAs(d, m.who, displayName) : '';
    const res = json({ ok: true, message: shown ? `${message} The desk chat shows you as ${shown}, because this name is too short, could be mistaken for our team or mixes alphabets. To be shown by name there, choose another one.` : message,
      displayName: wantsName ? displayName : undefined, chatAs: shown || undefined });
    if (wantsPassword) res.headers.append('Set-Cookie', PW_COOKIE);
    if (cookie) res.headers.append('Set-Cookie', cookie);
    return res;
  } catch (err) {
    console.error('account', err);
    return json({ error: 'Could not save just now. Please try again.' }, 502);
  }
}
