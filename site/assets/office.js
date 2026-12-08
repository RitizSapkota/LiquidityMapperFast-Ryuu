// Ryuu Capital (2026-12-06): the back office (office.html). Talks to /api/office/* (owner only). Everything shown is built with
// textContent: nothing from the server or from members is ever put in as HTML.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return n; };
  const PRICE = { in: 4, out: 20, cache: 0.2 };   // US$ per million tokens, Claude Opus 5.5
  const cost = (r) => ((r.tin || 0) * PRICE.in + (r.tout || 0) * PRICE.out + (r.tcache || 0) * PRICE.cache) / 1e6;
  const usd = (v, cur = 'USD') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: v < 10 ? 2 : 0 }).format(v);
  const num = (v) => new Intl.NumberFormat().format(v || 0);
  const date = (ms) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

  let toastTimer = 0;
  function toast(text, err) { const t = $('#toast'); t.textContent = text; t.className = 'bo-toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 5000); }

  async function api(path, body) {
    const r = await fetch(`/api/office/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
    if (r.status === 401) { location.href = '/signin?next=/office'; throw new Error('signed out'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `The server answered ${r.status}.`);
    return j;
  }

  // ---- tabs ----
  const loaded = {};
  function show(tab) {
    $$('.bo-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
    history.replaceState(null, '', `#${tab}`);
    if (!loaded[tab]) { loaded[tab] = true; load[tab]().catch((e) => toast(e.message, true)); }
  }
  $$('.bo-tabs button').forEach((b) => { b.onclick = () => show(b.dataset.tab); });
  $$('[data-refresh]').forEach((b) => { b.onclick = () => load[b.dataset.refresh]().then(() => toast('Updated.')).catch((e) => toast(e.message, true)); });

  // ---- dialog ----
  function ask({ title, text, fields = [], ok = 'OK' }) {
    const d = $('#dialog'), box = $('#dialog-fields');
    $('#dialog-title').textContent = title; $('#dialog-text').textContent = text || ''; $('#dialog-ok').textContent = ok;
    box.replaceChildren(...fields.map((f) => h('label', { className: 'bo-label' }, f.label, h('input', { className: 'bo-input', name: f.name, type: f.type || 'text', value: f.value || '', placeholder: f.placeholder || '', required: !!f.required }))));
    d.returnValue = ''; d.showModal();
    return new Promise((resolve) => {
      d.onclose = () => resolve(d.returnValue === 'ok' ? Object.fromEntries(fields.map((f) => [f.name, box.querySelector(`[name="${f.name}"]`).value])) : null);
    });
  }

  const load = {};
  const kpi = (label, value, note, tone, change) => h('div', { className: `bo-kpi ${tone || ''}` }, h('span', { textContent: label }), h('b', { textContent: value }, change || null), note ? h('small', { textContent: note }) : null);
  /** "▲ 12%" against an earlier figure (nothing when there is no earlier figure). */
  const delta = (now, before, what) => {
    if (before === undefined || before === null || now === undefined) return null;
    if (!before && now) return h('em', { className: 'bo-delta up', title: what, textContent: ' ▲ new' });
    const d = before ? (now - before) / before * 100 : 0;
    return h('em', { className: `bo-delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`, title: what, textContent: d === 0 ? ' ±0%' : ` ${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}%` });
  };

  // ---- overview ----
  load.overview = async () => {
    const o = await api('overview');
    const m = o.members || {}, a = o.accounts || {}, t = o.astraeusToday || {};
    const tiles = [];
    if (m.error) tiles.push(kpi('Stripe', 'Error', m.error, 'bad'));
    else if (o.setup.stripe) {
      tiles.push(kpi('Active members', num(m.active), m.trialing ? `${m.trialing} on trial` : 'paying', 'good', delta(m.active, m.activeMonthAgo, 'vs 30 days ago')));
      tiles.push(kpi('Monthly revenue', usd(m.mrr || 0, m.currency), 'recurring, before fees', '', delta(m.mrr, m.mrrMonthAgo, 'vs 30 days ago')));
      tiles.push(kpi('Annual run rate', usd((m.mrr || 0) * 12, m.currency), 'monthly revenue × 12'));
      tiles.push(kpi('Signups 7 days', num(m.signups7), `${num(m.signups30)} in 30 days`, '', delta(m.signups7, m.signupsPrev7, 'vs the 7 before')));
      tiles.push(kpi('Signups 30 days', num(m.signups30), `${num(m.signupsPrev30)} the 30 before`, '', delta(m.signups30, m.signupsPrev30, 'vs the 30 before')));
      tiles.push(kpi('Churn 30 days', `${m.churn30 || 0}%`, `${num(m.ended30)} ended · ${num(m.cancelling)} cancelling`, m.churn30 > 8 ? 'bad' : m.churn30 > 4 ? 'warn' : ''));
      tiles.push(kpi('Failed payments', num(m.pastDue), 'past due: Stripe is retrying', m.pastDue ? 'bad' : ''));
      tiles.push(kpi('Avg. lifetime value', usd(m.ltv || 0, m.currency), 'months held × price, so far'));
    }
    api('engagement').then((e) => {
      const at = $('#kpis .bo-kpi');
      const live = [kpi('Active now', num(e.activeNow.people), `${num(e.activeNow.members)} members · last 15 min`, e.activeNow.people ? 'good' : ''), kpi('Active today', num(e.dauToday), `${num(e.membersToday)} members`, '', delta(e.dauToday, e.dauYesterday, 'vs yesterday'))];
      if (o.setup.stripe && !m.error && e.visitors30) live.push(kpi('Conversion 30 days', `${((m.signups30 || 0) / e.visitors30 * 100).toFixed(1)}%`, `${num(m.signups30)} joined of ${num(e.visitors30)} visitors`));
      if (at) at.before(...live); else $('#kpis').append(...live);
    }).catch(() => {});
    if (o.setup.database && !a.error) {
      tiles.push(kpi('Accounts', num(a.n), `${num(a.pw)} with a password`));
      tiles.push(kpi('Free access', num(a.granted), `${num(a.paused)} paused`));
      tiles.push(kpi('Astraeus today', num(t.q), `${num(t.people)} people · ~${usd(cost(t))}`));
    }
    tiles.push(kpi('News wire', o.news?.health || 'DOWN', o.news?.items ? `${o.news.items} headlines` : '', o.news?.health === 'LIVE' ? 'good' : o.news?.health === 'DEGRADED' ? 'warn' : 'bad'));
    tiles.push(kpi('Astraeus', o.settings.astraeus === 'on' && o.setup.astraeusKey ? 'Live' : 'Soon', o.setup.astraeusKey ? 'key set' : 'no key yet', o.settings.astraeus === 'on' && o.setup.astraeusKey ? 'good' : 'warn'));
    const paid = o.settings.terminal_paywall !== 'off';
    tiles.push(kpi('Terminal', paid ? 'Member Only' : 'Public', 'who can open it'));
    if (!$('#access-form')?.classList.contains('dirty')) showAccess(paid ? 'on' : 'off');
    tiles.push(kpi('Alerts', o.settings.alerts_access === 'everyone' ? 'Everyone' : 'Members', 'Astraeus Alerts'));
    $('#kpis').replaceChildren(...tiles);

    const s = o.setup, items = [
      [s.ownerPassword, 'Owner password', 'OWNER_PASSCODE secret (12+ characters)'],
      [s.stripe, 'Stripe', 'STRIPE_SECRET_KEY secret'],
      [s.webhook, 'Stripe webhook', 'STRIPE_WEBHOOK_SECRET secret'],
      [s.database, 'Database', 'D1 database bound as RYUU_DB: passwords, free access, settings, Astraeus usage'],
      [s.email, 'Email', 'RESEND_API_KEY secret: sign-in links and welcome emails'],
      [s.astraeusKey, 'Astraeus', 'ANTHROPIC_API_KEY secret'],
    ];
    // Directive 12 §0.2: which address invites come FROM, and a warning when Resend cannot send from it to other people.
    const from = s.emailFrom || 'Ryuu Capital <noreply@ryuucapital.xyz> (default)', addr = (from.match(/<([^>]+)>/) || [, from])[1].trim().toLowerCase();
    const fromWarn = /@(gmail|googlemail|yahoo|outlook|hotmail|icloud)\.com$/.test(addr) ? `${addr} is a free mailbox: Resend cannot send from it. Verify a custom domain in Resend and use an address on it.` : '';
    items.push([!fromWarn, 'Sender (FROM)', `${from}${fromWarn ? ' · ' + fromWarn : ' · invites go out from this address'}`]);
    $('#setup').replaceChildren(...items.map(([ok, name, what]) => h('li', { className: ok ? 'ok' : '' }, h('span', {}, h('b', { textContent: name }), ' ', h('small', { textContent: what })))));
    $('#setup-help').textContent = items.every((i) => i[0]) ? 'Everything is connected.' : 'Add the missing ones in Cloudflare → Workers & Pages → ryuu-capital → Settings (Variables and Secrets; Bindings for the database), then publish again.';

    health(o);
    atRisk();
    const n = o.news || {};
    $('#news').replaceChildren(h('p', { className: 'bo-fine', textContent: `${n.health || 'DOWN'}${n.updatedAt ? ` · updated ${when(Date.parse(n.updatedAt))}` : ''}` }),
      h('ul', { className: 'bo-news' }, ...(n.sources || []).map((src) => h('li', {}, h('span', { textContent: src.name }), h('span', { className: `bo-pill ${src.ok ? 'good' : 'bad'}`, textContent: src.ok ? `${src.count} items` : 'down' })))));
  };

  // ---- at-risk members: paying, but not seen for 7+ days (or never) ----
  async function atRisk() {
    const box = $('#at-risk'); if (!box) return;
    try {
      const { members: list } = await api('members');
      const cut = Date.now() - 7 * 86400_000, paying = (r) => ['active', 'past_due'].includes(r.status);
      const risky = list.filter((r) => paying(r) && !(r.lastSeen > cut)).sort((a, b) => (a.lastSeen || 0) - (b.lastSeen || 0));
      $('#at-risk-n').textContent = risky.length ? `${risky.length} of ${list.filter(paying).length} paying` : '';
      box.replaceChildren(...(risky.length ? risky.slice(0, 25).map((r) => h('li', {}, h('span', {}, h('b', { textContent: r.email }), ' ', h('small', { textContent: r.cancelling ? 'cancelling' : r.status === 'past_due' ? 'payment failing' : `renews ${r.renews ? when(r.renews * 1000) : '?'}` })),
        h('span', { className: `bo-pill ${r.lastSeen ? 'warn' : 'bad'}`, textContent: r.lastSeen ? `seen ${when(r.lastSeen)}` : 'never seen' })))
        : [h('li', {}, h('span', { textContent: 'No paying member has been away for 7 days.' }), h('span', { className: 'bo-pill good', textContent: 'all active' }))]));
    } catch (e) { box.replaceChildren(h('li', {}, h('span', { textContent: e.message }))); }
  }

  // ---- system health: the exchange feeds, checked from this browser ----
  const FEEDS = [
    ['Binance perps', 'https://fapi.binance.com/fapi/v1/ping'], ['Binance spot', 'https://api.binance.com/api/v3/ping'],
    ['Bybit perps', 'https://api.bybit.com/v5/market/time'], ['Bybit spot', 'https://api.bybit.com/v5/market/time?spot'],
    ['OKX perps', 'https://www.okx.com/api/v5/public/time'], ['OKX spot', 'https://www.okx.com/api/v5/public/time?spot'],
    ['Bitget perps', 'https://api.bitget.com/api/v2/public/time'], ['Bitget spot', 'https://api.bitget.com/api/v2/public/time?spot'],
    ['Hyperliquid', 'https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"meta"}' }],
    ['Deribit', 'https://www.deribit.com/api/v2/public/get_time'], ['Coinbase', 'https://api.exchange.coinbase.com/time'],
  ];
  let lastOverview = null;
  function health(o) {
    lastOverview = o || lastOverview;
    const ul = $('#health'), row = (name, state, note) => h('li', {}, h('span', { textContent: name }), h('span', { className: `bo-pill ${state}`, textContent: note }));
    const site = [row('News wire (/api/news)', lastOverview?.news?.health === 'LIVE' ? 'good' : lastOverview?.news?.health === 'DEGRADED' ? 'warn' : 'bad', lastOverview?.news?.health || 'DOWN'),
      row('Database (RYUU_DB)', lastOverview?.setup?.database ? 'good' : 'bad', lastOverview?.setup?.database ? 'connected' : 'not bound')];
    const cells = FEEDS.map(([name]) => row(name, '', 'checking…'));
    ul.replaceChildren(...cells, ...site);
    FEEDS.forEach(([, url, init], i) => {
      const t0 = performance.now(), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
      fetch(url, Object.assign({ cache: 'no-store', signal: ctl.signal }, init || {})).then((r) => {
        const ms = Math.round(performance.now() - t0);
        cells[i].lastChild.className = `bo-pill ${r.ok ? (ms > 1500 ? 'warn' : 'good') : 'bad'}`; cells[i].lastChild.textContent = r.ok ? `${ms} ms` : `HTTP ${r.status}`;
      }).catch(() => { cells[i].lastChild.className = 'bo-pill bad'; cells[i].lastChild.textContent = 'unreachable'; }).finally(() => clearTimeout(timer));
    });
  }
  $('#health-run').onclick = () => health();

  // ---- engagement ----
  load.engagement = async () => {
    const e = await api('engagement');
    $('#eng-kpis').replaceChildren(
      kpi('Active now', num(e.activeNow.people), `${num(e.activeNow.members)} members · last 15 min`, e.activeNow.people ? 'good' : ''),
      kpi('Active today', num(e.dauToday), `${num(e.membersToday)} members`, '', delta(e.dauToday, e.dauYesterday, 'vs yesterday')),
      kpi('Active yesterday', num(e.dauYesterday), 'people'),
      kpi('Average per day', num(Math.round(e.days.reduce((a, d) => a + d.people, 0) / Math.max(1, e.days.length))), 'last 30 days'));
    const days = [];
    for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10); days.push(e.days.find((x) => x.day === d) || { day: d, people: 0, members: 0 }); }
    const max = Math.max(1, ...days.map((d) => d.people));
    $('#eng-dau').replaceChildren(...days.map((d) => { const b = h('div', { style: `height:${Math.max(1, d.people / max * 100)}%`, title: `${d.day}: ${d.people} people, ${d.members} members` }, h('i', { style: `height:${d.people ? d.members / d.people * 100 : 0}%` })); b.dataset.d = d.day.slice(8); b.dataset.q = d.people ? String(d.people) : ''; return b; }));
    const rank = (sel, rows, empty) => { const top = Math.max(1, ...rows.map((r) => r.n)); $(sel).replaceChildren(...(rows.length ? rows.map((r) => h('li', {}, h('span', { textContent: r.key ?? r.device ?? 'unknown' }), h('i', { style: `width:${r.n / top * 100}%` }), h('b', { textContent: num(r.n) }))) : [h('li', { className: 'bo-empty', textContent: empty })])); };
    rank('#eng-coins', e.coins, 'No terminal visits yet.');
    rank('#eng-panels', e.panels.map((p) => ({ ...p, key: PANEL_NAMES[p.key] || p.key })), 'No terminal visits yet.');
    rank('#eng-pages', e.pages, 'No visits yet.');
    rank('#eng-devices', e.devices.map((d) => ({ key: d.device || 'unknown', n: d.n })), '');
    const by = {}; e.lessons.forEach((l) => { (by[l.key] ??= { opened: 0, done: 0 })[l.kind === 'done' ? 'done' : 'opened'] += l.n; });
    const order = ['market', 'perps', 'liquidations', 'heatmap', 'orderflow', 'profile', 'auction', 'vwap', 'sessions', 'indicators', 'sizing', 'expectancy', 'playbook'];
    const keys = [...order.filter((k) => by[k]), ...Object.keys(by).filter((k) => !order.includes(k))];
    $('#eng-academy tbody').replaceChildren(...(keys.length ? keys.map((k) => h('tr', {}, h('td', { textContent: k }), h('td', { textContent: num(by[k].opened) }), h('td', { textContent: num(by[k].done) }), h('td', { textContent: by[k].opened ? `${Math.round(by[k].done / by[k].opened * 100)}%` : '—' })))
      : [h('tr', {}, h('td', { colSpan: 4, className: 'bo-empty', textContent: 'No lessons opened yet.' }))]));
  };
  const PANEL_NAMES = { profile: 'Volume profile', traded: 'Traded volume', depth: 'Depth', oi: 'Open interest', delta: 'Delta / CVD', ls: 'Long/Short', funding: 'Funding', candles: 'Candles', footprint: 'Footprint', stats: 'Bar stats', lt: 'Large trades', mirror: 'Mirror', volume: 'Volume', bubbles: 'Trade bubbles', cvd: 'Flow column', book: 'Order book', script: 'Scripts', sizes: 'Flow history', news: 'News panel', ai: 'Astraeus', alerts: 'Astraeus Alerts', desk: 'RYUU DESK theme' };

  // ---- members ----
  let memberRows = [];
  const accessPill = (r) => {
    if (r.paused) return h('span', { className: 'bo-pill bad', textContent: 'Paused' });
    if (r.access === 'granted') return h('span', { className: 'bo-pill free', textContent: r.until ? `Free to ${date(r.until)}` : 'Free' });
    if (!r.status) return h('span', { className: 'bo-pill', textContent: 'No membership' });
    const tone = r.status === 'active' ? (r.cancelling ? 'warn' : 'good') : r.status === 'trialing' ? 'good' : r.status === 'past_due' ? 'bad' : '';
    return h('span', { className: `bo-pill ${tone}`, textContent: r.cancelling && r.status === 'active' ? 'Cancelling' : r.status.replace('_', ' ') });
  };
  // ---- invites (directive 11): the email's real result, and fallbacks so the owner is never stuck ----
  const tempPassword = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', n = '23456789', all = a + n, rnd = (s) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length]; return `${rnd(a)}${rnd(n)}${Array.from({ length: 10 }, () => rnd(all)).join('')}`; };
  async function copyInvite(email) {
    try {
      const j = await api('members', { action: 'invite-link', email });
      try { await navigator.clipboard.writeText(j.link); toast('Invite link copied ✓ — it works once, for 7 days. Text or DM it to them.'); }
      catch { await ask({ title: 'Invite link', text: `Copy this link and send it to ${email}. It works once, for 7 days.`, fields: [{ name: 'link', label: 'Link', value: j.link }], ok: 'Done' }); }
    } catch (e) { toast(e.message, true); }
  }
  async function setTemp(email) {
    const v = await ask({ title: 'Set temporary password', text: `For ${email}. Share it with them privately; they should change it on their Account page after signing in.`, fields: [{ name: 'password', label: 'Password (10+ characters, letters and numbers)', type: 'text', value: tempPassword(), required: true }], ok: 'Set password' });
    if (!v) return;
    try { const j = await api('members', { action: 'password', email, password: v.password }); toast(j.message); await load.members(); } catch (e) { toast(e.message, true); }
  }
  async function resendInvite(email) {
    try { const j = await api('members', { action: 'resend', email }); toast(j.message, !j.ok); await load.members(); return j; } catch (e) { toast(`Email failed: ${e.message}`, true); return null; }
  }
  const sentLine = (ok, reason, at) => (at ? `${ok ? 'Email sent ✓' : `Email failed: ${reason}`} · ${when(at)}` : 'No invite email sent yet');
  function invitePanel(email, inv) {
    const box = $('#grant-result'); if (!box) return;
    const status = h('p', { className: `bo-invite ${inv.ok ? 'good' : 'bad'}`, textContent: sentLine(inv.ok, inv.reason, inv.at) });
    const resend = h('button', { type: 'button', className: 'bo-btn ghost', textContent: 'Resend Invite Email', onclick: async () => { resend.disabled = true; const j = await resendInvite(email); resend.disabled = false; if (j?.invite) { status.className = `bo-invite ${j.invite.ok ? 'good' : 'bad'}`; status.textContent = sentLine(j.invite.ok, j.invite.reason, j.invite.at); } } });
    box.replaceChildren(h('h2', { textContent: `Access given: ${email}` }), status,
      h('div', { className: 'bo-row' },
        h('button', { type: 'button', className: 'bo-btn', textContent: 'Copy Sign-In / Invite Link', onclick: () => copyInvite(email) }),
        h('button', { type: 'button', className: 'bo-btn ghost', textContent: 'Set Temporary Password', onclick: () => setTemp(email) }),
        resend),
      h('p', { className: 'bo-fine', textContent: 'The link and the email open the same single-use setup page (7 days). If the email does not arrive, copy the link and text or DM it.' }));
    box.hidden = false;
  }

  function menu(r) {
    const wrap = h('div', { className: 'bo-menu' }), list = h('ul', { hidden: true });
    const item = (label, fn, danger) => h('li', {}, h('button', { type: 'button', textContent: label, className: danger ? 'danger' : '', onclick: () => { list.hidden = true; fn(); } }));
    const act = async (body, confirmText) => {
      if (confirmText && !(await ask({ title: 'Are you sure?', text: confirmText, ok: 'Yes' }))) return;
      try { const j = await api('members', { email: r.email, ...body }); toast(j.message || 'Done.'); await load.members(); } catch (e) { toast(e.message, true); }
    };
    const grantItem = item(r.access === 'granted' ? 'Change free access' : 'Give free access', async () => {
      const v = await ask({ title: 'Free access', text: `For ${r.email}. Leave the date empty for no end date.`, fields: [{ name: 'until', label: 'Until', type: 'date' }, { name: 'note', label: 'Note', value: r.note }], ok: 'Give access' });
      if (v) act({ action: 'grant', until: v.until, note: v.note });
    });
    list.append(grantItem);
    if (r.access === 'granted') list.append(item('End free access', () => act({ action: 'ungrant' }, `End free access for ${r.email}? A Stripe membership, if any, still counts.`), true));
    list.append(item('Copy sign-in / invite link', () => copyInvite(r.email)));
    list.append(item(`Resend invite email${r.inviteSent ? ` · last ${r.inviteOk ? 'sent' : 'failed'} ${when(r.inviteSent)}` : ''}`, () => resendInvite(r.email)));
    list.append(item('Set temporary password', () => setTemp(r.email)));
    list.append(item('Edit note', async () => { const v = await ask({ title: 'Note', fields: [{ name: 'note', label: 'Note', value: r.note }], ok: 'Save' }); if (v) act({ action: 'note', note: v.note }); }));
    list.append(item('Sign out everywhere', () => act({ action: 'revoke', customer: r.customer }, `Sign ${r.email} out on every device? They can sign in again (pause the account to stop that).`), true));
    list.append(item('Activity log', async () => {
      try {
        const j = await api(`activity?email=${encodeURIComponent(r.email)}`);
        const lines = j.items.map((a) => `${when(a.at)} · ${a.action}${a.detail ? ` (${a.detail})` : ''}`);
        await ask({ title: `Activity: ${r.email}`, text: [r.lastSeen ? `Last seen ${when(r.lastSeen)} on ${(r.devices || []).join(', ') || 'unknown'}.` : 'Not seen in the last 30 days.', r.lastLogin ? `Last sign-in ${when(r.lastLogin)}.` : '', r.revokedAt ? `Signed out everywhere ${when(r.revokedAt)}.` : '', '', ...(lines.length ? lines : ['No back office actions yet.'])].filter((x, i) => x || i > 2).join('\n'), ok: 'Close' });
      } catch (e) { toast(e.message, true); }
    }));
    if (r.paused) list.append(item('Unpause', () => act({ action: 'unpause' })));
    else list.append(item('Pause access', () => act({ action: 'pause' }, `Pause ${r.email}? They are signed out at once and cannot sign in. Billing is not changed: cancel in Stripe if needed.`), true));
    if (r.customer && /^cus_/.test(r.customer)) list.append(h('li', {}, h('a', { href: `https://dashboard.stripe.com/customers/${encodeURIComponent(r.customer)}`, target: '_blank', rel: 'noopener noreferrer', textContent: 'Open in Stripe ↗' })));
    const btn = h('button', { type: 'button', textContent: '⋯', ariaLabel: `Actions for ${r.email}`, onclick: (e) => { e.stopPropagation(); $$('.bo-menu ul').forEach((u) => { if (u !== list) u.hidden = true; }); list.hidden = !list.hidden; if (!list.hidden) { menuOpenedAt = Date.now(); const b = e.currentTarget.getBoundingClientRect(); list.style.top = `${Math.min(b.bottom + 4, innerHeight - list.offsetHeight - 8)}px`; list.style.left = `${Math.max(8, b.right - list.offsetWidth)}px`; } } });
    wrap.append(btn, list);
    return wrap;
  }
  document.addEventListener('click', () => $$('.bo-menu ul').forEach((u) => { u.hidden = true; }));
  let menuOpenedAt = 0;
  addEventListener('scroll', () => { if (Date.now() - menuOpenedAt > 400) $$('.bo-menu ul').forEach((u) => { u.hidden = true; }); }, true);
  function paintMembers() {
    const q = $('#q').value.trim().toLowerCase();
    const rows = memberRows.filter((r) => !q || r.email.includes(q) || String(r.name || '').toLowerCase().includes(q) || String(r.customer || '').toLowerCase() === q);
    $('#members tbody').replaceChildren(...(rows.length ? rows.map((r) => h('tr', {},
      h('td', { className: 'who' }, h('span', { textContent: r.email }), (r.name || r.note) ? h('small', { textContent: [r.name, r.note].filter(Boolean).join(' · ') }) : null,
        r.inviteSent ? h('small', { className: r.inviteOk ? 'bo-ok' : 'bo-bad', title: r.inviteErr || '', textContent: r.inviteUsed ? `Invite opened ${when(r.inviteUsed)}` : r.inviteOk ? `Invite sent ${when(r.inviteSent)}` : `Invite email failed ${when(r.inviteSent)}` }) : null),
      h('td', {}, h('span', { className: `bo-pill ${r.role === 'Comp' ? 'free' : r.role === 'Member' ? 'good' : ''}`, textContent: r.role || '—' })),
      h('td', {}, accessPill(r)),
      h('td', { textContent: date(r.since ? r.since * 1000 : null) }),
      h('td', { textContent: r.renews && ['active', 'trialing', 'past_due'].includes(r.status) ? date(r.renews * 1000) : '—' }),
      h('td', { textContent: r.monthly ? usd(r.monthly, r.currency) : '—' }),
      h('td', { textContent: r.ltv ? usd(r.ltv, r.currency) : '—' }),
      h('td', { textContent: (r.devices || []).join(', ') || '—' }),
      h('td', { textContent: when(r.lastSeen || r.lastLogin), title: r.hasPassword ? 'Has a password' : 'Signs in with emailed links' }),
      h('td', { textContent: r.askedToday ? num(r.askedToday) : '—' }),
      h('td', {}, menu(r)))) : [h('tr', {}, h('td', { colSpan: 11, className: 'bo-empty', textContent: q ? 'Nobody matches that search.' : 'No members yet.' }))]));
  }
  load.members = async () => {
    const j = await api('members');
    memberRows = j.members;
    $('#members-note').textContent = [`${memberRows.length} people.`, j.stripeError ? `Stripe: ${j.stripeError}` : '', j.database ? '' : 'Connect the database (RYUU_DB) to give free access, pause accounts and see passwords.'].filter(Boolean).join(' ');
    paintMembers();
  };
  $('#q').oninput = paintMembers;
  $('#grant').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = $('button', f); btn.disabled = true;
    try { const j = await api('members', { action: 'grant', email: f.email.value, until: f.until.value, note: f.note.value }); toast(j.message, j.invite && !j.invite.ok); if (j.invite) invitePanel(j.email, j.invite); f.reset(); await load.members(); }
    catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
  };

  // ---- settings (Astraeus and Site share them) ----
  let current = {};
  function fill(form) {
    $$('input, select', form).forEach((i) => {
      if (!(i.name in current)) return;
      if (i.type === 'radio') i.checked = current[i.name] === i.value; else i.value = current[i.name];
    });
  }
  async function saveForm(form) {
    const body = {};
    $$('input, select', form).forEach((i) => { if (!i.name || (i.type === 'radio' && !i.checked)) return; body[i.name] = i.value; });
    const btn = $('.bo-btn', form); btn.disabled = true;
    try { const j = await api('settings', body); current = j.settings; toast('Saved. Live within a minute.'); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
  }
  async function loadSettings() { current = (await api('settings')).settings; $$('#ai-form, #paywall-form, #announce-form, #flags-form, #hero-form, #biz-form, #discord-form, #review-form').forEach(fill); fillVideos(); preview(); etfStatus(); reviewLink(); }
  // ---- ETF flows pasted from Farside Investors ----
  async function etfStatus() {
    const s = $('#etf-status'); if (!s) return;
    try {
      const { assets } = await api('etf');
      s.textContent = assets.length ? 'Saved: ' + assets.map((a) => `${a.asset.toUpperCase()} to ${a.last} (${a.days} days)`).join(' · ') : 'Nothing saved yet.';
    } catch (e) { s.textContent = e.message; }
  }
  $('#etf-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = $('.bo-btn', f); btn.disabled = true;
    try { const j = await api('etf', { asset: f.asset.value, text: f.text.value }); f.text.value = ''; toast(j.message); etfStatus(); } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
  };
  // ---- terminal access (Overview): an explicit Save Changes, a confirmed result, never a silent save ----
  const ACCESS = { on: 'Member Only', off: 'Public' };
  function showAccess(v) {
    const f = $('#access-form'); if (!f) return;
    $$('input[name=terminal_paywall]', f).forEach((i) => { i.checked = i.value === v; });
    const pill = $('#access-now'); pill.textContent = `Now: ${ACCESS[v] || ACCESS.on}`; pill.className = `bo-pill ${v === 'off' ? 'warn' : 'good'}`;
    f.classList.remove('dirty'); f.dataset.saved = v;
    $('#access-note').textContent = 'Nothing changes until you press Save Changes. Member Only sends signed-out visitors of /terminal/ and /chart to sign in; you always keep access. The free tools stay public either way.';
  }
  $('#access-form').onchange = (e) => {
    const f = e.currentTarget, v = $('input[name=terminal_paywall]:checked', f)?.value;
    f.classList.toggle('dirty', v !== f.dataset.saved);
    if (v !== f.dataset.saved) $('#access-note').textContent = `Not saved yet: press Save Changes to make the terminal ${ACCESS[v]}.`;
  };
  $('#access-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, v = $('input[name=terminal_paywall]:checked', f)?.value, btn = $('.bo-btn', f);
    if (!v) return toast('Pick Public or Member Only first.', true);
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await api('settings', { terminal_paywall: v });
      const check = (await api('settings')).settings;   // read it back: only a stored value counts as saved
      current = check;
      if (check.terminal_paywall !== v) throw new Error('the server did not keep the change');
      showAccess(v);
      toast(`Saved ✓ — Terminal is now ${ACCESS[v]}. Live within a minute.`);
      load.overview().catch(() => {});
    } catch (err) { toast(`Not saved: ${err.message}`, true); } finally { btn.disabled = false; btn.textContent = 'Save Changes'; }
  };

  // Academy videos (directive 11 §4): six links kept as one setting.
  function fillVideos() { let v = {}; try { v = JSON.parse(current.academy_videos || '{}'); } catch { /* none */ } $$('#videos-form [data-video]').forEach((i) => { i.value = v[i.dataset.video] || ''; }); }
  $('#videos-form').onsubmit = async (e) => {
    e.preventDefault();
    const v = {}, bad = [];
    $$('#videos-form [data-video]').forEach((i) => { const u = i.value.trim(); if (u && !/^https:\/\/\S+$/.test(u)) bad.push(i.dataset.video); else if (u) v[i.dataset.video] = u; });
    if (bad.length) return toast(`Use full https:// links (${bad.join(', ')}).`, true);
    const btn = $('.bo-btn', e.currentTarget); btn.disabled = true;
    try { const j = await api('settings', { academy_videos: JSON.stringify(v) }); current = j.settings; fillVideos(); toast(`Saved ✓ — ${Object.keys(v).length} video${Object.keys(v).length === 1 ? '' : 's'}. Live within a minute.`); }
    catch (err) { toast(`Not saved: ${err.message}`, true); } finally { btn.disabled = false; }
  };
  ['#ai-form', '#paywall-form', '#announce-form', '#flags-form', '#hero-form', '#biz-form', '#discord-form'].forEach((s) => { $(s).onsubmit = (e) => { e.preventDefault(); saveForm(e.target); }; });
  // Directive 16 §4: the product review link. A new link is 32 random characters made here; saving switches it on with its last day.
  function reviewLink() {
    const f = $('#review-form'), t = f.review_token.value;
    $('#review-link').value = t ? `${location.origin}/review/${t}` : '';
    if (!f.review_until.value) f.review_until.value = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
  }
  $('#review-form').onsubmit = (e) => { e.preventDefault(); const f = e.target; if (f.review_on.value === 'on' && !f.review_token.value) return toast('Make a link first.', true); saveForm(f).then(reviewLink); };
  $('#review-new').onclick = () => {
    const f = $('#review-form'), b = crypto.getRandomValues(new Uint8Array(24));
    f.review_token.value = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    $$('input[name="review_on"]', f).forEach((r) => { r.checked = r.value === 'on'; });
    reviewLink(); toast('New link made: press Save to switch it on. The old link stops working.');
  };
  $('#review-copy').onclick = () => { const v = $('#review-link').value; if (!v) return toast('Make a link first.', true); navigator.clipboard.writeText(v).then(() => toast('Link copied.'), () => toast(v)); };

  load.astraeus = async () => {
    const [, u, o] = await Promise.all([loadSettings(), api('usage').catch((e) => ({ error: e.message, days: [], top: [] })), api('overview')]);
    $('#ai-key').textContent = o.setup.astraeusKey ? 'set ✓' : 'not set yet';
    const days = [];
    for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10); days.push(u.days.find((x) => x.day === d) || { day: d, q: 0 }); }
    const max = Math.max(1, ...days.map((d) => d.q));
    $('#ai-bars').replaceChildren(...days.map((d) => h('div', { style: `height:${Math.max(1, (d.q / max) * 100)}%`, title: `${d.day}: ${d.q} questions` }, '')));
    $$('#ai-bars div').forEach((b, i) => { b.dataset.d = days[i].day.slice(8); b.dataset.q = days[i].q ? String(days[i].q) : ''; });
    const total = days.reduce((a, d) => a + cost(d), 0), qs = days.reduce((a, d) => a + (d.q || 0), 0);
    $('#ai-cost').textContent = u.error ? u.error : `${num(qs)} questions in 14 days · about ${usd(total)} (${qs ? usd(total / qs) : '$0'} a question), from Anthropic's prices: $4 in / $20 out / $0.20 cached per million tokens.`;
    $('#ai-top tbody').replaceChildren(...(u.top.length ? u.top.map((t) => h('tr', {}, h('td', { textContent: t.email }), h('td', { textContent: num(t.questions) }), h('td', { textContent: num(t.tin + t.tcache) }), h('td', { textContent: num(t.tout) }), h('td', { textContent: usd(cost(t)) })))
      : [h('tr', {}, h('td', { colSpan: 5, className: 'bo-empty', textContent: 'No questions yet today.' }))]));
  };
  load.site = loadSettings;

  function preview() {
    const f = $('#announce-form'), p = $('#preview');
    p.className = `site-announce ${f.announce_level.value}`;
    $('span', p).textContent = f.announce_text.value || 'Your message appears here.';
  }
  $('#announce-form').addEventListener('input', preview);

  // ---- activity ----
  load.activity = async () => {
    const j = await api('activity');
    $('#activity tbody').replaceChildren(...(j.items.length ? j.items.map((a) => h('tr', {}, h('td', { textContent: when(a.at) }), h('td', { textContent: a.action }), h('td', { textContent: a.target || '—' }), h('td', { className: 'who', textContent: a.detail || '' })))
      : [h('tr', {}, h('td', { colSpan: 4, className: 'bo-empty', textContent: 'Nothing yet.' }))]));
  };

  const TABS = ['overview', 'members', 'engagement', 'astraeus', 'site', 'activity'];
  addEventListener('hashchange', () => { if (TABS.includes(location.hash.slice(1))) show(location.hash.slice(1)); });
  show(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview');
})();
