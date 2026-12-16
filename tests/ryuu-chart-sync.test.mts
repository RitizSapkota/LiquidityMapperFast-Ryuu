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
