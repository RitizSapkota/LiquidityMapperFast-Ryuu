/**
 * Ryuu Capital (2026-12-08, directive 20 §3 on free data): the Hyperliquid wallet groups inside the terminal. The same groups as the /cohorts
 * page (data/cohorts.json, rebuilt from Hyperliquid's public leaderboard on each publish), read live from Hyperliquid's public API in the
 * member's own browser: no server, no paid plan, no Ryuu key.
 * - Positions and liquidation prices: clearinghouseState for the 30 largest accounts of each group, every 3 minutes.
 * - Stops and take-profits: frontendOpenOrders for the 40 largest accounts holding positions, every 8 minutes.
 * - Flow: the trades stream names the buyer and seller of each trade; a buy by a group member counts plus, a sell minus (kept one hour).
 * Starts with its first user and stops with its last one; paused while the page is hidden. Requests are paced at 8 weight a second, well
 * under Hyperliquid's 1,200 a minute per IP, leaving room for the rest of the terminal.
 * Directive 21 §5.2 (2026-12-09): positions and stops now come from the site's own cache first (GET /api/cohorts, refreshed every minute on
 * the server), read once a minute: no per-account requests from the browser. The browser reads above are only the fallback while that
 * cache is empty (before its cron Worker runs).
 */

export interface Group { id: string; name: string; kind: 'profit' | 'size'; rule: string; count: number; pos: number[]; ord: number[]; flow: number[] }
interface Cohorts { built: string; wallets: string[]; groups: Group[] }
/** A position's liquidation: a long's sits below the price, a short's above. `groups` are the indexes of the groups its account is in. */
export interface Exposure { price: number; usd: number; side: 'long' | 'short'; groups: number[] }
/** A resting stop or take-profit (trigger orders only). */
export interface Trigger { price: number; usd: number; kind: 'stop' | 'tp'; groups: number[] }
export interface Holding { long: number; short: number; accounts: number }
export interface CohortView {
  coin: string; price: number; groups: readonly Group[];
  holdings: Holding[];                     // by group index, for `coin`
  liqs: Exposure[]; triggers: Trigger[];   // for `coin`
  accountsRead: number; accountsTotal: number; positionsAt: number; ordersAt: number; built: string;
  /** Net market buying minus selling of each group since `from` (ms), for `coin`. */
  flow(from: number): number[];
  /** Per-minute net flow of a set of groups over the last `minutes`, oldest first. */
  flowSeries(groups: readonly number[], minutes: number): number[];
  /** Since when trades have been counted for this coin (ms). */
  flowSince: number;
}

const INFO = 'https://api.hyperliquid.xyz/info', WS = 'wss://api.hyperliquid.xyz/ws';
const WEIGHT_PER_SEC = 8, POS_EVERY = 180_000, ORD_EVERY = 480_000, FLOW_KEEP = 3_600_000, ORD_ACCOUNTS = 40;

type Position = { coin: string; szi: string; positionValue: string; liquidationPx: string | null; entryPx?: string | null; unrealizedPnl?: string | null; leverage?: { value?: number } };
type Order = { coin: string; isTrigger: boolean; orderType: string; triggerPx: string; limitPx: string; sz: string; origSz?: string };

let data: Cohorts | null = null, loading: Promise<Cohorts | null> | null = null;
let coin = 'BTC', mids: Record<string, string> = {}, coinPrice: () => number = () => 0;
const positions = new Map<string, Position[]>(), orders = new Map<string, Order[]>(), member = new Map<string, number[]>(), flowOf = new Map<string, number[]>();
let trades: [number, number, number][] = [], flowSince = Date.now(), positionsAt = 0, ordersAt = 0;
let ws: WebSocket | null = null, timers: number[] = [], running = false, version = 0;
const listeners = new Set<() => void>();

