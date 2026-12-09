// GET /api/activate?session_id={CHECKOUT_SESSION_ID}: where the Stripe Payment Link sends a buyer after paying (set in the Payment Link's
// "After payment" setting) and where /api/checkout's Checkout Sessions return (directive 23). Monthly: confirms the payment and the subscription with Stripe, gives the browser its member cookie, then the welcome page.
// Lifetime (a one-time payment): records permanent access in RYUU_DB (grantLifetime) and signs the buyer in to that account.
import { memberCookie, subscriptionOfSession, grantLifetime, grantCookie } from '../_lib/member.js';
import { stripe } from '../_lib/stripe.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), sid = url.searchParams.get('session_id') || '';
  const fail = (why) => Response.redirect(`${url.origin}/signin?error=${why}`, 302);
  if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) return fail('link');
  if (!env.STRIPE_SECRET_KEY) return fail('setup');
  try {
    // Directive 23: a Lifetime purchase (one-time payment) signs the buyer in to their permanent account.
    const session = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(sid)}`, null, { version: '' });
    if (session.mode === 'payment') {
      const id = await grantLifetime(env, session);
      if (!id) return fail('unpaid');
      return new Response(null, { status: 302, headers: { Location: `${url.origin}/welcome?status=succeeded&plan=lifetime`, 'Set-Cookie': await grantCookie(env, id), 'Cache-Control': 'no-store' } });
    }
    const m = await subscriptionOfSession(env, sid);
    if (!m) return fail('unpaid');
    return new Response(null, { status: 302, headers: { Location: `${url.origin}/welcome?status=succeeded`, 'Set-Cookie': await memberCookie(env, m.customer, m.subscription), 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('activate', err);
    return fail('stripe');
  }
}
