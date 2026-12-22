// Ryuu Capital (2026-12-06): the site's own records, in a Cloudflare D1 database bound as RYUU_DB: accounts (email + password), access the
// owner grants or pauses in the back office, site settings, Astraeus usage and the back office's activity log. The tables are made on first
// use, so binding an empty database is the whole setup. Without the binding, password sign-in and the back office's records are off and
// everything else works as before (Stripe alone decides membership). access: 'stripe' (Stripe decides) or 'granted' (free access to `until`,
// or for good when it is empty); paused = 1: no access at all, whatever the rest says (the owner paused the account).

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, pass TEXT, customer TEXT, subscription TEXT,
    access TEXT NOT NULL DEFAULT 'stripe', until INTEGER, paused INTEGER NOT NULL DEFAULT 0, note TEXT, created INTEGER NOT NULL, last_login INTEGER)`,
  'CREATE INDEX IF NOT EXISTS users_customer ON users (customer)',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS ai_usage (day TEXT NOT NULL, who TEXT NOT NULL, questions INTEGER NOT NULL DEFAULT 0, tin INTEGER NOT NULL DEFAULT 0,
    tout INTEGER NOT NULL DEFAULT 0, tcache INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, who))`,
  'CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT)',
  // Usage (2026-12-06, /api/ping): one row per person per day (pings, last seen, the device kind), counts per day of markets opened, panels
  // used, pages and Academy lessons, and the time before which a person's sign-ins were revoked from the back office. No IPs, no page contents.
  `CREATE TABLE IF NOT EXISTS pings (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL, device TEXT, member INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, who))`,
  'CREATE TABLE IF NOT EXISTS tally (day TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, key))',
  'CREATE TABLE IF NOT EXISTS revoked (who TEXT PRIMARY KEY, before INTEGER NOT NULL)',
  // ETF flows (2026-12-07): daily US spot ETF net flows in US$ millions, pasted by the owner from Farside Investors (credited where shown).
  'CREATE TABLE IF NOT EXISTS etf (asset TEXT NOT NULL, day TEXT NOT NULL, total REAL, funds TEXT, PRIMARY KEY (asset, day))',
  // Farside's all-time cumulative (its Total row) as of the latest day pasted.
  'CREATE TABLE IF NOT EXISTS etf_cum (asset TEXT PRIMARY KEY, asof TEXT NOT NULL, total REAL, funds TEXT)',
  // 2026-12-09: the last automatic sync per asset (SoSoValue, functions/_lib/etf-sync.js): when, whether it worked and what it said.
  'CREATE TABLE IF NOT EXISTS etf_sync (asset TEXT PRIMARY KEY, at INTEGER NOT NULL, ok INTEGER NOT NULL, note TEXT)',
  // Invites (2026-12-07): the live single-use setup link per person (nonce), when the last invite email went out and what Resend answered.
  'CREATE TABLE IF NOT EXISTS invites (email TEXT PRIMARY KEY, nonce TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER, sent INTEGER, sent_ok INTEGER, sent_err TEXT)',
  // Liquidations (2026-12-07, directive 12 §1.4): OKX perpetual liquidations in 10-minute slots (US$ of longs and shorts closed), collected
  // as /api/stress is read; liq_state keeps the newest one counted and since when the record has no gaps. Rows older than 25 hours are dropped.
  'CREATE TABLE IF NOT EXISTS liq (coin TEXT NOT NULL, slot INTEGER NOT NULL, long REAL NOT NULL DEFAULT 0, short REAL NOT NULL DEFAULT 0, PRIMARY KEY (coin, slot))',
  // Last good answers from rate-limited public sources (BLS figures for the calendar), served when the source refuses.
  'CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, at INTEGER NOT NULL, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS liq_state (coin TEXT PRIMARY KEY, newest INTEGER NOT NULL DEFAULT 0, since INTEGER NOT NULL DEFAULT 0, lock INTEGER NOT NULL DEFAULT 0)',
  // Subscriptions (2026-12-08, directive 16 §2.1): each Stripe subscription's start date, and which compliance emails went out (the 6-monthly
  // renewal reminder, the cancellation confirmation and the end-of-contract notice), so none is sent twice.
  `CREATE TABLE IF NOT EXISTS subs (subscription TEXT PRIMARY KEY, customer TEXT, email TEXT, started INTEGER, status TEXT, reminded INTEGER,
    reminders INTEGER NOT NULL DEFAULT 0, cancel_mail INTEGER, end_mail INTEGER, updated INTEGER)`,
  // A member's own saved things (sprint 4): tracked wallets, Trade Journal entries and the terminal workspace. `who` is readMember's id.
  'CREATE TABLE IF NOT EXISTS member_data (who TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (who, kind, key))',
  // Directive 20 §6 (2026-12-08): the owner's bot telemetry (functions/api/bot/telemetry.js), one JSON report per row, 7 days kept.
  'CREATE TABLE IF NOT EXISTS bot_telemetry (at INTEGER PRIMARY KEY, body TEXT NOT NULL)',
  // 2026-12-20: the Algo desk's hourly paper equity (functions/api/algo/report.js; the latest full report sits in cache as algo_report).
  'CREATE TABLE IF NOT EXISTS algo_hist (at INTEGER PRIMARY KEY, v2 REAL, r050 REAL, r100 REAL)',
  // Directive 21 §5.2: the server-side Smart Money & Cohorts cache (functions/_lib/cohorts.js).
  'CREATE TABLE IF NOT EXISTS cohort_pos (a TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS cohort_ord (a TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS cohort_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  // 2026-12-21: 40 wallets to a row (the every-minute job wrote one row each).
  'CREATE TABLE IF NOT EXISTS cohort_pack (slot INTEGER PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL)',
  // 2026-12-21: Stripe checkouts already turned into access (at), and when their return link signed a browser in (used).
  'CREATE TABLE IF NOT EXISTS checkouts (id TEXT PRIMARY KEY, at INTEGER, used INTEGER)',
  // 2026-12-22: sign-ins ended by Sign out (functions/_lib/member.js, sessionId), kept until every copy of the cookie has run out.
  'CREATE TABLE IF NOT EXISTS ended (sid TEXT PRIMARY KEY, at INTEGER NOT NULL)',
  // Emailed links that were opened (each works once), and counters that run out (sign-in emails per address and per connection).
  'CREATE TABLE IF NOT EXISTS used_links (n TEXT PRIMARY KEY, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)',
  // What the owner should look at (Back Office, Overview): refunds, disputes, a monthly plan still running beside Lifetime. ref: once each.
  `CREATE TABLE IF NOT EXISTS flags (id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, kind TEXT NOT NULL, email TEXT,
    customer TEXT, detail TEXT, done INTEGER)`,
];
/** What happened to saved work under id `who`. what 'from:<other id>': its work was copied, up to the change made at `at`.
 *  what 'gone:<kind>:<key>': the member deleted that item at `at`, so an older copy never comes back. */
