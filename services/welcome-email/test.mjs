// node --test test.mjs: the handler on plain events, in dry-run mode (nothing is sent; the email is written to a temporary folder).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleEvent, settings } from './handler.mjs';
import { renderWelcome } from './email.mjs';

async function fresh() {
  const dir = await mkdtemp(join(tmpdir(), 'ryuu-welcome-'));
  return settings({ DRY_RUN: '1', OUTBOX_DIR: join(dir, 'outbox'), SENT_FILE: join(dir, 'sent.json'), SITE_URL: 'https://ryuu.test' });
}
const paid = (over = {}) => ({ type: 'payment.succeeded', data: { id: 'pay_1', billing_reason: 'subscription_create', customer_email: 'trader@example.com', ...over } });

test('a first payment writes one welcome email, and a retry of the same payment sends nothing more', async () => {
  const cfg = await fresh();
  const first = await handleEvent(paid(), cfg);
  assert.equal(first.action, 'sent'); assert.equal(first.to, 'trader@example.com'); assert.equal(first.dryRun, true);
  const again = await handleEvent(paid(), cfg);
  assert.deepEqual(again, { action: 'skipped', reason: 'already welcomed' });
  assert.deepEqual(await readdir(cfg.outbox), ['pay_1.html']);
});

test('renewals, other events and payments without an email send nothing', async () => {
  const cfg = await fresh();
  assert.equal((await handleEvent(paid({ billing_reason: 'subscription_cycle' }), cfg)).action, 'ignored');
  assert.equal((await handleEvent({ type: 'membership.deactivated', data: {} }, cfg)).action, 'ignored');
  assert.equal((await handleEvent(paid({ id: 'pay_2', customer_email: null }), cfg)).action, 'skipped');
});

test('the email is Ryuu Capital only: its links stay on the site, and it names no other brand', async () => {
  const cfg = await fresh();
  await handleEvent(paid({ id: 'pay_3' }), cfg);
  const html = await readFile(join(cfg.outbox, 'pay_3.html'), 'utf8');
  const { text, subject } = renderWelcome(cfg.links);
  for (const s of [html, text, subject]) assert.ok(!/whop|liquiditymapper|karl|binance|hypertracker|marketlens/i.test(s), 'another brand is named');
  assert.match(html, /href="https:\/\/ryuu\.test\/discord\.html"/);
  assert.match(html, /Welcome to Ryuu Capital\./);
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((h) => !h.startsWith('mailto:'));
  assert.ok(links.every((h) => h.startsWith('https://ryuu.test/')), `a link leaves the site: ${links.join(', ')}`);
});
