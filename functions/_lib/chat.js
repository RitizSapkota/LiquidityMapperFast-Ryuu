// Ryuu Capital (Epic 4, 2026-12-15): Member Desk Chat, our own members' group chat in the member area (/chat) and the terminal (Chat tab).
// First version: Cloudflare D1 plus polling (no Durable Objects yet, owner's choice): a message reaches other members on their next poll,
// a few seconds later. Text only (chart images wait for R2). Everything here is plain text: nothing a member writes is ever HTML.
//   chat_msg     every message (deleted ones are kept as gone = 1, so a quoted reply still says "deleted")
//   chat_people  everyone who has opened the chat: their shown name, role (member | desk), mute end, ban, last seen (online count)
//   chat_conf    the owner's settings: per channel mode (open | readonly | locked) and slow mode, and the blocked word list
// Who may use it: the Office switch flag_chat (everyone | members: all members; owner: the owner only, for testing; off: nobody).
// Visitors never get messages (they see a locked preview in the terminal). A product-review session reads but cannot post.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS chat_msg (id INTEGER PRIMARY KEY AUTOINCREMENT, ch TEXT NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL,
    role TEXT NOT NULL, body TEXT NOT NULL, reply INTEGER, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, pin INTEGER NOT NULL DEFAULT 0)`,
  'CREATE INDEX IF NOT EXISTS chat_msg_ch ON chat_msg (ch, id)',
  'CREATE INDEX IF NOT EXISTS chat_msg_who ON chat_msg (who, at)',
  `CREATE TABLE IF NOT EXISTS chat_people (who TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
    muted INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0)`,
  'CREATE TABLE IF NOT EXISTS chat_conf (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
];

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
export const ONLINE_MS = 90_000;            // seen within this long: counted online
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

/** A shown name: the member's own (letters, digits, spaces, . _ -; 2 to 24 characters), else "Member" and a short tag from their id. */
export async function displayName(chosen, who) {
  const own = String(chosen ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (own.length >= 2 && !/^(ryuu|owner|admin|desk|moderator)\b/i.test(own)) return own;
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ryuu-chat:${who}`));
  return `Member ${[...new Uint8Array(d)].slice(0, 2).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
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
  made ??= d.batch(SCHEMA.map((s) => d.prepare(s))).catch((e) => { made = null; throw e; });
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
