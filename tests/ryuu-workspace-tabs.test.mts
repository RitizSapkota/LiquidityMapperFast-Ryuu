import test from 'node:test';
import assert from 'node:assert/strict';
import { readWs, addTab, closeTab, tabLabel, reorder, popOutUrl, APPS, APP_ORDER } from '../src/app/guide/workspace-tabs.ts';

test('workspace tabs (directive 15 §2.1): the terminal always first, apps added once unless a chart, closing shows the tab to the left', () => {
  let s = readWs(null);
  assert.deepEqual(s, { tabs: [{ id: 'terminal', kind: 'terminal' }], active: 'terminal' });
  s = addTab(s, 'screener', 's1').state;
  s = addTab(s, 'chart', 'c1').state;
  s = addTab(s, 'chart', 'c2').state;
  const again = addTab(s, 'screener', 's2');
  assert.equal(again.tab, 's1', 'a single app is found, not opened twice');
  assert.equal(again.state.tabs.length, 4);
  s = again.state;
  assert.deepEqual(s.tabs.map(t => tabLabel(s, t)), ['1) Ryuu Desk', '2) Screener', '3) Chart', '4) Chart 2']);
  s = { ...s, active: 'c1' };
  s = closeTab(s, 'c1');
  assert.equal(s.active, 's1');
  assert.equal(closeTab(s, 'terminal'), s, 'the terminal never closes');
});

test('workspace tabs: saved tabs are cleaned (unknown kinds, duplicates, a second screener, a missing active tab)', () => {
  const s = readWs({ tabs: [{ id: 'terminal', kind: 'terminal' }, { id: 'a', kind: 'whales' }, { id: 'a', kind: 'etf' }, { id: 'b', kind: 'nope' }, { id: 'c', kind: 'whales' }, { id: 'd', kind: 'chart' }], active: 'zzz' });
  assert.deepEqual(s.tabs.map(t => t.kind), ['terminal', 'whales', 'chart']);
  assert.equal(s.active, 'terminal');
  for (const k of APP_ORDER) assert.ok(APPS[k].name && APPS[k].about, k);
  for (const k of APP_ORDER) if (!['screener', 'movers', 'events', 'news'].includes(k)) assert.ok(APPS[k].path?.startsWith('/'), `${k} opens a page of this site`);
});

test('a tab keeps the name it was given (double-click to rename); a bad name is dropped', () => {
  const s = readWs({ tabs: [{ id: 'terminal', kind: 'terminal', name: 'Main' }, { id: 'a', kind: 'chart', name: '  Scalp BTC  ' }, { id: 'b', kind: 'chart', name: '\u0001' }], active: 'a' });
  assert.deepEqual(s.tabs.map(t => tabLabel(s, t)), ['1) Main', '2) Scalp BTC', '3) Chart 2']);
});

test('tabs reorder by dragging, and a split partner is kept only while it is an open app tab', () => {
  const s = readWs({ tabs: [{ id: 'terminal', kind: 'terminal' }, { id: 'a', kind: 'chart' }, { id: 'b', kind: 'whales' }], active: 'a', split: 'b' });
  assert.deepEqual(s.grid, { layout: '2v', panes: ['a', 'b'] }, 'the older split view is read as two side by side');
  assert.deepEqual(reorder(s, 'b', 'a').tabs.map(t => t.id), ['terminal', 'b', 'a']);
  assert.equal(readWs({ tabs: [{ id: 'a', kind: 'chart' }], active: 'a', split: 'a' }).grid, undefined);
  assert.equal(readWs({ tabs: [{ id: 'a', kind: 'chart' }], active: 'a', split: 'terminal' }).grid, undefined);
});

test('layouts (2026-12-20): saved cells are cleaned, the Desk keeps to the left column, a closed tab leaves its cell', () => {
  const tabs = [{ id: 'terminal', kind: 'terminal' }, { id: 'a', kind: 'chart' }, { id: 'b', kind: 'chart' }, { id: 'c', kind: 'whales' }, { id: 'd', kind: 'chart' }];
  let s = readWs({ tabs, active: 'b', grid: { layout: '4', panes: ['a', 'b', 'terminal', 'gone'] } });
  assert.deepEqual(s.grid, { layout: '4', panes: ['a', 'b', 'c', 'd'] });
  assert.equal(s.active, 'b');
  s = readWs({ tabs, active: 'terminal', grid: { layout: '3', panes: ['a', 'terminal'] } });
  assert.deepEqual(s.grid, { layout: '3', panes: ['terminal', 'a', 'b'] });
  s = closeTab(readWs({ tabs, active: 'a', grid: { layout: '2v', panes: ['a', 'c'] } }), 'c');
  assert.deepEqual(s.grid, { layout: '2v', panes: ['terminal', 'a'] }, 'the Desk fills the free cell, on the left');
  assert.equal(readWs({ tabs, active: 'a', grid: { layout: 'nope', panes: [] } }).grid, undefined);
  const one = closeTab(readWs({ tabs: tabs.slice(0, 2), active: 'a', grid: { layout: '2v', panes: ['terminal', 'a'] } }), 'a');
  assert.deepEqual(one, { tabs: [{ id: 'terminal', kind: 'terminal' }], active: 'terminal' }, 'one tab left: no layout');
});

test('chart slots: the first Chart tab keeps the shared keys, every other one gets its own; a new tab in a layout takes the focused cell', () => {
  const s = readWs({ tabs: [{ id: 'terminal', kind: 'terminal' }, { id: 'a', kind: 'chart' }, { id: 'b', kind: 'chart' }, { id: 'c', kind: 'chart', own: true }], active: 'a' });
  assert.deepEqual(s.tabs.map(t => [t.id, t.own ?? false]), [['terminal', false], ['a', false], ['b', true], ['c', true]]);
  let r = addTab(readWs(null), 'chart', 'x');
  assert.equal(r.state.tabs[1]!.own, undefined, 'the first chart uses the shared keys');
  r = addTab(r.state, 'chart', 'y');
  assert.equal(r.state.tabs[2]!.own, true);
  const g = readWs({ tabs: [{ id: 'terminal', kind: 'terminal' }, { id: 'a', kind: 'chart' }, { id: 'b', kind: 'whales' }], active: 'b', grid: { layout: '2v', panes: ['a', 'b'] } });
  r = addTab(g, 'chart', 'n');
  assert.deepEqual(r.state.grid, { layout: '2v', panes: ['a', 'n'] });
  assert.equal(r.state.active, 'n');
  (globalThis as { location?: unknown }).location ??= { origin: 'https://ryuu.test' };
  assert.equal(popOutUrl('chart', 'chart-x'), '/terminal/?chart=2&slot=chart-x&popout=1', 'a popped-out chart keeps its own settings');
  assert.equal(popOutUrl('chart'), '/terminal/?chart=2&popout=1');
});
