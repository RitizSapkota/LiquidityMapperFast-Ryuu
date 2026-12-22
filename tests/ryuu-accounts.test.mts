import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// Pages Functions are plain JavaScript outside the compiled tree: loaded from the repository (tests run from its root).
const lib = await import(pathToFileURL(path.resolve('functions/_lib/db.js')).href);
const { safeNext } = await import(pathToFileURL(path.resolve('functions/api/login.js')).href);

test('accounts: passwords are salted PBKDF2 and only the right one matches', async () => {
  const a = await lib.hashPassword('correct horse 42'), b = await lib.hashPassword('correct horse 42');
  assert.match(a, /^pbkdf2\$100000\$/);
  assert.notEqual(a, b, 'a new salt each time');
  assert.equal(await lib.verifyPassword('correct horse 42', a), true);
  assert.equal(await lib.verifyPassword('correct horse 43', a), false);
  assert.equal(await lib.verifyPassword('anything', null), false, 'no account: still false (and still does the work)');
});

test('accounts: weak passwords are refused with a reason', () => {
  assert.notEqual(lib.passwordProblem('short1'), '');
  assert.notEqual(lib.passwordProblem('onlyletterslong'), '');
  assert.equal(lib.passwordProblem('letters and 123'), '');
});

test('accounts: the owner email is recognised by its fingerprint, any case, and OWNER_EMAIL overrides it', async () => {
  // Made-up addresses only.
  assert.equal(await lib.emailPrint(' Boss@Ryuu.test '), '24bed2405ff18b2a287594a06d7d211e3fb21595e8b1231ebc28054518fe1a8b');
  assert.equal(await lib.isOwnerEmail({}, 'boss@ryuu.test'), false, 'not the built-in one');
  assert.equal(await lib.isOwnerEmail({ OWNER_EMAIL: 'boss@ryuu.test' }, ' Boss@ryuu.test '), true);
  assert.equal(await lib.isOwnerEmail({ OWNER_EMAIL: 'boss@ryuu.test' }, 'other@ryuu.test'), false);
});

test('accounts: free access counts until its date, and after sign-in only same-site pages are followed', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  assert.equal(lib.grantCurrent({ access: 'granted', until: null }, now), true);
  assert.equal(lib.grantCurrent({ access: 'granted', until: now - 1 }, now), false);
  assert.equal(lib.grantCurrent({ access: 'granted', paused: 1, until: null }, now), false, 'paused wins');
  assert.equal(safeNext('/office'), '/office');
  assert.equal(safeNext('/terminal/?coin=SOL'), '/terminal/?coin=SOL');
  assert.equal(safeNext('//evil.com'), '');
  assert.equal(safeNext('https://evil.com'), '');
  assert.equal(safeNext('/api/signout'), '');
});

test('accounts: the forgot-password email is a reset email, the other a sign-in link, both carrying the link', async () => {
  const { mail } = await import(pathToFileURL(path.resolve('functions/api/signin.js')).href);
  const r = mail(true, 'https://x.test/api/signin?t=abc'), s = mail(false, 'https://x.test/api/signin?t=abc');
  assert.equal(r.subject, 'Reset your Ryuu Capital password');
  assert.equal(s.subject, 'Your Ryuu Capital sign-in link');
  for (const m of [r, s]) { assert.ok(m.html.includes('href="https://x.test/api/signin?t=abc"')); assert.ok(m.text.includes('https://x.test/api/signin?t=abc')); }
});