export const WORK_LOG = 'CREATE TABLE IF NOT EXISTS work_log (who TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, what))';
// Columns added to tables that already exist (each fails harmlessly once it is there).
const MIGRATE = [
  'ALTER TABLE users ADD COLUMN display_name TEXT',   // directive 16 §1: "What should we call you?"
  // 2026-12-21. who: the account's one permanent id for saved work and chat, whatever its plan becomes. email_ok: empty for accounts made
  // before this date (trusted), 0 until the email is confirmed by a link, then when. born: the checkout that made the account.
  'ALTER TABLE users ADD COLUMN who TEXT', 'ALTER TABLE users ADD COLUMN email_ok INTEGER', 'ALTER TABLE users ADD COLUMN born TEXT',
  'ALTER TABLE subs ADD COLUMN due_mail INTEGER', 'ALTER TABLE ai_usage ADD COLUMN tcw INTEGER NOT NULL DEFAULT 0',
  // Saved work brought together under an account's permanent id (functions/_lib/member.js). Here, not in SCHEMA: if it cannot be made, only
  // the bringing together waits; the site and sign-in go on.
  WORK_LOG,
];

let ready = null;
/** The database with its tables made, or null when RYUU_DB is not bound. */
export async function db(env) {
  if (!env.RYUU_DB) return null;
  ready ??= env.RYUU_DB.batch(SCHEMA.map((s) => env.RYUU_DB.prepare(s)))
    .then(() => Promise.all(MIGRATE.map((s) => env.RYUU_DB.prepare(s).run().catch(() => null))))
    .catch((e) => { ready = null; throw e; });
  await ready;
  return env.RYUU_DB;
}

