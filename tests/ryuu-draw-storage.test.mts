import test from 'node:test';
import assert from 'node:assert/strict';

/** Ryuu (2026-12-21, Tester): the same Chart tab open in two windows: one's drawings must reach the other, or its next save writes over them. */
test('a Chart tab hears another window save its drawings, under the key they are really kept in', async () => {
  const heard: ((e: { key: string | null }) => void)[] = [];
  Object.assign(globalThis, { location: { search: '?chart=2&slot=abc' }, window: { addEventListener: (_: string, fn: (e: { key: string | null }) => void) => { heard.push(fn); } } });
  // By the built file's name, and only now: the page's address is read as the module loads.
  const built = '../src/app/draw/storage.js', { browserStore, DRAW_KEY } = await import(built) as typeof import('../src/app/draw/storage.ts');
  let n = 0; browserStore(null).onOtherTab(() => { n++; });
  for (const key of [DRAW_KEY, `ryuu-c2:${DRAW_KEY}`, `ryuu-c2@other:${DRAW_KEY}`]) heard[0]!({ key });
  assert.equal(n, 0, 'the Desk\'s and other tabs\' drawings are not its own');
  heard[0]!({ key: `ryuu-c2@abc:${DRAW_KEY}` });
  assert.equal(n, 1);
});
