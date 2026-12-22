// POST /api/signin { email }: "Email me a sign-in link" (also how a member sets a password the first time, or after forgetting it). If the email
// belongs to a Stripe customer with an active subscription, or to an account with free access granted in the back office, a link valid for
// 20 minutes is emailed (Resend). The answer is the same either way, so the form cannot be used to find out who is a member.
// GET /api/signin?t=token: the emailed link: a page that continues by itself (POST, form field t). That sets the member cookie, then the account
// page (to set a password) or the member area. Each link works once, and mail scanners that open links do not use it up.
// Opening it shows the email is theirs, so the sign-in belongs to the account with that email from then on (functions/_lib/member.js).
import { DEFAULT_FROM, siteOrigin } from '../_lib/site.js';
import { json, stripe } from '../_lib/stripe.js';
import { activeByEmail, confirmedAccount, grantCookie, joinWork, memberCookie, readMember, sign, subscriptionActive, unsign } from '../_lib/member.js';
import { db, grantCurrent, within } from '../_lib/db.js';
import { useInvite } from '../_lib/invite.js';
import { HUMAN_ERROR, humanOk } from '../_lib/human.js';

const SENT = { ok: true, message: 'If that email has an active membership, a sign-in link is on its way. It works for 20 minutes. Open it to sign in and set your password.' };
const SENT_RESET = { ok: true, message: 'If that email has an active membership, a password reset link is on its way. It works for 20 minutes. Check your spam folder if it does not arrive.' };

/** The email: a password reset, or a sign-in link (both sign the member in; the reset one opens the new-password page). Ryuu (2026-12-10): the
 * welcome email's look (logo, RYUU 竜 CAPITAL, the green kicker), the address it went to, and the link written out for when a button is blocked. */
