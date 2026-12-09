// POST /api/stripe-webhook: Stripe's events, signature checked.
// - checkout.session.completed: record the member (customer_id, subscription_id) and send the Ryuu welcome email once per session.
//   Lifetime (mode 'payment', directive 23): permanent access in RYUU_DB (users.access = 'lifetime', no end date).
// - customer.subscription.created / updated / deleted: keep the member's status current, record the start date in RYUU_DB (subs), and send
//   the UK subscription emails (directive 16 §2.1, functions/_lib/lifecycle.js): the cancellation confirmation with the date access ends,
//   and the end-of-contract notice. In Stripe → Webhooks, this endpoint must listen to these three events and checkout.session.completed.
// Needs: STRIPE_WEBHOOK_SECRET (Stripe Dashboard → Developers → Webhooks → this endpoint → Signing secret), STRIPE_SECRET_KEY.
// Optional: a KV namespace bound as MEMBERS (where members are kept), RESEND_API_KEY + EMAIL_FROM (+ SUPPORT_EMAIL, DISCORD_URL) for the email.
import { DEFAULT_FROM, siteOrigin } from '../_lib/site.js';
import { json, verifyWebhook } from '../_lib/stripe.js';
import { db } from '../_lib/db.js';
import { renderWelcome } from '../../services/welcome-email/email.mjs';
import { onSubscriptionEvent } from '../_lib/lifecycle.js';
import { grantLifetime } from '../_lib/member.js';

async function saveMember(env, customerId, patch) {
  if (!env.MEMBERS || !customerId) return;
  const key = `customer:${customerId}`;
  const before = JSON.parse((await env.MEMBERS.get(key)) ?? '{}');
  await env.MEMBERS.put(key, JSON.stringify({ ...before, ...patch, customer_id: customerId, updated_at: new Date().toISOString() }));
  if (patch.email) await env.MEMBERS.put(`email:${patch.email.toLowerCase()}`, customerId);
}

async function sendWelcome(env, origin, to, sessionId) {
  if (!env.RESEND_API_KEY || !to) return 'skipped';
  const site = (env.SITE_URL || origin).replace(/\/+$/, '');
  const mail = renderWelcome({
    siteUrl: `${site}/`, logoUrl: `${site}/assets/logo-email.png`, discordUrl: env.DISCORD_URL || `${site}/discord.html`,
    terminalUrl: `${site}/members.html#terminal`, academyUrl: `${site}/academy.html`, supportEmail: env.SUPPORT_EMAIL || 'support@ryuucapital.example',
  });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `welcome-${sessionId}` },
    body: JSON.stringify({ from: env.EMAIL_FROM || DEFAULT_FROM, to: [to], subject: mail.subject, html: mail.html, text: mail.text }),
  });
  if (!res.ok) throw new Error(`email service answered ${res.status}`);
  return 'sent';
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
    if (event.type === 'checkout.session.completed') {
      const email = obj.customer_details?.email ?? obj.customer_email ?? '';
      // Directive 23: Monthly is mode 'subscription'; Lifetime is mode 'payment' and gets permanent access (no end date) in RYUU_DB.
      if (obj.mode === 'payment') { const id = await grantLifetime(env, obj); console.log('lifetime', obj.id, id); if (!id && obj.payment_status === 'paid') throw new Error('lifetime not recorded'); }
      await saveMember(env, obj.customer, { email, subscription_id: obj.subscription, status: 'active', checkout_session_id: obj.id, plan: obj.mode === 'payment' ? 'lifetime' : 'monthly' });
      const mailed = await sendWelcome(env, siteOrigin(env, request.url), email, obj.id);
      console.log('checkout completed', obj.id, obj.customer, mailed);
    } else if (event.type === 'customer.subscription.created' || event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
      await saveMember(env, obj.customer, { subscription_id: obj.id, status: event.type.endsWith('deleted') ? 'canceled' : obj.status, current_period_end: obj.current_period_end ?? null });
      console.log('subscription', event.type, obj.id, await onSubscriptionEvent(env, siteOrigin(env, request.url), event));
    }
  } catch (err) {
    // Stripe retries a failed delivery, and the email's idempotency key keeps a retry from sending twice.
    console.error('stripe-webhook', event.type, err);
    return json({ error: 'handler failed' }, 500);
  }
  return json({ received: true });
}
