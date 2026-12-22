// A chat name cannot be made to look like the desk or Ryuu Capital; ordinary names in any language stay as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fn } from './ryuu-kit.mjs';
const C = await fn('_lib/chat.js');

test('names that read as the desk or as Ryuu get a neutral name', async () => {
  for (const n of ['Desk', 'The Desk', 'Head Desk', 'D\u0435sk', 'De\u0455k', '\u13a0esk', 'D\ua4f0sk', 'De\u0282k', '\u1d05\u1d07\ua731\u1d0b', 'D3sk', 'De5k', 'D e s k', 'D.e.s.k', 'Adm1n', 'Adrnin', 'Admin', 'Site Admin', '\u0410dmin', 'Supp0rt', 'Suppo\u027ct', 'Official',
    'Moderator', 'M0derat0r', 'Owner', '0wner', 'Ryuu', 'RYUU Capital', 'Ry\u057d\u057d', 'Ryvv', 'R\u028fuu', '\u0280\u028f\u1d1c\u1d1c', '\u042fyuu', 'Ryu\u03c5', 'R.y.u.u', 'Rуuu', '\uff32\uff39\uff35\uff35', '\ud835\udc11\ud835\udc18\ud835\udc14\ud835\udc14'])
    assert.match(await C.displayName(n, 'someone'), /^Member [0-9a-f]{4}$/, n);
});
test('ordinary names are kept', async () => {
  for (const n of ['Olda', 'José', 'Zoë', 'Łukasz', 'Søren', 'Nguyễn Văn An', 'Müller', 'Иван', 'Дмитрий Петров', 'Γιώργος', '田中 太郎', '김민준', 'محمد', 'Trader_99', 'btc.max', 'Modesto', 'Desktop Dan', 'Owen', 'Ryu', 'Şükrü', 'Ian O', 'K1ng', 'Sam 5'])
    assert.equal(await C.displayName(n, 'someone'), n.normalize('NFC'), n);
});

test('chat names: every alphabet in everyday use keeps its names, and a name somebody has already stays theirs', async () => {
  const C = await fn('_lib/chat.js');
  for (const n of ['សខ', 'නමල', 'ကမလ', 'ಅನಲ', 'അനൽ', 'አበበ', 'สมชาย', 'Kɔfi', 'Ɗan', 'Lê Đức', 'Łukasz', 'Şükrü', 'Işıl', '小林', 'บอยtrader']) assert.equal(await C.displayName(n, 'user:1'), n);
  for (const n of ['offıcıal', 'Dɛsk', 'Suppørt', 'ʀyuu Capital', 'Ꭱyuu Capital', 'Ryvv Capital', 'Rуսս Capital']) assert.match(await C.displayName(n, 'user:1', n), /^Member /, n);
  assert.match(await C.displayName('Chart Desk', 'user:1'), /^Member /); assert.match(await C.displayName('Chart Desk', 'user:1', 'Bob'), /^Member /);
  assert.equal(await C.displayName('Chart Desk', 'user:1', 'Chart Desk'), 'Chart Desk'); assert.equal(await C.displayName('Chart Desk', 'user:1', `Chart Desk ${await C.tagOf('user:1')}`), 'Chart Desk');
});
