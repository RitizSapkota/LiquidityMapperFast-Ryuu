// Whoever is signed in when the site is updated stays signed in, keeps their access and can sign out. The cookies below were made by the code
// that was live before the update (f13f7d1e; joinedOlder: f174d0e6), with a made-up secret, for made-up people, on 2026-12-22 at 12:00 UTC.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { answer, cookieIn, d1, fn, rq, useCache } from './ryuu-kit.mjs';

const MADE = Date.UTC(2026, 11, 22, 12), HOUR = 3600_000, DAY = 24 * HOUR;
const LIVE = {
  monthly: 'eyJjIjoiY3VzX21vbnRoIiwicyI6InN1Yl9tb250aCIsInYiOjE3OTc5NDA4MDAwMDAsImwiOjE3OTc5NDA4MDAwMDAsImUiOjE4MDA1MzI4MDAwMDB9.gv6ErEIkt5Ig13Asl2swbVea4BNH9HLnBriwDBxOeXw',
  joined: 'eyJjIjoiY3VzX2pvaW4iLCJzIjoic3ViX2pvaW4iLCJ1Ijo0LCJwIjoibWFkZS11cC10YWciLCJ2IjoxNzk3OTQwODAwMDAwLCJsIjoxNzk3OTQwODAwMDAwLCJlIjoxODAwNTMyODAwMDAwfQ.Tn2MS-5q-mmnOmYPWRKn1fxEZVVjttdJ4Byrhx7ooCg',
  joinedOlder: 'eyJjIjoiY3VzX2pvaW4iLCJzIjoic3ViX2pvaW4iLCJ2IjoxNzk3OTQwODAwMDAwLCJsIjoxNzk3OTQwODAwMDAwLCJlIjoxODAwNTMyODAwMDAwfQ.nDIJe7AvO6iOJJ2sGQS-9Tx7Hvi8VcEm_enIkVRc4TM',
  trial: 'eyJjIjoiY3VzX3RyaWFsIiwicyI6InN1Yl90cmlhbCIsInYiOjE3OTc5NDA4MDAwMDAsImwiOjE3OTc5NDA4MDAwMDAsImUiOjE4MDA1MzI4MDAwMDB9.XwVeIPKmFt1IywpdGwaGYge1UwdfEiKK-b5q8WsnQto',
  lifetime: 'eyJnIjoyLCJ2IjoxNzk3OTQwODAwMDAwLCJsIjoxNzk3OTQwODAwMDAwLCJlIjoxODAwNTMyODAwMDAwfQ.UdvX66gWuFeP6nYH6FPwF80QhczIf5Ad0_G3Vfr6i-c',
  free: 'eyJnIjozLCJ2IjoxNzk3OTQwODAwMDAwLCJsIjoxNzk3OTQwODAwMDAwLCJlIjoxODAwNTMyODAwMDAwfQ.zmwXPYQWIaM4W9nw18vVL9cA1Dl8uyS9qSRCqKYZycw',
  owner: 'eyJvIjoxLCJwIjoiNDg1NDQ3ZjVhMzYxZTcwODQ2YzAxMDM0IiwidiI6MTc5Nzk0MDgwMDAwMCwibCI6MTc5Nzk0MDgwMDAwMCwiZSI6MTgwMDUzMjgwMDAwMH0.3EPGTNziXuKh7iV_0iYq7MUqtaB-JTs5BaUUoCYC8Yk',
};
type Kind = keyof typeof LIVE;
const KINDS = Object.keys(LIVE) as Kind[], cookie = (k: Kind): string => `ryuu_member=${LIVE[k]}`;
let now = MADE + HOUR, stripeUp = true; Date.now = () => now;
useCache();
globalThis.fetch = (async (u: any) => {
  if (!stripeUp) throw new Error('unreachable');
  const sub = /\/subscriptions\/(\w+)/.exec(String(u))?.[1];
  return sub ? answer({ id: sub, status: sub === 'sub_trial' ? 'trialing' : 'active' }) : answer({ data: [], email: 'someone@ryuu.test' });
}) as any;
const M = await fn('_lib/member.js'), D = await fn('_lib/db.js'), out = await fn('api/signout.js'), account = await fn('api/account.js');
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'made-up-secret-for-live-cookies', STRIPE_SECRET_KEY: 'fake', OWNER_EMAIL: 'boss@ryuu.test', OWNER_PASSCODE: 'owner-passcode-long' };
await D.db(env); const raw = env.RYUU_DB.raw;
const people = (): void => raw.exec(`DELETE FROM users; DELETE FROM revoked; INSERT INTO users (id, email, customer, access, until, created) VALUES (2, 'life@ryuu.test', NULL, 'lifetime', NULL, 1),
  (3, 'free@ryuu.test', NULL, 'granted', NULL, 1), (4, 'join@ryuu.test', 'cus_join', 'stripe', NULL, 1), (5, 'month@ryuu.test', 'cus_month', 'stripe', NULL, 1), (6, 'trial@ryuu.test', 'cus_trial', 'stripe', NULL, 1)`);
beforeEach(() => { now = MADE + HOUR; stripeUp = true; people(); });
const read = (k: Kind): Promise<any> => M.readMember(rq('/', cookie(k)), env);
const rightAccess = (k: Kind, m: any): void => {
  assert.equal(m.ok, true, k); assert.equal(!!m.owner, k === 'owner', k); assert.equal(!!m.lifetime, k === 'lifetime', k); assert.equal(!!m.granted, k === 'lifetime' || k === 'free', k);
};

for (const k of KINDS) {
  test(`${k}: still signed in with the same access, from the first hour to the 29th day`, async () => {
    for (const at of [HOUR, 7 * HOUR, 3 * DAY, 29 * DAY]) { now = MADE + at; rightAccess(k, await read(k)); }
    const j = await (await account.onRequestGet({ request: rq('/api/account', cookie(k)), env })).json(); assert.equal(j.signedIn, true); assert.equal(j.owner, k === 'owner');
  });
  test(`${k}: a renewed cookie works, and Sign out ends the old one and the renewed one`, async () => {
    now = MADE + 3 * DAY; const m = await read(k), fresh = m.refresh ? m.refresh.split(';')[0] : cookie(k);
    rightAccess(k, await M.readMember(rq('/', fresh), env));
    const r = await out.onRequestGet({ request: rq('/api/signout', fresh), env }); assert.equal(r.status, 302); assert.equal(cookieIn(r), 'ryuu_member=');
    assert.equal((await read(k)).ok, false); assert.equal((await M.readMember(rq('/', fresh), env)).ok, false);
    for (const other of KINDS) if (other !== k && !(k.startsWith('joined') && other.startsWith('joined'))) rightAccess(other, await read(other));
  });
  test(`${k}: Sign out everywhere works`, async () => {
    const r = await out.onRequestPost({ request: rq('/api/signout', cookie(k), { everywhere: true }), env }); assert.equal(r.status, 200);
    assert.equal((await read(k)).ok, false);
  });
  test(`${k}: the database or Stripe out of reach for a while signs nobody out`, async () => {
    const down = { ...env, RYUU_DB: { prepare: () => { throw new Error('unreachable'); }, batch: async () => { throw new Error('unreachable'); } } };
    assert.equal((await M.readMember(rq('/', cookie(k)), down)).ok, true, 'database'); assert.equal((await out.onRequestGet({ request: rq('/api/signout', cookie(k)), env: down })).status, 302);
    stripeUp = false; now = MADE + 3 * DAY; assert.equal((await read(k)).ok, true, 'Stripe');
  });
}
