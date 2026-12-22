// Ryuu Capital (Epic 4, 2026-12-15): Member Desk Chat, our own members' group chat in the member area (/chat) and the terminal (Chat tab).
// First version: Cloudflare D1 plus polling (no Durable Objects yet, owner's choice): a message reaches other members on their next poll,
// a few seconds later. Text only (chart images wait for R2). Everything here is plain text: nothing a member writes is ever HTML.
//   chat_msg     every message (deleted ones are kept as gone = 1, so a quoted reply still says "deleted")
//   chat_people  everyone who has opened the chat: their shown name, role (member | desk), mute end, ban, last seen (online count)
//   chat_conf    the owner's settings: per channel mode (open | readonly | locked) and slow mode, and the blocked word list
// Who may use it: the Office switch flag_chat (everyone | members: all members; owner: the owner only, for testing; off: nobody).
// Visitors never get messages (they see a locked preview in the terminal). A product-review session sees the channels and a note, never
// what members write, their names or how many are online (2026-12-22), and cannot post.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS chat_msg (id INTEGER PRIMARY KEY AUTOINCREMENT, ch TEXT NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL,
    role TEXT NOT NULL, body TEXT NOT NULL, reply INTEGER, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, pin INTEGER NOT NULL DEFAULT 0)`,
  'CREATE INDEX IF NOT EXISTS chat_msg_ch ON chat_msg (ch, id)',
  'CREATE INDEX IF NOT EXISTS chat_msg_who ON chat_msg (who, at)',
  `CREATE TABLE IF NOT EXISTS chat_people (who TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
    muted INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0)`,
  'CREATE TABLE IF NOT EXISTS chat_conf (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  // 2026-12-21: the newest message of a channel without reading the channel.
  'CREATE INDEX IF NOT EXISTS chat_msg_live ON chat_msg (ch, gone, id)',
];
// Columns added since (each fails harmlessly once it is there). look: a name reduced to what it looks like, so two people cannot share one.
// ment: who a message mentions, as ,id,id, (empty column: a message from before, matched by name).
const MIGRATE = ['ALTER TABLE chat_people ADD COLUMN look TEXT', 'ALTER TABLE chat_msg ADD COLUMN ment TEXT', 'CREATE INDEX IF NOT EXISTS chat_people_look ON chat_people (look)'];

/** The desk channels, in order. Announcements is for the owner and the desk only. */
export const CHANNELS = [
  { id: 'announcements', title: 'Announcements', about: 'Desk briefings and updates from Ryuu Capital.', mode: 'readonly' },
  { id: 'general-desk', title: 'General desk', about: 'Market structure talk for all members.', mode: 'open' },
  { id: 'btc-orderflow', title: 'BTC order flow', about: 'Bitcoin order book, tape and liquidation levels.', mode: 'open' },
  { id: 'altcoin-flow', title: 'Altcoin flow', about: 'Order flow on everything that is not Bitcoin.', mode: 'open' },
  { id: 'chart-markups', title: 'Chart markups', about: 'Educational chart reviews.', mode: 'open' },
];
export const NOTICE = 'Educational market-structure discussion only · Not financial advice · No promotional links.';
export const MAX_LEN = 1000;
export const SEEN_MS = 300_000;             // 'last seen' is written at most this often
export const ONLINE_MS = SEEN_MS + 90_000;  // seen within this long: counted online
export const BURST = { n: 5, ms: 15_000 };  // at most 5 messages in 15 s each (owner and desk exempt)
const MODES = new Set(['open', 'readonly', 'locked']);

/** Whether an Office switch value lets this person in. who: 'visitor' | 'member' | 'owner'. */
export function allowed(value, who) {
  if (value === 'off') return false;
  if (value === 'owner') return who === 'owner';
  return who !== 'visitor';
}

/** A message as plain text: no control characters (new lines kept, at most two in a row), trimmed, at most MAX_LEN characters. */
export function cleanText(raw) {
  let s = String(raw ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
  s = s.replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g, '');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return [...s].slice(0, MAX_LEN).join('');
}

/** The owner's blocked words: one per line (or comma separated), lower case, at most 200 of up to 40 characters. */
export function parseWords(text) {
  return [...new Set(String(text ?? '').split(/[\n,]/).map((w) => w.trim().toLowerCase()).filter((w) => w && w.length <= 40))].slice(0, 200);
}

/** The first blocked word in a message ('' when none). A word matches on its own, not inside a longer word, any case. */
export function blockedWord(text, words) {
  const s = ` ${String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  for (const w of words) {
    const plain = w.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (plain && s.includes(` ${plain} `)) return w;
  }
  return '';
}

/** A shown name: the member's own (letters, digits, spaces, . _ -; 2 to 24 characters), else "Member" and a short tag from their id. had: the
 *  name they are shown under already: one with a word like "support" in it, taken before 2026-12-22, stays theirs. */
