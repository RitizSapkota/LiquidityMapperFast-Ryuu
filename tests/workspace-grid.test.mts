import test from 'node:test';
import assert from 'node:assert/strict';
import { staleSlotKeys, slotOfKey, GRID_LAYOUTS, LAYOUT_ORDER, cellRects, fillPanes, layoutFor, arrangePanes, placeInPane, cleanSlot, slotPrefix, isSlotKey, readNamed, saveNamed, dropNamed, MAX_NAMED, NAMED_LIMIT, fitLayout, NARROW_PX, packCharts, unpackCharts, chartsOf, PRESET_KEYS, type ChartSettings } from '../src/app/guide/workspace-grid.ts';

test('every layout tiles the whole area once: cells cover it exactly, no overlap', () => {
  for (const k of LAYOUT_ORDER) {
    const area = GRID_LAYOUTS[k].reduce((a, c) => a + c.w * c.h, 0);
    assert.equal(area, 1, k);
    const rects = cellRects(k, 1441, 857, 0);
    assert.equal(rects.reduce((a, r) => a + r.width * r.height, 0), 1441 * 857, `${k} covers every pixel`);
  }
});

test('cell pixels: odd sizes round to shared edges and the divider is taken from the inner cells only', () => {
  assert.deepEqual(cellRects('2v', 1441, 800), [{ left: 0, top: 0, width: 720, height: 800 }, { left: 721, top: 0, width: 720, height: 800 }]);
  assert.deepEqual(cellRects('4', 1000, 601), [
    { left: 0, top: 0, width: 499, height: 300 }, { left: 500, top: 0, width: 500, height: 300 },
    { left: 0, top: 301, width: 499, height: 300 }, { left: 500, top: 301, width: 500, height: 300 }]);
  assert.deepEqual(cellRects('3', 1440, 900)[0], { left: 0, top: 0, width: 719, height: 900 });
  assert.deepEqual(cellRects('1', 0, -5), [{ left: 0, top: 0, width: 0, height: 0 }]);
});

test('panes: saved order kept, closed and repeated tabs dropped, the focused tab always shown, gaps filled in tab order', () => {
  assert.deepEqual(fillPanes('4', ['c', 'x', 'c', 'a'], ['t', 'a', 'b', 'c'], 'a'), ['c', 'a', 't', 'b']);
  assert.deepEqual(fillPanes('2v', ['a', 'b'], ['t', 'a', 'b', 'c'], 'c'), ['c', 'a'], 'the focused tab pushes out the last');
  assert.deepEqual(fillPanes('4', [], ['t', 'a'], 't'), ['t', 'a'], 'fewer tabs than cells: fewer cells');
  assert.equal(layoutFor('4', 2), '2v');
  assert.equal(layoutFor('2h', 2), '2h');
  assert.equal(layoutFor('4', 3), '3');
  assert.equal(layoutFor('3', 1), '1');
  assert.equal(layoutFor('2v', 5), '2v');
});

test('the Desk takes the left column in 1 / 2 side by side / 3, and stays out of stacked and four-up', () => {
  assert.deepEqual(arrangePanes('3', ['a', 'terminal', 'b'], ['terminal', 'a', 'b', 'c'], 'a'), { layout: '3', panes: ['terminal', 'a', 'b'] });
  assert.deepEqual(arrangePanes('4', [], ['terminal', 'a', 'b', 'c', 'd'], 'terminal'), { layout: '4', panes: ['a', 'b', 'c', 'd'] });
  assert.deepEqual(arrangePanes('2h', ['terminal', 'a'], ['terminal', 'a', 'b'], 'terminal'), { layout: '2h', panes: ['a', 'b'] });
  assert.deepEqual(arrangePanes('4', [], ['terminal', 'a'], 'terminal'), { layout: '1', panes: ['a'] }, 'one app tab left: shown alone');
  assert.deepEqual(arrangePanes('4', [], ['terminal', 'a', 'b', 'c'], 'a'), { layout: '3', panes: ['a', 'b', 'c'] });
  assert.deepEqual(arrangePanes('2v', [], ['terminal'], 'terminal'), { layout: '1', panes: ['terminal'] });
});

