// Ryuu Capital (2026-12-06): the back office (office.html). Talks to /api/office/* (owner only). Everything shown is built with
// textContent: nothing from the server or from members is ever put in as HTML.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return n; };
  const PRICE = { in: 4, out: 20, cache: 0.2, write: 8 };   // US$ per million tokens, Claude Opus 5.6
  const cost = (r) => ((r.tin || 0) * PRICE.in + (r.tout || 0) * PRICE.out + (r.tcache || 0) * PRICE.cache + (r.tcw || 0) * PRICE.write) / 1e6;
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
    if (!loaded[tab] && load[tab]) { loaded[tab] = true; load[tab]().catch((e) => toast(e.message, true)); }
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
    needsLook();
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
      tiles.push(kpi('Lifetime members', num(a.lifetime), 'paid once'));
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
      [s.sessionKey, 'Sign-in key', 'SESSION_SECRET secret (any long random text): signs every sign-in; without it nobody can sign in unless STRIPE_SECRET_KEY is set'],
      [s.stripe, 'Stripe', 'STRIPE_SECRET_KEY secret: needed to confirm payments and activate members'],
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

  // 2026-12-21: refunds, disputes, two plans at once (stripe-webhook.js and grantLifetime add them).
  async function needsLook(j) {
    const card = $('#flags-card'); if (!card) return;
    try {
      const { items } = j || await api('flags');
      card.hidden = !items.length;
      $('#flags').replaceChildren(...items.map((f) => h('li', {}, h('span', {}, h('b', { textContent: `${f.kind} · ${f.email || 'no email'}` }), ' ', h('small', { textContent: `${f.detail || ''} · ${when(f.at)}` })),
        h('span', {}, f.customer && /^cus_/.test(f.customer) ? h('a', { href: `https://dashboard.stripe.com/customers/${encodeURIComponent(f.customer)}`, target: '_blank', rel: 'noopener noreferrer', textContent: 'Stripe ↗ ' }) : null,
          h('button', { type: 'button', className: 'bo-ghost', textContent: 'Seen', onclick: async (e) => { e.currentTarget.disabled = true; try { needsLook(await api('flags', { id: f.id })); } catch (er) { toast(er.message, true); } } })))));
    } catch (e) { console.error(e); }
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
    // Directive 21 §6.4: the server's checks (Stripe, webhook, members, the cohorts cache, review link) and the tour video, each a row.
    const srv = ['Stripe checkout', 'Stripe webhook', 'Accounts with access', 'Smart Money & Cohorts cache', 'Review link', 'Astraeus AI key', 'Tour video (range + audio)', 'Checkout prices (Stripe)', 'Heatmap continuity (today)', 'Daily renewal emails', 'Astraeus last answered with'].map((n) => row(n, '', 'checking…'));
    ul.replaceChildren(...cells, ...site, ...srv);
    const set = (i, state, note) => { srv[i].lastChild.className = `bo-pill ${state}`; srv[i].lastChild.textContent = note; };
    api('health').then((x) => {
      set(0, x.stripe.ok ? (x.stripe.ms > 1500 ? 'warn' : 'good') : 'bad', x.stripe.ok ? `OK · ${x.stripe.ms} ms` : x.stripe.error);
      // Directive 22 §1.1: green once a signed Stripe event has been verified; amber while the secret is set but none has arrived yet.
      const seen = x.webhookSeen && x.webhookSeen.lastAt, ago = seen ? Math.round((Date.now() - seen) / 60000) : 0;
      set(1, !x.webhook ? 'bad' : seen ? 'good' : 'warn', !x.webhook ? 'STRIPE_WEBHOOK_SECRET missing' : seen ? `OK · last verified event ${ago < 60 ? `${ago} min` : ago < 2880 ? `${Math.round(ago / 60)} h` : `${Math.round(ago / 1440)} days`} ago` : 'secret set · no signed event yet (Stripe → Webhooks → Send test event)');
      const ck = x.checkout || {}; set(7, ck.ok ? 'good' : 'bad', ck.ok ? `OK · $${ck.price}/mo${ck.life ? ` · Lifetime $${ck.life}` : ''} · ${ck.via}` : `MISMATCH: ${ck.error || 'not checked'}`);
      // Directive 22 §2.3: share of screen-minutes today whose heatmap had no hard gap (short ones are carried over, fainter).
      const hc = x.heat || {}, all = (hc.continuous || 0) + (hc.stitched || 0) + (hc.gap || 0), whole = all ? Math.round(((hc.continuous || 0) + (hc.stitched || 0)) / all * 1000) / 10 : null;
      set(8, !hc.ok ? 'bad' : whole == null ? 'warn' : whole >= 99 ? 'good' : whole >= 95 ? 'warn' : 'bad', !hc.ok ? (hc.error || 'not read') : whole == null ? 'no screens open today yet' : `${whole}% gap-free · ${hc.stitched} min bridged · ${hc.gap} min with a gap`);
      set(2, x.members.ok ? 'good' : 'bad', x.members.ok ? `${x.members.active}` : x.members.error);
      const c = x.cohorts, age = c.ok && c.lastRun ? Math.round((Date.now() - c.lastRun) / 1000) : null;
      set(3, !c.ok || age == null ? 'bad' : age > 300 ? 'bad' : c.held < c.total * 0.9 ? 'warn' : 'good',
        !c.ok ? c.error : age == null ? 'never run: deploy the cron Worker' : `last sync ${age < 120 ? `${age}s` : `${Math.round(age / 60)} min`} ago · ${c.held}/${c.total} wallets`);
      set(4, x.review.on ? 'warn' : 'good', x.review.on ? `ON until ${x.review.until || 'no end date'}` : 'off');
      const jo = x.jobs || {}, ok = jo.cron_renewals_ok, bad = jo.cron_renewals_bad, late = !ok || Date.now() - ok.at > 26 * 3600_000;
      set(9, !ok && !bad ? 'warn' : late || (bad && bad.at > ok.at) ? 'bad' : 'good', !ok && !bad ? 'no run recorded yet' : bad && (!ok || bad.at > ok.at) ? `FAILED ${when(bad.at)}: ${bad.note}` : `${late ? 'LATE · ' : ''}last run ${when(ok.at)} · ${ok.note}`);
      set(10, !jo.ai_model ? '' : /opus-5-6/.test(jo.ai_model.note) ? 'good' : 'warn', jo.ai_model ? `${jo.ai_model.note} · ${when(jo.ai_model.at)}` : 'no question yet');
      set(5, x.ai ? 'good' : 'warn', x.ai ? 'set' : 'not set');
      const dbRow = [...ul.children].find((li) => li.textContent.startsWith('Database (RYUU_DB)')); if (dbRow) { dbRow.lastChild.className = `bo-pill ${x.database ? 'good' : 'bad'}`; dbRow.lastChild.textContent = x.database ? 'connected' : 'not bound'; }
    }).catch((e) => [0, 1, 2, 3, 4, 5, 7, 8, 9, 10].forEach((i) => set(i, 'bad', e.message)));
    videoCheck(current.hero_video || DEFAULT_TOUR, true).then((r) => set(6, r.state, r.note));
    FEEDS.forEach(([, url, init], i) => {
      const t0 = performance.now(), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
      fetch(url, Object.assign({ cache: 'no-store', signal: ctl.signal }, init || {})).then((r) => {
        const ms = Math.round(performance.now() - t0);
        cells[i].lastChild.className = `bo-pill ${r.ok ? (ms > 1500 ? 'warn' : 'good') : 'bad'}`; cells[i].lastChild.textContent = r.ok ? `${ms} ms` : `HTTP ${r.status}`;
      }).catch(() => { cells[i].lastChild.className = 'bo-pill bad'; cells[i].lastChild.textContent = 'unreachable'; }).finally(() => clearTimeout(timer));
    });
  }
  $('#health-run').onclick = () => { if (!Object.keys(current).length) api('settings').then((j) => { current = j.settings; health(); }).catch(() => health()); else health(); };
  load.health = async () => { if (!Object.keys(current).length) current = (await api('settings')).settings; health(); };

  // ---- Directive 21 §6.2: the tour video, checked the way a phone loads it ----
  const DEFAULT_TOUR = '/media/ryuu_terminal_tour_2min.mp4';
  // quick: the first two bytes only (the overview, on every visit); else it also plays the film to hear its sound.
  async function videoCheck(url, quick) {
    try {
      const r = await fetch(url, { headers: { Range: 'bytes=0-1' }, cache: 'no-store' });
      const type = r.headers.get('Content-Type') || '', ranged = r.status === 206;
      if (r.body) r.body.cancel().catch(() => {});   // the headers are the answer; a server without byte ranges would send the whole film
      if (!r.ok) return { state: 'bad', note: `HTTP ${r.status}` };
      const audio = quick ? null : await new Promise((done) => {
        const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
        const end = (x) => { clearTimeout(t); v.pause(); v.removeAttribute('src'); v.load(); done(x); };
        const t = setTimeout(() => end(v.webkitAudioDecodedByteCount > 0 || v.mozHasAudio || (v.audioTracks && v.audioTracks.length > 0) ? true : v.webkitAudioDecodedByteCount === undefined ? null : false), 4000);
        v.onerror = () => end(null); v.play().catch(() => {});
      });
      const ok = /video\/mp4/.test(type) && ranged && audio !== false;
      return { state: ok ? 'good' : 'warn', note: `${r.status} · ${type || 'no type'} · ${ranged ? 'byte ranges OK' : 'no byte ranges'} · ${audio === true ? 'sound track' : audio === false ? 'NO sound track' : quick ? 'sound: Test playback' : 'sound not checkable here'}` };
    } catch (e) { return { state: 'bad', note: e.message }; }
  }
  load.access = loadSettings; load.media = loadSettings; load.chat = loadSettings;
  $('#media-test').onclick = async () => {
    const url = ($('#hero-form').hero_video.value.trim() || DEFAULT_TOUR), out = $('#media-result'), v = $('#media-video');
    v.src = url; v.poster = $('#hero-form').tour_poster.value.trim() || '/media/terminal-tour-poster.jpg';
    out.textContent = 'Checking…';
    const r = await videoCheck(url);
    out.textContent = r.note; out.className = `bo-fine bo-${r.state}`;
  };

  // ---- Directive 21 §6.3: the Academy editor ----
  let lessons = [];
  function cmsRow(l, c) {
    const box = h('details', { className: 'bo-card bo-cms-row' });
    box.dataset.id = l.id;
    const inp = (name, label, value, ph, area) => h('label', { className: 'bo-label' }, label, h(area ? 'textarea' : 'input', { className: 'bo-input', name, value: value || '', placeholder: ph || '', rows: area ? 3 : undefined }));
    box.append(h('summary', {}, h('b', { textContent: `${lessons.indexOf(l) + 1}. ${c.title || l.title}` }), h('span', { className: `bo-pill ${c.status === 'draft' ? 'warn' : 'good'}`, textContent: c.status === 'draft' ? 'Draft' : 'Published' }), h('small', { className: 'bo-fine', textContent: ` ${l.module}${c.video ? ' · video' : ''}${c.vtt ? ' · captions' : ''}` })),
      inp('title', 'Title', c.title, l.title), inp('note', 'Plain-English note (shown at the top)', c.note, 'One or two sentences, no jargon', true),
      inp('video', 'Narrated video', c.video, '/media/academy/' + l.id + '.mp4'), inp('vtt', 'Captions (.vtt)', c.vtt, '/media/academy/' + l.id + '.vtt'),
      h('label', { className: 'bo-label' }, 'Status', h('select', { className: 'bo-input', name: 'status' }, h('option', { value: 'published', textContent: 'Published' }), h('option', { value: 'draft', textContent: 'Draft (only you)' }))));
    $('select', box).value = c.status || 'published';
    return box;
  }
  load.academy = async () => {
    if (!Object.keys(current).length) current = (await api('settings')).settings;
    if (!window.RYUU_LESSONS) await new Promise((ok, no) => { const t = document.createElement('script'); t.src = '/assets/academy-lessons.js'; t.onload = ok; t.onerror = () => no(new Error('The lessons could not be loaded.')); document.head.append(t); });
    lessons = window.RYUU_LESSONS || [];
    let cms = {}; try { cms = JSON.parse(current.academy_cms || '{}'); } catch { /* none */ }
    $('#cms-list').replaceChildren(...lessons.map((l) => cmsRow(l, cms[l.id] || {})));
  };
  $('#cms-save').onclick = async () => {
    const out = {}, btn = $('#cms-save');
    $$('#cms-list .bo-cms-row').forEach((box) => {
      const l = lessons.find((x) => x.id === box.dataset.id), v = (n) => $(`[name=${n}]`, box).value.trim();
      const c = { title: v('title') === l.title ? '' : v('title'), note: v('note'), video: v('video'), vtt: v('vtt'), status: v('status') };
      if (c.title || c.note || c.video || c.vtt || c.status === 'draft') out[l.id] = Object.fromEntries(Object.entries(c).filter(([k, x]) => x && !(k === 'status' && x === 'published')));
    });
    btn.disabled = true;
    try { const j = await api('settings', { academy_cms: JSON.stringify(out) }); if (j.settings.academy_cms !== JSON.stringify(out)) throw new Error('a field was refused: check links start with https:// or /media/ and text has no < or >'); current = j.settings; toast(`Saved ✓ — ${Object.keys(out).length} lesson${Object.keys(out).length === 1 ? '' : 's'} edited. Live within a minute.`); load.academy(); }
    catch (e) { toast(`Not saved: ${e.message}`, true); } finally { btn.disabled = false; }
  };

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
    if (r.access === 'lifetime') return h('span', { className: 'bo-pill good', textContent: 'Lifetime' });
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
    if (r.access === 'lifetime') list.append(item('End Lifetime access', () => act({ action: 'end-lifetime' }, `End Lifetime access for ${r.email}? Use this after a refund. Nothing changes in Stripe, and their old payment link cannot bring it back.`), true));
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
  async function loadSettings() { current = (await api('settings')).settings; $$('#ai-form, #chat-keep, #paywall-form, #announce-form, #flags-form, #hero-form, #biz-form, #security-form, #review-form, #gates-form, #home-form, #price-form').forEach(fill); fillVideos(); preview(); etfStatus(); reviewLink(); }
  // ---- ETF flows pasted from Farside Investors ----
  async function etfStatus() {
    const s = $('#etf-status'); if (!s) return;
    try {
      const { assets, auto, sync = [] } = await api('etf');
      s.textContent = assets.length ? 'Saved: ' + assets.map((a) => `${a.asset.toUpperCase()} to ${a.last} (${a.days} days)`).join(' · ') : 'Nothing saved yet.';
      const a = $('#etf-auto'); if (a) { a.textContent = auto ? 'Automatic updates: ON (SOSO_API_KEY is set).' : 'Automatic updates: OFF. Add the SOSO_API_KEY secret in Cloudflare to turn them on.'; a.style.color = auto ? '#20e3a2' : '#ffb020';
        if (auto && sync.length) a.textContent += ' Last sync: ' + sync.map((x) => `${x.asset.toUpperCase()} ${x.ok ? 'OK' : 'failed'} ${Math.max(1, Math.round((Date.now() - x.at) / 60000))} min ago (${x.note})`).join(' · '); }
    } catch (e) { s.textContent = e.message; }
  }
  $('#etf-sync').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Syncing…';
    try {
      const { results } = await api('etf-sync', { asset: $('#etf-form').asset.value });
      toast(results.map((o) => `${(o.asset || '').toUpperCase()}: ${o.ok ? `${o.days} days to ${o.last}` : o.error || o.skipped}`).join(' · '), !results.some((o) => o.ok));
      etfStatus();
    } catch (err) { toast(err.message, true); } finally { b.disabled = false; b.textContent = 'Sync ETF flows now'; }
  };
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
  ['#ai-form', '#chat-keep', '#paywall-form', '#announce-form', '#flags-form', '#hero-form', '#biz-form', '#security-form', '#gates-form', '#home-form', '#price-form'].forEach((s) => { $(s).onsubmit = (e) => { e.preventDefault(); saveForm(e.target); }; });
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
    $('#ai-cost').textContent = u.error ? u.error : `${num(qs)} questions in 14 days · about ${usd(total)} (${qs ? usd(total / qs) : '$0'} a question), from Anthropic's prices: $4 in / $20 out / $0.20 cached / $8 first read per million tokens.`;
    $('#ai-top tbody').replaceChildren(...(u.top.length ? u.top.map((t) => h('tr', {}, h('td', { textContent: t.email }), h('td', { textContent: num(t.questions) }), h('td', { textContent: num(t.tin + t.tcache + (t.tcw || 0)) }), h('td', { textContent: num(t.tout) }), h('td', { textContent: usd(cost(t)) })))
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


  // ---- bot (directive 20 §6, 2026-12-08) ----
  // The owner's private bot cockpit: what the bot reports to /api/bot/telemetry, read from /api/office/bot. Until a report arrives it shows a
  // clearly marked sample so the layout can be seen. Display only: nothing here sends anything to the bot or places orders.
  const bot = { data: null, mode: 'eq', span: 0, timer: 0 };
  const fx = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '–' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
  const money = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '–' : `${Number(v) < 0 ? '−' : ''}$${Math.abs(Number(v)).toLocaleString(undefined, { maximumFractionDigits: Math.abs(Number(v)) >= 1000 ? 0 : 2 })}`);
  const ago = (ms) => { const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? `${s.toFixed(1)}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
  function botSample() {
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const now = Date.now(), series = [], p = { BTC: 90_000, ETH: 3_100, HYPE: 30 }; let eq = 100_000;
    for (let i = 360; i >= 0; i--) {
      eq *= 1 + (rnd() - 0.48) * 0.0012; p.BTC *= 1 + (rnd() - 0.5) * 0.002; p.ETH *= 1 + (rnd() - 0.5) * 0.0028; p.HYPE *= 1 + (rnd() - 0.5) * 0.004;
      series.push({ at: now - i * 60_000, equity: eq, prices: { ...p } });
    }
    // Directive 22 §8: each instrument its own sample figures (they were all the same).
    const inst = (symbol, px, l2, x) => ({ symbol, feed: { ok: true, ageMs: x.age, l2 }, bid: px * (1 - x.spread / 20000), ask: px * (1 + x.spread / 20000), spreadBp: x.spread, basisBp: x.basis, fundHrBp: x.fund, impact1mBp: x.impact, vol60Bp: x.vol, markout15mBp: x.mark, l5: { bid: x.l5b, ask: x.l5a }, exposure: { target: x.target, actual: x.actual } });
    return { setup: false, connected: false, sample: true, lastAt: now, series,
      latest: { mode: 'shadow', instruments: [inst('BTC-PERP', p.BTC, 142, { age: 180, spread: 0.6, basis: 2.4, fund: 0.11, impact: 2.1, vol: 14, mark: -0.3, l5b: 4_200_000, l5a: 3_650_000, target: 30_000, actual: 28_900 }), inst('ETH-PERP', p.ETH, 118, { age: 240, spread: 1.1, basis: 3.1, fund: 0.14, impact: 3.4, vol: 21, mark: -0.6, l5b: 1_900_000, l5a: 2_250_000, target: 18_000, actual: 17_200 }), inst('HYPE-PERP', p.HYPE, 64, { age: 410, spread: 3.2, basis: 6.8, fund: 0.31, impact: 9.7, vol: 46, mark: -1.8, l5b: 420_000, l5a: 385_000, target: 7_000, actual: 7_400 })], equity: eq,
        pnl: { net: eq - 100_000, long: (eq - 100_000) * 0.6, short: (eq - 100_000) * 0.4 }, costs: { gross: eq - 100_000 + 61, fees: 38, funding: 9, slippage: 14 },
        maker: { qualityPct: 71, crossingsPct: 4.2 }, leverage: { gross: 0.53, cap: 2.5 }, dd: { dailyPct: 0, railPct: 3 }, integrity: { ok: true, driftBp: 0.3, note: 'Positions match the venue' }, prices: { ...p } } };
  }
  /** Wall-clock time in a time zone to epoch ms (DST included), without a library. */
  function zoned(y, mo, d, hh, mm, tz) {
    const guess = Date.UTC(y, mo, d, hh, mm);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    const asTz = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    return guess - (asTz - guess);
  }
  function nextSession() {
    const now = Date.now(), list = [];
    for (let day = 0; day < 3; day++) {
      const t = new Date(now + day * 86_400_000), y = t.getUTCFullYear(), mo = t.getUTCMonth(), d = t.getUTCDate();
      list.push(['Asia (Tokyo) open', zoned(y, mo, d, 9, 0, 'Asia/Tokyo')], ['London open', zoned(y, mo, d, 8, 0, 'Europe/London')], ['US open', zoned(y, mo, d, 9, 30, 'America/New_York')], ['US close', zoned(y, mo, d, 16, 0, 'America/New_York')]);
    }
    const [name, at] = list.filter(([, at]) => at > now).sort((a, b) => a[1] - b[1])[0];
    const mins = Math.round((at - now) / 60_000);
    return { name, utc: new Date(at).toISOString().slice(11, 16), left: `${Math.floor(mins / 60)}h ${mins % 60}m` };
  }
  function botInst(i) {
    const f = i.feed || {}, l5 = i.l5 || {}, tot = (Number(l5.bid) || 0) + (Number(l5.ask) || 0), bidPct = tot ? (Number(l5.bid) || 0) / tot * 100 : 50;
    const ex = i.exposure || {}, tgt = Number(ex.target) || 0, act = Number(ex.actual) || 0, scale = Math.max(Math.abs(tgt), Math.abs(act), 1);
    const row = (k, v) => h('div', { className: 'bot-row' }, h('span', { textContent: k }), h('b', { textContent: v }));
    const gauge = h('div', { className: 'bot-gauge', title: `Bid ${money(l5.bid)} · Ask ${money(l5.ask)}` }, h('i', { className: 'b', style: `width:${bidPct}%` }), h('i', { className: 'a', style: `width:${100 - bidPct}%` }));
    const expo = h('div', { className: 'bot-expo' }, h('i', { className: 't', style: `width:${Math.abs(tgt) / scale * 100}%` }), h('i', { className: 'x', style: `width:${Math.abs(act) / scale * 100}%` }));
    return h('div', { className: 'bot-inst' },
      h('div', { className: 'bot-inst-head' }, h('b', { textContent: i.symbol || '–' }), h('span', { className: `bot-feed ${f.ok === false ? 'bad' : 'ok'}`, textContent: `${f.ok === false ? 'DOWN' : 'OK'} ${f.ageMs != null ? `${(Number(f.ageMs) / 1000).toFixed(1)}s ago` : ''}${f.l2 != null ? ` | l2:${f.l2}` : ''}` })),
      row('Bid / Ask', `${fx(i.bid, i.bid >= 100 ? 1 : 4)} / ${fx(i.ask, i.ask >= 100 ? 1 : 4)}`),
      row('Spread / Basis (bp)', `${fx(i.spreadBp, 1)} / ${fx(i.basisBp, 1)}`),
      row('Fund/Hr · $1M impact (bp)', `${fx(i.fundHrBp, 2)} · ${fx(i.impact1mBp, 1)}`),
      row('Vol60 / 15m markout (bp)', `${fx(i.vol60Bp, 1)} / ${fx(i.markout15mBp, 1)}`),
      h('div', { className: 'bot-lbl', textContent: `L5 book pressure · bid ${Math.round(bidPct)}% / ask ${Math.round(100 - bidPct)}%` }), gauge,
      h('div', { className: 'bot-lbl', textContent: `Shadow exposure · target ${money(tgt)} · actual ${money(act)}` }), expo);
  }
  function botKpis(b) {
    const k = (label, value, sub, cls = '') => h('div', { className: `bo-kpi ${cls}` }, h('span', { textContent: label }), h('b', { textContent: value }), h('small', { textContent: sub }));
    const lev = b.leverage || {}, dd = b.dd || {}, c = b.costs || {}, pnl = b.pnl || {}, mk = b.maker || {}, ig = b.integrity || {}, s = nextSession();
    const levPct = lev.cap ? lev.gross / lev.cap : 0, ddPct = dd.railPct ? Math.abs(dd.dailyPct) / dd.railPct : 0;
    return [
      k('Shadow equity (MTM)', money(b.equity), (b.mode || 'shadow').toUpperCase()),
      k('Net PnL · L / S', money(pnl.net), `Long ${money(pnl.long)} · Short ${money(pnl.short)}`, Number(pnl.net) >= 0 ? 'good' : 'bad'),
      k('Gross / costs', money(c.gross), `Fees ${money(c.fees)} · Funding ${money(c.funding)} · Slippage ${money(c.slippage)}`),
      k('Maker quality', mk.qualityPct == null ? '–' : `${fx(mk.qualityPct, 0)}%`, `Crossings ${mk.crossingsPct == null ? '–' : `${fx(mk.crossingsPct, 1)}%`}`),
      k('Gross leverage / cap', `${fx(lev.gross)}x / ${fx(lev.cap)}x`, levPct >= 0.8 ? 'Near the cap' : 'Within the cap', levPct >= 0.8 ? 'warn' : ''),
      k('Daily DD / rail', `${fx(dd.dailyPct)}% / ${fx(dd.railPct)}%`, ddPct >= 0.66 ? 'Close to the catastrophe rail' : 'Catastrophe rail', ddPct >= 0.66 ? 'bad' : ''),
      k('Session clock (UTC)', `${s.name} ${s.utc}`, `in ${s.left}`),
      k('Accounting & drift', ig.ok === false ? 'CHECK' : ig.ok ? 'OK' : '–', `${ig.driftBp != null ? `Drift ${fx(ig.driftBp, 1)} bp · ` : ''}${ig.note || ''}`, ig.ok === false ? 'bad' : ig.ok ? 'good' : ''),
    ];
  }
  function botLine(canvas, sets, opts = {}) {
    const dpr = devicePixelRatio || 1, W = canvas.clientWidth || 500, H = canvas.clientHeight || 220;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement), muted = css.getPropertyValue('--muted').trim() || '#888', line = css.getPropertyValue('--line').trim() || '#333';
    const pts = sets.flatMap((s) => s.points);
    if (pts.length < 2) { c.fillStyle = muted; c.font = '12px system-ui'; c.fillText('Waiting for reports…', 12, 24); return; }
    const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
    const pad = { l: 64, r: 10, t: 10, b: 22 }, ys = (y1 - y0) || 1, X = (x) => pad.l + (x - x0) / ((x1 - x0) || 1) * (W - pad.l - pad.r), Y = (y) => pad.t + (1 - (y - y0) / ys) * (H - pad.t - pad.b);
    c.strokeStyle = line; c.fillStyle = muted; c.font = '10.5px ui-monospace, monospace'; c.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const v = y0 + ys * i / 4, y = Y(v); c.beginPath(); c.moveTo(pad.l, y + 0.5); c.lineTo(W - pad.r, y + 0.5); c.stroke(); c.fillText(opts.fmt ? opts.fmt(v) : fx(v), 4, y + 3); }
    c.fillText(new Date(x0).toISOString().slice(11, 16), pad.l, H - 6); c.textAlign = 'right'; c.fillText(new Date(x1).toISOString().slice(11, 16) + ' UTC', W - pad.r, H - 6); c.textAlign = 'left';
    for (const s of sets) {
      if (s.points.length < 2) continue;
      if (opts.fill) {   // green above the window's start, red below
        const base = Y(opts.fill);
        for (const [col, above] of [[opts.up, true], [opts.down, false]]) {
          c.save(); c.beginPath(); c.rect(pad.l, above ? 0 : base, W, above ? base : H); c.clip();
          c.beginPath(); c.moveTo(X(s.points[0][0]), base); s.points.forEach((p) => c.lineTo(X(p[0]), Y(p[1]))); c.lineTo(X(s.points[s.points.length - 1][0]), base); c.closePath();
          c.globalAlpha = 0.18; c.fillStyle = col; c.fill(); c.restore();
        }
      }
      c.globalAlpha = 1; c.strokeStyle = s.color; c.lineWidth = 1.6; c.beginPath();
      s.points.forEach((p, i) => (i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.stroke();
    }
  }
  function botCharts() {
    const d = bot.data; if (!d) return;
    const css = getComputedStyle(document.documentElement), up = css.getPropertyValue('--accent').trim() || '#20e3a2', down = css.getPropertyValue('--ask').trim() || '#ff4d6d';
    const cut = bot.span ? Date.now() - bot.span * 3_600_000 : 0, s = d.series.filter((p) => p.at >= cut && p.equity);
    let peak = -Infinity;
    const eq = s.map((p) => { peak = Math.max(peak, p.equity); return [p.at, bot.mode === 'eq' ? p.equity : (p.equity / peak - 1) * 100]; });
    botLine($('#bot-eq'), [{ points: eq, color: bot.mode === 'eq' ? up : down }], bot.mode === 'eq' ? { fmt: (v) => money(v), fill: eq.length ? eq[0][1] : 0, up, down } : { fmt: (v) => `${fx(v)}%` });
    const cols = { BTC: '#f7931a', ETH: '#8c8cff', HYPE: up }, sets = [];
    for (const k of Object.keys(cols)) {
      const pts = d.series.filter((p) => p.at >= cut && Number(p.prices?.[k]) > 0), first = pts.length ? Number(pts[0].prices[k]) : 0;
      if (first) sets.push({ points: pts.map((p) => [p.at, (Number(p.prices[k]) / first - 1) * 100]), color: cols[k] });
    }
    botLine($('#bot-traj'), sets, { fmt: (v) => `${fx(v)}%` });
    $('#bot-traj-key').replaceChildren(...Object.entries(cols).map(([k, col]) => h('span', { style: `color:${col}`, textContent: `■ ${k}` })));
  }
  function paintBot() {
    const d = bot.data, b = d.latest || {};
    $('#bot-state').textContent = d.sample ? 'NOT CONNECTED · SAMPLE DATA' : d.connected ? `CONNECTED · ${(b.mode || 'shadow').toUpperCase()}` : 'DISCONNECTED';
    $('#bot-state').className = `bo-pill ${d.sample ? 'warn' : d.connected ? 'good' : 'bad'}`;
    $('#bot-when').textContent = d.sample ? (d.setup ? 'The secret is set: waiting for the first report.' : 'Not set up yet: see Connect the bot below. The numbers shown are made up, to show the layout.') : `Last report ${ago(d.lastAt)}.`;
    $('#bot-setup').open = !!d.sample;
    $('#bot-insts').replaceChildren(...(Array.isArray(b.instruments) && b.instruments.length ? b.instruments.slice(0, 6).map(botInst) : [h('div', { className: 'bo-empty', textContent: 'No instruments in the last report.' })]));
    $('#bot-kpis').replaceChildren(...botKpis(b));
    botCharts();
  }
  load.bot = async () => {
    if (!Object.keys(current).length) current = (await api('settings')).settings;
    paintControl();
    const j = await api('bot');
    bot.data = j.latest ? j : { ...botSample(), setup: j.setup };
    paintBot();
    clearInterval(bot.timer);
    bot.timer = setInterval(() => { if (!$('[data-pane="bot"]').hidden) api('bot').then((x) => { bot.data = x.latest ? x : { ...botSample(), setup: x.setup }; paintBot(); }).catch(() => {}); }, 15_000);
  };
  const seg = (id, key) => $$(`#${id} button`).forEach((btn) => { btn.onclick = () => { bot[key] = key === 'span' ? Number(btn.dataset.v) : btn.dataset.v; $$(`#${id} button`).forEach((x) => x.setAttribute('aria-pressed', String(x === btn))); botCharts(); }; });
  seg('bot-eq-mode', 'mode'); seg('bot-eq-span', 'span');
  addEventListener('resize', () => { if (bot.data && !$('[data-pane="bot"]').hidden) botCharts(); });


  // ---- bot controls and backtest (directive 22 §8, 2026-12-09) ----
  const ctl = { v: null };
  function paintControl() {
    let o = {}; try { o = JSON.parse(current.bot_control || '{}') || {}; } catch { o = {}; }
    const c = { mode: ['shadow', 'live', 'paused'].includes(o.mode) ? o.mode : 'shadow', sleeves: { hull: o.sleeves?.hull !== false, walls: !!o.sleeves?.walls, cohort: !!o.sleeves?.cohort, maker: !!o.sleeves?.maker },
      leverageCap: Number.isFinite(+o.leverageCap) ? +o.leverageCap : 2.5, dailyDdRailPct: Number.isFinite(+o.dailyDdRailPct) ? +o.dailyDdRailPct : 3, killAt: +o.killAt || 0 };
    ctl.v = c;
    $$('#bot-ctl-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === c.mode)));
    $$('#bot-control [data-sleeve]').forEach((i) => { i.checked = !!c.sleeves[i.dataset.sleeve]; });
    $('#bot-ctl-lev').value = c.leverageCap; $('#bot-ctl-dd').value = c.dailyDdRailPct;
    $('#bot-ctl-state').textContent = c.mode.toUpperCase(); $('#bot-ctl-state').className = `bo-pill ${c.mode === 'live' ? 'bad' : c.mode === 'paused' ? 'warn' : 'good'}`;
    $('#bot-ctl-msg').textContent = c.killAt ? `Last Flatten all & kill: ${new Date(c.killAt).toLocaleString()}.` : '';
  }
  async function saveControl(patch, note) {
    const next = { ...ctl.v, ...patch, updatedAt: Date.now() };
    try {
      const j = await api('settings', { bot_control: JSON.stringify(next) });
      current = j.settings || current; paintControl(); $('#bot-ctl-msg').textContent = note || 'Saved. The bot picks it up on its next poll.';
    } catch (e) { $('#bot-ctl-msg').textContent = `Not saved: ${e.message}`; }
  }
  $$('#bot-ctl-mode button').forEach((b) => { b.onclick = () => {
    if (b.dataset.v === 'live' && !confirm('Live mode: the bot will trade real money on its next poll, within the leverage cap and drawdown rail. Switch to Live?')) return;
    saveControl({ mode: b.dataset.v });
  }; });
  $('#bot-ctl-save').onclick = () => {
    const sleeves = {}; $$('#bot-control [data-sleeve]').forEach((i) => { sleeves[i.dataset.sleeve] = i.checked; });
    const lev = Math.min(10, Math.max(0, +$('#bot-ctl-lev').value || 0)), dd = Math.min(20, Math.max(0.5, +$('#bot-ctl-dd').value || 3));
    saveControl({ sleeves, leverageCap: lev, dailyDdRailPct: dd });
  };
  $('#bot-ctl-kill').onclick = () => {
    if (!confirm('Flatten all & kill: the bot closes every position at market and pauses on its next poll. Continue?')) return;
    saveControl({ mode: 'paused', killAt: Date.now() }, 'Kill sent: the bot flattens and pauses on its next poll. Switch the mode back when you are ready.');
  };

  // The backtest: Binance spot candles, Hull Suite (HMA) and Leledc major exhaustion, computed here.
  const bt = { trades: [], filter: 'all' };
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  $('#bt-to').value = iso(Date.now()); $('#bt-from').value = iso(Date.now() - 365 * 86_400_000);
  async function btCandles(sym, tf, from, to) {
    const out = []; let start = from;
    while (start < to && out.length < 6000) {
      const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=${tf}&startTime=${start}&endTime=${to}&limit=1000`);
      if (!r.ok) throw new Error(`Binance answered ${r.status}`);
      const k = await r.json(); if (!k.length) break;
      k.forEach((x) => out.push({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4] }));
      start = k[k.length - 1][0] + 1; if (k.length < 1000) break;
    }
    return out;
  }
  const wmaAt = (a, k, i) => { k = Math.max(1, Math.round(k)); let s = 0, d = 0; for (let j = 0; j < k && i - j >= 0; j++) { s += (k - j) * a[i - j]; d += k - j; } return s / d; };
  function hma(c, L) { const raw = c.map((_, i) => 2 * wmaAt(c, L / 2, i) - wmaAt(c, L, i)); return raw.map((_, i) => wmaAt(raw, Math.sqrt(L), i)); }
  function leledcMajor(b, qual = 6, len = 30) {
    let up = 0, dn = 0; const top = [], bot = [];
    b.forEach((x, i) => {
      const c4 = b[Math.max(0, i - 4)].c; if (x.c > c4) up++; if (x.c < c4) dn++;
      let hi = -Infinity, lo = Infinity; for (let j = Math.max(0, i - len + 1); j <= i; j++) { hi = Math.max(hi, b[j].h); lo = Math.min(lo, b[j].l); }
      top[i] = up > qual && x.c < x.o && x.h >= hi; bot[i] = dn > qual && x.c > x.o && x.l <= lo;
      if (top[i]) up = 0; if (bot[i]) dn = 0;
    });
    return { top, bot };
  }
  function runBacktest(b, o) {
    const c = b.map((x) => x.c), hull = hma(c, o.len), ex = leledcMajor(b), cost = (o.fee + o.slip) / 10_000;
    const trades = [], eq = [[b[0].t, 1]]; let pos = 0, entry = 0, entryT = 0, equity = 1;
    const close = (i, why) => { const px = b[i].o, r = pos * (px / entry - 1) - 2 * cost; equity *= 1 + r; trades.push({ side: pos > 0 ? 'long' : 'short', t0: entryT, t1: b[i].t, p0: entry, p1: px, r, why }); pos = 0; };
    for (let i = 3; i < b.length - 1; i++) {
      const upNow = hull[i] > hull[i - 2], upBefore = hull[i - 1] > hull[i - 3];
      let want = pos;
      if (upNow && !upBefore) want = 1; else if (!upNow && upBefore) want = o.shorts ? -1 : 0;
      let why = 'Hull flip';
      if (pos > 0 && ex.top[i] && want === pos) { want = 0; why = 'Leledc top'; }
      if (pos < 0 && ex.bot[i] && want === pos) { want = 0; why = 'Leledc bottom'; }
      if (want !== pos) { if (pos) close(i + 1, why); if (want) { pos = want; entry = b[i + 1].o; entryT = b[i + 1].t; } }
      eq.push([b[i + 1].t, pos ? equity * (1 + pos * (b[i + 1].c / entry - 1) - cost) : equity]);
    }
    if (pos) close(b.length - 1, 'End of test');
    return { trades, eq };
  }
  function btStats(eq, trades, tf) {
    const rets = []; for (let i = 1; i < eq.length; i++) rets.push(eq[i][1] / eq[i - 1][1] - 1);
    const per = { '1h': 24 * 365, '4h': 6 * 365, '1d': 365 }[tf], mean = rets.reduce((a, r) => a + r, 0) / (rets.length || 1);
    const sd = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1)), down = Math.sqrt(rets.reduce((a, r) => a + Math.min(0, r) ** 2, 0) / Math.max(1, rets.length - 1));
    let peak = -Infinity, mdd = 0; const dd = eq.map(([t, v]) => { peak = Math.max(peak, v); const d = (v / peak - 1) * 100; mdd = Math.min(mdd, d); return [t, d]; });
    const wins = trades.filter((x) => x.r > 0), gains = wins.reduce((a, x) => a + x.r, 0), losses = -trades.filter((x) => x.r <= 0).reduce((a, x) => a + x.r, 0);
    return { total: (eq[eq.length - 1][1] - 1) * 100, sharpe: sd ? mean / sd * Math.sqrt(per) : 0, sortino: down ? mean / down * Math.sqrt(per) : 0, mdd, dd,
      win: trades.length ? wins.length / trades.length * 100 : 0, pf: losses ? gains / losses : gains ? Infinity : 0, n: trades.length };
  }
  function paintTrades() {
    const f = bt.filter, rows = bt.trades.filter((x) => f === 'all' || x.side === f || (f === 'win' && x.r > 0) || (f === 'loss' && x.r <= 0)).slice(-300).reverse();
    const d = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    $('#bt-log tbody').replaceChildren(...rows.map((x) => h('tr', {}, h('td', { textContent: x.side }), h('td', { textContent: d(x.t0) }), h('td', { textContent: d(x.t1) }), h('td', { textContent: fx(x.p0) }), h('td', { textContent: fx(x.p1) }),
      h('td', { className: x.r > 0 ? 'up' : 'dn', textContent: `${x.r > 0 ? '+' : ''}${fx(x.r * 100)}%` }), h('td', { textContent: x.why }))));
  }
  $$('#bt-filter button').forEach((b) => { b.onclick = () => { bt.filter = b.dataset.v; $$('#bt-filter button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); paintTrades(); }; });
  $('#bt-run').onclick = async () => {
    const sym = $('#bt-sym').value, tf = $('#bt-tf').value, from = Date.parse($('#bt-from').value), to = Date.parse($('#bt-to').value) + 86_399_999;
    const o = { len: Math.min(400, Math.max(5, +$('#bt-len').value || 55)), fee: Math.max(0, +$('#bt-fee').value || 0), slip: Math.max(0, +$('#bt-slip').value || 0), shorts: $('#bt-short').checked };
    if (!(to > from)) { $('#bt-msg').textContent = 'Pick a From date before the To date.'; return; }
    $('#bt-msg').textContent = `Reading ${sym}/USDT ${tf} candles…`; $('#bt-run').disabled = true;
    try {
      const b = await btCandles(sym, tf, from, to);
      if (b.length < o.len * 2) throw new Error(`only ${b.length} candles in that range: widen it`);
      const r = runBacktest(b, o), s = btStats(r.eq, r.trades, tf), hold = (b[b.length - 1].c / b[0].o - 1) * 100;
      bt.trades = r.trades; paintTrades();
      const k = (label, v, cls) => h('div', { className: `bo-kpi ${cls || ''}` }, h('small', { textContent: label }), h('b', { textContent: v }));
      $('#bt-kpis').replaceChildren(k('Return', `${s.total >= 0 ? '+' : ''}${fx(s.total)}%`, s.total >= 0 ? 'good' : 'bad'), k('Buy & hold', `${hold >= 0 ? '+' : ''}${fx(hold)}%`), k('Sharpe', fx(s.sharpe)), k('Sortino', fx(s.sortino)),
        k('Win rate', `${fx(s.win, 1)}%`), k('Profit factor', Number.isFinite(s.pf) ? fx(s.pf) : '∞'), k('Max drawdown', `${fx(s.mdd)}%`, 'bad'), k('Trades', String(s.n)));
      const up = getComputedStyle(document.documentElement).getPropertyValue('--up').trim() || '#26b57a', down = getComputedStyle(document.documentElement).getPropertyValue('--down').trim() || '#e05252';
      botLine($('#bt-eq'), [{ points: r.eq.map(([t, v]) => [t, (v - 1) * 100]), color: s.total >= 0 ? up : down }], { fmt: (v) => `${fx(v)}%` });
      botLine($('#bt-dd'), [{ points: s.dd, color: down }], { fmt: (v) => `${fx(v)}%` });
      $('#bt-msg').textContent = `${sym}/USDT ${tf}, ${b.length} candles (${iso(b[0].t)} to ${iso(b[b.length - 1].t)}), Hull ${o.len}, ${o.fee} + ${o.slip} bp a side${o.shorts ? ', longs and shorts' : ', longs only'}. Funding is not included.`;
    } catch (e) { $('#bt-msg').textContent = `Could not run: ${e.message}`; }
    $('#bt-run').disabled = false;
  };

  const TABS = ['overview', 'members', 'engagement', 'astraeus', 'access', 'media', 'academy', 'health', 'site', 'activity', 'bot', 'algo'];
  addEventListener('hashchange', () => { if (TABS.includes(location.hash.slice(1))) show(location.hash.slice(1)); });
  show(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview');
})();
