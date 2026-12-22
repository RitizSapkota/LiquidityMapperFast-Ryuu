import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { cardFor, chipFor, pieces, unread } from '../src/app/chat/text.ts';
import { fmtPrice, niceStep } from '../src/app/chat/live-card.ts';
import { badgeText, baseline, freshAlerts, readPrefs, readQuery, totalUnread } from '../src/app/chat/notify.ts';

// Epic 4 (Member Desk Chat): the rules in functions/_lib/chat.js, the API end to end on an in-memory SQLite standing in for D1, the
// terminal's message pieces, and the Office switch. Pages Functions are plain JavaScript loaded from the repository (tests run from its root).
const fn = (p: string): Promise<any> => import(pathToFileURL(path.resolve(p)).href);
const chat = await fn('functions/_lib/chat.js');
const api = await fn('functions/api/chat.js');
const member = await fn('functions/_lib/member.js');
const dbLib = await fn('functions/_lib/db.js');

/** A D1-shaped wrapper over node:sqlite: prepare/bind/first/all/run and batch. */
function d1(): any {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql: string, args: unknown[] = []): any => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (db.prepare(sql).get(...(args as never[])) ?? null),
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => { const r = db.prepare(sql).run(...(args as never[])); return { meta: { changes: r.changes } }; },
  });
  return { prepare: (sql: string) => stmt(sql), batch: async (list: any[]) => Promise.all(list.map(s => s.all())), raw: db };
}

const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-for-chat', OWNER_PASSCODE: 'owner-passcode-long-enough' };
const cookieOf = (setCookie: string): string => setCookie.split(';')[0]!;
const alice = cookieOf(await member.memberCookie(env, 'cus_alice', 'sub_alice'));
const bob = cookieOf(await member.memberCookie(env, 'cus_bob', 'sub_bob'));
const owner = cookieOf(await member.ownerCookie(env));

