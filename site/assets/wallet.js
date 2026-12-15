/* Ryuu Capital (2026-12-15, owner): /wallet?a=0x…: one Hyperliquid wallet, opened from a wallet bubble on the chart (src/app/wallets/).
   Read live from Hyperliquid's public API in the visitor's browser: open positions and account value (clearinghouseState), profit and loss
   by period (portfolio) and the latest fills (userFills). Its profit tier comes from data/cohorts.json (members). Members can make it a
   favourite and give it a label, tags and a colour: the same saved list as the Cohorts page's tracked wallets (/api/me/wallets, up to 10),
   which the chart's bubbles draw in that colour with that tag. Free public data only; describes, never advises. */
(function () {
  'use strict';
  const INFO = 'https://api.hyperliquid.xyz/info';
  const TIER_COLORS = ['#14f195', '#5fdca6', '#9ccfa2', '#cfc98a', '#e8b04a', '#f08a4b', '#f0566a', '#c2264c'];
  const FAV = '#ffd166';
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => { const a = Math.abs(v); const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : a.toFixed(2); return `$${s}`; };
  const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${usd(v)}`;
  const px = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 1 : v >= 1 ? 3 : 6 });
  const cls = (v) => v > 0 ? 'in-up' : v < 0 ? 'in-down' : null;
  const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  const info = (body) => fetch(INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.ok ? r.json() : null).catch(() => null);
  const status = (t) => { $('#wl-status').textContent = t; };

  const addr = String(new URLSearchParams(location.search).get('a') || '').toLowerCase().trim();
  if (!/^0x[0-9a-f]{40}$/.test(addr)) { status('No wallet address given. Open a wallet from a bubble on the chart, or add ?a=0x… to this page\'s address.'); return; }
  $('#wl-addr').textContent = addr;
  document.title = `Wallet ${short(addr)} · Ryuu Capital`;

  let mark = null, member = null, count = 0;

  function head() {
    $('#wl-name').textContent = (mark && (mark.label || (mark.tags || [])[0])) || short(addr);
    const star = $('#wl-star'); star.hidden = member === null;
    const on = !!mark; star.textContent = on ? '★' : '☆'; star.classList.toggle('on', on);
    star.title = member === false ? 'Members can make a wallet a favourite' : on ? 'Favourite: click to remove it' : 'Make this wallet a favourite (up to 10)';
    star.setAttribute('aria-label', star.title);
    star.style.color = on ? (mark.color || FAV) : '';
    const tags = $('#wl-tags'); tags.replaceChildren(...((mark && mark.tags) || []).map((t) => el('span', 'wl-tag', t)));
  }

  async function save(value) {
    const r = await fetch('/api/me/wallets', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: addr, value }) }).catch(() => null);
    if (!r || !r.ok) { const e = r ? await r.json().catch(() => ({})) : {}; status(e.error || 'Could not save. Try again.'); return false; }
    mark = value; status('Saved. The chart\'s wallet bubbles show it the next time that tab is in view.'); head(); mine(); return true;
  }
  async function unfavourite() {
    const r = await fetch(`/api/me/wallets?key=${addr}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
    if (!r || !r.ok) { status('Could not save. Try again.'); return; }
    mark = null; count = Math.max(0, count - 1); status('Removed from your favourites.'); head(); mine();
  }
  $('#wl-star').onclick = () => {
    if (member === false) { location.href = '/join?from=wallet'; return; }
    if (mark) { void unfavourite(); return; }
    if (count >= 10) { status('You have 10 favourite wallets already. Remove one first.'); return; }
    void save({ label: '', tags: [], color: FAV }).then((ok) => { if (ok) count++; });
  };

  function mine() {
    const box = $('#wl-mine-body'); box.replaceChildren();
    if (member === false) { box.append(el('p', 'in-empty', 'Members can make up to 10 wallets favourites, and give each a label, tags and its own colour on the chart.')); const a = el('a', 'btn btn-sm btn-primary', 'Become a member'); a.href = '/join?from=wallet'; box.append(a); return; }
    if (member === null) { box.append(el('p', 'in-empty', 'Checking your membership…')); return; }
    if (!mark) { box.append(el('p', 'in-empty', 'Press ☆ beside the wallet\'s name to make it a favourite; then you can label it, tag it and pick its colour.')); return; }
    const form = el('form', 'wl-form');
    const field = (label, input) => { const l = el('label', null, label); l.append(input); return l; };
    const name = el('input'); name.type = 'text'; name.maxLength = 40; name.value = mark.label || ''; name.placeholder = 'e.g. Patient BTC whale';
    const tags = el('input'); tags.type = 'text'; tags.maxLength = 120; tags.value = (mark.tags || []).join(', '); tags.placeholder = 'Comma separated, e.g. swing, BTC';
    const color = el('input'); color.type = 'color'; color.value = /^#[0-9a-f]{6}$/i.test(mark.color || '') ? mark.color : FAV;
    const go = el('button', 'btn btn-sm btn-primary', 'Save'); go.type = 'submit';
    form.append(field('Label', name), field('Tags', tags), field('Colour on the chart', color), go);
    form.onsubmit = (e) => {
      e.preventDefault();
      const list = tags.value.split(',').map((t) => t.trim().slice(0, 24)).filter(Boolean).slice(0, 6);
      void save({ label: name.value.trim().slice(0, 40), tags: list, color: color.value });
    };
    box.append(form);
  }

  async function marks() {
    const r = await fetch('/api/me/wallets', { credentials: 'same-origin' }).catch(() => null);
    member = !!(r && r.ok);
    if (member) {
      const j = await r.json().catch(() => ({ items: [] }));
      if (j.readOnly) member = false;
      count = (j.items || []).length;
      const it = (j.items || []).find((x) => x.key === addr);
      mark = it ? { label: '', tags: [], ...(it.value || {}) } : null;
    }
    head(); mine();
  }

  async function tier() {
    const d = await fetch('/data/cohorts.json', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (!d) return;
    const i = d.wallets.indexOf(addr.slice(2)); if (i < 0) return;
    const profit = d.groups.filter((g) => g.kind === 'profit');
    const k = profit.findIndex((g) => g.pos.includes(i) || g.flow.includes(i));
    const size = d.groups.find((g) => g.kind === 'size' && (g.pos.includes(i) || g.flow.includes(i)));
    const b = $('#wl-tier');
    if (k < 0 && !size) return;
    b.hidden = false; b.replaceChildren();
    if (k >= 0) { b.style.color = TIER_COLORS[k]; b.append(el('span', null, profit[k].name)); b.title = profit[k].rule; }
    if (size) b.append(el('span', null, `${k >= 0 ? '· ' : ''}${size.name}`));
  }

  function spark(history) {
    const svg = $('#wl-spark'), pts = (history || []).map(([t, v]) => [Number(t), Number(v)]).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
    svg.replaceChildren();
    if (pts.length < 2) return;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0], lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1])), span = hi - lo || 1;
    const d = pts.map(([t, v], i) => `${i ? 'L' : 'M'}${((t - t0) / (t1 - t0 || 1) * 600).toFixed(1)},${(84 - (v - lo) / span * 78).toFixed(1)}`).join(' ');
    const up = pts[pts.length - 1][1] >= pts[0][1];
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', up ? 'var(--bid, #14f195)' : 'var(--ask, #ff4d5e)'); path.setAttribute('stroke-width', '1.6'); path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
  }

  async function load() {
    const [state, portfolio, fills] = await Promise.all([info({ type: 'clearinghouseState', user: addr }), info({ type: 'portfolio', user: addr }), info({ type: 'userFills', user: addr })]);
    if (!state) { status('Hyperliquid did not answer. Try again in a minute.'); return; }
    const acct = Number(state.marginSummary?.accountValue) || 0, ntl = Number(state.marginSummary?.totalNtlPos) || 0;
    const list = (state.assetPositions || []).map((p) => p.position).filter((p) => Number(p.szi));
    const upnl = list.reduce((t, p) => t + (Number(p.unrealizedPnl) || 0), 0);
    const period = (k) => { const e = (portfolio || []).find((x) => x[0] === k); const h = e && e[1] && e[1].pnlHistory; return h && h.length ? Number(h[h.length - 1][1]) : null; };
    const tile = (k, v, c, sub) => { const t = el('div', 'in-tile'); t.append(el('span', null, k), el('b', c || null, v)); if (sub) t.append(el('small', null, sub)); return t; };
    const pnl = (k, label) => { const v = period(k); return tile(label, v == null ? '–' : signed(v), v == null ? null : cls(v)); };
    $('#wl-tiles').replaceChildren(
      tile('Account value', usd(acct)), tile('Open positions', usd(ntl), null, `${list.length} ${list.length === 1 ? 'coin' : 'coins'}`),
      tile('Unrealised PnL', signed(upnl), cls(upnl)), pnl('day', 'PnL · 24 h'), pnl('week', 'PnL · 7 days'), pnl('month', 'PnL · 30 days'), pnl('allTime', 'PnL · all time'));
    const month = (portfolio || []).find((x) => x[0] === 'month');
    spark(month && month[1] && month[1].accountValueHistory);

    const pos = $('#wl-pos'); pos.replaceChildren();
    const hr = el('tr'); for (const h of ['Coin', 'Side', 'Size', 'Value', 'Entry', 'Unrealised', 'ROE', 'Liquidation', 'Leverage']) hr.append(el('th', null, h)); pos.append(hr);
    if (!list.length) { const r = el('tr'), td = el('td', 'in-empty', 'No open positions.'); td.colSpan = 9; r.append(td); pos.append(r); }
    for (const p of list.sort((a, b) => Math.abs(Number(b.positionValue)) - Math.abs(Number(a.positionValue)))) {
      const s = Number(p.szi), u = Number(p.unrealizedPnl) || 0, roe = Number(p.returnOnEquity) * 100;
      const r = el('tr');
      r.append(el('td', null, p.coin), el('td', s > 0 ? 'in-up' : 'in-down', s > 0 ? 'Long' : 'Short'), el('td', null, Math.abs(s).toLocaleString('en-US', { maximumFractionDigits: 4 })),
        el('td', null, usd(Math.abs(Number(p.positionValue) || 0))), el('td', null, px(Number(p.entryPx))), el('td', cls(u), signed(u)),
        el('td', cls(roe), Number.isFinite(roe) ? `${roe > 0 ? '+' : ''}${roe.toFixed(1)}%` : '–'), el('td', null, p.liquidationPx ? px(Number(p.liquidationPx)) : '–'),
        el('td', null, p.leverage ? `${p.leverage.value}× ${p.leverage.type === 'isolated' ? 'isolated' : 'cross'}` : '–'));
      pos.append(r);
    }

    const ft = $('#wl-fills'); ft.replaceChildren();
    const fh = el('tr'); for (const h of ['Time (UTC)', 'Coin', 'Action', 'Price', 'Size', 'Value', 'Closed PnL']) fh.append(el('th', null, h)); ft.append(fh);
    const recent = (fills || []).slice(0, 25);
    if (!recent.length) { const r = el('tr'), td = el('td', 'in-empty', 'No recent trades.'); td.colSpan = 7; r.append(td); ft.append(r); }
    for (const f of recent) {
      const c = Number(f.closedPnl) || 0, buy = f.side === 'B', when = new Date(Number(f.time)).toISOString().slice(5, 16).replace('T', ' ');
      const r = el('tr');
      r.append(el('td', null, when), el('td', null, f.coin), el('td', buy ? 'in-up' : 'in-down', f.dir || (buy ? 'Buy' : 'Sell')), el('td', null, px(Number(f.px))),
        el('td', null, Number(f.sz).toLocaleString('en-US', { maximumFractionDigits: 4 })), el('td', null, usd(Number(f.px) * Number(f.sz))), el('td', c ? cls(c) : null, c ? signed(c) : '–'));
      ft.append(r);
    }
    status(`Updated ${new Date().toLocaleTimeString()} · read again every minute while this page is open.`);
  }

  head(); mine();
  void marks(); void tier(); void load();
  setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
})();
