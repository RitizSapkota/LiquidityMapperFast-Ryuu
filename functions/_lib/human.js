// Ryuu Capital (2026-12-10): the "I am human" check (Cloudflare Turnstile) on sign-in, password sign-in and checkout. On only when the back
// office switches it on (Site tab, Sign-in security), its site key is saved there and the TURNSTILE_SECRET secret is set in Cloudflare.
// A wrong secret (Cloudflare answers invalid-input-secret) lets people through and logs it, so a typo can never lock the site, the owner included.
import { settings } from './db.js';

const VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const HUMAN_ERROR = 'Please tick the "I am human" check, then try again.';

/** Whether the check is on (and so whether `humanOk` asks Cloudflare). */
export async function humanOn(env) {
  const s = await settings(env);
  return s.turnstile_on === 'on' && !!s.turnstile_site_key && !!env.TURNSTILE_SECRET;
}

/** True when the check is off, passed, or misconfigured on our side; false when Cloudflare says the token is missing, used or not human. */
export async function humanOk(env, request, token) {
  if (!(await humanOn(env))) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET); form.append('response', token);
    const ip = request.headers.get('CF-Connecting-IP'); if (ip) form.append('remoteip', ip);
    const r = await fetch(VERIFY, { method: 'POST', body: form });
    const j = await r.json();
    if (j.success) return true;
    const codes = j['error-codes'] || [];
    if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) { console.error('turnstile: the secret is wrong; letting people through', codes); return true; }
    return false;
  } catch (e) {
    // Cloudflare's check itself unreachable: let people through rather than lock everyone out.
    console.error('turnstile', e);
    return true;
  }
}