let tokens = 12, filled = Date.now();
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
async function take(w: number): Promise<void> {
  for (;;) {
    const now = Date.now(); tokens = Math.min(24, tokens + (now - filled) / 1000 * WEIGHT_PER_SEC); filled = now;
    if (tokens >= w) { tokens -= w; return; }
    await sleep((w - tokens) / WEIGHT_PER_SEC * 1000);
  }
}
async function info<T>(body: object, weight: number): Promise<T | null> {
  await take(weight);
  if (!running) return null;
  try { const r = await fetch(INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() as T : null; } catch { return null; }
}
type Snap = { ok?: boolean; read: number; total: number; positionsAt: number; ordersAt: number;
  preview?: boolean; pos: Record<string, [string, number, number, number | null, (number | null)?, (number | null)?, (number | null)?][]>; ord: Record<string, [string, string, number, number][]> };
let serverMode = false, preview = false;
/** The site answered with its public preview (a visitor): no wallet list was given out. */
export const cohortPreview = (): boolean => preview;
/** Fills positions and orders from the server cache; false when it is missing or holds too little to show. */
async function fromServer(): Promise<boolean> {
  try {
    const r = await fetch('/api/cohorts', { credentials: 'same-origin' }); if (!r.ok) return false;
    const s = await r.json() as Snap;
    preview = s.preview === true;
    if (!s.ok || s.read < Math.min(40, Math.max(1, s.total) * 0.1)) return false;
    positions.clear(); orders.clear();
    for (const [a, l] of Object.entries(s.pos)) positions.set(a, l.map(([c, szi, pv, lp, ep, up, lev]) => ({ coin: c, szi: String(szi), positionValue: String(pv), liquidationPx: lp == null ? null : String(lp),
      entryPx: ep == null ? null : String(ep), unrealizedPnl: up == null ? null : String(up), ...(lev == null ? {} : { leverage: { value: lev } }) })));
    for (const [a, l] of Object.entries(s.ord)) orders.set(a, l.map(([c, t, px, sz]) => ({ coin: c, isTrigger: true, orderType: t, triggerPx: String(px), limitPx: String(px), sz: String(sz) })));
    positionsAt = s.positionsAt; ordersAt = s.ordersAt; serverMode = true;
    const m = await info<Record<string, string>>({ type: 'allMids' }, 2); if (m) mids = m;
    changed(); return true;
  } catch { return false; }
}
const changed = (): void => { version++; for (const l of listeners) { try { l(); } catch (e) { console.warn('cohorts', e); } } };

async function load(): Promise<Cohorts | null> {
  loading ??= fetch('/data/cohorts.json').then(r => r.ok ? r.json() as Promise<Cohorts> : null).catch(() => null).then(d => {
    if (!d) { loading = null; return null; }
    data = d;
    d.groups.forEach((g, gi) => {
      for (const i of g.pos) { const a = `0x${d.wallets[i]}`; const l = member.get(a) ?? []; if (!l.includes(gi)) l.push(gi); member.set(a, l); }
      for (const i of g.flow) { const a = `0x${d.wallets[i]}`; const l = flowOf.get(a) ?? []; l.push(gi); flowOf.set(a, l); }
    });
    return d;
  });
  return loading;
}

let posBusy = false, ordBusy = false;
async function readPositions(): Promise<void> {
  if (!data || posBusy) return; posBusy = true;
  try {
    const m = await info<Record<string, string>>({ type: 'allMids' }, 2); if (m) mids = m;
    const todo = [...member.keys()];
    let since = Date.now();
    const lane = async (): Promise<void> => {
      for (let a; running && (a = todo.shift());) {
        const s = await info<{ assetPositions?: { position: Position }[] }>({ type: 'clearinghouseState', user: a }, 2);
        if (s) positions.set(a, (s.assetPositions ?? []).map(p => p.position));
        if (Date.now() - since > 2000) { since = Date.now(); changed(); }
      }
    };
    await Promise.all([lane(), lane(), lane()]);
    positionsAt = Date.now(); changed();
  } finally { posBusy = false; }
}
async function readOrders(): Promise<void> {
  if (!data || ordBusy) return; ordBusy = true;
  try {
    const size = (l: Position[]): number => l.reduce((t, p) => t + Math.abs(Number(p.positionValue) || 0), 0);
    const active = [...positions.entries()].filter(([, l]) => l.length).sort((x, y) => size(y[1]) - size(x[1])).slice(0, ORD_ACCOUNTS).map(([a]) => a);
    for (const a of active) {
      if (!running) return;
      const o = await info<Order[]>({ type: 'frontendOpenOrders', user: a }, 20);
      if (o) { orders.set(a, o.filter(x => x.isTrigger)); changed(); }
    }
    ordersAt = Date.now(); changed();
  } finally { ordBusy = false; }
}

function connect(): void {
  try { ws?.close(); } catch { /* closed */ }
  if (!running) return;
  const sock = new WebSocket(WS); ws = sock;
  sock.onopen = () => sock.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin } }));
  sock.onmessage = e => {
    let m: { channel?: string; data?: { coin: string; px: string; sz: string; users?: [string, string] }[] };
    try { m = JSON.parse(String(e.data)); } catch { return; }
    if (m.channel !== 'trades') return;
    const now = Date.now();
    for (const t of m.data ?? []) {
      if (t.coin !== coin || !t.users) continue;
      const v = Number(t.px) * Number(t.sz);
      for (const g of flowOf.get(t.users[0].toLowerCase()) ?? []) trades.push([now, g, v]);
      for (const g of flowOf.get(t.users[1].toLowerCase()) ?? []) trades.push([now, g, -v]);
    }
  };
  sock.onclose = () => { if (ws === sock) setTimeout(() => { if (ws === sock && running && document.visibilityState === 'visible') connect(); }, 3000); };
}

