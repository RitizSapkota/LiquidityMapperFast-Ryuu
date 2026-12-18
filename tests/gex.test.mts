/** GEX levels (2026-12-18): Deribit's names, gamma, walls and the flip; the US options calendar against the exchanges' published dates. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseName, parseSummary, gammaOf, expiryKind, gexLevels, inScope, expiryStats, type OptionRow } from '../src/app/gex/data.ts';
import { usOptionsCalendar, usHolidays } from '../src/app/gex/calendar.ts';

test('Deribit option names read as expiry at 08:00 UTC, strike and side; anything else is dropped', () => {
  assert.deepEqual(parseName('BTC-25DEC26-47000-C'), { expiry: Date.UTC(2026, 11, 25, 8), strike: 47000, call: true });
  assert.deepEqual(parseName('BTC-5JAN27-40000-P'), { expiry: Date.UTC(2027, 0, 5, 8), strike: 40000, call: false });
  assert.equal(parseName('BTC-PERPETUAL'), null);
  assert.equal(parseSummary({ result: [{ instrument_name: 'BTC-25DEC26-47000-C', open_interest: 10, mark_iv: 50, underlying_price: 44000 }, { instrument_name: 'X' }] }).length, 1);
});

test('gamma peaks at the money and is nothing at expiry; the cycle names Deribit\'s expiries', () => {
  const atm = gammaOf(44000, 44000, 7 / 365, 0.5), otm = gammaOf(44000, 55000, 7 / 365, 0.5);
  assert.ok(atm > otm && otm > 0);
  assert.equal(gammaOf(44000, 44000, 0, 0.5), 0);
  assert.equal(expiryKind(Date.UTC(2026, 11, 25, 8)), 'quarterly');
  assert.equal(expiryKind(Date.UTC(2027, 0, 29, 8)), 'monthly');
  assert.equal(expiryKind(Date.UTC(2027, 0, 8, 8)), 'weekly');
  assert.equal(expiryKind(Date.UTC(2026, 11, 21, 8)), 'daily');
});

test('the walls are the strikes with the most call and put gamma, the flip lies between where net gamma changes sign', () => {
  const now = Date.UTC(2026, 11, 18, 12), e = Date.UTC(2026, 11, 25, 8), u = 44000;
  const rows: OptionRow[] = [
    { expiry: e, strike: 47000, call: true, oi: 5000, iv: 0.5, under: u }, { expiry: e, strike: 50000, call: true, oi: 800, iv: 0.5, under: u },
    { expiry: e, strike: 42000, call: false, oi: 6000, iv: 0.5, under: u }, { expiry: e, strike: 40000, call: false, oi: 1000, iv: 0.5, under: u },
  ];
  const g = gexLevels(rows, now)!;
  assert.equal(g.callWalls[0]!.strike, 47000);
  assert.equal(g.putWalls[0]!.strike, 42000);
  assert.ok(g.flip !== null && g.flip > 42000 && g.flip < 47000, String(g.flip));
  assert.equal(inScope(rows, { kind: 'next' }, now).length, 4);
  assert.equal(inScope(rows, { kind: 'only', expiry: Date.UTC(2027, 0, 1, 8) }, now).length, 0);
  const st = expiryStats(rows, now);
  assert.equal(st.length, 1); assert.equal(st[0]!.calls, 5800); assert.equal(st[0]!.puts, 7000); assert.equal(st[0]!.share, 1);
});

test('the calendar matches the exchanges: witching, VIX and CME dates and times in UTC, holidays a day early', () => {
  const cal = usOptionsCalendar(Date.UTC(2026, 11, 18), 6);
  const at = (y: number, m: number, d: number, h: number, mi = 0): number => Date.UTC(y, m, d, h, mi);
  const has = (t: number, kind: string, early = false): void => { assert.ok(cal.some(e => e.at === t && e.kind === kind && e.early === early), `${new Date(t).toISOString()} ${kind}`); };
  has(at(2026, 11, 18, 21), 'triple');
  has(at(2026, 11, 24, 16), 'cme', true);        // Christmas Friday
  has(at(2027, 0, 15, 21), 'monthly');
  has(at(2027, 0, 20, 14, 30), 'vix');
  has(at(2027, 0, 29, 16), 'cme');
  has(at(2027, 1, 17, 14, 30), 'vix');
  has(at(2027, 2, 17, 13, 30), 'vix');            // New York on summer time
  has(at(2027, 2, 19, 20), 'triple');
  has(at(2027, 2, 25, 16), 'cme', true);         // Good Friday
  has(at(2027, 3, 16, 20), 'monthly');
  has(at(2027, 3, 30, 15), 'cme');               // London on summer time
  has(at(2027, 4, 18, 13, 30), 'vix', true);     // Juneteenth kept on Friday 18 June
  assert.ok(usHolidays(2027).has(Date.UTC(2027, 5, 18)));
});

import { radarRead } from '../src/app/guide/radar.ts';
test('the Radar names the nearest level each way and where the larger pool of liquidations lies within 2 %', () => {
  const px = 100;
  const sl = { up: [{ lo: 100, hi: 101, usd: 1_000_000 }, { lo: 101, hi: 102, usd: 0 }], down: [{ lo: 99, hi: 100, usd: 3_000_000 }, { lo: 98, hi: 99, usd: 0 }] };
  const r = radarRead(sl, null, px);
  assert.equal(r.pull, 0.25);
  assert.equal(r.above?.kind, 'shorts'); assert.equal(r.below?.kind, 'longs');
  const g = radarRead(null, { spot: px, callWalls: [{ strike: 103, usd: 1 }], putWalls: [{ strike: 96, usd: 1 }], flip: 101.5, net: -1, oi: 1 }, px);
  assert.equal(g.above?.kind, 'flip'); assert.equal(g.below?.kind, 'put'); assert.equal(g.pull, null);
});
