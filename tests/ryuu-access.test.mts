// 2026-12-21: whose account a sign-in is, checkouts and links that work once, billing beside Lifetime, refunds, limits, and what happens when
// the database is unreachable. The real Pages Functions on an in-memory SQLite, with Stripe and Resend played by this file: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const fn = (p: string): Promise<any> => import(pathToFileURL(path.resolve('functions', p)).href);
function d1(): any {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql: string, args: unknown[] = []): any => {
    const a = args as never[];
    return { sql, args, bind: (...x: unknown[]) => stmt(sql, x), first: async () => db.prepare(sql).get(...a) ?? null, all: async () => ({ results: db.prepare(sql).all(...a) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) };
  };
  // As D1: a batch is one transaction, all or nothing, and nothing else runs in the middle of it.
  const batch = async (l: any[]): Promise<any[]> => {
    db.exec('BEGIN');
    try { const out = l.map((x) => ({ results: db.prepare(x.sql).all(...(x.args as never[])) })); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  return { prepare: (s: string) => stmt(s), batch, raw: db };
}
const kept = new Map<string, Response>();
(globalThis as any).caches = { default: { match: async (r: Request) => kept.get(r.url)?.clone(), put: async (r: Request, v: Response) => { kept.set(r.url, v); }, delete: async () => true } };

// Stripe: customers, subscriptions, checkouts. Resend: every email sent.
const people: Record<string, string> = {}, subs: Record<string, any> = {}, checkouts: Record<string, any> = {};
let mails: any[] = [];
const J = (b: unknown, s = 200): Response => new Response(JSON.stringify(b), { status: s });
globalThis.fetch = (async (input: any, init: any = {}) => {
  const u = decodeURIComponent(String(input));
  if (u.includes('api.resend.com')) { mails.push(JSON.parse(init.body)); return J({ id: 'm' }); }
  let m;
  if ((m = u.match(/checkout\/sessions\/(\w+)/))) return J(checkouts[m[1]!]);
  if ((m = u.match(/\/customers\?email=([^&]+)/))) return J({ data: Object.entries(people).filter(([, e]) => e === m![1]).map(([id]) => ({ id })) });
  if ((m = u.match(/\/customers\/(\w+)/))) return J({ id: m[1], email: people[m[1]!], name: '' });
  if ((m = u.match(/\/subscriptions\?customer=(\w+)/))) return J({ data: Object.values(subs).filter((s) => s.customer === m![1]) });
  if (u.includes('/subscriptions?')) return J({ data: Object.values(subs) });
  if ((m = u.match(/\/subscriptions\/(\w+)/))) return J(subs[m[1]!]);
  if ((m = u.match(/\/charges\/(\w+)/))) return J({ id: m[1], customer: 'cus_refund', billing_details: { email: 'Refund@t.test' } });
  if (u.includes('billing_portal')) return J({ url: `portal:${String(init.body).match(/customer=(\w+)/)![1]}` });
  throw new Error(`unexpected request: ${u}`);
}) as any;
const monthly = (n: string, email: string, status = 'active'): void => { people[`cus_${n}`] = email; subs[`sub_${n}`] = { id: `sub_${n}`, customer: `cus_${n}`, status, current_period_end: 1_800_000_000, start_date: 1_790_000_000 }; };

const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-for-access', OWNER_PASSCODE: 'owner-passcode-long', STRIPE_SECRET_KEY: 'fake', RESEND_API_KEY: 'fake', STRIPE_WEBHOOK_SECRET: 'wh' };
const M = await fn('_lib/member.js'), D = await fn('_lib/db.js'), account = await fn('api/account.js'), activate = await fn('api/activate.js'), signin = await fn('api/signin.js'), login = await fn('api/login.js'),
  portal = await fn('api/billing-portal.js'), hook = await fn('api/stripe-webhook.js'), me = await fn('api/me/[kind].js'), office = await fn('api/office/[[path]].js'), ai = await fn('api/ai.js').catch(() => null);
const d = await D.db(env), raw: DatabaseSync = env.RYUU_DB.raw, one = (sql: string, ...a: any[]): any => raw.prepare(sql).get(...a);
const cookieIn = (r: Response, name = 'ryuu_member'): string => r.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0] ?? '';
const rq = (p: string, cookie = '', body?: unknown, extra: object = {}): Request => new Request(`https://ryuu.test${p}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(cookie ? { Cookie: cookie } : {}), ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const who = async (cookie: string): Promise<any> => M.readMember(rq('/', cookie), env);
const acct = async (cookie: string, q = ''): Promise<any> => (await account.onRequestGet({ request: rq(`/api/account${q}`, cookie), env })).json();
const save = (cookie: string, body: object): Promise<Response> => account.onRequestPost({ request: rq('/api/account', cookie, body), env });
const enter = (email: string, password: string): Promise<Response> => login.onRequestPost({ request: rq('/api/login', '', { email, password }), env });
const ask = (email: string, ip = ''): Promise<Response> => signin.onRequestPost({ request: rq('/api/signin', '', { email }, ip ? { 'CF-Connecting-IP': ip } : {}), env });
const lastToken = (): string => decodeURIComponent(mails.at(-1).text.match(/signin\?t=(\S+)/)[1]);
const openLink = (t: string, cookie = ''): Promise<Response> => signin.onRequestPost({ request: new Request('https://ryuu.test/api/signin', { method: 'POST', headers: cookie ? { Cookie: cookie } : {}, body: new URLSearchParams({ t }) }), env });
const back = (id: string, cookie = ''): Promise<Response> => activate.onRequestGet({ request: rq(`/api/activate?session_id=${id}`, cookie), env });
const life = (id: string, email: string, customer = `cus_${id}`): void => { checkouts[id] = { id, mode: 'payment', status: 'complete', payment_status: 'paid', customer, created: Math.floor(Date.now() / 1000), customer_details: { email }, metadata: { plan: 'life' } }; };
const put = (cookie: string, key: string, note: string): Promise<Response> => me.onRequest({ request: rq('/api/me/journal', cookie, { key, value: { note } }), env, params: { kind: 'journal' } });
const work = async (cookie: string): Promise<string[]> => (await (await me.onRequest({ request: rq('/api/me/journal', cookie), env, params: { kind: 'journal' } })).json()).items.map((x: any) => x.key).sort();
async function stripeSends(type: string, object: any, previous_attributes?: object): Promise<number> {
  const p = JSON.stringify({ id: `evt_${type}`, type, data: { object, previous_attributes } }), t = Math.floor(Date.now() / 1000);
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('wh'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${t}.${p}`))).toString('hex');
  return (await hook.onRequestPost({ request: new Request('https://ryuu.test/api/stripe-webhook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: p }), env })).status;
}

test('members from before this change stay signed in, with their saved work', async () => {
  monthly('old', 'old@t.test');
  raw.prepare("INSERT INTO users (email, customer, pass, display_name, created) VALUES ('old@t.test', 'cus_old', ?, 'Olda', 1)").run(await D.hashPassword('old-password-1'));
  raw.exec("INSERT INTO member_data VALUES ('cus_old', 'journal', 'entry-one', '{}', 1)");
  const before = (await M.memberCookie(env, 'cus_old', 'sub_old')).split(';')[0];
  assert.equal((await who(before)).who, 'cus_old', 'the id their work is kept under');
  assert.deepEqual(await work(before), ['entry-one']);
  const again = cookieIn(await enter('old@t.test', 'old-password-1'));
  assert.deepEqual(await work(again), ['entry-one'], 'after signing in again');
  assert.equal((await acct(before)).displayName, 'Olda');
  assert.equal((await acct(before)).confirm, undefined);
  raw.exec("INSERT INTO users (email, access, created) VALUES ('gift@t.test', 'granted', 1)");
  const id = one("SELECT id FROM users WHERE email = 'gift@t.test'").id;
  assert.equal((await who((await M.grantCookie(env, id)).split(';')[0])).who, `user:${id}`);
});

test('a payment with someone else\'s email never opens or changes their account', async () => {
  monthly('victim', 'victim@t.test'); monthly('other', 'victim@t.test');
  raw.prepare("INSERT INTO users (email, customer, pass, display_name, created) VALUES ('victim@t.test', 'cus_victim', ?, 'Vic', 1)").run(await D.hashPassword('victim-pass-1'));
  checkouts.cs_other = { id: 'cs_other', mode: 'subscription', status: 'complete', payment_status: 'paid', customer: 'cus_other', subscription: 'sub_other', created: Math.floor(Date.now() / 1000), customer_details: { email: 'victim@t.test' } };
  const c = cookieIn(await back('cs_other'));
  assert.equal((await who(c)).who, 'cus_other', 'they have their own membership');
  const a = await acct(c);
  assert.equal(a.confirm, true); assert.equal(a.displayName, '', 'nothing of the account is shown');
  assert.equal((await save(c, { password: 'attacker-pass-1' })).status, 403);
  assert.equal((await save(c, { displayName: 'Mallory' })).status, 403);
  assert.equal((await enter('victim@t.test', 'attacker-pass-1')).status, 401);
  assert.equal((await who(cookieIn(await enter('victim@t.test', 'victim-pass-1')))).customer, 'cus_victim');
  // The same with a Lifetime purchase: the access is added, a link goes to the email, and this browser is not signed in.
  life('cs_life_other', 'victim@t.test'); mails = [];
  const r = await back('cs_life_other');
  assert.match(r.headers.get('location')!, /error=confirm/); assert.equal(cookieIn(r), '');
  assert.equal(one("SELECT access FROM users WHERE email = 'victim@t.test'").access, 'lifetime');
  assert.deepEqual([...new Set(mails.map((m) => m.to[0]))], ['victim@t.test']);
  assert.equal((await who(c)).who, 'cus_other', 'still not theirs');
});

test('an account made by an unconfirmed payment starts clean for the person who owns the email', async () => {
  monthly('squat', 'late@t.test');
  const c = (await M.memberCookie(env, 'cus_squat', 'sub_squat')).split(';')[0], r = await save(c, { password: 'squatter-pass-1', displayName: 'Squat' });
  assert.equal(r.status, 200);
  const own = cookieIn(r); assert.ok(own); assert.match((await who(own)).who, /^user:/);
  assert.equal((await enter('late@t.test', 'squatter-pass-1')).status, 200, 'the buyer uses it meanwhile');
  monthly('late', 'late@t.test');
  mails = []; await ask('late@t.test');
  const opened = await openLink(lastToken());
  assert.match(opened.headers.get('location')!, /first=1/);
  assert.equal((await enter('late@t.test', 'squatter-pass-1')).status, 401);
  assert.equal((await who(own)).ok, false, 'the earlier sign-in ended');
  assert.equal((await who(c)).ok, false, 'and so did the one from the payment itself');
  // Back through the payment link (it works again for an hour): their own membership, never the account.
  const again = (await M.memberCookie(env, 'cus_squat', 'sub_squat')).split(';')[0];
  assert.equal((await who(again)).who, 'cus_squat'); assert.equal((await who(again)).user, undefined);
  assert.equal((await save(again, { password: 'squatter-pass-2' })).status, 403);
});

// ---- the first emailed link and the password set before it ----
const linkFor = async (email: string, cookie = ''): Promise<Response> => { mails = []; await ask(email); return openLink(lastToken(), cookie); };
const sub = (id: string, n: string, email: string): void => { monthly(n, email); checkouts[id] = { id, mode: 'subscription', status: 'complete', payment_status: 'paid', customer: `cus_${n}`, subscription: `sub_${n}`, created: Math.floor(Date.now() / 1000), customer_details: { email } }; };
const NOTICE = /\/account\?first=1&new=1$/;

test('first emailed link: the browser that set the password, or signed in with it, keeps it; other sign-ins end', async () => {
  for (const [n, viaLogin] of [['k1', false], ['k2', true]] as const) {
    const email = `${n}@t.test`; sub(`cs_${n}`, n, email);
    let own = cookieIn(await save(cookieIn(await back(`cs_${n}`)), { password: 'keeper-pass-1' }));
    const device = cookieIn(await enter(email, 'keeper-pass-1')); if (viaLogin) own = device;
    const elsewhere = cookieIn(await enter(email, 'keeper-pass-1')); await new Promise((r) => setTimeout(r, 4));
    const r = await linkFor(email, own), now = cookieIn(r);
    assert.doesNotMatch(r.headers.get('location')!, /new=1/); assert.equal((await who(now)).ok, true);
    assert.equal((await enter(email, 'keeper-pass-1')).status, 200, 'the password still works');
    assert.equal((await who(elsewhere)).ok, false, 'the other device is signed out');
    assert.equal(one('SELECT email_ok FROM users WHERE email = ?', email).email_ok > 1, true);
    // Confirmed now: later links, from anywhere, leave the password alone.
    assert.doesNotMatch((await linkFor(email)).headers.get('location')!, /new=1/); assert.equal((await enter(email, 'keeper-pass-1')).status, 200);
  }
});

test('first emailed link: opened signed out or on another device, the password ends and the page is told', async () => {
  sub('cs_k3', 'k3', 'k3@t.test');
  const own = cookieIn(await save(cookieIn(await back('cs_k3')), { password: 'keeper-pass-3' })); await new Promise((r) => setTimeout(r, 4));
  const r = await linkFor('k3@t.test');
  assert.match(r.headers.get('location')!, NOTICE); assert.doesNotMatch(r.headers.get('location')!, /k3|@/, 'nothing about the account in the address');
  assert.equal(cookieIn(r, 'ryuu_pw'), 'ryuu_pw=', 'the browser no longer expects a password');
  assert.equal((await enter('k3@t.test', 'keeper-pass-3')).status, 401); assert.equal((await who(own)).ok, false);
  const c = cookieIn(r); assert.equal((await acct(c)).hasPassword, false);
  assert.equal((await save(c, { password: 'keeper-pass-4' })).status, 200); assert.equal((await enter('k3@t.test', 'keeper-pass-4')).status, 200);
});

test('first emailed link: a stranger who paid with this email and sent the payment link on keeps nothing', async () => {
  sub('cs_x', 'x', 'owner-of@t.test');
  const stranger = cookieIn(await save(cookieIn(await back('cs_x')), { password: 'stranger-pass-1' }));
  // The owner of the email opens the payment link the stranger sent: signed in to the same account, without knowing its password.
  const owner = cookieIn(await back('cs_x')); assert.equal((await who(owner)).user, (await who(stranger)).user);
  assert.equal((await who(owner)).tag, ''); await new Promise((r) => setTimeout(r, 4));
  const r = await linkFor('owner-of@t.test', owner);
  assert.match(r.headers.get('location')!, NOTICE);
  assert.equal((await enter('owner-of@t.test', 'stranger-pass-1')).status, 401, 'the password is dead');
  assert.equal((await who(stranger)).ok, false, 'and so is the session'); assert.equal((await who(owner)).ok, false);
  assert.equal((await who(cookieIn(r))).ok, true);
  assert.equal((await enter('owner-of@t.test', 'stranger-pass-1')).status, 401);
});

test('first emailed link: a session from before a password change, or from before sessions recorded it, has not shown the password', async () => {
  sub('cs_k5', 'k5', 'k5@t.test');
  const own = cookieIn(await save(cookieIn(await back('cs_k5')), { password: 'keeper-pass-5' })), tag = (await who(own)).tag; assert.ok(tag);
  assert.ok(!Buffer.from(own.split('=')[1]!.split('.')[0]!, 'base64url').toString().includes(one("SELECT pass FROM users WHERE email = 'k5@t.test'").pass), 'the stored password is not in the cookie');
  const id = (await who(own)).user, old = (await M.memberCookie(env, 'cus_k5', 'sub_k5', 0, id)).split(';')[0];
  assert.equal((await who(old)).user, id);
  raw.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await D.hashPassword('changed-pass-5'), id);
  assert.match((await linkFor('k5@t.test', own)).headers.get('location')!, NOTICE, 'an older password');
  sub('cs_k6', 'k6', 'k6@t.test'); await save(cookieIn(await back('cs_k6')), { password: 'keeper-pass-6' });
  const id6 = one("SELECT id FROM users WHERE email = 'k6@t.test'").id;
  assert.match((await linkFor('k6@t.test', (await M.memberCookie(env, 'cus_k6', 'sub_k6', 0, id6)).split(';')[0])).headers.get('location')!, NOTICE, 'a session without the record');
});

test('a payment link used before or first opened late says the access is on only when it is', async () => {
  const at = async (id: string): Promise<string> => (await back(id)).headers.get('location')!.split('error=')[1] ?? '';
  sub('cs_late', 'lateopen', 'lateopen@t.test'); checkouts.cs_late.created -= 2 * 86400; assert.equal(await at('cs_late'), 'done');
  raw.exec("INSERT INTO users (email, customer, paused, created) VALUES ('lateopen@t.test', 'cus_else', 1, 1)"); assert.equal(await at('cs_late'), 'old');
  sub('cs_gone', 'gone', 'gone@t.test'); checkouts.cs_gone.created -= 2 * 86400; subs.sub_gone.status = 'canceled'; assert.equal(await at('cs_gone'), 'unpaid');
  life('cs_ll', 'll@t.test'); await back('cs_ll'); raw.exec("UPDATE checkouts SET used = used - 7200000 WHERE id = 'cs_ll'"); assert.equal(await at('cs_ll'), 'done');
  raw.exec("UPDATE users SET access = 'stripe' WHERE email = 'll@t.test'"); assert.equal(await at('cs_ll'), 'old');
});

test('rejoining with a new payment: an emailed link joins the old account, saved work and all', async () => {
  monthly('first', 'back@t.test');
  const c1 = cookieIn(await save((await M.memberCookie(env, 'cus_first', 'sub_first')).split(';')[0], { password: 'rejoiner-pass-1' }));
  await put(c1, 'from-first', 'a');
  subs.sub_first.status = 'canceled'; monthly('second', 'back@t.test');
  const c2 = (await M.memberCookie(env, 'cus_second', 'sub_second')).split(';')[0];
  assert.deepEqual(await work(c2), []); await put(c2, 'from-second', 'b');
  mails = []; await ask('back@t.test');
  const c3 = cookieIn(await openLink(lastToken()));
  assert.deepEqual(await work(c3), ['from-first', 'from-second']);
  assert.equal((await who(c3)).customer, 'cus_second');
});

// ---- saved work is brought together once, and what a member did since stands ----
const drop = (cookie: string, key: string): Promise<Response> => me.onRequest({ request: new Request(`https://ryuu.test/api/me/journal?key=${key}`, { method: 'DELETE', headers: { Cookie: cookie } }), env, params: { kind: 'journal' } });
const note = async (cookie: string, key: string): Promise<string> => (await (await me.onRequest({ request: rq('/api/me/journal', cookie), env, params: { kind: 'journal' } })).json()).items.find((x: any) => x.key === key)?.value.note;
const later = (): Promise<void> => new Promise((r) => setTimeout(r, 4));
const plain = async (n: string): Promise<string> => (await M.memberCookie(env, `cus_${n}`, `sub_${n}`)).split(';')[0];

test('saved work: what was deleted stays deleted and what was edited stays edited after signing in again', async () => {
  monthly('w1', 'w1@t.test'); const a = await plain('w1');
  for (const k of ['stays', 'edited', 'deleted']) await put(a, `${k}-1`, 'old');
  const b = cookieIn(await save(a, { password: 'worker-pass-1' })); await later();
  await drop(b, 'deleted-1'); await put(b, 'edited-1', 'new');
  for (let i = 0; i < 2; i++) {
    const c = cookieIn(await enter('w1@t.test', 'worker-pass-1'));
    assert.deepEqual(await work(c), ['edited-1', 'stays-1']); assert.equal(await note(c, 'edited-1'), 'new');
  }
  assert.equal(one("SELECT COUNT(*) n FROM member_data WHERE who = 'cus_w1'").n, 3, 'the old rows are untouched');
});

test('saved work: an interrupted copy leaves nothing half done, lets the person in, and is finished next time', async () => {
  monthly('w2', 'w2@t.test'); monthly('w2b', 'w2@t.test');
  const b = cookieIn(await save(await plain('w2'), { password: 'worker-pass-2' })); await put(b, 'mine-1', 'newer');
  const other = await plain('w2b'); await put(other, 'theirs-1', 'x'); await put(other, 'theirs-2', 'x'); await put(other, 'mine-1', 'older');
  raw.exec("UPDATE member_data SET updated = updated - 1000 WHERE who = 'cus_w2b'");
  subs.sub_w2.status = 'canceled';
  // The last step, the mark, fails: the copy before it is undone with it.
  raw.exec("CREATE TRIGGER broken BEFORE INSERT ON work_log WHEN NEW.what = 'from:cus_w2b' BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  mails = []; await ask('w2@t.test'); const c = cookieIn(await openLink(lastToken()));
  assert.equal((await who(c)).ok, true, 'signed in'); assert.deepEqual(await work(c), ['mine-1'], 'nothing half copied');
  // Between the two tries: an item is deleted here that the other id also has.
  await drop(c, 'theirs-2'); await put(c, 'mine-1', 'newest');
  raw.exec('DROP TRIGGER broken');
  mails = []; await ask('w2@t.test'); const e = cookieIn(await openLink(lastToken()));
  assert.deepEqual(await work(e), ['mine-1', 'theirs-1']); assert.equal(await note(e, 'mine-1'), 'newest');
  assert.equal(one("SELECT COUNT(*) n FROM member_data WHERE who = 'cus_w2b'").n, 3);
});

test('saved work: a member from before who rejoined under a new Stripe customer has both, once', async () => {
  monthly('r1', 'r@t.test'); monthly('r2', 'r@t.test'); subs.sub_r1.status = 'canceled';
  raw.prepare("INSERT INTO users (email, customer, pass, created) VALUES ('r@t.test', 'cus_r1', ?, 1)").run(await D.hashPassword('rejoin-pass-1'));
  raw.exec("INSERT INTO member_data VALUES ('cus_r1', 'journal', 'year-one', '{}', 1), ('cus_r1', 'journal', 'year-one-b', '{}', 1)");
  const fresh = await plain('r2'); await put(fresh, 'year-two', 'x');
  const c = cookieIn(await enter('r@t.test', 'rejoin-pass-1'));
  assert.deepEqual(await work(c), ['year-one', 'year-one-b', 'year-two']); await later();
  await drop(c, 'year-one-b'); await drop(c, 'year-two'); await later();
  // The other browser, not yet joined, saves something more: it comes over at the next sign-in, the deleted ones do not.
  await put(fresh, 'year-three', 'x');
  assert.deepEqual(await work(cookieIn(await enter('r@t.test', 'rejoin-pass-1'))), ['year-one', 'year-three']);
});

test('saved work: two sign-ins at the same moment', async () => {
  monthly('t1', 't@t.test'); monthly('t2', 't@t.test'); subs.sub_t1.status = 'canceled';
  raw.prepare("INSERT INTO users (email, customer, pass, created) VALUES ('t@t.test', 'cus_t1', ?, 1)").run(await D.hashPassword('twice-pass-1'));
  raw.exec("INSERT INTO member_data VALUES ('cus_t1', 'journal', 'one-one', '{}', 1), ('cus_t2', 'journal', 'two-two', '{}', 1)");
  const both = await Promise.all([1, 2, 3, 4].map(() => enter('t@t.test', 'twice-pass-1')));
  const ids = await Promise.all(both.map(async (r) => (await who(cookieIn(r))).who));
  assert.equal(new Set(ids).size, 1, ids.join()); assert.deepEqual(await work(cookieIn(both[0]!)), ['one-one', 'two-two']);
  await drop(cookieIn(both[0]!), 'one-one');
  assert.deepEqual(await work(cookieIn((await Promise.all([enter('t@t.test', 'twice-pass-1'), enter('t@t.test', 'twice-pass-1')]))[1]!)), ['two-two']);
});

test('saved work: without its table everyone still signs in, saves and deletes, and it makes itself again', async () => {
  monthly('n1', 'n@t.test'); const a = await plain('n1'); await put(a, 'before-1', 'x');
  const real = env.RYUU_DB.prepare, blocked = (s: string): any => real(/work_log/.test(s) ? 'SELECT * FROM not_there' : s);
  env.RYUU_DB.prepare = blocked;
  try {
    const r = await save(a, { password: 'notable-pass-1' }); assert.equal(r.status, 200);
    const c = cookieIn(await enter('n@t.test', 'notable-pass-1')); assert.equal((await who(c)).ok, true);
    await put(c, 'during-1', 'x'); await put(c, 'during-2', 'x'); assert.equal((await drop(c, 'during-2')).status, 200);
    assert.deepEqual(await work(c), ['before-1', 'during-1']);
  } finally { env.RYUU_DB.prepare = real; }
  raw.exec('DROP TABLE work_log');
  await enter('n@t.test', 'notable-pass-1');
  assert.ok(one("SELECT 1 x FROM sqlite_master WHERE name = 'work_log'"));
  assert.deepEqual(await work(cookieIn(await enter('n@t.test', 'notable-pass-1'))), ['before-1', 'during-1']);
});

test('upgrading to Lifetime keeps saved work; the monthly plan is flagged, both are told, and it can be cancelled', async () => {
  monthly('up', 'up@t.test');
  const c = cookieIn(await save((await M.memberCookie(env, 'cus_up', 'sub_up')).split(';')[0], { password: 'upgrader-pass-1' }));
  await put(c, 'my-journal', 'x'); const id = (await who(c)).who;
  life('cs_up', 'up@t.test', 'cus_newup'); people.cus_newup = 'up@t.test'; mails = [];
  const r = await back('cs_up', c); assert.match(r.headers.get('location')!, /welcome\?status=succeeded&plan=lifetime/);
  const l = cookieIn(r); assert.equal((await who(l)).who, id); assert.deepEqual(await work(l), ['my-journal']);
  assert.equal(mails.filter((m) => /still running/.test(m.subject)).length, 1);
  assert.equal(one("SELECT COUNT(*) n FROM flags WHERE email = 'up@t.test'").n, 1);
  assert.equal(await stripeSends('checkout.session.completed', checkouts.cs_up), 200);
  assert.equal(one("SELECT COUNT(*) n FROM flags WHERE email = 'up@t.test'").n, 1, 'once');
  // The email is not confirmed yet, but the plan is the one that made the account.
  assert.equal((await (await portal.onRequestPost({ request: rq('/api/billing-portal', l, {}), env })).json()).url, 'portal:cus_up');
  assert.equal((await acct(l, '?plan=1')).plan.status, 'active');
  assert.equal(subs.sub_up.status, 'active', 'never cancelled for them');
  subs.sub_up.status = 'canceled';
  assert.equal((await acct(l, '?plan=1')).plan, null);
  assert.equal((await portal.onRequestPost({ request: rq('/api/billing-portal', l, {}), env })).status, 400);
});

test('a checkout counts once: its link does not bring back access the owner ended, and signs in only at first', async () => {
  life('cs_once', 'once@t.test');
  const c = cookieIn(await back('cs_once')); assert.equal((await who(c)).lifetime, true);
  const owner = (await M.ownerCookie(env)).split(';')[0];
  const act = (body: object): Promise<Response> => office.onRequest({ request: rq('/api/office/members', owner, body), env, params: { path: ['members'] } });
  assert.equal((await act({ action: 'end-lifetime', email: 'once@t.test' })).status, 200);
  assert.equal((await who(c)).ok, false);
  await back('cs_once'); await stripeSends('checkout.session.completed', checkouts.cs_once);
  assert.equal(one("SELECT access FROM users WHERE email = 'once@t.test'").access, 'stripe');
  life('cs_link', 'link@t.test'); await back('cs_link'); assert.ok(cookieIn(await back('cs_link')), 'a reload is fine');
  raw.exec("UPDATE checkouts SET used = used - 7200000 WHERE id = 'cs_link'");
  assert.match((await back('cs_link')).headers.get('location')!, /error=done/);
  // A purchase from before checkouts were recorded, ended by the owner since.
  raw.exec("INSERT INTO users (email, created) VALUES ('ended@t.test', 1)"); life('cs_old', 'ended@t.test'); checkouts.cs_old.created -= 10 * 86400;
  await back('cs_old'); assert.equal(one("SELECT access FROM users WHERE email = 'ended@t.test'").access, 'stripe');
});

test('emailed links work once, survive being looked at, and are not a session', async () => {
  mails = []; await ask('old@t.test'); const t = lastToken();
  for (let i = 0; i < 2; i++) { const g = await signin.onRequestGet({ request: rq(`/api/signin?t=${encodeURIComponent(t)}`), env }); assert.equal(g.status, 200); assert.equal(cookieIn(g), ''); assert.ok((await g.text()).includes(t)); }
  assert.equal((await who(`ryuu_member=${t}`)).ok, false);
  assert.ok(cookieIn(await openLink(t)));
  assert.match((await openLink(t)).headers.get('location')!, /error=used/);
});

test('changing a password signs out the other devices, not this one', async () => {
  const a = cookieIn(await enter('old@t.test', 'old-password-1')), b = (await M.memberCookie(env, 'cus_old', 'sub_old')).split(';')[0];
  await new Promise((r) => setTimeout(r, 5));
  const now = cookieIn(await save(a, { password: 'new-password-22' }));
  assert.equal((await who(now)).ok, true); assert.equal((await who(a)).ok, false); assert.equal((await who(b)).ok, false);
  assert.deepEqual(await work(now), ['entry-one']);
});

test('sign-in emails: 3 to an address and 10 from a connection in 15 minutes', async () => {
  mails = []; const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await ask('gift@t.test', '9.9.9.9')).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429, 429]); assert.equal(mails.length, 3);
  const many = []; for (let i = 0; i < 8; i++) many.push((await ask(`nobody${i}@t.test`, '9.9.9.9')).status);
  assert.deepEqual(many, [200, 200, 200, 200, 429, 429, 429, 429], 'the same answer for an address with no membership');
});

