/* /integrations: the venues and feeds the Ryuu Terminal reads (as in src/shared/venues.ts and src/app/funding.ts), each checked live
   from the visitor's browser with the same public request the terminal uses to tell a reachable venue from a blocked one.
   Keep this list in step with the terminal: a venue is listed as live only when the terminal reads it. */
(function () {
  'use strict';
  var POST = function (body) { return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }; };
  var VENUES = [
    { name: 'Binance', mark: 'BINANCE', kinds: ['PERP', 'SPOT'], feeds: ['Order book (perp + spot)', 'Trades', 'Liquidations', 'Open interest', 'Funding'], probe: ['https://fapi.binance.com/fapi/v1/ping'] },
    { name: 'Bybit', mark: 'BYBIT', kinds: ['PERP', 'SPOT'], feeds: ['Order book (perp + spot)', 'Trades', 'Liquidations', 'Open interest', 'Funding'], probe: ['https://api.bybit.com/v5/market/time'] },
    { name: 'OKX', mark: 'OKX', kinds: ['PERP', 'SPOT'], feeds: ['Order book (perp + spot)', 'Trades', 'Liquidations', 'Open interest', 'Funding'], probe: ['https://www.okx.com/api/v5/public/time'] },
    { name: 'Hyperliquid', mark: 'HYPERLIQUID', kinds: ['PERP'], feeds: ['Order book', 'Trades', 'Open interest', 'Funding'], probe: ['https://api.hyperliquid.xyz/info', POST({ type: 'meta' })] },
    { name: 'Bitget', mark: 'BITGET', kinds: ['PERP', 'SPOT'], feeds: ['Order book (perp + spot)', 'Trades', 'Open interest', 'Funding'], probe: ['https://api.bitget.com/api/v2/public/time'] },
    { name: 'Coinbase', mark: 'COINBASE', kinds: ['SPOT'], feeds: ['Order book', 'Trades'], probe: ['https://api.exchange.coinbase.com/time'] },
    { name: 'Deribit', mark: 'DERIBIT', kinds: ['PERP'], feeds: ['Order book', 'Trades', 'Liquidations', 'Open interest', 'Funding'], probe: ['https://www.deribit.com/api/v2/public/get_time'] },
    { name: 'MEXC', mark: 'MEXC', kinds: ['PERP'], feeds: ['Order book (top 20 levels)', 'Trades'], optional: true, probe: null },
  ];
  var DATA = [
    { name: 'News wire', mark: 'NEWS', sub: 'WIRE', feeds: ['Crypto and macro headlines from publishers and exchanges', 'Ticker links open the chart on that coin'], probe: ['/api/news'] },
    { name: 'Money flow', mark: 'FLOW', sub: 'LIVE', feeds: ['Taker buys and sells on the biggest Binance spot pairs', 'Public page: /flows'], probe: ['https://data-api.binance.vision/api/v3/ping'], href: '/flows' },
    { name: 'Liquidation levels', mark: 'LIQ', sub: 'LEVELS', feeds: ['Estimated liquidation levels on the chart', 'Liquidation outlook and the "if price gets here" box'], always: true },
    { name: 'Hyperliquid wallets', mark: 'COHORTS', sub: 'ON-CHAIN', feeds: ['Positioning of wallet groups by size and all-time profit', 'Their liquidation prices, stops and take-profits', 'Live net buying or selling per group', 'Page: /cohorts'], probe: ['https://api.hyperliquid.xyz/info', POST({ type: 'allMids' })], href: '/cohorts' },
    { name: 'Spot ETF flows', mark: 'ETF', sub: 'FLOWS', feeds: ['Daily US spot BTC, ETH and SOL ETF net flows, fund by fund', 'Data: Farside Investors', 'Page: /etf'], always: true, href: '/etf' },
  ];
  var SOON = [
    { name: 'Deribit options', mark: 'OPTIONS', sub: 'GEX', feeds: ['Gamma exposure by strike, gamma flip, expiry walls (estimated)'] },
    { name: 'Macro calendar', mark: 'CALENDAR', sub: 'MACRO', feeds: ['CPI, FOMC, jobs and central banks with forecast, previous and actual'] },
    { name: 'Prediction markets', mark: 'ODDS', sub: 'EVENTS', feeds: ['Live odds for rate decisions and other catalysts'] },
    { name: 'Basis and premium', mark: 'BASIS', sub: 'ARB', feeds: ['Coinbase premium and a cross-venue funding matrix'] },
  ];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var n = 0;
  function card(v, mode) {
    n += 1;
    var c = el('button', 'ig-card' + (mode === 'soon' ? ' is-soon' : ''));
    c.type = 'button';
    c.setAttribute('aria-expanded', 'false');
    ['tl', 'tr', 'bl', 'br'].forEach(function (k) { c.appendChild(el('i', 'ig-c ' + k)); });
    var state = el('span', 'ig-state');
    var dot = el('span', 'ig-dot ' + (mode === 'soon' ? 'soon' : v.always ? 'live' : v.probe ? 'checking' : ''));
    var label = el('span', null, mode === 'soon' ? 'SOON' : v.always ? 'LIVE' : v.probe ? 'CHECKING' : v.optional ? 'OPTIONAL' : 'LIVE');
    state.append(dot, label);
    var mark = el('span', 'ig-mark');
    var inner = el('span', null, v.mark);
    if (v.sub) inner.appendChild(el('small', null, v.sub));
    mark.appendChild(inner);
    var more = el('span', 'ig-more');
    var row = el('span', 'ig-row');
    (v.kinds || []).forEach(function (k) { row.appendChild(el('span', 'ig-tag kind', k)); });
    if (v.optional) row.appendChild(el('span', 'ig-tag opt', 'OFF BY DEFAULT'));
    if (mode === 'soon') row.appendChild(el('span', 'ig-tag soon', 'IN DEVELOPMENT'));
    var feeds = el('ul', 'ig-feeds');
    v.feeds.forEach(function (f) { feeds.appendChild(el('li', null, f)); });
    if (row.childNodes.length) more.appendChild(row);
    more.appendChild(feeds);
    c.append(state, mark, more, el('span', 'ig-name', v.name), el('span', 'ig-idx', String(n).padStart(3, '0')));
    c.addEventListener('click', function () {
      if (v.href && c.getAttribute('aria-expanded') === 'true') { location.href = v.href; return; }
      var open = c.getAttribute('aria-expanded') !== 'true';
      document.querySelectorAll('.ig-card[aria-expanded="true"]').forEach(function (o) { o.setAttribute('aria-expanded', 'false'); });
      c.setAttribute('aria-expanded', String(open));
    });
    return { root: c, dot: dot, label: label };
  }

  function probe(p) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    var init = Object.assign({ cache: 'no-store' }, p[1] || {}, ctl ? { signal: ctl.signal } : {});
    return fetch(p[0], init).then(function (r) { clearTimeout(t); return r.ok; }, function () { clearTimeout(t); return false; });
  }

  function set(c, ok) {
    c.dot.className = 'ig-dot ' + (ok ? 'live' : 'blocked');
    c.label.textContent = ok ? 'LIVE' : 'UNREACHABLE HERE';
    c.root.title = ok ? 'Reachable from your browser right now' : 'Not reachable from your browser right now: the venue may restrict your country or network';
  }

  function build() {
    var live = document.getElementById('ig-live'), data = document.getElementById('ig-data'), soon = document.getElementById('ig-soon');
    if (!live) return;
    var checks = [], venueChecks = [];
    VENUES.forEach(function (v) { var c = card(v, 'live'); live.appendChild(c.root); if (v.probe) { var p = probe(v.probe).then(function (ok) { set(c, ok); return ok; }); checks.push(p); venueChecks.push(p); } });
    if (data) DATA.forEach(function (v) { var c = card(v, 'live'); data.appendChild(c.root); if (v.probe) checks.push(probe(v.probe).then(function (ok) { set(c, ok); return ok; })); });
    if (soon) SOON.forEach(function (v) { soon.appendChild(card(v, 'soon').root); });
    Promise.all(venueChecks).then(function (r) {
      var up = r.filter(Boolean).length, all = r.length;
      var dot = document.querySelector('.ig-summary .ig-dot'), count = document.getElementById('ig-count');
      if (!dot || !count) return;
      dot.className = 'ig-dot ' + (up === all ? 'live' : up ? 'live' : 'blocked');
      count.textContent = up + ' of ' + all + ' exchanges reachable from your browser · ' + VENUES.filter(function (v) { return !v.optional; }).length + ' venues, 11 markets live by default';
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') document.querySelectorAll('.ig-card[aria-expanded="true"]').forEach(function (o) { o.setAttribute('aria-expanded', 'false'); }); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
