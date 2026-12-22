// Ryuu Capital (2026-12-06): the back office's API, /api/office/*. The owner only (signed in with the owner email and password).
//   GET  overview          members, revenue, accounts, Astraeus use today, news health, what is set up
//   GET  members?q=        Stripe memberships joined with the site's accounts (passwords, free access, paused)
//   POST members           { action: grant | ungrant | pause | unpause | link | password | note, email, until?, note?, password? }
//   GET  flags / POST flags { id }   what needs a look (refunds, disputes, two plans at once) / mark one seen
//   GET  usage             Astraeus questions and tokens per day (14 days) and the top members today
//   GET  settings / POST settings { ...DEFAULTS keys }
//   GET  activity          the last 100 back office actions (?email= for one person's)
//   GET  engagement        usage from /api/ping: active now, daily active (30 days), top markets, panels, pages, the Academy funnel
//   GET  etf / POST etf    the latest ETF flow day stored per asset / { asset, text }: a table pasted from Farside Investors
import { siteOrigin } from '../../_lib/site.js';
import { stripe, planProblem, PLANS } from '../../_lib/stripe.js';
import { parseFarside } from '../../_lib/farside.js';
import { etfSync } from '../../_lib/etf-sync.js';
import { readMember } from '../../_lib/member.js';
import { cohortSnapshot } from '../../_lib/cohorts.js';
import { inviteLink, sendInvite } from '../../_lib/invite.js';
import { DEFAULTS, audit, db, hashPassword, normEmail, passwordProblem, saveSettings, settings, validEmail } from '../../_lib/db.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const NO_DB = { error: 'The database is not connected yet: bind a D1 database as RYUU_DB in Cloudflare Pages (see the Setup card on the Overview).', code: 'nodb' };
const ACTIVE = new Set(['active', 'trialing', 'past_due']);

/** Every subscription from Stripe (up to 1,000), newest first, with its customer. */
async function subscriptions(env) {
  const out = [];
  let after;
  for (let page = 0; page < 10; page++) {
    const r = await stripe(env, 'GET', '/subscriptions', { status: 'all', limit: 100, expand: ['data.customer'], starting_after: after }, { version: '' });
    out.push(...(r.data ?? []));
    if (!r.has_more || !r.data?.length) break;
    after = r.data[r.data.length - 1].id;
  }
  return out;
}
const monthly = (sub) => (sub.items?.data ?? []).reduce((sum, it) => {
  const p = it.price ?? it.plan, amt = (p?.unit_amount ?? p?.amount ?? 0) * (it.quantity ?? 1), iv = p?.recurring?.interval ?? p?.interval, n = p?.recurring?.interval_count ?? p?.interval_count ?? 1;
  return sum + (iv === 'year' ? amt / 12 / n : iv === 'week' ? amt * 52 / 12 / n : iv === 'day' ? amt * 365 / 12 / n : amt / n);
}, 0);

/** Period figures from the subscriptions: signups in the last 7 and 30 days against the period before, members a month ago (for MRR and
 *  member deltas), churn over 30 days, and the average lifetime value so far (months held × monthly price, over every subscription). */
export function kpis(subs, now) {
  const D = 86400, inRange = (t, a, b) => t > now - a * D && t <= now - b * D;
  const aliveAt = (x, t) => x.created <= t && (!x.ended_at || x.ended_at > t) && x.status !== 'incomplete' && x.status !== 'incomplete_expired';
  const monthAgo = now - 30 * D, then = subs.filter((x) => aliveAt(x, monthAgo) && x.status !== 'trialing');
  const ended30 = subs.filter((x) => x.status === 'canceled' && (x.ended_at ?? 0) > monthAgo).length;
  const held = (x) => Math.max(0, ((x.ended_at ?? now) - (x.start_date ?? x.created)) / (30.44 * D));
  const paying = subs.filter((x) => x.status !== 'incomplete' && x.status !== 'incomplete_expired' && x.status !== 'trialing');
  return {
    signups7: subs.filter((x) => inRange(x.created, 7, 0)).length, signupsPrev7: subs.filter((x) => inRange(x.created, 14, 7)).length,
    signups30: subs.filter((x) => inRange(x.created, 30, 0)).length, signupsPrev30: subs.filter((x) => inRange(x.created, 60, 30)).length,
    activeMonthAgo: then.length, mrrMonthAgo: Math.round(then.reduce((a, x) => a + monthly(x), 0)) / 100,
    churn30: then.length ? Math.round(ended30 / then.length * 1000) / 10 : 0, ended30,
    ltv: paying.length ? Math.round(paying.reduce((a, x) => a + held(x) * monthly(x), 0) / paying.length) / 100 : 0,
  };
}