export async function displayName(chosen, who, had = '') {
  const own = String(chosen ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  const theirs = !!own && (had === own || had === `${own} ${await tagOf(who)}`);
  if (own.length >= 2 && readable(own) && !likeStaff(own, theirs)) return own;
  return `Member ${await tagOf(who)}`;
}
// 2026-12-22: names are written in the alphabets people write in today. A word that mixes alphabets with letters drawn alike, or uses rare
// letters drawn like everyday ones, is only good for looking like somebody else.
const scripts = (l) => l.map((x) => new RegExp(`\\p{Script=${x}}`, 'u'));
const DRAWN_ALIKE = scripts(['Latin', 'Cyrillic', 'Greek', 'Armenian', 'Georgian', 'Ethiopic', 'Myanmar', 'Kannada', 'Malayalam', 'Oriya', 'Lao']);
const IN_USE = [...DRAWN_ALIKE, ...scripts(['Han', 'Hiragana', 'Katakana', 'Hangul', 'Bopomofo', 'Arabic', 'Hebrew', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Tamil', 'Telugu',
  'Sinhala', 'Thai', 'Khmer', 'Tibetan', 'Mongolian', 'Thaana']), /[ー々]/u];
const LATIN = /[A-Za-zßæøđłıŋþðœħəɛɔɓɗƙɖŧƴÆØĐŁŊÞÐŒĦƏẞƐƆƁƊƘƉŦƳ]/;   // beside a-z with accents: German, Nordic, Polish, Turkish, Azeri, West African
const readable = (name) => name.split(/[^\p{L}\p{N}]+/u).every((word) => {
  const letters = [...word.normalize('NFKD')].filter((ch) => /\p{L}/u.test(ch));
  return letters.every((ch) => IN_USE.some((s) => s.test(ch)) && (!DRAWN_ALIKE[0].test(ch) || LATIN.test(ch))) && DRAWN_ALIKE.filter((s) => letters.some((ch) => s.test(ch))).length < 2;
});
const STAFF = ['owner', 'admin', 'administrator', 'desk', 'moderator', 'support', 'official'];
const SOUND = { 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', ı: 'i', ø: 'o', ɔ: 'o', œ: 'oe', æ: 'ae', ə: 'e', ɛ: 'e', đ: 'd', ð: 'd', ɗ: 'd', ɖ: 'd', ł: 'l', ƙ: 'k', ɓ: 'b', ŧ: 't', ŋ: 'n', þ: 'p', ħ: 'h', ƴ: 'y', ß: 'b' };
/** A name with digits, special letters and letter pairs read as the plain letters they stand for. */
const readAs = (name) => lookOf([...String(name).normalize('NFKD').toLowerCase()].map((ch) => SOUND[ch] ?? ch).join('')).replace(/rn/g, 'm').replace(/v/g, 'u');
/** Whether a name reads as the desk's or as Ryuu's: a staff word on its own anywhere in it (unless the name is theirs already), or the whole
 *  name once the gaps are closed. */
function likeStaff(name, theirs) {
  const staff = STAFF.map(readAs), whole = readAs(name), words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(readAs);
  return whole.includes(readAs('ryuu')) || staff.includes(whole) || staff.includes(words[0]) || !theirs && words.some((w) => staff.includes(w));
}
/** A short tag from an id, for a name that is missing or already taken. */
export async function tagOf(who) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ryuu-chat:${who}`));
  return [...new Uint8Array(d)].slice(0, 2).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const ALIKE = Object.fromEntries([...'аaеeоoрpсcуyхxіiѕsкkмmтtнhвbјjαaοoρpυuνvιiκkτtεeγy'].reduce((a, ch, i, l) => (i % 2 ? a : [...a, [ch, l[i + 1]]]), []));
const plainLetters = (name) => [...String(name).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()].map((ch) => ALIKE[ch] ?? ch).join('');
/** What a name looks like: letters from other alphabets, accents, spacing and 0/o, 1/l/i made the same. */
export const lookOf = (name) => plainLetters(name).replace(/[^\p{L}\p{N}]/gu, '').replace(/0/g, 'o').replace(/[1i]/g, 'l');

/** The people a message mentions, as ,id,id, : at each @, the longest name that fits. people: [{ who, name }]. */
export function mentionsOf(body, people) {
  const s = String(body).toLowerCase(), hit = new Set();
  for (let i = s.indexOf('@'); i >= 0; i = s.indexOf('@', i + 1)) {
    let best = null;
    for (const p of people) {
      const n = p.name.toLowerCase();
      if (s.startsWith(n, i + 1) && !/[\p{L}\p{N}]/u.test(s[i + 1 + n.length] ?? '') && (!best || n.length > best.n)) best = { n: n.length, who: p.who };
    }
    if (best) hit.add(best.who);
  }
  return hit.size ? `,${[...hit].join(',')},` : ',';
}

/** Channel settings, the defaults filled in. stored: { [id]: { mode, slow } }. */
export function channelConf(stored) {
  return CHANNELS.map((c) => {
    const s = stored?.[c.id] ?? {};
    return { id: c.id, title: c.title, about: c.about, mode: MODES.has(s.mode) ? s.mode : c.mode, slow: Math.max(0, Math.min(600, Math.round(+s.slow || 0))) };
  });
}

/** Whether a role may post in a channel: open: anyone not muted; readonly: the owner and the desk; locked: the owner only. */
export function mayPost(mode, role) {
  if (role === 'owner') return true;
  if (mode === 'locked') return false;
  if (mode === 'readonly') return role === 'desk';
  return role === 'desk' || role === 'member';
}

/** The English for each refusal; the terminal shows its own translation of the code. */
export const PROBLEMS = {
  banned: () => 'You can no longer post in the desk chat.',
  review: () => 'Review access is read-only.',
  locked: () => 'This channel is locked.',
  readonly: () => 'Only the desk posts in this channel.',
  muted: (p) => `You are muted until ${new Date(p.muted).toISOString().slice(11, 16)} UTC.`,
  empty: () => 'Write a message first.',
  blocked: () => 'That message has a word the desk does not allow. Please rephrase it.',
  burst: () => 'Slow down: a few seconds between messages.',
  slow: (p) => `Slow mode: one message every ${p.slow} s in this channel.`,
};

/** Why a post is refused, as a PROBLEMS code ('' when it may go): the checks that need no database. */
export function postProblem({ body, mode, role, muted, banned, now, words, recent, lastHere, slow }) {
  if (banned) return 'banned';
  if (role === 'review') return 'review';
  if (!mayPost(mode, role)) return mode === 'locked' ? 'locked' : 'readonly';
  if (muted > now) return 'muted';
  if (!body) return 'empty';
  if (role !== 'owner' && role !== 'desk') {
    if (blockedWord(body, words)) return 'blocked';
    if (recent >= BURST.n) return 'burst';
    if (slow && lastHere && now - lastHere < slow * 1000) return 'slow';
  }
  return '';
}

/** A message for the page. Members never see who wrote it beyond the shown name (no Stripe or account id). */
export function shape(r, me, replies) {
  const q = r.reply ? replies.get(r.reply) : null;
  return {
    id: r.id, ch: r.ch, name: r.name, role: r.role, at: r.at, pin: !!r.pin, mine: r.who === me.who,
    body: r.gone ? '' : r.body, gone: !!r.gone,
    reply: q ? { id: q.id, name: q.name, body: q.gone ? '' : q.body.slice(0, 140), gone: !!q.gone } : null,
    ...(me.role === 'owner' ? { who: r.who } : {}),
  };
}

let made = null;
/** The chat tables, made once per worker. */
export async function chatDb(d) {
  made ??= d.batch(SCHEMA.map((s) => d.prepare(s))).then(async () => { for (const s of MIGRATE) await d.prepare(s).run().catch(() => null); }).catch((e) => { made = null; throw e; });
  await made;
  return d;
}

export async function readConf(d) {
  const rows = (await d.prepare('SELECT k, v FROM chat_conf').all()).results ?? [];
  const get = (k) => rows.find((r) => r.k === k)?.v ?? '';
  let channels = {};
  try { channels = JSON.parse(get('channels') || '{}'); } catch { /* defaults */ }
  return { channels: channelConf(channels), words: parseWords(get('words')) };
}

// ---- notifications (2026-12-17, flag_chatnotify) ----
/** A reader's last-read message per channel, sent as `read=ch:id,ch:id` (unknown channels and bad numbers dropped). */
export function parseRead(raw) {
  const out = {};
  for (const part of String(raw ?? '').split(',').slice(0, CHANNELS.length * 2)) {
    const [ch, id] = part.split(':'), n = Math.floor(Number(id));
    if (CHANNELS.some((c) => c.id === ch) && Number.isFinite(n) && n >= 0) out[ch] = n;
  }
  return out;
}

/** Mentions and replies as one list for pop-ups: newest last, one entry per message (a reply that also mentions counts as a reply). */
export function mergeAlerts(mentions, replies, max = 5) {
  const byId = new Map();
  for (const r of mentions) byId.set(r.id, { id: r.id, ch: r.ch, name: r.name, body: String(r.body).slice(0, 140), kind: 'mention' });
  for (const r of replies) byId.set(r.id, { id: r.id, ch: r.ch, name: r.name, body: String(r.body).slice(0, 140), kind: 'reply' });
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-max);
}
