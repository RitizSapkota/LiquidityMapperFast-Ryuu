// GET /api/activate?session_id={CHECKOUT_SESSION_ID}: where the Stripe Payment Link sends a buyer after paying (set in the Payment Link's
// "After payment" setting) and where /api/checkout's Checkout Sessions return (directive 23). Monthly: confirms the payment and the subscription with Stripe, gives the browser its member cookie, then the welcome page.
// Lifetime (a one-time payment): records permanent access in RYUU_DB (grantLifetime) and signs the buyer in to that account.
// 2026-12-21: the email on a payment is what the buyer typed, so it opens an account only when this purchase made it or this browser is already
// signed in to it. Otherwise the access is added and a sign-in link goes to that email. The return link signs in once, within a day.
// 'done': used or expired, and the access it bought is on. 'old': the link is no use now, because that access is off.
import { grantCookie, grantLifetime, memberCookie, readMember, subscriptionOfSession, useCheckout } from '../_lib/member.js';
import { stripe } from '../_lib/stripe.js';
import { db, normEmail } from '../_lib/db.js';
import { emailLink, mayEmail } from './signin.js';
import { sendBoth, tellOwner } from '../_lib/lifecycle.js';
import { siteOrigin } from '../_lib/site.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), sid = url.searchParams.get('session_id') || '';
  const fail = (why) => Response.redirect(`${url.origin}/signin?error=${why}`, 302);
  const go = (to, cookie) => new Response(null, { status: 302, headers: { Location: `${url.origin}${to}`, 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } });
  if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) return fail('link');
  if (!env.STRIPE_SECRET_KEY) return fail('setup');
  try {
    const session = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(sid)}`, null, { version: '' }), me = await readMember(request, env);
    // Directive 23: a Lifetime purchase (one-time payment) gives the account permanent access.
    if (session.mode === 'payment') {
      const got = await grantLifetime(env, session);
      if (!got) return fail('unpaid');
      if (got.fresh) await tellOwner(env, siteOrigin(env, request.url), session).catch((e) => console.error('owner', e));
      if (got.other) return fail('other');   // paid for something else: the owner sees it in the Back Office
      if (!got.on) return fail('old');   // the owner ended or paused it since
      if (got.monthly) await sendBoth(env, siteOrigin(env, request.url), got.email, got.monthly, session.id).catch((e) => console.error('both', e));
      const first = await useCheckout(env, session), mine = me.ok && me.user === got.id;
      if (!mine && !(first && got.made)) {
        const d = await db(env);
        if (first && env.RESEND_API_KEY && await mayEmail(env, d, request, got.email)) await emailLink(env, d, got.email, false, request.url).catch((e) => console.error('activate link', e));
        return fail(first ? 'confirm' : 'done');
      }
      return go('/welcome?status=succeeded&plan=lifetime', await grantCookie(env, got.id));
    }
    const m = await subscriptionOfSession(env, sid);
    if (!m) return fail('unpaid');
    if (!(await useCheckout(env, session))) {
      const d = await db(env).catch(() => null), off = d && await d.prepare('SELECT 1 x FROM users WHERE (customer = ? OR email = ?) AND paused = 1').bind(m.customer, normEmail(m.email)).first();
      return fail(off ? 'old' : 'done');
    }
    return go('/welcome?status=succeeded', await memberCookie(env, m.customer, m.subscription, 0, me.ok && me.user && me.email === normEmail(m.email) ? me.user : 0));
  } catch (err) {
    console.error('activate', err);
    return fail('stripe');
  }
}
