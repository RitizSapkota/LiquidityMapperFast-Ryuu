import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeWs, readWs, type WsState } from '../src/app/guide/workspace-tabs.ts';
import { KEPT_KEY, MAX_KEPT, addKept, packKept, readKept, unpackKept, type Kept } from '../src/app/guide/workspace-keep.ts';
import { FakeElement, FakePage } from './fake-dom.mts';

/**
 * Review 2026-12-21: opening a workspace (or going back to the default) deleted Chart tabs with their drawings and alerts and asked nothing,
 * and two windows of the terminal wrote their whole tab list over each other's. The first part is the plain merge and the copies; the second
 * runs the tab bar itself, once per window, on one shared storage with its `storage` events.
 */

const ws = (ids: string[], active = 'terminal', names: Record<string, string> = {}): WsState =>
  readWs({ tabs: [{ id: 'terminal', kind: 'terminal' }, ...ids.map(id => ({ id, kind: 'chart', ...(names[id] ? { name: names[id] } : {}) }))], active });
const ids = (s: WsState): string[] => s.tabs.map(t => t.id);

test('two windows: tabs opened in either stay, tabs closed in either go, and neither jumps to the other\'s active tab', () => {
  const base = ws(['a', 'b']);
  assert.deepEqual(ids(mergeWs(base, ws(['a', 'b', 'c']), ws(['a', 'b', 'd']))), ['terminal', 'a', 'b', 'd', 'c']);
  assert.deepEqual(ids(mergeWs(base, ws(['a', 'b']), ws(['a']))), ['terminal', 'a'], 'closed there: it does not come back from here');
  assert.deepEqual(ids(mergeWs(base, ws(['a']), ws(['a', 'b', 'c']))), ['terminal', 'a', 'c'], 'closed here: it does not come back from there');
  assert.equal(mergeWs(base, ws(['a', 'b'], 'a'), ws(['a', 'b'], 'b')).active, 'a');
  assert.equal(mergeWs(base, ws(['a', 'b'], 'b'), ws(['a'], 'a')).active, 'terminal', 'its active tab closed there: the Desk');
});

test('two windows: a name and an order follow the window that changed them', () => {
  const base = ws(['a', 'b'], 'terminal', { a: 'Old' });
  const m = mergeWs(base, ws(['a', 'b'], 'terminal', { a: 'Mine' }), ws(['a', 'b'], 'terminal', { a: 'Old', b: 'Theirs' }));
  assert.deepEqual(m.tabs.map(t => t.name), [undefined, 'Mine', 'Theirs']);
  assert.deepEqual(ids(mergeWs(base, ws(['a', 'b']), ws(['b', 'a']))), ['terminal', 'b', 'a']);
  assert.deepEqual(ids(mergeWs(base, ws(['b', 'a']), ws(['a', 'b', 'c']))), ['terminal', 'b', 'a', 'c']);
  const many = Array.from({ length: 11 }, (_, i) => `m${i}`), more = Array.from({ length: 11 }, (_, i) => `n${i}`);
  assert.equal(mergeWs(ws([]), ws(many), ws(more)).tabs.length, 23, 'two full windows: no tab is cut off the list');
});

const copy = (id: string, at: number, size = 1, why: Kept['why'] = 'open'): Kept<WsState> => ({ id, at, why, name: 'X', ws: ws(['a']), charts: { a: { 'hlm-app-v2': 'x'.repeat(size) } } });
test('copies: a small number, less when large, the newest always, and only one made by the account', () => {
  let list: Kept<WsState>[] = [];
  for (let i = 1; i <= 5; i++) list = addKept(list, copy(`k${i}`, i));
  assert.deepEqual(list.map(k => k.id), ['k5', 'k4', 'k3']); assert.equal(list.length, MAX_KEPT);
  assert.deepEqual(addKept(list, copy('big', 9, 2_000), 3, 1_500).map(k => k.id), ['big'], 'too large for others beside it');
  assert.deepEqual(addKept([copy('s1', 1, 1, 'account'), copy('k1', 0)], copy('s2', 2, 1, 'account')).map(k => k.id), ['s2', 'k1']);
  assert.deepEqual(readKept([{ id: 'x' }, null, { ...copy('ok', 1), charts: { a: { k: 5, l: 'v' }, '../x': { k: 'v' } } }], readWs).map(k => [k.id, k.charts]), [['ok', { a: { l: 'v' } }]], 'cleaned as read');
});

