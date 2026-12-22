// Ryuu Capital product pages (2026-12-07, directive 11 §5): Whale Tracker, Economic Calendar, Market Heatmap, Asset Compare and Historical
// Returns. One script, chosen by <main data-product="…">. Every number comes from a public source named on the page, read in the visitor's
// browser: Binance spot market data (data-api.binance.vision), Binance USDⓈ-M, Bybit and Hyperliquid public data, the official release
// schedules of the Federal Reserve and the US Bureau of Labor Statistics, and the released figures behind them (/api/macro: BLS and New York Fed). Nothing is estimated or filled in. Market data, not advice.
(function () {
  'use strict';
  var main = document.querySelector('main[data-product]'); if (!main) return;
  var root = document.getElementById('app');
  var h = function (tag, props) { var n = Object.assign(document.createElement(tag), props || {}); for (var i = 2; i < arguments.length; i++) { var k = arguments[i]; if (k != null && k !== false) n.append(k); } return n; };
  var SVG = 'http://www.w3.org/2000/svg';
  var TOUCH = window.matchMedia('(hover: none)').matches;   // a phone or tablet: the hints say tap, not hover
  var s = function (tag, attrs) { var n = document.createElementNS(SVG, tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); return n; };
  var BIN = 'https://data-api.binance.vision/api/v3/';
  var COINS = ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'TRX', 'AVAX', 'LINK', 'SUI', 'TON', 'DOT', 'LTC', 'BCH', 'NEAR', 'APT', 'UNI', 'PEPE', 'SHIB', 'ICP', 'ETC', 'FIL', 'ATOM', 'ARB', 'OP', 'INJ', 'HBAR', 'XLM', 'AAVE', 'SEI', 'TIA', 'WIF', 'RENDER', 'FET', 'ENA', 'ONDO', 'TAO', 'WLD', 'JUP'];
  var usd = function (v) { var a = Math.abs(v); return (v < 0 ? '−' : '') + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(0)); };
  var pct = function (v, d) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d == null ? 1 : d) + '%'; };
  // Directive 15 §2.2: the theme's own rising and falling colours (in a terminal tab, the terminal's), mixed in by how far the market moved.
  var cssv = function (name, fallback) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; };
  var tone = function (v, max) { var a = Math.min(1, Math.abs(v) / (max || 10)); return 'color-mix(in srgb, ' + cssv(v >= 0 ? '--up' : '--down', v >= 0 ? '#26b57a' : '#e05252') + ' ' + Math.round((0.15 + a * 0.6) * 100) + '%, transparent)'; };
  var status = function (t, bad) { var p = h('p', { className: 'in-status' + (bad ? ' bad' : ''), textContent: t }); return p; };
  var getJSON = function (u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error('the data source answered ' + r.status); return r.json(); }); };

  // ---------------- Market Heatmap ----------------
  // Directive 12 §1.1. Price changes over 1h, 4h and 24h and spot volume: Binance spot rolling-window tickers. Open interest and funding:
  // Bybit USDT perpetuals (one tickers call; funding scaled to 8 hours with each contract's own funding interval). BTC, ETH, HYPE and SOL
  // always lead, as their own row of large tiles above the map. Click any tile to open the coin in the terminal.
  var TIER1 = ['BTC', 'ETH', 'HYPE', 'SOL'];
  var perpSym = function (c) { return c === 'PEPE' ? '1000PEPEUSDT' : c === 'SHIB' ? 'SHIB1000USDT' : c + 'USDT'; };
  var fund = function (v) { return v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(4) + '%'; };
  var price = function (p) { return p == null ? '—' : '$' + p.toLocaleString(undefined, { maximumFractionDigits: p < 0.01 ? 7 : p < 1 ? 5 : p < 100 ? 3 : 2 }); };
  function heatmap() {
    var sizeBy = 'vol', colourBy = '24h', data = null, intervals = null;
    var SIZE = { vol: '24h Volume', oi: 'Open Interest' }, COLOUR = { '1h': '1h', '4h': '4h', '24h': '24h', fund: 'Funding' };
    var bar = h('div', { className: 'pr-ctrls' }), sizeG = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Size by' }), colG = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Colour by' });
    bar.append(h('span', { className: 'pr-lab', textContent: 'Size' }), sizeG, h('span', { className: 'pr-lab', textContent: 'Colour' }), colG);
    var pills = function (g, map, get, set) { g.replaceChildren.apply(g, Object.keys(map).map(function (k) { return h('button', { type: 'button', textContent: map[k], ariaPressed: String(get() === k), onclick: function () { set(k); pills(g, map, get, set); paint(); } }); })); };
    pills(sizeG, SIZE, function () { return sizeBy; }, function (k) { sizeBy = k; }); pills(colG, COLOUR, function () { return colourBy; }, function (k) { colourBy = k; });
    // Directive 22 §5.3 (2026-12-09): a colour-scale legend for the pill chosen, and a docked inspector strip above the map in place of the
    // floating box that covered the tiles around it and the menus.
    var legend = h('div', { className: 'pr-legend', ariaLive: 'polite' });
    var hint = function () { tip.replaceChildren(h('small', { textContent: TOUCH ? 'Tap a tile to open its chart' : 'Hover or tab to a tile to read it here · click to open its chart' })); };
    var note = status('Loading market data…'), top = h('div', { className: 'pr-tier1' }), box = h('div', { className: 'pr-heat' }), tip = h('div', { className: 'pr-inspect', role: 'status' });
    hint();
    root.append(bar, legend, note, tip, top, box, h('p', { className: 'in-credit', textContent: 'Tiles: 41 large coins; BTC, ETH, HYPE and SOL always shown on top. Size: 24-hour spot volume (Binance) or open interest (Bybit USDT perpetuals), on a square-root scale so small coins stay readable. Colour: price change over 1h, 4h or 24h (Binance spot), or the current funding rate scaled to 8 hours (Bybit). Click a tile to open it in the terminal. Data: Binance and Bybit public market data, refreshed every minute.' }));
    var val = function (it) { return colourBy === 'fund' ? it.f : it['c' + colourBy]; };
    var colour = function (it) { var v = val(it); return v == null ? cssv('--panel', '#1a1f24') : tone(v, colourBy === 'fund' ? 0.0005 : colourBy === '1h' ? 2 : colourBy === '4h' ? 5 : 10); };
    var label = function (it) { var v = val(it); return v == null ? '—' : colourBy === 'fund' ? fund(v) : pct(v, 2); };
    var span = function () { return colourBy === 'fund' ? 0.0005 : colourBy === '1h' ? 2 : colourBy === '4h' ? 5 : 10; };
    var paintLegend = function () {
      var m = span(), lab = function (v) { return colourBy === 'fund' ? fund(v) : pct(v, 0); };
      var ramp = h('i', { className: 'pr-ramp' }); ramp.style.background = 'linear-gradient(90deg, ' + tone(-m, m) + ', ' + tone(-m / 2, m) + ', ' + cssv('--panel', '#1a1f24') + ', ' + tone(m / 2, m) + ', ' + tone(m, m) + ')';
      legend.replaceChildren(h('span', { className: 'pr-lab', textContent: colourBy === 'fund' ? 'Funding (8h)' : colourBy + ' change' }), h('em', { textContent: lab(-m) }), ramp, h('em', { textContent: '+' === lab(m)[0] ? lab(m) : '+' + lab(m).replace(/^\+/, '') }));
    };
    // A coin the terminal does not carry says so here instead of opening another coin's chart.
    var go = function (c) { window.ryuuCoin.carried(c).then(function (ok) { if (ok === false) { tip.replaceChildren(h('b', { textContent: c }), h('small', { textContent: 'Not in the terminal yet, so there is no chart to open' })); return; } location.href = window.ryuuCoin.href(c); }); };
    var showTip = function (e, it) {
      tip.replaceChildren(h('b', { textContent: it.name + ' · ' + price(it.px) }),
        h('span', {}, '1h ', h('em', { className: it.c1h >= 0 ? 'up' : 'dn', textContent: it.c1h == null ? '—' : pct(it.c1h, 2) }), ' · 4h ', h('em', { className: it.c4h >= 0 ? 'up' : 'dn', textContent: it.c4h == null ? '—' : pct(it.c4h, 2) }), ' · 24h ', h('em', { className: it.c24h >= 0 ? 'up' : 'dn', textContent: pct(it.c24h, 2) })),
        h('span', { textContent: '24h volume (spot) ' + usd(it.vol) }), h('span', { textContent: 'Open interest ' + (it.oi == null ? '—' : usd(it.oi)) }), h('span', { textContent: 'Funding (8h) ' + fund(it.f) }), h('small', { textContent: 'Click to open its chart' }));
    };
    var hook = function (n, it) { n.addEventListener('mousemove', function (e) { showTip(e, it); }); n.addEventListener('mouseleave', hint); n.addEventListener('focus', function (e) { showTip(e, it); }); n.addEventListener('blur', hint); n.addEventListener('click', function () { go(it.name); }); n.tabIndex = 0; n.setAttribute('role', 'link'); n.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(it.name); }); return n; };
    var paint = function () {
      paintLegend();
      if (!data) return;
      top.replaceChildren.apply(top, TIER1.map(function (c) { var it = data.find(function (x) { return x.name === c; }); if (!it) return h('div', { className: 'pr-t1', textContent: c + ': no data' });
        return hook(h('div', { className: 'pr-t1', style: 'background:' + colour(it) }, h('b', { textContent: c }), h('strong', { textContent: label(it) }), h('span', { textContent: price(it.px) }), h('small', { textContent: (sizeBy === 'oi' ? 'OI ' + (it.oi == null ? '—' : usd(it.oi)) : 'Vol ' + usd(it.vol)) + ' · funding ' + fund(it.f) })), it); }));
      var items = data.map(function (it) { return Object.assign({}, it, { v: sizeBy === 'oi' ? it.oi || 0 : it.vol }); }).filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
      var W = box.clientWidth || 900, H = Math.max(360, Math.round(W * 0.55));
      box.style.height = H + 'px'; box.replaceChildren();
      squarify(items, 0, 0, W, H).forEach(function (t) {
        var big = t.w > 70 && t.h > 44, it = data.find(function (x) { return x.name === t.it.name; });
        box.append(hook(h('div', { className: 'pr-tile', style: 'left:' + t.x + 'px;top:' + t.y + 'px;width:' + Math.max(0, t.w - 2) + 'px;height:' + Math.max(0, t.h - 2) + 'px;background:' + colour(it), ariaLabel: it.name + ' ' + label(it) },
          h('b', { textContent: it.name }), big ? h('span', { textContent: label(it) }) : null, big && t.h > 64 ? h('small', { textContent: usd(sizeBy === 'oi' ? it.oi : it.vol) }) : null), it));
      });
      var miss = data.filter(function (x) { return sizeBy === 'oi' && !x.oi; }).map(function (x) { return x.name; });
      note.textContent = 'Size: ' + SIZE[sizeBy] + ' · colour: ' + (colourBy === 'fund' ? 'funding (8h)' : colourBy + ' change') + ' · updated ' + new Date(data.at).toLocaleTimeString() + (miss.length ? ' · no Bybit perpetual for ' + miss.join(', ') : '');
      note.classList.remove('bad');
    };
    var syms = encodeURIComponent(JSON.stringify(COINS.map(function (c) { return c + 'USDT'; })));
    var load = function () {
      Promise.all([
        getJSON(BIN + 'ticker/24hr?symbols=' + syms),
        getJSON(BIN + 'ticker?type=MINI&windowSize=1h&symbols=' + syms).catch(function () { return []; }),
        getJSON(BIN + 'ticker?type=MINI&windowSize=4h&symbols=' + syms).catch(function () { return []; }),
        getJSON('https://api.bybit.com/v5/market/tickers?category=linear').then(function (j) { return j.result.list; }).catch(function () { return []; }),
        intervals || getJSON('https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000').then(function (j) { var m = {}; j.result.list.forEach(function (x) { m[x.symbol] = +x.fundingInterval || 480; }); return (intervals = m); }).catch(function () { return {}; }),
      ]).then(function (r) {
        var chg = function (list, sym) { var x = list.find(function (y) { return y.symbol === sym; }); return x && +x.openPrice ? (+x.lastPrice / +x.openPrice - 1) * 100 : null; };
        var perp = {}; r[3].forEach(function (x) { perp[x.symbol] = x; });
        data = r[0].map(function (t) {
          var name = t.symbol.replace(/USDT$/, ''), p = perp[perpSym(name)], iv = r[4][perpSym(name)] || 480;
          return { name: name, px: +t.lastPrice, vol: +t.quoteVolume, c24h: +t.priceChangePercent, c1h: chg(r[1], t.symbol), c4h: chg(r[2], t.symbol), oi: p ? +p.openInterestValue : null, f: p && p.fundingRate !== '' ? +p.fundingRate * 480 / iv : null };
        }).filter(function (x) { return x.vol > 0; });
        data.at = Date.now(); paint();
      }).catch(function (e) { note.textContent = 'Could not load market data: ' + e.message + '. Retrying in a minute.'; note.classList.add('bad'); });
    };
    load(); setInterval(load, 60000); addEventListener('resize', function () { clearTimeout(paint.t); paint.t = setTimeout(paint, 300); });
  }
  /** Squarified treemap (Bruls, Huizing, van Wijk): tiles near square, area by value. */
  function squarify(items, x, y, w, h) {
    items = items.map(function (i) { return Object.assign({}, i, { v: Math.sqrt(i.v), vol: i.v }); });
    var total = items.reduce(function (a, i) { return a + i.v; }, 0), scale = w * h / total, out = [], rest = items.slice();
    var worst = function (row, side) { var sum = row.reduce(function (a, r) { return a + r.v * scale; }, 0), mx = 0, mn = Infinity; row.forEach(function (r) { var a = r.v * scale; mx = Math.max(mx, a); mn = Math.min(mn, a); }); return Math.max(side * side * mx / (sum * sum), sum * sum / (side * side * mn)); };
    while (rest.length) {
      var side = Math.min(w, h), row = [rest.shift()];
      while (rest.length && worst(row.concat(rest[0]), side) <= worst(row, side)) row.push(rest.shift());
      var area = row.reduce(function (a, r) { return a + r.v * scale; }, 0), thick = area / side, off = 0;
      row.forEach(function (r) { var len = r.v * scale / thick; if (w >= h) out.push({ it: r, x: x, y: y + off, w: thick, h: len }); else out.push({ it: r, x: x + off, y: y, w: len, h: thick }); off += len; });
      if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    }
    return out.map(function (t) { return { it: t.it, x: Math.round(t.x), y: Math.round(t.y), w: Math.round(t.w), h: Math.round(t.h) }; });
  }

  // ---------------- Historical Returns ----------------
  function returns() {
    // Directive 22 §5.4 (2026-12-09): the returns workbench. Monthly or quarterly, a drill-down of any cell (open, close, high, low and the
    // deepest fall from a high inside the period, from daily candles), any Binance coin by search, BTC / ETH / HYPE / SOL side by side, and
    // the average, median and share of up periods as bars under the matrix.
    var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], Q = ['Q1', 'Q2', 'Q3', 'Q4'];
    var coin = 'BTC', view = 'month', stat = 'avg', compareOn = false, cache = {};
    var tabs = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Coin' }), viewG = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Period' });
    var search = h('input', { type: 'search', className: 'pr-search', placeholder: 'Any coin: e.g. LINK', ariaLabel: 'Search a coin', maxLength: 12 });
    var cmp = h('button', { type: 'button', className: 'pr-cmp', textContent: 'Compare BTC · ETH · HYPE · SOL', ariaPressed: 'false' });
    var note = status('Loading monthly candles…'), wrap = h('div', { className: 'pr-tablewrap' }), drill = h('div', { className: 'pr-inspect', role: 'status' });
    var statG = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Statistic' }), chart = h('div', { className: 'pr-statchart' });
    root.append(h('div', { className: 'pr-ctrls' }, tabs, search, h('span', { className: 'pr-lab', textContent: 'Period' }), viewG, cmp), note, drill, wrap,
      h('div', { className: 'pr-ctrls' }, h('span', { className: 'pr-lab', textContent: 'By ' + 'period' }), statG), chart,
      h('p', { className: 'in-credit', textContent: 'Each cell: the change from the period\'s first price to its last on Binance spot (USDT pair), so history starts when Binance listed the pair (BTC: August 2017). The running period is marked * and left out of the averages. Drill-down highs, lows and the deepest fall come from Binance daily candles.' }));
    var hintDrill = function () { drill.replaceChildren(h('small', { textContent: TOUCH ? 'Tap a cell for its open, close, high and low, and the deepest fall inside the period' : 'Hover a cell for its open, close, high and low · click it for the deepest fall inside the period' })); };
    hintDrill();
    var pillsOf = function (g, map, get, set) { g.replaceChildren.apply(g, Object.keys(map).map(function (k) { return h('button', { type: 'button', textContent: map[k], ariaPressed: String(get() === k), onclick: function () { set(k); pillsOf(g, map, get, set); render(); } }); })); };
    pillsOf(viewG, { month: 'Monthly', quarter: 'Quarterly' }, function () { return view; }, function (k) { view = k; });
    pillsOf(statG, { avg: 'Average', med: 'Median', win: 'Win rate' }, function () { return stat; }, function (k) { stat = k; });
    var load = function (c) {
      if (cache[c]) return Promise.resolve(cache[c]);
      return getJSON(BIN + 'klines?symbol=' + c + 'USDT&interval=1M&limit=1000').then(function (k) { if (!k.length) throw new Error('no ' + c + '/USDT market on Binance'); return (cache[c] = k); });
    };
    // Periods of a coin: { y, i (month or quarter index), o, hi, lo, c, t0, t1, r, running }.
    var periods = function (k) {
      var now = new Date(), out = {};
      k.forEach(function (c) {
        var d = new Date(c[0]), y = d.getUTCFullYear(), m = d.getUTCMonth(), i = view === 'quarter' ? Math.floor(m / 3) : m, key = y + '-' + i;
        var p = out[key] || (out[key] = { y: y, i: i, o: +c[1], hi: -Infinity, lo: Infinity, c: +c[4], t0: c[0], t1: c[6] });
        p.hi = Math.max(p.hi, +c[2]); p.lo = Math.min(p.lo, +c[3]); p.c = +c[4]; p.t1 = c[6];
        p.running = y === now.getUTCFullYear() && (view === 'quarter' ? i === Math.floor(now.getUTCMonth() / 3) : m === now.getUTCMonth());
      });
      Object.keys(out).forEach(function (key) { var p = out[key]; p.r = (p.c / p.o - 1) * 100; });
      return out;
    };
    var stats = function (P, n) {
      var res = [];
      for (var i = 0; i < n; i++) {
        var vals = Object.keys(P).map(function (key) { return P[key]; }).filter(function (p) { return p.i === i && !p.running; }).map(function (p) { return p.r; });
        var so = vals.slice().sort(function (a, b) { return a - b; });
        res.push({ n: vals.length, avg: vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null,
          med: so.length ? (so.length % 2 ? so[(so.length - 1) / 2] : (so[so.length / 2 - 1] + so[so.length / 2]) / 2) : null,
          win: vals.length ? vals.filter(function (v) { return v > 0; }).length / vals.length * 100 : null });
      }
      return res;
    };
    var px = function (v) { return '$' + v.toLocaleString(undefined, { maximumFractionDigits: v < 1 ? 5 : v < 100 ? 3 : 2 }); };
    var showCell = function (c, p) {
      drill.replaceChildren(h('b', { textContent: c + ' · ' + (view === 'quarter' ? Q[p.i] : M[p.i]) + ' ' + p.y + (p.running ? ' (so far)' : '') }),
        h('span', {}, 'Change ', h('em', { className: p.r >= 0 ? 'up' : 'dn', textContent: pct(p.r, 2) })),
        h('span', { textContent: 'Open ' + px(p.o) }), h('span', { textContent: 'Close ' + px(p.c) }), h('span', { textContent: 'High ' + px(p.hi) }), h('span', { textContent: 'Low ' + px(p.lo) }),
        h('span', { className: 'pr-dd', textContent: 'Deepest fall: click the cell' }));
    };
    // The deepest fall from a running high inside the period, from its daily candles (a high, then a later low).
    var drawdown = function (c, p) {
      var dd = drill.querySelector('.pr-dd'); if (dd) dd.textContent = 'Deepest fall: reading daily candles…';
      getJSON(BIN + 'klines?symbol=' + c + 'USDT&interval=1d&startTime=' + p.t0 + '&endTime=' + p.t1 + '&limit=100').then(function (k) {
        var peak = -Infinity, worst = 0;
        k.forEach(function (d) { peak = Math.max(peak, +d[2]); worst = Math.min(worst, (+d[3] / peak - 1) * 100); });
        var el = drill.querySelector('.pr-dd'); if (el) { el.replaceChildren('Deepest fall inside the period ', h('em', { className: 'dn', textContent: pct(worst, 2) })); }
      }).catch(function (e) { var el = drill.querySelector('.pr-dd'); if (el) el.textContent = 'Deepest fall: could not read daily candles (' + e.message + ')'; });
    };
    var cell = function (c, p) {
      var td = h('td', { textContent: pct(p.r) + (p.running ? '*' : ''), style: 'background:' + tone(p.r, view === 'quarter' ? 50 : 30), tabIndex: 0 });
      td.addEventListener('mouseenter', function () { showCell(c, p); }); td.addEventListener('focus', function () { showCell(c, p); });
      td.addEventListener('click', function () { showCell(c, p); drawdown(c, p); });
      td.addEventListener('keydown', function (e) { if (e.key === 'Enter') { showCell(c, p); drawdown(c, p); } });
      return td;
    };
    var bars = function (series) {
      // series: [{ name, colour, values: [number|null] }], one bar group per period.
      var n = (view === 'quarter' ? Q : M).length, W = 900, H = 220, pad = 34, all = [];
      series.forEach(function (s) { s.values.forEach(function (v) { if (v != null) all.push(v); }); });
      var lo = stat === 'win' ? 0 : Math.min(0, Math.min.apply(null, all.concat([0]))), hi = stat === 'win' ? 100 : Math.max(0, Math.max.apply(null, all.concat([0])));
      if (hi === lo) hi = lo + 1;
      var y = function (v) { return pad / 2 + (hi - v) / (hi - lo) * (H - pad); }, gw = (W - pad) / n, bw = Math.max(3, (gw - 8) / series.length);
      var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'pr-bars', role: 'img', 'aria-label': (stat === 'win' ? 'Win rate' : stat === 'med' ? 'Median' : 'Average') + ' by ' + view });
      svg.append(s('line', { x1: pad, x2: W, y1: y(stat === 'win' ? 50 : 0), y2: y(stat === 'win' ? 50 : 0), stroke: 'currentColor', 'stroke-opacity': '0.35', 'stroke-dasharray': stat === 'win' ? '4 3' : '' }));
      for (var i = 0; i < n; i++) {
        var gx = pad + i * gw + 4;
        series.forEach(function (sr, j) {
          var v = sr.values[i]; if (v == null) return;
          var base = stat === 'win' ? 0 : 0, top = Math.min(y(v), y(base)), ht = Math.max(1, Math.abs(y(v) - y(base)));
          var r = s('rect', { x: gx + j * bw, y: top, width: Math.max(2, bw - 2), height: ht, fill: series.length > 1 ? sr.colour : (stat === 'win' ? (v >= 50 ? cssv('--up', '#26b57a') : cssv('--down', '#e05252')) : (v >= 0 ? cssv('--up', '#26b57a') : cssv('--down', '#e05252'))), rx: 2 });
          var tt = s('title', {}); tt.textContent = sr.name + ' · ' + (view === 'quarter' ? Q[i] : M[i]) + ': ' + (stat === 'win' ? Math.round(v) + '% of periods up' : pct(v, 2)); r.append(tt); svg.append(r);
        });
        var t = s('text', { x: gx + (gw - 8) / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': '12', fill: 'currentColor' }); t.textContent = (view === 'quarter' ? Q : M)[i]; svg.append(t);
      }
      [lo, hi].forEach(function (v) { var t = s('text', { x: 2, y: y(v) + 4, 'font-size': '11', fill: 'currentColor', 'fill-opacity': '0.7' }); t.textContent = stat === 'win' ? Math.round(v) + '%' : pct(v, 0); svg.append(t); });
      var key = series.length > 1 ? h.apply(null, ['div', { className: 'pr-key' }].concat(series.map(function (sr) { var i = h('i'); i.style.background = sr.colour; return h('span', {}, i, sr.name); }))) : null;
      chart.replaceChildren(svg); if (key) chart.append(key);
    };
    var render = function () {
      var cols = view === 'quarter' ? Q : M;
      tabs.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(!compareOn && b.textContent === coin)); });
      cmp.setAttribute('aria-pressed', String(compareOn));
      var list = compareOn ? ['BTC', 'ETH', 'HYPE', 'SOL'] : [coin], PAL = ['--gold', '--ui', '--accent', '--down'];
      note.textContent = 'Loading ' + list.join(', ') + '…'; note.classList.remove('bad');
      Promise.all(list.map(function (c) { return load(c).then(function (k) { return { c: c, P: periods(k) }; }, function (e) { return { c: c, error: e.message }; }); })).then(function (got) {
        var ok = got.filter(function (g) { return !g.error; });
        if (!ok.length) { note.textContent = 'Could not load ' + list.join(', ') + ': ' + got[0].error; note.classList.add('bad'); wrap.replaceChildren(); chart.replaceChildren(); return; }
        var head = h('tr', {}, h('th', { textContent: compareOn ? 'Coin' : 'Year' })); cols.forEach(function (m) { head.append(h('th', { textContent: m })); }); if (!compareOn) head.append(h('th', { textContent: 'Year' }));
        var body = h('tbody'), series = [];
        if (!compareOn) {
          var g = ok[0], P = g.P, years = {};
          Object.keys(P).forEach(function (key) { (years[P[key].y] = years[P[key].y] || []).push(P[key]); });
          Object.keys(years).sort().reverse().forEach(function (yv) {
            var tr = h('tr', {}, h('th', { textContent: yv })), row = years[yv], first = null, last = null;
            for (var i = 0; i < cols.length; i++) { var p = row.find(function (x) { return x.i === i; }); if (!p) { tr.append(h('td', { className: 'pr-na' })); continue; } first = first || p; last = p; tr.append(cell(g.c, p)); }
            var yr = first ? (last.c / first.o - 1) * 100 : null;
            tr.append(yr == null ? h('td') : h('td', { className: 'pr-year', textContent: pct(yr, 0), style: 'background:' + tone(yr, 150) }));
            body.append(tr);
          });
          var st = stats(P, cols.length);
          [['Average', 'avg'], ['Median', 'med'], ['Win rate', 'win']].forEach(function (r) {
            var tr = h('tr', { className: 'pr-avg' }, h('th', { textContent: r[0] }));
            st.forEach(function (x) { var v = x[r[1]]; tr.append(h('td', { textContent: v == null ? '' : r[1] === 'win' ? Math.round(v) + '% (' + x.n + ')' : pct(v), style: v == null || r[1] === 'win' ? '' : 'background:' + tone(v, 30) })); });
            tr.append(h('td')); body.append(tr);
          });
          series.push({ name: g.c, colour: cssv('--gold', '#d4a72c'), values: st.map(function (x) { return x[stat]; }) });
        } else {
          ok.forEach(function (g, j) {
            var st = stats(g.P, cols.length), tr = h('tr', {}, h('th', { textContent: g.c }));
            st.forEach(function (x) { var v = x[stat]; tr.append(h('td', { textContent: v == null ? '' : stat === 'win' ? Math.round(v) + '%' : pct(v), style: v == null || stat === 'win' ? '' : 'background:' + tone(v, 30), title: x.n + ' periods' })); });
            body.append(tr);
            series.push({ name: g.c, colour: cssv(PAL[j], ['#d4a72c', '#3b9eff', '#36d6e7', '#e05252'][j]), values: st.map(function (x) { return x[stat]; }) });
          });
        }
        wrap.replaceChildren(h('table', { className: 'pr-table' }, h('thead', {}, head), body));
        bars(series);
        var miss = got.filter(function (g) { return g.error; }).map(function (g) { return g.c + ' (' + g.error + ')'; });
        note.textContent = (compareOn ? 'BTC, ETH, HYPE and SOL: ' + (stat === 'win' ? 'share of up ' : stat === 'med' ? 'median ' : 'average ') + view + 's' : coin + '/USDT ' + (view === 'quarter' ? 'quarterly' : 'monthly') + ' returns') + ' · * period still running' + (miss.length ? ' · not loaded: ' + miss.join(', ') : '') + '. Past returns say nothing certain about future ones.';
      });
    };
    ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP', 'BNB', 'DOGE'].forEach(function (c) { tabs.append(h('button', { type: 'button', textContent: c, onclick: function () { coin = c; compareOn = false; hintDrill(); render(); } })); });
    cmp.onclick = function () { compareOn = !compareOn; hintDrill(); render(); };
    search.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var c = search.value.trim().toUpperCase().replace(/[-/]?(USDT|USD)$/, '');
      if (!/^[A-Z0-9]{2,12}$/.test(c)) { note.textContent = 'Type a coin symbol, e.g. LINK.'; note.classList.add('bad'); return; }
      coin = c; compareOn = false; hintDrill(); render();
    });
    render();
  }

  // ---------------- Asset Compare ----------------
  // Directive 12 §1.2: 24h / 7d / 30d / 90d / YTD (plus 1Y and Max), BTC vs ETH vs HYPE vs SOL by default, a crosshair that reads every line
  // at the pointer, and a table of how each did against BTC and against the group. Binance spot candles; finer candles for short ranges.
  function compare() {
    var LIST = COINS.slice(0, 24), PAL = ['--gold', '--ui', '--accent', '--down', '--muted'], chosen = ['BTC', 'ETH', 'HYPE', 'SOL'], range = '90d';
    var RANGES = { '24h': ['15m', 96], '7d': ['1h', 168], '30d': ['4h', 180], '90d': ['1d', 90], 'YTD': ['1d', 0], '1Y': ['1d', 365], 'Max': ['1d', 1000] };
    var chips = h('div', { className: 'pr-chips', role: 'group', ariaLabel: 'Coins (2 to 5)' }), ranges = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Range' });
    var note = status(''), card = h('div', { className: 'in-card pr-cmp' }), svg = s('svg', { class: 'pr-chart', role: 'img', 'aria-label': 'Price change of the chosen coins' }), legend = h('div', { className: 'pr-legend' }), read = h('div', { className: 'pr-read', hidden: true });
    var tableWrap = h('div', { className: 'pr-tablewrap' });
    card.append(svg, read, legend);
    root.append(h('p', { className: 'muted', textContent: 'Pick 2 to 5 coins. Each line is the % change from the start of the range, so coins at very different prices sit on one scale. Move over the chart to read every line at one moment.' }), chips, ranges, note, card,
      h('h2', { className: 'pr-h2', textContent: 'Relative performance' }), tableWrap,
      h('p', { className: 'in-credit', textContent: 'Candles of each coin\'s USDT pair on Binance spot: 15-minute for 24h, hourly for 7d, 4-hour for 30d, daily beyond. "vs BTC" and "vs group" are differences in percentage points. Max drawdown: the deepest fall from a high inside the range, on candle closes. Past performance says nothing certain about the future. Data: Binance (public market data).' }));
    var paintChips = function () { chips.replaceChildren.apply(chips, LIST.map(function (c) { var on = chosen.indexOf(c) >= 0; return h('button', { type: 'button', textContent: c, className: on ? 'on' : '', ariaPressed: String(on), style: on ? 'border-color:var(' + PAL[chosen.indexOf(c) % PAL.length] + ');color:var(' + PAL[chosen.indexOf(c) % PAL.length] + ')' : '', onclick: function () { if (on) { if (chosen.length <= 2) { note.textContent = 'Keep at least 2 coins.'; return; } chosen.splice(chosen.indexOf(c), 1); } else { if (chosen.length >= 5) { note.textContent = 'Up to 5 coins: remove one first.'; return; } chosen.push(c); } paintChips(); load(); } }); })); };
    Object.keys(RANGES).forEach(function (k) { ranges.append(h('button', { type: 'button', textContent: k, ariaPressed: String(k === range), onclick: function () { range = k; ranges.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.textContent === k)); }); load(); } })); });
    var fmtT = function (t, iv) { return new Date(t).toLocaleString(undefined, iv === '1d' ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
    var drawn = null;
    var load = function () {
      note.textContent = 'Loading…'; var want = chosen.slice(), r = RANGES[range], iv = r[0], q;
      if (range === 'YTD') { var y0 = Date.UTC(new Date().getUTCFullYear(), 0, 1); q = '&startTime=' + y0 + '&limit=1000'; } else q = '&limit=' + r[1];
      Promise.all(want.map(function (c) { return getJSON(BIN + 'klines?symbol=' + c + 'USDT&interval=' + iv + q).then(function (k) { return { c: c, k: k }; }); })).then(function (sets) {
        if (want.join() !== chosen.join()) return;
        sets = sets.filter(function (x) { return x.k.length > 1; });
        if (sets.length < 2) { note.textContent = 'Not enough history for that range.'; return; }
        // Common start: the latest first candle among them, so every line starts at 0% at the same moment.
        var start = Math.max.apply(null, sets.map(function (x) { return x.k[0][0]; })), late = sets.some(function (x) { return x.k[0][0] < start; });
        var series = sets.map(function (x, j) { var k = x.k.filter(function (c) { return c[0] >= start; }), base = +k[0][1]; return { c: x.c, col: cssv(PAL[chosen.indexOf(x.c)] || PAL[j % PAL.length], '#F0A030'), pts: k.map(function (c) { return [c[0], (+c[4] / base - 1) * 100]; }) }; });
        var W = svg.clientWidth || 900, H = 380, pad = { l: 48, r: 12, t: 12, b: 24 }, t0 = start, t1 = Math.max.apply(null, series.map(function (x) { return x.pts[x.pts.length - 1][0]; }));
        var all = [].concat.apply([], series.map(function (x) { return x.pts.map(function (p) { return p[1]; }); })), lo = Math.min(0, Math.min.apply(null, all)), hi = Math.max(0, Math.max.apply(null, all));
        var X = function (t) { return pad.l + (W - pad.l - pad.r) * (t - t0) / Math.max(1, t1 - t0); }, Y = function (v) { return pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / Math.max(1e-9, hi - lo)); };
        svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.replaceChildren();
        for (var i = 0; i <= 4; i++) { var v = lo + (hi - lo) * i / 4; svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), class: 'pr-grid' })); var tx = s('text', { x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'pr-axis' }); tx.textContent = pct(v, 0); svg.append(tx); }
        svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(0), y2: Y(0), class: 'pr-zero' }));
        [t0, (t0 + t1) / 2, t1].forEach(function (t, j) { var tx = s('text', { x: X(t), y: H - 6, 'text-anchor': ['start', 'middle', 'end'][j], class: 'pr-axis' }); tx.textContent = fmtT(t, iv); svg.append(tx); });
        legend.replaceChildren();
        series.forEach(function (x) {
          svg.append(s('path', { d: x.pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join(''), fill: 'none', stroke: x.col, 'stroke-width': 1.8 }));
          var last = x.pts[x.pts.length - 1][1];
          legend.append(h('span', {}, h('i', { style: 'background:' + x.col }), x.c + ' ', h('b', { textContent: pct(last), className: last >= 0 ? 'up' : 'dn' })));
        });
        // Crosshair layer: a vertical line and a dot per line, moved by the pointer.
        var cross = s('line', { y1: pad.t, y2: H - pad.b, class: 'pr-cross', visibility: 'hidden' }), dots = series.map(function (x) { return s('circle', { r: 3.5, fill: x.col, visibility: 'hidden' }); });
        svg.append(cross); dots.forEach(function (d) { svg.append(d); });
        drawn = { series: series, X: X, Y: Y, t0: t0, t1: t1, W: W, pad: pad, cross: cross, dots: dots, iv: iv };
        table(series);
        note.textContent = range + ': ' + fmtT(t0, iv) + ' to ' + fmtT(t1, iv) + (late ? ' (starts when the newest of them was listed)' : '') + '.';
      }).catch(function (e) { note.textContent = 'Could not load: ' + e.message; });
    };
    var move = function (e) {
      if (!drawn) return; var d = drawn, box = svg.getBoundingClientRect(), x = (e.clientX - box.left) * d.W / box.width;
      if (x < d.pad.l || x > d.W - d.pad.r) { hide(); return; }
      var t = d.t0 + (x - d.pad.l) / (d.W - d.pad.l - d.pad.r) * (d.t1 - d.t0), rows = [];
      d.series.forEach(function (sr, j) {
        var best = sr.pts[0]; for (var i = 0; i < sr.pts.length; i++) { if (Math.abs(sr.pts[i][0] - t) < Math.abs(best[0] - t)) best = sr.pts[i]; }
        d.dots[j].setAttribute('cx', d.X(best[0])); d.dots[j].setAttribute('cy', d.Y(best[1])); d.dots[j].setAttribute('visibility', 'visible');
        rows.push([sr, best]);
      });
      var at = rows[0][1][0]; d.cross.setAttribute('x1', d.X(at)); d.cross.setAttribute('x2', d.X(at)); d.cross.setAttribute('visibility', 'visible');
      rows.sort(function (a, b) { return b[1][1] - a[1][1]; });
      read.replaceChildren.apply(read, [h('b', { textContent: fmtT(at, d.iv) })].concat(rows.map(function (r) { return h('span', {}, h('i', { style: 'background:' + r[0].col }), r[0].c + ' ', h('em', { className: r[1][1] >= 0 ? 'up' : 'dn', textContent: pct(r[1][1], 2) })); })));
      read.hidden = false; var left = d.X(at) / d.W * box.width; read.style.left = (left > box.width / 2 ? left - read.offsetWidth - 12 : left + 12) + 'px';
    };
    var hide = function () { if (!drawn) return; read.hidden = true; drawn.cross.setAttribute('visibility', 'hidden'); drawn.dots.forEach(function (d) { d.setAttribute('visibility', 'hidden'); }); };
    svg.addEventListener('mousemove', move); svg.addEventListener('mouseleave', hide);
    svg.addEventListener('touchmove', function (e) { if (e.touches[0]) move(e.touches[0]); }, { passive: true }); svg.addEventListener('touchend', hide);
    var table = function (series) {
      var ret = function (x) { return x.pts[x.pts.length - 1][1]; }, avg = series.reduce(function (a, x) { return a + ret(x); }, 0) / series.length;
      var btc = series.find(function (x) { return x.c === 'BTC'; });
      var dd = function (x) { var peak = -Infinity, worst = 0; x.pts.forEach(function (p) { var lvl = 1 + p[1] / 100; peak = Math.max(peak, lvl); worst = Math.min(worst, (lvl / peak - 1) * 100); }); return worst; };
      var pp = function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + ' pts'; };
      var cell = function (v, txt) { return h('td', { className: v > 0 ? 'up' : v < 0 ? 'dn' : '', textContent: txt }); };
      var rows = series.slice().sort(function (a, b) { return ret(b) - ret(a); }).map(function (x, i) {
        return h('tr', {}, h('th', {}, h('i', { className: 'pr-sw', style: 'background:' + x.col }), (i + 1) + '. ' + x.c), cell(ret(x), pct(ret(x), 2)),
          btc ? (x === btc ? h('td', { className: 'pr-na', textContent: 'benchmark' }) : cell(ret(x) - ret(btc), pp(ret(x) - ret(btc)))) : h('td', { className: 'pr-na', textContent: 'add BTC' }),
          cell(ret(x) - avg, pp(ret(x) - avg)), h('td', { className: 'dn', textContent: pct(dd(x), 1) }));
      });
      tableWrap.replaceChildren(h('table', { className: 'pr-table pr-rel' }, h('thead', {}, h('tr', {}, h('th', { textContent: 'Coin' }), h('th', { textContent: 'Return' }), h('th', { textContent: 'vs BTC' }), h('th', { textContent: 'vs group average' }), h('th', { textContent: 'Max drawdown' }))), (function () { var tb = h('tbody'); rows.forEach(function (r) { tb.append(r); }); return tb; })()));
    };
    paintChips(); load(); addEventListener('resize', function () { clearTimeout(load.t); load.t = setTimeout(load, 300); });
  }

  // ---------------- Whale Tracker ----------------
  // Directive 12 §0.1. A large market order fills against many resting orders, and the exchanges send each fill on its own, so the fills of one
  // order (same venue, coin, side and millisecond) are added back together into one sweep. On load each exchange's recent trades are read
  // (REST) so the page starts full; then the live streams take over. Liquidations come live only: no exchange publishes past ones for free.
  function whales() {
    var lockedW = false, MIN = [[50000, '$50K+'], [100000, '$100K+'], [250000, '$250K+'], [1000000, '$1M+']], min = window.ryuuPreview ? 50000 : 100000, coinF = 'ALL', rows = [], seen = {}, paused = false, since = {};
    var PERP = ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP', 'DOGE', 'BNB', 'SUI', 'ADA', 'LINK'];
    var bar = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Minimum size' }), coins = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Coin' }), st = {}, live = status('Loading recent trades…'), cover = h('p', { className: 'in-credit' });
    var pauseB = h('button', { type: 'button', textContent: 'Pause', onclick: function () { paused = !paused; pauseB.textContent = paused ? 'Resume' : 'Pause'; if (!paused) paint(); } });
    MIN.forEach(function (m) { bar.append(h('button', { type: 'button', textContent: m[1], ariaPressed: String(m[0] === min), onclick: function () { min = m[0]; bar.querySelectorAll('button[aria-pressed]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.textContent === m[1])); }); paint(); } })); });
    bar.append(pauseB);
    ['ALL', 'BTC', 'ETH', 'HYPE', 'SOL'].forEach(function (c) { coins.append(h('button', { type: 'button', textContent: c, ariaPressed: String(c === coinF), onclick: function () { coinF = c; coins.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.textContent === c)); }); paint(); } })); });
    var tbody = h('tbody'), tiles = h('div', { className: 'in-tiles' });
    root.append(bar, coins, live, tiles, cover, h('div', { className: 'in-card pr-flush' }, h('table', { className: 'pr-table pr-whales' }, h('thead', {}, h('tr', {}, h('th', { textContent: 'Time' }), h('th', { textContent: 'Venue' }), h('th', { textContent: 'Coin' }), h('th', { textContent: 'What' }), h('th', { textContent: 'Size' }), h('th', { textContent: 'Avg price' }), h('th', { textContent: '' }))), tbody)),
      h('p', { className: 'in-credit', textContent: 'Large taker orders (all the fills of one order added together) on the perpetual markets of Binance (USDⓈ-M), Bybit and Hyperliquid, and forced liquidations on Binance and Bybit, from their public data. On load, each exchange\'s most recent trades fill the table; liquidations start when the page opens. Whether an order opens or closes a position is not public, so it is not shown. Binance sends at most one liquidation per coin per second.' }));
    var keep = function (r) {
      var key = r.kind + '|' + r.venue + '|' + r.coin + '|' + (r.buy ? 'b' : 's') + '|' + r.t;
      if (seen[key]) return; seen[key] = 1;
      rows.push(r); rows.sort(function (a, b) { return b.t - a.t; }); if (rows.length > 1500) rows.length = 1500;
    };
    // Fills of one order arrive together: hold each group briefly, then keep it as one sweep.
    var pend = {};
    var fill = function (venue, coin, buy, px, qty, t, now) {
      var usdv = px * qty; if (!(usdv > 0) || !isFinite(usdv)) return;
      var key = venue + '|' + coin + '|' + (buy ? 'b' : 's') + '|' + t, p = pend[key];
      if (!p) { p = pend[key] = { kind: 'trade', venue: venue, coin: coin, buy: buy, usd: 0, qty: 0, t: t, fills: 0 }; if (!now) setTimeout(function () { flush(key); }, 400); }
      p.usd += usdv; p.qty += qty; p.fills++;
    };
    var flush = function (key) { var p = pend[key]; delete pend[key]; if (p && p.usd >= 50000) { p.px = p.usd / p.qty; keep(p); if (!paused) paint(); } };
    var flushAll = function () { Object.keys(pend).forEach(function (k) { var p = pend[k]; delete pend[k]; if (p.usd >= 50000) { p.px = p.usd / p.qty; keep(p); } }); };
    var paint = function () {
      var pass = function (r) { return coinF === 'ALL' || r.coin === coinF; }, from = Date.now() - 15 * 60000;
      var recent = rows.filter(function (r) { return r.t >= from && pass(r); });
      var sum = function (f) { return recent.filter(f).reduce(function (a, r) { return a + r.usd; }, 0); };
      tiles.replaceChildren(
        h('div', { className: 'in-tile' }, h('span', { textContent: 'Whale buys · 15 min' }), h('b', { className: 'up', textContent: usd(sum(function (r) { return r.kind === 'trade' && r.buy && r.usd >= min; })) })),
        h('div', { className: 'in-tile' }, h('span', { textContent: 'Whale sells · 15 min' }), h('b', { className: 'dn', textContent: usd(sum(function (r) { return r.kind === 'trade' && !r.buy && r.usd >= min; })) })),
        h('div', { className: 'in-tile' }, h('span', { textContent: 'Longs liquidated' }), h('b', { className: 'dn', textContent: usd(sum(function (r) { return r.kind === 'liq' && !r.buy; })) }), h('small', { textContent: 'all sizes, since this page opened' })),
        h('div', { className: 'in-tile' }, h('span', { textContent: 'Shorts liquidated' }), h('b', { className: 'up', textContent: usd(sum(function (r) { return r.kind === 'liq' && r.buy; })) }), h('small', { textContent: 'all sizes, since this page opened' })));
      var shown = rows.filter(function (r) { return pass(r) && (r.kind === 'liq' ? r.usd >= Math.min(min, 50000) : r.usd >= min); });
      tbody.replaceChildren.apply(tbody, shown.slice(0, window.ryuuPreview ? 5 : 100).map(function (r) {
        var what = r.kind === 'liq' ? (r.buy ? 'Short liquidated' : 'Long liquidated') : (r.buy ? 'Market buy' : 'Market sell') + (r.fills > 1 ? ' · ' + r.fills + ' fills' : '');
        return h('tr', { className: r.kind === 'liq' ? 'liq' : '' }, h('td', { textContent: new Date(r.t).toLocaleTimeString() }), h('td', { textContent: r.venue }), h('td', {}, h('b', { textContent: r.coin })), h('td', { className: r.buy ? 'up' : 'dn', textContent: what }), h('td', { textContent: usd(r.usd) }), h('td', { textContent: r.px.toLocaleString(undefined, { maximumSignificantDigits: 6 }) }),
          h('td', {}, window.ryuuCoin.link(r.coin, 'Inspect in Terminal →', 'pr-inspect')));
      }));
      if (window.ryuuPreview && !lockedW) { lockedW = true; window.ryuuLock(tbody.closest('.in-card'), { title: 'Unlock the Full Whale Tracker', text: 'You are seeing the last 5 prints. Members get the full live tape: every $50K+ market order and liquidation on Binance, Bybit and Hyperliquid, filters by size and coin, and one click into the terminal.', cols: 7, first: '00:00:00', cell: '$000k' }); }
      if (!shown.length) tbody.append(h('tr', {}, h('td', { colSpan: 7, className: 'pr-na', textContent: rows.length ? 'Nothing this size yet for this filter: try a smaller size or All coins.' : 'Loading recent trades…' })));
      var earliest = Object.keys(since).map(function (v) { return v + ' from ' + new Date(since[v]).toLocaleTimeString(); });
      cover.textContent = earliest.length ? 'Recent trades read on load: ' + earliest.join(', ') + '. 15-minute totals count from those times where they are later.' : '';
    };
    var state = function (id, v) { st[id] = v; var up = Object.keys(st).filter(function (k) { return st[k] === 'live'; }), quiet = Object.keys(st).filter(function (k) { return st[k] === 'silent'; }); live.textContent = (up.length ? '● Live: ' + up.join(', ') : 'Connecting…') + (quiet.length ? ' · no data yet from ' + quiet.join(', ') : ''); };
    // A stream counts as live when data arrives, not when it opens (a socket can open and send nothing).
    var sock = function (id, url, open, msg, ping) {
      var go = function () {
        var ws; try { ws = new WebSocket(url); } catch (e) { state(id, 'off'); return; }
        var tm, got = false, quiet; ws.onopen = function () { open(ws); quiet = setTimeout(function () { if (!got) state(id, 'silent'); }, 20000); if (ping) tm = setInterval(function () { try { ws.send(ping); } catch (e) { /* closed */ } }, 18000); };
        ws.onclose = function () { clearInterval(tm); clearTimeout(quiet); state(id, 'off'); setTimeout(go, 5000); };
        ws.onmessage = function (m) { var d; try { d = JSON.parse(m.data); } catch (e) { return; } if (!got) { got = true; state(id, 'live'); } msg(d); };
      };
      go();
    };
    var mark = function (venue, t) { if (t && (!since[venue] || t < since[venue])) since[venue] = t; };
    // ---- backfill: each exchange's most recent public trades ----
    var jobs = [];
    PERP.forEach(function (c) {
      jobs.push(getJSON('https://api.bybit.com/v5/market/recent-trade?category=linear&symbol=' + c + 'USDT&limit=1000').then(function (j) { (j.result && j.result.list || []).forEach(function (x) { fill('Bybit', c, x.side === 'Buy', +x.price, +x.size, +x.time, true); mark('Bybit', +x.time); }); }).catch(function () {}));
      jobs.push(fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'recentTrades', coin: c }) }).then(function (r) { return r.json(); }).then(function (a) { (a || []).forEach(function (x) { fill('Hyperliquid', c, x.side === 'B', +x.px, +x.sz, x.time, true); mark('Hyperliquid', x.time); }); }).catch(function () {}));
    });
    ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP'].forEach(function (c) {
      jobs.push(getJSON('https://fapi.binance.com/fapi/v1/aggTrades?symbol=' + c + 'USDT&limit=1000').then(function (a) { (a || []).forEach(function (x) { fill('Binance', c, !x.m, +x.p, +x.q, x.T, true); mark('Binance', x.T); }); }).catch(function () {}));
    });
    Promise.all(jobs).then(function () { flushAll(); paint(); });
    // ---- live ----
    sock('Binance', 'wss://fstream.binance.com/market/stream?streams=' + PERP.map(function (c) { return c.toLowerCase() + 'usdt@aggTrade'; }).concat(['!forceOrder@arr']).join('/'), function () {}, function (m) {
      var d = m.data; if (!d) return;
      if (d.e === 'aggTrade') fill('Binance', d.s.replace(/USDT$/, ''), !d.m, +d.p, +d.q, d.T);
      if (d.e === 'forceOrder' && d.o) { var o = d.o; keep({ kind: 'liq', venue: 'Binance', coin: o.s.replace(/USDT$|USDC$/, ''), buy: o.S === 'BUY', usd: o.ap * o.z, px: +o.ap, t: o.T }); if (!paused) paint(); }
    });
    sock('Bybit', 'wss://stream.bybit.com/v5/public/linear', function (ws) {
      var args = PERP.map(function (c) { return 'publicTrade.' + c + 'USDT'; }).concat(PERP.map(function (c) { return 'allLiquidation.' + c + 'USDT'; }));
      for (var i = 0; i < args.length; i += 10) ws.send(JSON.stringify({ op: 'subscribe', args: args.slice(i, i + 10) }));
    }, function (m) {
      if (!m.topic || !Array.isArray(m.data)) return;
      // allLiquidation: S is the side of the position closed ("Buy" = a long was liquidated).
      if (m.topic.indexOf('allLiquidation') === 0) { m.data.forEach(function (x) { keep({ kind: 'liq', venue: 'Bybit', coin: x.s.replace(/USDT$/, ''), buy: x.S !== 'Buy', usd: x.p * x.v, px: +x.p, t: x.T }); }); if (!paused) paint(); }
      else m.data.forEach(function (x) { fill('Bybit', x.s.replace(/USDT$/, ''), x.S === 'Buy', +x.p, +x.v, x.T); });
    }, JSON.stringify({ op: 'ping' }));
    sock('Hyperliquid', 'wss://api.hyperliquid.xyz/ws', function (ws) { PERP.forEach(function (c) { ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: c } })); }); }, function (m) {
      if (m.channel !== 'trades' || !Array.isArray(m.data)) return;
      m.data.forEach(function (x) { fill('Hyperliquid', x.coin, x.side === 'B', +x.px, +x.sz, x.time); });
    }, JSON.stringify({ method: 'ping' }));
    paint(); setInterval(function () { if (!paused) paint(); }, 5000);
  }

  // ---------------- Economic Calendar ----------------
  // Official schedules, read on 7 Dec 2026: federalreserve.gov/monetarypolicy/fomccalendars.htm and bls.gov/schedule/news_release (cpi, empsit).
  // Times are US Eastern: CPI and the jobs report at 08:30, the FOMC statement at 14:00 on the meeting's second day.
  var FOMC = ['2026-01-28', '2026-03-18*', '2026-04-29', '2026-06-17*', '2026-07-29', '2026-09-16*', '2026-10-28', '2026-12-09*', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-10-27', '2027-11-17'];
  var CPI = [['2026-11-10', 'Oct 2026'], ['2026-12-10', 'Nov 2026'], ['2027-01-13', 'Dec 2026'], ['2027-02-11', 'Jan 2027'], ['2027-03-10', 'Feb 2027'], ['2027-04-13', 'Mar 2027'], ['2027-05-12', 'Apr 2027'], ['2027-06-10', 'May 2027'], ['2027-07-14', 'Jun 2027'], ['2027-08-11', 'Jul 2027'], ['2027-09-14', 'Aug 2027'], ['2027-10-14', 'Sep 2027'], ['2027-11-10', 'Oct 2027'], ['2027-12-10', 'Nov 2027']];
  var NFP = [['2026-11-06', 'Oct 2026'], ['2026-12-04', 'Nov 2026'], ['2027-01-08', 'Dec 2026'], ['2027-02-05', 'Jan 2027'], ['2027-03-05', 'Feb 2027'], ['2027-04-02', 'Mar 2027'], ['2027-05-07', 'Apr 2027'], ['2027-06-04', 'May 2027'], ['2027-07-02', 'Jun 2027'], ['2027-08-06', 'Jul 2027'], ['2027-09-03', 'Aug 2027'], ['2027-10-08', 'Sep 2027'], ['2027-11-05', 'Oct 2027'], ['2027-12-03', 'Nov 2027']];
  /** A US Eastern wall-clock time as a real instant (handles daylight saving through the browser's time zone data). */
  function eastern(day, hh, mm) {
    var p = day.split('-').map(Number), guess = Date.UTC(p[0], p[1] - 1, p[2], hh + 5, mm);
    for (var i = 0; i < 2; i++) {
      var f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(guess));
      var got = +f.find(function (x) { return x.type === 'hour'; }).value * 60 + +f.find(function (x) { return x.type === 'minute'; }).value;
      guess += (hh * 60 + mm - got) * 60000;
    }
    return guess;
  }
  function calendar() {
    var ev = [], MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
    var refKey = function (label) { var p = label.split(' '); return p[1] + '-' + String(MON[p[0]]).padStart(2, '0'); };
    FOMC.forEach(function (d) { var sep = /\*$/.test(d); d = d.replace('*', ''); ev.push({ t: eastern(d, 14, 0), day: d, what: 'FOMC rate decision', detail: 'Statement 14:00 ET, press conference 14:30 ET' + (sep ? '; with new economic projections (dot plot)' : ''), src: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', who: 'Federal Reserve', kind: 'fomc' }); });
    CPI.forEach(function (x) { ev.push({ t: eastern(x[0], 8, 30), ref: refKey(x[1]), what: 'US CPI (inflation)', detail: 'Consumer Price Index for ' + x[1], src: 'https://www.bls.gov/schedule/news_release/cpi.htm', who: 'BLS', kind: 'cpi' }); });
    NFP.forEach(function (x) { ev.push({ t: eastern(x[0], 8, 30), ref: refKey(x[1]), what: 'US jobs report (NFP)', detail: 'Employment Situation for ' + x[1], src: 'https://www.bls.gov/schedule/news_release/empsit.htm', who: 'BLS', kind: 'nfp' }); });
    ev.sort(function (a, b) { return a.t - b.t; });
    var macro = null, utc = false;
    try { utc = localStorage.getItem('ryuu.cal.utc') === '1'; } catch (e) { /* private mode */ }
    var filt = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Show' }), kinds = { all: 'All', fomc: 'FOMC', cpi: 'CPI', nfp: 'Jobs' }, pick = 'all', showPast = false;
    var zone = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Time zone' });
    var list = h('div', { className: 'pr-cal' }), next = h('div', { className: 'in-tiles' }), hero = h('div', { className: 'pr-count' }), mnote = h('p', { className: 'in-credit' });
    Object.keys(kinds).forEach(function (k) { filt.append(h('button', { type: 'button', textContent: kinds[k], ariaPressed: String(k === pick), onclick: function () { pick = k; filt.querySelectorAll('button[data-k]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.k === k)); }); paint(); } })); });
    filt.querySelectorAll('button').forEach(function (b, i) { b.dataset.k = Object.keys(kinds)[i]; });
    var pastB = h('button', { type: 'button', textContent: 'Show past', onclick: function () { showPast = !showPast; pastB.textContent = showPast ? 'Hide past' : 'Show past'; paint(); } });
    filt.append(pastB);
    var zones = function () { zone.replaceChildren(h('button', { type: 'button', textContent: 'Your time', ariaPressed: String(!utc), onclick: function () { setZone(false); } }), h('button', { type: 'button', textContent: 'UTC', ariaPressed: String(utc), onclick: function () { setZone(true); } })); };
    var setZone = function (v) { utc = v; try { localStorage.setItem('ryuu.cal.utc', v ? '1' : '0'); } catch (e) { /* private mode */ } zones(); paint(); };
    zones();
    root.append(hero, next, h('div', { className: 'pr-ctrls' }, filt, zone), list, mnote, h('p', { className: 'in-credit' }, 'Dates and times from the official schedules: ', h('a', { href: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', target: '_blank', rel: 'noopener noreferrer', textContent: 'Federal Reserve (FOMC)' }), ' and ', h('a', { href: 'https://www.bls.gov/schedule/news_release/', target: '_blank', rel: 'noopener noreferrer', textContent: 'US Bureau of Labor Statistics (CPI, jobs)' }), '. Released figures: BLS public data API and the New York Fed\'s federal funds data. Forecast: consensus forecasts are licensed data, so none are shown. Schedules can change; the source is final. Free for everyone.'));
    var opt = function (o) { return utc ? Object.assign({ timeZone: 'UTC' }, o) : o; };
    var until = function (ms) { var d = Math.floor(ms / 86400000), hr = Math.floor(ms / 3600000) % 24, mi = Math.floor(ms / 60000) % 60; return d ? d + 'd ' + hr + 'h' : hr ? hr + 'h ' + mi + 'm' : mi + 'm'; };
    var clock = function (ms) { var t = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(t / 86400), p = function (n) { return String(n).padStart(2, '0'); }; return (d ? d + 'd ' : '') + p(Math.floor(t / 3600) % 24) + ':' + p(Math.floor(t / 60) % 60) + ':' + p(t % 60); };
    // Released figures for an event: [previous, actual], each a short text or null.
    var rng = function (r) { return r ? r[1].toFixed(2) + '–' + r[2].toFixed(2) + '%' : null; };
    var figures = function (e, now) {
      if (!macro) return [null, null];
      if (e.kind === 'fomc') {
        var f = macro.fed || [], before = null, after = null;
        f.forEach(function (r) { if (r[0] <= e.day) before = r; else if (!after) after = r; });
        var act = e.t < now && after ? rng(after) + (before && after[2] !== before[2] ? ' (' + (after[2] > before[2] ? '+' : '−') + Math.round(Math.abs(after[2] - before[2]) * 100) + ' bp)' : ' (no change)') : null;
        return [before ? rng(before) : null, act];
      }
      var prevKey = function (k) { var p = k.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 2, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
      var txt = e.kind === 'cpi'
        ? function (x) { if (!x) return null; var p = []; if (x.yoy != null) p.push(x.yoy.toFixed(1) + '% y/y'); if (x.mom != null) p.push((x.mom >= 0 ? '+' : '−') + Math.abs(x.mom).toFixed(1) + '% m/m'); if (x.core != null) p.push('core ' + x.core.toFixed(1) + '% y/y'); return p.length ? p.join(' · ') : null; }
        : function (x) { return x && x.change != null ? (x.change >= 0 ? '+' : '−') + Math.abs(x.change).toLocaleString() + 'K jobs' + (x.unemp != null ? ' · unemployment ' + x.unemp.toFixed(1) + '%' : '') : null; };
      var src = macro[e.kind] || {};
      return [txt(src[prevKey(e.ref)]), e.t < now ? txt(src[e.ref]) : null];
    };
    var paint = function () {
      var now = Date.now(), upcoming = ev.filter(function (e) { return e.t > now - 3600000; });
      next.replaceChildren.apply(next, ['fomc', 'cpi', 'nfp'].map(function (k) { var e = upcoming.find(function (x) { return x.kind === k; }); return h('div', { className: 'in-tile' }, h('span', { textContent: 'Next ' + kinds[k] }), h('b', { textContent: e ? until(Math.max(0, e.t - now)) : '—' }), h('small', { textContent: e ? new Date(e.t).toLocaleString(undefined, opt({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + (utc ? ' UTC' : '') : 'not scheduled yet' })); }));
      var shown = ev.filter(function (e) { return (pick === 'all' || e.kind === pick) && (showPast || e.t > now - 3600000); }), month = '';
      list.replaceChildren();
      shown.forEach(function (e) {
        var d = new Date(e.t), m = d.toLocaleDateString(undefined, opt({ month: 'long', year: 'numeric' })), fg = figures(e, now);
        if (m !== month) { month = m; list.append(h('h3', { textContent: m })); }
        list.append(h('div', { className: 'pr-ev ' + e.kind + (e.t < now ? ' past' : '') },
          h('time', { dateTime: d.toISOString(), textContent: d.toLocaleDateString(undefined, opt({ weekday: 'short', day: 'numeric' })) + ' · ' + d.toLocaleTimeString(undefined, opt({ hour: '2-digit', minute: '2-digit' })) + (utc ? ' UTC' : '') }),
          h('div', {}, h('b', { textContent: e.what }), h('small', { textContent: e.detail })),
          h('dl', { className: 'pr-fig' }, h('dt', { textContent: 'Previous' }), h('dd', { textContent: fg[0] || '—' }), h('dt', { textContent: 'Actual' }), h('dd', { className: fg[1] ? 'act' : '', textContent: fg[1] || (e.t < now ? 'pending' : '—') })),
          h('a', { href: e.src, target: '_blank', rel: 'noopener noreferrer', textContent: e.who + ' ↗' }),
          h('span', { className: 'pr-in', textContent: e.t > now ? 'in ' + until(e.t - now) : 'done' })));
      });
    };
    // Countdown to the next release of any kind, ticking every second.
    var tick = function () {
      var now = Date.now(), e = ev.find(function (x) { return x.t > now; });
      if (!e) { hero.replaceChildren(h('span', { textContent: 'No release scheduled yet' })); return; }
      if (!hero.firstChild || hero.dataset.t !== String(e.t)) {
        hero.dataset.t = String(e.t);
        hero.replaceChildren(h('span', { className: 'pr-count-l', textContent: 'Next release' }), h('b', { textContent: e.what }), h('small', { textContent: e.detail + ' · ' + new Date(e.t).toLocaleString(undefined, opt({ weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + (utc ? ' UTC' : '') }), h('strong', { className: 'pr-clock ' + e.kind }));
      }
      hero.querySelector('.pr-clock').textContent = clock(e.t - now);
    };
    var setHero = paint; paint = function () { setHero(); hero.dataset.t = ''; tick(); };
    getJSON('/api/macro').then(function (m) { macro = m; mnote.textContent = (m.errors && m.errors.length ? 'Some released figures could not be read just now (' + m.errors.join('; ') + '). ' : '') + (m.blsStale ? 'CPI and jobs figures as read from BLS on ' + new Date(m.blsStale).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' (BLS is not answering right now).' : ''); paint(); }).catch(function () { mnote.textContent = 'Released figures could not be read just now; dates and times are unaffected.'; });
    paint(); setInterval(tick, 1000); setInterval(paint, 30000);
  }

  // Directive 25 §2: /screener. Members (and everyone when Back Office > Access sets Full public) go straight to the full screener in
  // the terminal; the public preview lists the 10 most traded USDT perpetuals live (Bybit's public tickers, Binance if Bybit is not
  // reachable), the rest under Become a Member.
  function screener() {
    if (!window.ryuuPreview) { location.replace('/terminal/?app=screener'); return; }
    var live = status('Loading the most traded perpetuals…'), tbody = h('tbody'), card;
    root.append(live, card = h('div', { className: 'in-card pr-flush' }, h('div', { className: 'in-scroll' }, h('table', { className: 'pr-table' },
      h('thead', {}, h.apply(null, ['tr', {}].concat(['#', 'Pair', 'Last', '24h', 'Volume 24h', 'Funding', 'Open interest'].map(function (t) { return h('th', { textContent: t }); })))), tbody))));
    window.ryuuLock(card, { title: 'Unlock the Full Market Screener', text: 'You are seeing the 10 most traded perpetuals. Members get the full market monitor inside the Ryuu Terminal: every perp with price, change, volume, open interest and funding, top movers and funding extremes, the crypto calendar, and one click to the chart.', cols: 7, first: 'XXXUSDT', cell: '$0.00' });
    root.append(h('p', { className: 'in-credit', textContent: 'Data: Bybit public market data (Binance when Bybit is not reachable from your connection), read live in your browser every 30 seconds.' }));
    var paint = function (list, src) {
      list.sort(function (a, b) { return b.vol - a.vol; });
      tbody.replaceChildren.apply(tbody, list.slice(0, 10).map(function (r, i) {
        return h('tr', {}, h('td', { textContent: String(i + 1) }), h('td', {}, h('b', { textContent: r.sym })), h('td', { textContent: price(r.last) }),
          h('td', { className: r.chg >= 0 ? 'up' : 'dn', textContent: pct(r.chg, 2) }), h('td', { textContent: usd(r.vol) }),
          h('td', { textContent: fund(r.fund) }), h('td', { textContent: r.oi == null ? '—' : usd(r.oi) }));
      }));
      live.textContent = 'Live · ' + src + ' · updated ' + new Date().toLocaleTimeString();
      live.classList.remove('bad');
    };
    var load = function () {
      getJSON('https://api.bybit.com/v5/market/tickers?category=linear').then(function (j) {
        paint(j.result.list.filter(function (x) { return /USDT$/.test(x.symbol); }).map(function (x) {
          return { sym: x.symbol, last: +x.lastPrice, chg: +x.price24hPcnt * 100, vol: +x.turnover24h, fund: x.fundingRate === '' ? null : +x.fundingRate, oi: +x.openInterestValue || null };
        }), 'Bybit');
      }).catch(function () {
        return getJSON('https://fapi.binance.com/fapi/v1/ticker/24hr').then(function (l) {
          paint(l.filter(function (x) { return /USDT$/.test(x.symbol); }).map(function (x) { return { sym: x.symbol, last: +x.lastPrice, chg: +x.priceChangePercent, vol: +x.quoteVolume, fund: null, oi: null }; }), 'Binance');
        });
      }).catch(function (e) { live.textContent = 'Could not load market data: ' + e.message + '. Retrying in 30 seconds.'; live.classList.add('bad'); });
    };
    load(); setInterval(function () { if (document.visibilityState === 'visible') load(); }, 30000);
  }

  ({ heatmap: heatmap, returns: returns, compare: compare, whales: whales, calendar: calendar, screener: screener })[main.dataset.product]();
})();
