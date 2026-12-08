import test from 'node:test';
import assert from 'node:assert/strict';
import { readDrawing, newDrawing, FIB_SETS } from '../src/app/draw/model.ts';
import { fibLevels } from '../src/app/draw/geometry.ts';
import { readLook, crossDash, LOOK_DEFAULT } from '../src/app/chart-look.ts';

const pr = { x: (t: number) => t / 1000, y: (p: number) => 1000 - p, w: 800, h: 600 } as never;

test('drawing presets (directive 15 §3.4): a Fibonacci\'s 0.5 equilibrium or golden pocket, a zone\'s midpoint, kept through a save', () => {
  const fib = { ...newDrawing('fib', [{ t: Date.UTC(2026, 0, 1), p: 100 }, { t: Date.UTC(2026, 0, 2), p: 200 }], 1), fibSet: 'gp' as const };
  assert.deepEqual(fibLevels(fib, pr).map(l => l.ratio), [0, 0.5, 0.618, 0.718, 1]);
  const pocket = fibLevels(fib, pr).find(l => l.ratio === 0.718)!;
  assert.ok(Math.abs(pocket.price - (200 + (100 - 200) * 0.718)) < 1e-9);
  assert.equal(readDrawing(JSON.parse(JSON.stringify(fib)))!.fibSet, 'gp');
  assert.deepEqual(fibLevels({ ...fib, fibSet: 'eq' }, pr).map(l => l.ratio), [0, 0.5, 1]);
  assert.deepEqual(fibLevels({ ...fib, fibSet: undefined }, pr).map(l => l.ratio), [...FIB_SETS.all]);
  const zone = { ...newDrawing('zone', [{ t: Date.UTC(2026, 0, 1), p: 100 }, { t: Date.UTC(2026, 0, 2), p: 120 }], 1), mid: true };
  assert.equal(readDrawing(JSON.parse(JSON.stringify(zone)))!.mid, true);
  assert.equal('mid' in readDrawing(JSON.parse(JSON.stringify({ ...zone, kind: 'trend' })))!, false, 'only a zone keeps a midpoint');
});

test('chart look (directive 15 §3.1): gridlines 0 to 1, a tint up to 0.3, a known crosshair', () => {
  assert.deepEqual(readLook(null), LOOK_DEFAULT);
  assert.deepEqual(readLook({ grid: 4, tint: 2, cross: 'wavy' }), { grid: 1, tint: 0.3, cross: 'dashed' });
  assert.deepEqual(crossDash('dotted'), [1, 3]);
  assert.deepEqual(crossDash('solid'), []);
});
