// Ryuu Capital (2026-12-06): the live news feed, GET /api/news.
//
// Headlines, short summaries and links only, from publishers' own public feeds (RSS / Atom), exchanges' own public announcement APIs
// and one public Telegram channel's web preview.
// No article body is copied: each story links to its publisher. Polled on demand, at most once a minute per server
// (held in memory and in the edge cache), deduplicated, cleaned of markup, tagged with tickers, a category and an impact.
//
// Providers: every source is a NewsProvider ({ id, name, fetch(ctx) -> RawItem[] }). A paid wire is one more provider: set NEWS_WIRE_URL
// (and NEWS_WIRE_KEY, sent as a Bearer token) in the Pages settings and its items join the feed with no change to the page.

const TTL_MS = 60_000;
const TIMEOUT_MS = 8_000;
const MAX_ITEMS = 160;
const UA = 'Mozilla/5.0 (compatible; RyuuCapitalNews/1.0; +https://ryuucapital.xyz)';

/**
 * @typedef {{ title: string, url: string, summary?: string, publishedAt?: string | number, category?: string, symbols?: string[] }} RawItem
 * @typedef {{ id: string, name: string, weight: number, fetch: (ctx: { env: any }) => Promise<RawItem[]> }} NewsProvider
 */

// ---- Providers ---------------------------------------------------------------------------------------------------------------------

/** @returns {NewsProvider} */
const rss = (id, name, url, weight, category) => ({ id, name, weight, fetch: async () => parseFeed(await getText(url)).map(i => ({ ...i, category: category ?? i.category })) });

/** @type {NewsProvider[]} */
const PROVIDERS = [
  rss('coindesk', 'CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/', 2),
  rss('theblock', 'The Block', 'https://www.theblock.co/rss.xml', 2),
  rss('cointelegraph', 'Cointelegraph', 'https://cointelegraph.com/rss', 1),
  rss('decrypt', 'Decrypt', 'https://decrypt.co/feed', 1),
  rss('blockworks', 'Blockworks', 'https://blockworks.com/feed', 1),
  rss('sec', 'SEC', 'https://www.sec.gov/news/pressreleases.rss', 2, 'REGULATION'),
  rss('fed', 'Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', 2, 'MACRO'),
  rss('kraken', 'Kraken', 'https://blog.kraken.com/rss.xml', 1),
  // Market News, a public Telegram channel of wire-style headlines (*CAPS lines). Read from Telegram's own public web preview of the
  // channel (t.me/s/...), the same page anyone sees without an account; each story links to its post.
  telegram('tg-market', 'Market News', 'Market_newsfeed', 3),
  {
    // Bybit's public announcements API (v5): new listings and delistings only, not campaigns.
    id: 'bybit', name: 'Bybit', weight: 2,
    fetch: async () => {
      const out = [];
      for (const type of ['new_crypto', 'delistings']) {
        const j = JSON.parse(await getText(`https://api.bybit.com/v5/announcements/index?locale=en-US&limit=15&type=${type}`));
        for (const a of j?.result?.list ?? []) out.push({ title: a.title, url: a.url, summary: a.description, publishedAt: a.publishTime ?? a.dateTimestamp, category: 'LISTING' });
      }
      return out;
    },
  },
  {
    // OKX's public announcements API (v5): listings, delistings and trading updates.
    id: 'okx', name: 'OKX', weight: 2,
    fetch: async () => {
      const j = JSON.parse(await getText('https://www.okx.com/api/v5/support/announcements'));
      const out = [];
      for (const page of j?.data ?? []) for (const a of page.details ?? []) {
        if (/p2p|earn|campaign|promo|reward/i.test(a.annType ?? '')) continue;
        out.push({ title: a.title, url: a.url, publishedAt: Number(a.pTime), category: /list/i.test(a.title) || /listing/i.test(a.annType ?? '') ? 'LISTING' : undefined });
      }
      return out;
    },
  },
];

