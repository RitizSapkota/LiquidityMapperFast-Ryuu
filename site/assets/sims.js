// Ryuu Academy mini-simulations (Ryuu Capital, 2026-12-06). Small looping canvas animations that show each module's idea at a glance:
//   book     an order book ladder: bids and asks stacked by size, the spread in the middle, orders arriving, filling and pulling
//   heatmap  a resting buy wall absorbing market sells: price drifts down into it, the sells print, the wall holds, price turns
//   profile  a volume profile building bar by bar, with the POC and the value area (VAH, VAL, 70% of the volume)
//   rsi      price making a higher high while RSI makes a lower high (bearish divergence), over VWAP and its bands
//   risk     a long with entry, stop and target in R, and how close the liquidation price gets as leverage rises
//   replay   trades replayed one by one, the equity curve in R and the running expectancy
// Usage: <canvas class="sim" data-sim="book"></canvas> anywhere, and this script. Animates only while on screen; with reduced motion it draws
// one still frame. Illustrations with made-up numbers, not market data.
(function () {
  var C = { up: '#26B57A', dn: '#E05252', amber: '#F0A030', info: '#55A6D9', muted: '#9AA3A9', line: '#343B40', text: '#E6E8E9', bg: '#101214' };
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var rnd = function (seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; };
  var label = function (g, t, x, y, col, align) { g.fillStyle = col || C.muted; g.textAlign = align || 'left'; g.fillText(t, x, y); };

  var SIMS = {
    book: function (g, w, h, t) {
      var r = rnd(7), rows = 9, mid = h / 2, rh = (h - 16) / (rows * 2), cx = w / 2;
      for (var i = 0; i < rows; i++) {
        var a = 0.25 + 0.75 * Math.abs(Math.sin(i * 1.7 + t * 0.0011 + r() * 3)), b = 0.25 + 0.75 * Math.abs(Math.sin(i * 1.3 + t * 0.0009 + r() * 3));
        if (i === 3) b = 0.95 + 0.05 * Math.sin(t * 0.002);  // a large bid holding
        var ya = mid - (i + 1) * rh - 2, yb = mid + i * rh + 2;
        g.fillStyle = 'rgba(224,82,82,' + (0.25 + a * 0.55) + ')'; g.fillRect(cx + 34, ya, (w / 2 - 44) * a, rh - 2);
        g.fillStyle = 'rgba(38,181,122,' + (0.25 + b * 0.55) + ')'; g.fillRect(cx - 34 - (w / 2 - 44) * b, yb, (w / 2 - 44) * b, rh - 2);
        label(g, (100.5 + i * 0.5).toFixed(1), cx, ya + rh - 4, C.dn, 'center');
        label(g, (100 - i * 0.5).toFixed(1), cx, yb + rh - 4, C.up, 'center');
      }
      g.strokeStyle = C.amber; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(8, mid); g.lineTo(w - 8, mid); g.stroke(); g.setLineDash([]);
      label(g, 'ASKS', w - 8, 12, C.dn, 'right'); label(g, 'BIDS', 8, h - 4, C.up); label(g, 'spread', 8, mid - 3, C.amber);
    },
    heatmap: function (g, w, h, t) {
      var cols = 48, cw = w / cols, phase = (t / 60) % (cols * 2), wall = h * 0.68;
      for (var x = 0; x < cols; x++) for (var y = 0; y < 14; y++) {
        var yy = y * h / 14, near = Math.abs(yy - wall) < h / 14, v = near ? 0.85 : 0.1 + 0.25 * Math.abs(Math.sin(x * 0.4 + y * 1.3));
        if (near && x > phase * 0.6 + 20) v *= 0.7;
        g.fillStyle = near ? 'rgba(240,160,48,' + v + ')' : 'rgba(85,166,217,' + v * 0.6 + ')'; g.fillRect(x * cw, yy, cw + 0.5, h / 14 - 1);
      }
      g.strokeStyle = C.text; g.lineWidth = 1.6; g.beginPath();
      var n = Math.min(cols, Math.floor(phase));
      for (var i = 0; i <= n; i++) {
        var p = i < 26 ? h * 0.25 + (wall - h * 0.27) * (i / 26) + Math.sin(i) * 3 : wall - 4 - (i - 26) * 2.2 + Math.sin(i * 1.3) * 3;
        if (i === 0) g.moveTo(i * cw, p); else g.lineTo(i * cw, p);
        if (i >= 22 && i <= 27) { g.fillStyle = C.dn; g.fillRect(i * cw - 1, wall - 14, cw - 2, 10); }
      }
      g.stroke(); g.lineWidth = 1;
      label(g, 'buy wall', 6, wall - 6, C.amber); label(g, 'market sells absorbed', w - 6, 12, C.muted, 'right');
    },
    profile: function (g, w, h, t) {
      var levels = 18, lh = (h - 10) / levels, grow = still ? 1 : Math.min(1, ((t / 4000) % 1.4)), vols = [];
      for (var i = 0; i < levels; i++) vols.push(Math.exp(-Math.pow((i - 10.5) / 4.2, 2)) + 0.08 * Math.abs(Math.sin(i * 2.1)));
      var max = Math.max.apply(null, vols), poc = vols.indexOf(max), sum = vols.reduce(function (a, b) { return a + b; }, 0);
      var lo = poc, hi = poc, acc = vols[poc];
      while (acc < sum * 0.7) { var up = hi + 1 < levels ? vols[hi + 1] : -1, dn = lo - 1 >= 0 ? vols[lo - 1] : -1; if (up >= dn) acc += vols[++hi]; else acc += vols[--lo]; }
      for (var j = 0; j < levels; j++) {
        var y = 5 + (levels - 1 - j) * lh, len = (w * 0.62) * (vols[j] / max) * grow;
        g.fillStyle = j === poc ? C.amber : j >= lo && j <= hi ? 'rgba(85,166,217,.75)' : 'rgba(154,163,169,.35)';
        g.fillRect(10, y, len, lh - 2);
      }
      var yv = function (k) { return 5 + (levels - 1 - k) * lh + lh / 2; };
      label(g, 'POC', w - 8, yv(poc) + 4, C.amber, 'right'); label(g, 'VAH', w - 8, yv(hi) + 4, C.info, 'right'); label(g, 'VAL', w - 8, yv(lo) + 4, C.info, 'right');
    },
    rsi: function (g, w, h, t) {
      var top = h * 0.62, n = 60, k = still ? n : Math.min(n, Math.floor((t / 70) % (n + 25)));
      var price = function (i) { return top * 0.5 - Math.sin(i / 9.5) * top * 0.28 - (i > 40 ? (i - 40) * 0.5 : 0) + Math.sin(i * 1.7) * 2; };
      var vwap = function (i) { return top * 0.52 - Math.sin(i / 14) * top * 0.12; };
      ['rgba(85,166,217,.25)', C.info, 'rgba(85,166,217,.25)'].forEach(function (col, b) {
        g.strokeStyle = col; g.beginPath(); for (var i = 0; i < n; i++) { var y = vwap(i) + (b - 1) * top * 0.22; if (i === 0) g.moveTo(i * w / n, y); else g.lineTo(i * w / n, y); } g.stroke();
      });
      g.strokeStyle = C.text; g.lineWidth = 1.5; g.beginPath(); for (var i2 = 0; i2 < k; i2++) { if (i2 === 0) g.moveTo(0, price(0)); else g.lineTo(i2 * w / n, price(i2)); } g.stroke(); g.lineWidth = 1;
      g.strokeStyle = C.line; g.strokeRect(0.5, top + 6.5, w - 1, h - top - 8);
      var rsi = function (i) { return h - 4 - (h - top - 12) * (0.5 + Math.sin(i / 9.5) * 0.35 * (i > 30 ? 0.65 : 1)); };
      g.strokeStyle = C.amber; g.beginPath(); for (var i3 = 0; i3 < k; i3++) { if (i3 === 0) g.moveTo(0, rsi(0)); else g.lineTo(i3 * w / n, rsi(i3)); } g.stroke();
      if (k >= 54) {
        g.strokeStyle = C.dn; g.setLineDash([4, 3]);
        g.beginPath(); g.moveTo(15 * w / n, price(15)); g.lineTo(53 * w / n, price(53) - 2); g.stroke();
        g.beginPath(); g.moveTo(15 * w / n, rsi(15)); g.lineTo(53 * w / n, rsi(53)); g.stroke(); g.setLineDash([]);
        label(g, 'higher high, lower RSI: divergence', w - 6, 12, C.dn, 'right');
      }
      label(g, 'VWAP ± bands', 6, 12, C.info); label(g, 'RSI', 6, top + 18, C.amber);
    },
    risk: function (g, w, h, t) {
      var lev = still ? 10 : 2 + Math.floor(((t / 900) % 9)) * 2.5, entry = h * 0.45, stop = h * 0.62, target = entry - (stop - entry) * 2;
      var liq = Math.min(h - 6, entry + (h * 0.5) * (1 / lev) * 4);
      var band = function (y1, y2, col) { g.fillStyle = col; g.fillRect(40, Math.min(y1, y2), w - 120, Math.abs(y2 - y1)); };
      band(target, entry, 'rgba(38,181,122,.18)'); band(entry, stop, 'rgba(224,82,82,.18)');
      // Directive 21 §1.3: the liquidation label steps clear of the stop's when the two lines meet, and the verdict is short enough for a phone.
      var line = function (y, col, txt, ly) { g.strokeStyle = col; g.beginPath(); g.moveTo(40, y); g.lineTo(w - 80, y); g.stroke(); label(g, txt, w - 76, ly == null ? y + 4 : ly, col); };
      line(target, C.up, '+2R target'); line(entry, C.text, 'entry'); line(stop, C.dn, '−1R stop');
      var ly = Math.abs(liq - stop) < 13 ? (liq > stop ? stop + 17 : stop - 9) : liq + 4;
      g.setLineDash([4, 3]); line(liq, C.amber, 'liq ' + lev.toFixed(1) + '×', Math.min(h - 3, ly)); g.setLineDash([]);
      label(g, liq <= stop ? 'liq inside stop' : 'liq beyond stop', 6, h - 4, liq <= stop ? C.dn : C.up);
    },
    replay: function (g, w, h, t) {
      var r = rnd(11), n = 40, trades = [];
      for (var i = 0; i < n; i++) trades.push(r() < 0.42 ? 1.5 + r() * 1.5 : -1);
      var k = still ? n : Math.max(1, Math.floor((t / 160) % (n + 12))), eq = [0];
      for (var j = 0; j < Math.min(k, n); j++) eq.push(eq[j] + trades[j]);
      var all = [0]; for (var a = 0; a < n; a++) all.push(all[a] + trades[a]);
      var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), y = function (v) { return h - 18 - (v - lo) / (hi - lo || 1) * (h - 34); };
      g.strokeStyle = C.line; g.beginPath(); g.moveTo(0, y(0)); g.lineTo(w, y(0)); g.stroke();
      for (var b = 0; b < eq.length - 1; b++) { g.fillStyle = trades[b] > 0 ? C.up : C.dn; g.fillRect(b * w / n + 1, h - 12, w / n - 2, 8); }
      g.strokeStyle = C.amber; g.lineWidth = 1.6; g.beginPath(); eq.forEach(function (v, i) { if (i === 0) g.moveTo(0, y(v)); else g.lineTo(i * w / n, y(v)); }); g.stroke(); g.lineWidth = 1;
      var m = eq.length - 1, wins = trades.slice(0, m).filter(function (x) { return x > 0; }).length;
      label(g, 'trade ' + m + ' · win rate ' + (m ? Math.round(wins / m * 100) : 0) + '% · expectancy ' + (m ? (eq[m] / m).toFixed(2) : '0.00') + 'R', 6, 12, C.text);
    },
  };

  function mount(cv) {
    var draw = SIMS[cv.dataset.sim]; if (!draw || cv.dataset.simOn) return; cv.dataset.simOn = '1';
    cv.setAttribute('role', 'img'); if (!cv.getAttribute('aria-label')) cv.setAttribute('aria-label', 'Animated illustration: ' + cv.dataset.sim);
    var g = cv.getContext('2d'), visible = false, raf = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
    var frame = function (t) {
      var w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) { raf = 0; return; }
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.font = '10px "JetBrains Mono", ui-monospace, Consolas, monospace';
      draw(g, w, h, still ? 60000 : t);
      raf = visible && !still ? requestAnimationFrame(frame) : 0;
    };
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible && !raf) raf = requestAnimationFrame(frame); }).observe(cv);
    else { visible = true; raf = requestAnimationFrame(frame); }
  }
  function scan(root) { (root || document).querySelectorAll('canvas.sim[data-sim]').forEach(mount); }
  window.RyuuSim = { scan: scan, kinds: Object.keys(SIMS) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); }); else scan();
})();
