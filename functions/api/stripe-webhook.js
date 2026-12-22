// POST /api/stripe-webhook: Stripe's events, signature checked.
// - checkout.session.completed: record the member (customer_id, subscription_id) and send the Ryuu welcome email once per session.
//   Lifetime (mode 'payment', directive 23): permanent access in RYUU_DB (users.access = 'lifetime', no end date).
// - customer.subscription.created / updated / deleted: keep the member's status current, record the start date in RYUU_DB (subs), and send
//   the UK subscription emails (directive 16 §2.1, functions/_lib/lifecycle.js): the cancellation confirmation with the date access ends,
//   and the end-of-contract notice. In Stripe → Webhooks, this endpoint must listen to these three events and checkout.session.completed.
// Needs: STRIPE_WEBHOOK_SECRET (Stripe Dashboard → Developers → Webhooks → this endpoint → Signing secret), STRIPE_SECRET_KEY.
// - checkout.session.async_payment_succeeded / _failed (a bank payment that clears later), charge.refunded, charge.dispute.created and
//   charge.dispute.closed: used when this endpoint is set to send them. A refund or dispute never changes access by itself: it is flagged for
//   the owner in the Back Office.
// Optional: RESEND_API_KEY + EMAIL_FROM (+ SUPPORT_EMAIL) for the email.
import { DEFAULT_FROM, siteOrigin } from '../_lib/site.js';
import { json, stripe, verifyWebhook } from '../_lib/stripe.js';
import { db, flag, settings } from '../_lib/db.js';
import { renderWelcome } from '../../services/welcome-email/email.mjs';
import { onSubscriptionEvent, sendBoth, tellOwner } from '../_lib/lifecycle.js';
import { grantLifetime } from '../_lib/member.js';

async function sendWelcome(env, origin, to, sessionId) {
  if (!env.RESEND_API_KEY || !to) return 'skipped';
  const site = (env.SITE_URL || origin).replace(/\/+$/, '');
  const mail = renderWelcome({
    siteUrl: `${site}/`, logoUrl: `${site}/assets/logo-email.png`, chatUrl: `${site}/chat`,
    terminalUrl: `${site}/members.html#terminal`, academyUrl: `${site}/academy.html`, supportEmail: env.SUPPORT_EMAIL || (await settings(env)).support_email || 'support@ryuucapital.xyz',
  });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `welcome-${sessionId}` },
    body: JSON.stringify({ from: env.EMAIL_FROM || DEFAULT_FROM, to: [to], subject: mail.subject, html: mail.html, text: mail.text }),
  });
  if (!res.ok) throw new Error(`email service answered ${res.status}`);
  return 'sent';
}

const money = (cents, cur) => `${((Number(cents) || 0) / 100).toFixed(2)} ${String(cur || 'usd').toUpperCase()}`;
/** A refund or a dispute, for the owner to look at. */
async function moneyBack(env, d, type, obj) {
  const refund = type === 'charge.refunded', id = typeof obj.charge === 'string' ? obj.charge : obj.charge?.id;
  const charge = refund ? obj : id ? await stripe(env, 'GET', `/charges/${encodeURIComponent(id)}`, null, { version: '' }).catch(() => ({})) : {};
  const customer = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id || '';
  let email = charge.billing_details?.email || charge.receipt_email || '';
  if (!email && customer) email = (await stripe(env, 'GET', `/customers/${encodeURIComponent(customer)}`, null, { version: '' }).catch(() => ({}))).email || '';
  const [ref, kind, detail] = refund ? [`refund:${obj.id}:${obj.amount_refunded}`, obj.refunded ? 'Full refund' : 'Part refund', `${money(obj.amount_refunded, obj.currency)} of ${money(obj.amount, obj.currency)}`]
    : [`${type}:${obj.id}`, type.endsWith('closed') ? 'Dispute closed' : 'Dispute opened', `${money(obj.amount, obj.currency)} · ${obj.reason || ''} · ${obj.status || ''}`];
  await flag(d, ref, kind, { email, customer, detail });
}

export async function onRequestPost({ request, env }) {
  const payload = await request.text();
  let event;
  try { event = await verifyWebhook(payload, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET); }
  catch (err) { return json({ error: `Webhook rejected: ${err.message}` }, 400); }
  // Directive 22 §1.1: the back office's system check shows when a signed Stripe event last arrived (signature verified).
  try { const d = await db(env); if (d) await d.prepare("INSERT INTO cache (key, at, value) VALUES ('webhook_ok', ?1, ?2) ON CONFLICT(key) DO UPDATE SET at = ?1, value = ?2").bind(Date.now(), String(event.type || '').slice(0, 60)).run(); } catch { /* the check is a nicety */ }

  const obj = event.data?.object ?? {};
  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const email = obj.customer_details?.email ?? obj.customer_email ?? '', paid = obj.payment_status === 'paid' || obj.payment_status === 'no_payment_required';
      // A bank payment can clear days later: nothing is given or sent until it has (the async_payment_succeeded event).
      if (!paid) { console.log('checkout waiting for payment', obj.id); return json({ received: true }); }
      // Directive 23: Monthly is mode 'subscription'; Lifetime is mode 'payment' and gets permanent access (no end date) in RYUU_DB.
      if (obj.mode === 'payment') {
        const got = await grantLifetime(env, obj);
        if (!got && obj.payment_status === 'paid') throw new Error('lifetime not recorded');
        if (got?.fresh) await tellOwner(env, siteOrigin(env, request.url), obj).catch((e) => console.error('owner', e));
        if (got?.other) { console.log('one-time payment, not Lifetime', obj.id); return json({ received: true }); }
        if (got?.monthly) await sendBoth(env, siteOrigin(env, request.url), got.email, got.monthly, obj.id).catch((e) => console.error('both', e));
      }
      const mailed = await sendWelcome(env, siteOrigin(env, request.url), email, obj.id);
      console.log('checkout completed', obj.id, mailed);
    } else if (event.type === 'checkout.session.async_payment_failed') {
      await flag(await db(env), `unpaid:${obj.id}`, 'Bank payment failed', { email: obj.customer_details?.email, customer: typeof obj.customer === 'string' ? obj.customer : '', detail: money(obj.amount_total, obj.currency) });
    } else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created' || event.type === 'charge.dispute.closed') {
      await moneyBack(env, await db(env), event.type, obj);
    } else if (event.type === 'customer.subscription.created' || event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
      console.log('subscription', event.type, obj.id, await onSubscriptionEvent(env, siteOrigin(env, request.url), event));
    }
  } catch (err) {
    // Stripe retries a failed delivery, and the email's idempotency key keeps a retry from sending twice.
    console.error('stripe-webhook', event.type, err);
    return json({ error: 'handler failed' }, 500);
  }
  return json({ received: true });
}