test('a tab picked for the focused cell takes it; shown elsewhere, the two swap', () => {
  assert.deepEqual(placeInPane(['a', 'b', 'c'], 'b', 'd'), ['a', 'd', 'c']);
  assert.deepEqual(placeInPane(['a', 'b', 'c'], 'b', 'c'), ['a', 'c', 'b']);
  assert.deepEqual(placeInPane(['a', 'b'], 'z', 'c'), ['a', 'b']);
});

test('chart slots: a tab id names the storage of its own; anything else falls back to the shared keys', () => {
  assert.equal(cleanSlot('chart-mj3k2x'), 'chart-mj3k2x');
  for (const bad of ['', 'a:b', 'x'.repeat(41), '../x', 7, null]) assert.equal(cleanSlot(bad), null, String(bad));
  assert.equal(slotPrefix('chart-1'), 'ryuu-c2@chart-1:');
  assert.equal(slotPrefix(null), 'ryuu-c2:');
  assert.ok(isSlotKey('ryuu-c2@chart-1:hlm-app-v2'));
  assert.ok(isSlotKey('ryuu-c2@chart-1:hlm-drawings-v1'));
  assert.ok(!isSlotKey('ryuu-c2@chart-1:hlm-lang'));
  assert.ok(!isSlotKey('ryuu-c2:hlm-app-v2'), 'the shared keys are listed on their own');
  assert.equal(slotOfKey('ryuu-c2@chart-1:hlm-ryuu-started'), 'chart-1');
  assert.equal(slotOfKey('ryuu-c2:hlm-app-v2'), null);
  assert.deepEqual(staleSlotKeys(['hlm-app-v2', 'ryuu-c2:x', 'ryuu-c2@a:hlm-app-v2', 'ryuu-c2@b:hlm-app-v2', 'ryuu-c2@b:y'], new Set(['a'])), ['ryuu-c2@b:hlm-app-v2', 'ryuu-c2@b:y'], 'only charts no longer open');
});

test('named workspaces: cleaned, newest first, unique by name (case aside), at most 20, size-capped', () => {
  const ws = (v: unknown) => ({ cleaned: v });
  const list = readNamed([
    { name: ' Scalp ', at: 5, ws: 1, charts: { '': { 'hlm-app-v2': '{}', other: 'x' }, 'chart-a': { 'hlm-scripts-v1': '[]' }, 'bad:slot': { 'hlm-app-v2': '{}' } } },
    { name: 'scalp', at: 9, ws: 2, charts: {} },
    { name: '', at: 10, ws: 3 },
    null, 'x',
    { name: 'Swing', at: 1, ws: 4 },
  ], ws);
  assert.deepEqual(list.map(x => [x.name, x.at]), [['scalp', 9], ['Swing', 1]]);
  assert.deepEqual(list[0]!.ws, { cleaned: 2 });
  const older = readNamed([{ name: 'Scalp', at: 5, ws: 1, charts: { '': { 'hlm-app-v2': '{}', other: 'x' }, 'chart-a': { 'hlm-scripts-v1': '[]' }, 'bad:slot': { 'hlm-app-v2': '{}' } } }], ws);
  assert.deepEqual(older[0]!.charts, { '': { 'hlm-app-v2': '{}' }, 'chart-a': { 'hlm-scripts-v1': '[]' } });
  const many = readNamed(Array.from({ length: 30 }, (_, i) => ({ name: `W${i}`, at: i, ws: null })), ws);
  assert.equal(many.length, MAX_NAMED);
  assert.equal(many[0]!.name, 'W29');

  let s = saveNamed([], { name: 'A', at: 1, ws: 0, charts: {} })!;
  s = saveNamed(s, { name: 'B', at: 2, ws: 0, charts: {} })!;
  s = saveNamed(s, { name: 'a', at: 3, ws: 9, charts: {} })!;
  assert.deepEqual(s.map(x => [x.name, x.ws]), [['a', 9], ['B', 0]], 'same name replaces and moves to the top');
  assert.equal(saveNamed(s, { name: '   ', at: 4, ws: 0, charts: {} }), null);
  assert.equal(saveNamed(s, { name: 'Big', at: 4, ws: 0, charts: { '': { 'hlm-app-v2': 'x'.repeat(NAMED_LIMIT) } } }), null, 'too large to keep');
  assert.deepEqual(dropNamed(s, 'b').map(x => x.name), ['a']);
});