/** A public Telegram channel through its web preview: the newest ~20 posts, text and time, each linked to t.me/<channel>/<id>. */
function telegram(id, name, channel, weight) {
  return { id, name, weight, fetch: async () => parseTelegram(await getText(`https://t.me/s/${channel}`), channel) };
}

export function parseTelegram(html, channel) {
  const out = [];
  for (const m of html.matchAll(/data-post="([^"]+\/(\d+))"[\s\S]*?(?=data-post="|$)/g)) {
    const b = m[0], post = m[1];
    if (!post.toLowerCase().startsWith(channel.toLowerCase() + '/')) continue;
    const textHtml = b.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    if (!textHtml) continue;
    const lines = decode(textHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).split('\n').map(l => l.trim()).filter(Boolean);
    const heads = lines.filter(l => !/^\$[A-Z.]+(\s+\$[A-Z.]+)*$/.test(l));
    if (!heads.length) continue;
    const tickers = lines.join(' ').match(/\$[A-Z][A-Z0-9.]{0,9}\b/g) ?? [];
    out.push({
      title: heads[0].replace(/^\*+\s*/, ''),
      summary: heads.slice(1).map(l => l.replace(/^\*+\s*/, '')).join(' · '),
      url: `https://t.me/${post}`,
      publishedAt: b.match(/<time[^>]*datetime="([^"]+)"/)?.[1],
      symbols: tickers.map(t => t.slice(1)),
    });
  }
  return out.reverse();
}

/**
 * A paid wire, when configured: GET NEWS_WIRE_URL (Bearer NEWS_WIRE_KEY) answering a JSON list of items, or { items: [...] },
 * each { title, url, summary?, publishedAt?, source? }.
 * @returns {NewsProvider | null}
 */
function wireProvider(env) {
  if (!env?.NEWS_WIRE_URL) return null;
  return {
    id: 'wire', name: env.NEWS_WIRE_NAME || 'Wire', weight: 3,
    fetch: async () => {
      const j = JSON.parse(await getText(env.NEWS_WIRE_URL, env.NEWS_WIRE_KEY ? { Authorization: `Bearer ${env.NEWS_WIRE_KEY}` } : {}));
      return (Array.isArray(j) ? j : j?.items ?? []).map(a => ({ title: a.title, url: a.url, summary: a.summary, publishedAt: a.publishedAt, sourceName: a.source }));
    },
  };
}

