import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand } from '../src/app/guide/command.ts';
import { sessionLinks } from '../src/app/guide/session.ts';
import { PALETTES, DESIGNS } from '../src/app/theme.ts';

const COINS = ['BTC', 'ETH', 'SOL', 'HYPE'];

test('RYUU> command bar: coins, timeframes and commands, case and prompt ignored', () => {
  assert.deepEqual(parseCommand('btc', COINS), { kind: 'coin', coin: 'BTC' });
  assert.deepEqual(parseCommand('RYUU> ETHUSDT', COINS), { kind: 'coin', coin: 'ETH' });
  assert.deepEqual(parseCommand('sol-perp', COINS), { kind: 'coin', coin: 'SOL' });
  assert.deepEqual(parseCommand('4H', COINS), { kind: 'timeframe', tf: '4h' });
  assert.deepEqual(parseCommand('chart', COINS), { kind: 'command', word: 'CHART' });
  assert.deepEqual(parseCommand('news', COINS), { kind: 'command', word: 'NEWS' });
  assert.deepEqual(parseCommand('Flow', COINS), { kind: 'command', word: 'FLOW' });
  assert.deepEqual(parseCommand('member', COINS), { kind: 'command', word: 'MEMBER' });
  assert.deepEqual(parseCommand('dashboard', COINS), { kind: 'command', word: 'MEMBER' });
  assert.deepEqual(parseCommand('ask', COINS), { kind: 'command', word: 'AI' });
  assert.deepEqual(parseCommand('help', COINS), { kind: 'command', word: 'HELP' });
  assert.equal(parseCommand('DOGE', COINS), null);
  assert.equal(parseCommand('   ', COINS), null);
});

test('terminal session links: preview for visitors, member area and sign out for members, back office for the owner', () => {
  assert.deepEqual(sessionLinks({ signedIn: false, owner: false }, '/terminal/').map(l => l.text), ['PREVIEW', 'Sign in']);
  assert.equal(sessionLinks({ signedIn: false, owner: false }, '/terminal/?coin=ETH')[1]!.href, '/signin?next=%2Fterminal%2F%3Fcoin%3DETH');
  assert.deepEqual(sessionLinks({ signedIn: true, owner: false }, '/terminal/').map(l => l.text), ['← Member', 'Sign out']);
  assert.deepEqual(sessionLinks({ signedIn: true, owner: true }, '/terminal/').map(l => [l.text, l.href]), [['← Member', '/members'], ['Back Office', '/office'], ['Sign out', '/api/signout']]);
});

test('Wall St (directive 22 §3.1, was RYUU DESK): pure black canvas, #0A0C0E panels, #1E293B rules, orange focus, green status bar, live-tick green and red', () => {
  assert.ok((DESIGNS as readonly string[]).includes('desk'));
  const d = PALETTES.desk!;
  assert.equal(d.dark, true);
  assert.deepEqual([d.bg, d.panel, d.line, d.accent, d.bid, d.ask], ['#000000', '#0a0c0e', '#1e293b', '#ff9900', '#00e676', '#ff3b30']);
  assert.equal(d.label, 'Wall St'); assert.equal(d.chrome?.bar, '#00cc00');
});

import { rowsFrom, movers, calendar } from '../src/app/guide/desk.ts';

test('RYUU DESK monitor: rows from Hyperliquid metaAndAssetCtxs, delisted and priceless markets left out', () => {
  const answer = [{ universe: [{ name: 'BTC' }, { name: 'OLD', isDelisted: true }, { name: 'ETH' }, { name: 'ZERO' }] },
    [{ markPx: '100000', prevDayPx: '95000', dayNtlVlm: '2000000000', openInterest: '10000', funding: '0.0000125' }, { markPx: '1', prevDayPx: '1' },
     { markPx: '3000', prevDayPx: '3100', dayNtlVlm: '900000000', openInterest: '200000', funding: '-0.00002' }, { markPx: '0' }]];
  const rows = rowsFrom(answer);
  assert.deepEqual(rows.map(r => r.coin), ['BTC', 'ETH']);
  assert.ok(Math.abs(rows[0]!.chg - 5.263) < 0.01);
  assert.equal(rows[0]!.oi, 1e9);
  assert.ok(Math.abs(rows[0]!.apr - 10.95) < 0.01, 'hourly funding times 24 × 365');
  assert.ok(rows[1]!.chg < 0 && rows[1]!.apr < 0);
  assert.deepEqual(rowsFrom(null), []);
  const m = movers([...rows, { coin: 'TINY', last: 1, chg: 90, vol: 5e5, oi: 0, funding: 0.01, apr: 8760 }]);
  assert.equal(m.up[0]!.coin, 'BTC', 'markets under $1M traded are left out');
  assert.equal(m.down[0]!.coin, 'ETH');
  assert.equal(m.payShort[0]!.coin, 'ETH');
});

