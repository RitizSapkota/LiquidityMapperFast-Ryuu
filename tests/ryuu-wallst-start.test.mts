import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { Store, flippedTheme, initialState, themeChange } from '../src/app/store.ts';
import { THEME_CHOICE_KEY, laterTheme, readThemeChoice, saveThemeChoice } from '../src/app/theme-choice.ts';
import { PALETTES, paletteOf } from '../src/app/theme.ts';
import { newTheme, registerCustomThemes } from '../src/app/custom-themes.ts';
import { BACKUP_FORMAT, backupFile, queueRestore, takeRestore } from '../src/app/backup.ts';

/** Ryuu (2026-12-22, owner): Wall St is everyone's start, once; after that each person's own next choice is remembered. */

class Memory {
  map: Map<string, string>;
  constructor(items: Record<string, string> = {}) { this.map = new Map(Object.entries(items)); }
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}
const g = globalThis as { window?: unknown }, real = g.window;
afterEach(() => { if (real === undefined) delete g.window; else g.window = real; registerCustomThemes([]); });
const tick = () => new Promise(r => setTimeout(r, 0));
/** The page opens in this browser: its state, and the key main.ts writes at once. */
function visit(ls: Memory, phone = false): Store {
  g.window = { innerWidth: phone ? 390 : 1600, localStorage: ls };
  const store = new Store(initialState(phone, phone));
  if (!store.state.themeAt) saveThemeChoice(store.state);
  return store;
}
const OLD = { theme: 'crimson', themePicked: true, themeSlots: { light: 'latte', dark: 'crimson' }, defaultsRev: 11, timeframe: '15m', chartType: 'line', keepAwake: true, candleColors: { up: { body: '#00ffaa' }, down: { body: '#ff0066' } } };
const before = () => new Memory({ 'hlm-app-v2': JSON.stringify(OLD), 'hlm-themes-v1': '[{"mine":1}]', 'hlm-drawings-v1': 'd' });

test('the first visit after the update opens in Wall St, on a desktop and a phone; the light key still brings a light theme', () => {
  for (const phone of [false, true]) {
    const ls = before(), s = visit(ls, phone).state;
    assert.equal(s.theme, 'desk'); assert.equal(s.themePicked, false);
    assert.deepEqual(s.themeSlots, { light: 'frost', dark: 'desk' });
    assert.equal(paletteOf(flippedTheme(s)).dark, false);
    assert.equal(readThemeChoice()!.themeAt, 0, 'the mark is saved');
  }
});

test('nothing else moves: settings, candle colours, drawings and self-made themes stay', () => {
  const ls = before(), s = visit(ls).state;
  assert.equal(s.keepAwake, true); assert.equal(s.timeframe, '15m'); assert.equal(s.chartType, 'line');
  assert.deepEqual(s.candleColors, OLD.candleColors);
  assert.equal(ls.getItem('hlm-themes-v1'), '[{"mine":1}]'); assert.equal(ls.getItem('hlm-drawings-v1'), 'd');
});

test('the next choice is remembered: a second visit never resets, nor does a page left open from before the update', async () => {
  const ls = before(), store = visit(ls);
  store.set(themeChange(store.state, 'obsidian', true)); await tick();
  assert.ok(readThemeChoice()!.themeAt > 1e12);
  assert.equal(visit(ls).state.theme, 'obsidian');
  ls.setItem('hlm-app-v2', JSON.stringify(OLD));   // the old page, or a chart copy from the account, writes the settings whole
  const again = visit(ls).state;
  assert.equal(again.theme, 'obsidian'); assert.equal(again.themePicked, true);
  // The light key is a choice too.
  const s2 = visit(ls); s2.set(themeChange(s2.state, flippedTheme(s2.state), true)); await tick();
  assert.equal(visit(ls).state.theme, 'frost');
});

test('a self-made theme can be chosen again after the reset', async () => {
  const made = newTheme('midnight', [], (n: string) => n, 1)!; registerCustomThemes([made]);
  const ls = new Memory({ 'hlm-app-v2': JSON.stringify({ ...OLD, theme: made.id }) }), store = visit(ls);
  assert.equal(store.state.theme, 'desk');
  store.set(themeChange(store.state, made.id, true)); await tick();
  assert.equal(visit(ls).state.theme, made.id);
});

test('other changes do not count as choosing a theme', async () => {
  const store = visit(before());
  store.set({ timeframe: '1h' }); store.set({ theme: 'desk', themeSlots: store.state.themeSlots }); await tick();
  assert.equal(store.state.themeAt, 0);
  store.set({ theme: 'desk', themePicked: true }); assert.ok(store.state.themeAt > 0, 'picking Wall St is a choice');
});