test('narrow screens draw three or four cells as two side by side, phones one tab; the layout chosen is kept', () => {
  assert.equal(fitLayout('4', 1440, false), '4');
  assert.equal(fitLayout('3', NARROW_PX, false), '3');
  assert.equal(fitLayout('3', NARROW_PX - 1, false), '2v');
  assert.equal(fitLayout('4', 768, false), '2v');
  assert.equal(fitLayout('2h', 768, false), '2h', 'two cells stay as chosen');
  for (const k of LAYOUT_ORDER) assert.equal(fitLayout(k, 1440, true), '1', `${k} on a phone`);
});

test('a chart\'s coin is its own slotted key, and a workspace keeps it', () => {
  assert.ok(isSlotKey('ryuu-c2@chart-a:lmf.coin'));
  assert.ok(isSlotKey('ryuu-c2@chart-a:lmf.coin.saved'));
  assert.ok(!isSlotKey('ryuu-c2@chart-a:lmf.coins'), 'the coin list stays shared');
  assert.ok(PRESET_KEYS.includes('lmf.coin'));
});

test('workspaces are packed: four charts with the same indicators fit many times over, and come back exactly', async () => {
  // Indicator sources repeat in every chart, as on the page (19,712 characters a chart measured by the Tester).
  const scripts = JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ id: `ryuu-ind-${i}`, on: i < 3, source: `len = option(type=number, default=${10 + i})\nplot(sma($price.close, len), color="#3a7")\n`.repeat(20) })));
  const charts: ChartSettings = {};
  for (const [i, tf] of ['1h', '4h', '1d', '5m'].entries()) charts[i ? `chart-${i}` : ''] = { 'hlm-app-v2': JSON.stringify({ timeframe: tf, layer: 'heat', show: { bubbles: true } }), 'hlm-scripts-v1': scripts, 'lmf.coin': i === 2 ? '"ETH"' : '"BTC"' };
  const raw = JSON.stringify(charts).length, z = (await packCharts(charts))!;
  assert.ok(z.startsWith('d1:'));
  assert.ok(z.length * 10 < raw, `packed ${z.length} of ${raw}`);
  assert.deepEqual(await unpackCharts(z), charts);
  let list: ReturnType<typeof saveNamed> = [];
  for (let i = 0; i < MAX_NAMED; i++) list = saveNamed(list!, { name: `W${i}`, at: i, ws: { tabs: [] }, z });
  assert.equal(list!.length, MAX_NAMED, 'twenty such workspaces fit');
  assert.equal(saveNamed(list!, { name: 'One more', at: 99, ws: { tabs: [] }, z }), null, 'a twenty-first is refused, not the oldest dropped');
  assert.equal(saveNamed(list!, { name: 'w3', at: 99, ws: { tabs: [] }, z })![0]!.name, 'w3', 'replacing one by name still works');
  const back = readNamed(JSON.parse(JSON.stringify(list)), w => w);
  assert.equal(back[0]!.z, z, 'kept packed');
  assert.deepEqual(await chartsOf(back[0]!), charts);
  assert.deepEqual(await chartsOf({ name: 'old', at: 0, ws: null, charts: { '': { 'hlm-app-v2': '{}' } } }), { '': { 'hlm-app-v2': '{}' } }, 'an unpacked save reads as it is');
  assert.equal(await unpackCharts('d1:not base64!'), null, 'damaged: nothing');
  assert.deepEqual(readNamed([{ name: 'X', at: 1, ws: null, z: 'zz' }], w => w)[0]!.charts, {}, 'an unknown packing is dropped');
});
