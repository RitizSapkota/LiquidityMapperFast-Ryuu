// Ryuu Capital (2026-12-08, directive 20 §6): the owner's private trading bot reports here, for the back office's Bot cockpit (/office#bot).
// POST only, signed: the bot sends X-Ryuu-Timestamp (ms) and X-Ryuu-Signature = hex HMAC-SHA256 of `${timestamp}.${body}` with the secret
// BOT_WEBHOOK_SECRET (a Cloudflare Pages secret the owner sets; the same value goes in the bot's RYUU_BOT_SECRET). Without the secret this
// answers 503 and stores nothing. Nothing here places or controls trades: the site only shows what the bot reports, to the owner only.
// Sender: F:\Ryuu Capital\algo\ryuu_algo\telemetry.py. Rows older than 7 days are dropped; at most one row every 5 seconds is kept.
import { db } from '../../_lib/db.js';

const MAX_BYTES = 64 * 1024, SKEW_MS = 5 * 60_000, MIN_GAP_MS = 5_000, KEEP_MS = 7 * 86_400_000;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Same length and every character compared, so the time taken says nothing about how much matched. */
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.BOT_WEBHOOK_SECRET) return json({ error: 'Bot telemetry is not set up: add BOT_WEBHOOK_SECRET in Cloudflare Pages.' }, 503);
  const d = await db(env).catch(() => null);
  if (!d) return json({ error: 'No database bound (RYUU_DB).' }, 503);
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json({ error: 'Too large.' }, 413);
  const ts = Number(request.headers.get('X-Ryuu-Timestamp')), sig = (request.headers.get('X-Ryuu-Signature') || '').toLowerCase();
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > SKEW_MS) return json({ error: 'Stale or missing timestamp.' }, 401);
  if (!same(sig, await sign(env.BOT_WEBHOOK_SECRET, `${ts}.${raw}`))) return json({ error: 'Bad signature.' }, 401);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Not JSON.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Expected a JSON object.' }, 400);
  const now = Date.now();
  const last = await d.prepare('SELECT MAX(at) AS at FROM bot_telemetry').first().catch(() => null);
  if (last?.at && now - last.at < MIN_GAP_MS) return json({ ok: true, kept: false, note: 'Within 5 s of the last report: not stored.' }, 202);
  await d.batch([
    d.prepare('INSERT OR REPLACE INTO bot_telemetry (at, body) VALUES (?, ?)').bind(now, raw),
    d.prepare('DELETE FROM bot_telemetry WHERE at < ?').bind(now - KEEP_MS),
  ]);
  return json({ ok: true, kept: true, at: now });
}

export function onRequest() { return json({ error: 'POST only.' }, 405); }
