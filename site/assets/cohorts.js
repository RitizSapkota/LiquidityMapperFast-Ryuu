/* Ryuu Capital (2026-12-07): /cohorts: Hyperliquid wallet groups (data/cohorts.json, rebuilt from the public leaderboard on each publish),
   read live from Hyperliquid's public API in the visitor's browser. Free: no server, no paid data.
   - Positions and liquidation prices: clearinghouseState for the largest accounts per group, every 2 minutes.
   - Stops and take-profits: frontendOpenOrders (a heavier request) for the 50 largest accounts holding positions, every 6 minutes.
   - Live flow: the trades stream names the buyer and the seller of each trade; a buy by a group member counts plus, a sell minus.
   Requests are paced to stay well under Hyperliquid's limit of 1,200 request weight per minute per IP. */
(function () {
  'use strict';
  const INFO = 'https://api.hyperliquid.xyz/info', WS = 'wss://api.hyperliquid.xyz/ws';
  const COINS = ['BTC', 'ETH', 'HYPE', 'SOL'], WINDOW = 15 * 60_000, WEIGHT_PER_SEC = 14;
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => { const a = Math.abs(v); const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : a.toFixed(0); return `$${s}`; };
  const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${usd(v)}`;

  let data = null, coin = 'BTC', mids = {}, positions = new Map(), orders = new Map(), flowOf = new Map(), trades = [], lastPos = 0, ws = null;

  // ---- paced requests: a token bucket refilled at WEIGHT_PER_SEC, shared by every request on the page ----
  let tokens = 20, filled = Date.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function take(w) {
    for (;;) {
      const now = Date.now(); tokens = Math.min(40, tokens + (now - filled) / 1000 * WEIGHT_PER_SEC); filled = now;
      if (tokens >= w) { tokens -= w; return; }
      await sleep((w - tokens) / WEIGHT_PER_SEC * 1000);
    }
  }
  async function info(body, weight) {
    await take(weight);
    return fetch(INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.ok ? r.json() : null).catch(() => null);
  }
  const uniq = (key) => [...new Set(data.groups.flatMap((g) => g[key]))].map((i) => `0x${data.wallets[i]}`);

  // Directive 21 §5.2 (2026-12-09): positions and stops come from the site's cache (GET /api/cohorts, refreshed every minute on the
  // server) in one request; the per-account reads below are the fallback only while that cache is empty.
  let server = false;
  async function fromServer() {
    const s = await fetch('/api/cohorts', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (!s || !s.ok || s.read < Math.min(40, Math.max(1, s.total) * 0.1)) return false;
    positions = new Map(Object.entries(s.pos).map(([a, l]) => [a, l.map(([c, szi, pv, lp]) => ({ coin: c, szi: String(szi), positionValue: String(pv), liquidationPx: lp == null ? null : String(lp) }))]));
    orders = new Map(Object.entries(s.ord).map(([a, l]) => [a, l.map(([c, t, px, sz]) => ({ coin: c, isTrigger: true, orderType: t, triggerPx: String(px), limitPx: String(px), sz: String(sz) }))]));
    lastPos = s.positionsAt || s.at; server = true; render(); return true;
  }
  async function readPositions() {
    const m = await info({ type: 'allMids' }, 2); if (m) mids = m;
    const todo = uniq('pos');
    const lane = async () => { for (let a; (a = todo.shift());) { const s = await info({ type: 'clearinghouseState', user: a }, 2); if (s) positions.set(a, (s.assetPositions || []).map((p) => p.position)); } };
    const tick = setInterval(render, 2000);
    await Promise.all([lane(), lane(), lane(), lane()]); clearInterval(tick);
    lastPos = Date.now(); render();
  }
  async function readOrders() {
    // The accounts that actually hold positions (largest first): the biggest accounts are often idle and have no orders at all.
    const size = (l) => l.reduce((t, p) => t + Math.abs(Number(p.positionValue) || 0), 0);
    const active = [...positions.entries()].filter(([, l]) => l.length).sort((x, y) => size(y[1]) - size(x[1])).slice(0, 50).map(([a]) => a);
    for (const a of active.length ? active : uniq('ord')) {
      const o = await info({ type: 'frontendOpenOrders', user: a }, 20);
      if (o) orders.set(a, o.filter((x) => x.isTrigger));
    }
    render();
  }

  // ---- live flow from the trades stream ----
  function connect() {
    try { ws?.close(); } catch { /* closed */ }
    const sock = new WebSocket(WS); ws = sock;
    sock.onopen = () => sock.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin } }));
    sock.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.channel !== 'trades') return;
      for (const t of m.data || []) {
        if (t.coin !== coin || !t.users) continue;
        const v = Number(t.px) * Number(t.sz), now = Date.now();
        (flowOf.get(t.users[0].toLowerCase()) || []).forEach((g) => trades.push([now, g, v]));
        (flowOf.get(t.users[1].toLowerCase()) || []).forEach((g) => trades.push([now, g, -v]));
      }
    };
    sock.onclose = () => { if (ws === sock) setTimeout(() => { if (ws === sock && document.visibilityState === 'visible') connect(); }, 3000); };
  }

  // ---- Sprint 4 §2.2: position changes of the top-profit wallets (15m / 1h / 4h / 24h), and Track Wallet ----
  // Hyperliquid's fills name the position each fill started from, so the position a window ago is the first fill's startPosition in it, and
  // the position now is the account's live one. Read for the 30 largest accounts of the two most profitable tiers, every 3 minutes.
  const SPANS = [['15m', 15], ['1h', 60], ['4h', 240], ['24h', 1440]], MIN_CHANGE = 25_000;
  let span = 60, fills = new Map(), tracked = new Set(), member = null;
  const shortAddr = (a) => `${a.slice(0, 4)}…${a.slice(-2)}`;
  function topWallets() {
    const out = [];
    for (const g of data.groups.filter((x) => x.kind === 'profit').slice(0, 2)) for (const i of g.pos) { const a = `0x${data.wallets[i]}`; if (!out.includes(a)) out.push(a); }
    return out.slice(0, 20);
  }
  let first = true, done = 0;
  async function readFills() {
    const since = Date.now() - 24 * 3600_000;
    for (const a of topWallets()) {
      const f = await info({ type: 'userFillsByTime', user: a, startTime: since, aggregateByTime: true }, 20);
      if (Array.isArray(f)) { fills.set(a, f); await take(Math.min(40, Math.floor(f.length / 20))); }   // Hyperliquid charges 1 more weight per 20 fills returned
      if (!positions.has(a) || first) { const st = await info({ type: 'clearinghouseState', user: a }, 2); if (st) positions.set(a, (st.assetPositions || []).map((p) => p.position)); }
      done++; changes();
    }
    first = false; done = 0; changes();
  }
  /** The window's changes, largest first: { a, coin, prev, now (signed USD), kind, liq, time }. */
  function changeList() {
    const cut = Date.now() - span * 60_000, out = [];
    for (const [a, list] of fills) {
      if (!positions.has(a)) continue;
      const by = new Map();
      for (const f of list) {
        if (f.time < cut || /^@|[/:]/.test(f.coin)) continue;   // spot pairs and builder-dex markets: their positions are not in the account read
        const c = by.get(f.coin);
        if (!c) by.set(f.coin, { first: f, last: f.time, liq: !!f.liquidation });
        else { if (f.time < c.first.time) c.first = f; c.last = Math.max(c.last, f.time); c.liq = c.liq || !!f.liquidation; }
      }
      for (const [coinName, c] of by) {
        const px = Number(mids[coinName]) || Number(c.first.px) || 0, pos = positions.get(a).find((p) => p.coin === coinName);
        const prev = (Number(c.first.startPosition) || 0) * px, now = pos ? (Number(pos.szi) || 0) * px : 0;
        const flip = prev && now && Math.sign(prev) !== Math.sign(now), delta = flip ? Math.abs(prev) + Math.abs(now) : Math.abs(now) - Math.abs(prev);
        if (Math.abs(delta) < MIN_CHANGE && !c.liq) continue;
        const kind = c.liq && !now ? 'liquidated' : !prev ? 'opened' : !now ? 'closed' : flip ? 'flipped' : delta > 0 ? 'added' : 'reduced';
        out.push({ a, coin: coinName, prev, now, delta, kind, liq: c.liq, time: c.last });
      }
    }
    return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, 30);
  }
  function starBtn(a) {
    const on = tracked.has(a), b = el('button', 'co-star' + (on ? ' on' : ''), on ? '★' : '☆');
    b.type = 'button'; b.title = on ? 'Tracked: click to stop tracking' : 'Track this wallet (members, up to 10)';
    b.setAttribute('aria-label', b.title); b.onclick = () => track(a); return b;
  }
  async function track(a) {
    if (member === false) { location.href = '/join?from=track-wallet'; return; }
    const on = tracked.has(a);
    if (!on && tracked.size >= 10) { note('You track 10 wallets already. Remove one first.'); return; }
    const r = await fetch(on ? `/api/me/wallets?key=${a}` : '/api/me/wallets', on ? { method: 'DELETE' } : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: a, value: { label: '' } }) }).catch(() => null);
    if (!r || !r.ok) { const e = r ? await r.json().catch(() => ({})) : {}; note(e.error || 'Could not save. Try again.'); return; }
    if (on) tracked.delete(a); else tracked.add(a);
    note(on ? `Stopped tracking ${shortAddr(a)}.` : `Tracking ${shortAddr(a)}: see it in the Ryuu Terminal's Wallets tab.`);
    $('#co-tracked-h').textContent = `Your tracked wallets (${tracked.size}/10)`;
    changes(); trackedCard();
  }
  function note(t) { const n = $('#co-note'); if (n) { n.textContent = t; clearTimeout(note.t); note.t = setTimeout(() => { n.textContent = ''; }, 6000); } }
  function changes() {
    const box = $('#co-changes'); if (!box || !data) return;
    $('#co-spans').replaceChildren(...SPANS.map(([label, m]) => { const b = el('button', null, label); b.type = 'button'; b.setAttribute('aria-pressed', String(m === span)); b.onclick = () => { span = m; changes(); }; return b; }));
    box.replaceChildren();
    const list = changeList();
    if (!fills.size || (first && !list.length)) { box.append(el('p', 'in-empty', `Reading the top wallets' fills… ${done} of ${topWallets().length}`)); return; }
    if (!list.length) { box.append(el('p', 'in-empty', `No position change of $25k or more by the top-profit wallets in the last ${SPANS.find((x) => x[1] === span)[0]}.`)); return; }
    for (const c of list) {
      const side = (v) => v > 0 ? 'Long' : 'Short', dir = c.now ? side(c.now) : side(c.prev);
      const what = c.kind === 'added' ? `added +${usd(c.delta)} ${c.coin} ${dir}` : c.kind === 'reduced' ? `reduced −${usd(-c.delta)} ${c.coin} ${dir}`
        : c.kind === 'opened' ? `opened ${usd(c.now)} ${c.coin} ${dir}` : c.kind === 'closed' ? `closed ${usd(c.prev)} ${c.coin} ${side(c.prev)}`
        : c.kind === 'flipped' ? `flipped ${c.coin} ${side(c.prev)} → ${side(c.now)}` : `was liquidated on ${c.coin} ${side(c.prev)}`;
      const row = el('div', 'co-chg ' + (c.kind === 'liquidated' ? 'liq' : (c.kind === 'added' || c.kind === 'opened' ? c.now : c.kind === 'flipped' ? c.now : -c.prev) > 0 ? 'up' : 'down'));
      const addr = el('code', null, shortAddr(c.a)); addr.title = c.a;
      row.append(starBtn(c.a), addr, el('span', 'co-what', what), el('small', null, `Prev ${c.prev ? `${usd(c.prev)} ${side(c.prev)}` : '$0'} → Now ${c.now ? `${usd(c.now)} ${side(c.now)}` : '$0'} · ${ago(c.time)}`));
      box.append(row);
    }
  }
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  function trackedCard() {
    const box = $('#co-tracked'); if (!box) return; box.replaceChildren();
    if (member === false) { box.append(el('p', 'in-empty', 'Members can star up to 10 wallets here and follow their opens, closes and liquidations in the Ryuu Terminal.')); return; }
    if (!tracked.size) { box.append(el('p', 'in-empty', 'No tracked wallets yet: press ☆ beside a wallet in the feed above.')); return; }
    for (const a of tracked) { const r = el('div', 'co-chg'), code = el('code', null, a); r.append(starBtn(a), code); box.append(r); }
  }
  async function loadTracked() {
    const r = await fetch('/api/me/wallets', { credentials: 'same-origin' }).catch(() => null);
    member = !!(r && r.ok);
    if (member) { const j = await r.json().catch(() => ({ items: [] })); tracked = new Set((j.items || []).map((x) => x.key)); if (j.readOnly) member = 'review'; }
    $('#co-tracked-h').textContent = `Your tracked wallets${member === true ? ` (${tracked.size}/10)` : ''}`;
    trackedCard(); changes();
  }

  // ---- what the page shows ----
  function render() {
    if (!data) return;
    const px = Number(mids[coin]) || 0, cut = Date.now() - WINDOW;
    trades = trades.filter((t) => t[0] >= cut);
    const table = $('#co-table'); table.replaceChildren();
    const head = el('tr'); ['Group', 'In ' + coin, 'Long', 'Short', 'Bias', 'Avg lev.', 'Flow 15m'].forEach((h) => head.append(el('th', null, h))); table.append(head);
    const stats = [];
    data.groups.forEach((g, gi) => {
      if (!gi || data.groups[gi - 1].kind !== g.kind) { const sec = el('tr', 'co-sec'), c = el('th', null, g.kind === 'profit' ? 'By all-time profit' : 'By account size'); c.colSpan = 7; sec.append(c); table.append(sec); }
      let long = 0, short = 0, nl = 0, ns = 0, lev = 0, levW = 0;
      g.pos.forEach((i) => {
        const p = (positions.get(`0x${data.wallets[i]}`) || []).find((x) => x.coin === coin); if (!p) return;
        const v = Math.abs(Number(p.positionValue) || 0), szi = Number(p.szi) || 0;
        if (szi > 0) { long += v; nl++; } else if (szi < 0) { short += v; ns++; }
        lev += (Number(p.leverage?.value) || 0) * v; levW += v;
      });
      const flow = trades.reduce((s, t) => s + (t[1] === gi ? t[2] : 0), 0), tot = long + short;
      stats[gi] = { g, long, short, flow };
      const tr = el('tr'), name = el('td', null, g.name); name.append(el('small', null, `${g.rule} · ${g.count.toLocaleString()} accounts`));
      const bias = el('td'), bar = el('div', 'in-bias');
      if (tot) { const l = el('i', 'l'), s = el('i', 's'); l.style.width = `${long / tot * 100}%`; s.style.width = `${short / tot * 100}%`; bar.append(l, s); bar.title = `${Math.round(long / tot * 100)}% long`; }
      bias.append(bar); bias.append(el('small', null, tot ? `${Math.round(long / tot * 100)}% long` : '—'));
      tr.append(name, el('td', null, `${nl + ns} of ${g.pos.length}`), el('td', 'in-up', long ? usd(long) : '—'), el('td', 'in-down', short ? usd(short) : '—'), bias,
        el('td', null, levW ? `${(lev / levW).toFixed(1)}x` : '—'), el('td', flow > 0 ? 'in-up' : flow < 0 ? 'in-down' : '', flow ? signed(flow) : '—'));
      table.append(tr);
    });
    flowPane(stats);
    callouts(stats);
    ladder(px);
    const secs = lastPos ? Math.max(0, Math.round((Date.now() - lastPos) / 1000)) : null;
    $('#co-status').textContent = `${coin} ${px ? `$${px.toLocaleString(undefined, { maximumFractionDigits: px < 10 ? 3 : 0 })}` : ''} · ${positions.size} accounts read`
      + `${secs == null ? ', reading…' : ` · Last updated: ${secs < 90 ? `${secs}s` : `${Math.round(secs / 60)} min`} ago`} · live trades ${ws && ws.readyState === 1 ? 'on' : 'connecting'}`
      + ` · wallet groups from ${new Date(data.built).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  }

  // Cohort net flow: each tier's market buys minus sells over the last 15 minutes, as bars either side of zero.
  function flowPane(stats) {
    const box = $('#co-flow'); if (!box) return; box.replaceChildren();
    const max = Math.max(1, ...stats.map((x) => Math.abs(x.flow)));
    stats.forEach((x, i) => {
      if (!i || stats[i - 1].g.kind !== x.g.kind) box.append(el('div', 'co-fsec', x.g.kind === 'profit' ? 'By all-time profit' : 'By account size'));
      const row = el('div', 'co-frow'), neg = el('div', 'co-fneg'), pos = el('div', 'co-fpos'), bar = el('i');
      bar.style.width = `${Math.abs(x.flow) / max * 100}%`; (x.flow < 0 ? neg : pos).append(bar);
      row.append(el('span', 'co-fname', x.g.name), neg, pos, el('b', x.flow > 0 ? 'in-up' : x.flow < 0 ? 'in-down' : '', x.flow ? signed(x.flow) : '—'));
      box.append(row);
    });
  }

  // Divergence callouts: plain statements of when the winning and losing tiers (or the largest and smallest accounts) do opposite things.
  // Descriptions of what the tracked groups did, never a call to buy or sell.
  function callouts(stats) {
    const box = $('#co-calls'); if (!box) return; box.replaceChildren();
    const pick = (...ids) => stats.filter((x) => ids.includes(x.g.id));
    const sum = (l, k) => l.reduce((a, x) => a + x[k], 0);
    const pctLong = (l) => { const t = sum(l, 'long') + sum(l, 'short'); return t >= 500_000 ? sum(l, 'long') / t * 100 : null; };   // too few positions say nothing
    const pairs = [
      { a: pick('printer', 'smart'), b: pick('full', 'giga'), an: 'Winners (Money Printer, Smart Money)', bn: 'Rekt (Full Rekt, Giga-Rekt)', head: ['Winners buy, Rekt sell', 'Winners sell, Rekt buy'] },
      { a: pick('leviathan', 'tidal'), b: pick('fish', 'shrimp'), an: 'The largest accounts (Leviathan, Tidal Whale)', bn: 'the smallest (Fish, Shrimp)', head: ['Large accounts buy, small sell', 'Large accounts sell, small buy'] },
    ];
    const calls = [];
    for (const p of pairs) {
      const fa = sum(p.a, 'flow'), fb = sum(p.b, 'flow'), floor = 25_000;
      if (Math.abs(fa) >= floor && Math.abs(fb) >= floor && Math.sign(fa) !== Math.sign(fb))
        calls.push([fa > 0 ? p.head[0] : p.head[1], `${p.an} ${fa > 0 ? 'bought' : 'sold'} a net ${usd(Math.abs(fa))} of ${coin} in the last 15 minutes; ${p.bn} ${fb > 0 ? 'bought' : 'sold'} ${usd(Math.abs(fb))}.`]);
      const la = pctLong(p.a), lb = pctLong(p.b);
      if (la != null && lb != null && Math.abs(la - lb) >= 20)
        calls.push([`Positioning split: ${Math.round(la)}% vs ${Math.round(lb)}% long`, `${p.an} hold ${coin} positions ${Math.round(la)}% long; ${p.bn} ${Math.round(lb)}% long.`]);
    }
    if (!calls.length) { box.append(el('p', 'in-empty', `No divergence right now: the winning and losing tiers, and the largest and smallest accounts, are not doing opposite things in ${coin} (flow of $25k or more each way, or positioning 20 points or more apart with $500k or more of positions on each side).`)); return; }
    for (const [h, t] of calls) { const c = el('div', 'co-call'); c.append(el('b', null, h), el('span', null, t)); box.append(c); }
  }

  function ladder(px) {
    const box = $('#co-ladder'); box.replaceChildren();
    if (!px) { box.append(el('p', 'in-empty', 'Waiting for the price…')); return; }
    const ROWS = 15, span = px * 0.12, step = span / ROWS, buckets = new Map();
    const add = (price, kind, v) => { const k = Math.round((price - px) / step); if (Math.abs(k) > ROWS || !v) return; const b = buckets.get(k) || { liql: 0, liqs: 0, stop: 0, tp: 0 }; b[kind] += v; buckets.set(k, b); };
    for (const list of positions.values()) for (const p of list) {
      if (p.coin !== coin || !p.liquidationPx) continue;
      add(Number(p.liquidationPx), Number(p.szi) > 0 ? 'liql' : 'liqs', Math.abs(Number(p.positionValue) || 0));
    }
    for (const list of orders.values()) for (const o of list) {
      if (o.coin !== coin) continue;
      const t = Number(o.triggerPx) || Number(o.limitPx), kind = /take profit/i.test(o.orderType) ? 'tp' : /stop/i.test(o.orderType) ? 'stop' : null;
      if (kind) add(t, kind, t * (Number(o.sz) || Number(o.origSz) || 0));
    }
    const max = Math.max(1, ...[...buckets.values()].flatMap((b) => [b.liql + b.liqs, b.stop + b.tp]));
    const w = (v) => `${Math.max(v ? 2 : 0, v / max * 100)}%`;
    for (let k = ROWS; k >= -ROWS; k--) {
      const b = buckets.get(k) || { liql: 0, liqs: 0, stop: 0, tp: 0 }, row = el('div', 'in-row' + (k === 0 ? ' now' : ''));
      const left = el('div', 'left'), right = el('div', 'right'), price = px + k * step;
      [['liql', b.liql], ['liqs', b.liqs]].forEach(([c, v]) => { if (v) { const i = el('i', `k-${c}`); i.style.width = w(v); left.append(i); } });
      [['stop', b.stop], ['tp', b.tp]].forEach(([c, v]) => { if (v) { const i = el('i', `k-${c}`); i.style.width = w(v); right.append(i); } });
      row.title = `$${price.toLocaleString(undefined, { maximumFractionDigits: px < 10 ? 3 : 0 })}: liquidations ${usd(b.liql + b.liqs)}, stops ${usd(b.stop)}, take-profits ${usd(b.tp)}`;
      row.append(left, el('span', 'px', price.toLocaleString(undefined, { maximumFractionDigits: px < 10 ? 3 : 0 })), right);
      box.append(row);
    }
    $('#co-ladder-h').textContent = `Liquidations, stops and take-profits within 12% of ${coin}`;
  }

  function tabs() {
    $('#co-coins').replaceChildren(...COINS.map((c) => {
      const b = el('button', null, c); b.type = 'button'; b.setAttribute('aria-pressed', String(c === coin));
      b.onclick = () => { if (c === coin) return; coin = c; trades = []; tabs(); connect(); render(); }; return b;
    }));
  }

  // Directive 25 §2: the public preview. The server works out the summary and three sample groups (BTC); nothing else is sent.
  async function preview() {
    const root = $('#co');
    [...root.children].forEach((c) => { if (c.id !== 'co-status' && c.id !== 'co-credit') c.hidden = true; });
    const s = await fetch('/api/cohorts', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (!s || !s.ok) { $('#co-status').textContent = 'The live cohort data is being refreshed. Try again in a minute.'; return; }
    const tot = s.summary.long + s.summary.short, lp = tot ? Math.round(s.summary.long / tot * 100) : null;
    $('#co-status').textContent = `BTC · ${s.accounts.toLocaleString()} large accounts read · Last updated: ${new Date(s.at).toLocaleTimeString()} · free preview`;
    const tiles = el('div', 'in-tiles');
    const tile = (k, v, cls) => { const t = el('div', 'in-tile'); t.append(el('span', null, k), el('b', cls || null, v)); return t; };
    tiles.append(tile('Tracked longs · BTC', usd(s.summary.long), 'up'), tile('Tracked shorts · BTC', usd(s.summary.short), 'dn'), tile('Bias', lp == null ? '—' : `${lp}% long`), tile('Wallet groups', String(s.groups)));
    const card = el('div', 'in-card'), table = el('table', 'in-table'), head = el('tr');
    ['Group', 'Holding BTC', 'Long', 'Short', 'Bias'].forEach((h) => head.append(el('th', null, h))); table.append(head);
    s.rows.forEach((g) => {
      const t = g.long + g.short, tr = el('tr'), name = el('td', null, g.name); name.append(el('small', null, `${g.rule} · ${g.count.toLocaleString()} accounts`));
      tr.append(name, el('td', null, `${g.holders} of ${g.sampled}`), el('td', 'in-up', g.long ? usd(g.long) : '—'), el('td', 'in-down', g.short ? usd(g.short) : '—'), el('td', null, t ? `${Math.round(g.long / t * 100)}% long` : '—'));
      table.append(tr);
    });
    const scroll = el('div', 'in-scroll'); scroll.append(table);
    card.append(el('h2', null, 'Positioning by group · BTC · sample'), scroll);
    window.ryuuLock(card, { title: 'Unlock Full Smart Money & Cohorts', text: `You are seeing 3 of ${s.groups} wallet groups, BTC only. Members get every group on BTC, ETH, HYPE and SOL, live flow, position changes of the top-profit wallets, divergence calls, the liquidation, stop and take-profit ladder, and wallet tracking.`, cols: 5, first: 'Group name', cell: '$00.0M' });
    $('#co-status').after(tiles, card);
  }

  async function start() {
    if (!document.getElementById('co')) return;
    if (window.ryuuPreview) return preview();
    data = await fetch('/data/cohorts.json').then((r) => r.ok ? r.json() : null).catch(() => null);
    if (!data) { $('#co-status').textContent = 'The wallet groups could not be loaded. Try again in a minute.'; return; }
    data.groups.forEach((g, gi) => g.flow.forEach((i) => { const a = `0x${data.wallets[i]}`; const l = flowOf.get(a) || []; l.push(gi); flowOf.set(a, l); }));
    tabs(); render(); connect();
    loadTracked();
    if (!mids.BTC) { const m = await info({ type: 'allMids' }, 2); if (m) mids = m; }
    if (!(await fromServer())) { await readFills(); await readPositions(); readOrders(); } else readFills();
    setInterval(() => { if (document.visibilityState === 'visible') readFills(); }, 180_000);
    setInterval(changes, 30_000);
    setInterval(() => { if (document.visibilityState === 'visible') fromServer().then((ok) => { if (!ok && !server && Date.now() - lastPos > 120_000) readPositions(); }); }, 60_000);
    setInterval(() => { if (document.visibilityState === 'visible' && !server) readOrders(); }, 360_000);
    setInterval(render, 5000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (!ws || ws.readyState > 1)) connect(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
