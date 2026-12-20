import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, takeSaved } from '../src/app/guide/chart-sync.ts';

test('chart sync: only the chart keys are kept, and a newer, different account copy is taken', () => {
  const local: Record<string, string> = { 'hlm-scripts-v1': 'a', 'hlm-drawings-v1': 'd', 'other': 'x' };
  const snap = snapshot(k => local[k] ?? null);
  assert.deepEqual(snap, { 'hlm-scripts-v1': 'a', 'hlm-drawings-v1': 'd' });
  assert.equal(takeSaved({ at: 10, data: { 'hlm-scripts-v1': 'b' } }, 5, snap), true);
  assert.equal(takeSaved({ at: 10, data: { 'hlm-scripts-v1': 'a' } }, 5, snap), false);
  assert.equal(takeSaved({ at: 4, data: { 'hlm-scripts-v1': 'b' } }, 5, snap), false);
  assert.equal(takeSaved({ at: 10, data: { other: 'y' } }, 5, snap), false);
  assert.equal(takeSaved(null, 5, snap), false);
});

test('chart sync (2026-12-20): every Chart tab\'s own slot keys follow the member too; other slot keys do not', () => {
  const local: Record<string, string> = { 'ryuu-c2@chart-b:hlm-app-v2': 'B', 'ryuu-c2@chart-a:hlm-drawings-v1': 'D', 'ryuu-c2@chart-a:hlm-lang': 'x', 'hlm-app-v2': 'M' };
  const snap = snapshot(k => local[k] ?? null, Object.keys(local));
  assert.deepEqual(Object.keys(snap), ['hlm-app-v2', 'ryuu-c2@chart-a:hlm-drawings-v1', 'ryuu-c2@chart-b:hlm-app-v2']);
  assert.equal(takeSaved({ at: 10, data: { 'ryuu-c2@chart-c:hlm-scripts-v1': '[]' } }, 5, snap), true, 'a chart from another browser comes over');
  assert.equal(takeSaved({ at: 10, data: { 'ryuu-c2@chart-c:hlm-lang': 'de' } }, 5, snap), false);
});
