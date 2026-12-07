// Ryuu Capital (2026-12-07, directive 12 §1.4): GET /api/stress: liquidations on OKX perpetuals (BTC, ETH, HYPE, SOL) over the last 24 hours,
// longs and shorts, for the homepage's market stress strip. OKX publishes its filled liquidations (public, free), but one request covers only
// minutes of BTC, so the totals are collected here as the endpoint is read: each read pages back from now to the newest liquidation already
// counted, adds the new ones into 10-minute slots in D1 and answers the sum. When the paging budget runs out before it meets the record
// (a quiet spell with no visitors), the record restarts there, and the answer says from when it is complete: never a guessed total.
import { db } from '../_lib/db.js';

const OKX = 'https://www.okx.com/api/v5/public/';
const COINS = ['BTC', 'ETH', 'HYPE', 'SOL'];
const DAY = 86400_000, SLOT = 600_000, PAGES = 8;
const ctVal = {};   // contract size per coin (OKX sizes are in contracts), read once per worker

async function okx(path) {
  const r = await fetch(OKX + path, { headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.code !== '0') throw new Error(`OKX answered ${r.status}${j?.msg ? `: ${j.msg}` : ''}`);
  return j.data || [];
}

/** Pages back through one coin's liquidations; returns the new ones (newer than `newest`, inside 24h) and whether it reached the record. */
async function collect(coin, newest, now) {
  if (!ctVal[coin]) { const [i] = await okx(`instruments?instType=SWAP&instId=${coin}-USDT-SWAP`); ctVal[coin] = Number(i?.ctVal) || 0; }
  const out = []; let after = '', met = false, oldest = now;
  for (let p = 0; p < PAGES && !met; p++) {
    const data = await okx(`liquidation-orders?instType=SWAP&instFamily=${coin}-USDT&state=filled&limit=100${after}`);
    const list = (data[0]?.details || []).map((d) => ({ ts: Number(d.ts), long: d.posSide === 'long', usd: Number(d.bkPx) * Number(d.sz) * ctVal[coin] }));
    if (!list.length) { met = true; break; }
    for (const x of list) {
      if (x.ts <= newest || x.ts < now - DAY) { met = true; break; }
      out.push(x); oldest = Math.min(oldest, x.ts);
    }
    after = `&after=${list[list.length - 1].ts}`;
    if (list.length < 100) met = true;
  }
  return { out, met, oldest };
}

async function refresh(d, now) {
  // One refresher at a time (two at once would count the same liquidations twice).
  await d.prepare("INSERT OR IGNORE INTO liq_state (coin, newest, since, lock) VALUES ('*', 0, 0, 0)").run();
  const got = await d.prepare("UPDATE liq_state SET lock = ? WHERE coin = '*' AND lock < ?").bind(now + 60_000, now).run();
  if (!got.meta?.changes) return;
  try {
    const state = Object.fromEntries((await d.prepare('SELECT coin, newest, since FROM liq_state').all()).results.map((r) => [r.coin, r]));
    await Promise.all(COINS.map(async (coin) => {
      let { newest = 0, since = 0 } = state[coin] || {};
      if (newest < now - DAY) { newest = 0; since = 0; }            // nothing usable on record: start fresh
      const { out, met, oldest } = await collect(coin, newest, now);
      // Complete from: the record's start when paging met it; else the oldest one read now (the gap before it is unknown), or 24h back
      // when paging reached the 24-hour edge.
      const reachedDay = met && !newest;
      const from = newest && met ? since : reachedDay ? now - DAY : oldest;
      const slots = new Map();
      for (const x of out) { const k = Math.floor(x.ts / SLOT), b = slots.get(k) || [0, 0]; b[x.long ? 0 : 1] += x.usd; slots.set(k, b); }
      const stmts = [];
      if (!(newest && met)) stmts.push(d.prepare('DELETE FROM liq WHERE coin = ?').bind(coin));   // a gap: the old slots no longer join up
      for (const [k, [l, s]] of slots) stmts.push(d.prepare('INSERT INTO liq (coin, slot, long, short) VALUES (?, ?, ?, ?) ON CONFLICT(coin, slot) DO UPDATE SET long = long + excluded.long, short = short + excluded.short').bind(coin, k, l, s));
      const top = out.length ? Math.max(...out.map((x) => x.ts)) : newest || now - DAY;
      stmts.push(d.prepare('INSERT INTO liq_state (coin, newest, since) VALUES (?, ?, ?) ON CONFLICT(coin) DO UPDATE SET newest = excluded.newest, since = excluded.since').bind(coin, top, from));
      stmts.push(d.prepare('DELETE FROM liq WHERE coin = ? AND slot < ?').bind(coin, Math.floor((now - DAY - 3600_000) / SLOT)));
      await d.batch(stmts);
    }));
  } finally {
    await d.prepare("UPDATE liq_state SET lock = 0 WHERE coin = '*'").run();
  }
}

export async function onRequestGet({ env, request }) {
  const cache = caches.default, key = new Request(new URL('/api/stress', request.url).toString());
  const hit = await cache.match(key); if (hit) return hit;
  const d = await db(env).catch(() => null), now = Date.now();
  let error = null;
  if (d) await refresh(d, now).catch((e) => { error = e.message; });
  const body = { source: 'OKX perpetual swaps (USDT), public liquidation orders', coins: {}, long: 0, short: 0, from: null, asOf: now, error: d ? error : 'no database bound' };
  if (d) {
    const state = Object.fromEntries((await d.prepare('SELECT coin, since FROM liq_state').all()).results.map((r) => [r.coin, r.since]));
    const rows = (await d.prepare('SELECT coin, SUM(long) AS l, SUM(short) AS s FROM liq WHERE slot >= ? GROUP BY coin').bind(Math.floor((now - DAY) / SLOT)).all()).results;
    for (const c of COINS) {
      const r = rows.find((x) => x.coin === c) || { l: 0, s: 0 };
      body.coins[c] = { long: Math.round(r.l || 0), short: Math.round(r.s || 0), from: state[c] ? Math.max(state[c], now - DAY) : null };
      body.long += body.coins[c].long; body.short += body.coins[c].short;
    }
    const froms = COINS.map((c) => body.coins[c].from).filter(Boolean);
    body.from = froms.length === COINS.length ? Math.max(...froms) : null;
  }
  const res = new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
  await cache.put(key, res.clone()).catch(() => {});
  return res;
}
