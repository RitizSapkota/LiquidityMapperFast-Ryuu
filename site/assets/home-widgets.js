/* Ryuu Capital (2026-12-07, directive 12 §1.4): free homepage widgets, all read live from public sources and named on the page.
   - Market stress strip: OKX perpetual liquidations over 24h (collected by /api/stress), BTC open interest on Binance and Bybit,
     average funding of BTC, ETH, HYPE and SOL on Bybit (scaled to 8 hours).
   - Wall teaser: the largest resting bid and ask in the Binance BTCUSDT perpetual book (top 1,000 levels).
   - Whale teaser: the latest market orders of $250k or more on Binance perpetuals (BTC, ETH, HYPE, SOL), fills of one order added up.
   Market data, not advice. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  if (!$('hp-stress')) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => { const a = Math.abs(v); return `${v < 0 ? '−' : ''}$${a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : a.toFixed(0)}`; };
  const fund = (v) => v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(4)}%`;
  const json = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const TIER1 = ['BTC', 'ETH', 'HYPE', 'SOL'];
  const tile = (label, big, sub, extra) => { const t = el('div', 'hp-tile'); t.append(el('span', null, label), el('b', null, big)); if (extra) t.append(extra); t.append(el('small', null, sub)); return t; };

  // ---- stress strip ----
  let intervals = null;
  async function stress() {
    const box = $('hp-stress');
    intervals ??= Promise.all(TIER1.map((c) => json(`https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=${c}USDT`).then((j) => +j.result.list[0].fundingInterval || 480).catch(() => 480)));
    const [liq, bOi, bMark, ticks, iv] = await Promise.all([
      json('/api/stress').catch(() => null),
      json('https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT').catch(() => null),
      json('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT').catch(() => null),
      Promise.all(TIER1.map((c) => json(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${c}USDT`).then((j) => j.result.list[0]).catch(() => null))),
      intervals,
    ]);
    const tiles = [];
    if (liq && !liq.error && liq.from) {
      const tot = liq.long + liq.short, full = liq.from <= Date.now() - 86400_000 + 15 * 60_000;
      const span = full ? 'last 24 hours' : `since ${time(liq.from)} (record still filling)`;
      tiles.push(tile('Liquidations · 24h', usd(tot), `OKX perpetuals, BTC ETH HYPE SOL · ${span}`));
      const split = el('div', 'hp-split'), l = el('i', 'l'), s = el('i', 's'); l.style.width = `${tot ? liq.long / tot * 100 : 50}%`; s.style.width = `${tot ? liq.short / tot * 100 : 50}%`; split.append(l, s);
      tiles.push(tile('Longs vs shorts liquidated', tot ? `${Math.round(liq.long / tot * 100)}% longs` : '—', `${usd(liq.long)} longs · ${usd(liq.short)} shorts`, split));
    } else {
      const why = liq?.error ? 'OKX could not be read just now' : 'collecting';
      tiles.push(tile('Liquidations · 24h', '—', `OKX perpetuals · ${why}`), tile('Longs vs shorts liquidated', '—', why));
    }
    const binOi = bOi && bMark ? Number(bOi.openInterest) * Number(bMark.markPrice) : null, byOi = ticks[0] ? Number(ticks[0].openInterestValue) : null;
    tiles.push(tile('BTC open interest', binOi || byOi ? usd((binOi || 0) + (byOi || 0)) : '—', `${[binOi && `Binance ${usd(binOi)}`, byOi && `Bybit ${usd(byOi)}`].filter(Boolean).join(' + ') || 'not read'} (USDT perpetuals)`));
    const f = ticks.map((t, i) => t && t.fundingRate !== '' ? Number(t.fundingRate) * 480 / iv[i] : null), have = f.filter((x) => x != null);
    tiles.push(tile('Average funding · 8h', have.length ? fund(have.reduce((a, b) => a + b, 0) / have.length) : '—', TIER1.map((c, i) => `${c} ${fund(f[i])}`).join(' · ') + ' (Bybit)'));
    box.replaceChildren(...tiles);
  }

  // ---- wall teaser ----
  async function wall() {
    const box = $('hp-wall-body');
    try {
      const [d, m] = await Promise.all([json('https://fapi.binance.com/fapi/v1/depth?symbol=BTCUSDT&limit=1000'), json('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT')]);
      const px = Number(m.markPrice), best = (side) => side.map(([p, q]) => [Number(p), Number(p) * Number(q)]).reduce((a, b) => b[1] > a[1] ? b : a, [0, 0]);
      const row = (label, cls, [p, v]) => { const r = el('div', `hp-row ${cls}`); r.append(el('span', null, label), el('b', null, usd(v)), el('small', null, `at $${p.toLocaleString(undefined, { maximumFractionDigits: 1 })} (${p >= px ? '+' : '−'}${Math.abs((p / px - 1) * 100).toFixed(2)}%)`)); return r; };
      box.replaceChildren(row('Biggest ask', 'dn', best(d.asks)), el('div', 'hp-px', `BTC $${px.toLocaleString(undefined, { maximumFractionDigits: 1 })}`), row('Biggest bid', 'up', best(d.bids)));
      $('hp-wall-note').textContent = `Largest single resting order level within the top 1,000 levels each side · Binance BTCUSDT perpetual · ${time(Date.now())}`;
    } catch (e) { $('hp-wall-note').textContent = 'The Binance order book could not be read just now.'; }
  }

  // ---- whale teaser ----
  const MIN = 250_000, whales = [], pend = new Map(), seen = new Set();
  const add = (coin, buy, px, qty, t) => { const k = `${coin}|${buy}|${t}`, g = pend.get(k) || { coin, buy, t, usd: 0 }; g.usd += px * qty; pend.set(k, g); };
  const flush = (all) => {
    const now = Date.now();
    for (const [k, g] of pend) {
      if (!all && now - g.t < 400) continue; pend.delete(k);
      if (g.usd >= MIN && !seen.has(k)) { seen.add(k); whales.push(g); }
    }
    whales.sort((a, b) => b.t - a.t); whales.length = Math.min(whales.length, 6);
    const list = $('hp-whale-body'); if (!list) return;
    if (!whales.length) { list.replaceChildren(el('p', 'hp-empty', 'Watching for market orders of $250K or more…')); return; }
    list.replaceChildren(...whales.slice(0, 5).map((w) => { const r = el('div', `hp-row ${w.buy ? 'up' : 'dn'}`); r.append(el('span', null, `${w.coin} ${w.buy ? 'buy' : 'sell'}`), el('b', null, usd(w.usd)), el('small', null, time(w.t))); return r; }));
  };
  async function whaleFeed() {
    await Promise.all(TIER1.map((c) => json(`https://fapi.binance.com/fapi/v1/aggTrades?symbol=${c}USDT&limit=1000`).then((a) => a.forEach((x) => add(c, !x.m, Number(x.p), Number(x.q), x.T))).catch(() => {})));
    flush(true);
    const streams = TIER1.map((c) => `${c.toLowerCase()}usdt@aggTrade`).join('/');
    const open = () => {
      const ws = new WebSocket(`wss://fstream.binance.com/market/stream?streams=${streams}`);
      ws.onmessage = (e) => { const d = JSON.parse(e.data).data; if (d && d.e === 'aggTrade') add(d.s.replace(/USDT$/, ''), !d.m, Number(d.p), Number(d.q), d.T); };
      ws.onclose = () => setTimeout(() => { if (document.visibilityState === 'visible') open(); }, 4000);
    };
    open(); setInterval(() => flush(false), 500);
  }

  // ---- ETF card: the latest session's Bitcoin ETF net flow (Farside Investors data, credited) ----
  const etf = () => json('/api/etf?asset=btc').then((r) => {
    const last = r.rows && r.rows[r.rows.length - 1]; if (!last || last.total == null) return;
    const day = new Date(`${last.d}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
    const p = $('hp-etf'); p.textContent = 'BTC, ETH and SOL ETFs. Bitcoin, ' + day + ': ';
    p.append(el('b', last.total >= 0 ? 'hp-up' : 'hp-dn', `${last.total >= 0 ? '+' : '−'}$${Math.abs(last.total).toLocaleString(undefined, { maximumFractionDigits: 1 })}m`), ' net. The last 3 sessions free. ', el('small', null, `Data: ${r.credit?.name || 'Farside Investors'}`));
  }).catch(() => {});

  const start = () => {
    stress().catch(() => {}); wall(); whaleFeed(); etf();
    setInterval(() => { if (document.visibilityState === 'visible') stress().catch(() => {}); }, 60_000);
    setInterval(() => { if (document.visibilityState === 'visible') wall(); }, 15_000);
  };
  // Start when the strip scrolls near the screen, so the hero loads first.
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: '400px' }); io.observe($('hp-stress')); } else start();
})();
