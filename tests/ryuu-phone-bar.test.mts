import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hubRows } from '../src/app/guide/phone-bar.ts';

test('phone bar: the Analysis hub holds chart type, indicators, drawing and the two Remove all rows', () => {
  const ids = hubRows().map(r => r.id);
  for (const id of ['type', 'settings', 'draw', 'goto', 'shot', 'recenter', 'clear-draw', 'clear-ind']) assert.ok(ids.includes(id), id);
  assert.deepEqual(hubRows().filter(r => r.danger).map(r => r.id), ['clear-draw', 'clear-ind']);
});
