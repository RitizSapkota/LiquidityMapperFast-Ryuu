// The owner can sign in on a browser they have used before, whatever is tried elsewhere; every other browser keeps the strict limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cookieIn, d1, fn, rq, useCache } from './ryuu-kit.mjs';

useCache();
const wait = globalThis.setTimeout; (globalThis as any).setTimeout = (f: () => void, ms = 0) => wait(f, ms === 800 ? 0 : ms);   // the pause after a wrong try
const OWNER = 'boss@ryuu.test', PASS = 'owner-passcode-long';
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-owner', OWNER_EMAIL: OWNER, OWNER_PASSCODE: PASS };
const login = await fn('api/login.js'), M = await fn('_lib/member.js'), mw = await fn('_middleware.js');
(globalThis as any).HTMLRewriter = class { on() { return this; } transform(r: Response) { return r; } };
const enter = (password: string, cookie = '', ip = '1.1.1.1', email = OWNER): Promise<Response> => login.onRequestPost({ request: rq('/api/login', cookie, { email, password }, { 'CF-Connecting-IP': ip }), env });

test('wrong tries elsewhere do not stop the owner on a browser they have signed in from', async () => {
  const first = await enter(PASS, '', '9.9.9.9'), known = cookieIn(first, 'ryuu_known');
  assert.equal(first.status, 200); assert.ok(known, 'the browser is remembered');
  assert.match(first.headers.getSetCookie().find((c) => c.startsWith('ryuu_known='))!, /HttpOnly; Secure; SameSite=Lax/);
  for (let i = 0; i < 8; i++) assert.equal((await enter(`wrong-${i}`)).status, 401);
  assert.equal((await enter('wrong-9')).status, 429);
  assert.equal((await enter(PASS, '', '2.2.2.2')).status, 429, 'a browser not seen before waits, even with the right password');
  const back = await enter(PASS, known);
  assert.equal(back.status, 200, 'the remembered one does not, even from a busy connection'); assert.ok(cookieIn(back));
});

test('a remembered browser has a strict limit of its own, and is not a sign-in', async () => {
  const known = (await M.knownCookie(env)).split(';')[0];
  assert.equal((await M.readMember(rq('/', known), env)).ok, false);
  assert.equal((await M.readMember(rq('/', known.replace('ryuu_known', 'ryuu_member')), env)).ok, false);
  for (let i = 0; i < 8; i++) assert.equal((await enter(`wrong-${i}`, known)).status, 401);
  assert.equal((await enter(PASS, known)).status, 429);
});

test('only a mark this site signed counts, and only for the owner', async () => {
  const member = (await M.memberCookie(env, 'cus_a', 'sub_a')).split(';')[0].replace('ryuu_member', 'ryuu_known');
  for (const c of ['ryuu_known=abc', 'ryuu_known=%', member]) assert.equal((await enter(PASS, c)).status, 429, c.slice(0, 16));
  const known = (await M.knownCookie(env)).split(';')[0];
  for (let i = 0; i < 8; i++) await enter('wrong-pass', known, `3.3.3.${i}`, 'member@ryuu.test');
  assert.equal((await enter('wrong-pass', known, '3.3.3.9', 'member@ryuu.test')).status, 429);
});

test('a browser where the owner is signed in already is remembered when the Back Office opens; a member\'s is not', async () => {
  const open = (cookie: string, p = '/office'): Promise<Response> => mw.onRequest({ request: rq(p, cookie, undefined, { Accept: 'text/html' }), env, next: async () => new Response('x', { headers: { 'Content-Type': 'text/html' } }) });
  const own = (await M.ownerCookie(env)).split(';')[0], known = cookieIn(await open(own), 'ryuu_known');
  assert.ok(known); assert.equal((await enter(PASS, known)).status, 200);
  assert.equal(cookieIn(await open(`${own}; ${known}`), 'ryuu_known'), '', 'once');
  assert.equal(cookieIn(await open((await M.memberCookie(env, 'cus_a', 'sub_a')).split(';')[0], '/members'), 'ryuu_known'), '');
});
