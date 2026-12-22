// Ryuu Capital (2026-12-08, directive 16 §2.1): the subscription emails UK consumer law asks for (DMCCA 2024 subscription rules).
// - Cancellation confirmed: when a member cancels (Stripe marks the subscription to end at the period end), the date their access ends.
// - Membership ended: when the subscription has ended (Stripe's customer.subscription.deleted), written notice that the contract is over.
// - Renewal reminder: every 6 months of an active monthly subscription, a reminder of the plan, the price and how to cancel, a few days
//   before the payment that follows each 6-month mark. renewalRun() is called once a day (the ryuu-renewal-cron Worker calls
//   /api/cron/renewals); each email is recorded in the subs table and carries a Resend idempotency key, so none is ever sent twice.
// Every email goes from noreply@ryuucapital.xyz (EMAIL_FROM overrides) through Resend, in the brand's dark look, and holds in Gmail dark mode.
import { DEFAULT_FROM, SITE } from './site.js';
import { stripe } from './stripe.js';
import { db, normEmail, settings } from './db.js';
import { chatDb } from './chat.js';

const DAY = 86_400_000;
const REMIND_EVERY_MONTHS = 6, REMIND_LEAD_DAYS = 3;

// ---- the email look (same guards as the invite email: gradient backgrounds and Gmail-only blend wrappers) ----
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bg = (c) => `background-color:${c};background-image:linear-gradient(${c},${c});`;
const keep = (html) => `<div class="gs"><div class="gd">${html}</div></div>`;
export const longDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A branded email: { subject, html, text } from a label, a heading, paragraphs (plain text) and an optional button. */
export function brandMail({ subject, label, heading, paras, button, origin = SITE, footer = 'Ryuu Capital · Charting and order-flow software for crypto traders' }) {
  const site = esc(origin);
  const p = (t) => `<p style="margin:0 0 14px;font:15.5px/1.6 'Segoe UI',Arial,sans-serif;color:#aeb7c8;">${esc(t).replace(/\*\*(.+?)\*\*/g, '<b style="color:#e8edf7;">$1</b>')}</p>`;
  const btn = button ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px auto 4px;"><tr>
          <td align="center" bgcolor="#00a86b" style="border-radius:999px;background-color:#00a86b;background-image:linear-gradient(180deg,#14c98a,#00a86b);">
            <a href="${esc(button.href)}" style="display:inline-block;padding:14px 30px;font:700 15px/1 'Segoe UI',Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:999px;">${esc(button.text)} &rarr;</a>
          </td></tr></table>` : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title>
<style>:root{color-scheme:dark;supported-color-schemes:dark}u + .body .gs{background:#000;mix-blend-mode:screen}u + .body .gd{background:#000;mix-blend-mode:difference}</style></head>
<body class="body" style="margin:0;padding:0;${bg('#07090e')}">
  <div style="display:none;max-height:0;overflow:hidden;">${esc(paras[0] || heading).replace(/\*\*/g, '')}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#07090e" style="${bg('#07090e')}"><tr><td align="center" style="padding:34px 14px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;">
      <tr><td align="center" style="padding:0 0 22px;">
        <a href="${site}" style="text-decoration:none;"><img src="${site}/assets/logo-email.png" width="60" height="60" alt="Ryuu Capital" style="display:block;margin:0 auto 12px;border:0;border-radius:14px;"></a>
        ${keep(`<div style="font:600 16px/1 'Segoe UI',Arial,sans-serif;letter-spacing:.32em;color:#e8edf7;">RYUU <span style="color:#2bffb0;letter-spacing:0;">竜</span></div>
        <div style="font:500 10px/1 Consolas,monospace;letter-spacing:.62em;color:#8f99ad;margin-top:8px;">CAPITAL</div>`)}
      </td></tr>
      <tr><td style="${bg('#0b0e15')}border:1px solid #1c2230;border-radius:18px;padding:30px 26px;">
        ${keep(`<div style="font:600 11px/1 Consolas,monospace;letter-spacing:.28em;color:#2bffb0;">// ${esc(label)}</div>
        <h1 style="margin:14px 0 14px;font:700 24px/1.2 'Segoe UI',Arial,sans-serif;color:#e8edf7;">${esc(heading)}</h1>
        ${paras.map(p).join('\n        ')}`)}
        ${btn}
      </td></tr>
      <tr><td align="center" style="padding:20px 10px 0;">
        ${keep(`<div style="font:12px/1.7 'Segoe UI',Arial,sans-serif;color:#6b7488;">${esc(footer)}<br><a href="${site}/refunds" style="color:#6b7488;">Cancellation and refunds</a> · <a href="${site}/terms" style="color:#6b7488;">Terms</a> · <a href="${site}/privacy" style="color:#6b7488;">Privacy</a></div>`)}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  const text = `${heading}\n\n${paras.map((t) => t.replace(/\*\*/g, '')).join('\n\n')}${button ? `\n\n${button.text}: ${button.href}` : ''}\n\n${footer}\nCancellation and refunds: ${origin}/refunds`;
  return { subject, html, text };
}

/** The plan's price as members see it, from the subscription's first item ("$45 a month"). */
export function planPrice(sub) {
  const pr = sub?.items?.data?.[0]?.price ?? sub?.plan ?? {};
  const amt = typeof pr.unit_amount === 'number' ? pr.unit_amount : typeof pr.amount === 'number' ? pr.amount : 4500;
  const cur = String(pr.currency || 'usd').toUpperCase();
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).format(amt / 100);
  const every = pr.recurring?.interval || pr.interval || 'month';
  return `${money} a ${every}`;
}
/** When the current paid period ends (ms): on the subscription (older API versions) or on its first item (newer ones). */
export const periodEnd = (sub) => 1000 * (sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? 0);

export const cancelledMail = (origin, endsMs, price) => brandMail({
  origin, subject: 'Your Ryuu Membership is cancelled', label: 'CANCELLATION CONFIRMED', heading: 'Your cancellation is confirmed.',
  paras: [
    `You have cancelled your Ryuu Membership (${price}). **No further payments will be taken.**`,
    `Your access continues until **${longDate(endsMs)}**, the end of the period you have already paid for. After that the terminal, the member area and the members' desk chat close.`,
    'Changed your mind? You can restart your membership from the member area before that date, or join again at any time.',
    'Keep this email as written confirmation that your subscription contract ends on that date.',
  ],
  button: { text: 'Open the member area', href: `${origin}/members#account` },
});

