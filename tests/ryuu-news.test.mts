import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// The Pages Function is plain JavaScript outside the compiled tree: loaded from the repository (tests run from its root).
const { clean, safeUrl, parseFeed, symbolsOf, categorise, impactOf, normalise } = await import(pathToFileURL(path.resolve('functions/api/news.js')).href);
import { filterNews, ago, type NewsItem } from '../src/app/guide/news.ts';

test('news: text is cleaned of CDATA, tags, entities and scripts', () => {
  assert.equal(clean('<![CDATA[<p>Bitcoin &amp; <b>ETH</b> &#8217;rally&#x2019;</p>]]>'), 'Bitcoin & ETH ’rally’');
  assert.equal(clean('&lt;script&gt;alert(1)&lt;/script&gt;Hi'), 'alert(1) Hi');
  assert.equal(clean('one two three four five six', 14), 'one two three…');
});

test('news: only http(s) links pass', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('https://user:pw@x.com/'), '');
  assert.equal(safeUrl(' https://www.coindesk.com/a?b=1 '), 'https://www.coindesk.com/a?b=1');
});

test('news: RSS and Atom are both read', () => {
  const items = parseFeed(`<rss><channel><item><title>A</title><link>https://a.com/1</link><pubDate>Sat, 05 Dec 2026 10:00:00 GMT</pubDate><description>x</description></item></channel></rss>
  <feed><entry><title>B</title><link rel="alternate" href="https://b.com/2"/><updated>2026-12-05T11:00:00Z</updated><summary>y</summary></entry></feed>`);
  assert.deepEqual(items.map((i: { title: string; url: string }) => [i.title, i.url]), [['A', 'https://a.com/1'], ['B', 'https://b.com/2']]);
});

test('news: tickers, categories and impact are tagged', () => {
  assert.deepEqual(symbolsOf('Bitcoin and $SOL jump as FETUSDT perpetual lists').sort(), ['BTC', 'FET', 'SOL']);
  assert.deepEqual(symbolsOf('The OP said NEAR the end'), []);
  assert.equal(categorise('Exchange hacked for $40M', undefined, []), 'SECURITY');
  assert.equal(categorise('Fed holds rates after FOMC', undefined, []), 'MACRO');
  assert.equal(categorise('Ether climbs', undefined, ['ETH']), 'ETH');
  assert.equal(categorise('anything', 'LISTING', []), 'LISTING');
  assert.equal(impactOf('SEC approves spot ETF', 2), 'HIGH');
  assert.equal(impactOf('Weekly recap', 1), 'LOW');
});

test('news: syndicated duplicates are dropped and items come newest first', async () => {
  const p = { id: 'a', name: 'A', weight: 1 };
  const out = await normalise([
    { provider: p, items: [{ title: 'Bitcoin hits $50K', url: 'https://a.com/x', publishedAt: '2026-12-05T10:00:00Z' }, { title: 'Older', url: 'https://a.com/y', publishedAt: '2026-12-04T10:00:00Z' }] },
    { provider: { id: 'b', name: 'B', weight: 1 }, items: [{ title: 'Bitcoin Hits $50K!', url: 'https://b.com/z' }, { title: 'Bad link', url: 'javascript:x' }] },
  ], Date.parse('2026-12-06T00:00:00Z'));
  assert.deepEqual(out.map((i: NewsItem) => i.title), ['Bitcoin hits $50K', 'Older']);
  assert.deepEqual(out[0].symbols, ['BTC']);
});

test('news: the panel filters by category, impact, coin and search', () => {
  const mk = (title: string, category: NewsItem['category'], impact: NewsItem['impact'], symbols: string[]): NewsItem =>
    ({ id: title, title, summary: '', source: 'CoinDesk', sourceId: 'coindesk', url: 'https://x', publishedAt: '', ingestedAt: '', symbols, category, impact });
  const items = [mk('ETF flows', 'BTC', 'HIGH', ['BTC']), mk('Sol upgrade', 'ALTS', 'LOW', ['SOL']), mk('CPI print', 'MACRO', 'HIGH', [])];
  const f = { cat: 'ALL', high: false, coin: null, query: '' };
  assert.equal(filterNews(items, f).length, 3);
  assert.deepEqual(filterNews(items, { ...f, high: true }).map(i => i.title), ['ETF flows', 'CPI print']);
  assert.deepEqual(filterNews(items, { ...f, coin: 'SOL' }).map(i => i.title), ['Sol upgrade']);
  assert.deepEqual(filterNews(items, { ...f, cat: 'MACRO' }).map(i => i.title), ['CPI print']);
  assert.deepEqual(filterNews(items, { ...f, query: '$btc' }).map(i => i.title), ['ETF flows']);
  assert.equal(ago(12_000), '12s'); assert.equal(ago(3 * 3600_000), '3h');
});
