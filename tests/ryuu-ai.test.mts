import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readEvents, trimTurns, type Turn } from '../src/app/guide/ai.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { microNow } from '../src/app/guide/micro.ts';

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

test('astraeus: the prompts ask only for readings the terminal still sends', () => {
  // The Pages Function is plain JavaScript outside the compiled tree: read as text (tests run from the repository's root).
  const server = fs.readFileSync('functions/api/ai.js', 'utf8'), gone = /vpin|fragility|kyle|market stress/i;
  assert.doesNotMatch(server, gone);
  assert.doesNotMatch(JSON.stringify(SECTIONS), gone, 'the guide it is given');
  for (const name of ['READ', 'COMMITTEE']) {
    const text = new RegExp(`const ${name} = ([\\s\\S]*?);\\r?\\n\\r?\\n`).exec(server)?.[1] ?? '';
    assert.ok(text.includes('the pressure at the best bid and ask over the last minute (OFI)'), name);
  }
  assert.deepEqual(Object.keys(microNow()).sort(), ['ofi', 'ofiState'], 'what goes with the chart as live.micro: a reading added or dropped here belongs in the prompts too');
});
