import test from 'node:test';
import assert from 'node:assert/strict';
import { findWalls, restingIn, WallTracker, WALL_DEFAULTS } from '../src/app/keywalls/detect.ts';
import { ageText, distanceText } from '../src/app/keywalls/paint.ts';
import { applyHeatLook, HEAT_LOOKS, readHeatLook } from '../src/app/heat-default.ts';
import { rampFor, readHeatRamp, stopsFor } from '../src/app/heatmap/ramp.ts';
import type { CommittedView } from '../src/shared/persistence.ts';

// A book on a $10 grid around $100,000: bin b is the price (origin + b) * 10, every tick $50k, persistence 1 unless set.
function book(walls: Record<number, [number, number?]>): CommittedView {
  const n = 2000, origin = 9_000, wall = new Float32Array(n).fill(50_000), weight = new Float32Array(n).fill(1);
  for (const [price, [usd, w]] of Object.entries(walls)) { const b = Number(price) / 10 - origin; wall[b] = usd; weight[b] = w ?? 1; }
  return { tick: 10, origin, wall, weight };
}

test('Key walls: the largest persistent walls on each side are named, the typical tick is not, and the touch is not a wall', () => {
  const v = book({ 99_500: [2_000_000], 99_000: [900_000], 100_800: [3_000_000], 100_810: [1_000_000], 100_000: [5_000_000] });
  const walls = findWalls(v, 100_000);
  assert.deepEqual(walls.map(w => [w.side, Math.round(w.price)]), [['bid', 99_500], ['bid', 99_000], ['ask', 100_803]]);
  const ask = walls.find(w => w.side === 'ask')!;
  assert.equal(ask.usd, 4_000_000, 'neighbouring ticks join into one wall');
  assert.equal(ask.ratio, 60);
});

test('Key walls: a flickering wall is left out, however large', () => {
  const walls = findWalls(book({ 99_500: [8_000_000, 0.2], 99_200: [1_000_000, 0.9] }), 100_000);
  assert.deepEqual(walls.map(w => w.price), [99_200]);
});

test('Key walls: at most perSide a side, largest first; nothing without a book or a price', () => {
  const v = book({ 99_100: [1e6], 99_200: [2e6], 99_300: [3e6], 99_400: [4e6] });
  assert.deepEqual(findWalls(v, 100_000).map(w => w.usd), [4e6, 3e6, 2e6]);
  assert.equal(findWalls(v, 100_000, { ...WALL_DEFAULTS, perSide: 1 }).length, 1);
  assert.deepEqual(findWalls(null, 100_000), []);
  assert.deepEqual(findWalls(v, 0), []);
});

test('Key walls: a wall keeps its age while it stands; gone while the price is away it was pulled, reached it was taken', () => {
  const tr = new WallTracker(), v = book({ 99_500: [2e6], 100_500: [2e6] });
  const walls = findWalls(v, 100_000), resting = (lo: number, hi: number) => restingIn(v, lo, hi);
  tr.update('BTC', walls, 100_000, 10, 1_000, resting);
  const later = tr.update('BTC', walls, 100_000, 10, 61_000, resting);
  assert.deepEqual(later.live.map(w => w.since), [1_000, 1_000]);
  // The bid wall is pulled (nothing left there) while the price stays at 100,000; the ask wall is reached.
  const empty = book({}), after = tr.update('BTC', [], 100_510, 10, 62_000, (lo, hi) => restingIn(empty, lo, hi) * 0);
  assert.deepEqual(after.gone.map(g => [g.side, g.end]), [['bid', 'pulled'], ['ask', 'taken']]);
  // A wall that only dropped out of the named few, still standing, is not reported.
  const tr2 = new WallTracker();
  tr2.update('BTC', walls, 100_000, 10, 0, resting);
  assert.deepEqual(tr2.update('BTC', [], 100_000, 10, 1, resting).gone, []);
  // Another coin starts again.
  assert.deepEqual(tr.update('ETH', [], 3_000, 1, 63_000, resting).gone, []);
});

test('Key walls: the tag words', () => {
  assert.equal(ageText(45_000), '45s');
  assert.equal(ageText(12 * 60_000), '12m');
  assert.equal(ageText(3 * 3_600_000), '3h');
  assert.equal(distanceText(99_500, 100_000), '-0.50%');
  assert.equal(distanceText(102_000, 100_000), '+2.0%');
});

test('heatmap palette: the choice is read safely and Thermal keeps its lower half dark', () => {
  assert.equal(readHeatRamp('thermal'), 'thermal');
  assert.equal(readHeatRamp('rainbow'), 'theme');
  assert.equal(rampFor('theme', 'ryuu'), 'ryuu');
  assert.equal(rampFor('theme', undefined), 'classic');
  assert.equal(rampFor('classic', 'ryuu'), 'classic');
  const thermal = stopsFor(true, false, 'thermal'), half = thermal.filter(([t]) => t <= 0.5);
  for (const [, c] of half) assert.ok(parseInt(c.slice(1), 16) < 0x202020 || /^#0[0-9a-f]/i.test(c), `${c} is dark`);
  assert.deepEqual(stopsFor(false, false, 'thermal'), stopsFor(false, false, 'classic'), 'a light theme keeps its light ramp');
});

test('heatmap default look: applied on the first visit, again only when the back office changes it, never over a later pick', () => {
  const store = { state: { heat: { style: 'size', auto: true, contrast: 50, smooth: 'auto', scale: 'apart', lit: 1, ramp: 'theme' } } as never as import('../src/app/store.ts').AppState,
    set(patch: object) { this.state = { ...this.state, ...patch }; } };
  const kept = new Map<string, string>(), mem = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  assert.equal(applyHeatLook(store, 'thermal-walls', true, mem), true);
  assert.deepEqual([store.state.heat.ramp, store.state.heat.scale], ['thermal', 'walls']);
  // The person picks Classic; the same look from the back office does not undo it, and a start does not either.
  store.set({ heat: { ...store.state.heat, ramp: 'classic', scale: 'apart' } });
  assert.equal(applyHeatLook(store, 'thermal-walls', false, mem), false);
  assert.equal(applyHeatLook(store, 'thermal-walls', true, mem), false);
  assert.equal(store.state.heat.ramp, 'classic');
  // The owner changes the look: it reaches this browser once.
  assert.equal(applyHeatLook(store, 'ryuu', false, mem), true);
  assert.deepEqual([store.state.heat.ramp, store.state.heat.scale], [HEAT_LOOKS.ryuu.ramp, HEAT_LOOKS.ryuu.scale]);
  assert.equal(applyHeatLook(store, 'thermal-walls', true, mem), false, 'a start never flips back to the built-in look');
  assert.equal(readHeatLook('classic'), 'classic');
  assert.equal(readHeatLook('<b>'), null);
});