export function mail(reset, link, email = '') {
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let site = '';
  try { site = new URL(link).origin; } catch { /* a bare link */ }
  const after = 'The link works for 20 minutes and only once. If you did not ask for this, ignore this email: nothing changes and nobody can sign in without it.';
  const wrap = (kicker, title, lead, button, preview) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#07090e;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#07090e"><tr><td align="center" style="padding:36px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td align="center" style="padding:0 0 24px;">
${site ? `<a href="${esc(site)}/" style="text-decoration:none;"><img src="${esc(site)}/assets/logo-email.png" width="64" height="64" alt="Ryuu Capital" style="display:block;margin:0 auto 12px;border:0;"></a>` : ''}
<div style="font:600 17px/1 'Segoe UI',Arial,sans-serif;letter-spacing:.32em;color:#e8edf7;">RYUU <span style="color:#2bffb0;letter-spacing:0;">竜</span></div>
<div style="font:500 10px/1 Consolas,monospace;letter-spacing:.62em;color:#8f99ad;margin-top:8px;">CAPITAL</div>
</td></tr>
<tr><td style="background:#0b0e15;border:1px solid #1c2230;border-radius:18px;padding:32px 28px;">
<div style="font:600 11px/1 Consolas,monospace;letter-spacing:.28em;color:#2bffb0;">${esc(kicker)}</div>
<h1 style="margin:14px 0 12px;font:700 26px/1.2 'Segoe UI',Arial,sans-serif;color:#e8edf7;">${esc(title)}</h1>
<p style="margin:0 0 24px;font:16px/1.6 'Segoe UI',Arial,sans-serif;color:#aeb7c8;">${esc(lead)}</p>
<a href="${esc(link)}" style="display:inline-block;background:#2bffb0;color:#07090e;font:700 16px/1 'Segoe UI',Arial,sans-serif;text-decoration:none;padding:15px 30px;border-radius:10px;">${esc(button)}</a>
${email ? `<p style="margin:22px 0 0;font:13px/1.5 'Segoe UI',Arial,sans-serif;color:#8f99ad;">Sent to <b style="color:#e8edf7;">${esc(email)}</b></p>` : ''}
<p style="margin:18px 0 0;font:13px/1.55 'Segoe UI',Arial,sans-serif;color:#8f99ad;">${esc(after)}</p>
<p style="margin:18px 0 0;font:12px/1.5 'Segoe UI',Arial,sans-serif;color:#5c6578;">Button not working? Copy this link into your browser:<br><a href="${esc(link)}" style="color:#3ad8ff;word-break:break-all;">${esc(link)}</a></p>
</td></tr>
<tr><td align="center" style="padding:22px 0 0;font:12px/1.6 'Segoe UI',Arial,sans-serif;color:#5c6578;">Ryuu Capital · Institutional-grade crypto analytics<br>Market data, not financial advice.</td></tr>
</table></td></tr></table></body></html>`;
  return reset ? {
    subject: 'Reset your Ryuu Capital password',
    text: `Reset your Ryuu Capital password: ${link}

The link signs you in and lets you choose a new password. ${after}

Ryuu Capital`,
    html: wrap('// PASSWORD RESET', 'Reset your password', 'Someone (hopefully you) asked to reset the password for your Ryuu Capital account. The button signs you in and opens the page to choose a new one.', 'Choose a new password', 'Your password reset link, valid for 20 minutes.'),
  } : {
    subject: 'Your Ryuu Capital sign-in link',
    text: `Sign in to Ryuu Capital: ${link}

No password yet? You will choose one right after signing in. ${after}

Ryuu Capital`,
    html: wrap('// SIGN IN', 'Your sign-in link', 'Tap the button to sign in to Ryuu Capital. No password yet? You will choose one straight after, so next time you can sign in on any device.', 'Sign in to Ryuu Capital', 'Your sign-in link, valid for 20 minutes.'),
  };
}

const WINDOW_MS = 15 * 60_000;
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Emails a sign-in (or password reset) link when the email has access. The caller has checked the limits. */
export async function emailLink(env, d, email, reset, requestUrl) {
  const u = d && await d.prepare('SELECT id, access, until, paused, customer FROM users WHERE email = ?').bind(email).first();
  let claim = null;
  if (u?.paused) return false;
  if (grantCurrent(u)) claim = { g: u.id };
  else { const m = await activeByEmail(env, email, u?.customer || ''); if (m) claim = { c: m.customer, s: m.subscription }; }
  if (!claim) return false;
  const token = await sign(env, { ...claim, m: email, n: hex(crypto.getRandomValues(new Uint8Array(12))), e: Date.now() + 20 * 60_000, k: 'signin', ...(reset ? { r: 1 } : {}) });
  const link = `${siteOrigin(env, requestUrl)}/api/signin?t=${encodeURIComponent(token)}`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM || DEFAULT_FROM, to: [email], ...mail(reset, link, email) }),
  });
  if (!res.ok) throw new Error(`email service answered ${res.status}`);
  return true;
}
/** At most 3 emails to one address and 10 from one connection in 15 minutes, whoever the address belongs to. */
export async function mayEmail(env, d, request, email) {
  const ip = request.headers.get('CF-Connecting-IP');
  return (!ip || await within(d, `mail:ip:${ip}`, 10, WINDOW_MS)) && await within(d, `mail:to:${email}`, 3, WINDOW_MS);
}

export async function onRequestPost({ request, env }) {
  if (/^application\/x-www-form-urlencoded/i.test(request.headers.get('Content-Type') || '')) return open(request, env);
  let email = '', reset = false, human = '';
  try { const b = await request.json(); email = String(b.email || '').trim().toLowerCase(); reset = b.reset === true; human = b.human; } catch { /* empty */ }
  if (!(await humanOk(env, request, human))) return json({ error: HUMAN_ERROR }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: 'Enter the email you joined with.' }, 400);
  if (!env.STRIPE_SECRET_KEY || !env.RESEND_API_KEY) return json({ error: `Email sign-in is not switched on yet. Contact ${env.SUPPORT_EMAIL || 'support'} and we will get you in.` }, 503);
  try {
    const d = await db(env).catch(() => null);
    if (!(await mayEmail(env, d, request, email).catch(() => true))) return json({ error: 'Several links were asked for already. Check your inbox and spam folder, or try again in 15 minutes.' }, 429);
    await emailLink(env, d, email, reset, request.url);
    return json(reset ? SENT_RESET : SENT);
  } catch (err) {
    console.error('signin', err);
    return json({ error: 'Sign-in is not available right now. Please try again in a minute.' }, 502);
  }
}

const valid = (data) => !!data && ['signin', 'invite'].includes(data.k) && data.e > Date.now();

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), t = url.searchParams.get('t') || '';
  if (!valid(await unsign(env, t))) return Response.redirect(`${url.origin}/signin?error=expired`, 302);
  // The token is base64url and one dot, checked above: safe inside the attribute.
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Signing you in · Ryuu Capital</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/site.css"></head>
<body><main class="wrap" style="max-width:440px;padding:16vh 20px;text-align:center"><h1 style="font-size:26px">Signing you in</h1><p class="muted">If nothing happens, press the button.</p>
<form method="post" action="/api/signin"><input type="hidden" name="t" value="${t.replace(/[^A-Za-z0-9_.-]/g, '')}"><button class="btn btn-primary" type="submit">Continue</button></form></main>
<script>document.forms[0].submit()</script></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin' } });
}

async function open(request, env) {
  const url = new URL(request.url), t = String((await request.formData().catch(() => null))?.get('t') || ''), data = await unsign(env, t);
  const go = (to, cookie) => new Response(null, { status: 303, headers: [['Location', `${url.origin}${to}`], ['Cache-Control', 'no-store'], ...[cookie].flat().filter(Boolean).map((v) => ['Set-Cookie', v])] });
  if (!valid(data)) return go('/signin?error=expired');
  const d = await db(env).catch(() => null);
  try {
    // An invite from the back office and a sign-in link each work once: a used or replaced one goes to sign in.
    if (data.k === 'invite' && !(d && data.m && data.n && await useInvite(d, data.m, data.n))) return go('/signin?error=used');
    if (data.k === 'signin' && d && !((await d.prepare('INSERT OR IGNORE INTO used_links (n, at) VALUES (?, ?)').bind(data.n || t.slice(-32), Date.now()).run()).meta?.changes > 0)) return go('/signin?error=used');
    const old = d && data.m ? await d.prepare('SELECT id, access, until, paused FROM users WHERE email = ?').bind(data.m).first() : null;
    if (old?.paused) return go('/signin?error=paused');
    if (data.g && (!grantCurrent(old) || old.id !== data.g)) return go('/signin?ended=1');
    if (!data.g && !(await subscriptionActive(env, data.s))) return go('/signin?ended=1');
    const u = d && data.m ? await confirmedAccount(d, data.m, data.c, await readMember(request, env).catch(() => ({}))) : null;
    if (u) await joinWork(d, u, data.c);
    const cookie = data.g ? await grantCookie(env, data.g, 0, u?.tag ? { p: u.tag } : {}) : await memberCookie(env, data.c, data.s, 0, u?.id, u?.tag);
    // The earlier password ended with this link (confirmedAccount): the account page says so and asks for a new one, now and until it is set.
    if (u?.cleared) return go('/account?first=1&new=1', [cookie, 'ryuu_pw=; Path=/; Max-Age=0; Secure; SameSite=Lax']);
    // A password reset, or no password yet (and passwords are set up): the account page, to choose one.
    return go(d && data.r ? '/account?reset=1' : d && !u?.pass ? '/account?first=1' : '/members', cookie);
  } catch (err) { console.error('signin', err); return go('/signin?error=stripe'); }
}
