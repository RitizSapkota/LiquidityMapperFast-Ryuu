// Ryuu Capital (sprint 5, directive 19 §2): the Hyperliquid Open Data layer on Smart Money & Cohorts. Two views of every Hyperliquid BTC
// position, split into HyperTracker's profitable traders (all-time perp PnL above zero) and everyone else, from the levels service the
// terminal already reads (liquiditymapper.com, its files are public):
//   1. Liquidations + stops: where each group's positions would be liquidated, plus the stop orders they have set, as two profiles side by
//      side around the price (everyone else = everyone less the profitable traders, bin by bin, from the same snapshot's files).
//   2. What each group opened: the change in the longs and the shorts held by each group, window by window (6 h, UTC), counted in coins and
//      valued at today's price so a move in price is not read as buying. The groups are fixed at each UTC day's first snapshot, so a rally
//      does not move holders from one group to the other.
// A toggle shows or hides the layer (kept in this browser). Describes positioning; not a signal, not financial advice.
(function () {
  'use strict';
  if (document.documentElement.getAttribute('data-access') === 'preview') return;   // members' layer (directive 25 §2)
  const BASE = 'https://levels.liquiditymapper.com/v1';
  const KEY = 'ryuu-hl-open', DAY = 86_400_000, WIN = 6 * 3_600_000, DAYS = 3, RANGE = 0.12, ROWS = 48;
  const host = document.getElementById('hl-open'); if (!host) return;
  const body = host.querySelector('[data-hl-body]'), toggle = host.querySelector('[data-hl-toggle]'), status = host.querySelector('[data-hl-status]');
  const fmt = (v) => { const a = Math.abs(v); return (v < 0 ? '−' : '') + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(0)); };
  const css = (name, fb) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb;
  const get = (path) => fetch(`${BASE}/${path}`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let on = true; try { on = localStorage.getItem(KEY) !== 'off'; } catch (e) { /* private mode */ }
  let loaded = false, timer = 0;

  // ---- 1. liquidations + stops, by group ----
  // A bin: [k, longIso, longCross, shortIso, shortCross, longWallets, shortWallets, longTop, shortTop]; price k*step.
  function binMap(bins, out, sign) {
    for (const b of bins || []) { const r = out.get(b[0]) || [0, 0]; r[0] += sign * (b[1] + b[2]); r[1] += sign * (b[3] + b[4]); out.set(b[0], r); }
    return out;
  }
  function profiles(all, groups, trig, trigGroups) {
    const everyone = binMap(trig && trig.stops && trig.stops.bins, binMap(all.bins, new Map(), 1), 1);
    const prof = groups && groups.groups && groups.groups.profitable;
    const pStops = trigGroups && trigGroups.groups && trigGroups.groups.profitable && trigGroups.groups.profitable.stops;
    if (!prof || !pStops) return null;
    const profitable = binMap(pStops.bins, binMap(prof.bins, new Map(), 1), 1);
    const rest = new Map(everyone); binMap(prof.bins, rest, -1); binMap(pStops.bins, rest, -1);
    return { mark: all.mark, step: all.step, profitable, rest, at: all.snapshot && all.snapshot.createdAt };
  }
  function rowsOf(map, mark, step) {
    const lo = mark * (1 - RANGE), hi = mark * (1 + RANGE), size = (hi - lo) / ROWS, rows = Array.from({ length: ROWS }, () => [0, 0]);
    for (const [k, v] of map) { const p = k * step; if (p < lo || p >= hi) continue; const i = Math.floor((p - lo) / size); rows[i][0] += Math.max(0, v[0]); rows[i][1] += Math.max(0, v[1]); }
    return { rows, lo, size };
  }
  function drawProfiles(canvas, pr) {
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
    const a = rowsOf(pr.profitable, pr.mark, pr.step), b = rowsOf(pr.rest, pr.mark, pr.step);
    const max = Math.max(1, ...a.rows.map((r) => r[0] + r[1]), ...b.rows.map((r) => r[0] + r[1]));
    const axis = 64, half = (w - axis) / 2, rowH = h / ROWS, up = css('--bid', '#26B57A'), dn = css('--ask', '#E05252'), muted = css('--muted', '#8b949e'), text = css('--text', '#e6edf3');
    ctx.font = '10px ui-monospace, monospace'; ctx.textBaseline = 'middle';
    const markY = h - ((pr.mark - a.lo) / (a.size * ROWS)) * h;
    for (let i = 0; i < ROWS; i++) {
      const y = h - (i + 1) * rowH, price = a.lo + (i + 0.5) * a.size, below = price < pr.mark;
      // Below the price: longs that would be liquidated or stopped out (forced selling); above: shorts (forced buying).
      const va = below ? a.rows[i][0] : a.rows[i][1], vb = below ? b.rows[i][0] : b.rows[i][1];
      ctx.fillStyle = below ? dn : up;
      const la = (va / max) * (half - 6), lb = (vb / max) * (half - 6);
      ctx.globalAlpha = 0.85; ctx.fillRect(half - la, y + 0.5, la, Math.max(1, rowH - 1)); ctx.fillRect(half + axis, y + 0.5, lb, Math.max(1, rowH - 1)); ctx.globalAlpha = 1;
      if (i % 6 === 0 && Math.abs(y + rowH / 2 - markY) > 16) { ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.fillText(Math.round(price).toLocaleString('en-US'), half + axis / 2, y + rowH / 2); }
    }
    const my = markY;
    ctx.strokeStyle = text; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(0, my); ctx.lineTo(w, my); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = text; ctx.textAlign = 'center'; ctx.font = '700 10px ui-monospace, monospace'; ctx.fillText(Math.round(pr.mark).toLocaleString('en-US'), half + axis / 2, my - 8);
    const sum = (rows, side) => rows.reduce((s, r) => s + r[side], 0);
    return { pLong: sum(a.rows, 0), pShort: sum(a.rows, 1), rLong: sum(b.rows, 0), rShort: sum(b.rows, 1) };
  }

  // ---- 2. what each group opened, per 6 h window ----
  const dayText = (t) => new Date(t).toISOString().slice(0, 10);
  async function opens(mark) {
    const now = Date.now(), days = Array.from({ length: DAYS }, (_, i) => dayText(now - (DAYS - 1 - i) * DAY));
    const [fixed, sides] = await Promise.all([Promise.all(days.map((d) => get(`plus/btc/long-short-fixed/${d}.json`))), Promise.all(days.map((d) => get(`plus/btc/long-short-history/${d}.json`)))]);
    const marks = new Map();
    for (const f of sides) for (const r of (f && f.rows) || []) marks.set(r[0], r[3]);
    const out = [];
    days.forEach((d, i) => {
      const f = fixed[i]; if (!f || !Array.isArray(f.rows) || !f.rows.length) return;
      const start = Date.parse(d + 'T00:00:00Z');
      // Coins held by each group at each snapshot (dollars over that snapshot's mark); the first snapshot of the day is the baseline.
      const pts = f.rows.map((r) => { const m = marks.get(r[0]); return m ? { t: r[0], p: [r[3][2] / m, r[3][3] / m], n: [r[4][2] / m, r[4][3] / m] } : null; }).filter(Boolean);
      if (pts.length < 2) return;
      let prev = pts[0];
      for (let w = 0; w < 4; w++) {
        const end = start + (w + 1) * WIN, inside = pts.filter((q) => q.t < end && q.t >= start + w * WIN);
        if (!inside.length) continue;
        const last = inside[inside.length - 1];
        out.push({ t: start + w * WIN, partial: end > now, p: [(last.p[0] - prev.p[0]) * mark, (last.p[1] - prev.p[1]) * mark], n: [(last.n[0] - prev.n[0]) * mark, (last.n[1] - prev.n[1]) * mark] });
        prev = last;
      }
    });
    return out;
  }
  function drawOpens(canvas, list, key) {
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
    if (!list.length) return;
    const up = css('--bid', '#26B57A'), dn = css('--ask', '#E05252'), muted = css('--muted', '#8b949e');
    const max = Math.max(1, ...list.map((x) => Math.max(Math.abs(x[key][0]), Math.abs(x[key][1])))), mid = (h - 16) / 2, slot = w / list.length, bw = Math.max(3, slot * 0.32);
    ctx.strokeStyle = muted; ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.font = '10px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    list.forEach((x, i) => {
      const cx = i * slot + slot / 2;
      [[x[key][0], up, cx - bw - 1], [x[key][1], dn, cx + 1]].forEach(([v, c, left]) => {
        const len = (Math.abs(v) / max) * (mid - 4); ctx.fillStyle = c; ctx.globalAlpha = x.partial ? 0.45 : 0.9;
        ctx.fillRect(left, v >= 0 ? mid - len : mid, bw, Math.max(1, len));
      });
      ctx.globalAlpha = 1; ctx.fillStyle = muted;
      const d = new Date(x.t); if (d.getUTCHours() === 0 || i === 0) ctx.fillText(d.toISOString().slice(5, 10), cx, h - 2);
    });
  }

  function verdict(x) {
    if (!x) return '';
    const [l, s] = x.p, more = s > l ? 'more shorts than longs' : 'more longs than shorts';
    return `Last full window (${new Date(x.t).toISOString().slice(11, 16)}–${new Date(x.t + WIN).toISOString().slice(11, 16)} UTC): profitable traders added ${more} (longs ${fmt(l)}, shorts ${fmt(s)}); everyone else longs ${fmt(x.n[0])}, shorts ${fmt(x.n[1])}.`;
  }

  async function load() {
    status.textContent = 'Reading Hyperliquid positioning…';
    const [all, groups, trig, trigGroups] = await Promise.all([get('btc/liquidations.json'), get('plus/btc/liquidations-groups.json'), get('plus/btc/triggers.json'), get('plus/btc/triggers-groups.json')]);
    if (!all || !all.bins) { status.textContent = 'Hyperliquid positioning could not be read just now. It is asked for again in five minutes.'; return; }
    const pr = profiles(all, groups, trig, trigGroups), list = await opens(all.mark);
    if (pr) {
      const t = drawProfiles(body.querySelector('[data-hl-prof]'), pr);
      body.querySelector('[data-hl-prof-sum]').textContent = `Within ±${RANGE * 100}% of the price. Profitable traders: ${fmt(t.pLong)} of longs and ${fmt(t.pShort)} of shorts would be forced out. Everyone else: ${fmt(t.rLong)} of longs, ${fmt(t.rShort)} of shorts.`;
    }
    const full = list.filter((x) => !x.partial);
    drawOpens(body.querySelector('[data-hl-open-p]'), list, 'p'); drawOpens(body.querySelector('[data-hl-open-n]'), list, 'n');
    body.querySelector('[data-hl-open-sum]').textContent = verdict(full[full.length - 1]);
    const at = all.snapshot && all.snapshot.createdAt;
    status.textContent = at ? `BTC on Hyperliquid · snapshot ${new Date(at).toISOString().slice(11, 16)} UTC · ${all.positions.toLocaleString('en-US')} positions` : '';
    loaded = true;
  }
  function show() {
    toggle.setAttribute('aria-pressed', String(on)); toggle.textContent = on ? 'Layer on' : 'Layer off'; body.hidden = !on;
    clearInterval(timer);
    if (on) { if (!loaded) load(); timer = setInterval(load, 5 * 60_000); } else status.textContent = 'The Hyperliquid open data layer is off.';
  }
  toggle.onclick = () => { on = !on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ } show(); };
  addEventListener('resize', () => { if (on && loaded) { clearTimeout(show.r); show.r = setTimeout(load, 300); } });
  show();
})();