async function call(cookie: string | null, query = '', body?: object): Promise<{ status: number; j: any }> {
  const request = new Request(`https://ryuu.test/api/chat${query ? `?${query}` : ''}`, {
    method: body ? 'POST' : 'GET', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const r = body ? await api.onRequestPost({ request, env }) : await api.onRequestGet({ request, env });
  return { status: r.status, j: await r.json() };
}
const setFlag = async (v: string): Promise<void> => dbLib.saveSettings(env, { flag_chat: v });

test('chat rules: text is cleaned, capped and never markup-bearing', () => {
  assert.equal(chat.cleanText('  hi\u0000 there\r\n\n\n\nok  '), 'hi there\n\nok');
  assert.equal(chat.cleanText('a‮b'), 'ab', 'direction overrides are dropped');
  assert.equal([...chat.cleanText('x'.repeat(5000))].length, chat.MAX_LEN);
  assert.equal(chat.cleanText('<b>bold</b>'), '<b>bold</b>', 'kept as text; the pages draw it with textContent');
});

test('chat rules: the word list matches whole words in any case, not parts of words', () => {
  const words = chat.parseWords('Scam\n pump , scam');
  assert.deepEqual(words, ['scam', 'pump']);
  assert.equal(chat.blockedWord('this is a SCAM!', words), 'scam');
  assert.equal(chat.blockedWord('scampi for lunch', words), '');
  assert.equal(chat.blockedWord('pumpkin', words), '');
});

test('chat rules: who may post where, and why not', () => {
  const base = { body: 'hello', mode: 'open', role: 'member', muted: 0, banned: 0, now: 1_000_000, words: [], recent: 0, lastHere: 0, slow: 0 };
  assert.equal(chat.postProblem(base), '');
  assert.equal(chat.postProblem({ ...base, mode: 'readonly' }), 'readonly');
  assert.equal(chat.postProblem({ ...base, mode: 'readonly', role: 'desk' }), '');
  assert.equal(chat.postProblem({ ...base, mode: 'locked', role: 'desk' }), 'locked');
  assert.equal(chat.postProblem({ ...base, mode: 'locked', role: 'owner' }), '');
  assert.equal(chat.postProblem({ ...base, banned: 1 }), 'banned');
  assert.equal(chat.postProblem({ ...base, role: 'review' }), 'review');
  assert.equal(chat.postProblem({ ...base, muted: 2_000_000 }), 'muted');
  assert.equal(chat.postProblem({ ...base, body: '' }), 'empty');
  assert.equal(chat.postProblem({ ...base, recent: chat.BURST.n }), 'burst');
  assert.equal(chat.postProblem({ ...base, slow: 30, lastHere: 1_000_000 - 5_000 }), 'slow');
  assert.equal(chat.postProblem({ ...base, role: 'owner', recent: 99 }), '', 'the owner is not rate limited');
  for (const code of ['banned', 'review', 'locked', 'readonly', 'muted', 'empty', 'blocked', 'burst', 'slow']) assert.ok(chat.PROBLEMS[code]({ muted: 0, slow: 5 }));
});

test('chat rules: names are the member\'s own, or a neutral tag; nobody may pose as Ryuu or the desk', async () => {
  assert.equal(await chat.displayName('Satoshi N.', 'cus_1'), 'Satoshi N.');
  assert.match(await chat.displayName('', 'cus_1'), /^Member [0-9a-f]{4}$/);
  assert.match(await chat.displayName('Ryuu Capital', 'cus_1'), /^Member /);
  assert.match(await chat.displayName('<script>', 'cus_1'), /^script$|^Member /);
  assert.equal(await chat.displayName('', 'cus_1'), await chat.displayName('', 'cus_1'), 'the same person keeps the same tag');
});

test('chat API: visitors are refused, members read and post, and replies quote', async () => {
  await setFlag('members');
  const v = await call(null, 'heads=1');
  assert.equal(v.status, 401); assert.equal(v.j.locked, true);
  const h = await call(alice, 'heads=1');
  assert.equal(h.status, 200);
  assert.deepEqual(h.j.channels.map((c: any) => c.id), ['announcements', 'general-desk', 'btc-orderflow', 'altcoin-flow', 'chart-markups']);
  assert.equal(h.j.channels[0].canPost, false, 'announcements is for the desk');
  assert.equal(h.j.channels[1].canPost, true);
  const p = await call(alice, '', { action: 'post', ch: 'general-desk', body: '  Bid wall at 96k is holding  ' });
  assert.equal(p.status, 200); assert.equal(p.j.message.body, 'Bid wall at 96k is holding');
  assert.equal(p.j.message.who, undefined, 'members never see account ids');
  const r = await call(bob, '', { action: 'post', ch: 'general-desk', body: '@' + h.j.me.name + ' agreed', reply: p.j.message.id });
  assert.equal(r.j.message.reply.body, 'Bid wall at 96k is holding');
  const list = await call(alice, 'ch=general-desk');
  assert.deepEqual(list.j.messages.map((m: any) => m.mine), [true, false]);
  const since = await call(alice, `heads=1&since=${p.j.message.id}`);
  assert.deepEqual(since.j.mentions, ['general-desk'], 'Bob mentioned Alice');
  const ann = await call(alice, '', { action: 'post', ch: 'announcements', body: 'hi' });
  assert.equal(ann.status, 400); assert.equal(ann.j.code, 'readonly');
  const after = await call(alice, `ch=general-desk&after=${p.j.message.id}`);
  assert.equal(after.j.messages.length, 1);
});

test('chat API: rate limit, word list, slow mode and channel locks from the owner', async () => {
  const conf = await call(owner, '', { action: 'conf', words: 'rugpull', channels: { 'altcoin-flow': { mode: 'open', slow: 60 }, 'chart-markups': { mode: 'locked', slow: 0 } } });
  assert.equal(conf.status, 200);
  const bad = await call(bob, '', { action: 'post', ch: 'btc-orderflow', body: 'total RUGPULL incoming' });
  assert.equal(bad.j.code, 'blocked');
  assert.equal((await call(bob, '', { action: 'post', ch: 'altcoin-flow', body: 'one' })).status, 200);
  assert.equal((await call(bob, '', { action: 'post', ch: 'altcoin-flow', body: 'two' })).j.code, 'slow');
  assert.equal((await call(bob, '', { action: 'post', ch: 'chart-markups', body: 'x' })).j.code, 'locked');
  assert.equal((await call(owner, '', { action: 'post', ch: 'chart-markups', body: 'Owner review' })).status, 200);
  let code = '';
  for (let i = 0; i < 8 && !code; i++) code = (await call(bob, '', { action: 'post', ch: 'btc-orderflow', body: `msg ${i}` })).j.code ?? '';
  assert.equal(code, 'burst');
  await call(owner, '', { action: 'conf', words: '', channels: {} });
});

test('chat API: delete, pin, mute, ban and the desk role', async () => {
  const mine = await call(alice, '', { action: 'post', ch: 'btc-orderflow', body: 'delete me' });
  const theirs = (await call(bob, 'ch=btc-orderflow')).j.messages.find((m: any) => !m.mine && m.body === 'delete me');
  assert.ok(theirs);
  assert.equal((await call(bob, '', { action: 'delete', id: mine.j.message.id })).status, 403, 'not your message');
  assert.equal((await call(bob, '', { action: 'pin', id: mine.j.message.id, on: true })).status, 403);
  assert.equal((await call(owner, '', { action: 'pin', id: mine.j.message.id, on: true })).status, 200);
  assert.equal((await call(alice, 'ch=btc-orderflow')).j.pins[0].id, mine.j.message.id);
  const first = (await call(alice, 'ch=btc-orderflow')).j.messages[0].id;
  assert.equal((await call(alice, '', { action: 'delete', id: mine.j.message.id })).status, 200);
  const after = await call(alice, `ch=btc-orderflow&after=${mine.j.message.id}&from=${first}`);
  assert.deepEqual(after.j.removed, [mine.j.message.id]); assert.equal(after.j.pins.length, 0);

  assert.equal((await call(alice, '', { action: 'mute', id: 1, minutes: 60 })).status, 403, 'owner only');
  const people = await call(owner, 'people=1');
  const bobRow = people.j.people.find((p: any) => p.who === 'cus_bob');
  assert.ok(bobRow);
  assert.equal((await call(owner, '', { action: 'mute', who: 'cus_bob', minutes: 30 })).status, 200);
  assert.equal((await call(bob, '', { action: 'post', ch: 'general-desk', body: 'hi' })).j.code, 'muted');
  await call(owner, '', { action: 'mute', who: 'cus_bob', minutes: 0 });
  assert.equal((await call(owner, '', { action: 'ban', who: 'cus_bob', on: true })).status, 200);
  const banned = await call(bob, '', { action: 'post', ch: 'general-desk', body: 'hi' });
  assert.equal(banned.status, 403); assert.equal(banned.j.code, 'banned');
  await call(owner, '', { action: 'ban', who: 'cus_bob', on: false });
  assert.equal((await call(owner, '', { action: 'role', who: 'cus_bob', role: 'desk' })).status, 200);
  const desk = await call(bob, '', { action: 'post', ch: 'announcements', body: 'Desk briefing: funding flat.' });
  assert.equal(desk.status, 200); assert.equal(desk.j.message.role, 'desk');
});

test('chat API: the Office switch, on and off', async () => {
  await setFlag('off');
  assert.equal((await call(alice, 'heads=1')).status, 403);
  assert.equal((await call(owner, 'heads=1')).status, 403);
  await setFlag('owner');
  assert.equal((await call(alice, 'heads=1')).status, 403);
  assert.equal((await call(owner, 'heads=1')).status, 200);
  await setFlag('everyone');
  assert.equal((await call(null, 'heads=1')).status, 401, 'everyone still means members: visitors see the locked preview');
  assert.equal((await call(alice, 'heads=1')).status, 200);
  await setFlag('members');
  assert.equal(dbLib.DEFAULTS.flag_chat, 'members');
  const office = fs.readFileSync('site/office.html', 'utf8');
  assert.match(office, /name="flag_chat"/);
  assert.match(office, /data-tab="chat"/);
});

test('chat in the terminal: message pieces, chart chips and unread', () => {
  assert.deepEqual(pieces('look at [BTC · 15m] @Ana ok', 'ana'), [
    { kind: 'text', text: 'look at ' }, { kind: 'chip', coin: 'BTC', tf: '15m' }, { kind: 'text', text: ' ' },
    { kind: 'mention', text: '@Ana', me: true }, { kind: 'text', text: ' ok' }]);
  assert.deepEqual(pieces('[SOL]'), [{ kind: 'chip', coin: 'SOL', tf: '' }]);
  assert.deepEqual(pieces('<img src=x onerror=alert(1)>'), [{ kind: 'text', text: '<img src=x onerror=alert(1)>' }], 'markup stays text');
  assert.equal(pieces('hi @Member 1a2b')[1]!.kind === 'mention' && (pieces('hi @Member 1a2b')[1] as { text: string }).text, '@Member 1a2b');
  assert.equal(chipFor('eth', '4h'), '[ETH · 4h]');
  assert.equal(chipFor('BTC', 'weird'), '[BTC]');
  assert.equal(unread({ a: 5 }, { a: 4 }, 'a'), true);
  assert.equal(unread({ a: 5 }, { a: 5 }, 'a'), false);
  assert.equal(unread({}, {}, 'a'), false);
});

test('chat: Discord is gone from the member area and /discord leads to the chat', () => {
  const members = fs.readFileSync('site/members.html', 'utf8');
  assert.doesNotMatch(members, /discord\.html|Claim Discord/);
  assert.match(members, /href="\/chat"/);
  assert.match(fs.readFileSync('site/_redirects', 'utf8'), /^\/discord \/chat 301$/m);
  assert.ok(!fs.existsSync('functions/api/discord.js'));
});

// 2026-12-17: notifications (flag_chatnotify) and `rc BTC 5m` live chart cards.
test('chat notifications: unread counts per channel, and pop-ups for mentions and replies to me', async () => {
  await setFlag('members'); await dbLib.saveSettings(env, { flag_chatnotify: 'members' });
  const carol = cookieOf(await member.memberCookie(env, 'cus_carol', 'sub_carol'));
  const dave = cookieOf(await member.memberCookie(env, 'cus_dave', 'sub_dave'));
  const me = (await call(carol, 'heads=1')).j;
  assert.equal(me.notify, true);
  const start = Math.max(0, ...Object.values(me.heads as Record<string, number>));
  const read = `read=${encodeURIComponent(readQuery(me.heads))}&alerts=${start}`;
  const mine = (await call(carol, '', { action: 'post', ch: 'btc-orderflow', body: 'Absorption at the lows' })).j.message;
  await call(dave, '', { action: 'post', ch: 'btc-orderflow', body: 'seen it too', reply: mine.id });
  await call(dave, '', { action: 'post', ch: 'general-desk', body: `@${me.me.name} check rc BTC 5m` });
  await call(dave, '', { action: 'post', ch: 'general-desk', body: 'plain message' });
  const h = (await call(carol, `heads=1&${read}`)).j;
  assert.equal(h.counts['general-desk'], 2, 'two new messages from someone else');
  assert.equal(h.counts['btc-orderflow'], 1, 'her own message is not unread');
  assert.deepEqual(h.alerts.map((a: any) => a.kind), ['reply', 'mention']);
  assert.equal(h.alerts[0].ch, 'btc-orderflow'); assert.equal(h.alerts[1].ch, 'general-desk');
  assert.equal(h.alerts[0].who, undefined, 'alerts carry no account ids');
  const later = (await call(carol, `heads=1&read=${encodeURIComponent(readQuery(h.heads))}&alerts=${h.alerts[1].id}`)).j;
  assert.deepEqual(later.counts, {}, 'nothing unread once read');
  assert.deepEqual(later.alerts, [], 'an alert is shown once');
  assert.deepEqual(chat.parseRead('general-desk:5,nope:3,btc-orderflow:x,altcoin-flow:-1'), { 'general-desk': 5 });
  await dbLib.saveSettings(env, { flag_chatnotify: 'off' });
  const off = (await call(carol, `heads=1&${read}`)).j;
  assert.equal(off.notify, false); assert.equal(off.counts, undefined); assert.equal(off.alerts, undefined);
  await dbLib.saveSettings(env, { flag_chatnotify: 'owner' });
  assert.equal((await call(carol, 'heads=1')).j.notify, false);
  assert.equal((await call(owner, 'heads=1')).j.notify, true);
  await dbLib.saveSettings(env, { flag_chatnotify: 'members' });
  assert.equal(dbLib.DEFAULTS.flag_chatnotify, 'members');
  assert.match(fs.readFileSync('site/office.html', 'utf8'), /name="flag_chatnotify"/);
});

test('chat notifications: the rules both chat screens share', () => {
  assert.deepEqual(readPrefs(null), { muted: [], sound: false, desktop: false }, 'sound and browser alerts start off');
  assert.deepEqual(readPrefs('not json'), { muted: [], sound: false, desktop: false });
  const p = readPrefs(JSON.stringify({ muted: ['altcoin-flow', 7], sound: true }));
  assert.deepEqual(p, { muted: ['altcoin-flow'], sound: true, desktop: false });
  assert.equal(totalUnread({ 'general-desk': 3, 'altcoin-flow': 9, 'btc-orderflow': 2 }, p), 5, 'muted channels add nothing');
  assert.equal(totalUnread({ 'general-desk': 3, 'btc-orderflow': 2 }, p, 'general-desk'), 2, 'the channel on screen adds nothing');
  assert.equal(badgeText(0), ''); assert.equal(badgeText(7), '7'); assert.equal(badgeText(150), '99+');
  const alerts = [{ id: 4, ch: 'general-desk', name: 'A', body: 'x', kind: 'mention' as const }, { id: 9, ch: 'btc-orderflow', name: 'B', body: 'y', kind: 'reply' as const }];
  assert.deepEqual(freshAlerts(alerts, 4).map(a => a.id), [9]);
  assert.deepEqual(freshAlerts(alerts, 0, 'btc-orderflow').map(a => a.id), [4], 'not for the channel being read');
  assert.equal(readQuery({ 'general-desk': 12, x: 0 }), 'general-desk:12');
  assert.deepEqual(baseline({}, { a: 5 }), { a: 5 }, 'a first visit starts with everything read');
  const kept = { a: 2 }; assert.equal(baseline(kept, { a: 5 }), kept);
});

test('chat: re, a ticker and a timeframe make a live chart card, text around it kept', () => {
  assert.deepEqual(pieces('re btc 5m this will fly'), [{ kind: 'card', coin: 'BTC', tf: '5m' }, { kind: 'text', text: ' this will fly' }]);
  assert.deepEqual(pieces('look RC eth 1H then'), [{ kind: 'text', text: 'look ' }, { kind: 'card', coin: 'ETH', tf: '1h' }, { kind: 'text', text: ' then' }]);
  assert.deepEqual(pieces('rc sol 15M'), [{ kind: 'card', coin: 'SOL', tf: '15m' }], 'rc, as first built, still works');
  assert.deepEqual(pieces('RE sol 15M'), [{ kind: 'card', coin: 'SOL', tf: '15m' }]);
  for (const plain of ['source code 5m', 'arc btc 5m', 'are btc 5m', 're btc 7m', 're btc', 're: the call'])
    assert.deepEqual(pieces(plain), [{ kind: 'text', text: plain }], plain);
  assert.equal(cardFor('btc', '15m'), 're BTC 15m');
  assert.equal(cardFor('eth', '10m'), 're ETH 1h', 'a timeframe the card cannot show falls back to 1h');
  const page = fs.readFileSync('site/assets/chat.js', 'utf8');
  assert.match(page, /\[Rr\]\[EeCc\]/, 'the /chat page knows the same syntax');
  assert.doesNotMatch(page, /innerHTML/, 'messages are never set as HTML');
});

test('chat: the chart picture has round price lines and readable prices', () => {
  assert.equal(niceStep(1800, 6), 500); assert.equal(niceStep(12, 5), 2); assert.equal(niceStep(0.03, 6), 0.005);
  assert.equal(fmtPrice(45437.2), '45,437.2'); assert.equal(fmtPrice(1.23456), '1.235'); assert.equal(fmtPrice(0.000123456), '0.0001235');
  const page = fs.readFileSync('site/assets/chat.js', 'utf8');
  assert.match(page, /endTime=/, 'a sent chart is the chart as it was when it was posted');
  assert.match(page, /body\(m\.body, m\.at\)/);
});

test('chat names: nobody can look like Ryuu Capital or like another member, and a mention reaches one person', async () => {
  for (const n of ['The Ryuu Capital', 'Ryuu_Capital', 'Rуuu Capital', 'R y u u', 'Admin', 'Dеsk']) assert.match(await chat.displayName(n, 'x'), /^Member /, n);
  assert.equal(await chat.displayName('Alex', 'x'), 'Alex');
  assert.equal(chat.lookOf('Аlех'), chat.lookOf('alex'));
  assert.equal(chat.mentionsOf('hi @Alex 3f2a and @bob!', [{ who: 'a', name: 'Alex' }, { who: 'b', name: 'Alex 3f2a' }, { who: 'c', name: 'Bob' }, { who: 'd', name: 'Bo' }]), ',b,c,');
  await setFlag('members');
  env.RYUU_DB.raw.exec("INSERT INTO users (email, customer, display_name, created) VALUES ('n1@t.test', 'cus_n1', 'Sasha', 1), ('n2@t.test', 'cus_n2', 'Sаsha', 1)");
  const n1 = cookieOf(await member.memberCookie(env, 'cus_n1', 's1')), n2 = cookieOf(await member.memberCookie(env, 'cus_n2', 's2'));
  assert.equal((await call(n1, 'heads=1')).j.me.name, 'Sasha');
  const second = (await call(n2, 'heads=1')).j.me.name;
  assert.match(second, /^Member [0-9a-f]{4}$/);
  const since = (await call(owner, '', { action: 'post', ch: 'general-desk', body: 'morning' })).j.message.id;
  await call(owner, '', { action: 'post', ch: 'general-desk', body: `hello @${second}` });
  assert.deepEqual((await call(n1, `heads=1&since=${since}`)).j.mentions, []);
  assert.deepEqual((await call(n2, `heads=1&since=${since}`)).j.mentions, ['general-desk']);
});

test('chat: the newest message per channel is looked up, not searched for', () => {
  const plan = (env.RYUU_DB.raw.prepare("EXPLAIN QUERY PLAN SELECT id FROM chat_msg WHERE ch = 'x' AND gone = 0 ORDER BY id DESC LIMIT 1").all() as any[]).map((x) => x.detail).join(' ');
  assert.match(plan, /SEARCH chat_msg USING COVERING INDEX chat_msg_live \(ch=\? AND gone=\?\)/);
});
