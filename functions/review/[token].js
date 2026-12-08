// Ryuu Capital (2026-12-08, directive 16 §4): GET /review/<token>: the product review link. While the back office's Site tab has the review
// link on (and before its end date), it opens a read-only member session (cookie, 7 days at most) and shows a page that links to every part of
// the product. Member pages carry ?review=<token> too, so a reviewer whose browser keeps no cookies still gets in. The session never opens the
// back office, billing, or any change to an account. Switching the link off, making a new one, or REVIEW_LINK = off in Cloudflare ends it.
import { reviewCookie, reviewUntil } from '../_lib/member.js';
import { settings } from '../_lib/db.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const HEAD = (title) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Ryuu Capital</title><meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#07090e">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/site.css">
<style>.rv{max-width:980px;margin:0 auto;padding:clamp(28px,5vw,64px) 0}.rv h1{font:700 clamp(28px,4vw,42px)/1.1 var(--font-display);margin:12px 0}
.rv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px;margin:18px 0 30px}
.rv-grid a{display:block;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--text);text-decoration:none}
.rv-grid a:hover{border-color:var(--accent)}.rv-grid b{display:block;margin-bottom:4px}.rv-grid small{color:var(--muted);font-size:13px;line-height:1.45}
.rv h2{font:600 13px var(--font-mono);letter-spacing:.18em;text-transform:uppercase;color:var(--accent);margin:26px 0 0}
.rv-note{border:1px solid color-mix(in srgb,var(--accent) 40%,var(--line));border-radius:12px;padding:14px 16px;background:color-mix(in srgb,var(--accent) 6%,transparent)}</style>
</head><body><div class="backdrop" aria-hidden="true"></div><main class="wrap rv">`;

function page(token, until) {
  const m = (path) => `${path}${path.includes('?') ? '&' : '?'}review=${encodeURIComponent(token)}`;   // member pages keep the token
  const card = (href, title, what) => `<a href="${esc(href)}"><b>${esc(title)}</b><small>${esc(what)}</small></a>`;
  const group = (name, cards) => `<h2>${esc(name)}</h2><div class="rv-grid">${cards.join('')}</div>`;
  return `${HEAD('Product review')}
<span class="eyebrow">Ryuu Capital // product review</span>
<h1>Full product review access</h1>
<div class="rv-note"><p style="margin:0">This link opens a <b>read-only member session</b>: every member page, the terminal and the Academy, without a subscription.
It cannot open the back office, billing, or change any account.${until ? ` It works until <b>${esc(new Date(until).toUTCString().slice(0, 16))}</b>.` : ''}
Every link below works on its own too, even in a browser that keeps no cookies.</p></div>
${group('Member product', [
    card(m('/members'), 'Member area', 'The member home: greeting, membership, Manage / Cancel Subscription (disabled in review), Academy and tools'),
    card(m('/terminal/'), 'Ryuu Terminal', 'Live order-book heatmap, liquidations, order flow. Toolbar: Theme (incl. Desk), Clean Chart, Absorption, Footprint, TPO, Astraeus'),
    card(m('/terminal/?chart=2'), 'Second chart (Pro Clean Chart)', 'The independent chart with TPO, sessions and drawings'),
    card(m('/terminal/?app=screener'), 'Market Screener', 'Every perpetual: price, change, volume, open interest, funding'),
    card(m('/academy'), 'Ryuu Academy', '20 lessons in 6 modules, quizzes, drills, calculators and the trade journal'),
    card(m('/etf'), 'Spot ETF Flows', 'Daily BTC, ETH and SOL ETF flows; members see the full history'),
    card(m('/cohorts'), 'Smart Money & Cohorts', 'How the biggest Hyperliquid wallets are positioned'),
  ])}
${group('Public tools', [
    card('/', 'Homepage', 'Hero, live desk, markets overview, pricing, FAQ'),
    card('/markets', 'Markets Overview', 'OI, liquidations, RSI, altcoin season and every perp'),
    card('/whales', 'Whale Tracker', 'Large trades and liquidations, live'),
    card('/heatmap', 'Market Heatmap', 'Coins sized by volume, coloured by change'),
    card('/compare', 'Asset Compare', 'Overlay 2 to 5 coins'),
    card('/returns', 'Historical Returns', 'Year-by-month returns'),
    card('/calendar', 'Economic Calendar', 'CPI, FOMC, jobs report'),
    card('/flows', 'Live Money Flow', 'Large market orders as they happen'),
    card('/tools', 'Position Calculator', 'Size, leverage and liquidation price'),
    card('/integrations', 'Integrations', 'Data sources and connections'),
  ])}
${group('Joining and legal', [
    card('/join', 'Join (checkout)', 'Key facts box, unticked agreement box and "Subscribe & Pay" (UK DMCCA)'),
    card('/terms', 'Terms of Service', 'Access, acceptable use, billing, refunds, liability'),
    card('/privacy', 'Privacy Policy', 'UK GDPR: data, processors, retention, rights, cookies'),
    card('/refunds', 'Cancellation and refunds', 'One-step cancellation; access to the renewal date, no refunds once paid'),
    card('/disclaimer', 'Risk disclaimer', 'Market data and education only: not financial advice'),
    card('/licenses', 'Licences', 'Open-source and data credits'),
  ])}
<p class="fine">Ryuu Capital provides market data, analytical tools and general education only. Nothing here is financial advice. Cryptoassets are high risk.</p>
</main></body></html>`;
}

const closed = () => `${HEAD('Review link')}<span class="eyebrow">Ryuu Capital</span><h1>This review link is not active.</h1>
<p class="muted">It has been switched off, replaced or has expired. Ask the owner for a new one, or <a href="/">visit the homepage</a>.</p></main></body></html>`;

export async function onRequestGet({ request, env, params }) {
  const token = String(params.token || '');
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' };
  const cookie = /^[A-Za-z0-9_-]{24,64}$/.test(token) ? await reviewCookie(env, token).catch(() => null) : null;
  if (!cookie) return new Response(closed(), { status: 404, headers });
  return new Response(page(token, reviewUntil(await settings(env))), { status: 200, headers: { ...headers, 'Set-Cookie': cookie } });
}
