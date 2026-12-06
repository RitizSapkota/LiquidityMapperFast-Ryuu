// Ryuu Money Flow (Ryuu Capital, 2026-12-06). Live taker flow between what people pay with (USDT, USDC, FDUSD, BTC, EUR, TRY) and what they
// buy (BTC, ETH, SOL…), drawn as ribbons with a dot for every real trade: a market buy sends a green dot from the money into the coin, a
// market sell sends a red one back out. Ribbon width is the dollars traded on that pair in the window; node labels show net flow.
// Data: Binance's public market-data stream (data-stream.binance.vision, aggregate trades), read in the visitor's browser.
// Usage: <div class="ryuu-flow" data-window="300" data-compact></div> and this script. Market data, not advice.
(function () {
  var C = { up: '#26B57A', dn: '#E05252', amber: '#F0A030', info: '#55A6D9', muted: '#9AA3A9', line: '#343B40', text: '#E6E8E9', bg: '#101214' };
  var COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'SUI', 'ADA', 'LINK', 'PEPE', 'TRX', 'AVAX'];
  var QUOTES = ['USDT', 'USDC', 'FDUSD', 'BTC', 'EUR', 'TRY'];
  var PAIRS = [];
  COINS.forEach(function (c) { ['USDT', 'USDC', 'FDUSD'].forEach(function (q) { PAIRS.push([c, q]); }); });
  ['ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'LINK', 'AVAX'].forEach(function (c) { PAIRS.push([c, 'BTC']); });
  ['BTC', 'ETH', 'SOL', 'XRP'].forEach(function (c) { PAIRS.push([c, 'EUR']); PAIRS.push([c, 'TRY']); });
  var EXTRA = ['EURUSDT', 'USDTTRY'];   // to turn EUR and TRY into dollars
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function Flow(root) {
    var self = this, compact = root.hasAttribute('data-compact');
    this.win = (+root.dataset.window || 300) * 1000;
    this.pairs = {}; PAIRS.forEach(function (p) { self.pairs[p[0] + p[1]] = { coin: p[0], quote: p[1], buckets: new Map(), w: 0 }; });
    this.px = { BTCUSDT: 0, EURUSDT: 0, USDTTRY: 0 };
    this.dots = []; this.paused = false; this.status = 'CONNECTING';
    var cv = document.createElement('canvas'); cv.className = 'rf-canvas';
    var bar = document.createElement('div'); bar.className = 'rf-bar';
    if (!compact) {
      bar.innerHTML = '<b>MONEY FLOW</b><span class="rf-status"></span><span class="rf-sp"></span>';
      [['1m', 60], ['5m', 300], ['15m', 900]].forEach(function (w) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = w[0]; b.className = 'rf-w' + (self.win === w[1] * 1000 ? ' on' : '');
        b.onclick = function () { self.win = w[1] * 1000; bar.querySelectorAll('.rf-w').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        bar.appendChild(b);
      });
      var pause = document.createElement('button'); pause.type = 'button'; pause.className = 'rf-w'; pause.textContent = 'Pause';
      pause.onclick = function () { self.paused = !self.paused; pause.textContent = self.paused ? 'Resume' : 'Pause'; };
      bar.appendChild(pause);
    } else bar.innerHTML = '<b>LIVE MONEY FLOW</b><span class="rf-status"></span>';
    var foot = document.createElement('p'); foot.className = 'rf-foot';
    foot.textContent = 'Green dots: market buys (money into the coin). Red dots: market sells (money out). Ribbon width: dollars traded in the window. Binance spot, live. Not advice.';
    root.append(bar, cv); if (!compact) root.append(foot);
    this.root = root; this.cv = cv; this.g = cv.getContext('2d'); this.statusEl = bar.querySelector('.rf-status');
    this.connect();
    var loop = function (t) { self.frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  Flow.prototype.connect = function () {
    var self = this, names = Object.keys(this.pairs).concat(EXTRA).map(function (s) { return s.toLowerCase() + '@aggTrade'; });
    var ws = new WebSocket('wss://data-stream.binance.vision/stream?streams=' + names.join('/'));
    ws.onopen = function () { self.status = 'LIVE'; };
    ws.onclose = function () { self.status = 'RECONNECTING'; setTimeout(function () { self.connect(); }, 3000); };
    ws.onerror = function () { try { ws.close(); } catch (e) { /* closing */ } };
    ws.onmessage = function (m) { var d; try { d = JSON.parse(m.data).data; } catch (e) { return; } if (d && d.e === 'aggTrade') self.trade(d.s, +d.p, +d.q, d.m, d.T); };
  };

  Flow.prototype.usd = function (quote, amount) {
    if (quote === 'USDT' || quote === 'USDC' || quote === 'FDUSD') return amount;
    if (quote === 'BTC') return amount * this.px.BTCUSDT;
    if (quote === 'EUR') return amount * this.px.EURUSDT;
    if (quote === 'TRY') return this.px.USDTTRY ? amount / this.px.USDTTRY : 0;
    return 0;
  };

  Flow.prototype.trade = function (sym, price, qty, buyerIsMaker, at) {
    if (sym in this.px) this.px[sym] = price;
    var p = this.pairs[sym]; if (!p) return;
    var usd = this.usd(p.quote, price * qty); if (!(usd > 0)) return;
    var sec = Math.floor(at / 1000), b = p.buckets.get(sec) || { buy: 0, sell: 0 };
    if (buyerIsMaker) b.sell += usd; else b.buy += usd;
    p.buckets.set(sec, b);
    if (this.paused || still || document.hidden || this.dots.length > 900 || usd < 50) return;
    this.dots.push({ pair: sym, buy: !buyerIsMaker, usd: usd, t: 0, speed: 0.35 + Math.random() * 0.25, j: Math.random() - 0.5 });
  };

  /** Each pair's buys, sells and total in the window, and each node's totals. */
  Flow.prototype.sums = function (now) {
    var from = Math.floor((now - this.win) / 1000), nodes = { q: {}, c: {} }, total = 0, self = this;
    Object.keys(this.pairs).forEach(function (k) {
      var p = self.pairs[k], buy = 0, sell = 0;
      p.buckets.forEach(function (b, s) { if (s < from - 900) p.buckets.delete(s); else if (s >= from) { buy += b.buy; sell += b.sell; } });
      // Drawn by the square root of the dollars, so BTC/USDT does not swamp every other pair; the labels show the real dollars.
      p.buy = buy; p.sell = sell; p.vol = buy + sell; p.wt = Math.sqrt(p.vol); total += p.vol;
      var q = nodes.q[p.quote] = nodes.q[p.quote] || { vol: 0, net: 0, wt: 0 }, c = nodes.c[p.coin] = nodes.c[p.coin] || { vol: 0, net: 0, wt: 0 };
      q.vol += p.vol; q.wt += p.wt; q.net -= buy - sell; c.vol += p.vol; c.wt += p.wt; c.net += buy - sell;
    });
    return { nodes: nodes, total: total };
  };

  function money(v) { var a = Math.abs(v); return (v < 0 ? '−' : '') + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(0)); }

  Flow.prototype.layout = function (w, h, s) {
    var padT = 10, padB = 10, gap = 10, self = this, out = { q: {}, c: {} };
    var place = function (names, side, x) {
      var list = names.filter(function (n) { return s.nodes[side][n] && s.nodes[side][n].vol > 0; }).sort(function (a, b) { return s.nodes[side][b].wt - s.nodes[side][a].wt; });
      var room = h - padT - padB - gap * Math.max(0, list.length - 1), sum = list.reduce(function (a, n) { return a + s.nodes[side][n].wt; }, 0) || 1, y = padT;
      list.forEach(function (n) { var nd = s.nodes[side][n], hh = Math.max(3, room * nd.wt / sum); out[side][n] = { x: x, y: y, h: hh, acc: 0, net: nd.net, vol: nd.vol, wt: nd.wt }; y += hh + gap; });
    };
    var lw = Math.min(80, w * 0.16);
    place(QUOTES, 'q', lw); place(COINS, 'c', w - lw);
    // Ribbon bands: each pair takes its share of both nodes, stacked in the other side's order.
    var links = Object.keys(this.pairs).map(function (k) { return self.pairs[k]; }).filter(function (p) { return p.vol > 0 && out.q[p.quote] && out.c[p.coin]; });
    links.sort(function (a, b) { return out.c[a.coin].y - out.c[b.coin].y; });
    links.forEach(function (p) { var q = out.q[p.quote], hq = q.h * p.wt / q.wt; p.y0 = q.y + q.acc; p.h0 = hq; q.acc += hq; });
    links.sort(function (a, b) { return out.q[a.quote].y - out.q[b.quote].y; });
    links.forEach(function (p) { var c = out.c[p.coin], hc = c.h * p.wt / c.wt; p.y1 = c.y + c.acc; p.h1 = hc; c.acc += hc; });
    // Ease toward the new places so the picture flows instead of jumping.
    links.forEach(function (p) { ['y0', 'h0', 'y1', 'h1'].forEach(function (k) { var e = '_' + k; p[e] = p[e] === undefined ? p[k] : p[e] + (p[k] - p[e]) * 0.12; }); });
    return { nodes: out, links: links, x0: lw, x1: w - lw };
  };

  function bez(x0, y0, x1, y1, t) { var mx = (x0 + x1) / 2, u = 1 - t; return { x: u * u * u * x0 + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * x1, y: u * u * u * y0 + 3 * u * u * t * y0 + 3 * u * t * t * y1 + t * t * t * y1 }; }

  Flow.prototype.frame = function (t) {
    var cv = this.cv, g = this.g, dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    if (this.statusEl) { this.statusEl.textContent = this.status; this.statusEl.className = 'rf-status ' + this.status.toLowerCase(); }
    var now = Date.now(), s = this.sums(now), L = this.layout(w, h, s), self = this;
    g.font = '11px "JetBrains Mono", ui-monospace, Consolas, monospace';
    if (!s.total) { g.fillStyle = C.muted; g.textAlign = 'center'; g.fillText(this.status === 'LIVE' ? 'Waiting for trades…' : 'Connecting to the live market…', w / 2, h / 2); return; }
    // Ribbons, tinted by which way the money went on that pair.
    L.links.forEach(function (p) {
      var x0 = L.x0 + 8, x1 = L.x1 - 8, mx = (x0 + x1) / 2, lean = (p.buy - p.sell) / (p.vol || 1);
      g.beginPath();
      g.moveTo(x0, p._y0); g.bezierCurveTo(mx, p._y0, mx, p._y1, x1, p._y1);
      g.lineTo(x1, p._y1 + p._h1); g.bezierCurveTo(mx, p._y1 + p._h1, mx, p._y0 + p._h0, x0, p._y0 + p._h0); g.closePath();
      var rgb = lean > 0.08 ? '38,181,122' : lean < -0.08 ? '224,82,82' : '85,166,217', a = 0.07 + Math.min(0.13, Math.abs(lean) * 0.25);
      var grad = g.createLinearGradient(x0, 0, x1, 0); grad.addColorStop(0, 'rgba(' + rgb + ',' + (a * 0.6) + ')'); grad.addColorStop(0.5, 'rgba(' + rgb + ',' + a + ')'); grad.addColorStop(1, 'rgba(' + rgb + ',' + (a * 0.6) + ')');
      g.fillStyle = grad; g.fill();
      g.strokeStyle = 'rgba(' + rgb + ',' + (a + 0.12) + ')'; g.lineWidth = 0.8; g.stroke();
    });
    // The dots: each a real trade, riding its pair's ribbon; buys go into the coin, sells come back out.
    var dt = still ? 0 : 1 / 60;
    var byKey = {}; L.links.forEach(function (p) { byKey[p.coin + p.quote] = p; });
    this.dots = this.dots.filter(function (d) {
      var p = byKey[d.pair]; if (!p) return false;
      d.t += dt * d.speed * (self.paused ? 0 : 1); if (d.t >= 1) return false;
      var f = d.buy ? d.t : 1 - d.t, ya = p._y0 + p._h0 * (0.5 + d.j * 0.8), yb = p._y1 + p._h1 * (0.5 + d.j * 0.8);
      var pt = bez(L.x0 + 8, ya, L.x1 - 8, yb, f), r = Math.max(1.4, Math.min(6, 1.4 + (Math.log10(d.usd) - 2) * 1.2));
      g.globalAlpha = 0.9 * Math.sin(Math.PI * d.t) + 0.1;
      g.fillStyle = d.buy ? 'rgba(38,181,122,.25)' : 'rgba(224,82,82,.25)'; g.beginPath(); g.arc(pt.x, pt.y, r * 2.4, 0, 6.283); g.fill();
      g.fillStyle = d.buy ? '#3DF0A0' : '#FF6B6B'; g.beginPath(); g.arc(pt.x, pt.y, r, 0, 6.283); g.fill();
      return true;
    });
    g.globalAlpha = 1;
    // Nodes with names and net flow.
    var node = function (n, name, left) {
      g.fillStyle = name === 'BTC' && left ? C.amber : left ? C.info : C.amber; g.fillRect(left ? n.x - 6 : n.x, n.y, 6, n.h);
      if (n.h < 9 && self.root.hasAttribute('data-compact')) return;
      if (n.h < 6) { g.font = '9px "JetBrains Mono", ui-monospace, Consolas, monospace'; }
      g.textAlign = left ? 'right' : 'left'; var tx = left ? n.x - 10 : n.x + 10, ty = n.y + Math.min(n.h / 2 + 4, 13);
      g.fillStyle = C.text; g.fillText(name, tx, ty);
      g.font = '11px "JetBrains Mono", ui-monospace, Consolas, monospace';
      if (n.h >= 22) { g.fillStyle = left ? C.muted : n.net >= 0 ? C.up : C.dn; g.fillText(left ? money(n.vol) : (n.net >= 0 ? '+' : '') + money(n.net), tx, ty + 12); }
    };
    Object.keys(L.nodes.q).forEach(function (k) { node(L.nodes.q[k], k, true); });
    Object.keys(L.nodes.c).forEach(function (k) { node(L.nodes.c[k], k, false); });
  };

  function boot() { document.querySelectorAll('.ryuu-flow:not([data-on])').forEach(function (r) { r.setAttribute('data-on', '1'); new Flow(r); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
