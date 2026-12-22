// Ryuu Capital (2026-12-06): usage pings for the back office's engagement figures. The terminal sends one when it opens and then every ten
// minutes while it is on screen; the member area and the Academy send one per page view. POST /api/ping
//   { id, page: 'terminal' | 'members' | 'academy' | 'chart', device: 'desktop' | 'phone' | 'tablet', coin?, panels?: [...], lesson?, done? }
// Who: the signed-in account (owner, user:N or the Stripe customer); a visitor who is not signed in counts by a random id their browser made
// (no IP, no cookie of ours). Written: one row per person per day (pings, last seen, device), and per-day counts of the market, panels, page
// and lesson. Answers 204 whatever happens: usage counting never gets in anyone's way.
import { readMember } from '../_lib/member.js';
import { db } from '../_lib/db.js';

const WORD = /^[A-Za-z0-9_.:-]{1,32}$/;
const PAGES = new Set(['terminal', 'members', 'academy', 'chart', 'account']);
const DEVICES = new Set(['desktop', 'phone', 'tablet']);
const none = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

// 2026-12-21: at most 30 pings a minute from one connection (a few open screens send well under that); the rest are not counted.
async function tooMany(request) {
  const ip = request.headers.get('CF-Connecting-IP'); if (!ip) return false;
  const key = new Request(`https://ryuu-ping.internal/${encodeURIComponent(ip)}/${Math.floor(Date.now() / 60_000)}`);
  const n = Number(await (await caches.default.match(key).catch(() => null))?.text()) || 0;
  if (n < 30) await caches.default.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=60' } })).catch(() => {});
  return n >= 30;
}

export async function onRequestPost({ request, env }) {
  try {
    if (await tooMany(request)) return none();
    const d = await db(env).catch(() => null);
    if (!d) return none();
    const b = await request.json().catch(() => ({}));
    const m = await readMember(request, env);
    const anon = typeof b.id === 'string' && /^[a-z0-9]{8,32}$/.test(b.id) ? `v:${b.id}` : '';
    const who = m.ok ? m.who || m.customer || '' : anon;
    if (!who) return none();
    const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
    const device = DEVICES.has(b.device) ? b.device : null, page = PAGES.has(b.page) ? b.page : 'terminal';
    const counts = [['page', page]];
    if (typeof b.coin === 'string' && (m.ok ? WORD : /^[A-Za-z0-9]{2,12}$/).test(b.coin)) counts.push(['coin', b.coin.toUpperCase()]);
    if (Array.isArray(b.panels)) for (const p of b.panels.slice(0, 16)) if (typeof p === 'string' && WORD.test(p)) counts.push(['panel', p]);
    // Directive 22 §2.3: the heatmap's continuity on this screen over the last minute (src/app/heatmap/stitch.ts).
    if (b.heat === 'gap' || b.heat === 'stitched' || b.heat === 'continuous') counts.push(['heat', b.heat]);
    if (typeof b.lesson === 'string' && /^[a-z]{2,20}$/.test(b.lesson)) counts.push([b.done ? 'done' : 'lesson', b.lesson]);
    await d.batch([
      d.prepare(`INSERT INTO pings (day, who, n, last, device, member) VALUES (?, ?, 1, ?, ?, ?)
        ON CONFLICT(day, who) DO UPDATE SET n = n + 1, last = excluded.last, device = COALESCE(excluded.device, device)`).bind(day, who, now, device, m.ok ? 1 : 0),
      ...counts.map(([kind, key]) => d.prepare('INSERT INTO tally (day, kind, key, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, kind, key) DO UPDATE SET n = n + 1').bind(day, kind, key)),
    ]);
  } catch (e) { console.error('ping', e); }
  return none();
}
