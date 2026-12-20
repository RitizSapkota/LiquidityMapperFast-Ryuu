// Ryuu Capital — front page motion (site/index.html). Everything here is decoration or real data, never invented numbers:
//  - field(): the moving grid behind the hero (canvas, theme colours, ~30 fps, paused off screen, one still frame for reduced motion);
//  - rig(): the tilted terminal screen (the real heatmap recording, loaded once the hero is on screen), its UTC clock, a gentle tilt that
//    follows the pointer, and tags read live from Binance's BTCUSDT book (site.js liveMap sends each read as a 'ryuu-book' event; none in demo);
//  - tape(): a running strip of real 24-hour prices (Binance public ticker), hidden if it can't be read;
//  - counters, a decode effect on eyebrows, and a glow that follows the pointer on cards.
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const rgb = (c) => {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || '');
    if (!m) { const n = (c.match(/\d+(\.\d+)?/g) || ['255', '153', '0']).map(Number); return n.slice(0, 3); }
    const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const onScreen = (el, cb, threshold = 0) => {
    if (!('IntersectionObserver' in window)) { cb(true); return; }
    new IntersectionObserver((es) => es.forEach((e) => cb(e.isIntersecting)), { threshold }).observe(el);
  };

  /* ---------- The grid field behind the hero ---------- */
  function field() {
    const cv = document.querySelector('[data-field]'); if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    let W = 0, H = 0, dpr = 1, raf = 0, seen = true, last = 0, t = 0;
    let col = { a: rgb(css('--accent')), u: rgb(css('--ui')), up: rgb(css('--up')), dn: rgb(css('--down')) };
    window.addEventListener('ryuu-theme', () => { col = { a: rgb(css('--accent')), u: rgb(css('--ui')), up: rgb(css('--up')), dn: rgb(css('--down')) }; if (reduce) draw(); });
    const cells = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() * 0.5, w: 0.01 + Math.random() * 0.04, life: Math.random(), k: Math.random() }));
    const packets = Array.from({ length: 7 }, () => ({ lane: Math.round((Math.random() - 0.5) * 16), d: Math.random(), v: 0.15 + Math.random() * 0.25 }));
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

    function size() {
      const r = cv.getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduce) draw();
    }
    function draw() {
      ctx.clearRect(0, 0, W, H);
      const y0 = H * 0.58, vx = W * (W > 900 ? 0.66 : 0.5), lanes = 16, spread = W / 7;
      // Floor: lanes running to the vanishing point, rungs sliding towards the viewer.
      ctx.lineWidth = 1;
      for (let i = -lanes; i <= lanes; i++) {
        const g = ctx.createLinearGradient(0, y0, 0, H); g.addColorStop(0, rgba(col.a, 0)); g.addColorStop(1, rgba(col.a, 0.22));
        ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(vx, y0); ctx.lineTo(vx + i * spread, H); ctx.stroke();
      }
      const rungs = 14, phase = (t * 0.08) % 1;
      for (let k = 0; k < rungs; k++) {
        const d = (k + phase) / rungs, y = y0 + (H - y0) * d * d;
        ctx.strokeStyle = rgba(col.a, 0.05 + 0.2 * d); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      // Packets: light running down a lane.
      for (const p of packets) {
        if (!reduce) { p.d += p.v * 0.016; if (p.d > 1) { p.d = 0; p.lane = Math.round((Math.random() - 0.5) * lanes * 1.4); p.v = 0.15 + Math.random() * 0.25; } }
        const d = p.d * p.d, x = vx + p.lane * spread * d, y = y0 + (H - y0) * d, r = 1 + 2.5 * d;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 6); g.addColorStop(0, rgba(col.u, 0.9)); g.addColorStop(1, rgba(col.u, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 6, 0, Math.PI * 2); ctx.fill();
      }
      // Above the horizon: faint order-book cells drifting left, flickering like resting orders.
      for (const c of cells) {
        if (!reduce) { c.x -= 0.0006; c.life += 0.004 + c.k * 0.004; if (c.x < -0.05 || c.life > 1.6) { c.x = 0.4 + Math.random() * 0.65; c.y = Math.random() * 0.5; c.life = 0; c.k = Math.random(); } }
        const a = Math.max(0, Math.sin(Math.min(c.life, 1) * Math.PI)) * 0.16, hue = c.k > 0.82 ? col.u : c.k > 0.5 ? col.a : c.k > 0.25 ? col.up : col.dn;
        ctx.fillStyle = rgba(hue, a); ctx.fillRect(c.x * W, c.y * y0 + y0 * 0.25, c.w * W, 3);
      }
      // Horizon glow.
      const hg = ctx.createRadialGradient(vx, y0, 0, vx, y0, W * 0.5); hg.addColorStop(0, rgba(col.a, 0.16)); hg.addColorStop(1, rgba(col.a, 0));
      ctx.fillStyle = hg; ctx.fillRect(0, 0, W, H);
    }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return; t += (now - last) / 1000; last = now; draw();
    }
    const run = () => { if (!raf && seen && !document.hidden && !reduce) { last = performance.now(); raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    if ('ResizeObserver' in window) new ResizeObserver(size).observe(cv); else window.addEventListener('resize', size);
    size();
    onScreen(cv, (v) => { seen = v; v ? run() : stop(); });
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : run()));
    if (reduce) draw();
  }

  /* ---------- The tilted screen, its clock, its tilt and its live tags ---------- */
  function rig() {
    const box = document.querySelector('[data-rig]'); if (!box) return;
    const video = box.querySelector('[data-rig-video]'), clock = box.querySelector('[data-rig-clock]');
    const tag = (k) => box.querySelector(`[data-rig-tag="${k}"] b`);
    const safe = (u) => /^media\/[\w./-]+$/.test(u || '');
    let loaded = false;
    onScreen(box, (v) => {
      if (!video || reduce) return;
      if (v && !loaded) {
        loaded = true;
        const webm = video.dataset.webm, mp4 = video.dataset.mp4;
        const src = video.canPlayType('video/webm; codecs="vp9"') && safe(webm) ? webm : safe(mp4) ? mp4 : '';
        if (src) { video.src = src; video.preload = 'auto'; }
      }
      if (v && loaded) video.play().catch(() => {}); else if (!v) video.pause();
    }, 0.2);
    const tick = () => { if (clock) clock.textContent = new Date().toISOString().slice(11, 19) + ' UTC'; };
    tick(); setInterval(tick, 1000);

    // A gentle tilt that follows the pointer over the hero (fine pointers only).
    const hero = box.closest('.hm-hero');
    if (hero && fine && !reduce) {
      let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
      const step = () => { cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08; box.style.setProperty('--rx', cy.toFixed(2) + 'deg'); box.style.setProperty('--ry', cx.toFixed(2) + 'deg');
        raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.01 ? requestAnimationFrame(step) : 0; };
      hero.addEventListener('pointermove', (e) => { const r = hero.getBoundingClientRect(); tx = ((e.clientX - r.left) / r.width - 0.5) * 8; ty = -((e.clientY - r.top) / r.height - 0.5) * 6; if (!raf) raf = requestAnimationFrame(step); });
      hero.addEventListener('pointerleave', () => { tx = 0; ty = 0; if (!raf) raf = requestAnimationFrame(step); });
    }

    // Live tags: the biggest $10 band of resting bids and of asks in the book just read, the share of bids, and the mid.
    const usd = (n) => n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}k` : `$${n.toFixed(0)}`;
    const px = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
    const flash = (el) => { const t = el.parentElement; t.classList.remove('hit'); void t.offsetWidth; t.classList.add('hit'); };
    function wall(levels) {
      const band = new Map();
      for (const [p, q] of levels) { const k = Math.floor(+p / 10) * 10; band.set(k, (band.get(k) || 0) + +p * +q); }
      let best = 0, at = 0; for (const [k, v] of band) if (v > best) { best = v; at = k; }
      return { at, best };
    }
    let lastAsk = '', lastBid = '';
    window.addEventListener('ryuu-book', (e) => {
      const { bids, asks, mid } = e.detail || {}; if (!bids || !asks || !mid) return;
      const a = wall(asks), b = wall(bids);
      let sb = 0, sa = 0; for (const [p, q] of bids) sb += +p * +q; for (const [p, q] of asks) sa += +p * +q;
      const ask = `${px(a.at + 5)} · ${usd(a.best)}`, bid = `${px(b.at + 5)} · ${usd(b.best)}`;
      const ta = tag('ask'), tb = tag('bid'), ti = tag('imb'), tm = tag('mid');
      if (ta && ask !== lastAsk) { ta.textContent = ask; flash(ta); lastAsk = ask; }
      if (tb && bid !== lastBid) { tb.textContent = bid; flash(tb); lastBid = bid; }
      if (ti && sa + sb > 0) ti.textContent = `${Math.round((sb / (sa + sb)) * 100)}% bids`;
      if (tm) tm.textContent = mid.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      box.classList.add('has-book');
    });
  }

  /* ---------- Running price strip (Binance public 24-hour ticker) ---------- */
  function tape() {
    const strip = document.querySelector('[data-tape]'), track = strip && strip.querySelector('[data-tape-track]'); if (!track) return;
    const syms = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'AVAX', 'LINK', 'LTC', 'DOT', 'TRX', 'NEAR', 'SUI'];
    const url = 'https://api.binance.com/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(syms.map((s) => s + 'USDT')));
    let seen = false, timer = 0, busy = false;
    const fmt = (n) => n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(3) : n.toFixed(5);
    async function load() {
      if (busy || document.hidden) return; busy = true;
      try {
        const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' }); clearTimeout(to);
        if (!r.ok) throw new Error(String(r.status));
        const rows = await r.json(); if (!Array.isArray(rows) || !rows.length) throw new Error('empty');
        const items = rows.map((x) => {
          const pct = +x.priceChangePercent, last = +x.lastPrice;
          if (!Number.isFinite(pct) || !Number.isFinite(last)) return '';
          const s = String(x.symbol).replace(/USDT$/, '').replace(/[^A-Z0-9]/g, '');
          return `<span class="hm-tick"><b>${s}</b><span>${fmt(last)}</span><i class="${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(2)}%</i></span>`;
        }).join('');
        if (!items) throw new Error('none');
        track.innerHTML = items + items; // twice, so the loop is seamless
        track.lastElementChild && track.querySelectorAll('.hm-tick').forEach((el, i) => { if (i >= rows.length) el.setAttribute('aria-hidden', 'true'); });
        strip.hidden = false;
      } catch { if (!track.children.length) strip.hidden = true; }
      busy = false;
    }
    const plan = () => { clearTimeout(timer); if (seen) timer = setTimeout(async () => { await load(); plan(); }, 60000); };
    onScreen(strip.parentElement, (v) => { seen = v; if (v) { load(); plan(); } else clearTimeout(timer); });
  }

  /* ---------- Counters, decode, pointer glow ---------- */
  function counters() {
    document.querySelectorAll('[data-count]').forEach((el) => {
      const to = +el.dataset.count, pre = el.dataset.prefix || ''; if (!Number.isFinite(to) || reduce) return;
      let done = false;
      onScreen(el, (v) => {
        if (!v || done) return; done = true;
        const t0 = performance.now(), dur = 1100;
        const step = (now) => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = pre + Math.round(to * e); if (k < 1) requestAnimationFrame(step); };
        el.textContent = pre + '0'; requestAnimationFrame(step);
      }, 0.6);
    });
  }
  function decode() {
    if (reduce) return;
    const glyphs = '01<>/\\[]{}#%$=+*ABCDEF';
    document.querySelectorAll('[data-scramble]').forEach((el) => {
      const text = el.textContent; let done = false;
      el.setAttribute('aria-label', text);
      onScreen(el, (v) => {
        if (!v || done) return; done = true;
        const t0 = performance.now(), dur = 700;
        const step = (now) => {
          const k = Math.min(1, (now - t0) / dur), n = Math.floor(text.length * k);
          el.textContent = text.slice(0, n) + text.slice(n).replace(/[^\s·]/g, () => glyphs[(Math.random() * glyphs.length) | 0]);
          if (k < 1) requestAnimationFrame(step); else el.textContent = text;
        };
        requestAnimationFrame(step);
      }, 0.8);
    });
  }
  function glow() {
    if (!fine) return;
    document.querySelectorAll('.hm-proof-card, .hm-vlist li, .hm-stage').forEach((el) => {
      el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(); el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`); });
    });
  }

  field(); rig(); tape(); counters(); decode(); glow();
})();
