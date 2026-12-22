// The product review link shows the chat's look, never what members write in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, fn, rq, useCache } from './ryuu-kit.mjs';
useCache();
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-review' }, T = 'review-token-for-this-test-only';
const D = await fn('_lib/db.js'), M = await fn('_lib/member.js'), chat = await fn('api/chat.js');
await D.db(env); await D.saveSettings(env, { review_on: 'on', review_token: T });
const get = async (c: string, q: string): Promise<any> => (await chat.onRequestGet({ request: rq(`/api/chat${q}`, c), env })).json();
test('a review session sees the channels and a note, and no member\'s message, name, number or count', async () => {
  const member = (await M.memberCookie(env, 'cus_c', 'sub_c')).split(';')[0], review = (await M.reviewCookie(env, T)).split(';')[0];
  for (const [ch, body] of [['general-desk', 'secret one'], ['btc-orderflow', 'secret two']]) assert.equal((await chat.onRequestPost({ request: rq('/api/chat', member, { action: 'post', ch, body }), env })).status, 200);
  env.RYUU_DB.raw.exec('UPDATE chat_msg SET pin = 1');
  assert.equal((await get(member, '?ch=general-desk')).messages.length, 1);
  const name = env.RYUU_DB.raw.prepare('SELECT name FROM chat_people').get().name;
  for (const q of ['?ch=general-desk', '?ch=btc-orderflow', '?heads=1&since=1&alerts=1&read=general-desk:0', '?ch=general-desk&after=1', '?ch=general-desk&before=99&from=1', '']) {
    const r = await get(review, q), all = JSON.stringify(r);
    assert.doesNotMatch(all, /secret/, q); assert.ok(!all.includes(name), q); assert.equal(r.online, 0, q); assert.deepEqual(r.heads, {}, q); assert.ok(r.channels.every((c: any) => !c.canPost));
  }
  const note = (await get(review, '?ch=general-desk')).messages; assert.equal(note.length, 1); assert.equal(note[0].name, 'Ryuu Capital');
  assert.equal((await chat.onRequestPost({ request: rq('/api/chat', review, { action: 'post', ch: 'general-desk', body: 'hi' }), env })).status, 403);
});
