// Ryuu Capital product pages (2026-12-07, directive 11 §5): Whale Tracker, Economic Calendar, Market Heatmap, Asset Compare and Historical
// Returns. One script, chosen by <main data-product="…">. Every number comes from a public source named on the page, read in the visitor's
// browser: Binance spot market data (data-api.binance.vision), Binance USDⓈ-M, Bybit and Hyperliquid public streams, and the official
// release schedules of the Federal Reserve and the US Bureau of Labor Statistics. Nothing is estimated or filled in. Market data, not advice.
(function () {
  'use strict';
  var main = document.querySelector('main[data-product]'); if (!main) return;
  var root = document.getElementById('app');
  var h = function (tag, props) { var n = Object.assign(document.createElement(tag), props || {}); for (var i = 2; i < arguments.length; i++) { var k = arguments[i]; if (k != null && k !== false) n.append(k); } return n; };
  var SVG = 'http://www.w3.org/2000/svg';
  var s = function (tag, attrs) { var n = document.createElementNS(SVG, tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); return n; };
  var BIN = 'https://data-api.binance.vision/api/v3/';
  var COINS = ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'TRX', 'AVAX', 'LINK', 'SUI', 'TON', 'DOT', 'LTC', 'BCH', 'NEAR', 'APT', 'UNI', 'PEPE', 'SHIB', 'ICP', 'ETC', 'FIL', 'ATOM', 'ARB', 'OP', 'INJ', 'HBAR', 'XLM', 'AAVE', 'SEI', 'TIA', 'WIF', 'RENDER', 'FET', 'ENA', 'ONDO', 'TAO', 'WLD', 'JUP'];
  var usd = function (v) { var a = Math.abs(v); return (v < 0 ? '−' : '') + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(0)); };
  var pct = function (v, d) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d == null ? 1 : d) + '%'; };
  var tone = function (v, max) { var a = Math.min(1, Math.abs(v) / (max || 10)); return v >= 0 ? 'rgba(38,181,122,' + (0.15 + a * 0.6) + ')' : 'rgba(224,82,82,' + (0.15 + a * 0.6) + ')'; };
  var status = function (t, bad) { var p = h('p', { className: 'in-status' + (bad ? ' bad' : ''), textContent: t }); return p; };
  var getJSON = function (u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error('the data source answered ' + r.status); return r.json(); }); };

  // ---------------- Market Heatmap ----------------
  function heatmap() {
    var note = status('Loading 24-hour market data…'), box = h('div', { className: 'pr-heat' });
    root.append(note, box, h('p', { className: 'in-credit', textContent: 'Tiles: 41 large coins (BTC, ETH, HYPE and SOL always included) with a Binance USDT spot market. Size: 24-hour volume in US$ (square-root scale, so smaller coins stay readable; hover a tile for the figure). Colour: 24-hour price change. Data: Binance (public market data), refreshed every minute.' }));
    var draw = function () {
      getJSON(BIN + 'ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(COINS.map(function (c) { return c + 'USDT'; })))).then(function (rows) {
        var items = rows.map(function (r) { return { name: r.symbol.replace(/USDT$/, ''), v: +r.quoteVolume, ch: +r.priceChangePercent, px: +r.lastPrice }; }).filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
        var W = box.clientWidth || 900, H = Math.max(360, Math.round(W * 0.55));
        box.style.height = H + 'px'; box.replaceChildren();
        squarify(items, 0, 0, W, H).forEach(function (t) {
          var big = t.w > 70 && t.h > 44;
          box.append(h('div', { className: 'pr-tile', style: 'left:' + t.x + 'px;top:' + t.y + 'px;width:' + Math.max(0, t.w - 2) + 'px;height:' + Math.max(0, t.h - 2) + 'px;background:' + tone(t.it.ch, 10), title: t.it.name + ': ' + pct(t.it.ch, 2) + ', 24h volume ' + usd(t.it.vol) },
            h('b', { textContent: t.it.name }), big ? h('span', { textContent: pct(t.it.ch, 2) }) : null, big && t.h > 64 ? h('small', { textContent: usd(t.it.vol) }) : null));
        });
        note.textContent = 'Last 24 hours · updated ' + new Date().toLocaleTimeString();
      }).catch(function (e) { note.textContent = 'Could not load market data: ' + e.message + '. Retrying in a minute.'; note.classList.add('bad'); });
    };
    draw(); setInterval(draw, 60000); addEventListener('resize', function () { clearTimeout(draw.t); draw.t = setTimeout(draw, 300); });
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
    var tabs = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Coin' }), note = status('Loading monthly candles…'), wrap = h('div', { className: 'pr-tablewrap' });
    root.append(tabs, note, wrap, h('p', { className: 'in-credit', textContent: 'Each cell: the month\'s change from its first price to its last on Binance spot (USDT pair), so history starts when Binance listed the pair (BTC: August 2017). The current month is still running. Data: Binance (public market data).' }));
    var show = function (coin) {
      tabs.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.textContent === coin)); });
      note.textContent = 'Loading ' + coin + '…'; note.classList.remove('bad');
      getJSON(BIN + 'klines?symbol=' + coin + 'USDT&interval=1M&limit=1000').then(function (k) {
        var years = {}, M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], now = new Date();
        k.forEach(function (c) { var d = new Date(c[0]), y = d.getUTCFullYear(), r = (+c[4] / +c[1] - 1) * 100; (years[y] = years[y] || { m: {}, first: +c[1], last: +c[4] }).m[d.getUTCMonth()] = r; years[y].last = +c[4]; });
        var head = h('tr', {}, h('th', { textContent: 'Year' })); M.forEach(function (m) { head.append(h('th', { textContent: m })); }); head.append(h('th', { textContent: 'Year' }));
        var body = h('tbody');
        Object.keys(years).sort().reverse().forEach(function (y) {
          var tr = h('tr', {}, h('th', { textContent: y })), Y = years[y];
          for (var m = 0; m < 12; m++) {
            var v = Y.m[m], running = +y === now.getUTCFullYear() && m === now.getUTCMonth();
            tr.append(v == null ? h('td', { className: 'pr-na', textContent: '' }) : h('td', { textContent: pct(v) + (running ? '*' : ''), style: 'background:' + tone(v, 30), title: M[m] + ' ' + y + (running ? ' (so far)' : '') }));
          }
          var yr = (Y.last / Y.first - 1) * 100;
          tr.append(h('td', { className: 'pr-year', textContent: pct(yr, 0), style: 'background:' + tone(yr, 150) }));
          body.append(tr);
        });
        // Average and share of up months, per calendar month, over the full years shown.
        var avg = h('tr', { className: 'pr-avg' }, h('th', { textContent: 'Average' })), up = h('tr', { className: 'pr-avg' }, h('th', { textContent: 'Up months' }));
        for (var m = 0; m < 12; m++) {
          var vals = Object.keys(years).filter(function (y) { return years[y].m[m] != null && !(+y === now.getUTCFullYear() && m === now.getUTCMonth()); }).map(function (y) { return years[y].m[m]; });
          var a = vals.length ? vals.reduce(function (p, q) { return p + q; }, 0) / vals.length : null;
          avg.append(h('td', { textContent: a == null ? '' : pct(a), style: a == null ? '' : 'background:' + tone(a, 30) }));
          up.append(h('td', { textContent: vals.length ? vals.filter(function (v) { return v > 0; }).length + '/' + vals.length : '' }));
        }
        avg.append(h('td')); up.append(h('td'));
        body.append(avg, up);
        wrap.replaceChildren(h('table', { className: 'pr-table' }, h('thead', {}, head), body));
        note.textContent = coin + '/USDT monthly returns · * month still running · averages leave the running month out. Past returns say nothing certain about future ones.';
      }).catch(function (e) { note.textContent = 'Could not load ' + coin + ': ' + e.message; note.classList.add('bad'); });
    };
    ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP', 'BNB', 'DOGE'].forEach(function (c) { tabs.append(h('button', { type: 'button', textContent: c, onclick: function () { show(c); } })); });
    show('BTC');
  }

  // ---------------- Asset Compare ----------------
  function compare() {
    var LIST = COINS.slice(0, 24), PAL = ['#F0A030', '#55A6D9', '#2BFFB0', '#E05252', '#B48CFF'], chosen = ['BTC', 'ETH', 'HYPE', 'SOL'], range = 90;
    var chips = h('div', { className: 'pr-chips', role: 'group', ariaLabel: 'Coins (2 to 5)' }), ranges = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Range' });
    var note = status(''), card = h('div', { className: 'in-card' }), svg = s('svg', { class: 'pr-chart', role: 'img', 'aria-label': 'Price change of the chosen coins' }), legend = h('div', { className: 'pr-legend' });
    card.append(svg, legend);
    root.append(h('p', { className: 'muted', textContent: 'Pick 2 to 5 coins. Each line is the % change from the first day of the range, so coins at very different prices sit on one scale.' }), chips, ranges, note, card,
      h('p', { className: 'in-credit', textContent: 'Daily closes of each coin\'s USDT pair on Binance spot. Data: Binance (public market data).' }));
    var paintChips = function () { chips.replaceChildren.apply(chips, LIST.map(function (c) { var on = chosen.indexOf(c) >= 0; return h('button', { type: 'button', textContent: c, className: on ? 'on' : '', ariaPressed: String(on), style: on ? 'border-color:' + PAL[chosen.indexOf(c)] + ';color:' + PAL[chosen.indexOf(c)] : '', onclick: function () { if (on) { if (chosen.length <= 2) { note.textContent = 'Keep at least 2 coins.'; return; } chosen.splice(chosen.indexOf(c), 1); } else { if (chosen.length >= 5) { note.textContent = 'Up to 5 coins: remove one first.'; return; } chosen.push(c); } paintChips(); load(); } }); })); };
    [[30, '30D'], [90, '90D'], [180, '6M'], [365, '1Y'], [1000, 'Max']].forEach(function (r) { ranges.append(h('button', { type: 'button', textContent: r[1], ariaPressed: String(r[0] === range), onclick: function () { range = r[0]; ranges.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b === this)); }, this); load(); } })); });
    var load = function () {
      note.textContent = 'Loading…'; var want = chosen.slice();
      Promise.all(want.map(function (c) { return getJSON(BIN + 'klines?symbol=' + c + 'USDT&interval=1d&limit=' + Math.min(1000, range)).then(function (k) { return { c: c, k: k }; }); })).then(function (sets) {
        if (want.join() !== chosen.join()) return;
        // Common start: the latest first day among them, so every line starts at 0% on the same day.
        var start = Math.max.apply(null, sets.map(function (x) { return x.k[0][0]; }));
        var series = sets.map(function (x) { var k = x.k.filter(function (c) { return c[0] >= start; }), base = +k[0][4]; return { c: x.c, pts: k.map(function (c) { return [c[0], (+c[4] / base - 1) * 100]; }) }; });
        var W = svg.clientWidth || 900, H = 380, pad = { l: 48, r: 12, t: 12, b: 24 }, t0 = start, t1 = Math.max.apply(null, series.map(function (x) { return x.pts[x.pts.length - 1][0]; }));
        var all = [].concat.apply([], series.map(function (x) { return x.pts.map(function (p) { return p[1]; }); })), lo = Math.min(0, Math.min.apply(null, all)), hi = Math.max(0, Math.max.apply(null, all));
        var X = function (t) { return pad.l + (W - pad.l - pad.r) * (t - t0) / Math.max(1, t1 - t0); }, Y = function (v) { return pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / Math.max(1e-9, hi - lo)); };
        svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.replaceChildren();
        for (var i = 0; i <= 4; i++) { var v = lo + (hi - lo) * i / 4; svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), class: 'pr-grid' })); var tx = s('text', { x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'pr-axis' }); tx.textContent = pct(v, 0); svg.append(tx); }
        svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(0), y2: Y(0), class: 'pr-zero' }));
        [t0, (t0 + t1) / 2, t1].forEach(function (t, j) { var tx = s('text', { x: X(t), y: H - 6, 'text-anchor': ['start', 'middle', 'end'][j], class: 'pr-axis' }); tx.textContent = new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' }); svg.append(tx); });
        legend.replaceChildren();
        series.forEach(function (x, j) {
          svg.append(s('path', { d: x.pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join(''), fill: 'none', stroke: PAL[j], 'stroke-width': 1.8 }));
          var last = x.pts[x.pts.length - 1][1];
          legend.append(h('span', {}, h('i', { style: 'background:' + PAL[j] }), x.c + ' ', h('b', { textContent: pct(last), className: last >= 0 ? 'up' : 'dn' })));
        });
        note.textContent = 'From ' + new Date(t0).toLocaleDateString() + ' to ' + new Date(t1).toLocaleDateString() + (start > sets[0].k[0][0] || sets.some(function (x) { return x.k[0][0] < start; }) ? ' (starts when the newest of them was listed)' : '') + '.';
      }).catch(function (e) { note.textContent = 'Could not load: ' + e.message; });
    };
    paintChips(); load(); addEventListener('resize', function () { clearTimeout(load.t); load.t = setTimeout(load, 300); });
  }

  // ---------------- Whale Tracker ----------------
  // Directive 12 §0.1. A large market order fills against many resting orders, and the exchanges send each fill on its own, so the fills of one
  // order (same venue, coin, side and millisecond) are added back together into one sweep. On load each exchange's recent trades are read
  // (REST) so the page starts full; then the live streams take over. Liquidations come live only: no exchange publishes past ones for free.
  function whales() {
    var MIN = [[50000, '$50K+'], [100000, '$100K+'], [250000, '$250K+'], [1000000, '$1M+']], min = 100000, coinF = 'ALL', rows = [], seen = {}, paused = false, since = {};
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
      tbody.replaceChildren.apply(tbody, shown.slice(0, 100).map(function (r) {
        var what = r.kind === 'liq' ? (r.buy ? 'Short liquidated' : 'Long liquidated') : (r.buy ? 'Market buy' : 'Market sell') + (r.fills > 1 ? ' · ' + r.fills + ' fills' : '');
        return h('tr', { className: r.kind === 'liq' ? 'liq' : '' }, h('td', { textContent: new Date(r.t).toLocaleTimeString() }), h('td', { textContent: r.venue }), h('td', {}, h('b', { textContent: r.coin })), h('td', { className: r.buy ? 'up' : 'dn', textContent: what }), h('td', { textContent: usd(r.usd) }), h('td', { textContent: r.px.toLocaleString(undefined, { maximumSignificantDigits: 6 }) }),
          h('td', {}, h('a', { className: 'pr-inspect', href: '/terminal/?coin=' + encodeURIComponent(r.coin), textContent: 'Inspect in Terminal →' })));
      }));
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
    var ev = [];
    FOMC.forEach(function (d) { var sep = /\*$/.test(d); d = d.replace('*', ''); ev.push({ t: eastern(d, 14, 0), what: 'FOMC rate decision', detail: 'Statement 14:00 ET, press conference 14:30 ET' + (sep ? '; with new economic projections (dot plot)' : ''), src: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', who: 'Federal Reserve', kind: 'fomc' }); });
    CPI.forEach(function (x) { ev.push({ t: eastern(x[0], 8, 30), what: 'US CPI (inflation)', detail: 'Consumer Price Index for ' + x[1], src: 'https://www.bls.gov/schedule/news_release/cpi.htm', who: 'BLS', kind: 'cpi' }); });
    NFP.forEach(function (x) { ev.push({ t: eastern(x[0], 8, 30), what: 'US jobs report (NFP)', detail: 'Employment Situation for ' + x[1], src: 'https://www.bls.gov/schedule/news_release/empsit.htm', who: 'BLS', kind: 'nfp' }); });
    ev.sort(function (a, b) { return a.t - b.t; });
    var filt = h('div', { className: 'in-tabs', role: 'group', ariaLabel: 'Show' }), kinds = { all: 'All', fomc: 'FOMC', cpi: 'CPI', nfp: 'Jobs' }, pick = 'all', showPast = false;
    var list = h('div', { className: 'pr-cal' }), next = h('div', { className: 'in-tiles' });
    Object.keys(kinds).forEach(function (k) { filt.append(h('button', { type: 'button', textContent: kinds[k], ariaPressed: String(k === pick), onclick: function () { pick = k; filt.querySelectorAll('button[data-k]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.k === k)); }); paint(); } })); });
    filt.querySelectorAll('button').forEach(function (b, i) { b.dataset.k = Object.keys(kinds)[i]; });
    var pastB = h('button', { type: 'button', textContent: 'Show past', onclick: function () { showPast = !showPast; pastB.textContent = showPast ? 'Hide past' : 'Show past'; paint(); } });
    filt.append(pastB);
    root.append(next, filt, list, h('p', { className: 'in-credit' }, 'Dates and times from the official schedules: ', h('a', { href: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', target: '_blank', rel: 'noopener noreferrer', textContent: 'Federal Reserve (FOMC)' }), ' and ', h('a', { href: 'https://www.bls.gov/schedule/news_release/', target: '_blank', rel: 'noopener noreferrer', textContent: 'US Bureau of Labor Statistics (CPI, jobs)' }), '. Times are shown in your time zone. Schedules can change; the source is final.'));
    var until = function (ms) { var d = Math.floor(ms / 86400000), hr = Math.floor(ms / 3600000) % 24, mi = Math.floor(ms / 60000) % 60; return d ? d + 'd ' + hr + 'h' : hr ? hr + 'h ' + mi + 'm' : mi + 'm'; };
    var paint = function () {
      var now = Date.now(), upcoming = ev.filter(function (e) { return e.t > now - 3600000; });
      next.replaceChildren.apply(next, ['fomc', 'cpi', 'nfp'].map(function (k) { var e = upcoming.find(function (x) { return x.kind === k; }); return h('div', { className: 'in-tile' }, h('span', { textContent: 'Next ' + kinds[k] }), h('b', { textContent: e ? until(Math.max(0, e.t - now)) : '—' }), h('small', { textContent: e ? new Date(e.t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not scheduled yet' })); }));
      var shown = ev.filter(function (e) { return (pick === 'all' || e.kind === pick) && (showPast || e.t > now - 3600000); }), month = '';
      list.replaceChildren();
      shown.forEach(function (e) {
        var d = new Date(e.t), m = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
        if (m !== month) { month = m; list.append(h('h3', { textContent: m })); }
        list.append(h('div', { className: 'pr-ev ' + e.kind + (e.t < now ? ' past' : '') },
          h('time', { dateTime: d.toISOString(), textContent: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) }),
          h('div', {}, h('b', { textContent: e.what }), h('small', { textContent: e.detail })),
          h('a', { href: e.src, target: '_blank', rel: 'noopener noreferrer', textContent: e.who + ' ↗' }),
          h('span', { className: 'pr-in', textContent: e.t > now ? 'in ' + until(e.t - now) : 'done' })));
      });
    };
    paint(); setInterval(paint, 30000);
  }

  ({ heatmap: heatmap, returns: returns, compare: compare, whales: whales, calendar: calendar })[main.dataset.product]();
})();