// ---- settings ----
export const DEFAULTS = {
  astraeus: 'soon',           // 'on' | 'soon': with 'soon' members see "coming soon"; the owner can always use it (to try it before launch)
  ai_daily_limit: '30',
  ai_effort: 'medium',        // 'medium' | 'high'
  // 2026-12-21: questions per member per month, and the US$ a day after which Astraeus rests until 00:00 UTC. 0: no limit. The owner is exempt.
  ai_month_limit: '0', ai_day_spend: '0',
  chat_keep_days: '0',        // desk chat messages older than this are deleted by the daily job; 0: kept
  terminal_paywall: 'on',     // 'on': the terminal is members-only (directive 18 default); 'off': anyone can open it. Back office, Overview.
  alerts_access: 'members',   // Astraeus Alerts in the terminal: 'members' or 'everyone'
  announce_on: 'off', announce_text: '', announce_level: 'info', announce_link: '',
  hero_video: '',
  // Directive 16 §2.2: who runs the site, shown in every page's footer (UK E-Commerce Regulations). Empty fields are left out.
  biz_name: '', biz_number: '', biz_address: '', support_email: 'support@ryuucapital.xyz',
  // Directive 16 §4: the product review link (/review/<token>): a read-only member view for an outside reviewer. Off, or past review_until,
  // and the link and every session it opened stop working at once. REVIEW_LINK = off in Cloudflare is a kill switch over all of it.
  review_on: 'off', review_token: '', review_until: '',          // directive 15 §1.1: the homepage's demo video (MP4/WebM, https:// or a /path on this site); empty: the live desk
  academy_videos: '{}',     // Academy video per module or lesson id: JSON { foundations: 'https://…', … } (MP4, YouTube, Loom, Cloudflare Stream)
  // Feature switches (V5 §6): who sees each module: 'everyone' | 'members' | 'owner' (testing) | 'off'. No VIP tier: membership has it all.
  flag_news: 'everyone', flag_flows: 'everyone', flag_desk: 'everyone', flag_outlook: 'everyone', flag_chart2: 'everyone', flag_etf: 'everyone', flag_cohorts: 'everyone',
  // Directives 18/19 (2026-12-08): the homepage tour video, the cohorts page's Hyperliquid open-data card, and the terminal's Venue Mixer,
  // Visual Tape and footprint Per-Venue / Aggregate switch.
  flag_tour: 'everyone', flag_hlopen: 'everyone', flag_mixer: 'everyone', flag_vtape: 'everyone', flag_fpvenues: 'everyone', flag_longtf: 'everyone', flag_vhealth: 'everyone', flag_palign: 'everyone', flag_yearvp: 'everyone', flag_xstrip: 'everyone', flag_leadlag: 'everyone', flag_ordsize: 'everyone', flag_iceberg: 'everyone', flag_persist: 'everyone',
  // Directive 20 (2026-12-08): the Clean Chart's cohort layers, Astraeus's Neural Core, the Read This Chart committee and the Academy's
  // Socratic drill.
  flag_cohortchart: 'everyone', flag_orb: 'everyone', flag_committee: 'everyone', flag_drill: 'everyone',
  // Ryuu (2026-12-14): Key walls on the heatmap (the largest persistent walls, labelled), and the heatmap's look for a browser that has not chosen
  // one: 'thermal-walls' (Thermal, only walls lit), 'thermal', 'ryuu' or 'classic'. A change reaches every browser once (src/app/heat-default.ts).
  flag_walls: 'everyone', heat_default: 'thermal-walls',
  // Ryuu (2026-12-15, owner): wallet bubbles on the chart (tracked wallets' positions at their entry, by profit tier) and the /wallet page.
  flag_wbubbles: 'everyone',
  flag_wliqs: 'everyone',
  // Ryuu (2026-12-15, owner): order-flow signals on the chart (delta divergence, exhaustion; src/app/signals/).
  flag_signals: 'everyone',
  // Ryuu (2026-12-15, owner): news on the chart (src/app/signals/news.ts).
  flag_chartnews: 'everyone',
  flag_breaking: 'everyone',
  flag_dom: 'everyone',
  flag_phonebar: 'everyone',
  flag_fptype: 'everyone',
  // Ryuu (2026-12-18, owner): GEX levels from Deribit's BTC options (src/app/gex/).
  flag_gex: 'everyone',
  // Ryuu (2026-12-20, owner): replay steps (bar by bar, ← →), jump to a moment, the Replay button, practice trades and drawings in a replay (src/app/replay/).
  flag_replaypro: 'everyone',
  flag_replayfiles: 'everyone',
  flag_tradfi: 'everyone',
  flag_namedlevels: 'everyone',
  flag_edgetabs: 'everyone',
  flag_levelorders: 'everyone',
  flag_liqcoins: 'everyone',
  flag_dockpanels: 'everyone',
  // Ryuu (2026-12-21, upstream merge): Bar in the status bar arranges the desktop top bar (src/app/bar/), and scripts' tables on the chart (script/table.ts).
  flag_barcustom: 'off',
  flag_scripttables: 'everyone',
  // Ryuu (2026-12-21, owner): the watchlist with every market, OI and volume, My list / Top markets / All, Pin open (src/app/guide/watchlist-pane.ts).
  flag_watchlist: 'everyone',
  flag_workspaces: 'everyone',
  flag_nodes: 'everyone',
  flag_bigabsorb: 'everyone',
  // Ryuu (2026-12-18, owner): the slim top bar (styles.css) and the Radar in the Pulse box (guide/radar.ts).
  flag_slimbar: 'everyone',
  flag_radar: 'everyone',
  flag_levels: 'everyone',
  // Ryuu (2026-12-17, owner): the Pulse box on the toolbar (market pulse strip and mood gauge; src/app/guide/pulse.ts).
  flag_pulse: 'everyone',
  flag_chartsync: 'everyone',
  // Ryuu (2026-12-15, owner): Book check, exchanges' own books beside the heatmap's (src/app/bookcheck/).
  flag_bookcheck: 'everyone',
  // Ryuu (Epic 4, 2026-12-15): Member Desk Chat, /chat and the terminal's Chat tab (functions/api/chat.js). Visitors never get messages.
  flag_chat: 'members',
  // Ryuu (2026-12-17): chat notifications: unread counts, mention/reply pop-ups, opt-in browser alerts, per-channel mute, sound (off by default).
  flag_chatnotify: 'members',
  // Ryuu (2026-12-14, owner): the free public chart (/chart) for anyone who is not a member, its data held back by free_delay minutes, with a
  // notice and the upgrade to live. 'off': /chart is members-only like the rest of the terminal.
  // Ryuu (2026-12-20, owner): delayed 15 minutes, and about half of the chart's tools free ('half': every average and oscillator, volume
  // profile, key levels, the order-book heatmap and the drawing tools; 'basic': candles, volume, EMA and SMA only). src/app/guide/clean-chart.ts.
  free_chart: 'on', free_delay: '15', free_tools: 'half',
  // Directive 21 §6.1: the access switch per product (everyone, members, hidden), read by functions/_middleware.js.
  // Directive 21 §6.2-6.3: the homepage's media and text, its section switches, and the Academy editor (lesson id -> {title, note, video, vtt, status}).
  tour_poster: '', hero_title: '', hero_lead: '', academy_cms: '{}', bot_control: '{}', flag_home_desk: 'everyone', flag_home_membership: 'everyone', flag_home_faq: 'everyone',
  // Front page redesign (2026-12-20): the exchanges strip, the feature spotlight and the 'Built to be checked' row, each switchable.
  flag_home_venues: 'everyone', flag_home_features: 'everyone', flag_home_trust: 'everyone',
  // Directive 22 §1.1 (2026-12-09): the membership price shown on every page (US dollars) and the Stripe Payment Link the join page's Pay
  // button opens. Set together in the back office (Site tab): saving checks with Stripe that the link charges exactly this price each month.
  price_usd: '45', pay_link: 'https://buy.stripe.com/aFa6oG3Jj6pp49H3MtbjW02',
  // Directive 23 (2026-12-09): the Lifetime membership (one payment, access that does not expire) and Stripe Price IDs for both plans.
  // With a Price ID the join page opens a Stripe Checkout Session made by /api/checkout (the buyer's name and the waiver go into its
  // metadata); without one it falls back to that plan's Payment Link. Lifetime is offered once it has a Price ID or a Payment Link.
  price_life_usd: '450', pay_link_life: 'https://buy.stripe.com/3cIbJ00x72996hPgzfbjW01', price_id_month: '', price_id_life: '',
  // Ryuu (2026-12-10): Sign-in security. A member without a password sets one before any member page; the "I am human" check (Turnstile)
  // on sign-in, password sign-in and checkout, with its public site key (the secret is TURNSTILE_SECRET in Cloudflare).
  password_first: 'on', turnstile_on: 'off', turnstile_site_key: '',
  gate_cohorts: 'everyone', gate_academy: 'members', gate_etf: 'everyone', gate_screener: 'everyone', gate_whales: 'everyone', gate_markets: 'everyone', gate_flows: 'everyone',
};
let cached = null, cachedAt = 0;
const LAST_GOOD = new Request('https://ryuu-cache.internal/settings-last-good');
/** All settings (defaults filled in), cached for 30 seconds per worker. */
export async function settings(env) {
  if (cached && Date.now() - cachedAt < 30_000) return cached;
  const out = { ...DEFAULTS, _db: false };
  try {
    const d = await db(env);
    if (d) {
      out._db = true;
      for (const r of (await d.prepare('SELECT key, value FROM settings').all()).results ?? []) if (r.key in DEFAULTS) out[r.key] = r.value;
    }
  } catch (e) {
    // The database is unreachable: the owner's last known choices, not the built-in ones (2026-12-21).
    console.error('settings', e);
    const kept = cached?._db ? cached : await globalThis.caches?.default.match(LAST_GOOD).then((r) => r?.json()).catch(() => null);
    cached = kept ? { ...DEFAULTS, ...kept } : out; cachedAt = Date.now();
    return cached;
  }
  if (out._db) await globalThis.caches?.default.put(LAST_GOOD, new Response(JSON.stringify(out), { headers: { 'Cache-Control': 'max-age=604800' } })).catch(() => {});
  cached = out; cachedAt = Date.now();
  return out;
}
export async function saveSettings(env, patch) {
  const d = await db(env); if (!d) throw new Error('no database');
  const rows = Object.entries(patch).filter(([k]) => k in DEFAULTS);
  if (rows.length) await d.batch(rows.map(([k, v]) => d.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, String(v))));
  cached = null;
}

