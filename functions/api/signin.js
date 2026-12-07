// POST /api/signin { email }: "Email me a sign-in link" (also how a member sets a password the first time, or after forgetting it). If the email
// belongs to a Stripe customer with an active subscription, or to an account with free access granted in the back office, a link valid for
// 20 minutes is emailed (Resend). The answer is the same either way, so the form cannot be used to find out who is a member.
// GET /api/signin?t=token: the emailed link; sets the member cookie, then the account page (to set a password) or the member area.
import { DEFAULT_FROM, siteOrigin } from '../_lib/site.js';
import { json, stripe } from '../_lib/stripe.js';
import { activeByEmail, grantCookie, memberCookie, sign, subscriptionActive, unsign } from '../_lib/member.js';
import { db, grantCurrent } from '../_lib/db.js';
import { useInvite } from '../_lib/invite.js';

const SENT = { ok: true, message: 'If that email has an active membership, a sign-in link is on its way. It works for 20 minutes. Open it to sign in and set your password.' };
const SENT_RESET = { ok: true, message: 'If that email has an active membership, a password reset link is on its way. It works for 20 minutes. Check your spam folder if it does not arrive.' };

/** The email: a password reset, or a sign-in link (both sign the member in; the reset one opens the new-password page). */
export function mail(reset, link) {
  const wrap = (title, lead, button, after) => `<!doctype html><html><body style="margin:0;background:#07090e;font-family:Segoe UI,Arial,sans-serif;color:#e8edf7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#07090e;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#0b0e15;border:1px solid #1c2230;border-radius:14px;padding:28px">
<tr><td style="font:800 15px/1 Consolas,monospace;letter-spacing:.3em;color:#e8edf7">RYUU <span style="color:#2bffb0">■</span></td></tr>
<tr><td style="padding-top:22px;font:700 22px/1.25 Segoe UI,Arial,sans-serif">${title}</td></tr>
<tr><td style="padding-top:10px;font-size:15px;line-height:1.55;color:#8f99ad">${lead}</td></tr>
<tr><td style="padding-top:22px"><a href="${link}" style="display:inline-block;background:#2bffb0;color:#07090e;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:9px">${button}</a></td></tr>
<tr><td style="padding-top:22px;font-size:13px;line-height:1.55;color:#8f99ad">${after}</td></tr>
<tr><td style="padding-top:22px;border-top:1px solid #1c2230;margin-top:22px;font-size:12px;color:#5c6578">Ryuu Capital · Institutional-grade crypto analytics</td></tr>
</table></td></tr></table></body></html>`;
  const after = 'The link works for 20 minutes and only once you open it in your browser. If you did not ask for this, ignore this email: nothing changes.';
  return reset ? {
    subject: 'Reset your Ryuu Capital password',
    text: `Reset your Ryuu Capital password: ${link}\n\nThe link signs you in and lets you choose a new password. ${after}\n\nRyuu Capital`,
    html: wrap('Reset your password', 'Someone (hopefully you) asked to reset the password for your Ryuu Capital account. The button signs you in and opens the page to choose a new one.', 'Choose a new password', after),
  } : {
    subject: 'Your Ryuu Capital sign-in link',
    text: `Sign in to Ryuu Capital: ${link}\n\nAfter signing in you can set or change your password. ${after}\n\nRyuu Capital`,
    html: wrap('Your sign-in link', 'Here is your link to sign in to Ryuu Capital. Once you are in, you can set or change your password from the Account page.', 'Sign in', after),
  };
}

export async function onRequestPost({ request, env }) {
  let email = '', reset = false;
  try { const b = await request.json(); email = String(b.email || '').trim().toLowerCase(); reset = b.reset === true; } catch { /* empty */ }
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
          from: env.EMAIL_FROM || DEFAULT_FROM, to: [email], ...mail(reset, link),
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
