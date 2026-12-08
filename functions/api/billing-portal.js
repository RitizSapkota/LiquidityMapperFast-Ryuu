// POST /api/billing-portal → { url }: Stripe's customer portal (change card, invoices, cancel) for the signed-in member. Directive 16 §2.1:
// the member area's one-step Manage / Cancel Subscription button opens it. Cancelling there sends the confirmation email (stripe-webhook.js).
import { siteOrigin } from '../_lib/site.js';
import { json, stripe } from '../_lib/stripe.js';
import { readMember } from '../_lib/member.js';

export async function onRequestPost({ request, env }) {
  const member = await readMember(request, env);
  if (!member.ok) return json({ error: 'Sign in first.' }, 401);
  if (member.owner) return json({ error: 'You are signed in as the owner: there is no subscription to manage.' }, 400);
  // Directive 16: a product-review session is read-only, and free access has no subscription behind it.
  if (member.review) return json({ error: 'This is a read-only review session: billing is not available.' }, 403);
  if (member.granted || String(member.customer || '').startsWith('user:')) return json({ error: 'You have free access: there is no subscription to manage or cancel.' }, 400);
  try {
    const portal = await stripe(env, 'POST', '/billing_portal/sessions', { customer: member.customer, return_url: `${siteOrigin(env, request.url)}/members#account` }, { version: '' });
    return json({ url: portal.url });
  } catch (err) {
    console.error('billing-portal', err);
    return json({ error: 'The billing page could not be opened. Please contact support.' }, 502);
  }
}