export async function audit(env, action, target = '', detail = '') {
  try { const d = await db(env); if (d) await d.prepare('INSERT INTO audit (at, action, target, detail) VALUES (?, ?, ?, ?)').bind(Date.now(), action, target, String(detail).slice(0, 500)).run(); }
  catch (e) { console.error('audit', e); }
}

/** Counts one use of `k` and answers whether it is still within `max` per `ms`. Without a database nothing is counted. */
export async function within(d, k, max, ms, now = Date.now()) {
  if (!d) return true;
  const r = await d.prepare(`INSERT INTO limits (k, n, until) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET
    n = CASE WHEN limits.until <= ?3 THEN 1 ELSE limits.n + 1 END, until = CASE WHEN limits.until <= ?3 THEN ?2 ELSE limits.until END RETURNING n`).bind(k, now + ms, now).first();
  return (r?.n ?? 1) <= max;
}

/** Something for the owner to look at (Back Office, Overview), once per `ref`. */
export async function flag(d, ref, kind, { email = '', customer = '', detail = '' } = {}) {
  if (d) await d.prepare('INSERT OR IGNORE INTO flags (ref, at, kind, email, customer, detail) VALUES (?, ?, ?, ?, ?, ?)').bind(ref, Date.now(), kind, normEmail(email), customer || null, String(detail).slice(0, 300)).run();
}

