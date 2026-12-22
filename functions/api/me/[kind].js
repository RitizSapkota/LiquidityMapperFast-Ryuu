// Ryuu Capital (sprint 4): a signed-in member's own saved things, in RYUU_DB (member_data), so they follow the member to any browser.
//   kind = wallets   (§2.2) up to 10 tracked Hyperliquid wallets: key = the address, value = { label }
//   kind = journal   (§2.4) Trade Journal entries (Log Setup snapshots included): key = the entry id, value = the entry (≤ 450 kB, 500 kept)
//   kind = workspace (§3)   the terminal workspace: key = 'main', value = open tabs, theme and candle colours
//   kind = charts           the charts: key = 'main', value = { at, data: { localStorage key: value } } (settings, indicators, drawings, pen)
// GET /api/me/<kind> → { items: [{ key, value, updated }] } (newest first) · PUT { key, value } saves one · DELETE ?key= removes one.
// Members, granted accounts and the owner. A product-review session reads an empty list and cannot save. Never anyone else's rows.
import { json } from '../../_lib/stripe.js';
import { readMember } from '../../_lib/member.js';
import { db } from '../../_lib/db.js';

const KINDS = {
  wallets: { max: 10, size: 400, key: /^0x[0-9a-f]{40}$/ },
  journal: { max: 500, size: 450_000, key: /^[A-Za-z0-9_-]{6,40}$/ },
  // 2026-12-20: the workspace also carries the member's named workspaces (tabs, layout, each chart's settings and indicators).
  workspace: { max: 1, size: 330_000, key: /^main$/ },
  // Ryuu (2026-12-16, owner): the charts' own settings, indicators, drawings and pen strokes (guide/chart-sync.ts).
  charts: { max: 1, size: 450_000, key: /^main$/ },
};

export async function onRequest({ request, env, params }) {
  const kind = KINDS[params.kind];
  if (!kind) return json({ error: 'Unknown kind.' }, 404);
  const m = await readMember(request, env);
  if (!m.ok) return json({ error: 'Sign in as a member.' }, 401);
  const d = await db(env);
  if (!d) return json({ error: 'Storage is not set up yet.' }, 503);
  const url = new URL(request.url);
  if (request.method === 'GET') {
    if (m.review) return json({ items: [], readOnly: true });
    const { results } = await d.prepare('SELECT key, value, updated FROM member_data WHERE who = ? AND kind = ? ORDER BY updated DESC LIMIT ?').bind(m.who, params.kind, kind.max).all();
    return json({ items: results.map((r) => ({ key: r.key, value: safe(r.value), updated: r.updated })) });
  }
  if (m.review) return json({ error: 'Review access is read-only.' }, 403);
  if (request.method === 'DELETE') {
    const key = String(url.searchParams.get('key') || '').toLowerCase().trim();
    const k = params.kind === 'journal' ? String(url.searchParams.get('key') || '') : key;
    const gone = d.prepare('DELETE FROM member_data WHERE who = ? AND kind = ? AND key = ?').bind(m.who, params.kind, k);
    // Noted, so that an older copy under another of the account's ids does not come back (functions/_lib/member.js, copyWork).
    if (!kind.key.test(k)) await gone.run();
    else await d.batch([gone, d.prepare('INSERT INTO work_log (who, what, at) VALUES (?1, ?2, ?3) ON CONFLICT(who, what) DO UPDATE SET at = excluded.at').bind(m.who, `gone:${params.kind}:${k}`, Date.now())]).catch(() => gone.run());
    return json({ ok: true });
  }
  if (request.method !== 'PUT' && request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
  let key = String(body?.key || '').trim();
  if (params.kind === 'wallets') key = key.toLowerCase();
  if (!kind.key.test(key)) return json({ error: 'Bad key.' }, 400);
  const value = JSON.stringify(body?.value ?? {});
  if (value.length > kind.size) return json({ error: 'Too large.' }, 413);
  const exists = await d.prepare('SELECT 1 FROM member_data WHERE who = ? AND kind = ? AND key = ?').bind(m.who, params.kind, key).first();
  if (!exists) {
    const n = (await d.prepare('SELECT COUNT(*) n FROM member_data WHERE who = ? AND kind = ?').bind(m.who, params.kind).first())?.n || 0;
    if (n >= kind.max) {
      // The journal keeps the newest 500 (the oldest goes); wallets stop at 10 (the member chooses which to drop).
      if (params.kind !== 'journal') return json({ error: `You can track up to ${kind.max} wallets. Remove one first.` }, 409);
      await d.prepare('DELETE FROM member_data WHERE who = ? AND kind = ? AND key = (SELECT key FROM member_data WHERE who = ? AND kind = ? ORDER BY updated ASC LIMIT 1)')
        .bind(m.who, params.kind, m.who, params.kind).run();
    }
  }
  const now = Date.now();
  await d.prepare('INSERT INTO member_data (who, kind, key, value, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT (who, kind, key) DO UPDATE SET value = excluded.value, updated = excluded.updated')
    .bind(m.who, params.kind, key, value, now).run();
  return json({ ok: true, key, updated: now });
}

function safe(v) { try { return JSON.parse(v); } catch { return null; } }