export const endedMail = (origin, endedMs, price) => brandMail({
  origin, subject: 'Your Ryuu Membership has ended', label: 'MEMBERSHIP ENDED', heading: 'Your membership has ended.',
  paras: [
    `Your Ryuu Membership (${price}) ended on **${longDate(endedMs)}**. Your subscription contract is now over and **no further payments will be taken**.`,
    'Your access to the terminal, the member area and the desk chat has closed. Your saved layouts stay in your own browser.',
    'Thank you for being a member. You are welcome back any time.',
  ],
  button: { text: 'Rejoin Ryuu Capital', href: `${origin}/join` },
});

export const reminderMail = (origin, startedMs, nextMs, price) => brandMail({
  origin, subject: 'Reminder: your Ryuu Membership renews every month', label: 'SUBSCRIPTION REMINDER', heading: 'A reminder about your subscription.',
  paras: [
    `You have been a Ryuu Member since **${longDate(startedMs)}**. Your membership is a subscription that **renews automatically every month at ${price}** until you cancel.`,
    nextMs ? `Your next payment is due on **${longDate(nextMs)}**.` : 'Your next payment is due at the start of your next monthly period.',
    'To keep your membership you do not need to do anything. To stop it, cancel online in one step: Member area → **Manage / Cancel Subscription**. Your access then runs to the end of the month you have paid for, and no further payment is taken.',
    'We send this reminder every 6 months, as UK law asks for subscriptions.',
  ],
  button: { text: 'Manage or cancel my subscription', href: `${origin}/members#account` },
});

// 2026-12-21: Lifetime bought while a monthly plan is running. We never cancel it for them.
export const bothMail = (origin, renewsMs) => brandMail({
  origin, subject: 'Your monthly plan is still running', label: 'CHECK YOUR BILLING', heading: 'You now have Lifetime, and a monthly plan too.',
  paras: [
    'Thank you for buying the Lifetime Membership. Your earlier **monthly plan is still active and will keep charging** until you cancel it.',
    renewsMs ? `Its next payment is due on **${longDate(renewsMs)}**.` : 'Its next payment is due at the start of your next monthly period.',
    'To stop it: Member area → **Manage / Cancel Subscription**. Your Lifetime access stays.',
  ],
  button: { text: 'Cancel the monthly plan', href: `${origin}/members#account` },
});
export const sendBoth = (env, origin, to, m, sessionId) => sendMail(env, to, bothMail(origin, m.plan?.renews), `both-${sessionId}`);

