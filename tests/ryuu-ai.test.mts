import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readEvents, trimTurns, type Turn } from '../src/app/guide/ai.ts';

test('astraeus: server-sent events are read across chunk boundaries', () => {
  const a = readEvents('event: text\ndata: {"t":"Hel"}\n\nevent: text\ndata: {"t":"lo"}\n\nevent: do');
  assert.deepEqual(a.events, [{ event: 'text', data: { t: 'Hel' } }, { event: 'text', data: { t: 'lo' } }]);
  const b = readEvents(a.rest + 'ne\ndata: {"left":29}\n\n');
  assert.deepEqual(b.events, [{ event: 'done', data: { left: 29 } }]);
  assert.equal(b.rest, '');
  assert.deepEqual(readEvents('event: text\ndata: {broken\n\n').events, []);
});

test('astraeus: the conversation sent is the last ten turns, starting with a question', () => {
  const turns: Turn[] = Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  const out = trimTurns(turns);
  assert.equal(out[0].role, 'user');
  assert.equal(out[out.length - 1].content, 'm12');
  assert.ok(out.length <= 10);
  assert.deepEqual(trimTurns([{ role: 'assistant', content: 'hi' }, { role: 'user', content: ' ' }, { role: 'user', content: 'q' }]), [{ role: 'user', content: 'q' }]);
});