async function getText(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml;q=0.9, */*;q=0.5', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS), cf: { cacheTtl: 30 } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// ---- Parsing and cleaning ----------------------------------------------------------------------------------------------------------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? m;
});
const CONTROL = new RegExp('[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029]', 'g');
/** Plain text: no CDATA, no tags (twice, for markup that was escaped once), no control characters, single spaces. */
export const clean = (s, max = 0) => {
  let t = String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  t = decode(t.replace(/<[^>]*>/g, ' ')).replace(/<[^>]*>/g, ' ');
  t = t.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  if (!max || t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${/\s/.test(t[max - 1]) ? cut : cut.replace(/\s+\S*$/, '')}…`;
};
/** Only http(s) links, without credentials. */
export const safeUrl = s => {
  try { const u = new URL(clean(s)); return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : ''; } catch { return ''; }
};

const tag = (block, name) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };

/** RSS 2.0 <item>s and Atom <entry>s. */
export function parseFeed(xml) {
  const out = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const b = m[0];
    out.push({ title: tag(b, 'title'), url: tag(b, 'link') || tag(b, 'guid'), summary: tag(b, 'description'), publishedAt: tag(b, 'pubDate') || tag(b, 'dc:date') });
  }
  for (const m of xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)) {
    const b = m[0], link = b.match(/<link[^>]*rel=["']alternate["'][^>]*>/i)?.[0] ?? b.match(/<link[^>]*>/i)?.[0] ?? '';
    out.push({ title: tag(b, 'title'), url: link.match(/href=["']([^"']+)/i)?.[1] ?? '', summary: tag(b, 'summary') || tag(b, 'content'), publishedAt: tag(b, 'published') || tag(b, 'updated') });
  }
  return out;
}

// ---- Tagging -----------------------------------------------------------------------------------------------------------------------

const NAMES = [
  [/\bbitcoin\b/i, 'BTC'], [/\bether(eum)?\b/i, 'ETH'], [/\bsolana\b/i, 'SOL'], [/\bripple\b|\bxrp\b/i, 'XRP'], [/\bdogecoin\b/i, 'DOGE'],
  [/\bcardano\b/i, 'ADA'], [/\bbnb\b|\bbinance coin\b/i, 'BNB'], [/\bavalanche\b/i, 'AVAX'], [/\bchainlink\b/i, 'LINK'], [/\bpolkadot\b/i, 'DOT'],
  [/\blitecoin\b/i, 'LTC'], [/\btron\b/i, 'TRX'], [/\btoncoin\b|\bton blockchain\b/i, 'TON'], [/\bsui\b/i, 'SUI'], [/\baptos\b/i, 'APT'],
  [/\barbitrum\b/i, 'ARB'], [/\bhyperliquid\b/i, 'HYPE'], [/\buniswap\b/i, 'UNI'], [/\baave\b/i, 'AAVE'], [/\bshiba inu\b/i, 'SHIB'],
  [/\bpepe\b/i, 'PEPE'], [/\bstellar\b/i, 'XLM'], [/\bmonero\b/i, 'XMR'], [/\bpolygon\b/i, 'POL'], [/\bnear protocol\b/i, 'NEAR'],
];
// Tickers that are safe to match as bare capitals (not ordinary words or abbreviations).
const BARE = new Set(['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'ADA', 'BNB', 'AVAX', 'LINK', 'DOT', 'LTC', 'TRX', 'TON', 'SUI', 'APT', 'ARB', 'HYPE', 'AAVE', 'SHIB', 'PEPE', 'XLM', 'XMR', 'ENA', 'WIF', 'BONK', 'TIA', 'INJ', 'SEI', 'FET', 'RNDR', 'ONDO', 'JUP', 'PENDLE', 'TAO', 'WLD', 'MKR', 'LDO', 'ETC', 'BCH', 'FIL', 'ICP', 'HBAR', 'ATOM', 'KAS']);

export function symbolsOf(text) {
  const found = new Set();
  for (const m of text.matchAll(/\$([A-Z][A-Z0-9]{1,9})\b/g)) found.add(m[1]);
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,9})(?:USDT|USDC|USD|-PERP)\b/g)) if (!/^(USD|EUR)/.test(m[1])) found.add(m[1]);
  for (const m of text.matchAll(/\b[A-Z][A-Z0-9]{1,6}\b/g)) if (BARE.has(m[0])) found.add(m[0]);
  for (const [re, sym] of NAMES) if (re.test(text)) found.add(sym);
  return [...found].slice(0, 6);
}

const RULES = [
  ['SECURITY', /\b(hack(ed|er|s)?|exploit(ed)?|drain(ed)?|stolen|breach|phishing|attack(er)?|rug ?pull|vulnerabilit)/i],
  ['REGULATION', /\b(SEC|CFTC|regulat\w*|lawsuit|court|judge|senate|congress|bill|legislat\w*|licen[cs]e|MiCA|sanction\w*|ban(s|ned)?|charges?d?|settle(s|d|ment)?|enforcement)\b/i],
  ['LISTING', /\b(lists?|listing|listed|delist\w*|perpetual contract|will launch .* trading)\b/i],
  ['MACRO', /\b(Fed|FOMC|Powell|CPI|PPI|inflation|interest rates?|rate (cut|hike)s?|jobs report|payrolls|treasur(y|ies)|yields?|tariffs?|recession|GDP|dollar|central bank)\b/i],
  ['DEFI', /\b(DeFi|DEX|lending|staking|restaking|TVL|liquidity pool|stablecoin|yield farm\w*|AMM)\b/i],
];
const HIGH = /\b(ETF|SEC|FOMC|CPI|rate (cut|hike|decision)|hack(ed)?|exploit(ed)?|lists?|listing|delist\w*|bankrupt\w*|insolven\w*|halt(s|ed)?|approv(es|ed|al)|lawsuit|charges?d?|liquidat\w*|emergency|record high|all-time high|crash\w*)\b/i;
const MEDIUM = /\b(regulat\w*|partnership|launch(es|ed)?|upgrade|outflows?|inflows?|whales?|treasury|reserve|acquir\w*|raises?|funding|stablecoin|tariffs?|inflation)\b/i;

export function categorise(text, hint, symbols) {
  if (hint) return hint;
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  if (symbols.includes('BTC')) return 'BTC';
  if (symbols.includes('ETH')) return 'ETH';
  return symbols.some(x => BARE.has(x)) ? 'ALTS' : 'MACRO';
}

export function impactOf(text, weight) {
  const score = weight + (HIGH.test(text) ? 2 : 0) + (MEDIUM.test(text) ? 1 : 0);
  return score >= 4 ? 'HIGH' : score >= 3 ? 'MEDIUM' : 'LOW';
}

const BULL = /\b(approv(es|ed|al)|inflows?|surge[sd]?|soar(s|ed)?|rall(y|ies|ied)|jump(s|ed)?|record high|all-time high|beats?|tops?|raises?|buy(s|ing)?|accumulat\w*|adopt\w*|launch(es|ed)?|partnership|upgrade[sd]?|rate cuts?|eas(e|es|ing)|stimulus|bullish|gains?|rebound\w*|lists?|listing)\b/i;
const BEAR = /\b(hack(ed|s)?|exploit(ed)?|drain(ed)?|stolen|breach(ed)?|outflows?|plunge[sd]?|crash\w*|tumbl\w*|slump\w*|drop(s|ped)?|fall(s|en)?|sell(s|ing)?[- ]?off|sells?|dump\w*|lawsuit|charges?d?|sues?d?|ban(s|ned)?|delist\w*|bankrupt\w*|insolven\w*|halt(s|ed)?|misses|rate hikes?|tighten\w*|tariffs?|recession|bearish|losses|liquidat\w*|veto\w*|probe|investigat\w*|slowdown|offline|cyberattack)\b/i;

/** A plain read of the headline's tone: words that usually lift or weigh on prices, counted. Not a forecast. */
export function toneOf(text) {
  const b = (text.match(new RegExp(BULL, 'gi')) ?? []).length, s = (text.match(new RegExp(BEAR, 'gi')) ?? []).length;
  return b > s ? 'BULL' : s > b ? 'BEAR' : 'NEUTRAL';
}

/** A number release against its estimate ("181K VS 195K EXPECTED", "3.1% VS EST 3.0%"): ABOVE, BELOW or INLINE, else none. */
export function vsEstimate(text) {
  const m = text.match(/(-?\d+(?:\.\d+)?)\s*([KMBT%]?)\s+VS\.?\s+(?:EST\.?\s+|EXP\.?\s+|EXPECTED\s+|ESTIMATE[SD]?\s+)?(-?\d+(?:\.\d+)?)\s*([KMBT%]?)\s*(?:EST\w*|EXP\w*|FORECAST|CONSENSUS)?/i);
  if (!m || !/\b(EST|EXP|EXPECTED|ESTIMATES?|FORECAST|CONSENSUS)\b/i.test(text)) return undefined;
  const a = Number(m[1]), e = Number(m[3]);
  if (!Number.isFinite(a) || !Number.isFinite(e) || (m[2] || '').toUpperCase() !== (m[4] || m[2] || '').toUpperCase()) return undefined;
  return a > e ? 'ABOVE' : a < e ? 'BELOW' : 'INLINE';
}

const key = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 90);
const urlKey = u => { try { const x = new URL(u); return (x.host.replace(/^www\./, '') + x.pathname).replace(/\/$/, '').toLowerCase(); } catch { return u; } };
async function hash(s) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Normalises, dedupes and tags the items of every provider, newest first. */
export async function normalise(batches, now = Date.now()) {
  const seenT = new Set(), seenU = new Set(), out = [];
  const ingestedAt = new Date(now).toISOString();
  for (const { provider, items } of batches) for (const raw of items) {
    const title = clean(raw.title, 220), url = safeUrl(raw.url);
    if (!title || !url) continue;
    const tk = key(title), uk = urlKey(url);
    if (seenT.has(tk) || seenU.has(uk)) continue;
    seenT.add(tk); seenU.add(uk);
    let summary = clean(raw.summary, 280);
    if (key(summary) === tk) summary = '';
    const t = typeof raw.publishedAt === 'number' ? raw.publishedAt : Date.parse(clean(raw.publishedAt));
    const at = Number.isFinite(t) && t > 0 ? Math.min(t, now) : now;
    const text = `${title} ${summary}`;
    const symbols = [...new Set([...(raw.symbols ?? []), ...symbolsOf(text)])].filter(s => /^[A-Z0-9]{2,10}$/.test(s)).slice(0, 6);
    out.push({
      id: await hash(uk), title, summary, source: clean(raw.sourceName, 40) || provider.name, sourceId: provider.id, url,
      publishedAt: new Date(at).toISOString(), ingestedAt, symbols,
      category: categorise(text, raw.category, symbols), impact: impactOf(text, provider.weight),
      tone: toneOf(text), ...(vsEstimate(text) ? { vsEst: vsEstimate(text) } : {}),
    });
  }
  out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return out.slice(0, MAX_ITEMS);
}

// ---- Serving -----------------------------------------------------------------------------------------------------------------------

let held = null;      // { at, body } of the last build in this server
let building = null;  // the build in progress, shared by requests that arrive meanwhile

async function build(env) {
  const providers = [...PROVIDERS, wireProvider(env)].filter(Boolean);
  const started = Date.now();
  const results = await Promise.all(providers.map(async provider => {
    const t0 = Date.now();
    try { const items = await provider.fetch({ env }); return { provider, items, status: { id: provider.id, name: provider.name, ok: true, count: items.length, ms: Date.now() - t0 } }; }
    catch (e) { return { provider, items: [], status: { id: provider.id, name: provider.name, ok: false, count: 0, ms: Date.now() - t0, error: clean(e?.message ?? e, 80) } }; }
  }));
  const items = await normalise(results);
  const sources = results.map(r => r.status), down = sources.filter(s => !s.ok).length;
  return JSON.stringify({
    ok: items.length > 0, updatedAt: new Date(started).toISOString(), ttl: TTL_MS / 1000,
    health: items.length === 0 ? 'DOWN' : down > sources.length / 3 ? 'DEGRADED' : 'LIVE',
    provider: env?.NEWS_WIRE_URL ? 'wire+aggregator' : 'aggregator', sources, items,
  });
}

export async function onRequestGet({ request, env, waitUntil }) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=15', 'X-Content-Type-Options': 'nosniff' };
  const now = Date.now();
  if (held && now - held.at < TTL_MS) return new Response(held.body, { headers });
  const cacheKey = new Request(new URL('/api/news?v=1', request.url).href);
  const edge = typeof caches !== 'undefined' ? caches.default : null;
  if (!held && edge) {
    const hit = await edge.match(cacheKey).catch(() => null);
    if (hit) { const body = await hit.text(); const at = Date.parse(JSON.parse(body).updatedAt); if (now - at < TTL_MS) { held = { at, body }; return new Response(body, { headers }); } }
  }
  try {
    building ??= build(env).finally(() => { building = null; });
    const body = await building;
    held = { at: now, body };
    if (edge) waitUntil(edge.put(cacheKey, new Response(body, { headers: { ...headers, 'Cache-Control': `public, max-age=${TTL_MS / 1000}` } })).catch(() => {}));
    return new Response(body, { headers });
  } catch (e) {
    if (held) return new Response(held.body, { headers });
    return new Response(JSON.stringify({ ok: false, health: 'DOWN', updatedAt: new Date(now).toISOString(), sources: [], items: [], error: 'News sources unreachable' }), { status: 503, headers });
  }
}
