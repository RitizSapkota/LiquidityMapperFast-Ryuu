// POST /api/billing-portal → { url }: Stripe's customer portal (change card, invoices, cancel) for the signed-in member. Directive 16 §2.1:
// the member area's one-step Manage / Cancel Subscription button opens it. Cancelling there sends the confirmation email (stripe-webhook.js).
import { siteOrigin } from '../_lib/site.js';
import { json, stripe } from '../_lib/stripe.js';
import { memberPlan, readMember } from '../_lib/member.js';

export async function onRequestPost({ request, env }) {
  const member = await readMember(request, env);
  if (!member.ok) return json({ error: 'Sign in first.' }, 401);
  if (member.owner) return json({ error: 'You are signed in as the owner: there is no subscription to manage.' }, 400);
  // Directive 16: a product-review session is read-only, and free access has no subscription behind it.
  if (member.review) return json({ error: 'This is a read-only review session: billing is not available.' }, 403);
  try {
    // 2026-12-21: Lifetime and free access can have a monthly plan still running beside them; whoever has one can open billing to cancel it.
    const customer = member.granted ? (await memberPlan(env, member))?.customer : member.customer;
    if (!customer) return json(member.emailOk ? { error: 'There is no subscription on your account: nothing renews and there is nothing to cancel.' }
      : { error: 'We found no subscription on this account. If you also had a monthly plan, confirm your email first: ask for a sign-in link and open it.', code: 'confirm' }, 400);
    const portal = await stripe(env, 'POST', '/billing_portal/sessions', { customer, return_url: `${siteOrigin(env, request.url)}/members#account` }, { version: '' });
    return json({ url: portal.url });
  } catch (err) {
    console.error('billing-portal', err);
    return json({ error: 'The billing page could not be opened. Please contact support.' }, 502);
  }
}