function start(): void {
  if (running) return; running = true;
  void load().then(d => {
    if (!d || !running) return;
    connect(); changed();
    void fromServer().then(ok => {
      if (!running) return;
      if (!ok) void readPositions().then(() => readOrders());
      timers.push(window.setInterval(() => { if (document.visibilityState === 'visible') void fromServer().then(o => { if (!o && !serverMode && Date.now() - positionsAt > POS_EVERY) void readPositions(); }); }, 60_000));
      timers.push(window.setInterval(() => { if (document.visibilityState === 'visible' && !serverMode) void readOrders(); }, ORD_EVERY));
    });
    timers.push(window.setInterval(() => { const cut = Date.now() - FLOW_KEEP; if (trades.length && trades[0]![0] < cut) trades = trades.filter(t => t[0] >= cut); changed(); }, 5000));
  });
  document.addEventListener('visibilitychange', wake);
}
function stop(): void {
  running = false; timers.forEach(t => clearInterval(t)); timers = [];
  const s = ws; ws = null; try { s?.close(); } catch { /* closed */ }
  document.removeEventListener('visibilitychange', wake);
}
function wake(): void { if (running && document.visibilityState === 'visible' && (!ws || ws.readyState > 1)) connect(); }

/** Hyperliquid's name for a coin shown in the terminal (the 1000x-priced memecoins are k-prefixed there). */
const hlCoin = (c: string): string => c.toUpperCase().replace(/^1000/, 'k');

/** Follow the groups for `c` (the terminal's coin); the trades stream moves with it. */
export function setCohortCoin(c: string, price?: () => number): void {
  const next = hlCoin(c);
  if (price) coinPrice = price;
  if (next === coin) return;
  coin = next; trades = []; flowSince = Date.now();
  if (running) connect();
  changed();
}

/** Starts the feed for this listener; the returned function stops listening (and the feed, with no one left). */
export function useCohorts(listener: () => void): () => void {
  listeners.add(listener); start();
  return () => { listeners.delete(listener); if (!listeners.size) stop(); };
}
export const cohortVersion = (): number => version;

/** What the groups hold in the current coin now; null until the groups are loaded. */
export function cohortView(): CohortView | null {
  if (!data) return null;
  const d = data, price = coinPrice() || Number(mids[coin]) || 0;
  const holdings: Holding[] = d.groups.map(() => ({ long: 0, short: 0, accounts: 0 }));
  const liqs: Exposure[] = [], triggers: Trigger[] = [];
  for (const [a, list] of positions) {
    const groups = member.get(a) ?? [];
    for (const p of list) {
      if (p.coin !== coin) continue;
      const usd = Math.abs(Number(p.positionValue) || 0), szi = Number(p.szi) || 0;
      if (!usd || !szi) continue;
      for (const g of groups) { const h = holdings[g]!; if (szi > 0) h.long += usd; else h.short += usd; h.accounts++; }
      const lp = Number(p.liquidationPx);
      if (lp > 0) liqs.push({ price: lp, usd, side: szi > 0 ? 'long' : 'short', groups });
    }
  }
  for (const [a, list] of orders) {
    const groups = member.get(a) ?? [];
    for (const o of list) {
      if (o.coin !== coin) continue;
      const kind = /take profit/i.test(o.orderType) ? 'tp' : /stop/i.test(o.orderType) ? 'stop' : null;
      const px = Number(o.triggerPx) || Number(o.limitPx);
      // A take profit or stop set on the whole position carries no size of its own (Hyperliquid sends 0): it closes the account's position in
      // that coin, so it is that position's size (owner, 2026-12-21: these read as $0 and left the table's stop and take-profit columns empty).
      const own = Number(o.sz) || Number(o.origSz) || 0;
      const size = own || Math.abs(Number(positions.get(a)?.find(p => p.coin === coin)?.szi) || 0);
      if (kind && px > 0 && size > 0) triggers.push({ price: px, usd: px * size, kind, groups });
    }
  }
  const snapshot = trades;
  return {
    coin, price, groups: d.groups, holdings, liqs, triggers, built: d.built,
    accountsRead: positions.size, accountsTotal: member.size, positionsAt, ordersAt, flowSince,
    flow(from) { const out = d.groups.map(() => 0); for (const [t, g, v] of snapshot) if (t >= from) out[g]! += v; return out; },
    flowSeries(groups, minutes) {
      const now = Date.now(), out = new Array<number>(minutes).fill(0), set = new Set(groups);
      for (const [t, g, v] of snapshot) { const k = minutes - 1 - Math.floor((now - t) / 60_000); if (k >= 0 && set.has(g)) out[k]! += v; }
      return out;
    },
  };
}

