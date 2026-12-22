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
// 2026-12-21: a run writes 4 rows, not 47: the wallets it read share one row (cohort_pack, 40 to a slot, { address: [read at, positions] })
// and its counters another (cohort_meta 'state'). cohort_pos and the older counters are only read, until they are 2 hours old.
async function state(d) {
  const kv = Object.fromEntries(((await d.prepare('SELECT k, v FROM cohort_meta').all()).results ?? []).map((r) => [r.k, r.v]));
  try { if (kv.state) return JSON.parse(kv.state); } catch { /* the older counters */ }
  return Object.fromEntries(Object.entries(kv).map(([k, v]) => [k, Number(v) || 0]));
}
/** Every wallet's latest read inside STALE_MS: Map address -> [at, positions]. */
async function positions(d, now) {
  const [old, packs] = await d.batch([d.prepare('SELECT a, at, body FROM cohort_pos WHERE at > ?').bind(now - STALE_MS), d.prepare('SELECT body FROM cohort_pack WHERE at > ?').bind(now - STALE_MS)]);
  const out = new Map(), add = (a, at, pos) => { if (at > now - STALE_MS && !(out.get(a)?.[0] >= at)) out.set(a, [at, pos]); };
  for (const r of old.results ?? []) { try { add(r.a, r.at, JSON.parse(r.body)); } catch { /* skip */ } }
  for (const r of packs.results ?? []) { try { for (const [a, [at, pos]] of Object.entries(JSON.parse(r.body))) add(a, at, pos); } catch { /* skip */ } }
  return out;
}

/** One run: the next slice of accounts, written in one batch. Returns counts only. */
export async function cohortRun(env, origin) {
  const d = await db(env); if (!d) throw new Error('RYUU_DB is not connected');
  const all = await wallets(env, origin);
  const now = Date.now();
  const st = await state(d);
  let cur = Math.floor((st.pos_cursor || 0) / POS_PER_RUN) * POS_PER_RUN; if (cur >= all.length) cur = 0;
  const slot = cur / POS_PER_RUN, slice = all.slice(cur, cur + POS_PER_RUN);
  cur = cur + POS_PER_RUN >= all.length ? 0 : cur + POS_PER_RUN;
  const pos = await Promise.all(slice.map((a) => info({ type: 'clearinghouseState', user: a }).then((s) => [a, packPos(s.assetPositions)]).catch(() => null)));
  // Orders: the most active accounts by open position value, 2 a run.
  const held = await positions(d, now), size = (l) => l.reduce((t, p) => t + Math.abs(p[2]), 0);
  const active = [...held].map(([a, [, l]]) => [a, size(l)]).filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, ORD_ACTIVE).map((x) => x[0]);
  let oc = (st.ord_cursor || 0) % Math.max(1, active.length);
  const oslice = active.slice(oc, oc + ORD_PER_RUN); oc = (oc + ORD_PER_RUN) % Math.max(1, active.length);
  const ord = await Promise.all(oslice.map((a) => info({ type: 'frontendOpenOrders', user: a }).then((o) => [a, packOrd(o)]).catch(() => null)));
  const ok = pos.filter(Boolean), ook = ord.filter(Boolean);
  // A wallet that did not answer keeps its last read, with that read's own time.
  const pack = Object.fromEntries(slice.flatMap((a) => (held.has(a) ? [[a, held.get(a)]] : [])).concat(ok.map(([a, b]) => [a, [now, b]])));
  await d.batch([
    d.prepare('INSERT INTO cohort_pack (slot, at, body) VALUES (?, ?, ?) ON CONFLICT(slot) DO UPDATE SET at = excluded.at, body = excluded.body').bind(slot, now, JSON.stringify(pack)),
    ...ook.map(([a, b]) => d.prepare('INSERT INTO cohort_ord (a, at, body) VALUES (?, ?, ?) ON CONFLICT(a) DO UPDATE SET at = excluded.at, body = excluded.body').bind(a, now, JSON.stringify(b))),
    d.prepare("INSERT INTO cohort_meta (k, v) VALUES ('state', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify({ pos_cursor: cur, ord_cursor: oc, last_run: now, last_ok: ok.length, total: all.length })),
    d.prepare('DELETE FROM cohort_pos WHERE at < ?').bind(now - 6 * 3600_000),
    d.prepare('DELETE FROM cohort_pack WHERE at < ?').bind(now - 6 * 3600_000),
    d.prepare('DELETE FROM cohort_ord WHERE at < ?').bind(now - 6 * 3600_000),
  ]);
  return { read: ok.length, failed: slice.length - ok.length, orders: ook.length, total: all.length };
}

/** Everything stored, as one snapshot: positions and trigger orders by address, with how fresh they are; `times` adds when each account's
 *  positions were read (the levels file's `asOf`). */
export async function cohortSnapshot(env, { times = false } = {}) {
  const d = await db(env); if (!d) return null;
  const now = Date.now();
  const [p, o, kv] = await Promise.all([
    positions(d, now),
    d.prepare('SELECT a, at, body FROM cohort_ord WHERE at > ?').bind(now - STALE_MS * 2).all(),
    state(d),
  ]);
  const pos = {}, ord = {}, posTimes = {}; let posAt = 0, ordAt = 0;
  for (const [a, [at, l]] of p) { pos[a] = l; posTimes[a] = at; posAt = Math.max(posAt, at); }
  for (const r of o.results ?? []) { try { ord[r.a] = JSON.parse(r.body); ordAt = Math.max(ordAt, r.at); } catch { /* skip */ } }
  return { at: now, lastRun: kv.last_run || 0, read: Object.keys(pos).length, total: kv.total || 0, positionsAt: posAt, ordersAt: ordAt, pos, ord, ...(times ? { posTimes } : {}) };
}
