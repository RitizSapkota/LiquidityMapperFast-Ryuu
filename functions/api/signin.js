// POST /api/signin { email }: "Email me a sign-in link" (also how a member sets a password the first time, or after forgetting it). If the email
// belongs to a Stripe customer with an active subscription, or to an account with free access granted in the back office, a link valid for
// 20 minutes is emailed (Resend). The answer is the same either way, so the form cannot be used to find out who is a member.
// GET /api/signin?t=token: the emailed link; sets the member cookie, then the account page (to set a password) or the member area.
import { DEFAULT_FROM, siteOrigin } from '../_lib/site.js';
import { json, stripe } from '../_lib/stripe.js';
import { activeByEmail, grantCookie, memberCookie, sign, subscriptionActive, unsign } from '../_lib/member.js';
import { db, grantCurrent } from '../_lib/db.js';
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

export async function onRequestPost({ request, env }) {
  let email = '', reset = false, human = '';
  try { const b = await request.json(); email = String(b.email || '').trim().toLowerCase(); reset = b.reset === true; human = b.human; } catch { /* empty */ }
  if (!(await humanOk(env, request, human))) return json({ error: HUMAN_ERROR }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter the email you joined with.' }, 400);
  if (!env.STRIPE_SECRET_KEY || !env.RESEND_API_KEY) return json({ error: `Email sign-in is not switched on yet. Contact ${env.SUPPORT_EMAIL || 'support'} and we will get you in.` }, 503);
  try {
    const d = await db(env).catch(() => null);
    const u = d && await d.prepare('SELECT id, access, until, paused FROM users WHERE email = ?').bind(email).first();
    let claim = null;
    if (u?.paused) claim = null;
    else if (grantCurrent(u)) claim = { g: u.id };
    else { const m = await activeByEmail(env, email); if (m) claim = { c: m.customer, s: m.subscription }; }
    if (claim) {
      const origin = siteOrigin(env, request.url);
      const token = await sign(env, { ...claim, m: email, e: Date.now() + 20 * 60_000, k: 'signin', ...(reset ? { r: 1 } : {}) });
      const link = `${origin}/api/signin?t=${encodeURIComponent(token)}`;
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.EMAIL_FROM || DEFAULT_FROM, to: [email], ...mail(reset, link, email),
        }),
      });
      if (!res.ok) throw new Error(`email service answered ${res.status}`);
    }
    return json(reset ? SENT_RESET : SENT);
  } catch (err) {
    console.error('signin', err);
    return json({ error: 'Sign-in is not available right now. Please try again in a minute.' }, 502);
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), data = await unsign(env, url.searchParams.get('t'));
  if (!data || !['signin', 'invite'].includes(data.k) || !(data.e > Date.now())) return Response.redirect(`${url.origin}/signin?error=expired`, 302);
  const d = await db(env).catch(() => null);
  // An invite from the back office works once: a used or replaced link goes to sign in (where an emailed link or the password still works).
  if (data.k === 'invite' && !(d && data.m && data.n && await useInvite(d, data.m, data.n))) return Response.redirect(`${url.origin}/signin?error=used`, 302);
  const u = d && data.m ? await d.prepare('SELECT id, pass, access, until, paused FROM users WHERE email = ?').bind(data.m).first() : null;
  if (u?.paused) return Response.redirect(`${url.origin}/signin?error=paused`, 302);
  let cookie;
  if (data.g) {
    if (!grantCurrent(u) || u.id !== data.g) return Response.redirect(`${url.origin}/signin?ended=1`, 302);
    cookie = await grantCookie(env, data.g);
  } else {
    try {
      if (!(await subscriptionActive(env, data.s))) return Response.redirect(`${url.origin}/signin?ended=1`, 302);
    } catch { return Response.redirect(`${url.origin}/signin?error=stripe`, 302); }
    cookie = await memberCookie(env, data.c, data.s);
  }
  // A password reset, or no password yet (and passwords are set up): the account page, to choose one.
  const to = d && data.r ? '/account?reset=1' : d && !u?.pass ? '/account?first=1' : '/members';
  return new Response(null, { status: 302, headers: { Location: `${url.origin}${to}`, 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } });
}