async function overview(env, request) {
  const s = await settings(env), d = await db(env).catch(() => null), today = new Date().toISOString().slice(0, 10);
  const out = {
    setup: { stripe: !!env.STRIPE_SECRET_KEY, database: !!d, email: !!env.RESEND_API_KEY, emailFrom: env.EMAIL_FROM || '',  astraeusKey: !!env.ANTHROPIC_API_KEY, ownerPassword: !!env.OWNER_PASSCODE && env.OWNER_PASSCODE.length >= 12, webhook: !!env.STRIPE_WEBHOOK_SECRET, sessionKey: !!env.SESSION_SECRET },
    settings: s, members: null, accounts: null, astraeusToday: null, news: null,
  };
  const jobs = [];
  if (env.STRIPE_SECRET_KEY) jobs.push(subscriptions(env).then((subs) => {
    const live = subs.filter((x) => ACTIVE.has(x.status)), now = Date.now() / 1000, weekAgo = now - 7 * 86400;
    const currency = (live[0]?.currency ?? subs[0]?.currency ?? 'usd').toUpperCase();
    out.members = { active: live.length, trialing: live.filter((x) => x.status === 'trialing').length, pastDue: live.filter((x) => x.status === 'past_due').length,
      newThisWeek: live.filter((x) => x.created > weekAgo).length, cancelling: live.filter((x) => x.cancel_at_period_end).length,
      endedThisWeek: subs.filter((x) => x.status === 'canceled' && (x.ended_at ?? 0) > weekAgo).length,
      mrr: Math.round(live.filter((x) => x.status !== 'trialing').reduce((a, x) => a + monthly(x), 0)) / 100, currency, ...kpis(subs, now) };
  }).catch((e) => { out.members = { error: e.message }; }));
  if (d) jobs.push(Promise.all([
    d.prepare("SELECT COUNT(*) n, SUM(pass IS NOT NULL) pw, SUM(access = 'granted' AND paused = 0) granted, SUM(access = 'lifetime' AND paused = 0) lifetime, SUM(paused = 1) paused FROM users").first(),
    d.prepare('SELECT COALESCE(SUM(questions),0) q, COALESCE(SUM(tin),0) tin, COALESCE(SUM(tout),0) tout, COALESCE(SUM(tcache),0) tcache, COUNT(*) people FROM ai_usage WHERE day = ?').bind(today).first(),
  ]).then(([a, u]) => { out.accounts = a; out.astraeusToday = u; }).catch((e) => { out.accounts = { error: e.message }; }));
  jobs.push(fetch(new URL('/api/news', request.url)).then((r) => r.json()).then((n) => { out.news = { health: n.health, updatedAt: n.updatedAt, items: n.items?.length ?? 0, sources: n.sources }; }).catch(() => { out.news = { health: 'DOWN' }; }));
  await Promise.all(jobs);
  return json(out);
}

async function members(env, url) {
  const q = normEmail(url.searchParams.get('q'));
  const d = await db(env).catch(() => null);
  const rows = new Map();
  const row = (email) => { const e = normEmail(email) || '(no email)'; if (!rows.has(e)) rows.set(e, { email: e }); return rows.get(e); };
  let stripeError = '';
  if (env.STRIPE_SECRET_KEY) {
    try {
      for (const sub of await subscriptions(env)) {
        const c = typeof sub.customer === 'object' ? sub.customer : { id: sub.customer };
        const r = row(c.email);
        if (r.subscription && ACTIVE.has(r.status) && !ACTIVE.has(sub.status)) continue;   // keep the live one when a person has several
        Object.assign(r, { name: c.name ?? '', customer: c.id, subscription: sub.id, status: sub.status, since: sub.start_date ?? sub.created, renews: sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null, cancelling: !!sub.cancel_at_period_end, monthly: monthly(sub) / 100, currency: (sub.currency ?? 'usd').toUpperCase() });
      }
    } catch (e) { stripeError = e.message; }
  }
  if (d) {
    const today = new Date().toISOString().slice(0, 10);
    const used = new Map(((await d.prepare('SELECT who, questions FROM ai_usage WHERE day = ?').bind(today).all()).results ?? []).map((x) => [x.who, x.questions]));
    for (const u of (await d.prepare('SELECT id, email, pass IS NOT NULL hasPassword, customer, access, until, paused, note, created, last_login, who, email_ok FROM users').all()).results ?? []) {
      const r = row(u.email);
      Object.assign(r, { account: u.id, hasPassword: !!u.hasPassword, access: u.access, paused: !!u.paused, until: u.until, note: u.note ?? '', lastLogin: u.last_login, customer: r.customer ?? u.customer, who: u.who ?? null, emailOk: u.email_ok !== 0 });
    }
    for (const r of rows.values()) r.askedToday = used.get(r.who) ?? used.get(r.customer) ?? used.get(`user:${r.account}`) ?? 0;
    // Last seen and the devices used (30 days of pings), and when their sign-ins were last revoked.
    const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const seen = new Map(), cut = new Map(((await d.prepare('SELECT who, before FROM revoked').all()).results ?? []).map((x) => [x.who, x.before]));
    for (const p of (await d.prepare('SELECT who, MAX(last) last, GROUP_CONCAT(DISTINCT device) devices, SUM(n) pings FROM pings WHERE day >= ? AND member = 1 GROUP BY who').bind(since).all()).results ?? []) seen.set(p.who, p);
    for (const r of rows.values()) {
      const p = seen.get(r.who) ?? seen.get(r.customer) ?? seen.get(`user:${r.account}`);
      if (p) Object.assign(r, { lastSeen: p.last, devices: String(p.devices ?? '').split(',').filter(Boolean), pings30: p.pings });
      r.revokedAt = cut.get(r.customer) ?? cut.get(`user:${r.account}`) ?? null;
    }
    for (const i of (await d.prepare('SELECT email, used, sent, sent_ok, sent_err FROM invites').all().catch(() => ({}))).results ?? []) {
      const r = rows.get(i.email);
      if (r) Object.assign(r, { inviteSent: i.sent, inviteOk: i.sent_ok === 1, inviteErr: i.sent_err ?? '', inviteUsed: i.used });
    }
  }
  const now = Date.now() / 1000;
  for (const r of rows.values()) {
    r.role = r.access === 'lifetime' ? 'Lifetime' : r.access === 'granted' ? 'Comp' : r.subscription ? 'Member' : 'Account';
    if (r.since && r.monthly) r.ltv = Math.round(Math.max(0, ((r.status === 'canceled' ? r.renews ?? now : now) - r.since) / (30.44 * 86400)) * r.monthly * 100) / 100;
  }
  let list = [...rows.values()];
  if (q) list = list.filter((r) => r.email.includes(q) || String(r.name ?? '').toLowerCase().includes(q) || String(r.customer ?? '').toLowerCase() === q);
  const rank = (r) => (r.paused ? 1 : r.access === 'granted' || r.access === 'lifetime' || ACTIVE.has(r.status) ? 0 : 2);
  list.sort((a, b) => rank(a) - rank(b) || (b.since ?? b.lastLogin ?? 0) - (a.since ?? a.lastLogin ?? 0));
  return json({ members: list, stripeError, database: !!d });
}