// ---- passwords (PBKDF2-SHA256, 100,000 rounds: the most Cloudflare Workers allow) ----
const ROUNDS = 100_000;
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(password, salt, rounds) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, k, 256));
}
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ROUNDS}$${b64(salt)}$${b64(await derive(password, salt, ROUNDS))}`;
}
/** Whether `password` matches `stored`; with nothing stored it still does the work, so a wrong email takes as long as a wrong password. */
export async function verifyPassword(password, stored) {
  const [kind, rounds, salt, hash] = String(stored || 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$').split('$');
  if (kind !== 'pbkdf2') return false;
  const got = await derive(password, unb64(salt), Number(rounds) || ROUNDS);
  const want = hash ? unb64(hash) : new Uint8Array(32);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return diff === 0 && !!hash;
}
/** What is wrong with a new password, or '' when it is fine. */
export function passwordProblem(p) {
  if (typeof p !== 'string' || p.length < 10) return 'Use at least 10 characters.';
  if (p.length > 200) return 'That password is too long.';
  if (!/[A-Za-z]/.test(p) || !/[^A-Za-z]/.test(p)) return 'Mix letters with numbers or symbols.';
  return '';
}

// ---- the owner ----
// The owner's email is kept here only as a fingerprint (the repository is public); OWNER_EMAIL in Cloudflare overrides it.
const OWNER_EMAIL_SHA256 = '340e93285eeddfe5ae8962fa9edae70b771b8109e48931d56b13775d92e8346c';
/** An email's fingerprint, as kept above. */
export async function emailPrint(email) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ryuu-owner-email:${String(email || '').trim().toLowerCase()}`)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function isOwnerEmail(env, email) {
  const e = String(email || '').trim().toLowerCase();
  if (env.OWNER_EMAIL) return e === String(env.OWNER_EMAIL).trim().toLowerCase();
  return (await emailPrint(e)) === OWNER_EMAIL_SHA256;
}