/** One tracked wallet's open position in the current coin (2026-12-15, wallet bubbles): `groups` are the indexes of its groups. */
export interface WalletPosition { address: string; side: 'long' | 'short'; usd: number; entry: number; upnl: number | null; liq: number | null; leverage: number | null; groups: number[] }

/** Every tracked wallet's open position in the current coin with a known entry price; empty until the groups are loaded. */
export function walletPositions(): WalletPosition[] {
  if (!data) return [];
  const out: WalletPosition[] = [];
  for (const [address, list] of positions) {
    for (const p of list) {
      if (p.coin !== coin) continue;
      const usd = Math.abs(Number(p.positionValue) || 0), szi = Number(p.szi) || 0, entry = Number(p.entryPx);
      if (!usd || !szi || !(entry > 0)) continue;
      const up = Number(p.unrealizedPnl), lp = Number(p.liquidationPx), lev = Number(p.leverage?.value);
      out.push({ address, side: szi > 0 ? 'long' : 'short', usd, entry, upnl: p.unrealizedPnl == null || !Number.isFinite(up) ? null : up,
        liq: lp > 0 ? lp : null, leverage: lev > 0 ? lev : null, groups: member.get(address) ?? [] });
    }
  }
  return out;
}

/** The group a set of exposures mostly belongs to, by dollars, within one family of groups (profit tiers or size tiers): the larger share. */
export function mostly(view: CohortView, items: readonly { usd: number; groups: number[] }[]): { name: string; pct: number } | null {
  let best: { name: string; pct: number } | null = null;
  for (const kind of ['profit', 'size'] as const) {
    const by = new Map<number, number>(); let total = 0;
    for (const it of items) for (const g of it.groups) if (view.groups[g]?.kind === kind) { by.set(g, (by.get(g) ?? 0) + it.usd); total += it.usd; }
    if (!total) continue;
    for (const [g, v] of by) { const pct = Math.round(v / total * 100); if (!best || pct > best.pct) best = { name: view.groups[g]!.name, pct }; }
  }
  return best;
}

export const groupIndex = (view: CohortView, id: string): number => view.groups.findIndex(g => g.id === id);

export const usd = (v: number): string => { const a = Math.abs(v); return `$${a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : a.toFixed(0)}`; };

/** A compact summary for Astraeus's Cohorts agent; null while nothing has been read. */
export function cohortSummary(): Record<string, unknown> | null {
  const v = cohortView();
  if (!v || !v.accountsRead) return null;
  const pick = (ids: string[]): number[] => ids.map(id => groupIndex(v, id)).filter(i => i >= 0);
  const side = (ids: string[]): { long: number; short: number } => pick(ids).reduce((a, g) => ({ long: a.long + v.holdings[g]!.long, short: a.short + v.holdings[g]!.short }), { long: 0, short: 0 });
  const f15 = v.flow(Date.now() - 15 * 60_000), sum = (ids: string[]): number => pick(ids).reduce((a, g) => a + f15[g]!, 0);
  const near = (dir: 1 | -1): string | null => {
    if (!v.price) return null;
    const inRange = (p: number): boolean => dir > 0 ? p > v.price && p <= v.price * 1.03 : p < v.price && p >= v.price * 0.97;
    const l = v.liqs.filter(x => inRange(x.price)), s = v.triggers.filter(x => x.kind === 'stop' && inRange(x.price)), t = v.triggers.filter(x => x.kind === 'tp' && inRange(x.price));
    const tot = (a: { usd: number }[]): number => a.reduce((x, y) => x + y.usd, 0), m = mostly(v, l);
    return `liquidations ${usd(tot(l))}${m ? ` (mostly ${m.name} ${m.pct}%)` : ''}, stops ${usd(tot(s))}, take-profits ${usd(tot(t))}`;
  };
  return {
    source: `Hyperliquid public API: the 30 largest accounts of each wallet group (${v.accountsRead} of ${v.accountsTotal} read), ${v.coin}`,
    positioning: Object.fromEntries(['printer', 'smart', 'leviathan', 'tidal', 'full', 'giga'].map(id => {
      const g = groupIndex(v, id); if (g < 0) return [id, null];
      const h = v.holdings[g]!, t = h.long + h.short;
      return [v.groups[g]!.name, t ? { longUsd: Math.round(h.long), shortUsd: Math.round(h.short), pctLong: Math.round(h.long / t * 100) } : 'no positions'];
    })),
    winners: side(['printer', 'smart']), rekt: side(['full', 'giga']),
    netFlow15m: { winners: Math.round(sum(['printer', 'smart'])), rekt: Math.round(sum(['full', 'giga'])), countingSinceMin: Math.round((Date.now() - v.flowSince) / 60_000) },
    within3pctAbove: near(1), within3pctBelow: near(-1),
  };
}
