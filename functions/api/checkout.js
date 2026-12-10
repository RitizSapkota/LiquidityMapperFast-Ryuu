// Directive 23 (2026-12-09): POST /api/checkout { plan: 'month' | 'life', name, agree: true } from the join page's Pay button.
// With the plan's Stripe Price ID set (Back Office > Site > Membership price) this makes a Stripe Checkout Session: Monthly as a
// subscription, Lifetime as a one-time payment. The buyer's name and their ticked waiver (immediate access, 14-day cooling-off right
// waived) go into the session's metadata, and Stripe sends them back to /api/activate. Without a Price ID it answers with the plan's
// Payment Link, so the join page works either way. Answers { url } to open, or { error }.
import { json, stripe, PLANS, lifeOffered } from '../_lib/stripe.js';
import { settings } from '../_lib/db.js';
import { siteOrigin } from '../_lib/site.js';
import { HUMAN_ERROR, humanOk } from '../_lib/human.js';

const WAIVER = {
  month: 'Agreed to the auto-renewing monthly subscription, requested immediate access and waived the 14-day cooling-off refund right.',
  life: 'Agreed to the one-time Lifetime purchase, requested immediate access and waived the 14-day cooling-off refund right.',
};

export async function onRequestPost({ request, env }) {
  let b = {};
  try { b = await request.json(); } catch { /* empty */ }
  const plan = b.plan === 'life' ? 'life' : b.plan === 'month' ? 'month' : '';
  const name = String(b.name ?? '').replace(/[<>"]/g, '').trim().slice(0, 32);
  if (!plan) return json({ error: 'Choose Monthly or Lifetime.' }, 400);
  if (!(await humanOk(env, request, b.human))) return json({ error: HUMAN_ERROR }, 400);
  if (name.length < 2) return json({ error: 'Please enter a name to continue.' }, 400);
  if (b.agree !== true) return json({ error: 'Please tick the box to confirm the terms before paying.' }, 400);
  const s = await settings(env), p = PLANS[plan];
  if (plan === 'life' && !lifeOffered(s)) return json({ error: 'Lifetime membership is not available right now.' }, 400);
  if (!s[p.id]) return s[p.link] ? json({ url: s[p.link] }) : json({ error: 'Checkout is being set up. Please try again shortly.' }, 503);
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'Checkout is being set up. Please try again shortly.' }, 503);
  const origin = siteOrigin(env, request.url), meta = { plan, display_name: name, waiver: 'accepted', waiver_at: new Date().toISOString(), waiver_text: WAIVER[plan] };
  const params = {
    mode: plan === 'month' ? 'subscription' : 'payment',
    line_items: { 0: { price: s[p.id], quantity: 1 } },
    success_url: `${origin}/api/activate?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/join${plan === 'life' ? '?plan=life' : ''}`,
    metadata: meta,
    ...(plan === 'month' ? { subscription_data: { metadata: meta } } : { customer_creation: 'always', payment_intent_data: { metadata: meta } }),
  };
  try {
    const session = await stripe(env, 'POST', '/checkout/sessions', params, { version: '' });
    return json({ url: session.url });
  } catch (err) {
    console.error('checkout', err);
    return json({ error: 'Stripe could not open checkout. Please try again in a moment.' }, 502);
  }
}
