// POST /api/owner { passcode }: the owner's own way in, without a subscription. The passcode lives only in Cloudflare (OWNER_PASSCODE secret);
// no passcode set means this door is shut. Wrong guesses are slowed down.
import { json } from '../_lib/stripe.js';
import { ownerCookie } from '../_lib/member.js';

async function digest(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
async function same(a, b) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function onRequestPost({ request, env }) {
  let passcode = '';
  try { passcode = String((await request.json()).passcode || ''); } catch { /* empty */ }
  if (!env.OWNER_PASSCODE || env.OWNER_PASSCODE.length < 12) return json({ error: 'Owner access is not set up.' }, 503);
  if (!passcode || !(await same(passcode, env.OWNER_PASSCODE))) {
    await new Promise((r) => setTimeout(r, 1500));
    return json({ error: 'That passcode is not right.' }, 401);
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': await ownerCookie(env) } });
}
