// A one-time payment gives Lifetime only when it bought Lifetime; anything else is put to the owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, cookieIn, d1, fn, rq, useCache } from './ryuu-kit.mjs';

useCache();
const LINK = 'https://buy.stripe.com/life-link', sessions: Record<string, any> = {}, links: Record<string, string> = { plink_life: LINK, plink_other: 'https://buy.stripe.com/other' }, items: Record<string, string> = {};
let mails = 0, down = false; const sent: any[] = [];
globalThis.fetch = (async (input: any, init: any) => {
  const u = decodeURIComponent(String(input)); let m;
  if (u.includes('resend')) { mails++; sent.push(JSON.parse(init.body)); return answer({ id: 'm' }); }
  if (down) return answer({ error: { message: 'down' } }, 500);
  if ((m = u.match(/checkout\/sessions\/(\w+)\/line_items/))) return answer({ data: [{ price: { id: items[m[1]!] ?? 'price_x' } }] });
  if ((m = u.match(/checkout\/sessions\/(\w+)/))) return answer(sessions[m[1]!]);
  if ((m = u.match(/payment_links\/(\w+)/))) return answer({ id: m[1], url: links[m[1]!] });
  return answer({ data: [] });
}) as any;
const env: any = { RYUU_DB: d1(), SESSION_SECRET: 'test-secret-life', STRIPE_SECRET_KEY: 'fake', RESEND_API_KEY: 'fake', STRIPE_WEBHOOK_SECRET: 'wh' };
const D = await fn('_lib/db.js'), activate = await fn('api/activate.js'), hook = await fn('api/stripe-webhook.js');
await D.db(env); await D.saveSettings(env, { pay_link_life: LINK, price_id_life: 'price_life' });
const raw = env.RYUU_DB.raw, access = (e: string): any => raw.prepare('SELECT access FROM users WHERE email = ?').get(e)?.access;
const pay = (id: string, more: object): any => (sessions[id] = { id, mode: 'payment', status: 'complete', payment_status: 'paid', customer: `cus_${id}`, created: Math.floor(Date.now() / 1000), customer_details: { email: `${id}@ryuu.test` }, ...more });
const back = async (id: string): Promise<Response> => activate.onRequestGet({ request: rq(`/api/activate?session_id=${id}`), env });
async function event(id: string): Promise<number> {
  const p = JSON.stringify({ id: `evt_${id}`, type: 'checkout.session.completed', data: { object: sessions[id] } }), t = Math.floor(Date.now() / 1000);
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('wh'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${t}.${p}`))).toString('hex');
  return (await hook.onRequestPost({ request: new Request('https://ryuu.test/api/stripe-webhook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: p }), env })).status;
}

test('Lifetime bought on the join page, by its Payment Link or at its price is given', async () => {
  pay('cs_join', { metadata: { plan: 'life' } }); pay('cs_link', { payment_link: 'plink_life' }); pay('cs_price', { payment_link: 'plink_other' }); items.cs_price = 'price_life';
  for (const id of ['cs_join', 'cs_link', 'cs_price']) { assert.ok(cookieIn(await back(id)), id); assert.equal(access(`${id}@ryuu.test`), 'lifetime', id); }
});
test('another one-time payment gives no access, sends the buyer nothing, and is put to the owner at once, once', async () => {
  pay('cs_other', { payment_link: 'plink_other' }); mails = 0; sent.length = 0;
  const r = await back('cs_other');
  assert.equal(cookieIn(r), ''); assert.match(r.headers.get('Location')!, /error=other$/); assert.equal(access('cs_other@ryuu.test'), undefined);
  assert.equal(await event('cs_other'), 200, 'Stripe need not send it again'); await back('cs_other');
  assert.equal(mails, 1); assert.deepEqual(sent[0].to, ['support@ryuucapital.xyz']); assert.match(sent[0].text, /Back Office/); assert.doesNotMatch(JSON.stringify(sent[0]), /cs_other@/, 'the buyer is named in the Back Office only'); assert.equal(access('cs_other@ryuu.test'), undefined);
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM flags WHERE email = 'cs_other@ryuu.test'").get().n, 1);
});
test('an existing member is not changed by it, and a Lifetime member\'s old link still works', async () => {
  raw.exec("INSERT INTO users (email, access, until, created) VALUES ('cs_free@ryuu.test', 'granted', 99999999999999, 1)");
  pay('cs_free', {}); await back('cs_free'); assert.equal(access('cs_free@ryuu.test'), 'granted');
  await D.saveSettings(env, { pay_link_life: 'https://buy.stripe.com/new-link', price_id_life: 'price_new' });
  assert.ok(cookieIn(await back('cs_link')), 'the owner changed the link since'); assert.equal(access('cs_link@ryuu.test'), 'lifetime');
  raw.exec("INSERT INTO users (email, access, created) VALUES ('cs_before@ryuu.test', 'lifetime', 1)"); pay('cs_before', { payment_link: 'plink_life' });
  assert.match((await back('cs_before')).headers.get('Location')!, /error=confirm$/, 'bought before checkouts were recorded'); assert.equal(access('cs_before@ryuu.test'), 'lifetime');
});
test('when Stripe cannot be asked nothing is decided, and Stripe sends it again', async () => {
  pay('cs_down', { payment_link: 'plink_life' }); down = true;
  assert.equal(await event('cs_down'), 500); assert.equal(raw.prepare("SELECT COUNT(*) n FROM flags WHERE email = 'cs_down@ryuu.test'").get().n, 0); down = false;
});
