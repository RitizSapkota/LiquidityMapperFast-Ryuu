// Ryuu Capital (2026-12-20): the Algo desk's report for the back office's Algo tab (/office#algo), owner only.
// Sender: F:\Ryuu Capital\quant-bot\qb\algo_report.py, every 60 s: the paper bots' status, equity, trades, the research log and the
// indicator scoreboard. Signed like the Bot tab (functions/api/bot/telemetry.js): X-Ryuu-Timestamp (ms) and X-Ryuu-Signature = hex
// HMAC-SHA256 of `${timestamp}.${body}` with BOT_WEBHOOK_SECRET (the computer sets the same text as RYUU_BOT_SECRET). Only the latest
// report is kept, plus one equity point an hour for 90 days. Display only: nothing here places orders or controls the bots.
import { db } from '../../_lib/db.js';

const MAX_BYTES = 400 * 1024, SKEW_MS = 5 * 60_000;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.BOT_WEBHOOK_SECRET) return json({ error: 'Not set up: add BOT_WEBHOOK_SECRET in Cloudflare Pages.' }, 503);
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
  const now = Date.now(), hour = Math.floor(now / 3_600_000) * 3_600_000;
  const eq = Number(body?.v2?.equity);
  await d.batch([
    d.prepare("INSERT OR REPLACE INTO cache (key, at, value) VALUES ('algo_report', ?, ?)").bind(now, raw),
    ...(Number.isFinite(eq) ? [d.prepare('INSERT OR REPLACE INTO algo_hist (at, v2, r050, r100) VALUES (?, ?, ?, ?)').bind(hour, eq,
      Number(body?.brk?.accounts?.r050?.eq) || null, Number(body?.brk?.accounts?.r100?.eq) || null)] : []),
    d.prepare('DELETE FROM algo_hist WHERE at < ?').bind(now - 90 * 86_400_000),
  ]);
  return json({ ok: true, at: now });
}

export function onRequest() { return json({ error: 'POST only.' }, 405); }
