// Ryuu Capital — site behaviour: themes (the same palettes as the terminal's), a theme builder, the live order-book map in the hero,
// and reveal-on-scroll. No framework, no build step.
(() => {
  'use strict';

  /* ---------- Themes: tokens mirror the terminal's palettes (src/app/theme.ts) ---------- */
  const THEMES = {
    obsidian: { label: 'Ryuu Obsidian', note: 'House theme', frame: 'editor', bg: '#07090e', panel: '#0b0e15', panel2: '#10141d', text: '#e8edf7', muted: '#8f99ad', line: '#1c2230', accent: '#2bffb0', ui: '#3ad8ff', up: '#20e3a2', down: '#ff4d6d', gold: '#ffd166' },
    ryuu:     { label: 'Ryuu Phosphor', note: 'Green terminal', frame: 'textmode', bg: '#030805', panel: '#06100a', panel2: '#0a170f', text: '#7dffb4', muted: '#3fbf78', line: '#12402a', accent: '#5cffa3', ui: '#2bff88', up: '#22d97a', down: '#ff7a6b', gold: '#ffe066' },
    midnight: { label: 'Midnight', note: 'Tokyo night', frame: 'editor', bg: '#1a1b26', panel: '#16161e', panel2: '#1f2030', text: '#c0caf5', muted: '#8089b3', line: '#292e42', accent: '#7aa2f7', ui: '#73daca', up: '#9ece6a', down: '#f7768e', gold: '#e6d36a' },
    velvet:   { label: 'Velvet', note: 'Violet night', frame: 'editor', bg: '#282a36', panel: '#21222c', panel2: '#2c2e3b', text: '#f8f8f2', muted: '#8491b6', line: '#44475a', accent: '#bd93f9', ui: '#8be9fd', up: '#50fa7b', down: '#ff5555', gold: '#f1fa8c' },
    amber:    { label: 'Amber', note: 'Amber phosphor', frame: 'textmode', bg: '#000000', panel: '#0a0700', panel2: '#120c00', text: '#ffa800', muted: '#b27600', line: '#5c3c00', accent: '#ffa800', ui: '#ffd080', up: '#ffd080', down: '#c25e00', gold: '#ffe9b8' },
    desk:     { label: 'Wall St', note: 'Institutional desk', frame: 'editor', bg: '#000000', panel: '#0a0c0e', panel2: '#101214', text: '#e6e9ed', muted: '#8f98a6', line: '#262c34', accent: '#ff9900', ui: '#38bdf8', up: '#00e676', down: '#ff3b30', gold: '#ffd166',
              radius: '4px', btnRadius: '3px', fontDisplay: "'Space Grotesk', system-ui, -apple-system, Segoe UI, sans-serif", primary: 'var(--accent)', primaryInk: '#000', glow: 'none' },
    jade:     { label: '90s', note: '1990s desktop', frame: 'editor', light: true, bg: '#fbfbf8', panel: '#f3f5f2', panel2: '#eceff0', text: '#0d1b1c', muted: '#46575a', line: '#dfe3e2', accent: '#0b6b55', ui: '#0b4a3e', up: '#17794f', down: '#b0224c', gold: '#9a5a00' },
    daylight: { label: 'Daylight', note: 'Light, colour-blind safe', frame: 'editor', light: true, bg: '#ffffff', panel: '#f6f8fa', panel2: '#eef1f5', text: '#1f2328', muted: '#59636e', line: '#d1d9e0', accent: '#0969da', ui: '#1b7c83', up: '#0969da', down: '#bc4c00', gold: '#9a6700', primaryInk: '#ffffff' },
  };
  const KEY = 'ryuu-site-theme', CUSTOM_KEY = 'ryuu-site-custom';
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

  // 2026-12-22 (owner): Wall St is everyone's start. Once per browser the choice kept from before is let go (a theme of one's own stays saved,
  // and has a button of its own); every choice made after that is remembered. A new default later must not touch this mark again.
  const HOUSE = 'desk', START_KEY = 'ryuu-site-wallst';
  if (store.get(START_KEY) === null) { try { localStorage.removeItem(KEY); } catch { /* storage off */ } store.set(START_KEY, '1'); }

  let current = THEMES[HOUSE];
  function applyTheme(t) {
    current = t;
    const r = document.documentElement.style;
    const map = { bg: '--bg', panel: '--panel', panel2: '--panel-2', text: '--text', muted: '--muted', line: '--line', accent: '--accent', ui: '--ui', up: '--up', down: '--down', gold: '--gold' };
    for (const [k, v] of Object.entries(map)) if (t[k]) r.setProperty(v, t[k]);
    // A theme's shape and type (Wall St: square corners, a plain headline face, a solid accent button). A theme without them takes the
    // stylesheet's round shape (and the text-mode frames' fonts).
    if (t.radius) delete document.documentElement.dataset.shape; else document.documentElement.dataset.shape = 'round';
    const extra = { radius: '--radius', btnRadius: '--btn-radius', fontDisplay: '--font-display', primary: '--primary-bg', primaryInk: '--primary-ink', glow: '--glow' };
    for (const [k, v] of Object.entries(extra)) { if (t[k]) r.setProperty(v, t[k]); else r.removeProperty(v); }
    r.setProperty('--bid', t.up); r.setProperty('--ask', t.down);
    document.documentElement.dataset.frame = t.frame || 'editor';
    document.documentElement.dataset.light = t.light ? '1' : '0';
    document.documentElement.dataset.themeApplied = '1';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.bg);
    document.querySelectorAll('[data-theme-id]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeId === t.id)));
    window.dispatchEvent(new CustomEvent('ryuu-theme'));
  }
  const withId = (id) => ({ ...THEMES[id], id });

  // Directive 15 §2.1 (2026-12-08): a page shown as a tab inside the terminal (?embed=1, in a frame of the terminal's tab bar): no site
  // header or footer, and the terminal's theme, every colour, its corner radius and its type, as the terminal changes it.
  // Directive 22 §3.3 (2026-12-09): a page popped out of a terminal tab (?popout=1) is a window of its own, chromeless the same way, and
  // takes the terminal's theme over the windows' BroadcastChannel (src/app/guide/cross-window.ts).
  const EMBED = window.top !== window.self && new URLSearchParams(location.search).get('embed') === '1';
  const POPOUT = window.top === window.self && new URLSearchParams(location.search).get('popout') === '1';
  if (POPOUT) {
    document.documentElement.classList.add('embed', 'popout');
    try {
      const ch = new BroadcastChannel('ryuu-link');
      ch.onmessage = e => { const m = e.data; let off = null; try { off = localStorage.getItem('ryuu-link-off'); } catch { /* storage off */ } if (!off && m && m.type === 'theme' && m.frame) frameTheme(m.frame); };
    } catch { /* no BroadcastChannel */ }
  }
  if (EMBED) {
    document.documentElement.classList.add('embed');
    window.addEventListener('message', e => {
      const d = e.data;
      if (e.origin !== location.origin) return;
      frameTheme(d);
    });
  }
  function frameTheme(d) {
    {
      if (!d || d.type !== 'ryuu-theme' || !d.vars) return;
      const r = document.documentElement, st = r.style, v = d.vars;
      for (const [k, val] of Object.entries(v)) if (/^--[a-z0-9-]+$/.test(k) && typeof val === 'string') st.setProperty(k, val);
      // The site's own names for the terminal's tones.
      if (v['--bid']) st.setProperty('--up', v['--bid']);
      if (v['--ask']) st.setProperty('--down', v['--ask']);
      if (v['--title']) st.setProperty('--panel-2', v['--title']);
      r.dataset.frame = d.frame || 'editor'; r.dataset.palette = d.palette || ''; r.dataset.light = d.dark ? '0' : '1';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', v['--bg'] || '');
      window.dispatchEvent(new CustomEvent('ryuu-theme'));
    }
  }

  function loadCustom() { try { const c = JSON.parse(store.get(CUSTOM_KEY) || 'null'); return c && typeof c === 'object' ? c : null; } catch { return null; } }
  function initialTheme() {
    const saved = store.get(KEY);
    if (saved === 'custom') { const c = ownTheme(); if (c) return c; }
    // A page may name its own first theme (<html data-default-theme="desk">); a visitor's own choice still wins.
    const first = document.documentElement.dataset.defaultTheme;
    return THEMES[saved] ? withId(saved) : withId(THEMES[first] ? first : HOUSE);
  }
  /** The theme made and saved in this browser, or null. */
  function ownTheme() { const c = loadCustom(); return c ? { ...THEMES.obsidian, ...c, id: 'custom', label: 'Your theme', note: 'Saved in this browser' } : null; }
  /** The themes a row of buttons offers: the listed ones, and one's own when there is one. */
  function offered(ids) { const own = ownTheme(); return [...ids.map(withId), ...(own ? [own] : [])]; }
  function choose(t) { applyTheme(t); store.set(KEY, t.id); syncPickers(); }

  function buildSwatches() {
    const host = document.querySelector('[data-swatches]');
    if (host) {
      for (const t of offered(Object.keys(THEMES))) {
        const id = t.id, b = document.createElement('button');
        b.className = 'swatch'; b.type = 'button'; b.dataset.themeId = id;
        b.innerHTML = `<div class="strip">${[t.bg, t.panel2, t.accent, t.ui, t.up, t.down].map(c => `<i style="background:${c}"></i>`).join('')}</div>${t.label}<small>${t.note}</small>`;
        b.addEventListener('click', () => choose(t));
        host.append(b);
      }
    }
    const pills = document.querySelector('[data-theme-pills]');
    if (pills) for (const t of offered(['desk', 'obsidian', 'jade'])) {
      const id = t.id, b = document.createElement('button');
      b.type = 'button'; b.className = 'theme-pill'; b.dataset.themeId = id; b.innerHTML = `<i style="background:linear-gradient(135deg, ${t.bg} 50%, ${t.accent} 51%)"></i>${t.label.replace('Ryuu ', '')}`;
      b.addEventListener('click', () => choose(t));
      pills.append(b);
    }
    const dock = document.querySelector('[data-dock]');
    if (dock) {
      for (const t of offered(['desk', 'obsidian', 'ryuu', 'midnight', 'amber', 'daylight'])) {
        const id = t.id, b = document.createElement('button');
        b.type = 'button'; b.dataset.themeId = id; b.title = t.label; b.setAttribute('aria-label', `Theme: ${t.label}`);
        b.style.background = `linear-gradient(135deg, ${t.bg} 45%, ${t.accent} 46%)`;
        b.addEventListener('click', () => choose(t));
        dock.append(b);
      }
    }
  }

  /* ---------- Theme builder ---------- */
  const PICKS = [['bg', 'Background'], ['panel', 'Panels'], ['text', 'Text'], ['accent', 'Accent'], ['up', 'Buy / rising'], ['down', 'Sell / falling']];
  function syncPickers() { document.querySelectorAll('[data-pick]').forEach(i => { i.value = current[i.dataset.pick] || '#000000'; }); }
  function buildBuilder() {
    const host = document.querySelector('[data-pickers]');
    if (!host) return;
    for (const [k, label] of PICKS) {
      const l = document.createElement('label'); l.className = 'picker';
      l.innerHTML = `<input type="color" data-pick="${k}" aria-label="${label}"><span>${label}</span>`;
      host.append(l);
    }
    host.addEventListener('input', (e) => {
      const i = e.target; if (!(i instanceof HTMLInputElement)) return;
      const t = { ...current, id: 'custom', label: 'Your theme', [i.dataset.pick]: i.value };
      if (i.dataset.pick === 'panel') t.panel2 = i.value;
      if (i.dataset.pick === 'accent') t.ui = t.ui || i.value;
      applyTheme(t);
    });
    document.querySelector('[data-save-theme]')?.addEventListener('click', () => {
      const keep = Object.fromEntries(Object.entries(current).filter(([k]) => !['id', 'label', 'note'].includes(k)));
      store.set(CUSTOM_KEY, JSON.stringify(keep)); store.set(KEY, 'custom');
      flash('[data-save-theme]', 'Saved in this browser');
    });
    document.querySelector('[data-reset-theme]')?.addEventListener('click', () => choose(withId(HOUSE)));
    syncPickers();
  }
  function flash(sel, text) { const b = document.querySelector(sel); if (!b) return; const was = b.textContent; b.textContent = text; setTimeout(() => { b.textContent = was; }, 1600); }

  /* ---------- Live order-book map (Binance spot BTCUSDT, public REST; sampled by this page) ---------- */
  function liveMap() {
    const canvas = document.querySelector('[data-livemap]');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const ui = { price: document.querySelector('[data-price]'), chg: document.querySelector('[data-chg]'), bids: document.querySelector('[data-bids]'), asks: document.querySelector('[data-asks]'),
      state: document.querySelector('[data-state]'), dot: document.querySelector('[data-dot]'), src: document.querySelector('[data-src]'), heroPrice: document.querySelector('[data-hero-price]') };
    // 1,000 levels weigh 50 of Binance's 6,000 a minute per IP: one read every 2 s is 1,500, well inside (5,000 levels would be 7,500).
    const ROWS = 140, SPAN = 0.0035, COL_MS = 2000, MAX_COLS = 400;
    let center = 0, cols = [], prices = [], demo = false, last = 0, first = 0, timer = 0, failures = 0;

    function ramp() {
      const s = getComputedStyle(document.documentElement);
      const v = (n) => s.getPropertyValue(n).trim();
      return [v('--panel'), v('--ui'), v('--accent'), v('--gold'), '#ffffff'].map(hexToRgb);
    }
    let stops = ramp();
    window.addEventListener('ryuu-theme', () => { stops = ramp(); draw(); });

    function rowOf(p) { return Math.floor((p - center * (1 - SPAN)) / (center * 2 * SPAN) * ROWS); }
    function ingest(bids, asks, mid) {
      if (!center || Math.abs(mid - center) / center > SPAN * 0.6) { center = mid; cols = []; prices = []; }
      const col = new Float32Array(ROWS);
      for (const [p, q] of bids) { const r = rowOf(+p); if (r >= 0 && r < ROWS) col[r] += +p * +q; }
      for (const [p, q] of asks) { const r = rowOf(+p); if (r >= 0 && r < ROWS) col[r] += +p * +q; }
      cols.push(col); prices.push(mid);
      if (cols.length > MAX_COLS) { cols.shift(); prices.shift(); }
      let b = 0, a = 0; for (const [p, q] of bids) b += +p * +q; for (const [p, q] of asks) a += +p * +q;
      if (!first) first = mid; last = mid;
      const pct = (mid / first - 1) * 100, fmt = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      if (ui.price) ui.price.textContent = fmt(mid);
      // The hero shows only real prices: in demo mode its chip keeps a dash and its tags stay empty.
      if (ui.heroPrice) ui.heroPrice.textContent = demo ? '—' : fmt(mid);
      if (!demo) window.dispatchEvent(new CustomEvent('ryuu-book', { detail: { bids, asks, mid } }));
      if (ui.chg) { ui.chg.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(3)}% since you opened`; ui.chg.className = pct >= 0 ? 'up' : 'down'; }
      if (ui.bids) ui.bids.textContent = money(b); if (ui.asks) ui.asks.textContent = money(a);
      draw();
    }

    async function tick() {
      if (demo) { demoTick(); return; }
      try {
        const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 4000);
        const r = await fetch('https://api.binance.com/api/v3/depth?symbol=BTCUSDT&limit=1000', { signal: ctl.signal, cache: 'no-store' });
        clearTimeout(to);
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        const mid = (+d.bids[0][0] + +d.asks[0][0]) / 2;
        failures = 0; setState(false); ingest(d.bids, d.asks, mid);
      } catch {
        if (++failures >= 2) { demo = true; setState(true); demoTick(); }
      }
    }
    function setState(isDemo) {
      if (ui.state) ui.state.textContent = isDemo ? 'DEMO' : 'LIVE';
      ui.dot?.classList.toggle('demo', isDemo);
      if (ui.src) ui.src.textContent = isDemo ? 'Demo data: the live feed is not reachable from here' : 'Live BTC order book, sampled every 2 s by this page';
    }

    // Demo: a random walk with walls that build and fade, so the page still shows what the map looks like.
    let dp = 0, walls = [];
    function demoTick() {
      if (!dp) dp = 52000;
      dp *= 1 + (Math.random() - 0.5) * 0.0012;
      if (walls.length < 9 || Math.random() < 0.08) walls.push({ off: (Math.random() - 0.5) * SPAN * 1.8, size: 2e5 * Math.exp(Math.random() * 3.2), life: 40 + Math.random() * 160 });
      walls = walls.filter(w => --w.life > 0);
      const bids = [], asks = [];
      for (let i = 0; i < 260; i++) {
        const off = (Math.random() ** 1.6) * SPAN * 1.05, q = (2000 + Math.random() * 9000) / dp * (1 + 3 * Math.exp(-off * 900));
        bids.push([dp * (1 - off), q]); asks.push([dp * (1 + off), q]);
      }
      for (const w of walls) { const p = dp * (1 + w.off); (p < dp ? bids : asks).push([p, w.size / p]); }
      ingest(bids, asks, dp);
    }

    function fit() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
    }

    function draw() {
      const W = canvas.clientWidth, H = canvas.clientHeight; if (!W || !H) return;
      const s = getComputedStyle(document.documentElement), bg = s.getPropertyValue('--panel').trim(), text = s.getPropertyValue('--muted').trim(),
        up = s.getPropertyValue('--up').trim(), down = s.getPropertyValue('--down').trim(), line = s.getPropertyValue('--line').trim();
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const PROFILE = Math.min(110, W * 0.16), AXIS = 62, plotW = W - PROFILE - AXIS, cw = 5;
      const n = Math.min(cols.length, Math.floor(plotW / cw));
      if (!n) { ctx.fillStyle = text; ctx.font = '12px JetBrains Mono, monospace'; ctx.fillText('Reading the order book…', 16, 24); return; }
      // Colour window: 15th and 97th percentiles of non-empty cells in view, on a log scale.
      const vals = [];
      for (let c = cols.length - n; c < cols.length; c++) for (const v of cols[c]) if (v > 0) vals.push(Math.log10(v));
      vals.sort((a, b) => a - b);
      const lo = vals[Math.floor(vals.length * 0.15)] ?? 0, hi = vals[Math.floor(vals.length * 0.97)] ?? 1, span = Math.max(hi - lo, 0.001);
      const rh = H / ROWS, x0 = plotW - n * cw;
      for (let i = 0; i < n; i++) {
        const col = cols[cols.length - n + i], x = x0 + i * cw;
        for (let r = 0; r < ROWS; r++) {
          const v = col[r]; if (!(v > 0)) continue;
          const tv = Math.min(1, Math.max(0, (Math.log10(v) - lo) / span)); if (tv < 0.04) continue;
          ctx.fillStyle = color(tv); ctx.fillRect(x, H - (r + 1) * rh, cw + 0.5, rh + 0.5);
        }
      }
      // Price path
      ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.beginPath();
      for (let i = 0; i < n; i++) { const p = prices[prices.length - n + i], y = H - (rowOf(p) + 0.5) * rh, x = x0 + i * cw + cw / 2; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.strokeStyle = '#ffffff'; ctx.shadowColor = 'rgba(255,255,255,.6)'; ctx.shadowBlur = 6; ctx.stroke(); ctx.shadowBlur = 0;
      // Profile of the newest column
      const col = cols[cols.length - 1], mx = Math.max(...col) || 1, px = plotW + 6, ly = H - (rowOf(last) + 0.5) * rh;
      for (let r = 0; r < ROWS; r++) {
        const v = col[r]; if (!(v > 0)) continue;
        const y = H - (r + 1) * rh, w = Math.sqrt(v / mx) * (PROFILE - 10);
        ctx.fillStyle = y + rh / 2 < ly ? down : up; ctx.globalAlpha = 0.75; ctx.fillRect(px, y, w, Math.max(rh - 0.4, 0.6)); ctx.globalAlpha = 1;
      }
      // Axis and last price
      ctx.strokeStyle = line; ctx.beginPath(); ctx.moveTo(plotW + PROFILE, 0); ctx.lineTo(plotW + PROFILE, H); ctx.stroke();
      ctx.fillStyle = text; ctx.font = '10.5px JetBrains Mono, monospace'; ctx.textBaseline = 'middle';
      for (let k = 1; k < 6; k++) { const y = H * k / 6, p = center * (1 - SPAN) + (1 - k / 6) * center * 2 * SPAN; ctx.fillText(Math.round(p).toLocaleString('en-US'), plotW + PROFILE + 8, y); }
      ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(plotW + PROFILE, ly); ctx.stroke(); ctx.setLineDash([]);
      const tag = last.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      ctx.fillStyle = s.getPropertyValue('--accent').trim(); ctx.fillRect(plotW + PROFILE + 2, ly - 9, AXIS - 4, 18);
      ctx.fillStyle = '#04110c'; ctx.font = '600 10.5px JetBrains Mono, monospace'; ctx.fillText(tag, plotW + PROFILE + 6, ly);
    }

    function color(t) {
      const seg = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1))), f = t * (stops.length - 1) - seg, a = stops[seg], b = stops[seg + 1];
      return `rgb(${a[0] + (b[0] - a[0]) * f | 0},${a[1] + (b[1] - a[1]) * f | 0},${a[2] + (b[2] - a[2]) * f | 0})`;
    }

    new ResizeObserver(fit).observe(canvas);
    const start = () => { if (!timer) { tick(); timer = setInterval(tick, COL_MS); } };
    const stop = () => { clearInterval(timer); timer = 0; };
    document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { tick(); } else start();
  }

  // The desk's side panes: the day's numbers from Binance and the latest headlines from the Ryuu news wire (/api/news). Real data only:
  // what cannot be read says so instead of showing anything made up.
  function deskSide() {
    const q = sel => document.querySelector(sel), list = q('[data-news]'), state = q('[data-news-state]');
    if (!list) return;
    const num = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 });
    async function stats() {
      try {
        const r = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT', { cache: 'no-store' }), t = await r.json();
        const chg = Number(t.priceChangePercent), c = q('[data-s-chg]');
        c.textContent = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`; c.className = chg >= 0 ? 'up' : 'down';
        q('[data-s-hi]').textContent = num(t.highPrice); q('[data-s-lo]').textContent = num(t.lowPrice);
        q('[data-s-vol]').textContent = money(Number(t.quoteVolume));
      } catch { /* the dashes stay */ }
    }
    async function news() {
      try {
        const r = await fetch('/api/news', { cache: 'no-store' }), j = await r.json();
        if (!Array.isArray(j.items) || !j.items.length) throw new Error('empty');
        list.replaceChildren(...j.items.slice(0, 5).map(i => {
          const li = document.createElement('li'), meta = document.createElement('small'), a = document.createElement('a');
          const d = new Date(i.publishedAt);
          meta.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${i.source}${i.symbols.length ? ' · $' + i.symbols[0] : ''} `;
          if (i.impact === 'HIGH') { const b = document.createElement('span'); b.className = 'hi'; b.textContent = 'HIGH'; meta.append(b); }
          a.href = i.url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; a.textContent = i.title;
          li.append(meta, a); return li;
        }));
        if (state) state.textContent = j.health === 'LIVE' ? '● LIVE' : j.health;
      } catch {
        const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'The news wire cannot be reached right now.';
        list.replaceChildren(li); if (state) state.textContent = '';
      }
    }
    stats(); news(); setInterval(stats, 30000); setInterval(news, 60000);
  }

  function hexToRgb(h) { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h) || ['', '00', '00', '00']; return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]; }
  function money(v) { return v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${(v / 1e3).toFixed(0)}K`; }

  /* ---------- Reveal on scroll ---------- */
  function reveal() {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach(e => io.observe(e));
  }

  document.querySelectorAll('[data-year]').forEach(e => { e.textContent = String(new Date().getFullYear()); });
  // Directive 15 §1.1: the homepage's demo video (Back Office, Site tab, or heroVideo in config.js): plays muted on a loop in the hero's
  // frame, with Unmute and Fullscreen. No video set: the live desk stays.
  function heroVideo(src) {
    const box = document.querySelector('[data-hero-video]');
    if (!box || !/^(https:\/\/|\/)[^\s"'<>]+$/.test(src)) return;
    const v = box.querySelector('video'), snd = box.querySelector('[data-hv-sound]'), full = box.querySelector('[data-hv-full]');
    v.src = src; box.hidden = false; box.closest('.term')?.classList.add('has-video');
    v.play().catch(() => {});
    snd.onclick = () => { v.muted = !v.muted; snd.textContent = v.muted ? 'Unmute' : 'Mute'; if (!v.muted) v.play().catch(() => {}); };
    full.onclick = () => {
      if (document.fullscreenElement) { document.exitFullscreen(); return; }
      if (box.requestFullscreen) box.requestFullscreen().catch(() => {}); else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    };
    document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'; });
  }
  // Directive 18 §3: the 2-minute terminal showcase. Loads only when scrolled near (2 min of 1080p is heavy), then plays muted on a loop,
  // with play/pause, a scrubber, Unmute and Fullscreen.
  function showcase() {
    const box = document.querySelector('[data-showcase]'); if (!box) return;
    const v = box.querySelector('video'), play = box.querySelector('[data-sc-play]'), seek = box.querySelector('[data-sc-seek]'),
      time = box.querySelector('[data-sc-time]'), snd = box.querySelector('[data-sc-sound]'), full = box.querySelector('[data-sc-full]'), ctl = box.querySelector('.sc-ctl');
    const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    let started = false, dragging = false, idle;
    const big = box.querySelector('[data-sc-big]');
    const start = () => {
      if (started) return; started = true; v.src = box.dataset.tour || v.dataset.src;
      // The narrated tour not uploaded yet: the silent walkthrough instead.
      v.addEventListener('error', () => { if (v.dataset.fallback && !v.src.endsWith(v.dataset.fallback)) { v.src = v.dataset.fallback; v.play().catch(() => {}); } }, { once: true });
      v.play().then(() => { play.textContent = 'Pause'; }).catch(() => { play.textContent = 'Play'; });
    };
    // Tap for sound: from the start, unmuted, and the big button steps aside.
    if (big) big.onclick = () => { start(); v.muted = false; v.currentTime = 0; v.play().catch(() => {}); play.textContent = 'Pause'; snd.textContent = 'Mute'; big.hidden = true; };
    v.addEventListener('volumechange', () => { if (!v.muted && big) big.hidden = true; });
    v.addEventListener('ended', () => { if (big) big.hidden = false; v.muted = true; snd.textContent = 'Tap for sound'; play.textContent = 'Play'; });
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { start(); if (v.paused && play.textContent === 'Pause') v.play().catch(() => {}); } else if (started && !v.paused) v.pause(); }), { rootMargin: '200px' });
      io.observe(box);
    } else start();
    play.onclick = () => { start(); if (v.paused) { v.play().catch(() => {}); play.textContent = 'Pause'; } else { v.pause(); play.textContent = 'Play'; } };
    v.addEventListener('timeupdate', () => { if (!dragging && v.duration) seek.value = String(Math.round(1000 * v.currentTime / v.duration)); time.textContent = `${mmss(v.currentTime)} / ${mmss(v.duration || 0)}`; });
    seek.addEventListener('input', () => { dragging = true; start(); if (v.duration) v.currentTime = v.duration * Number(seek.value) / 1000; });
    seek.addEventListener('change', () => { dragging = false; });
    snd.onclick = () => { start(); v.muted = !v.muted; snd.textContent = v.muted ? 'Tap for sound' : 'Mute'; if (!v.muted) { v.play().catch(() => {}); play.textContent = 'Pause'; } };
    full.onclick = () => {
      if (document.fullscreenElement) { document.exitFullscreen(); return; }
      if (box.requestFullscreen) box.requestFullscreen().catch(() => {}); else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    };
    document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement === box ? 'Exit fullscreen' : 'Fullscreen'; });
    box.addEventListener('pointermove', () => { ctl.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => ctl.classList.add('idle'), 2500); });
  }
  // Directive 19 §1: the terminal's features as four tabs (arrow keys move between them).
  function featureTabs(sel = '[data-fx]') {
    const host = document.querySelector(sel); if (!host) return;
    const tabs = [...host.querySelectorAll('[role=tab]')];
    const pick = (t, focus) => { tabs.forEach((b) => {
      const on = b === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      document.getElementById(b.getAttribute('aria-controls')).hidden = !on; if (on && focus) b.focus();
    }); t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); window.dispatchEvent(new Event('resize')); };
    tabs.forEach((b, i) => {
      b.onclick = () => pick(b);
      b.onkeydown = (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length], true); } };
    });
  }
  showcase(); featureTabs(); featureTabs('[data-desk-tabs]');
  // The announcement the owner sets in the back office (Site tab), above the page.
  function announce() {
    if (document.documentElement.dataset.noAnnounce) return;
    fetch('/api/site').then(r => r.ok ? r.json() : null).then(site => {
      flags(site && site.flags);
      heroVideo((site && site.heroVideo) || (window.RYUU && window.RYUU.heroVideo) || '');
      const sc = document.querySelector('[data-showcase]'), ok = (u) => /^(https:\/\/|\/)[^\s"'<>]+$/.test(u || '');
      if (sc && site) { if (ok(site.heroVideo)) sc.dataset.tour = site.heroVideo; if (ok(site.tourPoster)) sc.querySelector('video').poster = site.tourPoster; }
      { const v = sc && sc.querySelector('video'); if (v && sc.dataset.tour && v.currentSrc && v.muted && !v.currentSrc.endsWith(sc.dataset.tour)) { v.src = sc.dataset.tour; v.play().catch(() => {}); } }
      const ht = document.querySelector('[data-hero-title]'), hl = document.querySelector('[data-hero-lead]');
      if (ht && site && site.heroTitle) ht.textContent = site.heroTitle;
      if (hl && site && site.heroLead) hl.textContent = site.heroLead;
      const a = site && site.announce; if (!a) return;
      const bar = document.createElement('div'); bar.className = `site-announce ${a.level}`; bar.setAttribute('role', 'status');
      const t = document.createElement('span'); t.textContent = a.text; bar.append(t);
      if (/^(https:\/\/|\/)/.test(a.link || '')) { const l = document.createElement('a'); l.href = a.link; l.textContent = 'More →'; if (a.link.startsWith('https://')) { l.target = '_blank'; l.rel = 'noopener noreferrer'; } bar.append(l); }
      document.body.prepend(bar);
    }).catch(() => {});
  }
  // Directive 22 §1.2 (2026-12-09): one session for the whole page. The server draws each page for who is looking
  // (<html data-auth="owner|member|review|out">, functions/_middleware.js), so the header is right from the first paint; the account
  // request below only fills in names and corrects the header if the session changed meanwhile (it never downgrades on a network error).
  const AUTH = document.documentElement.getAttribute('data-auth') || '';
  let accountP = null;
  window.ryuuAccount = (fresh) => {
    if (!accountP || fresh) accountP = fetch('/api/account', { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null);
    return accountP;
  };
  // Who the page should be drawn for: the account answer when there is one, else the server's.
  const roleOf = (s) => s ? (s.signedIn ? (s.owner ? 'owner' : s.review ? 'review' : 'member') : 'out') : AUTH || 'out';
  // A coin's way into the terminal (2026-12-21). Signed out, it opens the free chart on that coin instead of the sign-in page. A coin the
  // terminal does not carry gets no link (it used to open Bitcoin): the list is the terminal's own (/terminal/coins.json), read once.
  let coinsP = null;
  const coinList = () => coinsP || (coinsP = fetch('/terminal/coins.json').then((r) => r.ok ? r.json() : null)
    .then((j) => { const l = j && Array.isArray(j.coins) ? j.coins.map((c) => c.coin) : []; return l.length > 1 ? new Set(l) : null; }).catch(() => null));
  const coinHref = (coin) => (AUTH && AUTH !== 'out' ? '/terminal/?coin=' : '/terminal/?chart=2&free=1&coin=') + encodeURIComponent(coin);
  window.ryuuCoin = {
    href: coinHref,
    /** Whether the terminal carries the coin: true, false, or null when the list could not be read. */
    carried: (coin) => coinList().then((l) => l ? l.has(String(coin).toUpperCase()) : null),
    /** A link to the coin's chart; it turns into plain words when the terminal does not carry the coin. */
    link(coin, text, cls) {
      const a = document.createElement('a'); if (cls) a.className = cls;
      a.href = coinHref(coin); a.textContent = AUTH && AUTH !== 'out' ? text : 'Open free chart →';
      window.ryuuCoin.carried(coin).then((ok) => { if (ok !== false) return; const s = document.createElement('span'); s.className = `${cls || ''} coin-none`.trim(); s.textContent = 'Not in the terminal'; a.replaceWith(s); });
      return a;
    },
  };
  function applyAuth(role) {
    const signedIn = role !== 'out';
    document.querySelectorAll('[data-auth-show]').forEach((el) => {
      const v = el.getAttribute('data-auth-show');
      // The owner's links leave the page for anyone else (directive 25 §1.1); the rest only hide, so a later check can show them again.
      if (v === 'owner' && role !== 'owner') { el.remove(); return; }
      el.hidden = !(v === 'in' ? signedIn : v === 'out' ? !signedIn : v === 'owner' ? role === 'owner' : true);
    });
    document.querySelectorAll('a[data-terminal-cta]').forEach((a) => {
      a.href = signedIn ? '/terminal/' : '/join';
      a.textContent = signedIn ? 'Open Ryuu Terminal →' : 'Get the full Ryuu Terminal →';
    });
  }
  if (!AUTH) applyAuth('out');
  // Directive 25 §1.1: the page was drawn on the server for one kind of visitor. If the account says otherwise (signed in or out in
  // another tab, a page from a cache), load it once more so every part (nav, previews, locks) matches; at most once per page and minute.
  const kind = (r) => r === 'out' ? 'out' : r === 'owner' ? 'owner' : 'in';
  window.ryuuAccount().then((s) => {
    if (!s) return;
    const role = roleOf(s);
    if (AUTH && kind(AUTH) !== kind(role)) {
      const k = `ryuu-reauth:${location.pathname}`, last = Number(sessionStorage.getItem(k)) || 0;
      if (Date.now() - last > 60_000) { sessionStorage.setItem(k, String(Date.now())); location.reload(); return; }
    }
    applyAuth(role);
  });
  // A page restored from the back/forward cache was drawn for the session it was opened in: check again.
  addEventListener('pageshow', (e) => { if (e.persisted) window.ryuuAccount(true).then((s) => { if (s) { applyAuth(roleOf(s)); if (window.ryuuRedrawNav) window.ryuuRedrawNav(s); } }); });
  // The back office's feature switches (V5 §6): a page part marked data-flag="<module>" is hidden from people the switch leaves out.
  function flags(f) {
    if (!f) return;
    const parts = [...document.querySelectorAll('[data-flag]')];
    if (!parts.length) return;
    window.ryuuAccount().then(acc => {
      const role = acc && acc.owner ? 'owner' : acc && acc.signedIn ? 'member' : 'visitor';
      const ok = (v) => v === 'off' ? false : v === 'owner' ? role === 'owner' : v === 'members' ? role !== 'visitor' : true;
      parts.forEach(el => { if (!ok(f[el.dataset.flag])) { el.hidden = true; el.style.setProperty('display', 'none', 'important'); } });
    });
  }
  // Ryuu Capital (2026-12-06): on the member pages (body[data-member-bar]), a bar at the top right: who is signed in (MEMBER or OWNER),
  // Back Office for the owner, Open Terminal (same tab) and Sign out. The side panel's name card says the same.
  // Ryuu Capital (2026-12-06): usage pings for the back office (functions/api/ping.js). A visitor counts by a random id kept in this
  // browser; nothing else about them is sent. Directive 16 §2.2 (PECR): that id is optional storage, kept only after the cookie banner's
  // Accept; without it a visitor is not counted (a signed-in member counts by their account, which is part of the service).
  window.ryuuPing = function (extra) {
    try {
      let id = '';
      if (window.ryuuConsent && window.ryuuConsent.granted()) {
        id = localStorage.getItem('ryuu-vid') || '';
        if (!id) { id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem('ryuu-vid', id); }
      }
      const device = matchMedia('(max-width: 640px)').matches ? 'phone' : matchMedia('(max-width: 1024px)').matches ? 'tablet' : 'desktop';
      fetch('/api/ping', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ id, device }, extra)) }).catch(() => {});
    } catch (e) { /* private mode */ }
  };
  function welcome(s) {
    const go = () => window.ryuuWelcome && window.ryuuWelcome(s);
    if (window.ryuuWelcome) return go();
    const tag = document.createElement('script'); tag.src = '/assets/welcome-wave.js'; tag.onload = go; document.head.append(tag);
  }

  function memberBar() {
    if (!document.body.hasAttribute('data-member-bar')) return;
    const page = /academy/.test(location.pathname) ? 'academy' : /account/.test(location.pathname) ? 'account' : 'members';
    if (page !== 'academy') window.ryuuPing({ page });   // the Academy pings per lesson (academy.js)
    window.ryuuAccount().then(s => {
      if (!s || !s.signedIn) return;
      if (page === 'members') welcome(s);
      if (s.owner) document.querySelectorAll('.owner-only').forEach(x => { x.hidden = false; });
      const off = document.getElementById('welcome-off');
      if (off) { const load = () => { off.checked = !window.ryuuWelcomeIsOff(); off.onchange = () => window.ryuuWelcomeOff(!off.checked); }; if (window.ryuuWelcomeIsOff) load(); else { const t = document.createElement('script'); t.src = '/assets/welcome-wave.js'; t.onload = load; document.head.append(t); } }
      const bar = document.createElement('div'); bar.className = 'member-bar';
      const link = (text, href, cls) => { const a = document.createElement('a'); a.textContent = text; a.href = href; a.className = cls; return a; };
      const badge = document.createElement('span'); badge.className = `mb-role ${s.owner ? 'owner' : s.review ? 'review' : ''}`; badge.textContent = s.owner ? 'OWNER' : s.review ? 'REVIEW' : 'MEMBER';
      // Directive 16 §1: the name the member chose, beside the role (members edit it in the member area's Account card).
      const who = document.createElement('a'); who.className = 'mb-name'; who.href = '/members#account'; who.textContent = s.name || 'Trader'; who.title = 'Your name: change it in Account';
      bar.append(badge, who);
      if (s.owner) { const bo = link('Back Office', '/office', 'mb-btn mb-office'); bo.dataset.short = 'Office'; bar.append(bo); }
      const term = link('Open Terminal', '/terminal/', 'mb-btn'); term.dataset.short = 'Terminal';
      bar.append(term, link('Sign out', '/api/signout', 'mb-btn mb-out'));
      // A page with its own top navigation (the Academy) takes the bar there, beside its "← Member area".
      const host = document.querySelector('.nav-cta');
      if (host) { host.querySelectorAll('a[href="/terminal/"]').forEach(x => x.remove()); bar.classList.add('inline'); host.append(bar); } else { bar.classList.add('top'); document.body.prepend(bar); }   // directive 21 §1.3: a top row, never floating over the page
      const me = document.querySelector('.me b'), sub = document.querySelector('.me .muted'), av = document.querySelector('.me .avatar');
      if (me) me.textContent = s.owner ? 'Owner' : s.name || 'Member';
      if (av && s.name) av.textContent = s.name.charAt(0).toUpperCase();
      if (sub && (s.email || s.owner || s.review)) sub.textContent = s.owner ? 'Ryuu Capital' : s.review ? 'Product review (read-only)' : s.email;
    }).catch(() => {});
  }
  // Ryuu Capital (2026-12-07, directive 10 / 0.2-0.3): Products ▾ in the top bar of every public page, and a header that knows who is
  // looking. Visitor: ← Back to Home, Products, Sign In, Become a Member. Member or owner: Products, Member Area, Open Terminal (same tab),
  // Back Office for the owner, Sign Out. Tools not built yet say SOON instead of linking to nothing.
  const PRODUCTS = [
    ['Markets Overview', '/markets', 'Free: OI, liquidations, RSI, altcoin season, every perp'],
    ['Spot ETF Flows', '/etf', 'Latest session free; full history for members'],
    ['Market Screener', '/screener', 'Every perp: price, change, volume, OI, funding'],
    ['Smart Money & Cohorts', '/intelligence/cohorts', 'Members: how the biggest Hyperliquid traders are positioned'],
    ['Whale Tracker', '/whales', 'Large trades and liquidations, live'],
    ['Economic Calendar', '/calendar', 'Free for all: CPI, FOMC, jobs report'],
    ['Market Heatmap', '/heatmap', 'Coins sized by volume, coloured by change'],
    ['Asset Compare', '/compare', 'Overlay 2 to 5 coins'],
    ['Historical Returns', '/returns', 'Free for all: year by month returns'],
    ['Live Money Flow', '/flows', 'Free: large trades as they happen'],
    ['Position Calculator', '/tools', 'Free: size, leverage and liquidation price'],
  ];
  function productsMenu() {
    const wrap = document.createElement('div'); wrap.className = 'pm';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-ghost btn-sm pm-btn'; btn.textContent = 'Products ▾';
    btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false');
    const pop = document.createElement('div'); pop.className = 'pm-pop'; pop.hidden = true; pop.setAttribute('role', 'menu');
    PRODUCTS.forEach(([name, href, what]) => {
      const it = document.createElement(href ? 'a' : 'span'); it.className = 'pm-item' + (href ? '' : ' pm-soon'); it.setAttribute('role', 'menuitem');
      if (href) it.href = href;
      const b = document.createElement('b'); b.textContent = name; const sm = document.createElement('small'); sm.textContent = what;
      it.append(b, sm);
      if (!href) { const i = document.createElement('i'); i.textContent = 'SOON'; it.append(i); }
      pop.append(it);
    });
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    // Phones: the list spans the screen just under the button, so no name or note is cut off at either edge.
    btn.onclick = (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); if (!pop.hidden && innerWidth <= 640) pop.style.top = `${Math.round(btn.getBoundingClientRect().bottom + 8)}px`; else pop.style.top = ''; };
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    wrap.append(btn, pop);
    return wrap;
  }
  function publicNav() {
    const host = document.querySelector('.nav-cta');
    if (host && document.body.hasAttribute('data-products')) host.prepend(productsMenu());   // the landing page keeps its own sign-in and join
    if (!host || !document.body.hasAttribute('data-public-nav')) return;
    const a = (text, href, cls) => { const l = document.createElement('a'); l.className = `btn btn-sm ${cls || 'btn-ghost'}`; l.href = href; l.textContent = text; return l; };
    // On a phone the header is one row: short words, and the logo is the way home.
    const two = (long, short, href, cls) => { const l = a('', href, cls), x = document.createElement('span'), y = document.createElement('span'); x.className = 'long'; x.textContent = long; y.className = 'short'; y.textContent = short; l.append(x, y); return l; };
    const visitor = () => host.replaceChildren(a('← Back to Home', '/', 'btn-ghost nav-home'), productsMenu(), a('Sign In', '/members'), two('Become a Member', 'Join', '/join', 'btn-primary'));
    const member = (owner) => {
      const items = [productsMenu(), two('Member Area', 'Members', '/members'), two('Open Terminal', 'Terminal', '/terminal/', 'btn-primary')];
      if (owner) items.push(two('Back Office', 'Office', '/office', 'btn-gold'));
      items.push(a('Sign Out', '/api/signout', 'btn-ghost nav-out'));
      host.replaceChildren(...items);
    };
    let drawn = '';
    const draw = (role) => { const k = role === 'out' ? 'out' : role === 'owner' ? 'owner' : 'in'; if (k === drawn) return; drawn = k; if (k === 'out') visitor(); else member(k === 'owner'); };
    draw(AUTH || 'out');
    window.ryuuRedrawNav = (s) => { signedIn = !!(s && s.signedIn); draw(roleOf(s)); };
    // Directive 11 §2: ← Back at the top-left of every product page: the previous page when it was on this site, else the member area
    // (signed in) or the homepage.
    let signedIn = false;
    const main = document.querySelector('main');
    if (main && !main.querySelector('.back-btn')) {
      const back = a('← Back', '/', 'btn-ghost back-btn');
      back.onclick = (e) => {
        e.preventDefault();
        let same = false; try { same = !!document.referrer && new URL(document.referrer).origin === location.origin && new URL(document.referrer).pathname !== location.pathname; } catch { /* no referrer */ }
        if (same && history.length > 1) history.back(); else location.href = signedIn ? '/members' : '/';
      };
      main.prepend(back);
    }
    signedIn = !!AUTH && AUTH !== 'out';
    window.ryuuAccount().then(s => { if (s) window.ryuuRedrawNav(s); });
  }
  publicNav();
  // Directive 23: the homepage pricing card's Monthly | Lifetime tabs (shown only while Lifetime is on sale): price, copy and the join link.
  document.querySelectorAll('[data-plan-tab]').forEach((tab) => {
    tab.onclick = () => {
      const card = tab.closest('.plan'), p = tab.dataset.planTab;
      card.querySelectorAll('[data-plan-tab]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      card.querySelectorAll('[data-plan-show]').forEach((el) => { el.hidden = el.dataset.planShow !== p; });
      card.querySelectorAll('a[data-plan-href]').forEach((a) => { a.href = p === 'life' ? '/join?plan=life' : '/join'; });
    };
  });
  // Directive 11 §4: the Academy module cards say what each module has: an interactive walkthrough always, and a video once the owner adds one.
  (function moduleBadges() {
    const cards = document.querySelectorAll('a.lesson'); if (!cards.length) return;
    const KEY = { 'Foundations': 'foundations', 'Reading the terminal': 'terminal', 'Auction theory': 'auction', 'Indicators': 'indicators', 'Risk and process': 'risk', 'Setups and playbooks': 'setups', 'Institutional indicators': 'institutional', 'Execution': 'execution', 'Tools and journal': 'tools' };
    const LESSONS = { setups: ['lob', 'amtvwap', 'sfp', 'sfpfvg', 'structure'], institutional: ['hull', 'leledc', 'confluence'], execution: ['orders', 'microstructure', 'reading'], foundations: ['market', 'perps', 'liquidations'], terminal: ['heatmap', 'orderflow'], auction: ['profile', 'auction', 'vwap', 'sessions'], indicators: ['indicators'], risk: ['sizing', 'expectancy', 'playbook', 'psychology', 'evidence'], tools: [] };
    const paint = (videos) => cards.forEach((c) => {
      const k = KEY[(c.querySelector('h4') || {}).textContent]; if (!k) return;
      const has = !!videos[k] || LESSONS[k].some((id) => videos[id]);
      let b = c.querySelector('.mod-badge'); if (!b) { b = document.createElement('span'); b.className = 'mod-badge'; c.appendChild(b); }
      b.textContent = has ? 'VIDEO + INTERACTIVE' : 'INTERACTIVE'; b.classList.toggle('video', has);
    });
    paint({});
    fetch('/api/site').then((r) => (r.ok ? r.json() : {})).then((j) => paint(j.videos || {})).catch(() => {});
  })();
  // ---- Directive 16 §2.2: cookie consent (PECR) ----
  // Strictly necessary storage (the sign-in cookie, theme, layouts, the choice itself) is always on. Optional analytics and marketing tags
  // wait for Accept: put them in a page as <script type="text/plain" data-consent="analytics" src="…"> and they load only once accepted.
  const CONSENT = 'ryuu-consent';
  window.ryuuConsent = {
    get() { try { return localStorage.getItem(CONSENT) || ''; } catch (e) { return ''; } },
    granted() { return this.get() === 'all'; },
    set(v) {
      try { localStorage.setItem(CONSENT, v); if (v !== 'all') localStorage.removeItem('ryuu-vid'); } catch (e) { /* private mode */ }
      if (v === 'all') loadOptional();
    },
    open() { cookieBanner(true); },
  };
  function loadOptional() {
    document.querySelectorAll('script[type="text/plain"][data-consent]').forEach((old) => {
      const s = document.createElement('script');
      [...old.attributes].forEach((a) => { if (a.name !== 'type' && a.name !== 'data-consent') s.setAttribute(a.name, a.value); });
      s.text = old.text; old.replaceWith(s);
    });
  }
  function cookieBanner(force) {
    if (EMBED || (!force && window.ryuuConsent.get())) { if (window.ryuuConsent.granted()) loadOptional(); return; }
    document.querySelector('.cookie-banner')?.remove();
    const box = document.createElement('div'); box.className = 'cookie-banner'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Cookie choices');
    const p = document.createElement('p');
    p.append('We use strictly necessary cookies and browser storage to keep you signed in and remember your settings. With your consent we also use optional analytics and marketing cookies to count visitors and improve the site. ');
    const more = document.createElement('a'); more.href = '/privacy#cookies'; more.textContent = 'Privacy and cookies'; p.append(more, '.');
    const row = document.createElement('div'); row.className = 'cb-row';
    const btn = (text, cls, v) => { const b = document.createElement('button'); b.type = 'button'; b.className = `btn btn-sm ${cls}`; b.textContent = text; b.onclick = () => { window.ryuuConsent.set(v); box.remove(); }; return b; };
    row.append(btn('Reject optional', 'btn-ghost', 'essential'), btn('Accept', 'btn-primary', 'all'));
    box.append(p, row); document.body.append(box);
  }

  // ---- Directive 16 §2.2: the legal pages and who runs the site (UK E-Commerce Regulations), in every page's footer ----
  const LEGAL = [['Terms of Service', '/terms'], ['Privacy', '/privacy'], ['Cancellation and refunds', '/refunds'], ['Risk disclaimer', '/disclaimer'], ['Licences', '/licenses']];
  function identity(b, host) {
    const email = b.email || 'support@ryuucapital.xyz';
    host.replaceChildren(...[b.name || 'Ryuu Capital', b.number ? `Company no. ${b.number}` : '', b.address, 'United Kingdom'].filter(Boolean).flatMap((t, i) => (i ? [' · ', t] : [t])));
    if ('noEmail' in host.dataset) return;   // the homepage's Legal column already carries the email (directive 19: every link once)
    const a = document.createElement('a'); a.href = `mailto:${email}`; a.textContent = email; host.append(' · ', a);
  }
  function legalFooter(b) {
    if (EMBED) return;
    const cookieLink = () => { const a = document.createElement('a'); a.href = '#'; a.textContent = 'Cookie settings'; a.dataset.cookieSettings = ''; return a; };
    const grid = document.querySelector('footer .foot-grid');
    // Pages that carry the legal links in their own HTML (sprint 4 §1: readable without JavaScript): only the identity line is filled in.
    if (document.querySelector('.legal-foot, footer [data-legal]')) document.querySelectorAll('.lf-id').forEach((el) => identity(b, el));
    else if (grid) {   // the homepage's footer: a Legal column and the identity line
      const col = document.createElement('div'); const h = document.createElement('h4'); h.textContent = 'Legal'; const ul = document.createElement('ul');
      LEGAL.forEach(([t, href]) => { const li = document.createElement('li'); const a = document.createElement('a'); a.href = href; a.textContent = t; li.append(a); ul.append(li); });
      const li = document.createElement('li'); li.append(cookieLink()); ul.append(li); col.append(h, ul); grid.append(col);
      const id = document.createElement('div'); id.className = 'lf-id'; identity(b, id); document.querySelector('footer .credits')?.after(id);
    } else {
      const f = document.createElement('footer'); f.className = 'legal-foot';
      const links = document.createElement('nav'); links.setAttribute('aria-label', 'Legal');
      LEGAL.forEach(([t, href]) => { const a = document.createElement('a'); a.href = href; a.textContent = t; links.append(a); });
      links.append(cookieLink());
      const id = document.createElement('p'); id.className = 'lf-id'; identity(b, id);
      const nfa = document.createElement('p'); nfa.className = 'lf-nfa'; nfa.textContent = `© ${new Date().getFullYear()} Ryuu Capital. Charting and market-data software for crypto traders. Trading involves a risk of loss.`;
      f.append(links, id, nfa);
      (document.querySelector('.app .main') || document.body).append(f);
    }
    // The legal pages' own "who we are" details.
    document.querySelectorAll('[data-biz]').forEach((el) => {
      const k = el.dataset.biz;
      if (k === 'name' && b.name) el.textContent = b.name;
      else if (k === 'number') el.textContent = b.number || '';
      else if (k === 'address') el.textContent = b.address || '';
      else if (k === 'number-wrap') el.hidden = !b.number;
      else if (k === 'address-wrap') el.hidden = !b.address;
      else if (k === 'email') { const e = b.email || 'support@ryuucapital.xyz'; el.textContent = e; el.href = `mailto:${e}`; }
      else if (k === 'line') identity(b, el);
    });
  }
  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-cookie-settings]'); if (t) { e.preventDefault(); window.ryuuConsent.open(); } });
  function legal() {
    let done = false;
    const run = (b) => { if (done) return; done = true; legalFooter(b || {}); };
    fetch('/api/site').then((r) => (r.ok ? r.json() : null)).then((s) => run(s && s.business)).catch(() => run({}));
    setTimeout(() => run({}), 4000);   // the footer never waits on a slow answer
  }

  buildSwatches(); applyTheme(initialTheme()); buildBuilder(); liveMap(); deskSide(); reveal(); announce(); memberBar(); legal(); cookieBanner(false);
})();

