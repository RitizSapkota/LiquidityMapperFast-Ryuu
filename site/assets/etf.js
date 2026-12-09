/* Ryuu Capital (2026-12-07): /etf: US spot ETF net flows from /api/etf (pasted by the owner from Farside Investors, credited on the page).
   Top: the latest completed US session with its exact date, 7-day and 30-day net, and the all-time cumulative. Then a 30-day bar chart and a
   daily table fund by fund (the five biggest funds of the period, the rest as Others), newest first. */
(function () {
  'use strict';
  const NAMES = { btc: 'Bitcoin', eth: 'Ether', sol: 'Solana' };
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const fmt = (v) => v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 1 })}m`;
  const big = (v) => v == null ? '—' : Math.abs(v) >= 1000 ? `${v > 0 ? '+' : v < 0 ? '−' : ''}$${(Math.abs(v) / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })}bn` : fmt(v);
  const cls = (v) => v > 0 ? 'in-up' : v < 0 ? 'in-down' : '';
  const sum = (rows) => rows.reduce((s, r) => s + (r.total || 0), 0);
  const date = (d, o) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, Object.assign({ timeZone: 'UTC' }, o));
  const short = (d) => date(d, { day: 'numeric', month: 'short' });
  const long = (d) => date(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  let asset = new URLSearchParams(location.search).get('asset') || 'btc';
  if (!NAMES[asset]) asset = 'btc';

  function tile(label, value, sub, fmtr) {
    const t = el('div', 'in-tile'); t.append(el('small', null, label), el('b', cls(value), (fmtr || fmt)(value))); if (sub) t.append(el('span', null, sub)); return t;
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
      const tt = document.createElementNS(NS, 'title'); tt.textContent = `${short(r.d)}: ${fmt(r.total)}`; rect.append(tt);
      if (i % Math.ceil(n / 8) === 0) { const t = mk('text', { x: padL + i * bw + bw / 2, y: H - 6, 'text-anchor': 'middle' }); t.textContent = short(r.d); }
    });
    mk('polyline', { points: run.map((v, i) => `${padL + i * bw + bw / 2},${y0 - v / rmax * half}`).join(' '), fill: 'none', stroke: 'var(--gold)', 'stroke-width': 1.5 });
  }

  /** Daily history, newest first: the period's five biggest funds by flow, then Others and Total. */
  function historyTable(rows) {
    const table = $('#etf-history'); table.replaceChildren();
    const all = [...new Set(rows.flatMap((r) => Object.keys(r.funds)))];
    const weight = Object.fromEntries(all.map((k) => [k, rows.reduce((s, r) => s + Math.abs(r.funds[k] || 0), 0)]));
    const top = all.sort((a, b) => weight[b] - weight[a]).slice(0, 5), rest = all.filter((k) => !top.includes(k));
    const head = el('tr'); ['Date', ...top, ...(rest.length ? ['Others'] : []), 'Total net'].forEach((h) => head.append(el('th', null, h))); table.append(head);
    [...rows].reverse().forEach((r) => {
      const tr = el('tr'); tr.append(el('td', null, date(r.d, { weekday: 'short', day: 'numeric', month: 'short' })));
      top.forEach((k) => tr.append(el('td', cls(r.funds[k]), r.funds[k] == null ? '—' : fmt(r.funds[k]))));
      if (rest.length) { const o = rest.reduce((s, k) => s + (r.funds[k] || 0), 0); tr.append(el('td', cls(o), fmt(o))); }
      const t = el('td', cls(r.total)); t.append(el('b', null, fmt(r.total))); tr.append(t);
      table.append(tr);
    });
  }

  /** Visitors (directive 10 / 2.1): the last 3 days of totals, then a blurred placeholder (no figures in it) under a call to join. */
  function lockCard(n) {
    const card = $('#etf-history').closest('.in-card');
    card.querySelector('.in-lock')?.remove();
    const lock = el('div', 'in-lock'), ghost = el('div', 'in-lock-ghost'); ghost.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 6; i++) { const row = el('div'); for (let k = 0; k < 7; k++) row.append(el('span', null, k ? '$000.0m' : 'Mon 00 Xxx')); ghost.append(row); }
    const cta = el('div', 'in-lock-cta');
    const go = el('a', 'btn btn-primary btn-sm', 'Become a Member'); go.href = '/join';
    const sign = el('a', 'btn btn-ghost btn-sm', 'Sign In'); sign.href = '/members';
    const btns = el('div', 'in-lock-btns'); btns.append(go, sign);
    cta.append(el('h3', null, 'Unlock Full Institutional ETF Flows'), el('p', null, `You are seeing the last ${n} trading days. Members get the 30-day daily history, fund by fund (IBIT, FBTC, BITB, ARKB, GBTC and the rest), and the 60-day archive.`), btns);
    lock.append(ghost, cta); card.insertBefore(lock, card.querySelector('.in-credit'));
  }

  async function load() {
    const r = await fetch(`/api/etf?asset=${asset}&days=60`).then((x) => x.ok ? x.json() : null).catch(() => null);
    const tabs = $('#etf-tabs'), tiles = $('#etf-tiles'), have = new Set((r?.have || []).map((h) => h.asset));
    tabs.replaceChildren(...Object.keys(NAMES).map((a) => {
      const b = el('button', null, a.toUpperCase()); b.type = 'button'; b.setAttribute('aria-pressed', String(a === asset)); // Directive 22 §5.2: every tab can be opened (an asset with no session yet says so in place).
      b.classList.toggle('etf-nodata', !have.has(a));
      b.title = have.has(a) ? NAMES[a] : `${NAMES[a]}: no sessions published yet`; b.onclick = () => { asset = a; window.history.replaceState(null, '', `?asset=${a}`); load(); }; return b;
    }));
    const rows = (r?.rows || []).filter((x) => x.total != null);
    const session = $('#etf-session');
    if (!rows.length) {
      tiles.replaceChildren(); $('#etf-chart').replaceChildren(); $('#etf-history').replaceChildren(); session.textContent = '';
      tiles.append(el('p', 'in-empty', `No ${NAMES[asset]} ETF sessions published here yet. They appear here as soon as they are added.`)); return;
    }
    const last = rows[rows.length - 1], recent = rows.slice(-30);
    session.textContent = `Latest completed US session: ${long(last.d)}. Flows publish after the US close (4pm New York); on weekends and holidays this stays on the last trading day.`;
    // Directive 22 §5.2: a page more than one trading day behind says so (the owner adds the newer sessions in Back office > Site).
    const behind = Math.floor((Date.now() - Date.parse(last.d + 'T21:00:00Z')) / 86400000), wkday = new Date().getUTCDay();
    if (behind > (wkday === 1 ? 3 : wkday === 0 ? 2 : 1)) session.textContent += ` Newer sessions are on the way; this page shows ${long(last.d)} until they are added.`;
    const cum = r.cumulative, sm = r.summary || {};
    tiles.replaceChildren(
      tile(`Latest session · ${date(last.d, { weekday: 'short', day: 'numeric', month: 'short' })}`, last.total, NAMES[asset]),
      tile('7-day net', sm.d7 ?? sum(rows.slice(-7)), 'last 7 trading days'),
      tile('30-day net', sm.d30 ?? sum(rows.slice(-30)), `${sm.n30 ?? Math.min(30, rows.length)} trading days`, big),
      tile('Cumulative', cum ? cum.total : null, cum ? (cum.since === 'launch' ? 'since the ETFs launched' : `since ${short(cum.since)}`) : '', big));
    $('#etf-chart-h').textContent = `Daily net flow · last ${recent.length} trading days${r.locked ? ' (free preview)' : ''}`;
    chart(recent); historyTable(recent);
    const src = [...document.querySelectorAll('.in-credit a')].find((a) => /farside|sosovalue/i.test(a.href));   // the source line follows the API
    if (src && r.credit) { src.textContent = r.credit.name; src.href = r.credit.url; }
    const note = $('#etf-history').closest('.in-card').querySelector('.in-credit');
    if (r.locked) { lockCard(r.preview || rows.length); note.textContent = 'Newest first. Total net flow per day, US$ millions; − is money out.'; }
    else { $('#etf-history').closest('.in-card').querySelector('.in-lock')?.remove(); note.textContent = 'Newest first. The five biggest funds of the period by flow; Others is the rest. US$ millions; − is money out.'; }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
  let t = 0, w = innerWidth; addEventListener('resize', () => { if (innerWidth === w) return; w = innerWidth; clearTimeout(t); t = setTimeout(load, 300); });
})();
