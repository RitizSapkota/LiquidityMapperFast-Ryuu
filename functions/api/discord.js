// Ryuu Capital (2026-12-08): GET /api/discord: the members' Discord invite, set in the back office (Site tab, Members' Discord).
// Signed-in members and the owner only; a review link (read-only, an outside reviewer) is refused, and signed-out visitors get 401.
import { readMember } from '../_lib/member.js';
import { settings } from '../_lib/db.js';

const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });

export async function onRequestGet({ request, env }) {
  const m = await readMember(request, env);
  if (!m.ok) return out({ error: 'Sign in first.' }, 401);
  if (m.review) return out({ error: 'Review links cannot join the members\' Discord.' }, 403);
  const url = (await settings(env)).discord_invite || '';
  return out({ url });
}
