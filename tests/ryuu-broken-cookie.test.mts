// A cookie that cannot be read counts as not signed in; it is never an error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, fn, rq, useCache } from './ryuu-kit.mjs';
useCache();
(globalThis as any).HTMLRewriter = class { on() { return this; } transform(r: Response) { return r; } };
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-broken' };
const mw = await fn('_middleware.js'), account = await fn('api/account.js'), chat = await fn('api/chat.js'), M = await fn('_lib/member.js');
test('broken cookies', async () => {
  const signed = [null, 5, 'x', [], {}, { c: 'cus', e: 'soon' }];
  const all = ['%', '%E0%A4%A', '%ff', 'a.b', '.', 'a.%', '"', '%00.%00', ...(await Promise.all(signed.map((x) => M.sign(env, x))))];
  for (const v of all) {
    const c = `ryuu_member=${v}`;
    for (const p of ['/members', '/office', '/', '/academy']) for (const Accept of ['text/html', '*/*']) {
      const r = await mw.onRequest({ request: rq(p, c, undefined, { Accept }), env, next: async () => new Response('x', { headers: { 'Content-Type': 'text/html' } }) });
      assert.ok(r.status < 500, `${v} ${p}`); if (p !== '/') assert.notEqual(r.status, 200, `${v} ${p}`);
    }
    assert.equal((await (await account.onRequestGet({ request: rq('/api/account', c), env })).json()).signedIn, false, v);
    assert.equal((await chat.onRequestGet({ request: rq('/api/chat', c), env })).status, 401, v);
  }
});