async function memberAction(env, request) {
  const d = await db(env).catch(() => null);
  if (!d) return json(NO_DB, 503);
  let b = {};
  try { b = await request.json(); } catch { /* empty */ }
  const email = normEmail(b.email), action = String(b.action || '');
  if (!validEmail(email)) return json({ error: 'Enter a valid email.' }, 400);
  const ensure = () => d.prepare('INSERT INTO users (email, created) VALUES (?, ?) ON CONFLICT(email) DO NOTHING').bind(email, Date.now()).run();
  switch (action) {
    case 'grant': {
      const until = b.until ? Date.parse(`${b.until}T23:59:59Z`) : null;
      if (b.until && !(until > Date.now())) return json({ error: 'Pick a date in the future, or leave it empty for no end date.' }, 400);
      await ensure();
      await d.prepare("UPDATE users SET access = 'granted', until = ?, note = COALESCE(?, note) WHERE email = ?").bind(until, b.note ? String(b.note).slice(0, 300) : null, email).run();
      await audit(env, 'free access granted', email, until ? `until ${b.until}` : 'no end date');
      // Directive 11: the invite email goes out at once and its real result comes back, with the link as a fallback the owner can copy.
      const sent = await sendInvite(env, d, email, siteOrigin(env, request.url));
      await audit(env, sent.ok ? 'invite email sent' : 'invite email failed', email, sent.ok ? `Resend id ${sent.id}` : sent.reason);
      return json({ ok: true, email, invite: sent, message: `Free access given to ${email}${until ? ` until ${b.until}` : ''}. ${sent.ok ? 'Email sent ✓' : `Email failed: ${sent.reason}`}` });
    }
    case 'ungrant':
      // A paid Lifetime membership is not free access: this never ends it (pause the account instead).
      await d.prepare("UPDATE users SET access = 'stripe', until = NULL WHERE email = ? AND access = 'granted'").bind(email).run();
      await audit(env, 'free access ended', email);
      return json({ ok: true, message: `Free access ended for ${email}. A Stripe membership, if they have one, still counts.` });
    case 'pause':
      await ensure();
      await d.prepare('UPDATE users SET paused = 1 WHERE email = ?').bind(email).run();
      await audit(env, 'account paused', email);
      return json({ ok: true, message: `${email} is paused: signed out everywhere and cannot sign in. Billing is not changed (cancel in Stripe if needed).` });
    case 'unpause':
      await d.prepare('UPDATE users SET paused = 0 WHERE email = ?').bind(email).run();
      await audit(env, 'account unpaused', email);
      return json({ ok: true, message: `${email} can sign in again.` });
    case 'end-lifetime': {
      // 2026-12-21: after a refund, say. The purchase stays recorded as used, so its old link cannot bring the access back.
      const r = await d.prepare("UPDATE users SET access = 'stripe', until = NULL WHERE email = ? AND access = 'lifetime'").bind(email).run();
      if (!(r.meta?.changes > 0)) return json({ error: `${email} has no Lifetime access.` }, 404);
      await audit(env, 'lifetime access ended', email);
      return json({ ok: true, message: `Lifetime access ended for ${email}. Nothing was changed in Stripe.` });
    }
    case 'note':
      await ensure();
      await d.prepare('UPDATE users SET note = ? WHERE email = ?').bind(String(b.note ?? '').slice(0, 300), email).run();
      return json({ ok: true, message: 'Note saved.' });
    case 'password': {
      const problem = passwordProblem(String(b.password ?? ''));
      if (problem) return json({ error: problem }, 400);
      await ensure();
      await d.prepare('UPDATE users SET pass = ? WHERE email = ?').bind(await hashPassword(String(b.password)), email).run();
      await audit(env, 'first password set by the owner', email);
      return json({ ok: true, message: `Password set for ${email}. Ask them to change it from their Account page after signing in.` });
    }
    case 'link':      // (older name) and 'resend': email the invite again; the answer says whether Resend took it, never "on its way" blindly
    case 'resend': {
      const sent = await sendInvite(env, d, email, siteOrigin(env, request.url));
      await audit(env, sent.ok ? 'invite email sent' : 'invite email failed', email, sent.ok ? `Resend id ${sent.id}` : sent.reason);
      if (!sent.ok && !sent.link) return json({ error: sent.reason }, 400);
      return json({ ok: sent.ok, email, invite: sent, message: sent.ok ? `Email sent ✓ to ${email}` : `Email failed: ${sent.reason}` });
    }
    case 'invite-link': {
      const inv = await inviteLink(env, d, email, siteOrigin(env, request.url));
      if (inv.error) return json({ error: inv.error }, 400);
      await audit(env, 'invite link copied', email);
      return json({ ok: true, email, link: inv.link, expires: inv.expires, message: 'Invite link ready: it works once, for 7 days.' });
    }
    case 'revoke': {
      // Signs the person out everywhere: every sign-in made before now stops working (they can sign in again).
      const u = await d.prepare('SELECT id, customer, who FROM users WHERE email = ?').bind(email).first();
      const keys = [...new Set([u?.customer, u?.who, u ? `user:${u.id}` : null, b.customer && /^cus_[A-Za-z0-9]+$/.test(String(b.customer)) ? String(b.customer) : null].filter(Boolean))];
      if (!keys.length) return json({ error: 'No sign-ins found for this email.' }, 404);
      const now = Date.now();
      await d.batch(keys.map((k) => d.prepare('INSERT INTO revoked (who, before) VALUES (?, ?) ON CONFLICT(who) DO UPDATE SET before = excluded.before').bind(k, now)));
      await audit(env, 'sessions revoked', email, 'signed out on every device');
      return json({ ok: true, message: `${email} is signed out on every device. They can sign in again (pause the account to stop that).` });
    }
    default: return json({ error: 'Unknown action.' }, 400);
  }
}

