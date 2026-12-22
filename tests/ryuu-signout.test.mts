// Signing out ends the sign-in itself, not only this browser's copy of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, cookieIn, d1, fn, later, rq, useCache } from './ryuu-kit.mjs';

useCache();
globalThis.fetch = (async (u: any) => { const s = String(u); return s.includes('/subscriptions/') ? answer({ id: 'sub', status: 'active' }) : answer({ data: [], email: 'a@ryuu.test' }); }) as any;
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-signout', STRIPE_SECRET_KEY: 'fake', OWNER_EMAIL: 'boss@ryuu.test', OWNER_PASSCODE: 'owner-passcode-long' };
const M = await fn('_lib/member.js'), D = await fn('_lib/db.js'), out = await fn('api/signout.js'), account = await fn('api/account.js'), life = await fn('_lib/lifecycle.js');
await D.db(env);
const raw = env.RYUU_DB.raw, ok = async (c: string): Promise<boolean> => (await M.readMember(rq('/', c), env)).ok, bare = (c: string): string => c.split(';')[0]!;
raw.exec("INSERT INTO users (id, email, customer, access, created) VALUES (7, 'life@ryuu.test', 'cus_life', 'lifetime', 1)");
const bye = (c: string): Promise<Response> => out.onRequestGet({ request: rq('/api/signout', c), env });
const everywhere = (c: string): Promise<Response> => out.onRequestPost({ request: rq('/api/signout', c, { everywhere: true }), env });
const kinds: [string, () => Promise<string>][] = [['monthly', () => M.memberCookie(env, 'cus_m', 'sub_m')], ['Lifetime', () => M.grantCookie(env, 7)], ['owner', () => M.ownerCookie(env)]];

for (const [name, make] of kinds) {
  test(`${name}: a copy of the sign-in stops working after Sign out, other devices stay in`, async () => {
    const one = bare(await make()); await later(); const two = bare(await make());
    assert.equal(await ok(one), true);
    const r = await bye(one);
    assert.equal(r.status, 302); assert.equal(cookieIn(r), 'ryuu_member=');
    assert.equal(await ok(one), false); assert.equal(await ok(two), true);
    await later(); assert.equal(await ok(bare(await make())), true, 'signing in again works');
  });
  test(`${name}: Sign out everywhere ends every sign-in, and a new one works`, async () => {
    const all = [bare(await make()), bare(await make())]; await later();
    const r = await everywhere(all[0]!);
    assert.equal(r.status, 200); assert.equal((await r.json()).ok, true); assert.equal(cookieIn(r), 'ryuu_member=');
    for (const c of all) assert.equal(await ok(c), false);
    assert.equal(await ok(bare(await make())), true);
  });
}

test('a renewed copy of the same sign-in ends with it, and one from before this change still works until then', async () => {
  const login = Date.now() - 40 * 3600_000, old = bare(await M.memberCookie(env, 'cus_r', 'sub_r', login)), renewed = bare(await M.memberCookie(env, 'cus_r', 'sub_r', login));
  assert.equal(await ok(old), true); await bye(renewed); assert.equal(await ok(old), false);
  const noLogin = await M.sign(env, { c: 'cus_n', s: 'sub_n', v: Date.now(), e: Date.now() + 1e9 }), c = `ryuu_member=${noLogin}`;
  assert.equal(await ok(c), true); await bye(c); assert.equal(await ok(c), false);
});

test('everywhere covers the account\'s other ids; it ends nobody else', async () => {
  raw.exec("INSERT INTO users (id, email, customer, who, created) VALUES (8, 'two@ryuu.test', 'cus_8', 'user:8', 1)");
  const plain = bare(await M.memberCookie(env, 'cus_8', 'sub_8')), joined = bare(await M.memberCookie(env, 'cus_8b', 'sub_8b', 0, 8)), other = bare(await M.memberCookie(env, 'cus_9', 'sub_9'));
  await later(); await everywhere(joined);
  assert.equal(await ok(plain), false); assert.equal(await ok(joined), false); assert.equal(await ok(other), true);
});

test('signing out never fails: signed out already, a broken cookie, no database', async () => {
  for (const c of ['', 'ryuu_member=abc', 'ryuu_member=a.b']) { assert.equal((await bye(c)).status, 302); assert.equal((await everywhere(c)).status, 401); }
  const c = bare(await M.memberCookie(env, 'cus_z', 'sub_z')), broken = { ...env, RYUU_DB: undefined };
  const r = await out.onRequestGet({ request: rq('/api/signout', c), env: broken }); assert.equal(r.status, 302); assert.equal(cookieIn(r), 'ryuu_member=');
  assert.equal((await out.onRequestPost({ request: rq('/api/signout', c, { everywhere: true }), env: broken })).status, 503, 'it says so rather than pretend');
});

test('the record is dropped once every copy has run out by itself', async () => {
  raw.exec("DELETE FROM revoked; INSERT INTO revoked (who, before) VALUES ('one:old@1', 1), ('user:7', 1)"); raw.prepare('INSERT INTO revoked (who, before) VALUES (?, ?)').run('one:new@2', Date.now() - 30 * 86_400_000);
  await life.purgeUsage(env); assert.deepEqual(raw.prepare('SELECT who FROM revoked ORDER BY who').all().map((x: any) => x.who), ['one:new@2', 'user:7'], 'a member signed out by the office stays so');
});

test('the account page still answers for a live sign-in', async () => {
  assert.equal((await (await account.onRequestGet({ request: rq('/api/account', bare(await M.grantCookie(env, 7))), env })).json()).signedIn, true);
});