// 2026-12-21: a renewal payment failed. Stripe tries again by itself; access stays meanwhile.
export const dueMail = (origin, price) => brandMail({
  origin, subject: 'Your Ryuu Membership payment did not go through', label: 'PAYMENT FAILED', heading: 'Your last payment did not go through.',
  paras: [
    `The payment for your Ryuu Membership (${price}) was declined. **You still have access** while it is tried again.`,
    'To keep your membership, check or change your card: Member area → **Manage / Cancel Subscription**.',
    'If you have already fixed this, you can ignore this email.',
  ],
  button: { text: 'Update my card', href: `${origin}/members#account` },
});

/** Sends one email through Resend (idempotent by key). Throws when Resend refuses; 'skipped' without a key or an address. */
export async function sendMail(env, to, mail, key) {
  if (!env.RESEND_API_KEY || !to) return 'skipped';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from: env.EMAIL_FROM || DEFAULT_FROM, to: [to], subject: mail.subject, html: mail.html, text: mail.text }),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}`);
  return 'sent';
}

/** To the owner, at once: a one-time payment that is not Lifetime waits in the Back Office. Who paid is said there only. */
export async function tellOwner(env, origin, session) {
  const to = env.OWNER_EMAIL || (await settings(env)).support_email;
  return sendMail(env, to, brandMail({
    origin, subject: 'A payment needs a look', label: 'BACK OFFICE', heading: 'A payment needs a look.',
    paras: ['Somebody made a one-time payment that does not match the Lifetime plan, so no access was given. They were told that it is being checked.', 'Open the Back Office to see who paid and how much.'],
    button: { text: 'Open the Back Office', href: `${origin}/office` },
  }), `owner-other-${session.id}`);
}

async function customerEmail(env, sub) {
  const c = sub.customer;
  if (c && typeof c === 'object') return normEmail(c.email);
  if (!c) return '';
  const cu = await stripe(env, 'GET', `/customers/${encodeURIComponent(c)}`, null, { version: '' });
  return normEmail(cu.email);
}

/** Keeps the subscription's row current (start date, status, email). */
export async function recordSub(d, sub, email) { if (d && sub?.id) await subRow(d, sub, email).run(); }
function subRow(d, sub, email) {
  const started = 1000 * (sub.start_date || sub.created || 0) || null, customer = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null;
  return d.prepare(`INSERT INTO subs (subscription, customer, email, started, status, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT(subscription) DO UPDATE SET customer = COALESCE(?2, subs.customer), email = COALESCE(NULLIF(?3, ''), subs.email),
      started = COALESCE(subs.started, ?4), status = ?5, updated = ?6`).bind(sub.id, customer, email || '', started, String(sub.status || ''), Date.now());
}

/**
 * The webhook's part: customer.subscription.created / updated / deleted. Records the subscription and sends the cancellation confirmation
 * (when cancel_at_period_end turns on, or a cancel date is set) or the end-of-contract notice (deleted). Returns what it did.
 */
export async function onSubscriptionEvent(env, origin, event) {
  const sub = event.data?.object ?? {}, prev = event.data?.previous_attributes ?? {};
  const d = await db(env).catch(() => null);
  const email = await customerEmail(env, sub).catch(() => '');
  await recordSub(d, sub, email).catch((e) => console.error('subs', e));
  const row = d ? await d.prepare('SELECT cancel_mail, end_mail FROM subs WHERE subscription = ?').bind(sub.id).first().catch(() => null) : null;
  if (event.type === 'customer.subscription.deleted') {
    if (row?.end_mail) return 'end notice already sent';
    const at = 1000 * (sub.ended_at || sub.canceled_at || 0) || Date.now();
    const r = await sendMail(env, email, endedMail(origin, at, planPrice(sub)), `ended-${sub.id}`);
    if (r === 'sent' && d) await d.prepare('UPDATE subs SET end_mail = ? WHERE subscription = ?').bind(Date.now(), sub.id).run();
    return `end notice ${r}`;
  }
  if (event.type === 'customer.subscription.updated') {
    if (sub.status === 'past_due' && prev.status && prev.status !== 'past_due') {
      const r = await sendMail(env, email, dueMail(origin, planPrice(sub)), `due-${sub.id}-${event.id || event.created || ''}`);
      if (r === 'sent' && d) await d.prepare('UPDATE subs SET due_mail = ? WHERE subscription = ?').bind(Date.now(), sub.id).run();
      return `payment failed notice ${r}`;
    }
    const cancelling = (sub.cancel_at_period_end && prev.cancel_at_period_end === false) || (sub.cancel_at && 'cancel_at' in prev && !prev.cancel_at);
    if (!cancelling) return 'recorded';
    const ends = 1000 * (sub.cancel_at || 0) || periodEnd(sub);
    if (row?.cancel_mail && row.cancel_mail === ends) return 'cancellation already confirmed';
    const r = await sendMail(env, email, cancelledMail(origin, ends, planPrice(sub)), `cancel-${sub.id}-${ends}`);
    if (r === 'sent' && d) await d.prepare('UPDATE subs SET cancel_mail = ? WHERE subscription = ?').bind(ends, sub.id).run();
    return `cancellation ${r}`;
  }
  return 'recorded';
}

/** The k-th 6-month mark after `start` (ms), keeping the day of the month where it exists (else the month's last day). */
export function addMonths(start, months) {
  const s = new Date(start), y = s.getUTCFullYear(), m = s.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(s.getUTCDate(), last), s.getUTCHours(), s.getUTCMinutes());
}
/** Which reminder is due now for a subscription that started at `start` (1, 2, …), or 0 when none: a few days before each 6-month mark. */
export function reminderDue(start, now, sent = 0) {
  if (!start) return 0;
  let k = 0;
  while (addMonths(start, REMIND_EVERY_MONTHS * (k + 1)) - REMIND_LEAD_DAYS * DAY <= now) k++;
  return k > sent ? k : 0;
}

/** The daily run: every active subscription in Stripe is recorded, and the 6-monthly reminders that are due go out. Returns counts only. */
export async function renewalRun(env, origin = SITE, now = Date.now()) {
  const d = await db(env);
  if (!d) throw new Error('no database');
  if (!env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set');
  const out = { checked: 0, reminded: 0, skipped: 0, failed: 0 };
  let after;
  for (let page = 0; page < 50; page++) {
    const list = await stripe(env, 'GET', '/subscriptions', { status: 'active', limit: 100, expand: ['data.customer'], ...(after ? { starting_after: after } : {}) }, { version: '' });
    // One batch to record the page and one to read it back, however many members there are (2026-12-21; it was two calls each).
    const subs = [];
    for (const sub of list.data ?? []) subs.push([sub, await customerEmail(env, sub).catch(() => '')]);
    out.checked += subs.length;
    if (subs.length) await d.batch(subs.map(([sub, email]) => subRow(d, sub, email)));
    const rows = subs.length ? await d.batch(subs.map(([sub]) => d.prepare('SELECT started, reminders FROM subs WHERE subscription = ?').bind(sub.id))) : [];
    for (const [i, [sub, email]] of subs.entries()) {
      if (sub.cancel_at_period_end || sub.cancel_at) { out.skipped++; continue; }   // already cancelling: the confirmation said when it ends
      const row = rows[i]?.results?.[0], k = reminderDue(row?.started || 1000 * sub.start_date, now, row?.reminders || 0);
      if (!k) continue;
      try {
        const r = await sendMail(env, email, reminderMail(origin, row?.started || 1000 * sub.start_date, periodEnd(sub), planPrice(sub)), `renewal-${sub.id}-${k}`);
        if (r === 'sent') { await d.prepare('UPDATE subs SET reminded = ?, reminders = ? WHERE subscription = ?').bind(now, k, sub.id).run(); out.reminded++; } else out.skipped++;
      } catch (e) { console.error('renewal reminder', sub.id, e); out.failed++; }
    }
    if (!list.has_more || !list.data?.length) break;
    after = list.data[list.data.length - 1].id;
  }
  return out;
}

/** The Privacy Policy keeps daily usage figures for 13 months: older rows (visits, counts, Astraeus question counts) are deleted. */
export async function purgeUsage(env, now = Date.now()) {
  const d = await db(env);
  if (!d) return 0;
  const cut = new Date(now - 396 * DAY).toISOString().slice(0, 10);
  // 2026-12-21: also spent link codes and counters, and desk chat messages past the keeping time the owner chose (0: kept).
  const keep = Math.floor(Number((await settings(env)).chat_keep_days)) || 0;
  if (keep > 0) await chatDb(d);
  const r = await d.batch([...['pings', 'tally', 'ai_usage'].map((t) => d.prepare(`DELETE FROM ${t} WHERE day < ?`).bind(cut)),
    d.prepare('DELETE FROM used_links WHERE at < ?').bind(now - DAY), d.prepare("DELETE FROM revoked WHERE who LIKE 'one:%' AND before < ?").bind(now - 32 * DAY), d.prepare('DELETE FROM limits WHERE until < ?').bind(now),
    ...(keep > 0 ? [d.prepare('DELETE FROM chat_msg WHERE at < ? AND pin = 0').bind(now - keep * DAY)] : [])]);
  return r.reduce((n, x) => n + (x.meta?.changes ?? 0), 0);
}
