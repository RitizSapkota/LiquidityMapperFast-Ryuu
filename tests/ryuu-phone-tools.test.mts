import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolGroups, toolsOn, type ToolRow } from '../src/app/guide/phone-tools.ts';

test('phone Tools sheet: groups in order, and the badge counts the rows that are on', () => {
  assert.deepEqual(toolGroups().map(g => g.id), ['chart', 'flow', 'studies', 'panels', 'library', 'scripts']);
  const row = (id: string, on: boolean): ToolRow => ({ id, name: id, about: '', group: 'flow', on: () => on, set: () => {} });
  assert.equal(toolsOn([row('a', true), row('b', false), row('c', true)]), 2);
  assert.equal(toolsOn([]), 0);
});