test('payments: nothing before the money arrives, refunds and disputes are flagged, a failed renewal is told once', async () => {
  life('cs_slow', 'slow@t.test'); mails = [];
  assert.equal(await stripeSends('checkout.session.completed', { ...checkouts.cs_slow, payment_status: 'unpaid' }), 200);
  assert.equal(mails.length, 0); assert.equal(one("SELECT 1 x FROM users WHERE email = 'slow@t.test'"), undefined);
  await stripeSends('checkout.session.async_payment_succeeded', checkouts.cs_slow);
  assert.equal(mails.length, 1); assert.equal(one("SELECT access FROM users WHERE email = 'slow@t.test'").access, 'lifetime');
  const refund = { id: 'ch_1', customer: 'cus_cs_slow', amount: 45000, amount_refunded: 45000, refunded: true, currency: 'usd', billing_details: { email: 'slow@t.test' } };
  await stripeSends('charge.refunded', refund); await stripeSends('charge.refunded', refund);
  await stripeSends('charge.dispute.created', { id: 'dp_1', charge: 'ch_9', amount: 4500, currency: 'usd', reason: 'fraudulent', status: 'needs_response' });
  const rows = raw.prepare("SELECT kind, email, detail FROM flags WHERE ref LIKE 'refund%' OR ref LIKE 'charge.%' ORDER BY id").all() as any[];
  assert.deepEqual(rows.map((r) => [r.kind, r.email]), [['Full refund', 'slow@t.test'], ['Dispute opened', 'refund@t.test']]);
  assert.equal(rows[0].detail, '450.00 USD of 450.00 USD');
  assert.equal(one("SELECT access FROM users WHERE email = 'slow@t.test'").access, 'lifetime', 'access is the owner\'s decision');
  monthly('due', 'due@t.test', 'past_due'); mails = [];
  await stripeSends('customer.subscription.updated', subs.sub_due, { status: 'active' });
  await stripeSends('customer.subscription.updated', subs.sub_due, { latest_invoice: 'in_1' });
  assert.deepEqual(mails.map((m) => m.subject), ['Your Ryuu Membership payment did not go through']);
});

