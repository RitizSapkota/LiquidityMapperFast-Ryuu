// Ryuu Capital (2026-12-05): the terminal, the member area and the Academy are for paying members only. Everyone else is sent to sign in
// (pages) or refused (files the pages load). The landing page, join, sign-in, welcome, and terms stay public; the licences page is for members (owner, 2026-12-10).
import { readMember, clearCookie, knownBrowser, knownCookie, reviewCookie, sessionHint } from './_lib/member.js';
import { db, settings, DEFAULTS, gateMode } from './_lib/db.js';
import { lifeOffered } from './_lib/stripe.js';
import { rulePath } from './_lib/path.js';

const TERMINAL = /^\/terminal(\/|$)/;
// The terminal build carries short drafts of these three pages: the site's own are the ones that count (2026-12-21).
const LEGAL = /^\/terminal\/(terms|privacy|refunds)(\/index)?(\.html)?\/?$/;
// Open on purpose, and linked from nowhere: the licence notice that goes with the terminal's code.
const NOTICE = /^\/terminal\/licenses(\/index)?(\.html)?\/?$/;
const PROTECTED = [/^\/licen[cs]es(\.html)?\/?$/, /^\/members(\.html)?\/?$/, /^\/discord(\.html)?\/?$/, /^\/chat(\.html)?\/?$/, /^\/account(\.html)?\/?$/];
// Directive 21 §5-6 (2026-12-09): the owner's access switch per product (Back Office, Access): everyone, members only, or hidden (a
// maintenance page; the owner still sees it). Smart Money & Cohorts and the Academy are members-only unless the owner opens them.
// Each gate covers the page, the script it runs and its API, so a locked tool cannot be read around the page.
const GATES = [
  ['gate_cohorts', [/^\/cohorts(\.html)?\/?$/, /^\/intelligence\/cohorts\/?$/, /^\/assets\/cohorts\.js$/, /^\/api\/cohorts(\/|$)/, /^\/data\/cohorts\.json$/, /^\/wallet(\.html)?\/?$/, /^\/assets\/wallet\.js$/], 'Smart Money & Cohorts'],
  ['gate_academy', [/^\/academy(\.html)?\/?$/, /^\/assets\/academy(-lessons)?\.js$/], 'Ryuu Academy'],
  ['gate_etf', [/^\/etf(\.html)?\/?$/, /^\/assets\/etf\.js$/], 'Spot ETF Flows'],
  ['gate_screener', [/^\/screener(\.html)?\/?$/], 'Market Screener'],
  ['gate_whales', [/^\/whales(\.html)?\/?$/], 'Whale Tracker'],
  ['gate_markets', [/^\/markets(\.html)?\/?$/, /^\/assets\/markets\.js$/], 'Markets Overview'],
  ['gate_flows', [/^\/flows(\.html)?\/?$/], 'Live Money Flow'],
];
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function gatePage(name, hidden) {
  const body = hidden
    ? `<h1>${esc(name)} is being updated.</h1><p>It is back shortly. Everything else on Ryuu Capital is open as usual.</p><p><a class="btn btn-primary" href="/">Back to the homepage</a></p>`
    : `<span class="eyebrow">Members</span><h1>${esc(name)} is for members.</h1><p>It is part of the Ryuu Capital membership, with the terminal, the private Discord and the Academy.</p><p><a class="btn btn-primary" href="/join">Become a member</a> <a class="btn btn-ghost" href="/signin?next=${encodeURIComponent('/')}">Member sign in</a></p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(name)} · Ryuu Capital</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/site.css"></head><body><main class="wrap" style="min-height:70vh;display:grid;place-items:center"><div class="plan" style="max-width:520px;text-align:left">${body}</div></main></body></html>`;
}
// The back office: the owner only, with every script of its own (assets/office.js and any assets/office-*.js).
const OFFICE = [/^\/office(\.html)?\/?$/, /^\/assets\/office(-[^/]*)?\.js$/];
// Directive 18 §2 (2026-12-08): the terminal is members-only (or a valid review link) by default, with no public preview. The owner can
// open it to everyone from the back office (Overview, Terminal access: Public); a Cloudflare variable TERMINAL_PAYWALL = on forces the lock.