test('the account\'s copy: packed and read back, with settings and drawings and none of a chart\'s other keys', async () => {
  const k: Kept<WsState> = { id: 'k', at: 5, why: 'default', ws: ws(['a']), charts: { a: { 'hlm-app-v2': '{"timeframe":"1m"}', 'hlm-drawings-v1': '{"version":1}', 'something-else': 'x' } } };
  const z = await packKept(k);
  assert.ok(z);
  const [back] = readKept([await unpackKept(z)], readWs);
  assert.equal(back!.charts.a!['something-else'], undefined); assert.equal(back!.charts.a!['hlm-drawings-v1'], '{"version":1}');
  assert.equal(back!.charts.a!['hlm-app-v2'], '{"timeframe":"1m"}');
  assert.equal(await unpackKept('rubbish'), null); assert.equal(await unpackKept(undefined), null);
});

// ---- the tab bar itself ------------------------------------------------------------------------------------------------------------------------

type Mod = typeof import('../src/app/guide/workspace-tabs.ts');
interface Win { mod: Mod; page: FakePage; session: Map<string, string>; on: Map<string, ((e: unknown) => void)[]> }
const disk = new Map<string, string>();
const storage = (map: Map<string, string>, changed: (key: string, value: string | null) => void = () => {}): Storage => ({
  get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, getItem: (k: string) => map.get(k) ?? null,
  setItem: (k: string, v: string) => { if (map.get(k) !== v) { map.set(k, String(v)); changed(k, v); } }, removeItem: (k: string) => { if (map.delete(k)) changed(k, null); }, clear: () => map.clear(),
}) as Storage;
let cur: Win, wins: Win[] = [], queue: { from: Win; key: string; newValue: string | null }[] = [], serial = 0, uninstall = (): void => {};
const g = globalThis as unknown as Record<string, unknown>;
function use(w: Win): void {
  uninstall(); cur = w; uninstall = w.page.install();
  Object.assign(g.document as object, { hidden: false, visibilityState: 'visible' });
  const put = (name: string, value: unknown): void => { Object.defineProperty(g, name, { value, configurable: true, writable: true }); };
  put('localStorage', storage(disk, (key, newValue) => queue.push({ from: cur, key, newValue })));
  put('sessionStorage', storage(w.session));
  put('addEventListener', (type: string, fn: (e: unknown) => void) => w.on.set(type, [...(w.on.get(type) ?? []), fn]));
  put('removeEventListener', () => {}); put('dispatchEvent', (e: Event) => { for (const fn of w.on.get(e.type) ?? []) if (e.type !== 'resize') fn(e); return true; });
  put('ResizeObserver', class { observe(): void {} }); put('MutationObserver', class { observe(): void {} });
  put('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  put('location', { origin: 'http://localhost', href: 'http://localhost/', search: '', host: 'localhost' });
  put('innerWidth', 1600); put('innerHeight', 900); put('HTMLIFrameElement', class {}); put('Element', FakeElement);
}
/** The `storage` events a browser gives every other window. */
function settle(): void { for (let n = 0; queue.length; n++) { assert.ok(n < 40, 'the windows answer each other for ever'); const e = queue.shift()!; for (const w of wins) if (w !== e.from) { use(w); for (const fn of w.on.get('storage') ?? []) fn({ key: e.key, newValue: e.newValue }); } } }
async function open(session = new Map<string, string>()): Promise<Win> {
  const url = new URL('../src/app/guide/workspace-tabs.js', import.meta.url).href.replace(/\.js$/, import.meta.url.endsWith('.mjs') ? '.js' : '.ts');
  const w: Win = { mod: await import(`${url}?w=${++serial}`) as Mod, page: new FakePage(), session, on: new Map() };
  wins.push(w); use(w);
  const app = new FakeElement('DIV'); w.page.body.append(app);
  w.mod.mountWorkspaceTabs(app as unknown as HTMLElement); settle(); use(w);
  return w;
}
const inWin = (w: Win, run: () => void): void => { use(w); run(); settle(); use(w); };
const tabs = (w: Win): string[] => w.mod.wsNow()!.tabs.map(t => t.id);
const stored = (): WsState => readWs(JSON.parse(disk.get('ryuu-ws-tabs-v1')!));
const fresh = (): void => { disk.clear(); wins = []; queue = []; };
const undo = (w: Win): void => { const b = w.page.body.querySelectorAll('.toast-action')[0]; assert.ok(b, 'Undo is offered'); b!.click(); };
const chartKeys = (): Record<string, string> => Object.fromEntries([...disk].filter(([k]) => k.startsWith('ryuu-c2')));
const drawing = (p: number, alert: boolean): string => JSON.stringify({ version: 1, coins: { BTC: [{ id: `d${p}`, kind: 'level', points: [{ t: 1, p }], alert }] } });
/** The Desk with two charts, the second in a slot of its own, both with drawings and a bell. */
function seed(): void {
  disk.set('ryuu-ws-tabs-v1', JSON.stringify({ tabs: [{ id: 'terminal', kind: 'terminal' }, { id: 'c1', kind: 'chart', name: 'Scalp' }, { id: 'c2', kind: 'chart', own: true }], active: 'c2', grid: { layout: '2v', panes: ['c1', 'c2'] } }));
  disk.set('ryuu-c2:hlm-drawings-v1', drawing(100, true)); disk.set('ryuu-c2:hlm-app-v2', '{"timeframe":"1h"}'); disk.set('ryuu-c2:lmf.coin', 'ETH');
  disk.set('ryuu-c2@c2:hlm-drawings-v1', drawing(200, true)); disk.set('ryuu-c2@c2:hlm-app-v2', '{"timeframe":"1m"}'); disk.set('ryuu-c2@c2:hlm-odd', 'kept too');
}

test('Back to the default: the charts go, a copy stays, and Undo brings back tabs, layout, settings, drawings and bells exactly', async () => {
  fresh(); seed();
  const w = await open(), before = stored(), keys = chartKeys();
  inWin(w, () => w.mod.defaultWorkspace());
  assert.deepEqual(tabs(w), ['terminal']);
  assert.equal(disk.has('ryuu-c2@c2:hlm-drawings-v1'), false, 'its slot is cleared');
  assert.equal(JSON.parse(disk.get(KEPT_KEY)!)[0].why, 'default');
  inWin(w, () => undo(w));
  assert.deepEqual(stored(), before); assert.deepEqual(chartKeys(), keys);
});

test('opening a workspace keeps what was open, the shared chart\'s keys it writes over included; Undo and the menu both put it back', async () => {
  fresh(); seed();
  const w = await open(), before = stored(), keys = chartKeys();
  use(w);
  assert.equal(await w.mod.saveWorkspace('Swing'), 'saved');
  inWin(w, () => { disk.set('ryuu-c2:hlm-drawings-v1', drawing(777, true)); });
  const now = chartKeys();
  use(w); await w.mod.loadWorkspace('Swing'); settle(); use(w);
  const kept = w.mod.keptNow();
  assert.equal(kept.length, 1); assert.deepEqual([kept[0]!.why, kept[0]!.name], ['open', 'Swing']);
  inWin(w, () => assert.equal(w.mod.putBack(kept[0]!.id), true));
  assert.deepEqual(stored(), before);
  assert.deepEqual(chartKeys(), now); assert.notDeepEqual(now, keys);
  assert.equal(w.mod.keptNow().length, 1, 'and what was open then is a copy in its turn');
  assert.equal(w.mod.keptNow()[0]!.why, 'back');
});

test('a browser with no room: nothing is lost, Undo works for the visit', async () => {
  fresh(); seed();
  const w = await open(), before = stored(), keys = chartKeys();
  use(w);
  const ls = g.localStorage as Storage, set = ls.setItem;
  ls.setItem = (k, v) => { if (k === KEPT_KEY && v !== '[]') throw new Error('QuotaExceededError'); set(k, v); };
  w.mod.defaultWorkspace();
  assert.equal(disk.has(KEPT_KEY), false);
  assert.match(w.page.body.querySelectorAll('.toast')[0]!.all()[0]!.textContent, /until this page is closed/);
  undo(w); queue = [];
  assert.deepEqual(stored(), before); assert.deepEqual(chartKeys(), keys);
});

test('the account\'s smaller set put here keeps a copy of the charts it takes away, and no copy when nothing goes', async () => {
  fresh(); seed();
  const w = await open();
  inWin(w, () => w.mod.restoreWs(stored()));
  assert.equal(w.mod.keptNow().length, 0);
  const keys = chartKeys();
  inWin(w, () => w.mod.restoreWs({ tabs: [{ id: 'terminal', kind: 'terminal' }], active: 'terminal' }));
  assert.deepEqual(tabs(w), ['terminal']);
  assert.equal(w.mod.keptNow()[0]!.why, 'account');
  inWin(w, () => { w.mod.putBack(w.mod.keptNow()[0]!.id); });
  assert.deepEqual(chartKeys(), keys);
});

test('two windows open at once: each takes in the other\'s tabs, closings stay closed, neither moves the other\'s view', async () => {
  fresh(); seed();
  const a = await open(), b = await open();
  inWin(a, () => a.mod.openApp('whales')); inWin(b, () => b.mod.openApp('calendar'));
  assert.deepEqual(tabs(a), tabs(b)); assert.equal(tabs(a).length, 5); assert.deepEqual(stored().tabs.map(t => t.id), tabs(a));
  assert.notEqual(a.mod.wsNow()!.active, b.mod.wsNow()!.active, 'each on the tab it opened');
  const mine = b.mod.wsNow()!.active;
  // The window a closes a tab; b, which held it, then writes its own list.
  inWin(a, () => a.mod.restoreWs({ ...a.mod.wsNow()!, tabs: a.mod.wsNow()!.tabs.filter(t => t.id !== 'c1') }));
  assert.ok(!tabs(b).includes('c1')); assert.equal(b.mod.wsNow()!.active, mine);
  inWin(b, () => b.mod.openApp('etf'));
  assert.ok(!stored().tabs.some(t => t.id === 'c1'), 'it did not come back'); assert.deepEqual(tabs(a), tabs(b));
  // A reload of b opens on b's own tab, though a wrote last.
  inWin(a, () => a.mod.showTerminal());
  const view = b.mod.wsNow()!.active, again = await open(b.session);
  assert.equal(again.mod.wsNow()!.active, view);
});

test('two windows: saved workspaces are merged, and one deleted in a window stays deleted', async () => {
  fresh(); seed();
  const a = await open(), b = await open();
  use(a); await a.mod.saveWorkspace('One'); settle();
  use(b); await b.mod.saveWorkspace('Two'); settle();
  use(a); assert.deepEqual(a.mod.namedNow().map(n => n.name).sort(), ['One', 'Two']);
  inWin(a, () => a.mod.deleteWorkspace('One'));
  use(b); await b.mod.saveWorkspace('Three'); settle();
  assert.deepEqual(b.mod.namedNow().map(n => n.name).sort(), ['Three', 'Two']);
  // The account's list: a deletion made elsewhere is taken, one saved here since the last time they were the same is kept.
  const since = Date.now() - 60_000;
  inWin(b, () => b.mod.restoreNamed([], since));
  assert.equal(b.mod.namedNow().length, 2);
  inWin(b, () => b.mod.restoreNamed([], Date.now() + 1));
  assert.equal(b.mod.namedNow().length, 0);
  uninstall();
});

test('a slot put back by a workspace keeps its settings as its chart opens; the shared chart is still cleared once', async () => {
  class FakeStorage { map = new Map<string, string>(); get length() { return this.map.size; } key(i: number) { return [...this.map.keys()][i] ?? null; } getItem(k: string) { return this.map.get(k) ?? null; } setItem(k: string, v: string) { this.map.set(k, v); } removeItem(k: string) { this.map.delete(k); } }
  const was = Object.fromEntries(['window', 'document', 'location', 'Storage'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const put = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
  const url = new URL('../src/app/ryuu-extras.js', import.meta.url).href;
  const load = async (search: string, n: number): Promise<{ ls: FakeStorage; seen: string | null; whole: string | null; cleaned: boolean }> => {
    class S extends FakeStorage {}
    const ls = new S(), loc = { search, href: `http://localhost/${search}`, origin: 'http://localhost', pathname: '/' };
    ls.map.set('ryuu-c2@c9:hlm-app-v2', 'slot'); ls.map.set('ryuu-c2:hlm-app-v2', 'shared'); ls.map.set('hlm-app-v2', 'desk');
    put('Storage', S); put('location', loc); put('window', { localStorage: ls, location: loc, parent: null, self: null, top: null });
    put('document', { documentElement: { dataset: {}, classList: { add() {}, toggle() {} } } });
    const m = await import(`${url}?s=${n}`) as typeof import('../src/app/ryuu-extras.ts');
    m.isolateSecondChart();
    const seen = ls.getItem('hlm-app-v2');
    m.applyStartingLook();
    let cleaned = false;
    m.cleanSecondChart({ set: () => { cleaned = true; } } as unknown as Parameters<typeof m.cleanSecondChart>[0], {} as Parameters<typeof m.cleanSecondChart>[1]);
    return { ls, seen, whole: m.wholeStorage().getItem('hlm-app-v2'), cleaned };
  };
  try {
    const slot = await load('?chart=2&slot=c9', 1);
    assert.equal(slot.seen, 'slot', 'the settings the workspace put there'); assert.equal(slot.cleaned, false, 'nor its panes switched off as a new chart\'s'); assert.equal((await load('?chart=2&slot=new', 3)).cleaned, true, 'a new chart still starts clean'); assert.equal(slot.whole, 'desk', 'the backup reads the real keys');
    assert.equal((await load('?chart=2', 2)).seen, null, 'the shared one, from before 2026-12-15, starts afresh as it did');
  } finally { for (const [k, d] of Object.entries(was)) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; }
});
