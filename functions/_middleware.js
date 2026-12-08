// Ryuu Capital (2026-12-05): the terminal, the member area and the Academy are for paying members only. Everyone else is sent to sign in
// (pages) or refused (files the pages load). The landing page, join, sign-in, welcome, terms and licences stay public.
import { readMember, clearCookie, reviewCookie } from './_lib/member.js';
import { settings } from './_lib/db.js';

const TERMINAL = /^\/terminal(\/|$)/;
const PROTECTED = [/^\/members(\.html)?\/?$/, /^\/academy(\.html)?\/?$/, /^\/account(\.html)?\/?$/, /^\/assets\/academy(-lessons)?\.js$/];
// The back office: the owner only.
const OFFICE = [/^\/office(\.html)?\/?$/, /^\/assets\/office\.js$/];
// The terminal is free for now (owner's choice, 2026-12-06). To make it members-only: the back office's Site tab ("Terminal: members only"),
// or a Cloudflare variable TERMINAL_PAYWALL = on.

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  // Ryuu Capital (2026-12-08): the site lives on ryuucapital.xyz only. Cloudflare's own addresses (ryuu-capital.pages.dev and each
  // deployment's <hash>.ryuu-capital.pages.dev) send every page visit there. Only GET and HEAD: a webhook posting to an old address still lands.
  if (url.hostname.endsWith('.pages.dev') && (request.method === 'GET' || request.method === 'HEAD')) {
    return new Response(null, { status: 301, headers: { Location: `https://ryuucapital.xyz${url.pathname}${url.search}`, 'Cache-Control': 'public, max-age=3600' } });
  }
  const office = OFFICE.some((r) => r.test(url.pathname));
  // Sprint 4 §2.5: with the paywall on, only the terminal's page is locked. Its code files (open source) load for everyone, and the page
  // itself opens for visitors as the live preview (?preview=1: BTC only, members' tools off, nothing saved; src/app/guide/preview.ts).
  const termPage = TERMINAL.test(url.pathname) && (/^\/terminal\/?$/.test(url.pathname) || url.pathname.endsWith('.html'));
  const terminal = termPage && url.searchParams.get('preview') !== '1' && (env.TERMINAL_PAYWALL === 'on' || (await settings(env)).terminal_paywall === 'on');
  const locked = office || terminal || PROTECTED.some((r) => r.test(url.pathname));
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
    const served = await next();
    const res = new Response(served.body, served);
    res.headers.set('Cache-Control', 'private, no-store');
    if (member.review) { res.headers.set('Referrer-Policy', 'no-referrer'); res.headers.set('X-Robots-Tag', 'noindex, nofollow'); }
    if (member.refresh) res.headers.append('Set-Cookie', member.refresh);
    return res;
  }
  const page = request.method === 'GET' && (request.headers.get('Accept') || '').includes('text/html');
  const headers = { 'Cache-Control': 'no-store' };
  if (member.ended) headers['Set-Cookie'] = clearCookie;
  if (!page) return new Response('Members only.', { status: 401, headers });
  const to = new URL('/signin', url.origin);
  to.searchParams.set('next', url.pathname + url.search + url.hash);
  if (member.ended) to.searchParams.set('ended', '1');
  return new Response(null, { status: 302, headers: { ...headers, Location: to.toString() } });
}