test('with the database unreachable, people checked recently stay in and the owner\'s settings hold', async () => {
  const id = one("SELECT id FROM users WHERE email = 'gift@t.test'").id, c = (await M.grantCookie(env, id)).split(';')[0];
  await D.saveSettings(env, { astraeus: 'on' }); assert.equal((await D.settings(env)).astraeus, 'on'); assert.equal((await who(c)).ok, true);
  const down = { ...env, RYUU_DB: { prepare: () => { throw new Error('limit'); }, batch: async () => { throw new Error('limit'); } } };
  const real = Date.now;
  try {
    assert.equal((await M.readMember(rq('/', c), down)).ok, true);
    Date.now = () => real() + 60_000; assert.equal((await D.settings(down)).astraeus, 'on');
    Date.now = () => real() + 7 * 3600_000; assert.equal((await M.readMember(rq('/', c), down)).ok, false, 'not for ever');
  } finally { Date.now = real; }
});

test('scheduled jobs: closed to others once CRON_SECRET is set, and they never answer with numbers', async () => {
  const cron = await fn('api/cron/renewals.js'), go = (e: any, h: object = {}): Promise<Response> => { kept.clear(); return cron.onRequestPost({ request: new Request('https://ryuu.test/api/cron/renewals', { method: 'POST', headers: h as any }), env: e }); };
  assert.deepEqual(await (await go(env)).json(), { ok: true });
  assert.match(one("SELECT value FROM cache WHERE key = 'cron_renewals_ok'").value, /checked/);
  const shut = { ...env, CRON_SECRET: 'a-secret' };
  assert.equal((await go(shut)).status, 401); assert.equal((await go(shut, { Authorization: 'Bearer a-secret' })).status, 200);
});

