// Ryuu Academy walkthroughs (Ryuu Capital, 2026-12-07, directive 11 §4): one playable, step-by-step animation per module, with Play / Pause,
// Step and Replay. Each shows a market mechanic happening; the numbers are a worked example (labelled "Illustration"), never market data.
// Usage: <div class="walk" data-walk="foundations"></div> and this script (it mounts every .walk it finds; RyuuWalk.scan(root) for new ones).
(function () {
  var C = { up: '#26B57A', dn: '#E05252', amber: '#F0A030', info: '#55A6D9', muted: '#9AA3A9', line: '#343B40', text: '#E6E8E9', bg: '#101214', jade: '#2BFFB0' };
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ease = function (p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var rnd = function (seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; };
  var FONT = '"JetBrains Mono", ui-monospace, Consolas, monospace';
  function text(g, t, x, y, col, align, size, bold) { g.font = (bold ? '700 ' : '') + (size || 11) + 'px ' + FONT; g.fillStyle = col || C.muted; g.textAlign = align || 'left'; g.fillText(t, x, y); }
  function hline(g, y, x0, x1, col, dash, wdt) { g.save(); g.strokeStyle = col; g.lineWidth = wdt || 1; if (dash) g.setLineDash(dash); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.restore(); }
  function path(g, pts, col, wdt) { g.strokeStyle = col; g.lineWidth = wdt || 1.6; g.beginPath(); pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke(); }

  // ---- worked examples, made once ----
  // Auction: twelve candles balancing around 100, then six breaking out above value.
  var CANDLES = (function () {
    var r = rnd(7), out = [], px = 100;
    for (var i = 0; i < 18; i++) {
      var o = px, drift = i < 12 ? (100 - px) * 0.35 + (r() - 0.5) * 4 : 1.4 + r() * 1.2, c = o + drift, hi = Math.max(o, c) + r() * 1.5, lo = Math.min(o, c) - r() * 1.5;
      out.push({ o: o, c: c, h: hi, l: lo }); px = c;
    }
    return out;
  })();
  function profileOf(cs) {
    var bins = {}; cs.forEach(function (k) { for (var p = Math.ceil(k.l); p <= Math.floor(k.h); p++) bins[p] = (bins[p] || 0) + 1 + (Math.abs(p - (k.o + k.c) / 2) < 1.2 ? 1.5 : 0); });
    var keys = Object.keys(bins).map(Number).sort(function (a, b) { return a - b; }), tot = keys.reduce(function (s, k) { return s + bins[k]; }, 0), poc = keys[0];
    keys.forEach(function (k) { if (bins[k] > bins[poc]) poc = k; });
    // Value area: grow out from the POC, the busier neighbour first, until 70% of the volume is inside.
    var lo = poc, hi = poc, inside = bins[poc];
    while (inside < tot * 0.7) { var up = bins[hi + 1] || 0, dn = bins[lo - 1] || 0; if (!up && !dn) break; if (up >= dn) { hi++; inside += up; } else { lo--; inside += dn; } }
    return { bins: bins, keys: keys, poc: poc, val: lo, vah: hi };
  }
  // Indicators: a run up, a pullback, a weaker push to a higher high, then a roll over. RSI(14) worked out from it (Wilder).
  var PRICE = (function () {
    var out = [], r = rnd(2), px = 100;
    for (var i = 0; i < 90; i++) {
      var step = i < 45 ? 0.75 : i < 56 ? -0.8 : i < 72 ? 0.62 : -0.55;
      px += step + (r() - 0.5) * 3.2; out.push(px);
    }
    return out;
  })();
  var RSI = (function () {
    var out = [], ag = 0, al = 0, n = 14;
    PRICE.forEach(function (p, i) {
      if (!i) { out.push(50); return; }
      var ch = p - PRICE[i - 1], gn = Math.max(0, ch), ls = Math.max(0, -ch);
      if (i <= n) { ag += gn / n; al += ls / n; } else { ag = (ag * (n - 1) + gn) / n; al = (al * (n - 1) + ls) / n; }
      out.push(al === 0 ? 100 : 100 - 100 / (1 + ag / al));
    });
    return out;
  })();
  var JOURNAL = [2, -1, -1, 2.5, -1, 1.5, -1, 3, -1, -1];

  var WALKS = {
    foundations: {
      title: 'Foundations: the order book and funding',
      steps: [
        'The order book. Asks (sellers) wait above the price, bids (buyers) below. The gap between the best ask and best bid is the spread.',
        'A market buy arrives. It fills against the best ask, then the next level up: the price you pay walks higher (slippage).',
        'Makers pull their orders. The levels near the price empty out and the spread widens: the same order would now slip further.',
        'Makers come back and refill the book. The spread tightens again.',
        'Funding on a perpetual: when the perp trades above spot, longs pay shorts at each funding time (every 8 hours on most exchanges).'],
      draw: function (g, w, h, s, p) {
        if (s === 4) return funding(g, w, h, p);
        var mid = h / 2, lvl = Math.min(24, (h - 40) / 13), base = [26, 34, 52, 40, 64, 48], x0 = w * 0.32, maxW = Math.min(w * 0.5, w - x0 - 112); // room for the spread label on a phone
        var askLeft = [1, 1, 1, 1, 1, 1], bidLeft = [1, 1, 1, 1, 1, 1], gapA = 0, gapB = 0;
        if (s === 1) { var eat = ease(p) * 2.2; askLeft[0] = clamp(1 - eat, 0, 1); askLeft[1] = clamp(2 - eat, 0, 1); askLeft[2] = clamp(3 - eat, 0, 1) * (eat > 2 ? 1 - (eat - 2) * 0.6 : 1); }
        if (s === 2) { var pull = ease(p); askLeft[0] = askLeft[1] = bidLeft[0] = bidLeft[1] = 1 - pull; gapA = gapB = pull * 2; }
        if (s === 3) { var back = ease(p); askLeft[0] = askLeft[1] = bidLeft[0] = bidLeft[1] = back; gapA = gapB = (1 - back) * 2; }
        text(g, 'PRICE', x0 - 12, 16, C.muted, 'right', 10); text(g, 'SIZE', x0, 16, C.muted, 'left', 10);
        for (var i = 0; i < 6; i++) {
          var ya = mid - (i + 1) * lvl - 4, yb = mid + i * lvl + 4, wa = base[i] / 64 * maxW * askLeft[i], wb = base[5 - i] / 64 * maxW * bidLeft[i];
          g.fillStyle = 'rgba(224,82,82,' + (0.25 + 0.5 * askLeft[i]) + ')'; g.fillRect(x0, ya, wa, lvl - 3);
          g.fillStyle = 'rgba(38,181,122,' + (0.25 + 0.5 * bidLeft[i]) + ')'; g.fillRect(x0, yb, wb, lvl - 3);
          text(g, (60000 + (i + 1) * 10).toLocaleString('en-US'), x0 - 12, ya + lvl - 8, askLeft[i] > 0.05 ? C.dn : C.line, 'right');
          text(g, (60000 - i * 10).toLocaleString('en-US'), x0 - 12, yb + lvl - 8, bidLeft[i] > 0.05 ? C.up : C.line, 'right');
        }
        // The spread bracket: from the best bid left to the best ask left.
        var bestA = askLeft.findIndex(function (v) { return v > 0.05; }), bestB = bidLeft.findIndex(function (v) { return v > 0.05; });
        if (bestA < 0) bestA = 5; if (bestB < 0) bestB = 5;
        var spread = (bestA + 1) * 10 + bestB * 10;
        g.strokeStyle = C.amber; g.lineWidth = 1.5; g.beginPath(); var ty = mid - (bestA + 1) * lvl - 4 + lvl / 2, by = mid + bestB * lvl + 4 + lvl / 2;
        g.moveTo(x0 + maxW + 18, ty); g.lineTo(x0 + maxW + 26, ty); g.lineTo(x0 + maxW + 26, by); g.lineTo(x0 + maxW + 18, by); g.stroke();
        text(g, 'spread ' + spread, x0 + maxW + 32, mid + 4, C.amber, 'left', 11, true);
        if (s === 1) { var ax = x0 + maxW * 0.9 * (1 - ease(p)) + 40; text(g, 'MARKET BUY ▲', ax, mid + 3, C.jade, 'left', 11, true); }
        void gapA; void gapB;
      },
    },
    terminal: {
      title: 'Reading the terminal: a wall, absorption, a bounce',
      steps: [
        'Price drifts lower toward a thin area of the book.',
        'A liquidity wall appears: a large resting bid shows as a bright band on the heatmap.',
        'Aggressive sellers hit it. Each red dot is a market sell; the wall absorbs them and barely shrinks. Price stops falling.',
        'Sellers run out and price bounces off the wall. The absorption was the clue, not a promise: walls can be pulled at any time.'],
      draw: function (g, w, h, s, p) {
        var top = 20, bot = h - 18, wallY = bot - (bot - top) * 0.28, X = function (t) { return 40 + (w - 80) * t; };
        var pts = [], end = s === 0 ? ease(p) * 0.45 : s < 3 ? 0.45 + (s === 2 ? p * 0.2 : 0) : 0.65 + ease(p) * 0.35;
        for (var t = 0; t <= end; t += 0.005) {
          var y = t < 0.45 ? top + 30 + (wallY - top - 36) * (t / 0.45) + Math.sin(t * 60) * 4 : t < 0.65 ? wallY - 6 + Math.sin(t * 90) * 3 : wallY - 6 - (t - 0.65) / 0.35 * (wallY - top - 40) + Math.sin(t * 50) * 3;
          pts.push([X(t), y]);
        }
        // Heatmap background: faint resting liquidity bands, and the wall.
        var r = rnd(3);
        for (var b = 0; b < 14; b++) { var by = top + r() * (bot - top); g.fillStyle = 'rgba(85,166,217,' + (0.05 + r() * 0.08) + ')'; g.fillRect(X(0), by, w - 80, 3); }
        if (s >= 1) {
          var appear = s === 1 ? ease(p) : 1, worn = s === 2 ? p * 0.18 : s === 3 ? 0.18 : 0;
          var grad = g.createLinearGradient(0, wallY - 7, 0, wallY + 7); grad.addColorStop(0, 'rgba(240,160,48,0)'); grad.addColorStop(0.5, 'rgba(240,160,48,' + (0.85 * appear * (1 - worn)) + ')'); grad.addColorStop(1, 'rgba(240,160,48,0)');
          g.fillStyle = grad; g.fillRect(X(s === 1 ? 0.45 - 0.45 * appear : 0), wallY - 7, w - 80, 14);
          text(g, 'BID WALL  ' + (2400 * (1 - worn)).toFixed(0) + ' BTC', w - 44, wallY - 12, C.amber, 'right', 11, true);
        }
        if (s === 2 && !still) {
          for (var i = 0; i < 9; i++) { var f = (p * 3 + i / 9) % 1, dx = X(0.45 + p * 0.2) + 10 - i * 4, dy = top + 10 + (wallY - top - 10) * f; g.fillStyle = 'rgba(255,107,107,' + (1 - f * 0.6) + ')'; g.beginPath(); g.arc(dx, dy, 3 + (i % 3), 0, 6.283); g.fill(); }
          text(g, 'market sells absorbed', X(0.45 + p * 0.2) + 20, wallY - 30, C.dn);
        }
        path(g, pts, C.text, 1.8);
        if (pts.length) { var last = pts[pts.length - 1]; g.fillStyle = C.jade; g.beginPath(); g.arc(last[0], last[1], 4, 0, 6.283); g.fill(); }
        text(g, 'PRICE', 40, 14, C.muted, 'left', 10); text(g, 'TIME →', w - 40, h - 4, C.muted, 'right', 10);
      },
    },
    auction: {
      title: 'Auction theory: building a volume profile',
      steps: [
        'Candles print. Every trade adds volume at its price, and the profile on the right grows sideways.',
        'The price with the most volume is the POC (point of control): where the market agreed most.',
        'About 70% of the volume sits between VAL and VAH: the value area. Inside it, the market is in balance.',
        'Balance breaks: price is accepted above VAH, and a new range starts to build higher.'],
      draw: function (g, w, h, s, p) {
        var n = s === 0 ? Math.max(1, Math.round(ease(p) * 12)) : s < 3 ? 12 : 12 + Math.round(ease(p) * 6), cs = CANDLES.slice(0, n);
        var lo = 92, hi = 116, Y = function (v) { return 14 + (h - 28) * (1 - (v - lo) / (hi - lo)); }, cw = Math.min(18, (w * 0.62) / 18), x0 = 30;
        var pr = profileOf(cs), maxB = Math.max.apply(null, pr.keys.map(function (k) { return pr.bins[k]; })), px0 = w * 0.72, pw = w * 0.24;
        var va = profileOf(CANDLES.slice(0, 12));
        if (s >= 2) { var a = s === 2 ? ease(p) : 1; g.fillStyle = 'rgba(85,166,217,' + 0.1 * a + ')'; g.fillRect(x0, Y(va.vah + 0.5), w - x0 - 10, Y(va.val - 0.5) - Y(va.vah + 0.5)); hline(g, Y(va.vah + 0.5), x0, w - 10, 'rgba(85,166,217,' + a + ')', [4, 4]); hline(g, Y(va.val - 0.5), x0, w - 10, 'rgba(85,166,217,' + a + ')', [4, 4]); text(g, 'VAH', w - 12, Y(va.vah + 0.5) - 4, C.info, 'right', 10, true); text(g, 'VAL', w - 12, Y(va.val - 0.5) + 12, C.info, 'right', 10, true); }
        pr.keys.forEach(function (k) { var bw = pr.bins[k] / maxB * pw, isPoc = s >= 1 && k === va.poc; g.fillStyle = isPoc ? C.amber : 'rgba(154,163,169,.45)'; g.fillRect(px0, Y(k + 0.5) + 1, bw, Math.max(2, Y(k - 0.5) - Y(k + 0.5) - 2)); });
        if (s >= 1) { var b = s === 1 ? ease(p) : 1; hline(g, Y(va.poc), x0, w - 10, 'rgba(240,160,48,' + b + ')', null, 1.4); text(g, 'POC', px0 - 6, Y(va.poc) - 4, C.amber, 'right', 10, true); }
        cs.forEach(function (k, i) { var x = x0 + i * (cw + 3), up = k.c >= k.o; g.strokeStyle = g.fillStyle = up ? C.up : C.dn; g.beginPath(); g.moveTo(x + cw / 2, Y(k.h)); g.lineTo(x + cw / 2, Y(k.l)); g.stroke(); g.fillRect(x, Y(Math.max(k.o, k.c)), cw, Math.max(1, Math.abs(Y(k.o) - Y(k.c)))); });
        if (s === 3 && p > 0.6) text(g, 'ACCEPTED ABOVE VALUE', x0 + 12 * (cw + 3), Y(hi - 1), C.jade, 'left', 11, true);
      },
    },
    indicators: {
      title: 'Indicators: RSI and a divergence',
      steps: [
        'Price makes a strong run higher.',
        'RSI compares the size of recent gains with recent losses (14 bars). Above 70 is called overbought; it can stay there in a strong trend.',
        'Price pushes to a higher high, but RSI makes a lower high: a bearish divergence. The second push had less force behind it.',
        'A divergence describes slowing momentum. It is not a sell signal on its own: here price rolled over, but often it does not.'],
      draw: function (g, w, h, s, p) {
        var n = s === 0 ? Math.round(ease(p) * 45) + 1 : s === 1 ? 46 : s === 2 ? 46 + Math.round(ease(p) * 26) : 72 + Math.round(ease(p) * 18), split = h * 0.6;
        var X = function (i) { return 30 + (w - 50) * i / 89 }, pmin = Math.min.apply(null, PRICE) - 2, pmax = Math.max.apply(null, PRICE) + 4, YP = function (v) { return 10 + (split - 20) * (1 - (v - pmin) / (pmax - pmin)); }, YR = function (v) { return split + 10 + (h - split - 20) * (1 - v / 100); };
        path(g, PRICE.slice(0, n).map(function (v, i) { return [X(i), YP(v)]; }), C.text, 1.6);
        if (s >= 1) {
          hline(g, split, 20, w - 10, C.line);
          hline(g, YR(70), 30, w - 20, 'rgba(224,82,82,.6)', [3, 4]); hline(g, YR(30), 30, w - 20, 'rgba(38,181,122,.6)', [3, 4]);
          text(g, '70', 26, YR(70) + 4, C.dn, 'right', 10); text(g, '30', 26, YR(30) + 4, C.up, 'right', 10); text(g, 'RSI 14', 34, split + 16, C.muted, 'left', 10);
          var rn = s === 1 ? Math.max(2, Math.round(ease(p) * 46)) : n;
          path(g, RSI.slice(0, rn).map(function (v, i) { return [X(i), YR(v)]; }), C.info, 1.4);
        }
        if (s >= 2 && n > 70) {
          var h1 = 0, h2 = 56; for (var i = 30; i < 50; i++) if (PRICE[i] > PRICE[h1]) h1 = i; for (var j = 56; j < 75; j++) if (PRICE[j] > PRICE[h2]) h2 = j;
          var r1 = 30, r2 = 56; for (var a = 30; a < 50; a++) if (RSI[a] > RSI[r1]) r1 = a; for (var b = 56; b < 75; b++) if (RSI[b] > RSI[r2]) r2 = b;
          path(g, [[X(h1), YP(PRICE[h1]) - 6], [X(h2), YP(PRICE[h2]) - 6]], C.amber, 2); path(g, [[X(r1), YR(RSI[r1]) - 5], [X(r2), YR(RSI[r2]) - 5]], C.amber, 2);
          text(g, 'higher high', X(h2) + 6, YP(PRICE[h2]) - 8, C.amber, 'left', 10, true); text(g, 'lower high', X(r2) + 6, YR(RSI[r2]) - 6, C.amber, 'left', 10, true);
        }
      },
    },
    risk: {
      title: 'Risk and process: entry, stop, liquidation, targets',
      steps: [
        'The plan starts with an entry: long BTC at 60,000. Account: $10,000.',
        'The stop goes where the idea is wrong: 59,400. That is 600 per coin, called 1R. Risking 1% ($100) means a size of 0.1667 BTC.',
        'At 10× leverage, liquidation is about 54,300: far beyond the stop, so the stop always fires first. Leverage changes margin, not risk.',
        'Targets in R: 2R at 61,200 and 3R at 61,800. A 2R winner pays for two 1R losers.',
        'The trade plays out and tags 2R: +$200, +2% of the account. Had it hit the stop instead: −$100, −1%.'],
      draw: function (g, w, h, s, p) {
        var lo = 54000, hi = 62200, Y = function (v) { return 14 + (h - 28) * (1 - (v - lo) / (hi - lo)); }, x0 = 30, x1 = w - 130;
        var line = function (v, col, lab, dash, show) { if (!show) return; hline(g, Y(v), x0, x1, col, dash, 1.4); text(g, lab, x1 + 8, Y(v) + 4, col, 'left', 11, true); };
        var a = function (k) { return s > k ? 1 : s === k ? ease(p) : 0; };
        if (s >= 1) { g.fillStyle = 'rgba(224,82,82,' + 0.15 * a(1) + ')'; g.fillRect(x0, Y(60000), x1 - x0, Y(59400) - Y(60000)); text(g, '1R = 600', x0 + 8, Y(59700) + 4, C.dn, 'left', 10); }
        if (s >= 3) { g.fillStyle = 'rgba(38,181,122,' + 0.1 * a(3) + ')'; g.fillRect(x0, Y(61800), x1 - x0, Y(60000) - Y(61800)); }
        line(60000, C.text, 'ENTRY 60,000', null, true);
        line(59400, C.dn, 'STOP 59,400 (−1R)', null, s >= 1);
        line(54300, C.amber, 'LIQ ≈ 54,300', [5, 5], s >= 2);
        line(61200, C.up, '2R 61,200', null, s >= 3); line(61800, C.up, '3R 61,800', [3, 4], s >= 3);
        if (s === 4) {
          var pts = [], r = rnd(5), m = ease(p);
          for (var i = 0; i <= 60 * m; i++) { var t = i / 60, v = 60000 + Math.sin(t * 9) * 220 * (1 - t) + t * 1200 - 160 * Math.sin(t * 3.1) + (r() - 0.5) * 80; pts.push([x0 + (x1 - x0) * t, Y(Math.min(61200, v))]); }
          path(g, pts, C.jade, 1.8);
          if (p > 0.97) text(g, '+2R  +$200  (+2%)', (x0 + x1) / 2, Y(61500), C.jade, 'center', 13, true);
        }
      },
    },
    tools: {
      title: 'Tools and journal: from trades to expectancy',
      steps: [
        'Log every trade in R (the result divided by what you risked). Ten trades: four wins, six losses.',
        'Add them up. A 40% win rate still grows the account when the winners are bigger than the losers.',
        'Expectancy = win rate × average win − loss rate × average loss. Here: 0.4 × 2.25R − 0.6 × 1R = +0.30R per trade, before costs.'],
      draw: function (g, w, h, s, p) {
        var n = s === 0 ? Math.max(1, Math.round(ease(p) * 10)) : 10, bw = Math.min(34, (w * 0.5) / 10 - 6), x0 = 30, mid = h * 0.55, unit = (h * 0.4) / 3;
        hline(g, mid, x0 - 6, x0 + 10 * (bw + 6), C.line);
        JOURNAL.slice(0, n).forEach(function (r, i) { var x = x0 + i * (bw + 6); g.fillStyle = r > 0 ? C.up : C.dn; g.fillRect(x, r > 0 ? mid - r * unit : mid, bw, Math.abs(r) * unit); text(g, (r > 0 ? '+' : '') + r + 'R', x + bw / 2, r > 0 ? mid - r * unit - 5 : mid + unit + 14, r > 0 ? C.up : C.dn, 'center', 10); });
        var ex0 = x0 + 10 * (bw + 6) + 30, exW = w - ex0 - 20;
        if (s >= 1 && exW > 60) {
          var m = s === 1 ? ease(p) : 1, cum = 0, pts = [[ex0, mid]];
          JOURNAL.forEach(function (r, i) { if (i / 10 <= m) { cum += r; pts.push([ex0 + exW * (i + 1) / 10, mid - cum * unit * 0.6]); } });
          path(g, pts, C.jade, 2); text(g, 'TOTAL ' + (cum >= 0 ? '+' : '') + cum.toFixed(1) + 'R', ex0 + exW, 16, C.jade, 'right', 12, true);
        }
        if (s === 2) {
          var wins = JOURNAL.filter(function (r) { return r > 0; }), losses = JOURNAL.filter(function (r) { return r <= 0; }), aw = wins.reduce(function (a, b) { return a + b; }, 0) / wins.length, al = -losses.reduce(function (a, b) { return a + b; }, 0) / losses.length, wr = wins.length / JOURNAL.length;
          g.globalAlpha = ease(p); text(g, 'EXPECTANCY ' + (wr * aw - (1 - wr) * al >= 0 ? '+' : '') + (wr * aw - (1 - wr) * al).toFixed(2) + 'R / trade', x0, h - 8, C.amber, 'left', 13, true); g.globalAlpha = 1;
        }
      },
    },
  };

  function funding(g, w, h, p) {
    var cx = w * 0.18, cy = h / 2, R = Math.min(48, h * 0.3), turn = ease(p);
    g.strokeStyle = C.line; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, R, 0, 6.283); g.stroke();
    g.strokeStyle = C.amber; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * turn); g.stroke();
    text(g, turn < 0.98 ? Math.round(8 * (1 - turn) * 60) + ' min' : 'FUNDING', cx, cy + 4, turn < 0.98 ? C.text : C.amber, 'center', 12, true);
    var narrow = w < 560;   // a phone: the centred lines below would run off both edges
    if (narrow) text(g, 'perp 60,060 vs spot 60,000: premium', 8, cy + R + 20, C.muted, 'left', 10);
    else text(g, 'perp 60,060 vs spot 60,000: premium', cx, cy + R + 20, C.muted, 'center', 10);
    var bx = w * 0.42, bw = w * 0.18, by = cy - 24;
    g.strokeStyle = C.up; g.lineWidth = 1.2; g.strokeRect(bx, by, bw, 48); text(g, 'LONGS', bx + bw / 2, by + 20, C.up, 'center', 12, true); text(g, 'pay', bx + bw / 2, by + 36, C.muted, 'center', 10);
    var sx = w * 0.75; g.strokeStyle = C.dn; g.strokeRect(sx, by, bw, 48); text(g, 'SHORTS', sx + bw / 2, by + 20, C.dn, 'center', 12, true); text(g, 'receive', sx + bw / 2, by + 36, C.muted, 'center', 10);
    if (turn > 0.85 && !still) { var f = (turn - 0.85) / 0.15; for (var i = 0; i < 6; i++) { var t = clamp(f * 1.4 - i * 0.08, 0, 1), x = bx + bw + (sx - bx - bw) * t; g.fillStyle = 'rgba(240,160,48,' + (t > 0 && t < 1 ? 0.95 : 0) + ')'; g.beginPath(); g.arc(x, cy, 4, 0, 6.283); g.fill(); } }
    if (narrow) { text(g, '0.01% of the position each 8h', w - 8, by - 26, C.amber, 'right', 10, true); text(g, '≈ $1 per $10,000', w - 8, by - 12, C.amber, 'right', 10, true); }
    else text(g, '0.01% of the position each 8h ≈ $1 per $10,000', (bx + sx + bw) / 2, by - 12, C.amber, 'center', 11, true);
  }

  function mount(el) {
    var key = el.dataset.walk, W = WALKS[key]; if (!W || el.dataset.on) return; el.dataset.on = '1';
    el.innerHTML = '';
    var head = document.createElement('div'); head.className = 'walk-head';
    var title = document.createElement('b'); title.textContent = W.title;
    var tag = document.createElement('span'); tag.className = 'walk-tag'; tag.textContent = 'INTERACTIVE · ILLUSTRATION';
    head.append(title, tag);
    var cv = document.createElement('canvas'); cv.className = 'walk-canvas'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', W.title);
    var cap = document.createElement('p'); cap.className = 'walk-cap'; cap.setAttribute('aria-live', 'polite');
    var bar = document.createElement('div'); bar.className = 'walk-bar';
    var btn = function (label, aria) { var b = document.createElement('button'); b.type = 'button'; b.className = 'walk-btn'; b.textContent = label; b.setAttribute('aria-label', aria); bar.appendChild(b); return b; };
    var play = btn('▶ Play', 'Play'), stepB = btn('Step ▸', 'Next step'), replay = btn('↺ Replay', 'Replay from the start');
    var dots = document.createElement('span'); dots.className = 'walk-dots'; bar.appendChild(dots);
    el.append(head, cv, cap, bar);
    var g = cv.getContext('2d'), st = { s: 0, p: 0, playing: !still, last: 0 }, DUR = 5200, n = W.steps.length;
    var paint = function () {
      var dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      W.draw(g, w, h, st.s, still ? 1 : st.p);
      cap.textContent = 'Step ' + (st.s + 1) + ' of ' + n + '. ' + W.steps[st.s];
      play.textContent = st.playing ? '❚❚ Pause' : '▶ Play'; play.setAttribute('aria-label', st.playing ? 'Pause' : 'Play');
      dots.textContent = W.steps.map(function (_, i) { return i === st.s ? '●' : '○'; }).join(' ');
    };
    var tick = function (t) {
      var dt = st.last ? Math.min(100, t - st.last) : 0; st.last = t;
      if (st.playing && visible) { st.p += dt / DUR; if (st.p >= 1) { if (st.s < n - 1) { st.s++; st.p = 0; } else { st.p = 1; st.playing = false; } } }
      paint(); requestAnimationFrame(tick);
    };
    play.onclick = function () { if (!st.playing && st.s === n - 1 && st.p >= 1) { st.s = 0; st.p = 0; } st.playing = !st.playing; };
    stepB.onclick = function () { st.playing = false; if (st.p < 1) st.p = 1; else if (st.s < n - 1) { st.s++; st.p = still ? 1 : 0; st.playing = !still; } };
    replay.onclick = function () { st.s = 0; st.p = 0; st.playing = true; };
    // Only runs while on screen.
    var visible = true;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(el);
    requestAnimationFrame(tick);
  }
  function scan(root) { (root || document).querySelectorAll('.walk[data-walk]').forEach(mount); }
  window.RyuuWalk = { scan: scan, kinds: Object.keys(WALKS) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); }); else scan();
})();
