// Ryuu Money Flow (Ryuu Capital, 2026-12-06; multi-exchange 2026-12-07, directive 11 §3). Live taker flow drawn as ribbons with a dot for
// every real trade: a market buy sends a green dot from the money into the coin, a market sell sends a red one back out. Ribbon width is the
// dollars traded in the window; node labels show net flow. Left side: the venues (All exchanges) or what people pay with (one venue).
// Data: the exchanges' own public trade streams, read in the visitor's browser: Binance spot (data-stream.binance.vision) and USDⓈ-M perps
// (fstream.binance.com/market: Binance moved trade streams there; the old path connects and sends nothing), Coinbase Exchange, Bybit spot and linear perps, OKX spot and swaps (contract sizes from OKX's public instruments),
// Hyperliquid perps. Nothing is estimated: a venue that does not connect shows as offline and adds nothing.
// Usage: <div class="ryuu-flow" data-window="300" data-compact></div> and this script. Market data, not advice.
(function () {
  // Directive 15 §2.2: the canvas draws in the theme's colours (in a terminal tab, the terminal's), read again whenever the theme changes.
  var C = {};
  var readC = function () { var cs = getComputedStyle(document.documentElement), g = function (n, f) { return cs.getPropertyValue(n).trim() || f; };
    C.up = g('--up', '#26B57A'); C.dn = g('--down', '#E05252'); C.amber = g('--gold', '#F0A030'); C.info = g('--ui', '#55A6D9'); C.muted = g('--muted', '#9AA3A9'); C.line = g('--line', '#343B40'); C.text = g('--text', '#E6E8E9'); C.bg = g('--panel', '#101214'); };
  readC(); window.addEventListener('ryuu-theme', readC);
  var COINS = ['BTC', 'ETH', 'HYPE', 'SOL', 'XRP', 'BNB', 'DOGE', 'SUI', 'ADA', 'LINK', 'PEPE', 'TRX', 'AVAX'];   // BTC, ETH, HYPE, SOL first (directive 12)
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var VENUES = [['all', 'All Exchanges (Aggregated)'], ['binance', 'Binance'], ['coinbase', 'Coinbase'], ['bybit', 'Bybit'], ['okx', 'OKX'], ['hyperliquid', 'Hyperliquid']];
  var NAME = { binance: 'Binance', coinbase: 'Coinbase', bybit: 'Bybit', okx: 'OKX', hyperliquid: 'Hyperliquid' };
  var HAS = { binance: { spot: 1, perp: 1 }, coinbase: { spot: 1 }, bybit: { spot: 1, perp: 1 }, okx: { spot: 1, perp: 1 }, hyperliquid: { perp: 1 } };
  var STORE = 'ryuu.flow.view';

  // ---- the feeds: each calls add(feedId, coin, quote, usd, isTakerBuy, ms) per trade and says when it is up or down ----
  function socket(self, id, url, onopen, onmsg, ping) {
    var ws, timer;
    var go = function () {
      try { ws = new WebSocket(url); } catch (e) { self.state(id, 'OFFLINE'); return; }
      ws.onopen = function () { onopen(ws); if (ping) timer = setInterval(function () { try { ws.send(ping); } catch (e) { /* closed */ } }, 18000); };
      ws.onclose = function () { clearInterval(timer); self.state(id, 'RECONNECTING'); setTimeout(go, 4000); };
      ws.onerror = function () { try { ws.close(); } catch (e) { /* closing */ } };
      ws.onmessage = function (m) { var d; try { d = JSON.parse(m.data); } catch (e) { return; } if (self.states[id] !== 'LIVE') self.state(id, 'LIVE'); onmsg(d); };   // live once data arrives, not when it opens
    };
    self.state(id, 'CONNECTING'); go();
  }
  var FEEDS = {
    'binance-spot': function (self, add) {
      var px = { BTCUSDT: 0, EURUSDT: 0, USDTTRY: 0 }, map = {};
      COINS.forEach(function (c) { ['USDT', 'USDC', 'FDUSD'].forEach(function (q) { map[c + q] = [c, q]; }); });
      ['ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'LINK', 'AVAX'].forEach(function (c) { map[c + 'BTC'] = [c, 'BTC']; });
      ['BTC', 'ETH', 'SOL', 'XRP'].forEach(function (c) { map[c + 'EUR'] = [c, 'EUR']; map[c + 'TRY'] = [c, 'TRY']; });
      var usd = function (q, a) { return q === 'BTC' ? a * px.BTCUSDT : q === 'EUR' ? a * px.EURUSDT : q === 'TRY' ? (px.USDTTRY ? a / px.USDTTRY : 0) : a; };
      var names = Object.keys(map).concat(['EURUSDT', 'USDTTRY']).map(function (s) { return s.toLowerCase() + '@aggTrade'; });
      socket(self, 'binance-spot', 'wss://data-stream.binance.vision/stream?streams=' + names.join('/'), function () {}, function (m) {
        var d = m.data; if (!d || d.e !== 'aggTrade') return;
        if (d.s in px) px[d.s] = +d.p;
        var k = map[d.s]; if (k) add('binance-spot', k[0], k[1], usd(k[1], d.p * d.q), !d.m, d.T);
      });
    },
    'binance-perp': function (self, add) {
      var map = {}; COINS.forEach(function (c) { map[(c === 'PEPE' ? '1000PEPE' : c) + 'USDT'] = c; });
      socket(self, 'binance-perp', 'wss://fstream.binance.com/market/stream?streams=' + Object.keys(map).map(function (s) { return s.toLowerCase() + '@aggTrade'; }).join('/'), function () {}, function (m) {
        var d = m.data; if (!d || d.e !== 'aggTrade' || !map[d.s]) return;
        add('binance-perp', map[d.s], 'USDT', d.p * d.q, !d.m, d.T);
      });
    },
    'coinbase-spot': function (self, add) {
      var ids = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'SUI', 'ADA', 'LINK', 'AVAX'].map(function (c) { return c + '-USD'; });
      socket(self, 'coinbase-spot', 'wss://ws-feed.exchange.coinbase.com', function (ws) { ws.send(JSON.stringify({ type: 'subscribe', product_ids: ids, channels: ['matches'] })); }, function (d) {
        // The match side is the maker's: a resting sell filled means the taker bought.
        if (d.type !== 'match') return;
        add('coinbase-spot', String(d.product_id).split('-')[0], 'USD', d.price * d.size, d.side === 'sell', Date.parse(d.time));
      });
    },
    'bybit-spot': function (self, add) { bybit(self, add, 'spot'); },
    'bybit-perp': function (self, add) { bybit(self, add, 'linear'); },
    'okx-spot': function (self, add) { okx(self, add, 'SPOT'); },
    'okx-perp': function (self, add) { okx(self, add, 'SWAP'); },
    'hyperliquid-perp': function (self, add) {
      var hl = COINS.map(function (c) { return c === 'PEPE' ? 'kPEPE' : c; });
      socket(self, 'hyperliquid-perp', 'wss://api.hyperliquid.xyz/ws', function (ws) { hl.forEach(function (c) { ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: c } })); }); }, function (m) {
        if (m.channel !== 'trades' || !Array.isArray(m.data)) return;
        m.data.forEach(function (t) { add('hyperliquid-perp', t.coin === 'kPEPE' ? 'PEPE' : t.coin, 'USDC', t.px * t.sz, t.side === 'B', t.time); });
      }, JSON.stringify({ method: 'ping' }));
    },
  };
  function bybit(self, add, cat) {
    var id = cat === 'spot' ? 'bybit-spot' : 'bybit-perp', map = {};
    COINS.forEach(function (c) { map[(cat === 'linear' && c === 'PEPE' ? '1000PEPE' : c) + 'USDT'] = c; });
    var topics = Object.keys(map).map(function (s) { return 'publicTrade.' + s; });
    socket(self, id, 'wss://stream.bybit.com/v5/public/' + cat, function (ws) {
      for (var i = 0; i < topics.length; i += 10) ws.send(JSON.stringify({ op: 'subscribe', args: topics.slice(i, i + 10) }));
    }, function (m) {
      if (!m.topic || !Array.isArray(m.data)) return;
      m.data.forEach(function (t) { var c = map[t.s]; if (c) add(id, c, 'USDT', t.p * t.v, t.S === 'Buy', t.T); });
    }, JSON.stringify({ op: 'ping' }));
  }
  function okx(self, add, type) {
    var id = type === 'SPOT' ? 'okx-spot' : 'okx-perp';
    self.state(id, 'CONNECTING');
    // OKX's own instrument list: which markets exist, and each swap's contract size (a swap trade's size is in contracts).
    fetch('https://www.okx.com/api/v5/public/instruments?instType=' + type).then(function (r) { return r.json(); }).then(function (j) {
      var map = {};
      (j.data || []).forEach(function (x) {
        var base = String(x.instId).split('-')[0], quote = String(x.instId).split('-')[1];
        if (COINS.indexOf(base) < 0 || quote !== 'USDT') return;
        if (type === 'SWAP') { if (x.ctType === 'linear' && x.ctValCcy === base && +x.ctVal > 0) map[x.instId] = [base, +x.ctVal]; }
        else map[x.instId] = [base, 1];
      });
      var ids = Object.keys(map); if (!ids.length) { self.state(id, 'OFFLINE'); return; }
      socket(self, id, 'wss://ws.okx.com:8443/ws/v5/public', function (ws) { ws.send(JSON.stringify({ op: 'subscribe', args: ids.map(function (i) { return { channel: 'trades', instId: i }; }) })); }, function (m) {
        if (!m.arg || m.arg.channel !== 'trades' || !Array.isArray(m.data)) return;
        m.data.forEach(function (t) { var k = map[t.instId]; if (k) add(id, k[0], 'USDT', t.px * t.sz * k[1], t.side === 'buy', +t.ts); });
      }, 'ping');
    }).catch(function () { self.state(id, 'OFFLINE'); });
  }

  function Flow(root) {
    var self = this, compact = root.hasAttribute('data-compact');
    this.win = (+root.dataset.window || 300) * 1000;
    this.streams = {}; this.states = {}; this.started = {}; this.dots = []; this.paused = false;
    var saved = {}; try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { /* none */ }
    this.view = { venue: HAS[saved.venue] || saved.venue === 'all' ? saved.venue : 'all', mkt: ['spot', 'perp', 'both'].indexOf(saved.mkt) >= 0 ? saved.mkt : 'both' };
    var cv = document.createElement('canvas'); cv.className = 'rf-canvas';
    var bar = document.createElement('div'); bar.className = 'rf-bar';
    var title = document.createElement('b'); title.textContent = compact ? 'LIVE MONEY FLOW' : 'MONEY FLOW';
    var status = document.createElement('span'); status.className = 'rf-status';
    var src = document.createElement('span'); src.className = 'rf-src';
    bar.append(title, src, status);
    var ctl = document.createElement('div'); ctl.className = 'rf-ctl';
    var sel = document.createElement('select'); sel.className = 'rf-sel'; sel.setAttribute('aria-label', 'Exchange');
    VENUES.forEach(function (v) { var o = document.createElement('option'); o.value = v[0]; o.textContent = v[1]; sel.appendChild(o); });
    sel.value = this.view.venue;
    sel.onchange = function () { self.setView({ venue: sel.value }); };
    ctl.appendChild(sel);
    this.pills = {};
    [['spot', 'Spot'], ['perp', 'Perp'], ['both', 'Both']].forEach(function (m) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = m[1]; b.className = 'rf-w rf-m';
      b.onclick = function () { self.setView({ mkt: m[0] }); };
      self.pills[m[0]] = b; ctl.appendChild(b);
    });
    if (!compact) {
      var sp = document.createElement('span'); sp.className = 'rf-sp'; ctl.appendChild(sp);
      [['1m', 60], ['5m', 300], ['15m', 900]].forEach(function (w) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = w[0]; b.className = 'rf-w rf-win' + (self.win === w[1] * 1000 ? ' on' : '');
        b.onclick = function () { self.win = w[1] * 1000; ctl.querySelectorAll('.rf-win').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        ctl.appendChild(b);
      });
      var pause = document.createElement('button'); pause.type = 'button'; pause.className = 'rf-w'; pause.textContent = 'Pause';
      pause.onclick = function () { self.paused = !self.paused; pause.textContent = self.paused ? 'Resume' : 'Pause'; };
      ctl.appendChild(pause);
    }
    var foot = document.createElement('p'); foot.className = 'rf-foot';
    root.append(bar, ctl, cv); if (!compact) root.append(foot);
    this.root = root; this.cv = cv; this.g = cv.getContext('2d'); this.statusEl = status; this.srcEl = src; this.footEl = foot; this.sel = sel;
    this.setView({});
    var loop = function (t) { self.frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  /** The feeds the view reads, e.g. ['binance-spot', 'binance-perp']. */
  Flow.prototype.feeds = function () {
    var v = this.view, out = [];
    Object.keys(HAS).forEach(function (ven) {
      if (v.venue !== 'all' && v.venue !== ven) return;
      ['spot', 'perp'].forEach(function (m) { if (HAS[ven][m] && (v.mkt === 'both' || v.mkt === m)) out.push(ven + '-' + m); });
    });
    return out;
  };
  Flow.prototype.setView = function (patch) {
    var v = this.view; Object.keys(patch).forEach(function (k) { v[k] = patch[k]; });
    // The market the visitor picked is kept apart from one forced by a venue, so going back to All exchanges brings it back.
    if (patch.mkt) this.want = patch.mkt; else if (this.want) v.mkt = this.want; else this.want = v.mkt;
    // A venue without that market (Coinbase perps, Hyperliquid spot): switch to the one it has.
    if (v.venue !== 'all') { var h = HAS[v.venue]; if (v.mkt === 'spot' && !h.spot) v.mkt = 'perp'; if (v.mkt === 'perp' && !h.perp) v.mkt = 'spot'; if (v.mkt === 'both' && !(h.spot && h.perp)) v.mkt = h.spot ? 'spot' : 'perp'; }
    var self = this, one = v.venue !== 'all' ? HAS[v.venue] : null;
    Object.keys(this.pills).forEach(function (m) {
      var b = self.pills[m], ok = !one || (m === 'both' ? one.spot && one.perp : one[m]);
      b.classList.toggle('on', v.mkt === m); b.disabled = !ok; b.title = ok ? '' : NAME[v.venue] + ' has no ' + (m === 'both' ? 'spot and perp markets here' : m + ' market here');
    });
    this.sel.value = v.venue;
    try { localStorage.setItem(STORE, JSON.stringify({ venue: v.venue, mkt: this.want })); } catch (e) { /* private mode */ }
    var add = function (feed, coin, quote, usd, buy, at) { self.trade(feed, coin, quote, usd, buy, at); };
    this.feeds().forEach(function (f) { if (!self.started[f]) { self.started[f] = 1; FEEDS[f](self, add); } });
    var mk = v.mkt === 'both' ? 'SPOT + PERP' : v.mkt.toUpperCase();
    this.srcEl.textContent = 'SOURCE: ' + (v.venue === 'all' ? 'ALL EXCHANGES' : NAME[v.venue].toUpperCase()) + ' (' + mk + ')';
    var list = this.feeds().map(function (f) { var p = f.split('-'); return NAME[p[0]] + ' ' + p[1]; }).join(', ');
    this.srcEl.title = 'Live taker trades from: ' + list;
    this.footEl.textContent = 'Green dots: market buys (money into the coin). Red dots: market sells (money out). Ribbon width: dollars traded in the window. Live taker trades from ' + list + ' (public feeds; not all of crypto). Not advice.';
    this.dots = [];
  };
  Flow.prototype.state = function (id, s) { this.states[id] = s; };

  Flow.prototype.trade = function (feed, coin, quote, usd, buy, at) {
    if (!(usd > 0) || !isFinite(usd)) return;
    var key = feed + '|' + coin + '|' + quote, p = this.streams[key];
    if (!p) p = this.streams[key] = { feed: feed, venue: feed.split('-')[0], mkt: feed.split('-')[1], coin: coin, quote: quote, buckets: new Map() };
    var sec = Math.floor((at || Date.now()) / 1000), b = p.buckets.get(sec) || { buy: 0, sell: 0 };
    if (buy) b.buy += usd; else b.sell += usd;
    p.buckets.set(sec, b);
    if (this.paused || still || document.hidden || this.dots.length > 900 || usd < (this.view.venue === 'all' ? 400 : 50) || this.feeds().indexOf(feed) < 0) return;
    this.dots.push({ key: key, buy: buy, usd: usd, t: 0, speed: 0.35 + Math.random() * 0.25, j: Math.random() - 0.5 });
  };

  /** The left node a stream feeds in this view: its venue (all exchanges) or what it was paid with (one venue). */
  Flow.prototype.leftOf = function (p) {
    if (this.view.venue === 'all') return NAME[p.venue] + (HAS[p.venue].spot && HAS[p.venue].perp ? (p.mkt === 'perp' ? ' perp' : ' spot') : '');
    return p.quote + (this.view.mkt === 'both' && p.mkt === 'perp' ? ' perp' : '');
  };

  /** Each link's buys, sells and total in the window (streams that share a left node and a coin are added up), and each node's totals. */
  Flow.prototype.sums = function (now) {
    var from = Math.floor((now - this.win) / 1000), nodes = { q: {}, c: {} }, links = this.links || (this.links = {}), total = 0, self = this, use = this.feeds();
    Object.keys(links).forEach(function (k) { links[k].buy = 0; links[k].sell = 0; });
    Object.keys(this.streams).forEach(function (k) {
      var p = self.streams[k], buy = 0, sell = 0;
      p.buckets.forEach(function (b, s) { if (s < from - 900) p.buckets.delete(s); else if (s >= from) { buy += b.buy; sell += b.sell; } });
      if (use.indexOf(p.feed) < 0) return;
      var left = self.leftOf(p), lk = left + '>' + p.coin, l = links[lk] || (links[lk] = { quote: left, coin: p.coin, buy: 0, sell: 0 });
      l.buy += buy; l.sell += sell; p.link = lk;
    });
    Object.keys(links).forEach(function (k) {
      var p = links[k];
      // Drawn by the square root of the dollars, so BTC does not swamp every other coin; the labels show the real dollars.
      p.vol = p.buy + p.sell; p.wt = Math.sqrt(p.vol); total += p.vol;
      if (!p.vol) return;
      var q = nodes.q[p.quote] = nodes.q[p.quote] || { vol: 0, net: 0, wt: 0 }, c = nodes.c[p.coin] = nodes.c[p.coin] || { vol: 0, net: 0, wt: 0 };
      q.vol += p.vol; q.wt += p.wt; q.net -= p.buy - p.sell; c.vol += p.vol; c.wt += p.wt; c.net += p.buy - p.sell;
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
    var g = this.g, lw = 44; Object.keys(s.nodes.q).forEach(function (n) { lw = Math.max(lw, g.measureText(n).width + 18); }); lw = Math.min(lw, w * 0.3);
    place(Object.keys(s.nodes.q), 'q', lw); place(COINS, 'c', w - lw);
    // Ribbon bands: each pair takes its share of both nodes, stacked in the other side's order.
    var links = Object.keys(this.links).map(function (k) { return self.links[k]; }).filter(function (p) { return p.vol > 0 && out.q[p.quote] && out.c[p.coin]; });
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
    var st = this.states, use = this.feeds(), live = use.filter(function (f) { return st[f] === 'LIVE'; }).length;
    this.status = live ? 'LIVE' : 'CONNECTING';
    this.statusEl.textContent = live ? 'LIVE ' + live + '/' + use.length : 'CONNECTING';
    this.statusEl.className = 'rf-status ' + (live ? 'live' : 'connecting');
    this.statusEl.title = use.map(function (f) { return f.replace('-', ' ') + ': ' + (st[f] || 'CONNECTING').toLowerCase(); }).join('\n');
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
    var byKey = {}; L.links.forEach(function (p) { byKey[p.quote + '>' + p.coin] = p; });
    this.dots = this.dots.filter(function (d) {
      var sp = self.streams[d.key], p = sp && byKey[sp.link]; if (!p) return false;
      d.t += dt * d.speed * (self.paused ? 0 : 1); if (d.t >= 1) return false;
      var f = d.buy ? d.t : 1 - d.t, ya = p._y0 + p._h0 * (0.5 + d.j * 0.8), yb = p._y1 + p._h1 * (0.5 + d.j * 0.8);
      var pt = bez(L.x0 + 8, ya, L.x1 - 8, yb, f), r = Math.max(1.4, Math.min(6, 1.4 + (Math.log10(d.usd) - 2) * 1.2));
      g.globalAlpha = 0.9 * Math.sin(Math.PI * d.t) + 0.1;
      g.fillStyle = d.buy ? 'rgba(38,181,122,.25)' : 'rgba(224,82,82,.25)'; g.beginPath(); g.arc(pt.x, pt.y, r * 2.4, 0, 6.283); g.fill();
      g.fillStyle = d.buy ? C.up : C.dn; g.beginPath(); g.arc(pt.x, pt.y, r, 0, 6.283); g.fill();
      return true;
    });
    g.globalAlpha = 1;
    // Nodes with names and net flow.
    var node = function (n, name, left) {
      g.fillStyle = left ? C.info : C.amber; g.fillRect(left ? n.x - 6 : n.x, n.y, 6, n.h);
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