test('RYUU DESK calendar: venue rules only, Deribit Friday 08:00 UTC, monthly on the last Friday, CME trades 24/7', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0); // Sunday 6 Dec 2026, 12:00 UTC
  const ev = calendar(now, 30);
  assert.ok(ev.every((e, i) => i === 0 || e.at >= ev[i - 1]!.at), 'soonest first');
  assert.equal(ev[0]!.what, 'Funding (hourly)');
  assert.equal(ev[0]!.at, Date.UTC(2026, 11, 6, 13));
  assert.ok(!ev.some(e => /weekend|reopen|gap/i.test(e.what)), 'CME crypto futures no longer close for the weekend');
  const pause = ev.find(e => e.what.startsWith('Crypto futures maintenance'))!;
  assert.equal(pause.at, Date.UTC(2026, 11, 12, 8), 'Saturday 02:00 Chicago is 08:00 UTC in winter');
  const opts = ev.filter(e => e.venue === 'Deribit');
  assert.equal(opts[0]!.at, Date.UTC(2026, 11, 11, 8));
  assert.match(opts[0]!.what, /weekly/);
  const dec25 = opts.find(e => e.at === Date.UTC(2026, 11, 25, 8))!;
  assert.match(dec25.what, /quarterly/, 'last Friday of December is the quarterly');
  assert.ok(ev.some(e => e.venue === 'CME' && e.what.includes('monthly expiry') && e.at === Date.UTC(2026, 11, 25, 16)), '16:00 London is 16:00 UTC in winter');
  assert.ok(ev.some(e => e.what === 'US cash equities open' && e.at === Date.UTC(2026, 11, 7, 14, 30)));
});

test('RYUU DESK commands: MON, MOV, CAL and their aliases', () => {
  assert.deepEqual(parseCommand('mon', COINS), { kind: 'command', word: 'MON' });
  assert.deepEqual(parseCommand('movers', COINS), { kind: 'command', word: 'MOV' });
  assert.deepEqual(parseCommand('ECO', COINS), { kind: 'command', word: 'CAL' });
});

test('RYUU DESK calendar: the 8-hour funding shows its next three times only', () => {
  const ev = calendar(Date.UTC(2026, 11, 6, 12, 0), 14).filter(e => e.what.startsWith('Funding (8h'));
  assert.deepEqual(ev.map(e => new Date(e.at).toISOString().slice(5, 16)), ['12-06T16:00', '12-07T00:00', '12-07T08:00']);
});

import { worldClocks, venueLamp, BENCHMARKS } from '../src/app/guide/desk.ts';

test('RYUU DESK <GO> bar (directive 12 §2.1): a coin and a function, the product screens, Enter-style <GO> suffix', () => {
  assert.deepEqual(parseCommand('btc gp', COINS), { kind: 'coin', coin: 'BTC', fn: 'GP' });
  assert.deepEqual(parseCommand('HYPE GP <GO>', COINS), { kind: 'coin', coin: 'HYPE', fn: 'GP' });
  assert.deepEqual(parseCommand('BTC OB', COINS), { kind: 'coin', coin: 'BTC', fn: 'OB' });
  assert.deepEqual(parseCommand('eth book', COINS), { kind: 'coin', coin: 'ETH', fn: 'OB' });
  assert.deepEqual(parseCommand('BTC FLOW', COINS), { kind: 'coin', coin: 'BTC', fn: 'FLOW' });
  assert.equal(parseCommand('BTC XYZ', COINS), null);
  assert.equal(parseCommand('DOGE GP', COINS), null);
  for (const [typed, word] of [['scr', 'SCR'], ['whal', 'WHAL'], ['whales', 'WHAL'], ['heat', 'HEAT'], ['cmp', 'CMP'], ['compare', 'CMP'], ['ret', 'RET'], ['cal', 'CAL'], ['news', 'NEWS'], ['help', 'HELP']] as const)
    assert.deepEqual(parseCommand(typed, COINS), { kind: 'command', word }, typed);
});