test('of two copies the later choice counts; one without the mark is never taken', () => {
  const now = 2_000;
  assert.equal(laterTheme({ theme: 'crimson' }, 0, now), null, 'from before the reset');
  assert.equal(laterTheme({ theme: 'desk', themeAt: 0 }, 0, now), null);
  assert.deepEqual(laterTheme({ theme: 'jade', themeAt: 1_500 }, 0, now), { theme: 'jade', themeAt: 1_500 });
  assert.equal(laterTheme({ theme: 'jade', themeAt: 1_500 }, 1_600, now), null);
  assert.deepEqual(laterTheme({ theme: 'jade', themeAt: 9_999 }, 0, now), { theme: 'jade', themeAt: now }, 'a clock that runs ahead');
  for (const odd of [null, undefined, {}, { theme: 5, themeAt: 1 }, { theme: 'x', themeAt: 'y' }, { theme: 'x', themeAt: NaN }]) assert.equal(laterTheme(odd, 0, now), null);
});

/** One opening of the terminal on a device, its account copy read by the real sync (guide/workspace-sync.ts). */
async function openWithAccount(ls: Memory, value: Record<string, unknown> | null): Promise<Store> {
  const store = visit(ls), all = globalThis as Record<string, unknown>;
  const kept = { document: all.document, localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), fetch: all.fetch };
  (g.window as Record<string, unknown>).setTimeout = () => 0; (g.window as Record<string, unknown>).clearTimeout = () => {};
  all.document = { documentElement: { dataset: {} }, querySelector: () => null, addEventListener: () => {} };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  all.fetch = async () => ({ ok: true, json: async () => ({ items: value ? [{ value }] : [] }) });
  try { const { syncWorkspace } = await import('../src/app/guide/workspace-sync.ts'); await syncWorkspace(store); await tick(); }
  finally { all.document = kept.document; all.fetch = kept.fetch; if (kept.localStorage) Object.defineProperty(globalThis, 'localStorage', kept.localStorage); else delete all.localStorage; }
  return store;
}

test('two devices, one updated later: the old account copy never brings its theme back, and a choice made after the reset survives', async () => {
  const candleColors = OLD.candleColors;
  // The first device after the update: the account still holds the old theme, newer than this browser's copy.
  const a = before(), first = await openWithAccount(a, { at: Date.now(), tabs: null, theme: 'crimson', candleColors });
  assert.equal(first.state.theme, 'desk'); assert.equal(first.state.themeAt, 0);
  first.set(themeChange(first.state, 'jade', true)); await tick();
  const chosen = first.state.themeAt;
  // The second device's first visit after the update: it takes the choice, not a second reset.
  const b = before(), second = await openWithAccount(b, { at: 1, tabs: null, theme: 'jade', themeAt: chosen, candleColors });
  assert.equal(second.state.theme, 'jade'); assert.equal(second.state.themeAt, chosen);
  assert.equal(visit(b).state.theme, 'jade', 'and keeps it');
  // The second device was still on the old version and wrote its copy whole, later: the first keeps its choice.
  assert.equal((await openWithAccount(a, { at: Date.now() + 5, tabs: null, theme: 'crimson', candleColors })).state.theme, 'jade');
  // A device that only opened tabs later has chosen no theme later.
  assert.equal((await openWithAccount(a, { at: Date.now() + 9, tabs: null, theme: 'desk', themeAt: 0, candleColors })).state.theme, 'jade');
});

test('a backup from before the reset leaves the theme as it is; one from after it brings its theme', () => {
  const choice = (theme: string, themeAt: number) => JSON.stringify({ theme, themePicked: true, themeSlots: { light: 'frost', dark: theme }, themeAt });
  const ls = new Memory({ [THEME_CHOICE_KEY]: choice('jade', 5) }), session = new Memory();
  assert.ok(queueRestore(session, backupFile({ 'hlm-app-v2': JSON.stringify(OLD) }, 1))); assert.ok(takeRestore(ls, session));
  assert.equal(visit(ls).state.theme, 'jade');
  assert.ok(queueRestore(session, backupFile({ 'hlm-app-v2': '{}', [THEME_CHOICE_KEY]: choice('midnight', 3) }, 1))); assert.ok(takeRestore(ls, session));
  const s = visit(ls).state; assert.equal(s.theme, 'midnight'); assert.ok(s.themeAt > 1e12, 'newer than the account\'s');
  assert.equal(BACKUP_FORMAT, 'ryuu-backup');
});

