import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The front page (site/index.html, 2026-12-20 redesign): the feature spotlight, the exchanges strip, its Office switches and its media.
const html = fs.readFileSync('site/index.html', 'utf8');
const MiB = 1024 * 1024;

const tabs = [...html.matchAll(/<button type="button" role="tab" id="ft-([a-z-]+)"([^>]*)>([\s\S]*?)<\/button>/g)].map(([, id, attrs, body]) => {
  const attr = (n: string) => (new RegExp(`data-${n}="([^"]*)"`).exec(attrs) ?? [])[1] ?? '';
  return { id, poster: attr('poster'), mp4: attr('mp4'), webm: attr('webm'), where: attr('where'), alt: attr('alt'),
    name: (/<b>([^<]+)<\/b>/.exec(body) ?? [])[1] ?? '', line: (/<span>([^<]+)<\/span>/.exec(body) ?? [])[1] ?? '' };
});

test('the spotlight shows each of the 13 key features with a name, a one-line benefit and a real poster', () => {
  assert.deepEqual(tabs.map(t => t.id), ['heatmap', 'liquidation-levels', 'gex-levels', 'if-price-gets-here', 'footprint', 'orderflow-signals', 'dom-ladder',
    'radar', 'pulse', 'wallet-groups', 'news', 'ai-analyst', 'phone-mode']);
  for (const t of tabs) {
    assert.ok(t.name && t.line && t.where && t.alt, `${t.id}: name, line, where and alt text`);
    assert.equal(t.poster, `media/features/${t.id}.jpg`, `${t.id}: poster named after the feature`);
    const file = path.join('site', t.poster);
    assert.ok(fs.existsSync(file), `${file} exists`);
    assert.ok(fs.statSync(file).size < 600 * 1024, `${file} is a light poster (under 600 KB)`);
  }
  // The stage starts on the first feature, word for word.
  assert.match(html, new RegExp(`<h3 data-stage-name>${tabs[0]!.name}</h3>`));
  assert.match(html, /<img src="media\/features\/heatmap\.jpg"[^>]*loading="lazy"/);
});

test('a feature clip, once named, exists, is named after its feature and stays far under the 25 MiB Pages cap', () => {
  for (const t of tabs) for (const [kind, src] of [['mp4', t.mp4], ['webm', t.webm]] as const) {
    if (!src) continue;
    assert.equal(src, `media/features/${t.id}.${kind}`, `${t.id}: clip file name`);
    const file = path.join('site', src);
    assert.ok(fs.existsSync(file), `${file} exists`);
    assert.ok(fs.statSync(file).size < 8 * MiB, `${file} under 8 MiB (short loop)`);
  }
  // The stage video waits for the visitor: no preload, muted, inline.
  assert.match(html, /<video muted playsinline preload="none"[^>]*data-stage-video/);
});

test('every file in the site media folder fits the Cloudflare Pages 25 MiB cap', () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk('site/media')) assert.ok(fs.statSync(f).size < 25 * MiB, `${f} under 25 MiB`);
});

test('the exchanges strip lists exactly the venues the terminal reads', () => {
  const plan = fs.readFileSync('src/app/archive/gap-plan.ts', 'utf8');
  const fromTerminal = new Set([...plan.matchAll(/'([a-z]+?)(?:spot)?:[A-Z]/g)].map(m => m[1]!));
  const listed = [...html.matchAll(/<li data-v="([a-z]+)">/g)].map(m => m[1]!);
  assert.deepEqual([...listed].sort(), [...fromTerminal].sort());
  assert.equal(listed.length, 7);
  assert.match(html, /not affiliated with or endorsed by these exchanges/);
});

test('each front-page section has an Office switch, on by default', () => {
  const db = fs.readFileSync('functions/_lib/db.js', 'utf8'), office = fs.readFileSync('site/office.html', 'utf8');
  const flags = [...html.matchAll(/data-flag="(home_[a-z]+)"/g)].map(m => m[1]!);
  for (const f of ['home_venues', 'home_features', 'home_trust', 'home_desk', 'home_membership', 'home_faq']) assert.ok(flags.includes(f), `${f} on the page`);
  for (const f of flags) {
    assert.match(db, new RegExp(`flag_${f}: 'everyone'`), `flag_${f} in DEFAULTS`);
    assert.match(office, new RegExp(`name="flag_${f}"`), `flag_${f} in the Office`);
  }
});

test('the front page opens in Wall St, styled through theme tokens', () => {
  const site = fs.readFileSync('site/assets/site.js', 'utf8'), css = fs.readFileSync('site/assets/home.css', 'utf8');
  assert.match(html, /<html[^>]*data-default-theme="desk"/);
  assert.match(site, /HOUSE = 'desk'[\s\S]*THEMES\[first\] \? first : HOUSE/);
  // No raw colours outside the first-paint token block: everything else reads var(--…).
  const body = css.replace(/html\[data-default-theme="desk"\]:not\(\[data-theme-applied\]\) \{[\s\S]*?\}/, '');
  assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, 'home.css uses theme variables only');
});

test('nothing on the front page names a brand Ryuu must not show; it reads as a charting platform, not a signal group', () => {
  const visible = [html, fs.readFileSync('site/assets/home.js', 'utf8'), fs.readFileSync('site/assets/home-fx.js', 'utf8'), fs.readFileSync('site/assets/home.css', 'utf8')].join('\n');
  for (const w of ['HyperTracker', 'MarketLens', 'CoinGlass', 'Karl', 'LiquidityMapper', 'LMF', 'Marmot', 'Bloomberg', 'spoof', 'guaranteed'])
    assert.doesNotMatch(visible, new RegExp(`\\b${w}`, 'i'), w);
  // The owner, 2026-12-20: no "not financial advice" or "no promises" lines; one company statement in the footer, as software makers write it.
  assert.doesNotMatch(html, /financial advice|profit promise|no promises|not predictions/i);
  assert.match(html, /develops charting and order-flow software[\s\S]*not a broker or an exchange[\s\S]*risk of loss[\s\S]*href="\/disclaimer"/);
});

test('the hero tags show only real book reads: site.js sends no book in demo mode, and the hero price stays a dash there', () => {
  const site = fs.readFileSync('site/assets/site.js', 'utf8'), fx = fs.readFileSync('site/assets/home-fx.js', 'utf8');
  assert.match(site, /if \(!demo\) window\.dispatchEvent\(new CustomEvent\('ryuu-book'/);
  assert.match(site, /heroPrice\.textContent = demo \? '—'/);
  assert.match(fx, /addEventListener\('ryuu-book'/);
  for (const k of ['ask', 'bid', 'imb', 'mid']) assert.match(html, new RegExp(`data-rig-tag="${k}"`));
  // The rig plays a clip that exists, under the size cap.
  for (const ext of ['mp4', 'webm']) assert.ok(fs.statSync(`site/media/features/heatmap.${ext}`).size < 8 * 1024 * 1024);
});
