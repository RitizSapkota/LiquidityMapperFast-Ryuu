// Ryuu Capital (2026-12-09, directive 22 §8): GET /api/bot/control: the owner's controls for the private bot, as set in the back office's Bot
// cockpit (/office#bot): mode (shadow, live, paused), the strategy sleeves switched on, the gross leverage cap, the daily drawdown rail and the
// time of the last Flatten All & Kill. The bot polls this and acts on it itself; the site places no orders and holds no exchange keys.
// Signed like the telemetry: X-Ryuu-Timestamp (ms) and X-Ryuu-Signature = hex HMAC-SHA256 of `${timestamp}.control` with BOT_WEBHOOK_SECRET.
import { settings } from '../../_lib/db.js';

const SKEW_MS = 5 * 60_000;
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
/** The controls as stored, with safe defaults: a bot that cannot read them stays in shadow mode. */
export function readControl(raw) {
  let o = {}; try { o = JSON.parse(raw || '{}') || {}; } catch { o = {}; }
  const num = (v, lo, hi, d) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : d);
  return {
    mode: ['shadow', 'live', 'paused'].includes(o.mode) ? o.mode : 'shadow',
    sleeves: { hull: o.sleeves?.hull !== false, walls: !!o.sleeves?.walls, cohort: !!o.sleeves?.cohort, maker: !!o.sleeves?.maker },
    leverageCap: num(o.leverageCap, 0, 10, 2.5),
    dailyDdRailPct: num(o.dailyDdRailPct, 0.5, 20, 3),
    killAt: num(o.killAt, 0, 9e15, 0),
    updatedAt: num(o.updatedAt, 0, 9e15, 0),
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.BOT_WEBHOOK_SECRET) return json({ error: 'Bot link is not set up: add BOT_WEBHOOK_SECRET in Cloudflare Pages.' }, 503);
  const ts = Number(request.headers.get('X-Ryuu-Timestamp')), sig = (request.headers.get('X-Ryuu-Signature') || '').toLowerCase();
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > SKEW_MS) return json({ error: 'Stale or missing timestamp.' }, 401);
  if (!same(sig, await sign(env.BOT_WEBHOOK_SECRET, `${ts}.control`))) return json({ error: 'Bad signature.' }, 401);
  const s = await settings(env);
  return json(readControl(s.bot_control));
}
