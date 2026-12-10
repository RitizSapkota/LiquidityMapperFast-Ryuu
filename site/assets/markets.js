// Ryuu Capital (2026-12-08, directive 15 §1.2): the public market dashboard, on the homepage (data-mode="home": the top 20 assets) and on
// /markets (data-mode="full"). Four headline cards (open interest, 24h liquidations, the average RSI, the altcoin season index), the
// market pulse (macro, top gainers, open-interest change, top traders' long/short) and the asset table with its filters.
// Everything is free public data read by the visitor's own browser (Bybit, OKX, Hyperliquid, Binance, CoinGecko, alternative.me,
// Frankfurter/ECB), each figure named with its source on the page. Visitors see the first 20 rows; the rest and the advanced filters are
// for signed-in members. Market data, not financial advice.
(function () {
  const root = document.getElementById('mk');
  if (!root) return;
  const FULL = root.dataset.mode === 'full', FREE_ROWS = 20, PAGE = 100;
  const PIN = ['BTC', 'ETH', 'SOL', 'HYPE', 'XAU'];
  const K_HOME = 24, K_FULL = 60;   // coins whose 5-minute candles and open-interest history are read (by 24h volume)
  const STABLE = /^(USDT|USDC|DAI|USDE|FDUSD|TUSD|PYUSD|USDS|USD1|USDD|BUSD|RLUSD|USDP|GUSD|FRAX|LUSD|SUSD|USDX|EURC|USD0|USDTB|BFUSD|USDG)$/;
  const WRAPPED = /^(WBTC|WETH|STETH|WSTETH|WEETH|CBBTC|RETH|METH|EZETH|RSETH|WBETH|BTCB|LBTC|SOLVBTC|CLBTC|JITOSOL|MSOL|BNSOL|JUPSOL)$/;
  const CATS = [['', 'Categories'], ['layer-1', 'Layer 1'], ['layer-2', 'Layer 2'], ['decentralized-finance-defi', 'DeFi'], ['artificial-intelligence', 'AI'],
    ['real-world-assets-rwa', 'Real-world assets'], ['gaming', 'Gaming'], ['decentralized-exchange', 'DEX'], ['oracle', 'Oracles'], ['liquid-staking-tokens', 'Liquid staking']];
  const PILL_CAT = { memes: 'meme-token', eth: 'ethereum-ecosystem', sol: 'solana-ecosystem', bsc: 'binance-smart-chain' };

  // ---------- helpers ----------
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const json = (u, o) => fetch(u, o).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  const ok = (v) => v != null && Number.isFinite(v);
  const usd = (v) => !ok(v) ? '—' : Math.abs(v) >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`;
  const pct = (v, d = 2) => !ok(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`;
  const px = (v) => !ok(v) ? '—' : v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : v >= 1 ? v.toFixed(v >= 100 ? 2 : 3) : v.toPrecision(4);
  const tone = (v) => !ok(v) || v === 0 ? '' : v > 0 ? 'up' : 'dn';
  const span = (cls, text) => el('span', cls, text);
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private mode */ } },
  };
  async function cached(key, ms, fn) {
    const c = store.get(key);
    if (c && Date.now() - c.t < ms) return c.v;
    try { const v = await fn(); store.set(key, { t: Date.now(), v }); return v; } catch (e) { if (c) return c.v; throw e; }
  }
  async function pool(items, n, fn) {
    const out = new Array(items.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => new Promise((r) => setTimeout(r, 400)).then(() => fn(items[k]))).catch(() => null); } }));
    return out;
  }
  const bare = (coin) => coin.replace(/^(1000000|100000|10000|1000)(?=[A-Z])/, '');   // 1000PEPE → PEPE, for the market-cap lookup
  function rsi(closes, n = 14) {
    if (closes.length < n + 2) return null;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = closes[i] - closes[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n;
    for (let i = n + 1; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; }
    return l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }

  // ---------- state ----------
  const S = { rows: [], by: {}, member: false, filter: 'all', cat: '', catSet: null, spot: null, q: '', sort: 'vol', dir: -1, shown: PAGE,
    fav: new Set(store.get('ryuu-mk-fav') || []), adv: { vol: 0, oi: 0, fund: 'any' }, advOpen: false, liq: null, kpi: {}, pulse: {} };

  // ---------- data ----------
  const types = () => cached('ryuu-mk-types-v1', 86400e3, async () => {
    const j = await json('https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000');
    const m = {};
    for (const x of j.result.list) if (x.quoteCoin === 'USDT' && x.contractType === 'LinearPerpetual' && x.status === 'Trading') m[x.baseCoin] = x.symbolType || '';
    return m;
  });
  const caps = () => cached('ryuu-mk-caps-v1', 10 * 60e3, async () => {
    const j = await json('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1');
    const m = {};
    for (const c of j) { const s = String(c.symbol).toUpperCase(); if (!m[s]) m[s] = { mc: c.market_cap, r: c.market_cap_rank }; }
    return m;
  });
  const category = (id) => cached(`ryuu-mk-cat-${id}`, 60 * 60e3, async () => {
    const j = await json(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=${encodeURIComponent(id)}&order=market_cap_desc&per_page=250&page=1`);
    return j.map((c) => String(c.symbol).toUpperCase());
  });

  async function loadTickers() {
    const [ty, tk, okx, hl, cg] = await Promise.all([
      types(),
      json('https://api.bybit.com/v5/market/tickers?category=linear'),
      json('https://www.okx.com/api/v5/public/open-interest?instType=SWAP').catch(() => null),
      json('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"metaAndAssetCtxs"}' }).catch(() => null),
      caps().catch(() => ({})),
    ]);
    const okxOi = {};
    for (const d of okx?.data || []) { const m = /^([A-Z0-9]+)-USDT?-SWAP$/.exec(d.instId); if (m) okxOi[m[1]] = (okxOi[m[1]] || 0) + Number(d.oiUsd || 0); }
    const hlOi = {};
    if (Array.isArray(hl)) hl[0].universe.forEach((u, i) => { const c = hl[1][i]; if (c) hlOi[u.name] = Number(c.openInterest) * Number(c.markPx); });
    const rows = [];
    for (const t of tk.result.list) {
      if (!t.symbol.endsWith('USDT')) continue;
      const coin = t.symbol.slice(0, -4);
      if (!(coin in ty)) continue;
      const fh = Number(t.fundingIntervalHour) || 8, by = Number(t.openInterestValue) || 0, ox = okxOi[coin] || 0, h = hlOi[coin] || 0;
      const prev = S.by[coin] || {};
      const cap = cg[bare(coin)];
      rows.push({ ...prev, coin, type: ty[coin], price: Number(t.lastPrice), chg: Number(t.price24hPcnt) * 100, fund: t.fundingRate === '' ? null : Number(t.fundingRate) * 100 * 8 / fh,
        vol: Number(t.turnover24h), oi: by + ox + h, oiSplit: { bybit: by, okx: ox, hl: h }, mc: cap && ok(cap.mc) && cap.mc > 0 ? cap.mc : null, rank: cap ? cap.r : null });
    }
    S.rows = rows; S.by = Object.fromEntries(rows.map((r) => [r.coin, r]));
  }

  // The 5-minute candles of the busiest coins: their 5m, 30m and 4h change, their 24h volume against the 24h before, their hourly RSI.
  async function loadCandles() {
    const K = FULL ? K_FULL : K_HOME;
    const list = [...new Set([...PIN.filter((c) => S.by[c]), ...[...S.rows].filter((r) => r.type === '' || r.type === 'innovation').sort((a, b) => b.vol - a.vol).map((r) => r.coin)])].slice(0, K);
    await pool(list, 6, async (coin) => {
      const j = await json(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${coin}USDT&interval=5&limit=576`);
      const k = j.result.list.slice().reverse(), c = k.map((x) => Number(x[4])), tv = k.map((x) => Number(x[6])), n = c.length, last = c[n - 1];
      const ch = (b) => n > b ? (last / c[n - 1 - b] - 1) * 100 : null;
      const sum = (a, b) => tv.slice(a, b).reduce((s, x) => s + x, 0);
      const hourly = []; for (let i = n - 1; i >= 0; i -= 12) hourly.unshift(c[i]);
      Object.assign(S.by[coin], { c5: ch(1), c30: ch(6), c4h: ch(48), volChg: n >= 576 ? (sum(288, 576) / Math.max(1, sum(0, 288)) - 1) * 100 : null, rsi: rsi(hourly) });
    });
    // Open interest history (Bybit): 5m, 30m, 4h from the 5-minute record, 1h and 24h from the hourly one.
    const oiList = [...new Set([...list, ...view().slice(0, FREE_ROWS).map((r) => r.coin)])];
    await pool(oiList, 6, async (coin) => {
      const [a, b] = await Promise.all([
        json(`https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${coin}USDT&intervalTime=5min&limit=49`),
        json(`https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${coin}USDT&intervalTime=1h&limit=25`),
      ]);
      const f = (l, i) => { const x = l[i]; return x ? Number(x.openInterest) : null; };
      const ch = (l, i) => { const now = f(l, 0), then = f(l, i); return ok(now) && ok(then) && then > 0 ? (now / then - 1) * 100 : null; };
      const A = a.result.list, B = b.result.list;
      Object.assign(S.by[coin], { o5: ch(A, 1), o30: ch(A, 6), o4h: ch(A, 48), oi1h: ch(B, 1), oi24h: ch(B, 24) });
    });
  }

  // The altcoin season index: of the 50 biggest coins by market cap (stablecoins and wrapped coins left out) listed on Bybit, the share
  // that did better than Bitcoin over the last 90 days. 75 or more is called altcoin season, 25 or less Bitcoin season.
  const altSeason = () => cached('ryuu-mk-alt-v1', 6 * 3600e3, async () => {
    const j = await json('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1');
    const alts = j.map((c) => String(c.symbol).toUpperCase()).filter((s) => s !== 'BTC' && !STABLE.test(s) && !WRAPPED.test(s) && S.by[s]).slice(0, 50);
    const ret = async (coin) => { const k = (await json(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${coin}USDT&interval=D&limit=91`)).result.list; return k.length >= 91 ? Number(k[0][4]) / Number(k[90][4]) - 1 : null; };
    const btc = await ret('BTC');
    const r = await pool(alts, 6, ret);
    const have = r.filter(ok);
    return { index: Math.round(have.filter((x) => x > btc).length / Math.max(1, have.length) * 100), n: have.length };
  });

  async function loadPulse() {
    const [glob, fng, fx, liq, lsB, lsO] = await Promise.all([
      json('https://api.coingecko.com/api/v3/global').catch(() => null),
      json('https://api.alternative.me/fng/?limit=2').catch(() => null),
      json('https://api.frankfurter.dev/v1/latest?base=USD&symbols=CAD,SEK,CHF').catch(() => null),
      json('/api/stress').catch(() => null),
      Promise.all(['BTC', 'ETH', 'SOL'].map((c) => json(`https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${c}USDT&period=5m&limit=1`).then((j) => Number(j[0].longShortRatio)).catch(() => null))),
      json('/api/longshort').catch(() => null),
    ]);
    S.liq = liq && !liq.error && liq.from ? liq : null;
    const P = S.pulse;
    P.btcd = glob?.data?.market_cap_percentage?.btc ?? null; P.ethd = glob?.data?.market_cap_percentage?.eth ?? null;
    P.fng = fng?.data?.[0] ? { v: Number(fng.data[0].value), label: fng.data[0].value_classification, prev: Number(fng.data[1]?.value) } : null;
    // DXY from its six currencies (the ICE formula): euro, yen and pound live from Bybit, the Canadian dollar, krona and franc from the ECB's
    // daily reference rates (Frankfurter). Those three weigh 17% of the index, so the figure tracks the published one closely.
    const fxRow = (s) => S.by[s];
    const eur = fxRow('EURUSD'), jpy = fxRow('USDJPY'), gbp = fxRow('GBPUSD');
    if (eur && jpy && gbp && fx?.rates) {
      const dxy = (e, j, g) => 50.14348112 * e ** -0.576 * j ** 0.136 * g ** -0.119 * fx.rates.CAD ** 0.091 * fx.rates.SEK ** 0.042 * fx.rates.CHF ** 0.036;
      const now = dxy(eur.price, jpy.price, gbp.price), then = dxy(eur.price / (1 + eur.chg / 100), jpy.price / (1 + jpy.chg / 100), gbp.price / (1 + gbp.chg / 100));
      P.dxy = { v: now, chg: (now / then - 1) * 100 };
    } else P.dxy = null;
    P.ls = ['BTC', 'ETH', 'SOL'].map((c, i) => ({ coin: c, binance: lsB[i], okx: lsO?.okx?.[c]?.ratio ?? null }));
  }

  // ---------- filters ----------
  function view() {
    let list = S.rows;
    const f = S.filter;
    if (f === 'crypto') list = list.filter((r) => r.type === '' || r.type === 'innovation');
    else if (f === 'tradfi') list = list.filter((r) => ['stock', 'ETF', 'commodity', 'forex'].includes(r.type));
    else if (f === 'spot') list = S.spot ? list.filter((r) => S.spot[r.coin]).map((r) => ({ ...r, ...S.spot[r.coin], fund: null, oi: null, oi1h: null, oi24h: null, spotRow: true })) : [];
    else if (f === 'fav') list = list.filter((r) => S.fav.has(r.coin));
    else if (S.catSet && (f === 'cat' || PILL_CAT[f])) list = list.filter((r) => S.catSet.has(bare(r.coin)));
    if (S.q) { const q = S.q.toUpperCase(); list = list.filter((r) => r.coin.includes(q)); }
    if (S.member && (S.adv.vol || S.adv.oi || S.adv.fund !== 'any')) list = list.filter((r) => r.vol >= S.adv.vol * 1e6 && (!S.adv.oi || (r.oi || 0) >= S.adv.oi * 1e6) && (S.adv.fund === 'any' || (S.adv.fund === 'pos' ? r.fund > 0 : r.fund < 0)));
    const key = S.sort, dir = S.dir;
    list = [...list].sort((a, b) => { const x = a[key], y = b[key]; if (!ok(x) && !ok(y)) return 0; if (!ok(x)) return 1; if (!ok(y)) return -1; return (x - y) * dir; });
    if (key === 'vol' && dir === -1 && !S.q) { const pin = PIN.map((c) => list.find((r) => r.coin === c)).filter(Boolean); list = [...pin, ...list.filter((r) => !PIN.includes(r.coin))]; }
    return list;
  }

  // ---------- render ----------
  const kpiBox = el('div', 'mk-kpis'), pulseBox = el('div', 'mk-pulse'), tableHead = el('div', 'mk-bar'), tableBox = el('div', 'mk-tablewrap'), gateBox = el('div', 'mk-gate'), noteBox = el('p', 'fine mk-note');
  root.append(kpiBox, pulseBox, tableHead, tableBox, gateBox, noteBox);

  function card(label, big, sub, extra, cls) { const c = el('div', 'mk-kpi' + (cls ? ` ${cls}` : '')); c.append(span('mk-k', label), el('b', 'mk-big', big)); if (extra) c.append(extra); c.append(el('small', null, sub)); return c; }
  function gauge(v, lo, hi, labels) {
    const svgNS = 'http://www.w3.org/2000/svg', s = document.createElementNS(svgNS, 'svg'); s.setAttribute('viewBox', '0 0 120 66'); s.setAttribute('class', 'mk-gauge');
    const arc = (a0, a1, cls) => { const p = document.createElementNS(svgNS, 'path'), r = 50, cx = 60, cy = 60, rad = (a) => Math.PI * (1 - a);
      p.setAttribute('d', `M ${cx + r * Math.cos(rad(a0))} ${cy - r * Math.sin(rad(a0))} A ${r} ${r} 0 0 1 ${cx + r * Math.cos(rad(a1))} ${cy - r * Math.sin(rad(a1))}`); p.setAttribute('class', cls); s.append(p); };
    arc(0, lo / 100, 'g-dn'); arc(lo / 100, hi / 100, 'g-mid'); arc(hi / 100, 1, 'g-up');
    if (ok(v)) { const a = Math.PI * (1 - v / 100), n = document.createElementNS(svgNS, 'line'); n.setAttribute('x1', '60'); n.setAttribute('y1', '60'); n.setAttribute('x2', String(60 + 40 * Math.cos(a))); n.setAttribute('y2', String(60 - 40 * Math.sin(a))); n.setAttribute('class', 'g-needle'); s.append(n); }
    const w = el('div', 'mk-gwrap'); w.append(s); if (labels) { const l = el('div', 'mk-glabels'); l.append(span(null, labels[0]), span(null, labels[1])); w.append(l); } return w;
  }

  function renderKpis() {
    const tot = S.rows.reduce((s, r) => s + (r.oi || 0), 0), sp = S.rows.reduce((a, r) => ({ b: a.b + r.oiSplit.bybit, o: a.o + r.oiSplit.okx, h: a.h + r.oiSplit.hl }), { b: 0, o: 0, h: 0 });
    const cards = [card('Total open interest', usd(tot), `Bybit ${usd(sp.b)} · OKX ${usd(sp.o)} · Hyperliquid ${usd(sp.h)}`)];
    // Ryuu (2026-12-10): the homepage's stress tiles (home-widgets.js) already show the liquidations, read from the same record at another
    // moment, so two cards disagreed; there this slot is the 24h volume. The full Markets page keeps its liquidation card.
    if (!FULL) {
      const v = S.rows.reduce((s, x) => s + (x.vol || 0), 0);
      cards.push(card('Volume · 24h', usd(v), `${S.rows.length} perpetuals, Bybit`));
    } else if (S.liq) {
      const t = S.liq.long + S.liq.short, bar = el('div', 'mk-split'), l = el('i', 'l'), s = el('i', 's');
      l.style.width = `${t ? S.liq.long / t * 100 : 50}%`; s.style.width = `${t ? S.liq.short / t * 100 : 50}%`; bar.append(l, s);
      const filling = S.liq.from > Date.now() - 86400_000 + 15 * 60_000;
      cards.push(card('Liquidations · 24h', usd(t), `Longs ${usd(S.liq.long)} · shorts ${usd(S.liq.short)} · OKX, BTC ETH HYPE SOL${filling ? ' · record still filling' : ''}`, bar));
    } else cards.push(card('Liquidations · 24h', '—', 'OKX perpetuals · collecting'));
    const r = S.rows.map((x) => x.rsi).filter(ok), avg = r.length ? r.reduce((a, b) => a + b, 0) / r.length : null;
    cards.push(card('Average RSI (14, 1h)', ok(avg) ? avg.toFixed(1) : '…', ok(avg) ? `${avg >= 70 ? 'Overbought' : avg <= 30 ? 'Oversold' : 'Neutral'} · ${r.length} busiest perpetuals (Bybit)` : 'Reading candles…', gauge(avg, 30, 70, ['30', '70']), 'mk-has-gauge'));
    const a = S.kpi.alt;
    cards.push(card('Altcoin season index', a ? `${a.index}` : '…', a ? `${a.index >= 75 ? 'Altcoin season' : a.index <= 25 ? 'Bitcoin season' : 'Neither'} · ${a.n} top coins vs BTC, 90 days` : 'Reading 90 days of prices…', gauge(a ? a.index : null, 25, 75, ['BTC', 'ALT']), 'mk-has-gauge'));
    kpiBox.replaceChildren(...cards);
  }

  function tabs(name, opts, cur, on) { const t = el('div', 'mk-tabs'); opts.forEach(([v, l]) => { const b = el('button', 'mk-tab' + (v === cur ? ' on' : ''), l); b.type = 'button'; b.onclick = () => on(v); t.append(b); }); return t; }
  const pulseTab = { g: 'c5', o: 'o5' };
  function renderPulse() {
    const P = S.pulse, col = (title, body, foot) => { const c = el('div', 'mk-col'); c.append(el('h3', null, title), ...body); if (foot) c.append(el('p', 'mk-src', foot)); return c; };
    const line = (name, val, sub, t) => { const r = el('div', 'mk-line'); r.append(span('n', name), el('b', t || '', val), span('s', sub || '')); return r; };
    const xau = S.by.XAU;
    const macro = [
      line('Gold (XAU)', xau ? `$${px(xau.price)}` : '—', xau ? pct(xau.chg) : '', xau ? tone(xau.chg) : ''),
      line('DXY', P.dxy ? P.dxy.v.toFixed(2) : '—', P.dxy ? pct(P.dxy.chg) : '', P.dxy ? tone(P.dxy.chg) : ''),
      line('BTC dominance', ok(P.btcd) ? `${P.btcd.toFixed(1)}%` : '—', ok(P.ethd) ? `ETH ${P.ethd.toFixed(1)}%` : ''),
      line('Fear & Greed', P.fng ? String(P.fng.v) : '—', P.fng ? `${P.fng.label}${ok(P.fng.prev) ? ` · yesterday ${P.fng.prev}` : ''}` : ''),
    ];
    const ranked = (key) => S.rows.filter((r) => ok(r[key])).sort((a, b) => b[key] - a[key]).slice(0, 5);
    const gl = ranked(pulseTab.g).map((r) => line(r.coin, pct(r[pulseTab.g]), `$${px(r.price)}`, tone(r[pulseTab.g])));
    // Ryuu (2026-12-10): only coins whose price change was read too (stock perps got open interest but no candles: "price —"), with the price.
    const pk = { o5: 'c5', o30: 'c30', o4h: 'c4h' }[pulseTab.o];
    const oi = S.rows.filter((r) => ok(r[pulseTab.o]) && ok(r[pk])).sort((a, b) => b[pulseTab.o] - a[pulseTab.o]).slice(0, 5)
      .map((r) => line(r.coin, pct(r[pulseTab.o]), `$${px(r.price)} · price ${pct(r[pk])}`, tone(r[pulseTab.o])));
    const ls = (P.ls || []).map((x) => {
      const row = el('div', 'mk-ls'), lp = (v) => ok(v) ? v / (1 + v) * 100 : null;
      row.append(span('n', x.coin));
      for (const [venue, v] of [['Binance', x.binance], ['OKX', x.okx]]) {
        const cell = el('div', 'mk-lsbar'), b = el('div', 'mk-split'), l = el('i', 'l'), s = el('i', 's'), p = lp(v);
        l.style.width = `${ok(p) ? p : 50}%`; s.style.width = `${ok(p) ? 100 - p : 50}%`; b.append(l, s);
        cell.append(span('v', `${venue} ${ok(v) ? v.toFixed(2) : '—'}`), b); row.append(cell);
      }
      return row;
    });
    const tf = [['c5', '5m'], ['c30', '30m'], ['c4h', '4h']], tfo = [['o5', '5m'], ['o30', '30m'], ['o4h', '4h']];
    const g = col('Top gainers', [tabs('g', tf, pulseTab.g, (v) => { pulseTab.g = v; renderPulse(); }), ...(gl.length ? gl : [el('p', 'hp-empty', 'Reading candles…')])], `${FULL ? K_FULL : K_HOME} busiest perpetuals, Bybit`);
    const o = col('Open interest change', [tabs('o', tfo, pulseTab.o, (v) => { pulseTab.o = v; renderPulse(); }), ...(oi.length ? oi : [el('p', 'hp-empty', 'Reading open interest…')])], 'Biggest rise, Bybit');
    pulseBox.replaceChildren(
      col('Macro', macro, 'Gold and FX: Bybit · DXY computed from its six currencies (ECB rates for CAD, SEK, CHF) · dominance: CoinGecko · Fear & Greed: alternative.me'),
      g, o,
      col('Top traders long/short', ls.length ? ls : [el('p', 'hp-empty', 'Reading ratios…')], 'Position ratio of the top traders, Binance and OKX (5m). Above 1: more long.'));
  }

  const COLS = [
    ['rank', '#'], ['coin', 'Asset'], ['price', 'Price'], ['chg', '24h %'], ['fund', 'Funding 8h'], ['vol', 'Vol 24h'], ['volChg', 'Vol 24h %'],
    ['mc', 'Market cap'], ['oi', 'Open interest'], ['oi1h', 'OI 1h %'], ['oi24h', 'OI 24h %'], ['liq', 'Liq 24h'], ['go', ''],
  ];
  const PILLS = [['all', 'All'], ['crypto', 'Crypto'], ['tradfi', 'TradFi'], ['spot', 'Spot'], ['cat', null], ['memes', 'Memes'], ['eth', 'ETH'], ['sol', 'SOL'], ['bsc', 'BSC'], ['fav', '★ Favorites'], ['adv', 'Filters']];

  async function setFilter(f) {
    if (f === 'adv') { S.advOpen = !S.advOpen; renderTable(); return; }
    S.filter = f; S.shown = PAGE; S.catSet = null;
    const id = f === 'cat' ? S.cat : PILL_CAT[f];
    renderTable(true);
    if (id) { try { S.catSet = new Set(await category(id)); } catch { S.catSet = new Set(); } }
    if (f === 'spot' && !S.spot) {
      try {
        const j = await json('https://api.bybit.com/v5/market/tickers?category=spot'), m = {};
        for (const t of j.result.list) if (t.symbol.endsWith('USDT')) m[t.symbol.slice(0, -4)] = { price: Number(t.lastPrice), chg: Number(t.price24hPcnt) * 100, vol: Number(t.turnover24h) };
        S.spot = m;
      } catch { S.spot = {}; }
    }
    renderTable();
  }

  function renderBar() {
    const pills = el('div', 'mk-pills');
    for (const [id, label] of PILLS) {
      if (id === 'cat') {
        const s = el('select', 'mk-pill mk-sel' + (S.filter === 'cat' ? ' on' : '')); s.setAttribute('aria-label', 'Category');
        CATS.forEach(([v, l]) => { const o = el('option', null, l); o.value = v; if (v === S.cat) o.selected = true; s.append(o); });
        s.onchange = () => { S.cat = s.value; if (S.cat) setFilter('cat'); else setFilter('all'); };
        pills.append(s); continue;
      }
      const b = el('button', 'mk-pill' + ((id === 'adv' ? S.advOpen : S.filter === id) ? ' on' : ''), label); b.type = 'button'; b.onclick = () => setFilter(id); pills.append(b);
    }
    const q = el('input', 'mk-search'); q.type = 'search'; q.placeholder = 'Search'; q.value = S.q; q.setAttribute('aria-label', 'Search assets');
    q.oninput = () => { S.q = q.value.trim(); S.shown = PAGE; renderRows(); };
    pills.append(q);
    const parts = [pills];
    if (S.advOpen) {
      const box = el('div', 'mk-adv');
      if (!S.member) {
        box.append(el('p', null, 'Advanced filters (minimum volume and open interest, funding side) and the full list of every perpetual are for members.'));
        const a = el('a', 'btn btn-sm btn-ghost', 'Sign In'); a.href = '/members'; const j = el('a', 'btn btn-sm btn-primary', 'Become a Member'); j.href = '/join'; box.append(a, document.createTextNode(' '), j);
      } else {
        const num = (label, key) => { const l = el('label', null, label), i = el('input'); i.type = 'number'; i.min = '0'; i.value = String(S.adv[key] || ''); i.placeholder = '0'; i.oninput = () => { S.adv[key] = Number(i.value) || 0; renderRows(); }; l.append(i); return l; };
        const fl = el('label', null, 'Funding '), fs = el('select');
        [['any', 'Any'], ['pos', 'Positive'], ['neg', 'Negative']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; if (v === S.adv.fund) o.selected = true; fs.append(o); });
        fs.onchange = () => { S.adv.fund = fs.value; renderRows(); }; fl.append(fs);
        box.append(num('Min volume 24h ($M) ', 'vol'), num('Min open interest ($M) ', 'oi'), fl);
      }
      parts.push(box);
    }
    tableHead.replaceChildren(...parts);
  }

  let tbody = null;
  function renderTable(loading) {
    renderBar();
    const t = el('table', 'mk-table'), thead = el('thead'), tr = el('tr');
    COLS.forEach(([k, l]) => {
      const th = el('th', k === 'coin' ? 'l' : '', l);
      if (!['rank', 'go', 'liq'].includes(k)) { th.classList.add('sort'); if (S.sort === k) th.classList.add('on'); th.onclick = () => { if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = k === 'coin' ? 1 : -1; } renderTable(); }; if (S.sort === k) th.textContent = `${l} ${S.dir < 0 ? '▾' : '▴'}`; }
      tr.append(th);
    });
    thead.append(tr); tbody = el('tbody'); t.append(thead, tbody); tableBox.replaceChildren(t);
    if (loading && (S.filter === 'spot' || S.filter === 'cat' || PILL_CAT[S.filter])) { tbody.append(Object.assign(el('tr'), { innerHTML: `<td colspan="${COLS.length}" class="mk-wait">Loading…</td>` })); gateBox.replaceChildren(); return; }
    renderRows();
  }

  function renderRows() {
    if (!tbody) return;
    const list = view(), cap = !S.member || !FULL ? FREE_ROWS : S.shown, rows = list.slice(0, cap);
    const liqOf = (coin) => { const c = S.liq?.coins?.[coin]; return c ? c.long + c.short : null; };
    tbody.replaceChildren(...rows.map((r, i) => {
      const tr = el('tr'), td = (v, cls) => { const d = el('td', cls || '', v); tr.append(d); return d; };
      td(String(i + 1), 'mk-rank');
      const a = el('td', 'l mk-asset'), star = el('button', 'mk-star' + (S.fav.has(r.coin) ? ' on' : ''), S.fav.has(r.coin) ? '★' : '☆');
      star.type = 'button'; star.title = 'Favorite'; star.onclick = () => { S.fav.has(r.coin) ? S.fav.delete(r.coin) : S.fav.add(r.coin); store.set('ryuu-mk-fav', [...S.fav]); renderRows(); };
      a.append(star, el('b', null, r.coin)); if (r.type && r.type !== 'innovation') a.append(span('mk-tag', r.type === 'commodity' ? 'TradFi' : r.type)); tr.append(a);
      td(px(r.price)); td(pct(r.chg), tone(r.chg)); td(ok(r.fund) ? `${r.fund.toFixed(4)}%` : '—', tone(r.fund)); td(usd(r.vol)); td(pct(r.volChg, 1), tone(r.volChg));
      td(usd(r.mc)); td(usd(r.oi)); td(pct(r.oi1h), tone(r.oi1h)); td(pct(r.oi24h), tone(r.oi24h)); td(usd(liqOf(r.coin)));
      const go = el('td', 'mk-go'), link = el('a', null, 'Open in Terminal →'); link.href = `/terminal/?coin=${encodeURIComponent(r.coin)}`; go.append(link); tr.append(go);
      return tr;
    }));
    if (!rows.length) tbody.append(Object.assign(el('tr'), { innerHTML: `<td colspan="${COLS.length}" class="mk-wait">${S.filter === 'fav' ? 'Star an asset (☆) to keep it here.' : 'No assets match.'}</td>` }));
    const more = list.length - rows.length, g = [];
    if (more > 0 && !S.member) {
      g.push(el('p', null, `${more} more assets, every column sortable, with advanced filters, for members.`));
      const a = el('a', 'btn btn-sm btn-ghost', 'Sign In'); a.href = '/members'; const j = el('a', 'btn btn-sm btn-primary', 'Become a Member'); j.href = '/join';
      g.push(a, document.createTextNode(' '), j);
      if (!FULL) { const m = el('a', 'btn btn-sm btn-ghost', 'All markets →'); m.href = '/markets'; g.push(document.createTextNode(' '), m); }
    } else if (more > 0 && !FULL) { const m = el('a', 'btn btn-sm btn-primary', `All ${list.length} markets →`); m.href = '/markets'; g.push(m); }
    else if (more > 0) { const b = el('button', 'btn btn-sm btn-ghost', `Show ${Math.min(PAGE, more)} more`); b.type = 'button'; b.onclick = () => { S.shown += PAGE; renderRows(); }; g.push(b); }
    gateBox.replaceChildren(...g); gateBox.hidden = !g.length;
  }

  noteBox.textContent = 'Prices, funding (shown per 8 hours), volume and open interest: Bybit USDT perpetuals; open interest adds OKX and Hyperliquid. Market cap: CoinGecko. '
    + 'Changes over 5m, 30m, 4h and the RSI: Bybit 5-minute candles of the busiest coins; OI 1h and 24h: Bybit open-interest history. Liquidations: OKX, tracked for BTC, ETH, HYPE and SOL. Market data, not financial advice.';

  // ---------- run ----------
  // Ryuu (2026-12-10): a "Live · updated 12s ago" line, so the page shows it is moving (prices every 30 s, changes and OI every minute).
  const liveBox = el('p', 'mk-live'); root.prepend(liveBox);
  let updated = 0;
  function stamp() { updated = Date.now(); showStamp(); }
  function showStamp() {
    if (!updated) return;
    const s = Math.max(0, Math.round((Date.now() - updated) / 1000)), late = s > 90;
    liveBox.classList.toggle('late', late);
    liveBox.replaceChildren(el('i'), span(null, late ? `Paused · last update ${Math.round(s / 60)} min ago` : `Live · updated ${s}s ago`));
  }
  let started = false, tick = null;
  async function start() {
    if (started) return; started = true;
    kpiBox.append(el('p', 'hp-empty', 'Reading the markets…'));
    fetch('/api/account', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : null).catch(() => null).then((a) => { S.member = !!(a && (a.signedIn || a.owner)); renderRows(); });
    try { await loadTickers(); } catch { kpiBox.replaceChildren(el('p', 'hp-empty', 'The exchanges could not be read just now. Retrying in a minute.')); started = false; setTimeout(start, 60e3); return; }
    renderKpis(); renderTable();
    await loadPulse().catch(() => {}); renderKpis(); renderPulse();
    await loadCandles().catch(() => {}); renderKpis(); renderPulse(); renderRows();
    altSeason().then((a) => { S.kpi.alt = a; renderKpis(); }).catch(() => {});
    stamp(); setInterval(showStamp, 1000);
    let n = 0;
    tick = setInterval(async () => {
      if (document.hidden) return;
      n++;
      await loadTickers().catch(() => {});
      if (n % 2 === 0) await loadPulse().catch(() => {});
      if (n % 2 === 0) await loadCandles().catch(() => {});
      renderKpis(); renderPulse(); renderRows(); stamp();
    }, 30e3);
  }
  // On the homepage it starts when scrolled near, so the first screen loads first.
  if (FULL || !('IntersectionObserver' in window)) start();
  else { const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: '600px' }); io.observe(root); }
})();