// Directive 21 §7.4-7.5 (2026-12-09): the member product, the back office and the API refuse AI crawlers and scraping tools (robots.txt
// asks them politely; this enforces it), and the API refuses writes posted from another website. Webhooks and the cron calls are exempt:
// they come from Stripe, the bot and our own Workers, signed or harmless.
const PRIVATE = /^\/(terminal|academy|cohorts|wallet|intelligence|office|owner|members|account|discord|chat|review|api|data\/cohorts)(\/|\.|$)|^\/assets\/(academy|cohorts|wallet|office)/;
const EXEMPT = /^\/api\/(stripe-webhook|bot\/telemetry|cron\/)/;
const BOTS = /GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-Web|Claude-User|Claude-SearchBot|anthropic-ai|CCBot|PerplexityBot|Perplexity-User|Bytespider|Amazonbot|Applebot-Extended|cohere-ai|Diffbot|meta-externalagent|FacebookBot|ImagesiftBot|Omgili|Timpibot|YouBot|HeadlessChrome|PhantomJS|Scrapy|python-requests|aiohttp|Go-http-client|node-fetch|axios\//i;

// 2026-12-22: who may show a page of ours in a frame: this site only (the terminal's tabs, the second chart). And what a page may load: reported
// in the browser's console for now, not enforced (Content-Security-Policy-Report-Only). The terminal reads the exchanges' public feeds and any
// address a member sets for their own alerts, so connections are held to https and wss, not to a list. A page's own inline scripts carry a
// number made for that one answer.
const pagePolicy = (nonce) => ["default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' data: https://fonts.gstatic.com", "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:", "connect-src 'self' https: wss:", "worker-src 'self' blob:", "manifest-src 'self'",
  "frame-src 'self' https://challenges.cloudflare.com https://www.youtube-nocookie.com https://www.loom.com https://iframe.videodelivery.net https://*.cloudflarestream.com",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
const isPage = (res) => (res.headers.get('Content-Type') || '').includes('text/html');
export async function onRequest(context) {
  const nonce = newNonce(), res = await draw(context, nonce);
  if (!isPage(res)) return res;
  const r = new Response(res.body, res);
  r.headers.set('X-Frame-Options', 'SAMEORIGIN');
  r.headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  r.headers.set('Content-Security-Policy-Report-Only', pagePolicy(nonce));
  return r;
}

// Directive 22 §1.2-1.1 (2026-12-09): every HTML page is drawn for who is looking, on the server, so the header never flips between
// signed-in and signed-out while pages load: <html data-auth="owner|member|review|out">, parts marked data-auth-show="in|out|owner"
// shown or hidden, and the shared terminal link (a[data-terminal-cta]) opening the terminal for members and /join for everyone else.
// The membership price (Back Office, Site tab) fills every [data-member-price] and the join page's Pay link (a[data-pay]).
// The page is then private to this browser (no shared cache, no revalidation against another session's copy).
async function draw(context, nonce) {
  const { request } = context;
  const html = request.method === 'GET' && (request.headers.get('Accept') || '').includes('text/html');
  if (!html) return route(context);
  // A conditional request would let the browser reuse a copy drawn for a different session: ask for the full page.
  const h = new Headers(request.headers); h.delete('If-None-Match'); h.delete('If-Modified-Since');
  const plain = new Request(request, { headers: h });
  const res = await route({ ...context, request: plain, next: (r) => context.next(r ?? plain) });
  if (!(res.headers.get('Content-Type') || '').includes('text/html') || !res.body) return res;
  const [who, s] = await Promise.all([sessionHint(request, context.env), settings(context.env)]);
  const signedIn = who !== 'out';
  const price = `$${s.price_usd || DEFAULTS.price_usd}`;
  // Directive 25 §1.1: parts for the other kind of visitor are removed from the page, not hidden: the owner's Back Office link is never
  // in a visitor's or a member's page at all, and a stale stylesheet cannot show both headers at once.
  const show = (el) => {
    const v = el.getAttribute('data-auth-show');
    const on = v === 'in' ? signedIn : v === 'out' ? !signedIn : v === 'owner' ? who === 'owner' : v === 'member' ? signedIn && who !== 'owner' : true;
    if (on) el.removeAttribute('hidden'); else el.remove();
  };
  const access = res.headers.get('X-Ryuu-Access');
  const out = new HTMLRewriter()
    .on('html', { element: (el) => {
      el.setAttribute('data-auth', who); if (access) el.setAttribute('data-access', access);
      // The free chart (Ryuu, 2026-12-14): how far behind it runs and the price of going live, for its notice (src/app/delayed.ts).
      if (access === 'delayed') { el.setAttribute('data-delay', /^\d{1,2}$/.test(s.free_delay || '') ? s.free_delay : DEFAULTS.free_delay); el.setAttribute('data-price', price); el.setAttribute('data-free-tools', ['basic', 'half'].includes(s.free_tools) ? s.free_tools : DEFAULTS.free_tools); }
    } })
    .on('script', { element: (el) => el.setAttribute('nonce', nonce) })
    .on('[data-auth-show]', { element: show })
    .on('[data-member-price]', { element: (el) => el.setInnerContent(price) })
    // Directive 23: the Lifetime price, and the Lifetime choice shown only while it is on sale (it has a Price ID or a Payment Link).
    .on('[data-price-life]', { element: (el) => el.setInnerContent(`$${s.price_life_usd || DEFAULTS.price_life_usd}`) })
    .on('[data-life]', { element: (el) => { if (lifeOffered(s)) el.removeAttribute('hidden'); else el.setAttribute('hidden', ''); } })
    .on('a[data-pay]', { element: (el) => { if (/^https:\/\/(buy|checkout)\.stripe\.com\//.test(s.pay_link || '')) el.setAttribute('href', s.pay_link); } })
    .on('a[data-terminal-cta]', { element: (el) => { if (signedIn) { el.setAttribute('href', '/terminal/'); el.setInnerContent('Open Ryuu Terminal →'); } } })
    .transform(res);
  const r = new Response(out.body, out);
  if (!/no-store/.test(r.headers.get('Cache-Control') || '')) r.headers.set('Cache-Control', 'private, no-cache');
  r.headers.delete('ETag'); r.headers.delete('Last-Modified'); r.headers.delete('Content-Length'); r.headers.delete('X-Ryuu-Access');
  r.headers.append('Vary', 'Cookie');
  return r;
}

async function route(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  // Every access rule below tests `path`, never url.pathname: an encoded letter must not get round a lock (2026-12-21).
  const path = rulePath(url.pathname);
  if (path === null) return new Response('Bad address.', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  // Ryuu Capital (2026-12-08): the site lives on ryuucapital.xyz only. Cloudflare's own addresses (ryuu-capital.pages.dev and each
  // deployment's <hash>.ryuu-capital.pages.dev) send every page visit there. Only GET and HEAD: a webhook posting to an old address still lands.
  if (url.hostname.endsWith('.pages.dev') && (request.method === 'GET' || request.method === 'HEAD')) {
    return new Response(null, { status: 301, headers: { Location: `https://ryuucapital.xyz${url.pathname}${url.search}`, 'Cache-Control': 'public, max-age=3600' } });
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (!local && PRIVATE.test(path) && !EXEMPT.test(path)) {
    if (BOTS.test(request.headers.get('User-Agent') || '')) return new Response('Forbidden.', { status: 403, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    const origin = request.headers.get('Origin');
    if (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method) && origin && origin !== url.origin)
      return new Response('Cross-site requests are not accepted.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const gate = GATES.find(([, paths]) => paths.some((r) => r.test(path)));
  if (gate) {
    const mode = gateMode(await settings(env), gate[0]);
    // Directive 25 §2: the public preview. Members get everything; anyone else gets the page with <html data-access="preview"> (the
    // page shows its preview and the locked card), the API's preview answer (it checks for itself), and never the full wallet list.
    if (mode === 'preview') {
      const who = await readMember(request, env);
      if (!who.ok && /^\/data\/cohorts\.json$/.test(path)) return new Response('Members only.', { status: 401, headers: { 'Cache-Control': 'no-store' } });
      const served = await next();
      const res = new Response(served.body, served);
      res.headers.set('Cache-Control', 'private, no-store');
      if (!who.ok) res.headers.set('X-Ryuu-Access', 'preview');
      if (who.refresh) res.headers.append('Set-Cookie', who.refresh);
      return res;
    }
    if (mode !== 'full') {
      const who = await readMember(request, env);
      const ok = mode === 'hidden' ? who.ok && who.owner : who.ok;
      if (!ok) {
        const page = request.method === 'GET' && (request.headers.get('Accept') || '').includes('text/html');
        const h = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
        if (!page) return new Response(mode === 'hidden' ? 'Not available.' : 'Members only.', { status: mode === 'hidden' ? 503 : 401, headers: h });
        return new Response(gatePage(gate[2], mode === 'hidden'), { status: mode === 'hidden' ? 503 : 401, headers: { ...h, 'Content-Type': 'text/html; charset=utf-8' } });
      }
      const served = await next();
      const res = new Response(served.body, served);
      res.headers.set('Cache-Control', 'private, no-store');
      if (who.refresh) res.headers.append('Set-Cookie', who.refresh);
      return res;
    }
  }
  const office = OFFICE.some((r) => r.test(path));
  // The terminal's pages (/terminal/, its second chart, framed pages and any page folder) are locked; its code files (open source) load
  // for everyone. A page is an address ending in .html or without a file ending.
  const legal = path.match(LEGAL);
  if (legal) return new Response(null, { status: 301, headers: { Location: `${url.origin}/${legal[1]}`, 'Cache-Control': 'public, max-age=3600' } });
  const termPage = TERMINAL.test(path) && !NOTICE.test(path) && (path.endsWith('.html') || !/\.[a-z0-9]+$/.test(path));
  const terminal = termPage && (env.TERMINAL_PAYWALL === 'on' || (await settings(env)).terminal_paywall !== 'off');
  const locked = office || terminal || PROTECTED.some((r) => r.test(path));
  if (!locked) return next();

  let member = await readMember(request, env);
  // Directive 16 §4: ?review=<token> on a member page opens a read-only review session (the link from /review/<token> keeps it on every
  // page, for a reviewer whose browser does not keep cookies). Never the back office: that needs the owner's own sign-in.
  const rv = url.searchParams.get('review');
  if (!member.ok && rv && !office) {
    const cookie = await reviewCookie(env, rv).catch(() => null);
    if (cookie) member = { ok: true, review: true, refresh: cookie };
  }
  if (member.ok && (!office || member.owner)) {
    // Ryuu (2026-12-10): password first. A member page opened by a member with no password yet goes to the account page to set one,
    // then on to where they were going. The ryuu_pw cookie (set once the account page sees a password) keeps this to one look-up.
    const html = request.method === 'GET' && (request.headers.get('Accept') || '').includes('text/html');
    if (html && !member.owner && !member.review && !/^\/account(\.html)?\/?$/.test(path) && !/(^|;\s*)ryuu_pw=1/.test(request.headers.get('Cookie') || '')
      && (await settings(env)).password_first !== 'off' && await noPassword(env, member)) {
      const to = new URL('/account', url.origin); to.searchParams.set('first', '1'); to.searchParams.set('next', url.pathname + url.search);
      return new Response(null, { status: 302, headers: { Location: to.toString(), 'Cache-Control': 'no-store', ...(member.refresh ? { 'Set-Cookie': member.refresh } : {}) } });
    }
    // Ryuu (2026-12-15, owner): a member who opens the free chart (/chart, or signs in from it) goes straight into the live terminal.
    if (html && path.startsWith('/terminal') && url.searchParams.get('free') === '1') {
      return new Response(null, { status: 302, headers: { Location: new URL('/terminal/', url.origin).toString(), 'Cache-Control': 'no-store', ...(member.refresh ? { 'Set-Cookie': member.refresh } : {}) } });
    }
    const served = await next();
    const res = new Response(served.body, served);
    res.headers.set('Cache-Control', 'private, no-store');
    if (member.review) { res.headers.set('Referrer-Policy', 'no-referrer'); res.headers.set('X-Robots-Tag', 'noindex, nofollow'); }
    if (member.refresh) res.headers.append('Set-Cookie', member.refresh);
    // The owner, signed in here since before browsers were remembered (functions/api/login.js).
    if (office && html && !(await knownBrowser(request, env))) res.headers.append('Set-Cookie', await knownCookie(env));
    return res;
  }
  const page = request.method === 'GET' && (request.headers.get('Accept') || '').includes('text/html');
  // Ryuu (2026-12-14, owner): the free public chart. The second chart (/chart, /terminal/?chart=2) opens for anyone who is not a member,
  // drawn behind live by the Back Office's delay (<html data-access="delayed">); the terminal itself stays members-only.
  if (page && !office && /^\/terminal\/?$/.test(path) && url.searchParams.get('chart') === '2' && (await settings(env)).free_chart !== 'off') {
    const served = await next();
    const res = new Response(served.body, served);
    res.headers.set('Cache-Control', 'private, no-store');
    res.headers.set('X-Ryuu-Access', 'delayed');
    if (member.ended) res.headers.append('Set-Cookie', clearCookie);
    return res;
  }
  const headers = { 'Cache-Control': 'no-store' };
  if (member.ended) headers['Set-Cookie'] = clearCookie;
  if (!page) return new Response('Members only.', { status: 401, headers });
  const to = new URL('/signin', url.origin);
  to.searchParams.set('next', url.pathname + url.search + url.hash);
  if (member.ended) to.searchParams.set('ended', '1');
  return new Response(null, { status: 302, headers: { ...headers, Location: to.toString() } });
}

/** Ryuu (2026-12-10): whether a signed-in member has no password yet (looked up by their account's email, or their Stripe customer). */
async function noPassword(env, m) {
  try {
    const d = await db(env);
    if (!d) return false;
    const u = m.email ? await d.prepare('SELECT pass FROM users WHERE email = ?').bind(m.email).first()
      : m.customer && !String(m.customer).startsWith('user:') ? await d.prepare('SELECT pass FROM users WHERE customer = ? ORDER BY pass IS NULL LIMIT 1').bind(m.customer).first() : null;
    return !u?.pass;
  } catch { return false; }
}
