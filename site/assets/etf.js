/* Ryuu Capital (2026-12-07): /etf: daily US spot ETF net flows from /api/etf (pasted by the owner from Farside Investors, credited on the page). */
(function () {
  'use strict';
  const NAMES = { btc: 'Bitcoin', eth: 'Ether', sol: 'Solana' };
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const fmt = (v) => v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 1 })}m`;
  const cls = (v) => v > 0 ? 'in-up' : v < 0 ? 'in-down' : '';
  const sum = (rows) => rows.reduce((s, r) => s + (r.total || 0), 0);
  const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  let asset = 'btc';

  function tile(label, value, sub) {
    const t = el('div', 'in-tile'); t.append(el('small', null, label));
    const b = el('b', cls(value), fmt(value)); t.append(b); if (sub) t.append(el('span', null, sub)); return t;
  }

  function chart(rows) {
    const svg = $('#etf-chart'), NS = 'http://www.w3.org/2000/svg';
    svg.replaceChildren();
    const W = svg.clientWidth || 800, H = 240, padL = 48, padB = 22, padT = 10, n = rows.length;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const run = []; rows.reduce((s, r, i) => (run[i] = s + (r.total || 0)), 0);
    const vals = rows.map((r) => r.total || 0), max = Math.max(1, ...vals.map(Math.abs)), rmax = Math.max(1, ...run.map(Math.abs));
    const y0 = padT + (H - padT - padB) / 2, half = (H - padT - padB) / 2, bw = (W - padL) / Math.max(n, 1);
    const mk = (tag, a) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e; };
    mk('line', { x1: padL, x2: W, y1: y0, y2: y0, stroke: 'var(--line)' });
    [[max, y0 - half], [-max, y0 + half]].forEach(([v, y]) => { const t = mk('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end' }); t.textContent = `${Math.round(v)}`; });
    rows.forEach((r, i) => {
      const v = r.total || 0, h = Math.abs(v) / max * half;
      const bwid = Math.max(1, Math.min(26, bw * 0.7)), rect = mk('rect', { x: padL + i * bw + (bw - bwid) / 2, width: bwid, y: v >= 0 ? y0 - h : y0, height: Math.max(0.5, h), fill: v >= 0 ? 'var(--up)' : 'var(--down)', opacity: 0.85 });
      const tt = document.createElementNS(NS, 'title'); tt.textContent = `${day(r.d)}: ${fmt(r.total)}`; rect.append(tt);
      if (i % Math.ceil(n / 8) === 0) { const t = mk('text', { x: padL + i * bw + bw / 2, y: H - 6, 'text-anchor': 'middle' }); t.textContent = day(r.d); }
    });
    const pts = run.map((v, i) => `${padL + i * bw + bw / 2},${y0 - v / rmax * half}`).join(' ');
    mk('polyline', { points: pts, fill: 'none', stroke: 'var(--gold)', 'stroke-width': 1.5 });
  }

  function funds(rows) {
    const table = $('#etf-funds'); table.replaceChildren();
    const last = rows[rows.length - 1], recent = rows.slice(-20);
    $('#etf-fund-h').textContent = `By fund · ${day(last.d)} and the last ${recent.length} days`;
    const names = Object.keys(last.funds);
    const tot = Object.fromEntries(names.map((k) => [k, recent.reduce((s, r) => s + (r.funds[k] || 0), 0)]));
    names.sort((a, b) => Math.abs(tot[b]) - Math.abs(tot[a]));
    const head = el('tr'); ['Fund', day(last.d), `${recent.length} days`].forEach((h) => head.append(el('th', null, h))); table.append(head);
    names.forEach((k) => { const tr = el('tr'); tr.append(el('td', null, k), el('td', cls(last.funds[k]), fmt(last.funds[k])), el('td', cls(tot[k]), fmt(tot[k]))); table.append(tr); });
  }

  async function load() {
    const r = await fetch(`/api/etf?asset=${asset}&days=60`).then((x) => x.ok ? x.json() : null).catch(() => null);
    const tabs = $('#etf-tabs'), tiles = $('#etf-tiles'), have = new Set((r?.have || []).map((h) => h.asset));
    tabs.replaceChildren(...Object.keys(NAMES).map((a) => {
      const b = el('button', null, a.toUpperCase()); b.type = 'button'; b.setAttribute('aria-pressed', String(a === asset)); b.disabled = !have.has(a) && a !== asset;
      b.title = have.has(a) ? NAMES[a] : `${NAMES[a]}: no data yet`; b.onclick = () => { asset = a; load(); }; return b;
    }));
    const rows = (r?.rows || []).filter((x) => x.total != null);
    if (!rows.length) {
      tiles.replaceChildren(); $('#etf-chart').replaceChildren(); $('#etf-funds').replaceChildren();
      tiles.append(el('p', 'in-empty', 'No flows published here yet. Check back after the next US close.')); return;
    }
    const last = rows[rows.length - 1];
    tiles.replaceChildren(tile(`Latest · ${day(last.d)}`, last.total, NAMES[asset]), tile('Last 5 days', sum(rows.slice(-5))),
      tile('Last 20 days', sum(rows.slice(-20))), tile(`${rows.length} days`, sum(rows), `since ${day(rows[0].d)}`));
    chart(rows); funds(rows);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
  let t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(load, 300); });
})();
