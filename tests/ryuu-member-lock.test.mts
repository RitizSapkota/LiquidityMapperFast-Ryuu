// The member lock (functions/_middleware.js) against every spelling of a locked address (2026-12-21: /%6Dembers opened the member area).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fn = (p: string) => import(pathToFileURL(path.resolve(p)).href);
const { rulePath } = await fn('functions/_lib/path.js');
const { onRequest } = await fn('functions/_middleware.js');

// Cloudflare's page rewriter does not exist in Node; these tests only ask whether the page was served.
(globalThis as any).HTMLRewriter = class { on() { return this; } transform(r: Response) { return r; } };

const ask = async (p: string, accept = '*/*', cookie = '', env: object = {}) => {
  let served = false;
  const res: Response = await onRequest({
    request: new Request(`http://localhost${p}`, { headers: { Accept: accept, ...(cookie ? { Cookie: cookie } : {}) } }), env,
    next: async () => { served = true; return new Response('SERVED', { headers: { 'Content-Type': 'text/plain' } }); },
  });
  return { served, status: res.status };
};
const LOCKED = ['/terminal/', '/terminal/index.html', '/terminal/index', '/members', '/members.html', '/account', '/chat', '/licenses', '/office', '/assets/office.js', '/assets/office-chat.js', '/assets/office-algo.js', '/assets/office-any-new-part.js', '/terminal/plus/', '/terminal/plus', '/terminal/plus/index.html', '/terminal/any-new-page/', '/academy', '/assets/academy-lessons.js'];
const enc = (c: string) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0');

test('a locked address stays locked however it is spelled', async () => {
  for (const p of LOCKED) for (const accept of ['*/*', 'text/html']) {
    const spellings = new Set([p, p.toUpperCase(), '/' + p, '/.' + p, '/x%2f..' + p, p + '%5c', p + '/', p + '%2f', p + '%2f%2e', [...p].map((c, i) => i ? enc(c) : c).join('')]);
    for (let i = 1; i < p.length; i++) {
      spellings.add(p.slice(0, i) + enc(p[i]) + p.slice(i + 1));
      spellings.add(p.slice(0, i) + enc(p[i]).replace('%', '%25') + p.slice(i + 1));
    }
    for (const s of spellings) assert.equal((await ask(s, accept)).served, false, `${s} (${accept}) was served to a visitor`);
  }
});

test('open addresses are still served, encoded characters included', async () => {
  for (const p of ['/', '/join', '/signin', '/assets/site.css', '/terminal/assets/index-abc.js', '/terminal/licenses/', '/terminal/manifest.webmanifest', '/terminal/scripts.json', '/terminal/news/en.json', '/terminal/icons/icon-192.png', '/api/news?coin=BTC', '/api/levels/xyz%3ANVDA', '/media/a%20b.png'])
    assert.equal((await ask(p)).served, true, `${p} was refused`);
});

test('the terminal\'s legal drafts lead to the site\'s own pages', async () => {
  for (const name of ['terms', 'privacy', 'refunds']) for (const p of [`/terminal/${name}/`, `/terminal/${name}`, `/terminal/${name}/index.html`, `/terminal/%${name.charCodeAt(0).toString(16)}${name.slice(1)}/`]) {
    let served = false;
    const res: Response = await onRequest({ request: new Request(`http://localhost${p}`, { headers: { Accept: 'text/html' } }), env: {}, next: async () => { served = true; return new Response(''); } });
    assert.deepEqual([served, res.status, res.headers.get('location')], [false, 301, `http://localhost/${name}`], p);
    assert.equal((await ask(`/${name}`, 'text/html')).served, true, 'and that page is open');
  }
});

test('every script of the Back Office page is behind its lock', async () => {
  const fs = await import('node:fs');
  const own = fs.readdirSync('site/assets').filter(f => f.startsWith('office') && f.endsWith('.js'));
  assert.ok(own.length >= 3, own.join());
  for (const f of own) assert.equal((await ask(`/assets/${f}`)).served, false, f);
});

test('an address that cannot be read is refused', async () => {
  for (const p of ['/%', '/%E0%A4%A', '/members%00']) assert.deepEqual(await ask(p), { served: false, status: 400 }, p);
});

test('rulePath gives one spelling', () => {
  for (const [a, b] of [['/', '/'], ['//', '/'], ['/%6Dembers', '/members'], ['/terminal%2F', '/terminal/'], ['/a//b/./../c', '/a/c'], ['/a\\b', null], ['/assets/x.js/', '/assets/x.js'], ['/../x', '/x'], ['/%252561', '/a']])
    assert.equal(rulePath(a), b, a!);
});

test('members and the owner still get in, and the back office stays the owner\'s', async () => {
  const lib = await fn('functions/_lib/member.js');
  const env = { SESSION_SECRET: 'test-secret-for-the-lock', OWNER_PASSCODE: 'owner-passcode-long-enough' };
  const member = (await lib.memberCookie(env, 'cus_a', 'sub_a')).split(';')[0], owner = (await lib.ownerCookie(env)).split(';')[0];
  for (const accept of ['*/*', 'text/html']) for (const p of LOCKED) {
    const office = p.includes('office');
    assert.equal((await ask(p, accept, member, env)).served, !office, `member, ${p} (${accept})`);
    assert.equal((await ask(p, accept, owner, env)).served, true, `owner, ${p} (${accept})`);
  }
  assert.equal((await ask('/%6Fffice', 'text/html', member, env)).served, false);
});
