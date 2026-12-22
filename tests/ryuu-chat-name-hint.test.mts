// A member the desk chat shows as "Member 1a2b" is told so on the account page, and how to be shown under a name of their own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, d1, fn, rq, useCache } from './ryuu-kit.mjs';

useCache();
globalThis.fetch = (async () => answer({ data: [] })) as any;
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-hint' };
const M = await fn('_lib/member.js'), D = await fn('_lib/db.js'), account = await fn('api/account.js');
await D.db(env); const raw = env.RYUU_DB.raw;
raw.exec("INSERT INTO users (id, email, access, display_name, created) VALUES (1, 'a@ryuu.test', 'lifetime', 'Alex', 1), (2, 'b@ryuu.test', 'lifetime', 'Ryuu Support', 1), (3, 'c@ryuu.test', 'lifetime', NULL, 1)");
const cookie = async (id: number): Promise<string> => (await M.grantCookie(env, id)).split(';')[0];
const get = async (id: number): Promise<any> => (await account.onRequestGet({ request: rq('/api/account', await cookie(id)), env })).json();
const save = async (id: number, displayName: string): Promise<any> => (await account.onRequestPost({ request: rq('/api/account', await cookie(id), { displayName }), env })).json();

test('the account page knows who the chat shows as Member, and only them', async () => {
  assert.equal((await get(1)).chatAs, undefined); assert.match((await get(2)).chatAs, /^Member \w+$/); assert.match((await get(3)).chatAs, /^Member \w+$/);
});
test('saving a name the chat cannot use says so kindly; a usable one does not', async () => {
  const no = await save(1, 'Ryuu Admin'); assert.equal(no.ok, true); assert.match(no.message, /desk chat shows you as Member \w+/); assert.match(no.message, /choose/i); assert.match(no.chatAs, /^Member /);
  const yes = await save(1, 'Alex Trader'); assert.doesNotMatch(yes.message, /desk chat/); assert.equal(yes.chatAs, undefined);
});
test('without the chat tables the account page still opens', async () => { raw.exec('DROP TABLE IF EXISTS chat_people'); assert.equal((await get(2)).signedIn, true); });
