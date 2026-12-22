// Ryuu Capital (2026-12-22): the pages that carry a member on to another page after signing in keep to paths on this site, by the server's rule.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const { safeNext } = await import(pathToFileURL(path.resolve('functions/api/login.js')).href);
const account = readFileSync('site/account.html', 'utf8');
const rule = /\bnext = (\/\^.*? \? nx : '');/.exec(account);
const pageNext = (value: string): string => (new Function('nx', `return ${rule![1]}`) as (nx: string) => string)(value);

const KEPT = ['/members', '/office', '/terminal/?coin=SOL', '/welcome?status=succeeded', '/academy#lesson-2', '/a%20b', '/'];
const REFUSED = ['', 'members', '//example.com', '/\\example.com', '/\\/example.com', '\\\\example.com', '/\t/example.com', '/\n/example.com', 'https://example.com',
  'javascript:void(0)', '/a b', '/a@b', '/a:b', '/api/signout'];

test('the account page and the sign-in keep the same paths', () => {
  assert.ok(rule, 'the rule is in site/account.html');
  for (const p of KEPT) { assert.equal(pageNext(p), p); assert.equal(safeNext(p), p); }
  for (const p of REFUSED) { assert.equal(pageNext(p), '', JSON.stringify(p)); assert.equal(safeNext(p), '', JSON.stringify(p)); }
});

test('every path the pages accept stays on the site', () => {
  for (const p of [...KEPT, ...REFUSED]) assert.equal(new URL(pageNext(p), 'https://ryuucapital.xyz').origin, 'https://ryuucapital.xyz');
});

test('no other page or script reads a return address', () => {
  const files = [...readdirSync('site').filter((f) => f.endsWith('.html')).map((f) => `site/${f}`), ...readdirSync('site/assets').filter((f) => f.endsWith('.js')).map((f) => `site/assets/${f}`)];
  const readers = files.filter((f) => /\.get\(['"](next|to|url|back|return|returnTo|redirect|continue|dest)['"]\)/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(readers.sort(), ['site/account.html', 'site/signin.html']);
  // The sign-in page only hands its value to the server and follows the answer, which has been through safeNext.
  assert.match(readFileSync('site/signin.html', 'utf8'), /location\.href = j\.next \|\| '\/members'/);
});
