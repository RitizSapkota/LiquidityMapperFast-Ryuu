// Ryuu Capital (2026-12-09, directive 21 §5.2): Smart Money & Cohorts read on the server, so members' browsers stop polling hundreds of
// Hyperliquid accounts each (that is what hit Hyperliquid's per-IP limit and left "0 accounts read" spinning).
// The ryuu-cohort-cron Worker (services/cohort-cron) calls POST /api/cron/cohorts every minute. Each run reads the next 40 accounts of the
// wallet groups (data/cohorts.json, built from Hyperliquid's public leaderboard) and the open stops and take-profits of the next 2 of the
// 48 most active accounts, and stores them in RYUU_DB. That keeps a run under the free plan's 50 outside requests and under 100 of
// Hyperliquid's 1,200 request weight a minute. GET /api/cohorts (members only) serves everything stored as one snapshot, cached 30 s.
// Free Hyperliquid public data only; no HyperTracker or other paid key.
import { db } from './db.js';

const INFO = 'https://api.hyperliquid.xyz/info';
export const POS_PER_RUN = 40, ORD_PER_RUN = 2, ORD_ACTIVE = 48, STALE_MS = 2 * 3600_000;

async function info(body) {
  const r = await fetch(INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Hyperliquid answered ${r.status}`);
  return r.json();
}
// Only the fields the pages use, as short arrays: [coin, size (signed), position value, liquidation price, entry price, unrealised PnL,
// leverage]. The last three (2026-12-15, wallet bubbles) place each position at its entry on the chart; readers of the first four are unchanged.
const num = (x) => (x == null || x === '' ? null : Number(x));
const packPos = (l) => (l ?? []).map(({ position: p }) => [p.coin, Number(p.szi) || 0, Number(p.positionValue) || 0, num(p.liquidationPx), num(p.entryPx), num(p.unrealizedPnl), num(p.leverage?.value)]);
// Trigger orders only: [coin, order type, trigger price, size].
const packOrd = (l) => (l ?? []).filter((o) => o.isTrigger).map((o) => [o.coin, o.orderType, Number(o.triggerPx) || 0, Number(o.sz || o.origSz) || 0]);

async function wallets(env, origin) {
  const res = env.ASSETS ? await env.ASSETS.fetch(new Request(`${origin}/data/cohorts.json`)) : await fetch(`${origin}/data/cohorts.json`);
  if (!res.ok) throw new Error(`cohorts.json ${res.status}`);
  const d = await res.json();
  return [...new Set(d.groups.flatMap((g) => g.pos))].map((i) => `0x${d.wallets[i]}`);
}
const meta = async (d, k) => Number((await d.prepare('SELECT v FROM cohort_meta WHERE k = ?').bind(k).first())?.v ?? 0);

/** One run: the next slice of accounts, written in one batch. Returns counts only. */
export async function cohortRun(env, origin) {
  const d = await db(env); if (!d) throw new Error('RYUU_DB is not connected');
  const all = await wallets(env, origin);
  const now = Date.now();
  let cur = (await meta(d, 'pos_cursor')) % Math.max(1, all.length);
  const slice = all.slice(cur, cur + POS_PER_RUN); if (slice.length < POS_PER_RUN) slice.push(...all.slice(0, POS_PER_RUN - slice.length));
  cur = (cur + POS_PER_RUN) % Math.max(1, all.length);
  const pos = await Promise.all(slice.map((a) => info({ type: 'clearinghouseState', user: a }).then((s) => [a, packPos(s.assetPositions)]).catch(() => null)));
  // Orders: the most active accounts by open position value, 2 a run.
  const rows = (await d.prepare('SELECT a, body FROM cohort_pos WHERE at > ?').bind(now - STALE_MS).all()).results ?? [];
  const size = (b) => { try { return JSON.parse(b).reduce((t, p) => t + Math.abs(p[2]), 0); } catch { return 0; } };
  const active = rows.map((r) => [r.a, size(r.body)]).filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, ORD_ACTIVE).map((x) => x[0]);
  let oc = (await meta(d, 'ord_cursor')) % Math.max(1, active.length);
  const oslice = active.slice(oc, oc + ORD_PER_RUN); oc = (oc + ORD_PER_RUN) % Math.max(1, active.length);
  const ord = await Promise.all(oslice.map((a) => info({ type: 'frontendOpenOrders', user: a }).then((o) => [a, packOrd(o)]).catch(() => null)));
  const ok = pos.filter(Boolean), ook = ord.filter(Boolean);
  const put = (k, v) => d.prepare('INSERT INTO cohort_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v));
  await d.batch([
    ...ok.map(([a, b]) => d.prepare('INSERT INTO cohort_pos (a, at, body) VALUES (?, ?, ?) ON CONFLICT(a) DO UPDATE SET at = excluded.at, body = excluded.body').bind(a, now, JSON.stringify(b))),
    ...ook.map(([a, b]) => d.prepare('INSERT INTO cohort_ord (a, at, body) VALUES (?, ?, ?) ON CONFLICT(a) DO UPDATE SET at = excluded.at, body = excluded.body').bind(a, now, JSON.stringify(b))),
    put('pos_cursor', cur), put('ord_cursor', oc), put('last_run', now), put('last_ok', ok.length), put('total', all.length),
    d.prepare('DELETE FROM cohort_pos WHERE at < ?').bind(now - 6 * 3600_000),
    d.prepare('DELETE FROM cohort_ord WHERE at < ?').bind(now - 6 * 3600_000),
  ]);
  return { read: ok.length, failed: slice.length - ok.length, orders: ook.length, total: all.length };
}

/** Everything stored, as one snapshot: positions and trigger orders by address, with how fresh they are; `times` adds when each account's
 *  positions were read (the levels file's `asOf`). */
export async function cohortSnapshot(env, { times = false } = {}) {
  const d = await db(env); if (!d) return null;
  const now = Date.now();
  const [p, o, m] = await Promise.all([
    d.prepare('SELECT a, at, body FROM cohort_pos WHERE at > ?').bind(now - STALE_MS).all(),
    d.prepare('SELECT a, at, body FROM cohort_ord WHERE at > ?').bind(now - STALE_MS * 2).all(),
    d.prepare('SELECT k, v FROM cohort_meta').all(),
  ]);
  const kv = Object.fromEntries((m.results ?? []).map((r) => [r.k, Number(r.v)]));
  const pos = {}, ord = {}, posTimes = {}; let posAt = 0, ordAt = 0;
  for (const r of p.results ?? []) { try { pos[r.a] = JSON.parse(r.body); posTimes[r.a] = r.at; posAt = Math.max(posAt, r.at); } catch { /* skip */ } }
  for (const r of o.results ?? []) { try { ord[r.a] = JSON.parse(r.body); ordAt = Math.max(ordAt, r.at); } catch { /* skip */ } }
  return { at: now, lastRun: kv.last_run || 0, read: Object.keys(pos).length, total: kv.total || 0, positionsAt: posAt, ordersAt: ordAt, pos, ord, ...(times ? { posTimes } : {}) };
}
