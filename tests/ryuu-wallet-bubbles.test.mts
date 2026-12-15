import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liqClusters, COMBINED_COLOR, FAVOURITE_COLOR, TIER_COLORS, byRoom, packLane, pickBubbles, profitTiers, radiusOf, safeColor, tagOf, tierOf, totalsOf, type BubbleFilter, type PositionLike, type WalletMark } from '../src/app/wallets/model.ts';

// Groups as data/cohorts.json orders them: a size tier first here, to check that tiers are counted among the profit groups only.
const groups = [
  { kind: 'size', name: 'Whale' }, { kind: 'profit', name: 'Money Printer' }, { kind: 'profit', name: 'Smart Money' }, { kind: 'profit', name: 'Giga-Rekt' },
];
const A = '0x' + 'a'.repeat(40), B = '0x' + 'b'.repeat(40), C = '0x' + 'c'.repeat(40);
const pos = (address: string, side: 'long' | 'short', usd: number, entry: number, g: number[]): PositionLike => ({ address, side, usd, entry, upnl: null, liq: null, leverage: null, groups: g });
const all = (over: Partial<BubbleFilter> = {}): BubbleFilter => ({ tiers: new Set([0, 1, 2]), favouritesOnly: false, side: 'both', combine: false, ...over });

test('wallet bubbles: a wallet\'s tier is its place among the profit groups, -1 in none', () => {
  const tiers = profitTiers(groups);
  assert.deepEqual(tiers, [1, 2, 3]);
  assert.equal(tierOf([0, 2], tiers), 1);
  assert.equal(tierOf([0], tiers), -1);
});

test('wallet bubbles: the chosen tiers are shown in their colours, favourites always and in their own colour', () => {
  const list = [pos(A, 'long', 1e6, 100, [1]), pos(B, 'short', 5e5, 110, [3]), pos(C, 'long', 2e5, 90, [0])];
  const marks = new Map<string, WalletMark>([[C, { tags: ['  ', 'swing'], color: '#123456' }]]);
  const shown = pickBubbles(list, groups, all({ tiers: new Set([0]) }), marks);
  assert.deepEqual(shown.map(b => b.address), [A, C]);
  assert.equal(shown[0]!.color, TIER_COLORS[0]);
  assert.equal(shown[1]!.color, '#123456');
  assert.equal(shown[1]!.tag, 'swing');
  assert.ok(shown[1]!.favourite);
});

test('wallet bubbles: combine paints the chosen tiers one colour; favourites only and a side filter narrow the list', () => {
  const list = [pos(A, 'long', 1e6, 100, [1]), pos(B, 'short', 5e5, 110, [3])];
  assert.deepEqual(pickBubbles(list, groups, all({ combine: true }), new Map()).map(b => b.color), [COMBINED_COLOR, COMBINED_COLOR]);
  const marks = new Map<string, WalletMark>([[B, {}]]);
  const favs = pickBubbles(list, groups, all({ favouritesOnly: true }), marks);
  assert.deepEqual(favs.map(b => [b.address, b.color]), [[B, FAVOURITE_COLOR]]);
  assert.deepEqual(pickBubbles(list, groups, all({ side: 'long' }), marks).map(b => b.address), [A]);
});

test('wallet bubbles: totals weigh the average entry by value and count each wallet once', () => {
  const tot = totalsOf([pos(A, 'long', 300, 100, []), pos(A, 'long', 100, 200, []), pos(B, 'short', 50, 90, [])]);
  assert.equal(tot.long.usd, 400);
  assert.equal(tot.long.average, 125);
  assert.equal(tot.long.wallets, 1);
  assert.equal(tot.short.average, 90);
  assert.equal(tot.wallets, 2);
  assert.equal(totalsOf([]).long.average, null);
});

test('wallet bubbles: area follows dollars, within the radius bounds', () => {
  assert.equal(radiusOf(100, 100, 3, 20), 20);
  assert.equal(radiusOf(25, 100, 3, 20), 3 + 17 * 0.5);
  assert.equal(radiusOf(0, 100), 3);
  assert.equal(radiusOf(500, 100, 3, 20), 20);
});

test('wallet bubbles: the lane packs circles at their own height without overlap, and leaves out what does not fit', () => {
  const spots = packLane([{ y: 50, r: 10 }, { y: 52, r: 10 }, { y: 200, r: 10 }, { y: 50, r: 10 }], 0, 50);
  const [a, b, c, d] = spots;
  assert.equal(a!.x, 40);
  assert.ok(b && Math.hypot(a!.x - b.x, a!.y - b.y) >= 20, 'second slides clear of the first');
  assert.equal(c!.x, 40, 'a circle far away keeps the right edge');
  assert.equal(d, null, 'no room left in a 50 px lane');
  for (const s of spots) if (s) assert.equal(s.y === 50 || s.y === 52 || s.y === 200, true);
});

test('wallet bubbles: favourites get room first, then the largest; only plain colours and short tags are used', () => {
  const x = { ...pos(A, 'long', 10, 1, []), tier: 0, favourite: true, tag: '', color: '' };
  const y = { ...pos(B, 'long', 1e9, 1, []), tier: 0, favourite: false, tag: '', color: '' };
  assert.deepEqual([y, x].sort(byRoom).map(b => b.address), [A, B]);
  assert.equal(safeColor('#AbCdEf'), '#AbCdEf');
  assert.equal(safeColor('red; background:url(x)'), null);
  assert.equal(tagOf({ label: 'x'.repeat(40) }).length, 24);
  assert.equal(tagOf(undefined), '');
});

test('liquidation clusters: losing positions bunch up below the price for longs, above for shorts', () => {
  const P = 100_000;
  const pos = (address: string, side: 'long' | 'short', usd: number, liq: number, upnl: number) => ({ address, side, usd, liq, upnl });
  const list = [
    pos('a', 'long', 5e6, 96_010, -1), pos('b', 'long', 3e6, 96_100, -5), pos('c', 'long', 9e6, 90_000, 10), // c is in profit
    pos('d', 'long', 1e6, 92_000, -2), pos('e', 'short', 2e6, 104_000, -3), pos('f', 'long', 4e6, 101_000, -1), // f: past its level
    pos('g', 'long', 7e6, 50_000, -1), // beyond reach
  ];
  const { bins, clusters } = liqClusters(list, P);
  const long = clusters.find(c => c.side === 'long')!;
  assert.ok(long.lo <= 96_010 && long.hi >= 96_100, 'the band holds both losing longs near 96k');
  assert.equal(long.usd, 8e6); assert.equal(long.wallets, 2);
  assert.ok(Math.abs(long.share - 8 / 9) < 1e-9);
  assert.equal(clusters.find(c => c.side === 'short')!.usd, 2e6);
  assert.ok(!bins.some(b => b.lo <= 50_000 && b.hi > 50_000));
  assert.ok(!bins.some(b => b.side === 'long' && b.lo > P));
  assert.equal(bins.find(b => b.lo <= 90_000 && b.hi > 90_000)!.profit, 9e6);
});
