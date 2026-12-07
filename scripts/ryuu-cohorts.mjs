// Ryuu Capital (2026-12-07): builds site/data/cohorts.json, the wallet groups the /cohorts page tracks, from Hyperliquid's public
// leaderboard (every account with its equity and all-time profit). Run by deploy.ps1 on each publish; if the leaderboard cannot be read
// the last file stays. Free: the page then reads positions, open stops/take-profits and live trades straight from Hyperliquid's public
// API in the member's own browser, so no server or paid plan is needed.
//
// Groups (Ryuu's own): by size, Elder dragons ($10M+), Dragons ($1M-10M), Drakes ($100k-1M); by all-time profit, Big winners (+$1M),
// Winners (+$100k-1M), Losers (-$100k-1M), Big losers (-$1M or worse). Market makers and vaults (a month's volume over 500x their equity)
// are left out: their books are hedged and would drown out directional traders.
import { writeFileSync, mkdirSync } from 'node:fs';

const URL_ = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
const POS_PER_GROUP = 60;   // largest accounts per group whose positions and liquidation prices are read every refresh
const ORD_PER_GROUP = 8;    // largest accounts per group whose open stops / take-profits are read (heavier requests)
const FLOW_PER_GROUP = 900; // accounts per group matched against live trades for net flow
const MIN_EQUITY = 10_000;

const GROUPS = [
  { id: 'elder', name: 'Elder dragons', kind: 'size', rule: 'Accounts of $10M or more', test: (w) => w.eq >= 10e6 },
  { id: 'dragon', name: 'Dragons', kind: 'size', rule: 'Accounts of $1M to $10M', test: (w) => w.eq >= 1e6 && w.eq < 10e6 },
  { id: 'drake', name: 'Drakes', kind: 'size', rule: 'Accounts of $100k to $1M', test: (w) => w.eq >= 1e5 && w.eq < 1e6 },
  { id: 'bigwin', name: 'Big winners', kind: 'profit', rule: 'All-time profit of $1M or more', test: (w) => w.pnl >= 1e6 },
  { id: 'win', name: 'Winners', kind: 'profit', rule: 'All-time profit of $100k to $1M', test: (w) => w.pnl >= 1e5 && w.pnl < 1e6 },
  { id: 'lose', name: 'Losers', kind: 'profit', rule: 'All-time loss of $100k to $1M', test: (w) => w.pnl <= -1e5 && w.pnl > -1e6 },
  { id: 'bigloss', name: 'Big losers', kind: 'profit', rule: 'All-time loss of $1M or more', test: (w) => w.pnl <= -1e6 },
];

const res = await fetch(URL_, { headers: { 'accept': 'application/json' } }).catch((e) => ({ ok: false, statusText: e.message }));
if (!res.ok) { console.warn(`! Cohorts: leaderboard not read (${res.status ?? ''} ${res.statusText}); keeping the last wallet list.`); process.exit(0); }
const { leaderboardRows: rows = [] } = await res.json();
const perf = (r, k) => Number((r.windowPerformances ?? []).find((p) => p[0] === k)?.[1]?.pnl ?? 0);
const vol = (r, k) => Number((r.windowPerformances ?? []).find((p) => p[0] === k)?.[1]?.vlm ?? 0);
let mm = 0;
const wallets = rows.map((r) => ({ a: String(r.ethAddress).toLowerCase(), eq: Number(r.accountValue) || 0, pnl: perf(r, 'allTime'), mv: vol(r, 'month') }))
  .filter((w) => /^0x[0-9a-f]{40}$/.test(w.a) && w.eq >= MIN_EQUITY)
  .filter((w) => { const maker = w.mv > 500 * w.eq; if (maker) mm++; return !maker; })
  .sort((x, y) => y.eq - x.eq);

const index = new Map(), list = [];
const ref = (a) => { if (!index.has(a)) { index.set(a, list.length); list.push(a.slice(2)); } return index.get(a); };
const groups = GROUPS.map((g) => {
  // Size groups sample their largest accounts; profit groups their biggest winners or losers (else both would show the same whales).
  const members = wallets.filter(g.test).sort(g.kind === 'profit' ? (x, y) => Math.abs(y.pnl) - Math.abs(x.pnl) : (x, y) => y.eq - x.eq);
  return { id: g.id, name: g.name, kind: g.kind, rule: g.rule, count: members.length,
    pos: members.slice(0, POS_PER_GROUP).map((w) => ref(w.a)),
    ord: members.slice(0, ORD_PER_GROUP).map((w) => ref(w.a)),
    flow: members.slice(0, FLOW_PER_GROUP).map((w) => ref(w.a)) };
});
const out = { built: new Date().toISOString(), source: 'Hyperliquid public leaderboard', accounts: rows.length, eligible: wallets.length, makersLeftOut: mm, wallets: list, groups };
mkdirSync('site/data', { recursive: true });
writeFileSync('site/data/cohorts.json', JSON.stringify(out));
console.log(`> Cohorts: ${groups.map((g) => `${g.name} ${g.count}`).join(', ')}; ${list.length} wallets in the file, ${mm} market makers left out.`);