/** What needs the owner's eye: refunds, disputes, a monthly plan still running beside Lifetime. POST { id }: seen. */
async function flags(env, request) {
  const d = await db(env).catch(() => null);
  if (!d) return json(NO_DB, 503);
  if (request.method === 'POST') {
    const { id } = await request.json().catch(() => ({}));
    await d.prepare('UPDATE flags SET done = ? WHERE id = ? AND done IS NULL').bind(Date.now(), Number(id) || 0).run();
  }
  return json({ items: (await d.prepare('SELECT id, at, kind, email, customer, detail FROM flags WHERE done IS NULL ORDER BY id DESC LIMIT 100').all()).results ?? [] });
}

async function usage(env) {
  const d = await db(env).catch(() => null);
  if (!d) return json(NO_DB, 503);
  const since = new Date(Date.now() - 13 * 86400_000).toISOString().slice(0, 10), today = new Date().toISOString().slice(0, 10);
  const days = (await d.prepare('SELECT day, SUM(questions) q, SUM(tin) tin, SUM(tout) tout, SUM(tcache) tcache, SUM(tcw) tcw, COUNT(*) people FROM ai_usage WHERE day >= ? GROUP BY day ORDER BY day').bind(since).all()).results ?? [];
  const top = (await d.prepare('SELECT who, questions, tin, tout, tcache, tcw FROM ai_usage WHERE day = ? ORDER BY questions DESC LIMIT 20').bind(today).all()).results ?? [];
  // Names for the top list: account emails where known.
  const emails = new Map(((await d.prepare('SELECT id, email, customer, who FROM users').all()).results ?? []).flatMap((u) => [[`user:${u.id}`, u.email], ...(u.customer ? [[u.customer, u.email]] : []), ...(u.who ? [[u.who, u.email]] : [])]));
  return json({ days, top: top.map((t) => ({ ...t, email: t.who === 'owner' ? 'owner' : emails.get(t.who) ?? t.who })) });
}

