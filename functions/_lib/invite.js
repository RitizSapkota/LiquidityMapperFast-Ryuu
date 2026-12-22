// Ryuu Capital (2026-12-07, directive 11 §1): invite links for people the owner gives access to in the back office. One live link per person:
// a nonce kept in the invites table, signed into the link, valid for 7 days and only once (opening it marks it used; the next copy or email makes
// a new one). The email goes through Resend and the real answer comes back: ok with Resend's id, or the reason it failed. Never silent.
import { sign } from './member.js';
import { grantCurrent } from './db.js';
import { activeByEmail } from './member.js';

const DAYS = 7;
import { DEFAULT_FROM } from './site.js';

/** Who the link signs in as: free access granted here, else an active Stripe membership; null when the person has no access. */
async function claimFor(env, d, email) {
  const u = await d.prepare('SELECT id, access, until, paused, customer FROM users WHERE email = ?').bind(email).first();
  if (u?.paused) return null;
  if (grantCurrent(u)) return { g: u.id };
  if (env.STRIPE_SECRET_KEY) { const m = await activeByEmail(env, email, u?.customer || '').catch(() => null); if (m) return { c: m.customer, s: m.subscription }; }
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

// Ryuu Capital (2026-12-08): the invite in the brand's dark look, matching the welcome email (logo, RYUU 竜 CAPITAL, numbered rows).
// Gmail on phones in dark mode inverts an email's colours, which turned the dark card white with dark-green text. Two standard guards:
// backgrounds are also set as background-image gradients (Gmail does not invert images), and the text sits in two blend-mode wrappers
// that only Gmail sees (u + .body …) and that keep it light there. Apple Mail and Outlook read the color-scheme meta tags instead.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bg = (c) => `background-color:${c};background-image:linear-gradient(${c},${c});`;
const keep = (html) => `<div class="gs"><div class="gd">${html}</div></div>`;

export function inviteMail(link, expires, origin = 'https://ryuucapital.xyz') {
  const day = new Date(expires).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const L = esc(link), site = esc(origin);
  const row = (n, title, body) => `
      <tr><td style="padding:0 0 10px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${bg('#0e121b')}border:1px solid #1f2635;border-radius:12px;">
          <tr>
            <td width="50" valign="top" style="padding:14px 0 14px 14px;"><div style="width:32px;height:32px;line-height:32px;text-align:center;border-radius:8px;${bg('#0f2a22')}font:700 12px Consolas,monospace;color:#2bffb0;">${keep(n)}</div></td>
            <td style="padding:13px 14px 13px 4px;font:15px/1.45 'Segoe UI',Arial,sans-serif;color:#e8edf7;">${keep(`<b>${title}</b><br><span style="color:#8f99ad;font-size:13.5px;">${body}</span>`)}</td>
          </tr>
        </table>
      </td></tr>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>You have access to Ryuu Capital</title>
<style>:root{color-scheme:dark;supported-color-schemes:dark}u + .body .gs{background:#000;mix-blend-mode:screen}u + .body .gd{background:#000;mix-blend-mode:difference}</style></head>
<body class="body" style="margin:0;padding:0;${bg('#07090e')}">
  <div style="display:none;max-height:0;overflow:hidden;">Your Ryuu Capital access is ready: the terminal, Astraeus, the Academy and every member tool. Set up your account in one click.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#07090e" style="${bg('#07090e')}"><tr><td align="center" style="padding:34px 14px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;">
      <tr><td align="center" style="padding:0 0 24px;">
        <a href="${site}" style="text-decoration:none;"><img src="${site}/assets/logo-email.png" width="68" height="68" alt="Ryuu Capital" style="display:block;margin:0 auto 14px;border:0;border-radius:16px;"></a>
        ${keep(`<div style="font:600 17px/1 'Segoe UI',Arial,sans-serif;letter-spacing:.32em;color:#e8edf7;">RYUU <span style="color:#2bffb0;letter-spacing:0;">竜</span></div>
        <div style="font:500 10px/1 Consolas,monospace;letter-spacing:.62em;color:#8f99ad;margin-top:8px;">CAPITAL</div>`)}
      </td></tr>
      <tr><td style="${bg('#0b0e15')}border:1px solid #1c2230;border-radius:18px;padding:32px 26px;">
        ${keep(`<div style="font:600 11px/1 Consolas,monospace;letter-spacing:.28em;color:#2bffb0;">// ACCESS GRANTED</div>
        <h1 style="margin:14px 0 10px;font:700 27px/1.15 'Segoe UI',Arial,sans-serif;color:#e8edf7;">You're in.</h1>
        <p style="margin:0 0 22px;font:16px/1.6 'Segoe UI',Arial,sans-serif;color:#aeb7c8;">You have been given access to Ryuu Capital. One click sets up your account: on the next screen you tell us what to call you and choose your password.</p>`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${row('01', 'The Ryuu Terminal', 'Live order-book heatmap, liquidations, order flow and the Clean Chart.')}
          ${row('02', 'Astraeus', 'The AI analyst that reads the market with you.')}
          ${row('03', 'Ryuu Academy', '20 lessons, from the order book to tested setups.')}
        </table>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:18px auto 0;"><tr>
          <td align="center" bgcolor="#00a86b" style="border-radius:999px;background-color:#00a86b;background-image:linear-gradient(180deg,#14c98a,#00a86b);">
            <a href="${L}" style="display:inline-block;padding:15px 34px;font:700 16px/1 'Segoe UI',Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:999px;">Set up my account &rarr;</a>
          </td></tr></table>
        ${keep(`<p style="margin:18px 0 0;text-align:center;font:13px/1.55 'Segoe UI',Arial,sans-serif;color:#8f99ad;">This link works once, until <b style="color:#e8edf7;">${esc(day)}</b>.</p>`)}
        <div style="margin:22px 0 0;border-top:1px solid #1c2230;"></div>
        ${keep(`<p style="margin:16px 0 0;font:12px/1.6 'Segoe UI',Arial,sans-serif;color:#6b7488;">Button not working? Copy this link into your browser:<br><a href="${L}" style="color:#3ad8ff;word-break:break-all;">${L}</a></p>`)}
      </td></tr>
      <tr><td align="center" style="padding:22px 10px 0;">
        ${keep(`<div style="font:12px/1.7 'Segoe UI',Arial,sans-serif;color:#6b7488;">Not expecting this? You can ignore it; nothing happens unless the link is opened.<br>Ryuu Capital · Institutional-grade crypto analytics · Not financial advice</div>`)}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return {
    subject: 'You have access to Ryuu Capital',
    text: `You're in: you have been given access to Ryuu Capital.\n\nThe Ryuu Terminal, Astraeus (the AI analyst) and Ryuu Academy are open to you.\n\nSet up your account: ${link}\n\nThe link works once, until ${day}. On the next screen you tell us what to call you and choose your password.\nNot expecting this? Ignore it; nothing happens unless the link is opened.\n\nRyuu Capital · Not financial advice`,
    html,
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
      body: JSON.stringify({ from, to: [email], ...inviteMail(inv.link, inv.expires, origin) }),
    });
    body = await res.json().catch(() => ({}));
  } catch (e) { return done({ ok: false, reason: `could not reach Resend (${e.message})`, link: inv.link }); }
  if (res.ok && body.id) return done({ ok: true, id: body.id, link: inv.link });
  let reason = String(body.message || body.error || `Resend answered ${res.status}`);
  // Resend's test sender only delivers to the Resend account's own address: say what to do instead of echoing that address back.
  if (/testing emails|verify a domain|domain is not verified/i.test(reason)) {
    reason = `Resend refused the sender ${from.replace(/^.*</, '').replace(/>.*$/, '')}: verify that domain in Resend (it must match EMAIL_FROM).`;
  }
  return done({ ok: false, reason: `${reason} (Resend ${res.status})`, link: inv.link });
}