test('the first paint matches: Wall St\'s black before the reset, the saved surface after it', () => {
  const html = fs.readFileSync('src/app/index.html', 'utf8'), script = /<script>(\(function\(\)\{try\{var s=[\s\S]*?)<\/script>/.exec(html)![1]!;
  const paint = (items: Record<string, string>) => {
    const root = { bg: '', dataset: {} as Record<string, string>, style: { setProperty: (_: string, v: string) => { root.bg = v; } } };
    vm.runInNewContext(script, { localStorage: new Memory(items), document: { documentElement: root, querySelector: () => null } });
    return { bg: root.bg, theme: root.dataset.theme };
  };
  const old = { 'hlm-boot-surface': '{"bg":"#f7fafc","dark":false,"color":"#f7fafc"}' };
  assert.deepEqual(paint(old), { bg: PALETTES.desk!.bg, theme: 'dark' }); assert.deepEqual(paint({}), { bg: '#000000', theme: 'dark' });
  assert.deepEqual(paint({ ...old, [THEME_CHOICE_KEY]: '{}' }), { bg: '#f7fafc', theme: 'light' });
});

/** The website's theme code (site.js, up to its first live part) run in a page with one row of theme buttons. */
function site(ls: Memory) {
  const code = fs.readFileSync('site/assets/site.js', 'utf8').replace(/\r\n/g, '\n'), cut = code.indexOf('/* ---------- Live order-book map');
  const vars = new Map<string, string>(), buttons: { id: string; click: () => void }[] = [];
  const root = { dataset: {} as Record<string, string>, classList: { add() {} }, style: { setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) } };
  const win: Record<string, unknown> = { addEventListener() {}, dispatchEvent() {} }; win.top = win; win.self = win;
  const document = { documentElement: root, querySelectorAll: () => [], querySelector: (q: string) => q === '[data-theme-pills]' ? { append: (b: { dataset: { themeId: string }; click: () => void }) => buttons.push({ id: b.dataset.themeId, click: b.click }) } : null,
    createElement: () => { const b = { dataset: {} as Record<string, string>, style: {}, setAttribute() {}, click: () => {}, addEventListener: (_: string, f: () => void) => { b.click = f; } }; return b; } };
  vm.runInNewContext(`${code.slice(0, cut)}\nbuildSwatches(); applyTheme(initialTheme()); })();`, { window: win, document, localStorage: ls, location: { search: '' }, URLSearchParams, CustomEvent: class {}, setTimeout });
  return { bg: () => vars.get('--bg'), shape: () => root.dataset.shape, buttons };
}

test('the website: Wall St once, the next choice remembered, a theme of one\'s own kept and offered', () => {
  const ls = new Memory({ 'ryuu-site-theme': 'custom', 'ryuu-site-custom': '{"bg":"#123456","panel":"#234567"}' }), first = site(ls);
  assert.equal(first.bg(), '#000000'); assert.equal(first.shape(), undefined);
  assert.equal(ls.getItem('ryuu-site-custom'), '{"bg":"#123456","panel":"#234567"}');
  assert.deepEqual(first.buttons.map(b => b.id), ['desk', 'obsidian', 'jade', 'custom']);
  first.buttons[3]!.click(); assert.equal(first.bg(), '#123456');
  assert.equal(site(ls).bg(), '#123456', 'remembered');
  first.buttons[1]!.click(); const again = site(ls); assert.equal(again.bg(), '#07090e'); assert.equal(again.shape(), 'round');
  assert.equal(site(new Memory({ 'ryuu-site-theme': 'obsidian' })).bg(), '#000000'); assert.equal(site(new Memory()).bg(), '#000000');
});

test('the website\'s stylesheet starts in Wall St\'s own values, so nothing of another theme shows first', () => {
  const css = fs.readFileSync('site/assets/site.css', 'utf8'), js = fs.readFileSync('site/assets/site.js', 'utf8');
  const root = /:root \{([\s\S]*?)\n\}/.exec(css.replace(/\r\n/g, '\n'))![1]!, desk = /\n    desk: +(\{[\s\S]*?\}),\n/.exec(js.replace(/\r\n/g, '\n'))![1]!;
  const t = vm.runInNewContext(`(${desk})`) as Record<string, string>;
  const names = { bg: '--bg', panel: '--panel', panel2: '--panel-2', text: '--text', muted: '--muted', line: '--line', accent: '--accent', ui: '--ui', up: '--up', down: '--down', gold: '--gold', radius: '--radius', btnRadius: '--btn-radius', primary: '--primary-bg', primaryInk: '--primary-ink', glow: '--glow', fontDisplay: '--font-display' };
  for (const [k, v] of Object.entries(names)) assert.ok(root.includes(`${v}: ${t[k]};`), `${v}: ${t[k]}`);
  for (const f of fs.readdirSync('site').filter(f => f.endsWith('.html'))) assert.doesNotMatch(fs.readFileSync(`site/${f}`, 'utf8'), /#07090e|#0b0e15/i, f);
});