async function saveSettingsRoute(env, request) {
  if (!(await db(env).catch(() => null))) return json(NO_DB, 503);
  let b = {};
  try { b = await request.json(); } catch { /* empty */ }
  const patch = {};
  const pick = (k, ok) => { if (k in b && ok(String(b[k]))) patch[k] = String(b[k]); };
  pick('astraeus', (v) => ['on', 'soon'].includes(v));
  pick('ai_daily_limit', (v) => /^\d{1,4}$/.test(v) && +v >= 1);
  pick('ai_month_limit', (v) => /^\d{1,5}$/.test(v)); pick('ai_day_spend', (v) => /^\d{1,4}(\.\d{1,2})?$/.test(v)); pick('chat_keep_days', (v) => v === '0' || (/^\d{2,4}$/.test(v) && +v >= 30));
  pick('ai_effort', (v) => ['medium', 'high'].includes(v));
  pick('terminal_paywall', (v) => ['on', 'off'].includes(v));
  // Directive 21 §6.2: the homepage tour's poster and the hero's headline and line under it (empty: the built-in text).
  pick('tour_poster', (v) => v === '' || (/^(https:\/\/|\/)[^\s"'<>]+$/.test(v) && v.length <= 400));
  pick('hero_title', (v) => v.length <= 120 && !/[<>]/.test(v)); pick('hero_lead', (v) => v.length <= 400 && !/[<>]/.test(v));
  // Directive 21 §6.3: the Academy editor, one JSON object: lesson id -> { title, note, video, vtt, status }.
  pick('academy_cms', (v) => { try {
    const o = JSON.parse(v), url = (u) => u === '' || ((/^https:\/\/[^\s"'<>]+$/.test(u) || /^\/media\/[^\s"'<>]+$/.test(u)) && u.length <= 400);
    return v.length <= 60000 && o && typeof o === 'object' && !Array.isArray(o) && Object.entries(o).every(([k, c]) => /^[a-z0-9-]{1,40}$/.test(k) && c && typeof c === 'object'
      && (c.title ?? '').length <= 120 && (c.note ?? '').length <= 1500 && !/[<>]/.test((c.title ?? '') + (c.note ?? '')) && url(c.video ?? '') && url(c.vtt ?? '') && ['published', 'draft'].includes(c.status ?? 'published'));
  } catch { return false; } });
  // Directive 22 §8: the bot's controls (functions/api/bot/control.js reads them for the bot, signed).
  pick('bot_control', (v) => { try { const o = JSON.parse(v); return v.length <= 2000 && o && typeof o === 'object' && !Array.isArray(o)
    && ['shadow', 'live', 'paused'].includes(o.mode) && +o.leverageCap >= 0 && +o.leverageCap <= 10 && +o.dailyDdRailPct >= 0.5 && +o.dailyDdRailPct <= 20
    && o.sleeves && typeof o.sleeves === 'object' && Object.keys(o.sleeves).every((k) => ['hull', 'walls', 'cohort', 'maker'].includes(k) && typeof o.sleeves[k] === 'boolean'); } catch { return false; } });
  // Directive 21 §6.1: one access switch per product.
  for (const g of ['gate_cohorts', 'gate_academy', 'gate_etf', 'gate_screener', 'gate_whales', 'gate_markets', 'gate_flows']) pick(g, (v) => ['everyone', 'full', 'preview', 'members', 'hidden'].includes(v));
  pick('alerts_access', (v) => ['members', 'everyone'].includes(v));
  // Ryuu (2026-12-10): Sign-in security (Site tab).
  pick('password_first', (v) => ['on', 'off'].includes(v)); pick('turnstile_on', (v) => ['on', 'off'].includes(v));
  pick('turnstile_site_key', (v) => v === '' || /^[0-9A-Za-z_-]{10,80}$/.test(v));
  pick('announce_on', (v) => ['on', 'off'].includes(v));
  pick('announce_level', (v) => ['info', 'warn', 'live'].includes(v));
  pick('announce_text', (v) => v.length <= 240);
  pick('academy_videos', (v) => { try { const o = JSON.parse(v); return v.length <= 4000 && o && typeof o === 'object' && !Array.isArray(o) && Object.entries(o).every(([k, u]) => /^[a-z0-9-]{1,40}$/.test(k) && typeof u === 'string' && (u === '' || (/^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 400))); } catch { return false; } });
  pick('hero_video', (v) => v === '' || (/^(https:\/\/|\/)[^\s"'<>]+$/.test(v) && v.length <= 400));
  pick('announce_link', (v) => v === '' || (/^(https:\/\/|\/)[^\s"'<>]*$/.test(v) && v.length <= 300));
  // Directive 16 §2.2: the business identity in every footer; §4: the product review link (on/off, its token, its last day).
  const plain = (n) => (v) => v.length <= n && !/[<>]/.test(v);
  pick('biz_name', plain(120)); pick('biz_number', plain(40)); pick('biz_address', plain(240));
  pick('support_email', (v) => v === '' || (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) && v.length <= 120));
  pick('review_on', (v) => ['on', 'off'].includes(v));
  pick('review_token', (v) => v === '' || /^[A-Za-z0-9_-]{24,64}$/.test(v));
  pick('review_until', (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v));
  // Directives 22 §1.1 and 23: each plan's price, Stripe Price ID and Payment Link. A change to any of them is checked with Stripe against
  // the others, so the price on the site can never differ from what the buyer is charged.
  pick('price_usd', (v) => /^\d{1,4}(\.\d{2})?$/.test(v) && +v >= 1); pick('price_life_usd', (v) => /^\d{1,5}(\.\d{2})?$/.test(v) && +v >= 1);
  const link = (v) => v === '' || /^https:\/\/(buy|checkout)\.stripe\.com\/[A-Za-z0-9_\/-]{4,200}$/.test(v), pid = (v) => v === '' || /^price_[A-Za-z0-9]{6,60}$/.test(v);
  pick('pay_link', (v) => v !== '' && link(v)); pick('pay_link_life', link); pick('price_id_month', pid); pick('price_id_life', pid);
  const planKeys = Object.values(PLANS).flatMap((p) => [p.price, p.link, p.id]);
  if (planKeys.some((k) => k in b)) {
    if (planKeys.some((k) => k in b && !(k in patch)))
      return json({ error: 'Nothing saved: prices are numbers like 45 or 450.00, Price IDs start with price_, and links are Stripe Payment Links (https://buy.stripe.com/…).' }, 400);
    const next = { ...(await settings(env)), ...patch };
    for (const plan of Object.keys(PLANS)) {
      if (![PLANS[plan].price, PLANS[plan].link, PLANS[plan].id].some((k) => k in b)) continue;
      let problem;
      try { problem = await planProblem(env, next, plan); } catch (e) { problem = `Stripe could not confirm it (${e.message})`; }
      if (problem) return json({ error: `Nothing saved: ${problem}.` }, 400);
    }
  }
  pick('free_chart', (v) => ['on', 'off'].includes(v));
  pick('free_delay', (v) => ['1', '5', '10', '15', '30'].includes(v));
  pick('free_tools', (v) => ['basic', 'half'].includes(v));
  pick('heat_default', (v) => ['thermal-walls', 'thermal', 'ryuu', 'classic'].includes(v));
  for (const k of Object.keys(DEFAULTS).filter((x) => x.startsWith('flag_'))) pick(k, (v) => ['everyone', 'members', 'owner', 'off'].includes(v));
  if (!Object.keys(patch).length) return json({ error: 'Nothing saved: a value was empty or not allowed (links must start with https:// or /media/, text cannot contain < or >).' }, 400);
  await saveSettings(env, patch);
  await audit(env, 'settings changed', '', Object.entries(patch).map(([k, v]) => `${k}=${k === 'announce_text' ? JSON.stringify(v.slice(0, 60)) : v}`).join(', '));
  return json({ ok: true, settings: await settings(env) });
}

async function activity(env, url) {
  const d = await db(env).catch(() => null);
  if (!d) return json(NO_DB, 503);
  const email = normEmail(url.searchParams.get('email'));
  const q = email ? d.prepare('SELECT at, action, target, detail FROM audit WHERE target = ? ORDER BY id DESC LIMIT 50').bind(email) : d.prepare('SELECT at, action, target, detail FROM audit ORDER BY id DESC LIMIT 100');
  return json({ items: (await q.all()).results ?? [] });
}

async function engagement(env) {
  const d = await db(env).catch(() => null);
  if (!d) return json(NO_DB, 503);
  const now = Date.now(), day = (n) => new Date(now - n * 86400_000).toISOString().slice(0, 10), today = day(0);
  const [dau, live, coins, panels, pages, lessons, devices, uniq] = await Promise.all([
    d.prepare('SELECT day, COUNT(*) people, SUM(member) members FROM pings WHERE day >= ? GROUP BY day ORDER BY day').bind(day(29)).all(),
    d.prepare('SELECT COUNT(*) people, COALESCE(SUM(member),0) members FROM pings WHERE day >= ? AND last > ?').bind(day(1), now - 15 * 60_000).first(),
    d.prepare("SELECT key, SUM(n) n FROM tally WHERE kind = 'coin' AND day >= ? GROUP BY key ORDER BY n DESC LIMIT 12").bind(day(6)).all(),
    d.prepare("SELECT key, SUM(n) n FROM tally WHERE kind = 'panel' AND day >= ? GROUP BY key ORDER BY n DESC LIMIT 16").bind(day(6)).all(),
    d.prepare("SELECT key, SUM(n) n FROM tally WHERE kind = 'page' AND day >= ? GROUP BY key ORDER BY n DESC").bind(day(6)).all(),
    d.prepare("SELECT kind, key, SUM(n) n FROM tally WHERE kind IN ('lesson', 'done') AND day >= ? GROUP BY kind, key").bind(day(29)).all(),
    d.prepare('SELECT device, COUNT(*) n FROM pings WHERE day >= ? GROUP BY device').bind(day(6)).all(),
    d.prepare('SELECT COUNT(DISTINCT who) visitors FROM pings WHERE day >= ? AND member = 0').bind(day(29)).first(),
  ]);
  const rows = dau.results ?? [], t = rows.find((r) => r.day === today), y = rows.find((r) => r.day === day(1));
  return json({ visitors30: uniq?.visitors ?? 0, activeNow: live ?? { people: 0, members: 0 }, dauToday: t?.people ?? 0, dauYesterday: y?.people ?? 0, membersToday: t?.members ?? 0, days: rows,
    coins: coins.results ?? [], panels: panels.results ?? [], pages: pages.results ?? [], lessons: lessons.results ?? [], devices: devices.results ?? [] });
}

/** ETF flows: what is stored per asset, or save a table pasted from Farside (every day in it is written; a day already stored is replaced). */
async function etfStatus(env) {
  const d = await db(env); if (!d) return json(NO_DB, 503);
  const r = await d.prepare('SELECT asset, MAX(day) last, COUNT(*) days FROM etf GROUP BY asset').all();
  const sync = await d.prepare('SELECT asset, at, ok, note FROM etf_sync').all().catch(() => ({ results: [] }));
  return json({ assets: r.results ?? [], auto: !!env.SOSO_API_KEY, sync: sync.results ?? [] });
}
async function etfSave(env, request) {
  const d = await db(env); if (!d) return json(NO_DB, 503);
  const { asset, text } = await request.json().catch(() => ({}));
  if (!['btc', 'eth', 'sol'].includes(asset)) return json({ error: 'Pick BTC, ETH or SOL.' }, 400);
  if (typeof text !== 'string' || text.length > 2_000_000) return json({ error: 'Paste the table from the Farside page.' }, 400);
  const p = parseFarside(text);
  if (p.error) return json({ error: p.error }, 400);
  const rows = p.rows.slice(-1500);
  for (let i = 0; i < rows.length; i += 50) {
    await d.batch(rows.slice(i, i + 50).map((r) => d.prepare('INSERT INTO etf (asset, day, total, funds) VALUES (?, ?, ?, ?) ON CONFLICT(asset, day) DO UPDATE SET total = excluded.total, funds = excluded.funds')
      .bind(asset, r.d, r.total, JSON.stringify(r.funds))));
  }
  const last = rows[rows.length - 1];
  if (p.cumulative) await d.prepare('INSERT INTO etf_cum (asset, asof, total, funds) VALUES (?, ?, ?, ?) ON CONFLICT(asset) DO UPDATE SET asof = excluded.asof, total = excluded.total, funds = excluded.funds WHERE excluded.asof >= etf_cum.asof')
    .bind(asset, last.d, p.cumulative.total, JSON.stringify(p.cumulative.funds)).run();
  await audit(env, 'etf', asset.toUpperCase(), `${rows.length} days to ${last.d}`);
  return json({ message: `Saved ${rows.length} ${asset.toUpperCase()} days (${rows[0].d} to ${last.d}). Latest total: ${last.total == null ? 'no figure yet' : `${last.total} $m`}.`, funds: p.tickers.length });
}

// Directive 20 §6 (2026-12-08): the Bot cockpit's data: the latest report in full and up to 600 points of the series (equity and prices),
// thinned evenly, from the last 7 days. connected: a report within the last 2 minutes. setup: whether BOT_WEBHOOK_SECRET is set.
async function botTelemetry(env) {
  const d = await db(env); if (!d) return json({ setup: !!env.BOT_WEBHOOK_SECRET, connected: false, latest: null, series: [] });
  const rows = (await d.prepare('SELECT at, body FROM bot_telemetry ORDER BY at').all()).results ?? [];
  const parse = (r) => { try { return JSON.parse(r.body); } catch { return null; } };
  const every = Math.max(1, Math.ceil(rows.length / 600)), series = [];
  rows.forEach((r, i) => {
    if (i % every && i !== rows.length - 1) return;
    const b = parse(r); if (!b) return;
    series.push({ at: r.at, equity: Number(b.equity) || null, prices: b.prices && typeof b.prices === 'object' ? b.prices : {} });
  });
  const last = rows[rows.length - 1];
  return json({ setup: !!env.BOT_WEBHOOK_SECRET, connected: !!last && Date.now() - last.at < 120_000, lastAt: last?.at ?? null, latest: last ? parse(last) : null, series });
}

// 2026-12-20: the Algo tab: the Algo desk's latest report (functions/api/algo/report.js) and its hourly paper equity, 90 days.
// connected: a report within the last 3 minutes (the sender reports every 60 s).
async function algoReport(env) {
  const d = await db(env); if (!d) return json({ setup: !!env.BOT_WEBHOOK_SECRET, connected: false, latest: null, hist: [] });
  const r = await d.prepare("SELECT at, value FROM cache WHERE key = 'algo_report'").first().catch(() => null);
  const hist = ((await d.prepare('SELECT at, v2, r050, r100 FROM algo_hist ORDER BY at').all().catch(() => ({}))).results) ?? [];
  let latest = null; try { latest = r ? JSON.parse(r.value) : null; } catch { latest = null; }
  return json({ setup: !!env.BOT_WEBHOOK_SECRET, connected: !!r && Date.now() - r.at < 180_000, lastAt: r?.at ?? null, latest, hist });
}

// Directive 21 §6.4: the server's half of the full system check: Stripe answers with this key, its webhook secret is set, members with
// access, the Smart Money & Cohorts cache (last run, accounts held), the review link and the AI key. Timings in ms. Counts only.
async function systemHealth(env) {
  const t = async (fn) => { const t0 = Date.now(); try { const v = await fn(); return { ok: true, ms: Date.now() - t0, ...v }; } catch (e) { return { ok: false, ms: Date.now() - t0, error: e.message }; } };
  const s = await settings(env), d = await db(env).catch(() => null);
  const [stripeCheck, cohort, members, checkout, webhookSeen, heat] = await Promise.all([
    t(async () => { const r = await stripe(env, 'GET', '/balance', null, { version: '' }); if (r.error) throw new Error(r.error.message || 'Stripe refused the key'); return {}; }),
    t(async () => { if (!d) throw new Error('no database'); const c = await cohortSnapshot(env); return { lastRun: c.lastRun, held: c.read, total: c.total }; }),
    t(async () => { if (!d) throw new Error('no database'); return { active: (await d.prepare("SELECT COUNT(*) n FROM users WHERE paused = 0 AND (access = 'lifetime' OR until IS NULL OR until > ?)").bind(Date.now()).first())?.n ?? 0 }; }),
    // Directives 22-23: what each plan's Price ID / Payment Link charges matches the price the site shows.
    t(async () => { for (const plan of Object.keys(PLANS)) { const p = await planProblem(env, s, plan); if (p) throw new Error(p); }
      return { price: s.price_usd, life: s.price_id_life || s.pay_link_life ? s.price_life_usd : '', via: s.price_id_month ? 'Checkout Sessions' : 'Payment Links' }; }),
    // Directive 22 §1.1: the last Stripe event whose signature checked out (stripe-webhook.js keeps it), so a green row means verified, not just set.
    t(async () => { if (!d) return { lastAt: 0 }; const r = await d.prepare("SELECT at, value FROM cache WHERE key = 'webhook_ok'").first(); return { lastAt: r?.at ?? 0, type: r?.value ?? '' }; }),
    // Directive 22 §2.3: heatmap continuity, today: minutes of open screens with no gap, with short gaps carried over, with a longer gap.
    t(async () => { if (!d) throw new Error('no database'); const day = new Date().toISOString().slice(0, 10);
      const n = Object.fromEntries(((await d.prepare("SELECT key, n FROM tally WHERE day = ? AND kind = 'heat'").bind(day).all()).results ?? []).map((r) => [r.key, Number(r.n)]));
      return { continuous: n.continuous || 0, stitched: n.stitched || 0, gap: n.gap || 0 }; }),
  ]);
  // 2026-12-21: when the daily renewal job last worked and failed, and the model that answered Astraeus's last question.
  const jobs = d ? Object.fromEntries(((await d.prepare("SELECT key, at, value FROM cache WHERE key IN ('cron_renewals_ok', 'cron_renewals_bad', 'cron_cohorts_bad', 'ai_model')").all().catch(() => ({}))).results ?? []).map((r) => [r.key, { at: r.at, note: r.value }])) : {};
  return json({ at: Date.now(), jobs, stripe: stripeCheck, checkout, webhookSeen, heat, webhook: !!env.STRIPE_WEBHOOK_SECRET, cohorts: cohort, members, ai: !!env.ANTHROPIC_API_KEY,
    review: { on: s.review_on === 'on', until: s.review_until || '' }, database: !!d });
}

export async function onRequest({ request, env, params }) {
  const m = await readMember(request, env);
  if (!m.ok || !m.owner) return json({ error: 'The back office is for the owner. Sign in with the owner email and password.' }, 401);
  const route = (Array.isArray(params.path) ? params.path : [params.path ?? '']).join('/'), url = new URL(request.url), method = request.method;
  try {
    if (route === 'overview' && method === 'GET') return await overview(env, request);
    if (route === 'members' && method === 'GET') return await members(env, url);
    if (route === 'members' && method === 'POST') return await memberAction(env, request);
    if (route === 'flags' && ['GET', 'POST'].includes(method)) return await flags(env, request);
    if (route === 'usage' && method === 'GET') return await usage(env);
    if (route === 'settings' && method === 'GET') return json({ settings: await settings(env), defaults: DEFAULTS });
    if (route === 'settings' && method === 'POST') return await saveSettingsRoute(env, request);
    if (route === 'activity' && method === 'GET') return await activity(env, url);
    if (route === 'engagement' && method === 'GET') return await engagement(env);
    if (route === 'etf' && method === 'GET') return await etfStatus(env);
    if (route === 'etf' && method === 'POST') return await etfSave(env, request);
    if (route === 'etf-sync' && method === 'POST') {   // 2026-12-09: Sync now: the asset chosen (one at a time: SoSoValue allows 20 requests a minute)
      if (!env.SOSO_API_KEY) return json({ error: 'Add the SOSO_API_KEY secret in Cloudflare first (free key: sosovalue.com/developer/dashboard).' }, 400);
      const { asset } = await request.json().catch(() => ({}));
      const out = [await etfSync(env, { asset: ['btc', 'eth', 'sol'].includes(asset) ? asset : 'btc', force: true })];
      await audit(env, 'etf', 'sync', out.map((o) => `${o.asset || ''} ${o.ok ? `${o.days} days to ${o.last}` : o.error || o.skipped}`).join('; '));
      return json({ results: out });
    }
    if (route === 'bot' && method === 'GET') return await botTelemetry(env);
    if (route === 'algo' && method === 'GET') return await algoReport(env);
    if (route === 'health' && method === 'GET') return await systemHealth(env);
    return json({ error: 'Not found.' }, 404);
  } catch (err) {
    console.error('office', route, err);
    return json({ error: `Something failed: ${err.message}` }, 500);
  }
}
