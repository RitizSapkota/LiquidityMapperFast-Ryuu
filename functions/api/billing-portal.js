// POST /api/billing-portal → { url }: Stripe's customer portal (change card, invoices, cancel) for the signed-in member.
import { siteOrigin } from '../_lib/site.js';
import { json, stripe } from '../_lib/stripe.js';
import { readMember } from '../_lib/member.js';

export async function onRequestPost({ request, env }) {
  const member = await readMember(request, env);
  if (!member.ok) return json({ error: 'Sign in first.' }, 401);
  if (member.owner) return json({ error: 'You are signed in as the owner: there is no subscription to manage.' }, 400);
  try {
    const portal = await stripe(env, 'POST', '/billing_portal/sessions', { customer: member.customer, return_url: `${siteOrigin(env, request.url)}/members#account` }, { version: '' });
    return json({ url: portal.url });
  } catch (err) {
    console.error('billing-portal', err);
    return json({ error: 'The billing page could not be opened. Please contact support.' }, 502);
  }
}
