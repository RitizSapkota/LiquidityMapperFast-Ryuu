// The website review of 2026-12-21: coin links, addresses that do not exist, one look on every page, and wording that matches the terminal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f: string): string => fs.readFileSync(`site/${f}`, 'utf8');
const pages = fs.readdirSync('site').filter(f => f.endsWith('.html'));
const open = pages.filter(f => !/noindex/.test(read(f)));   // the pages search engines may list

test('no market list links straight to ?coin=: every coin goes through the check that the terminal carries it', () => {
  for (const f of ['markets.js', 'products.js']) assert.doesNotMatch(read(`assets/${f}`), /terminal\/\?coin=/, f);
  const site = read('assets/site.js');
  assert.match(site, /fetch\('\/terminal\/coins\.json'\)/);
  assert.match(site, /'\/terminal\/\?chart=2&free=1&coin='/, 'signed out, a coin opens the free chart');
  assert.ok(fs.existsSync('src/app/public/coins.json'), 'the list is served with the terminal');
});

test('an address the site does not have gets its own page, whose links work at any depth', () => {
  const nf = read('404.html');
  assert.match(nf, /noindex/);
  for (const [, url] of nf.matchAll(/(?:href|src)="([^"#]+)"/g)) assert.match(url!, /^(\/|https:|mailto:)/, `${url} starts at the root`);
  const redirects = read('_redirects');
  for (const p of ['/pricing', '/features', '/faq', '/login']) assert.match(redirects, new RegExp(`^${p} `, 'm'));
});

test('every page search engines may list has a description, a sharing card and a place in the sitemap', () => {
  const map = read('sitemap.xml');
  assert.match(read('robots.txt'), /^Sitemap: https:\/\/ryuucapital\.xyz\/sitemap\.xml$/m);
  for (const f of open) {
    const html = read(f), name = f === 'index.html' ? '' : f.replace('.html', '');
    assert.match(html, /<meta name="description" content="[^"]{30,}"/, `${f}: description`);
    assert.match(html, /property="og:image"/, `${f}: sharing image`);
    if (f !== 'cohorts.html') assert.ok(map.includes(`<loc>https://ryuucapital.xyz/${name}</loc>`), `${f}: sitemap`);   // robots.txt keeps cohorts out
  }
});

test('every page starts in Wall St, before and after the theme script', () => {
  assert.match(read('assets/site.js'), /THEMES\[first\] \? first : 'desk'/);
  assert.match(read('assets/site.css'), /html:not\(\[data-theme-applied\]\) \{[^}]*--accent: #ff9900/);
});

test('a hidden link in the member menu stays hidden', () => {
  assert.match(read('assets/site.css'), /\.side nav a\[hidden\] \{ display: none; \}/);
  assert.match(read('members.html'), /href="\/office" class="owner-only" hidden/);
});

test('wording matches what the site and the terminal do', () => {
  const lessons = (fs.readFileSync('site/assets/academy-lessons.js', 'utf8').match(/^\{ id: '/gm) ?? []).length;
  if (lessons) assert.match(read('links.html'), new RegExp(`${lessons}-lesson Academy`));
  for (const f of ['index.html', 'members.html', 'join.html', 'links.html']) {
    assert.doesNotMatch(read(f), /named on the chart|tested setups|spoof|kept in your browser|Cancel from your account page/i, f);
  }
});

test('the Office overview checks the film by its first bytes, never by downloading it', () => {
  assert.match(read('assets/office.js'), /videoCheck\(current\.hero_video \|\| DEFAULT_TOUR, true\)/);
  assert.match(read('assets/office.js'), /const audio = quick \? null :/);
});

test('every page with the site header loads the house typeface', () => {
  for (const f of pages) if (/<body[^>]*data-public-nav/.test(read(f))) assert.match(read(f), /family=[^"]*Space\+Grotesk/, f);
});
