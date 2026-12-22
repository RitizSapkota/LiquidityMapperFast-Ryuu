// GET /api/signout: ends this sign-in, here and in any copy of its cookie, and forgets it in this browser.
// POST /api/signout { everywhere: true }: ends every sign-in of this person, this one included.
import { json } from '../_lib/stripe.js';
import { clearCookie, endAll, endSession, readMember } from '../_lib/member.js';

export async function onRequestGet({ request, env }) {
  // Whatever happens, this browser is signed out.
  await endSession(request, env).catch((e) => console.error('signout', e));
  return new Response(null, { status: 302, headers: { Location: `${new URL(request.url).origin}/`, 'Set-Cookie': clearCookie, 'Cache-Control': 'no-store' } });
}

export async function onRequestPost({ request, env }) {
  let everywhere = false;
  try { everywhere = (await request.json())?.everywhere === true; } catch { /* empty */ }
  if (!everywhere) return json({ error: 'Nothing to do.' }, 400);
  try {
    const m = await readMember(request, env);
    if (!m.ok) return json({ error: 'Sign in first.' }, 401);
    if (m.review) return json({ error: 'This is a read-only review session.' }, 403);
    if (!(await endAll(env, m)) || !(await endSession(request, env))) return json({ error: 'Could not sign out your other devices just now. Please try again in a minute.' }, 503);
    const res = json({ ok: true, message: 'Signed out on every device.' });
    res.headers.append('Set-Cookie', clearCookie);
    return res;
  } catch (e) {
    console.error('signout everywhere', e);
    return json({ error: 'Could not sign out your other devices just now. Please try again in a minute.' }, 503);
  }
}