test('usage pings: at most 30 a minute from one connection', async () => {
  const ping = await fn('api/ping.js'); kept.clear();
  for (let i = 0; i < 50; i++) await ping.onRequestPost({ request: rq('/api/ping', '', { id: `visitor${String(i).padStart(4, '0')}`, page: 'chart' }, { 'CF-Connecting-IP': '8.8.8.8' }), env });
  assert.ok(one("SELECT COUNT(*) n FROM pings WHERE who LIKE 'v:%'").n <= 31);
});

test('wallet groups: a run writes one row for its wallets, and a wallet that fails keeps its last read', async () => {
  const co = await fn('_lib/cohorts.js'), all = Array.from({ length: 90 }, (_, i) => String(i).padStart(40, '0')), real = globalThis.fetch;
  let dead = '';
  globalThis.fetch = (async (_u: any, o: any) => { const b = JSON.parse(o.body); if (b.user === dead) return J({}, 500); return J(b.type === 'clearinghouseState' ? { assetPositions: [{ position: { coin: 'BTC', szi: '1', positionValue: '10' } }] } : []); }) as any;
  const e = { ...env, ASSETS: { fetch: async () => J({ wallets: all, groups: [{ pos: all.map((_, i) => i) }] }) } };
  raw.prepare('INSERT INTO cohort_pos VALUES (?, ?, ?)').run(`0x${all[89]}`, Date.now() - 60_000, '[["ETH",1,5]]');
  try {
    await co.cohortRun(e, 'https://x'); let s = await co.cohortSnapshot(e);
    assert.equal(s.read, 41, '40 read now, one from before the change'); assert.equal(s.posTimes, undefined, 'only for who asks');
    const timed = await co.cohortSnapshot(e, { times: true }); assert.deepEqual(Object.keys(timed.posTimes).sort(), Object.keys(timed.pos).sort(), 'every wallet read, from the packs and from before the change');
    assert.ok(timed.at - timed.posTimes[`0x${all[89]}`] >= 60_000 && timed.at - timed.posTimes[`0x${all[0]}`] < 30_000, 'each with the time of its own read'); assert.equal(timed.positionsAt, Math.max(...Object.values(timed.posTimes) as number[]));
    assert.equal(one('SELECT COUNT(*) n FROM cohort_pack').n, 1);
    await co.cohortRun(e, 'https://x'); await co.cohortRun(e, 'https://x'); dead = `0x${all[3]}`; await co.cohortRun(e, 'https://x');
    s = await co.cohortSnapshot(e); assert.equal(s.read, 90); assert.equal(s.total, 90); assert.equal(s.pos[dead][0][0], 'BTC'); assert.equal(s.pos[`0x${all[89]}`][0][0], 'BTC');
    assert.equal(one('SELECT COUNT(*) n FROM cohort_pack').n, 3);
  } finally { globalThis.fetch = real; }
});