// Directive 25 §2: the locked part of a public preview, shared by the screener, the whale tracker and Smart Money & Cohorts (the
// Spot ETF page has its own, the same look). A blurred placeholder with no real figures in it, under Become a Member and Sign In.
window.ryuuLock = (host, o) => {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  host.querySelector(':scope > .in-lock')?.remove();
  const lock = el('div', 'in-lock'), ghost = el('div', 'in-lock-ghost'); ghost.setAttribute('aria-hidden', 'true');
  const cols = o.cols || 7;
  ghost.style.setProperty('--cols', String(cols));
  for (let i = 0; i < (o.rows || 6); i++) { const row = el('div'); for (let k = 0; k < cols; k++) row.append(el('span', null, k ? (o.cell || '$00.0m') : (o.first || 'XXXX'))); ghost.append(row); }
  const cta = el('div', 'in-lock-cta'), btns = el('div', 'in-lock-btns');
  const go = el('a', 'btn btn-primary btn-sm', 'Become a Member'); go.href = '/join';
  const sign = el('a', 'btn btn-ghost btn-sm', 'Sign In'); sign.href = `/signin?next=${encodeURIComponent(location.pathname)}`;
  btns.append(go, sign);
  cta.append(el('h3', null, o.title), el('p', null, o.text), btns);
  lock.append(ghost, cta);
  host.append(lock);
  return lock;
};
window.ryuuPreview = document.documentElement.getAttribute('data-access') === 'preview';

