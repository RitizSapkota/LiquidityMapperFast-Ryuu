// Ryuu Capital (2026-12-07, directive 11 §1): invite links for people the owner gives access to in the back office. One live link per person:
// a nonce kept in the invites table, signed into the link, valid for 7 days and only once (opening it marks it used; the next copy or email makes
// a new one). The email goes through Resend and the real answer comes back: ok with Resend's id, or the reason it failed. Never silent.
import { sign } from './member.js';
import { grantCurrent } from './db.js';
import { activeByEmail } from './member.js';

const DAYS = 7;
const DEFAULT_FROM = 'Ryuu Capital <onboarding@resend.dev>';

/** Who the link signs in as: free access granted here, else an active Stripe membership; null when the person has no access. */
async function claimFor(env, d, email) {
  const u = await d.prepare('SELECT id, access, until, paused FROM users WHERE email = ?').bind(email).first();
  if (u?.paused) return null;
  if (grantCurrent(u)) return { g: u.id };
  if (env.STRIPE_SECRET_KEY) { const m = await activeByEmail(env, email).catch(() => null); if (m) return { c: m.customer, s: m.subscription }; }
  return null;
}

/** The person's live invite link (made when there is none, or the last one was used or ran out), or { error }. */
export async function inviteLink(env, d, email, origin) {
  const claim = await claimFor(env, d, email);
  if (!claim) return { error: `${email} has no access right now (give free access first, or check the account is not paused).` };
  const now = Date.now();
  let row = await d.prepare('SELECT nonce, created, used FROM invites WHERE email = ?').bind(email).first();
  if (!row || row.used || row.created + DAYS * 86400_000 < now + 3600_000) {
    const nonce = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await d.prepare('INSERT INTO invites (email, nonce, created) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET nonce = excluded.nonce, created = excluded.created, used = NULL').bind(email, nonce, now).run();
    row = { nonce, created: now };
  }
  const token = await sign(env, { ...claim, m: email, k: 'invite', n: row.nonce, e: row.created + DAYS * 86400_000 });
  return { link: `${origin}/api/signin?t=${encodeURIComponent(token)}`, expires: row.created + DAYS * 86400_000 };
}

/** Marks an invite used; false when the nonce is not the live one (already used, or replaced by a newer link). */
export async function useInvite(d, email, nonce) {
  const r = await d.prepare('UPDATE invites SET used = ? WHERE email = ? AND nonce = ? AND used IS NULL').bind(Date.now(), email, nonce).run();
  return (r.meta?.changes ?? 0) > 0;
}

function inviteMail(link, expires) {
  const day = new Date(expires).toUTCString().slice(0, 16);
  return {
    subject: 'You have access to Ryuu Capital',
    text: `You have been given access to Ryuu Capital.\n\nSet up your account: ${link}\n\nThe link works once, until ${day}. After opening it you choose your password.\n\nRyuu Capital`,
    html: `<!doctype html><html><body style="margin:0;background:#07090e;font-family:Segoe UI,Arial,sans-serif;color:#e8edf7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#07090e;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#0b0e15;border:1px solid #1c2230;border-radius:14px;padding:28px">
<tr><td style="font:800 15px/1 Consolas,monospace;letter-spacing:.3em;color:#e8edf7">RYUU <span style="color:#2bffb0">■</span></td></tr>
<tr><td style="padding-top:22px;font:700 22px/1.25 Segoe UI,Arial,sans-serif">You have access to Ryuu Capital</td></tr>
<tr><td style="padding-top:10px;font-size:15px;line-height:1.55;color:#8f99ad">The terminal, Astraeus, the Academy and every member tool are open to you. Press the button to sign in and choose your password.</td></tr>
<tr><td style="padding-top:22px"><a href="${link}" style="display:inline-block;background:#2bffb0;color:#07090e;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:9px">Set up my account</a></td></tr>
<tr><td style="padding-top:22px;font-size:13px;line-height:1.55;color:#8f99ad">The link works once, until ${day}. If you were not expecting this, ignore it.</td></tr>
<tr><td style="padding-top:22px;border-top:1px solid #1c2230;font-size:12px;color:#5c6578">Ryuu Capital · Institutional-grade crypto analytics · Not financial advice</td></tr>
</table></td></tr></table></body></html>`,
  };
}

/** Sends the invite and records the result. { ok: true, id, at } when Resend accepted it, else { ok: false, reason, at }. */
export async function sendInvite(env, d, email, origin) {
  const at = Date.now();
  const done = async (r) => {
    await d.prepare('UPDATE invites SET sent = ?, sent_ok = ?, sent_err = ? WHERE email = ?').bind(at, r.ok ? 1 : 0, r.ok ? null : r.reason.slice(0, 300), email).run().catch(() => {});
    return { ...r, at };
  };
  const inv = await inviteLink(env, d, email, origin);
  if (inv.error) return { ok: false, reason: inv.error, at };
  if (!env.RESEND_API_KEY) return done({ ok: false, reason: 'RESEND_API_KEY is not set in Cloudflare Pages, so no email can go out. Copy the link instead.', link: inv.link });
  const from = env.EMAIL_FROM || DEFAULT_FROM;
  let res, body = {};
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [email], ...inviteMail(inv.link, inv.expires) }),
    });
    body = await res.json().catch(() => ({}));
  } catch (e) { return done({ ok: false, reason: `could not reach Resend (${e.message})`, link: inv.link }); }
  if (res.ok && body.id) return done({ ok: true, id: body.id, link: inv.link });
  let reason = String(body.message || body.error || `Resend answered ${res.status}`);
  // Resend's test sender only delivers to the Resend account's own address: say what to do instead of echoing that address back.
  if (/testing emails|verify a domain|domain is not verified/i.test(reason)) {
    reason = from === DEFAULT_FROM
      ? 'Resend is in test mode: its default sender only delivers to your own Resend address. Verify a domain in Resend, then set EMAIL_FROM in Cloudflare Pages (for example Ryuu Capital <hello@yourdomain.com>).'
      : `Resend refused the sender ${from.replace(/^.*</, '').replace(/>.*$/, '')}: verify that domain in Resend.`;
  }
  return done({ ok: false, reason: `${reason} (Resend ${res.status})`, link: inv.link });
}