test('Astraeus: the month and spending limits are off by default, count when set, and never stop the owner', { skip: !ai }, async () => {
  const day = new Date().toISOString().slice(0, 10);
  raw.prepare("INSERT INTO ai_usage (day, who, questions, tin, tout, tcache, tcw) VALUES (?, 'user:77', 5, 0, 100000, 0, 0)").run(day);
  assert.equal(await ai.overBudget(d, 'user:77', D.DEFAULTS), '');
  assert.match(await ai.overBudget(d, 'user:77', { ai_month_limit: '5', ai_day_spend: '0' }), /this month/);
  assert.match(await ai.overBudget(d, 'user:78', { ai_month_limit: '5', ai_day_spend: '2' }), /resting/);
  assert.equal(await ai.overBudget(d, 'user:78', { ai_month_limit: '5', ai_day_spend: '2.01' }), '');
  assert.equal(await ai.overBudget(d, 'owner', { ai_month_limit: '1', ai_day_spend: '0.01' }), '');
});

test('files Cloudflare serves by itself are never ones that need a sign-in', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ryuu-'));
  fs.mkdirSync(path.join(dir, 'assets')); fs.mkdirSync(path.join(dir, 'terminal/assets'), { recursive: true });
  for (const f of ['members.html', 'assets/site.js', 'assets/academy-lessons.js', 'assets/cohorts.js', 'assets/office.js', 'assets/office-chat.js', 'terminal/index.html', 'terminal/assets/main-1.js']) fs.writeFileSync(path.join(dir, f), 'x');
  execFileSync(process.execPath, ['scripts/ryuu-routes.mjs', dir]);   // as deploy.ps1 runs it: a process of its own
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '_routes.json'), 'utf8')), { version: 1, include: ['/*'], exclude: ['/assets/site.js', '/terminal/assets/main-1.js'] });
  const { openFiles } = await import(pathToFileURL(path.resolve('scripts/ryuu-routes.mjs')).href);
  await D.settings(env);
  await assert.rejects(openFiles(dir), /strict settings/, 'it refuses to guess');
});