test('RYUU DESK status strip: benchmarks with HYPE, world clocks, venue lamp', () => {
  assert.deepEqual([...BENCHMARKS], ['BTC', 'ETH', 'HYPE', 'SOL']);
  const t = Date.UTC(2026, 11, 7, 14, 5, 9); // winter: London = UTC, New York −5, Tokyo +9
  assert.deepEqual(worldClocks(t), [['UTC', '14:05:09'], ['NYC', '09:05'], ['LDN', '14:05'], ['TYO', '23:05']]);
  assert.deepEqual(worldClocks(Date.UTC(2026, 6, 1, 12, 0)).slice(1), [['NYC', '08:00'], ['LDN', '13:00'], ['TYO', '21:00']], 'summer time moves New York and London');
  assert.deepEqual(venueLamp({ live: 11, total: 11 }), { text: '11/11 LIVE', state: 'ok' });
  assert.deepEqual(venueLamp({ live: 9, total: 11 }), { text: '9/11 LIVE', state: 'some' });
  assert.deepEqual(venueLamp({ live: 0, total: 11 }), { text: '0/11 LIVE', state: 'none' });
});

import { confluence, passes, keepSnap, oiChanges, spikeOf, NO_FILTERS, OI_EVERY, type ScreenRow, type DeskRow } from '../src/app/guide/desk.ts';

const R = (coin: string, chg: number, vol: number, oi: number, apr: number, oiChg: number | null = null): ScreenRow => {
  const r: DeskRow = { coin, last: 10, chg, vol, oi, funding: apr / 876000, apr };
  return { ...r, spike: spikeOf(r), oiChg };
};

test('Confluence screener (directive 14 §1.1): every filter that is on must hold; BTC, ETH, HYPE, SOL pinned first', () => {
  const rows = [R('DOGE', 8, 50e6, 10e6, -12, 4), R('PEPE', 9, 5e6, 10e6, -5, 1), R('WIF', -6, 40e6, 10e6, 30, 6), R('BTC', 1, 2e9, 1e9, 10, 0.5), R('SOL', 5, 300e6, 100e6, -2, 3), R('ETH', -1, 1e9, 1e9, 8), R('HYPE', 2, 100e6, 50e6, 12, 1)];
  const f = { ...NO_FILTERS, chgMin: 3, spikeMin: 2, oiMin: 2, aprMax: 0 };
  const { pinned, list } = confluence(rows, f);
  assert.deepEqual(pinned.map(p => p.row.coin), ['BTC', 'ETH', 'HYPE', 'SOL']);
  assert.deepEqual(pinned.map(p => p.hit), [false, false, false, true]);
  assert.deepEqual(list.map(r => r.coin), ['DOGE']); // PEPE: spike 0.5; WIF: falling, funding positive
  // No filters: everything passes. A filter on an unknown value (no open-interest history yet) does not.
  assert.equal(confluence(rows, NO_FILTERS).list.length, 3);
  assert.equal(passes(R('X', 1, 1, 1, 1, null), { ...NO_FILTERS, oiMin: -100 }), false);
  assert.equal(passes(R('X', 1, 2e6, 1, 1), { ...NO_FILTERS, volMinM: 1 }), true);
});

test('Confluence screener: open-interest snapshots every 5 minutes for an hour; change in coins, not dollars', () => {
  const t0 = Date.UTC(2026, 11, 7, 12, 0), row = (oiCoins: number, last: number): DeskRow => ({ coin: 'BTC', last, chg: 0, vol: 0, oi: oiCoins * last, funding: 0, apr: 0 });
  let snaps = keepSnap([], [row(100, 10)], t0);
  snaps = keepSnap(snaps, [row(101, 10)], t0 + 60_000); // too soon: not kept
  assert.equal(snaps.length, 1);
  snaps = keepSnap(snaps, [row(102, 10)], t0 + OI_EVERY);
  assert.equal(snaps.length, 2);
  // The price doubled but positions grew 10 %: the change reads +10 %, against the oldest snapshot.
  const { pct, since } = oiChanges(snaps, [row(110, 20)], t0 + 10 * 60_000);
  assert.ok(Math.abs(pct.get('BTC')! - 10) < 1e-6);
  assert.equal(since, 10 * 60_000);
  // Older than the hour (plus five minutes) is dropped; nothing a minute old yet means no change at all.
  assert.equal(keepSnap(snaps, [row(1, 1)], t0 + 3 * 3_600_000).length, 1);
  assert.equal(oiChanges([], [row(1, 1)], t0).pct.size, 0);
});
