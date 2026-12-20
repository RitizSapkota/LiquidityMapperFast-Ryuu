// Ryuu Capital (2026-12-20): the back office's Algo tab (/office#algo): the Algo desk's paper bots, the tests it runs and their results.
// Reads /api/office/algo (owner only), which holds the latest report from F:\Ryuu Capital\quant-bot\qb\algo_report.py (every 60 s).
// Display only: nothing here sends anything to the bots or places orders. Everything is set as text, never as HTML.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return n; };
  const pane = $('[data-pane="algo"]'); if (!pane) return;
  const S = { data: null, timer: 0, heat: 'oos', eq: 'live' };
  const pct = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(+v) ? '–' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(d)}%`);
  const usd = (v) => (Number.isFinite(+v) ? `$${(+v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '–');
  const ago = (t) => { if (!t) return '–'; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
  const stamp = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
  const css = (n, f) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || f;
  const toast = (text, bad) => { const t = $('#toast'); if (!t) return; t.textContent = text; t.className = 'bo-toast' + (bad ? ' err' : ''); t.hidden = false; setTimeout(() => { t.hidden = true; }, 4000); };

  // ---- canvas line chart: sets [{ points: [[t, v]], color, fill? }], opts { fmt, base }
  function line(cv, sets, opts = {}) {
    const dpr = devicePixelRatio || 1, W = cv.clientWidth || 600, H = cv.clientHeight || 230;
    cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const all = sets.flatMap((s) => s.points).filter((p) => Number.isFinite(p[1]));
    const muted = css('--muted', '#8f99ad'), grid = css('--line', '#1c2230');
    if (all.length < 2) { g.fillStyle = muted; g.font = '12px JetBrains Mono, monospace'; g.fillText('Not enough points yet.', 12, 24); return; }
    let t0 = Math.min(...all.map((p) => p[0])), t1 = Math.max(...all.map((p) => p[0])), lo = Math.min(...all.map((p) => p[1])), hi = Math.max(...all.map((p) => p[1]));
    if (opts.base !== undefined) { lo = Math.min(lo, opts.base); hi = Math.max(hi, opts.base); }
    const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 1; lo -= pad; hi += pad; if (t1 === t0) t1 = t0 + 1;
    const L = 64, R = 10, T = 8, B = 22, x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R), y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
    g.font = '10.5px JetBrains Mono, monospace'; g.fillStyle = muted; g.strokeStyle = grid; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, yy = y(v); g.beginPath(); g.moveTo(L, yy); g.lineTo(W - R, yy); g.stroke(); g.fillText((opts.fmt || String)(v), 4, yy + 3); }
    for (let i = 0; i <= 3; i++) { const t = t0 + (t1 - t0) * i / 3; g.fillText(new Date(t).toISOString().slice(0, opts.span > 86400000 * 40 ? 7 : 10), Math.min(x(t), W - 80), H - 6); }
    if (opts.base !== undefined) { g.setLineDash([4, 4]); g.strokeStyle = muted; g.beginPath(); g.moveTo(L, y(opts.base)); g.lineTo(W - R, y(opts.base)); g.stroke(); g.setLineDash([]); }
    sets.forEach((s) => {
      const p = s.points.filter((q) => Number.isFinite(q[1])); if (p.length < 2) return;
      if (s.fill) {
        const gr = g.createLinearGradient(0, T, 0, H - B); gr.addColorStop(0, s.color + '55'); gr.addColorStop(1, s.color + '00');
        g.beginPath(); g.moveTo(x(p[0][0]), y(p[0][1])); p.forEach((q) => g.lineTo(x(q[0]), y(q[1]))); g.lineTo(x(p[p.length - 1][0]), H - B); g.lineTo(x(p[0][0]), H - B); g.closePath(); g.fillStyle = gr; g.fill();
      }
      const gap = opts.gap || Infinity;
      g.beginPath(); p.forEach((q, i) => (i && q[0] - p[i - 1][0] <= gap ? g.lineTo(x(q[0]), y(q[1])) : g.moveTo(x(q[0]), y(q[1])))); g.strokeStyle = s.color; g.lineWidth = s.width || 1.6; g.shadowColor = s.color; g.shadowBlur = s.glow ? 8 : 0; g.stroke(); g.shadowBlur = 0;
      const last = p[p.length - 1]; g.fillStyle = s.color; g.beginPath(); g.arc(x(last[0]), y(last[1]), 2.8, 0, 7); g.fill();
    });
  }

  // ---- pieces
  const kpi = (label, value, note, tone, meter) => h('div', { className: `alg-kpi ${tone || ''}` }, h('span', { textContent: label }), h('b', { textContent: value }), meter || null, note ? h('small', { textContent: note }) : null);
  /** A bar from lo to hi with the target band shaded, a zero line and a marker at the value. */
  function meter(v, lo, hi, bandLo, bandHi) {
    const p = (q) => `${Math.max(0, Math.min(100, (q - lo) / (hi - lo) * 100))}%`;
    return h('div', { className: 'alg-meter' }, bandLo !== null ? h('i', { className: 'band', style: `left:${p(bandLo)};width:calc(${p(bandHi)} - ${p(bandLo)})` }) : null,
      h('i', { className: 'zero', style: `left:${p(0)}` }), Number.isFinite(v) ? h('i', { className: 'now', style: `left:${p(v)}` }) : null);
  }

  function paint() {
    const j = S.data || {}, d = j.latest; const live = $('#alg-live');
    if (!d) {
      live.className = 'alg-live warn'; live.replaceChildren(h('i'), 'Waiting for the first report');
      $('#alg-when').textContent = j.setup ? 'The site is ready. Start the report on the research PC (Connect below).' : 'Not set up: see Connect below.';
      $('#alg-body').hidden = true; $('#alg-setup').open = true; return;
    }
    $('#alg-body').hidden = false; $('#alg-setup').open = false;
    const fresh = j.connected !== false && (!j.lastAt || Date.now() - j.lastAt < 180000);
    live.className = `alg-live ${fresh ? 'good' : 'bad'}`; live.replaceChildren(h('i'), fresh ? 'Live · paper' : 'Report stale');
    $('#alg-when').textContent = `Last report ${ago(j.lastAt || d.at)} from the ${d.host || 'research PC'}. Paper trading only: no real orders, no exchange keys.`;

    // processes
    $('#alg-procs').replaceChildren(...(d.bots || []).map((b) => {
      const age = b.beat ? Date.now() - b.beat : null, tone = !b.up ? 'bad' : age !== null && age > 2 * 3600e3 ? 'warn' : 'good';
      return h('div', { className: 'alg-proc' }, h('b', {}, h('i', { className: `alg-dot ${tone}` }), b.name), h('small', { textContent: b.what }),
        h('small', { textContent: `${b.up ? 'Running' : 'STOPPED'} · last write ${ago(b.beat)}` }), b.last ? h('code', { textContent: b.last }) : null);
    }));

    // target meters
    const v = d.v2 || {}, T = d.target || { weekLo: 0.01, weekHi: 0.02, monthLo: 0.05, monthHi: 0.06, dayLimit: -0.015 }, A = (d.brk && d.brk.accounts) || {};
    const tone = (q) => (q > 0 ? 'up' : q < 0 ? 'down' : '');
    const since = v.since ? `since ${new Date(v.since).toISOString().slice(0, 10)}` : '';
    $('#alg-kpis').replaceChildren(
      kpi('Bot v2 equity', usd(v.equity), `${pct(v.total)} ${since}`, tone(v.total)),
      kpi('This week vs 1–2%', pct(v.week), `Target band shaded`, tone(v.week), meter(v.week, -0.03, 0.03, T.weekLo, T.weekHi)),
      kpi('This month vs 5–6%', pct(v.month), 'Target band shaded', tone(v.month), meter(v.month, -0.08, 0.08, T.monthLo, T.monthHi)),
      kpi('Worst day vs −1.5% limit', pct(v.worstday), 'Limit at the left edge', v.worstday <= T.dayLimit ? 'down' : '', meter(v.worstday, T.dayLimit, 0.005, null, null)),
      kpi('Max drawdown', pct(v.maxdd), 'Brakes at −5 / −8 / −12%', v.maxdd < -0.05 ? 'down' : 'gold'),
      kpi('Position', v.pos === null || v.pos === undefined ? '–' : `${v.pos > 0 ? 'LONG' : v.pos < 0 ? 'SHORT' : 'FLAT'} ${Math.abs(v.pos * 100).toFixed(0)}%`, `Carry ${v.carry !== undefined ? (v.carry * 100).toFixed(0) + '%' : '–'} · BTC ${v.price ? v.price.toLocaleString() : '–'} · funding ${v.funding8h !== undefined ? (v.funding8h * 100).toFixed(4) + '%/8h' : '–'}`),
      kpi('Breakouts 0.5% risk', usd(A.r050 && A.r050.eq), `${pct(A.r050 ? A.r050.eq / 10000 - 1 : null)} · ${(d.brk.pos || []).length} open`, tone(A.r050 ? A.r050.eq - 10000 : 0)),
      kpi('Breakouts 1% risk', usd(A.r100 && A.r100.eq), `${pct(A.r100 ? A.r100.eq / 10000 - 1 : null)} · ${(d.brk.trades || []).length} trades`, tone(A.r100 ? A.r100.eq - 10000 : 0)),
    );
    charts();

    // pipeline
    const col = { pass: 'paper', paper: 'paper', shadow: 'walk', weak: 'walk', fail: 'backtest' }, cols = { research: [], backtest: [], walk: [], paper: [], live: [] };
    (d.running || []).forEach((r) => cols.research.push(h('span', { className: 'alg-chip', textContent: `▶ ${r.script} (running)` })));
    (d.tests || []).forEach((t) => cols[col[t.verdict] || 'research'].push(h('span', { className: `alg-chip ${t.verdict}`, title: t.note, textContent: t.name })));
    if (!cols.live.length) cols.live.push(h('span', { className: 'alg-empty', textContent: 'Nothing live. Needs 4 weeks of paper results and your yes.' }));
    const names = { research: 'Research', backtest: 'Backtest · killed', walk: 'Out-of-sample · weak / shadow', paper: 'Paper trading', live: 'Live' };
    $('#alg-pipe').replaceChildren(...Object.keys(cols).map((k) => h('div', { className: 'alg-col' }, h('b', {}, names[k], ' ', h('em', { textContent: `(${cols[k].filter((c) => c.classList.contains('alg-chip')).length})` })), ...cols[k])));

    // running now
    const run = d.running || [];
    $('#alg-run').replaceChildren(...(run.length ? run.map((r) => h('div', { className: 'alg-term' }, h('span', { className: 'dim', textContent: `$ python qb/${r.script}\n` }), (r.log || []).join('\n'))) :
      [h('div', { className: 'alg-term' }, h('span', { className: 'dim', textContent: '$ ' }), 'idle: no test running right now. Paper bots keep trading.')]));

    // research log
    $('#alg-tests tbody').replaceChildren(...(d.tests || []).map((t) => h('tr', {},
      h('td', { className: 't', textContent: t.name }), h('td', { textContent: t.kind }), h('td', {}, h('span', { className: `alg-badge ${t.verdict}`, textContent: { pass: 'passed', paper: 'paper test', weak: 'weak edge', fail: 'failed', shadow: 'shadow' }[t.verdict] || t.verdict })),
      h('td', { className: 'n', textContent: t.note }), h('td', {}, h('code', { textContent: t.file })), h('td', { textContent: t.updated ? stamp(t.updated) : '–' }))));

    heat(); feed();
  }

  function charts() {
    const d = S.data && S.data.latest; if (!d) return;
    const up = css('--up', '#20e3a2'), ui = css('--ui', '#3ad8ff'), gold = css('--gold', '#ffd166'), down = css('--down', '#ff4d6d');
    const hist = (S.data.hist || []).filter((r) => Number.isFinite(r.v2));
    const v2 = hist.length > 2 ? hist.map((r) => [r.at, r.v2]) : (d.v2.curve || []);
    const sets = [{ points: v2, color: up, glow: true, width: 2 }];
    if (hist.length > 2) { sets.push({ points: hist.map((r) => [r.at, r.r050]), color: ui }, { points: hist.map((r) => [r.at, r.r100]), color: gold }); }
    line($('#alg-eq'), sets, { fmt: (q) => `$${Math.round(q).toLocaleString()}`, base: 10000, gap: 6 * 3600e3 });
    $('#alg-eq-key').replaceChildren(...[h('span', { style: `color:${up}`, textContent: '■ v2' }), hist.length > 2 ? h('span', { style: `color:${ui}`, textContent: '■ 0.5%' }) : null, hist.length > 2 ? h('span', { style: `color:${gold}`, textContent: '■ 1%' }) : null].filter(Boolean));
    const bc = (d.backtest && d.backtest.curve) || [];
    if (S.eq === 'dd') line($('#alg-bt'), [{ points: bc.map((r) => [r[0], r[3]]), color: down, fill: true }], { fmt: (q) => `${q.toFixed(1)}%`, base: 0, span: 1e12 });
    else line($('#alg-bt'), [{ points: bc.map((r) => [r[0], r[2]]), color: css('--muted', '#8f99ad'), width: 1 }, { points: bc.map((r) => [r[0], r[1]]), color: up, glow: true }], { fmt: (q) => `$${Math.round(q).toLocaleString()}`, base: 10000, span: 1e12 });
    const sb = (d.backtest && d.backtest.stepb) || [];
    $('#alg-stepb tbody').replaceChildren(...sb.map((r) => h('tr', {}, h('td', { textContent: r.name.replace('Bot v2 + 4h squeeze + 4h CVD, ', 'v2 + breakouts ') }), h('td', { textContent: r.cagr }), h('td', { textContent: r.mdd }), h('td', { textContent: r.avgm }), h('td', { textContent: r.m5 }), h('td', { textContent: r.worst }))));
  }

  /** Indicator scoreboard: one row per indicator, six cells (15m, 1h, 4h × plain / with the 4h trend), coloured by average R. */
  function heat() {
    const d = S.data.latest, rows = d.grid || [], key = S.heat === 'oos' ? 6 : 5;
    const by = {}; rows.forEach((r) => { (by[r[0]] = by[r[0]] || {})[`${r[1]}|${r[2]}`] = r; });
    const best = (o) => Math.max(...Object.values(o).map((r) => (Number.isFinite(r[key]) ? r[key] : -9)));
    const names = Object.keys(by).sort((a, b) => best(by[b]) - best(by[a]));
    const cols = [['15m', 0], ['15m', 1], ['1h', 0], ['1h', 1], ['4h', 0], ['4h', 1]];
    const up = [32, 227, 162], dn = [255, 77, 109];
    const color = (v) => { if (!Number.isFinite(v)) return ''; const a = Math.min(1, Math.abs(v) / 0.25), c = v >= 0 ? up : dn; return `background:rgba(${c[0]},${c[1]},${c[2]},${(0.12 + 0.68 * a).toFixed(2)})`; };
    const box = $('#alg-heat'); box.style.gridTemplateColumns = 'minmax(180px, 1.6fr) repeat(6, minmax(52px, 1fr))';
    const kids = [h('div', { className: 'h' }), ...cols.map(([tf, f]) => h('div', { className: 'h', textContent: `${tf}${f ? ' +trend' : ''}` }))];
    names.forEach((n) => {
      kids.push(h('div', { className: 'r', textContent: n, title: n }));
      cols.forEach(([tf, f]) => {
        const r = by[n][`${tf}|${f}`];
        if (!r || !Number.isFinite(r[key])) { kids.push(h('div', { className: 'c x', textContent: '·', title: 'Fewer than 30 trades' })); return; }
        kids.push(h('div', { className: 'c', style: color(r[key]), textContent: r[key].toFixed(2),
          title: `${n} · ${tf}${f ? ' with 4h trend' : ''}\nIn-sample 2023-24: ${r[5]} R (${r[3]} trades)\nOut-of-sample 2025-26: ${r[6]} R (${r[4]} trades)\nRound ${r[7]}` }));
      });
    });
    box.replaceChildren(...kids);
    const both = rows.filter((r) => r[5] > 0 && r[6] > 0).length;
    $('#alg-heat-note').textContent = `${rows.length} settings tested across ${names.length} indicators. ${both} were positive in both 2023-24 and 2025-26. Average R per trade after 0.10% costs; stop 1.5 ATR, target 3 ATR. Hover a cell for both periods. Not financial advice.`;
  }

  function feed() {
    const d = S.data.latest, items = [];
    (d.ltf.signals || []).forEach((s) => items.push({ t: Date.parse(s.t.replace(' ', 'T') + ':00Z'), s: s.side, c: s.side === 'LONG' ? 'long' : 'short', text: `Order-flow (shadow) @ ${s.price}: ${s.why}` }));
    (d.v2.events || []).forEach((e) => items.push({ t: e.t, s: 'V2', c: 'info', text: e.text }));
    (d.brk.signals || []).forEach((s) => items.push({ t: Date.parse((s.bar_utc || '').replace(' ', 'T') + ':00Z'), s: (s.side || '').toUpperCase(), c: /long/i.test(s.side) ? 'long' : 'short', text: `${s.sleeve} @ ${s.close} ${s.note || ''}` }));
    (d.brk.trades || []).forEach((s) => items.push({ t: Date.parse((s.exit_utc || '').replace(' ', 'T') + ':00Z'), s: 'EXIT', c: 'info', text: `${s.sleeve} ${s.side}: ${s.R_net} R (${s.reason})` }));
    items.sort((a, b) => (b.t || 0) - (a.t || 0));
    $('#alg-feed').replaceChildren(...(items.length ? items.slice(0, 40).map((i) => h('div', {}, h('time', { textContent: Number.isFinite(i.t) ? stamp(i.t) : '–' }), h('span', { className: `s ${i.c}`, textContent: i.s }), h('span', { textContent: i.text }))) : [h('div', { className: 'alg-empty', textContent: 'No signals yet.' })]));
  }

  async function load() {
    const r = await fetch('/api/office/algo', { credentials: 'same-origin' });
    if (r.status === 401) { location.href = '/signin?next=/office'; return; }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `The server answered ${r.status}.`);
    S.data = j; paint();
  }
  function start() {
    load().catch((e) => toast(e.message, true));
    clearInterval(S.timer); S.timer = setInterval(() => { if (!pane.hidden) load().catch(() => {}); }, 30000);
  }
  /** For checking the layout with a saved report (paper/algo_report.json): ryuuAlgoPreview(report). */
  window.ryuuAlgoPreview = (rep) => { S.data = { connected: true, lastAt: rep.at, latest: rep, hist: [] }; paint(); };

  $$('#alg-heat-mode button').forEach((b) => { b.onclick = () => { S.heat = b.dataset.v; $$('#alg-heat-mode button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); if (S.data && S.data.latest) heat(); }; });
  $$('#alg-bt-mode button').forEach((b) => { b.onclick = () => { S.eq = b.dataset.v; $$('#alg-bt-mode button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); charts(); }; });
  function $$(s) { return [...document.querySelectorAll(s)]; }
  setInterval(() => { const c = $('#alg-clock'); if (c && !pane.hidden) c.textContent = `${new Date().toISOString().slice(11, 19)} UTC`; }, 1000);
  addEventListener('resize', () => { if (!pane.hidden) charts(); });
  let started = false;
  const go = () => { if (!started) { started = true; start(); } else if (S.data) charts(); };
  const btn = $('.bo-tabs [data-tab="algo"]'); if (btn) btn.addEventListener('click', () => setTimeout(go, 0));
  addEventListener('hashchange', () => { if (location.hash === '#algo') setTimeout(go, 0); });
  if (location.hash === '#algo') setTimeout(go, 0);
})();
