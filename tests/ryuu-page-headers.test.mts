// Every page says who may show it in a frame (this site only: the terminal's tabs do) and carries the content policy, reporting only for now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cookieIn, d1, fn, rq, useCache } from './ryuu-kit.mjs';

useCache();
const marks: Record<string, string>[] = [];
(globalThis as any).HTMLRewriter = class {
  on(what: string, h: any) { if (what === 'script' && h.element) { const el: Record<string, string> = {}; h.element({ setAttribute: (k: string, v: string) => { el[k] = v; } }); marks.push(el); } return this; }
  transform(r: Response) { return r; }
};
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-headers', OWNER_PASSCODE: 'owner-passcode-long' };
const mw = await fn('_middleware.js'), M = await fn('_lib/member.js');
const page = (p: string, cookie = '', accept = 'text/html'): Promise<Response> => mw.onRequest({ request: rq(p, cookie, undefined, { Accept: accept }), env, next: async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) });

test('pages open and locked, and with or without asking for a page, may be framed by this site only', async () => {
  const owner = (await M.ownerCookie(env)).split(';')[0];
  for (const [p, c, a] of [['/', '', 'text/html'], ['/', '', '*/*'], ['/signin', '', 'text/html'], ['/academy', '', 'text/html'], ['/office', owner, 'text/html'], ['/office', owner, '*/*'], ['/terminal/', owner, 'text/html'], ['/terminal/?chart=2', '', 'text/html']] as const) {
    const r = await page(p, c, a);
    assert.equal(r.headers.get('X-Frame-Options'), 'SAMEORIGIN', `${p} ${a}`);
    assert.equal(r.headers.get('Content-Security-Policy'), "frame-ancestors 'self'", 'nothing else is enforced yet');
  }
  assert.ok(cookieIn(await page('/office', owner), 'ryuu_known') !== undefined);
});

test('the content policy only reports, is new for each page, and covers what the pages use', async () => {
  marks.length = 0;
  const [a, b] = [await page('/'), await page('/')].map((r) => r.headers.get('Content-Security-Policy-Report-Only')!);
  const nonce = (s: string): string => s.match(/'nonce-([A-Za-z0-9+/=_-]{16,})'/)![1]!;
  assert.notEqual(nonce(a!), nonce(b!)); assert.deepEqual(marks.map((m) => m.nonce), [nonce(a!), nonce(b!)], 'the page\'s own scripts carry it');
  const script = a!.match(/script-src ([^;]+)/)![1]!;
  assert.doesNotMatch(script, /unsafe-inline|'unsafe-eval'|https:( |$)|\*/); assert.match(script, /'wasm-unsafe-eval'/); assert.match(script, /https:\/\/challenges\.cloudflare\.com/);
  assert.match(a!, /object-src 'none'/); assert.match(a!, /base-uri 'self'/);
  for (const h of new Set(fs.readFileSync('site/assets/academy.js', 'utf8').match(/https:\/\/(www\.youtube-nocookie|www\.loom|iframe\.videodelivery)\.(com|net)/g))) assert.ok(a!.includes(h), h);
});

test('files and answers that are not pages are left as they are', async () => {
  const r = await mw.onRequest({ request: rq('/assets/site.js'), env, next: async () => new Response('x', { headers: { 'Content-Type': 'text/javascript' } }) });
  assert.equal(r.headers.get('X-Frame-Options'), null);
});
