// Ryuu Capital (2026-12-07): builds site/data/cohorts.json, the wallet groups the /cohorts page tracks, from Hyperliquid's public
// leaderboard (every account with its equity and all-time profit). Run by deploy.ps1 on each publish; if the leaderboard cannot be read
// the last file stays. Free: the page then reads positions, open stops/take-profits and live trades straight from Hyperliquid's public
// API in the member's own browser, so no server or paid plan is needed.
//
// Tiers (directive 12 §1.3): by all-time perp profit, Money Printer (+$1M or more) down to Giga-Rekt (-$1M or worse); by account equity,
// Leviathan ($5M or more) down to Shrimp (under $1k). Market makers and vaults (a month's volume over 500x their equity) are left out: their
// books are hedged and would drown out directional traders. Accounts under $100 are left out (most are empty).
import { writeFileSync, mkdirSync } from 'node:fs';

const URL_ = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
const POS_PER_GROUP = 30;   // largest accounts per tier whose positions and liquidation prices are read every refresh
const ORD_PER_GROUP = 4;    // largest accounts per tier whose open stops / take-profits are read (heavier requests)
const FLOW_PER_GROUP = 400; // accounts per tier matched against live trades for net flow
const MIN_EQUITY = 100;

const M = 1e6, K = 1e3;
const GROUPS = [
  { id: 'printer', name: 'Money Printer', kind: 'profit', rule: 'All-time profit $1M or more', test: (w) => w.pnl >= M },
  { id: 'smart', name: 'Smart Money', kind: 'profit', rule: 'All-time profit $100k to $1M', test: (w) => w.pnl >= 100 * K && w.pnl < M },
  { id: 'grinder', name: 'Grinder', kind: 'profit', rule: 'All-time profit $10k to $100k', test: (w) => w.pnl >= 10 * K && w.pnl < 100 * K },
  { id: 'humble', name: 'Humble Earner', kind: 'profit', rule: 'All-time profit $0 to $10k', test: (w) => w.pnl >= 0 && w.pnl < 10 * K },
  { id: 'exit', name: 'Exit Liquidity', kind: 'profit', rule: 'All-time loss up to $10k', test: (w) => w.pnl < 0 && w.pnl > -10 * K },
  { id: 'semi', name: 'Semi-Rekt', kind: 'profit', rule: 'All-time loss $10k to $100k', test: (w) => w.pnl <= -10 * K && w.pnl > -100 * K },
  { id: 'full', name: 'Full Rekt', kind: 'profit', rule: 'All-time loss $100k to $1M', test: (w) => w.pnl <= -100 * K && w.pnl > -M },
  { id: 'giga', name: 'Giga-Rekt', kind: 'profit', rule: 'All-time loss $1M or more', test: (w) => w.pnl <= -M },
  { id: 'leviathan', name: 'Leviathan', kind: 'size', rule: 'Equity $5M or more', test: (w) => w.eq >= 5 * M },
  { id: 'tidal', name: 'Tidal Whale', kind: 'size', rule: 'Equity $1M to $5M', test: (w) => w.eq >= M && w.eq < 5 * M },
  { id: 'whale', name: 'Whale', kind: 'size', rule: 'Equity $500k to $1M', test: (w) => w.eq >= 500 * K && w.eq < M },
  { id: 'smallwhale', name: 'Small Whale', kind: 'size', rule: 'Equity $100k to $500k', test: (w) => w.eq >= 100 * K && w.eq < 500 * K },
  { id: 'apex', name: 'Apex Predator', kind: 'size', rule: 'Equity $50k to $100k', test: (w) => w.eq >= 50 * K && w.eq < 100 * K },
  { id: 'dolphin', name: 'Dolphin', kind: 'size', rule: 'Equity $10k to $50k', test: (w) => w.eq >= 10 * K && w.eq < 50 * K },
  { id: 'fish', name: 'Fish', kind: 'size', rule: 'Equity $1k to $10k', test: (w) => w.eq >= K && w.eq < 10 * K },
  { id: 'shrimp', name: 'Shrimp', kind: 'size', rule: 'Equity $100 to $1k', test: (w) => w.eq < K },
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