// Directive 25 §3: the venues strip. Each light asks the venue's public time endpoint from this browser (an opaque answer is enough:
// it only shows the venue is reachable from here). Green: answered; grey: no answer from this connection.
(function venues() {
  const list = document.querySelector('[data-venues]'); if (!list) return;
  const PROBE = {
    binance: 'https://fapi.binance.com/fapi/v1/ping', bybit: 'https://api.bybit.com/v5/market/time', okx: 'https://www.okx.com/api/v5/public/time',
    coinbase: 'https://api.exchange.coinbase.com/time', bitget: 'https://api.bitget.com/api/v2/public/time',
    hyperliquid: ['https://api.hyperliquid.xyz/info', { method: 'POST', mode: 'cors', headers: { 'Content-Type': 'application/json' }, body: '{"type":"allMids"}' }], deribit: 'https://www.deribit.com/api/v2/public/get_time',
  };
  let up = 0;
  const check = () => list.querySelectorAll('li[data-v]').forEach((li) => {
    const p = PROBE[li.dataset.v]; if (!p) return;
    const [url, init] = Array.isArray(p) ? p : [p, {}];
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    fetch(url, { mode: 'no-cors', cache: 'no-store', ...init, signal: ctl.signal })
      .then(() => { if (!li.classList.contains('on')) up++; li.classList.add('on'); li.classList.remove('off'); li.title = 'Live: answered just now'; })
      .catch(() => { if (li.classList.contains('on')) up--; li.classList.remove('on'); li.classList.add('off'); li.title = 'No answer from your connection just now'; })
      .finally(() => { clearTimeout(t); const d = document.querySelector('[data-vs-dot]'); if (d) d.classList.toggle('demo', up === 0); });
  });
  const go = () => { check(); setInterval(() => { if (document.visibilityState === 'visible') check(); }, 60_000); };
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); go(); } }); io.observe(list); } else go();
})();