/** Constant-time comparison of two strings (through their SHA-256). */
export async function sameText(a, b) {
  const h = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s))));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** A display name as typed ("What should we call you?"), tidied: letters, digits, spaces and . ' - only, at most 32 characters; '' when none. */
export function cleanName(v) {
  return String(v ?? '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} .'\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 32).trim();
}

export const normEmail = (e) => String(e || '').trim().toLowerCase();
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;

/** Whether a granted user's free access is current. */
// access 'lifetime' (directive 23): a paid one-time Lifetime membership, no end date.
export const grantCurrent = (u, now = Date.now()) => !!u && !u.paused && (u.access === 'lifetime' || (u.access === 'granted' && (!u.until || u.until > now)));

// Directive 25 §2 (2026-12-09): the access switch per product. 'full': open to everyone, nothing held back. 'preview': everyone sees a
// limited live preview (the rest blurred under Become a Member / Sign In); members see it all. 'members': members only. 'hidden': a
// maintenance page for everyone but the owner. For the four products with a preview (Smart Money & Cohorts, Spot ETF Flows, Market
// Screener, Whale Tracker) the stored value 'everyone' means the public preview; for the others it means fully open.
export const PREVIEWABLE = new Set(['gate_cohorts', 'gate_etf', 'gate_screener', 'gate_whales']);
export function gateMode(s, key) {
  const v = String(s?.[key] || 'members');
  if (v === 'everyone') return PREVIEWABLE.has(key) ? 'preview' : 'full';
  return ['full', 'preview', 'members', 'hidden'].includes(v) ? v : 'members';
}
