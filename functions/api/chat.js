// Ryuu Capital (Epic 4, 2026-12-15): /api/chat, the Member Desk Chat (see functions/_lib/chat.js for the rules and tables).
//   GET  ?heads=1[&since=id]              latest message id per channel, members online, channels with a mention of me since `since`
//   GET  ?ch=<id>[&after=id|&before=id][&from=id]   messages (50 at a time), the channel's pins, and deletions since `from`
//   GET  …&read=ch:id,…&alerts=id          (flag_chatnotify) unread counts per channel; mentions and replies to me after `alerts`
//   GET  ?people=1                        (owner) everyone who has used the chat, with mute, ban and role
//   POST { action: 'post', ch, body, reply? }      post a message (plain text)
//   POST { action: 'delete', id }                  the author, the desk or the owner
//   POST { action: 'pin', id, on }                 the desk or the owner
//   POST { action: 'mute', who|id, minutes }       (owner) 0 minutes lifts it
//   POST { action: 'ban', who|id, on }             (owner)
//   POST { action: 'role', who, role }             (owner) member | desk
//   POST { action: 'conf', channels?, words? }     (owner) per channel { mode, slow }; the blocked word list
import { readMember } from '../_lib/member.js';
import { audit, db, settings } from '../_lib/db.js';
import { BURST, CHANNELS, MAX_LEN, NOTICE, ONLINE_MS, allowed, chatDb, cleanText, displayName, mayPost, mergeAlerts, parseRead, parseWords, postProblem, PROBLEMS, readConf, SEEN_MS, shape, lookOf, mentionsOf, tagOf } from '../_lib/chat.js';

const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } });
const PAGE = 50;
const CH = new Set(CHANNELS.map((c) => c.id));
const int = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Who is asking, and whether the chat is open to them: { me } or { res } (the refusal). */
async function gate(request, env) {
  const [m, s] = await Promise.all([readMember(request, env), settings(env)]);
  const kind = !m.ok ? 'visitor' : m.owner ? 'owner' : 'member';
  if (!allowed(s.flag_chat, kind)) {
    return { res: kind === 'visitor' ? out({ error: 'The desk chat is for members. Sign in or join to take part.', code: 'visitor', locked: true }, 401)
      : out({ error: 'The desk chat is switched off for now.', code: 'off', off: true }, 403) };
  }
  const raw = await db(env).catch(() => null);
  if (!raw) return { res: out({ error: 'The chat is not set up yet: the database is not connected.' }, 503) };
  const d = await chatDb(raw);
  if (m.owner) return { d, me: { who: 'owner', name: 'Ryuu Capital', role: 'owner', muted: 0, banned: 0 } };
  if (m.review) return { d, me: { who: 'review', name: 'Reviewer', role: 'review', muted: 0, banned: 0 } };
  return { d, me: await person(d, m) };
}

/** A member's chat row (made on first use; the shown name refreshed hourly from their account's display name), marked seen now. */
async function person(d, m) {
  const now = Date.now();
  let p = await d.prepare('SELECT who, name, role, muted, banned, seen FROM chat_people WHERE who = ?').bind(m.who).first();
  if (!p || now - p.seen > 3_600_000) {
    let chosen = '';
    try {
      const u = m.user ? await d.prepare('SELECT display_name FROM users WHERE id = ?').bind(m.user).first()
        : await d.prepare('SELECT display_name FROM users WHERE customer = ? AND display_name IS NOT NULL LIMIT 1').bind(m.customer).first();
      chosen = u?.display_name ?? '';
    } catch { /* no accounts table yet */ }
    let name = await displayName(chosen, m.who, p?.name);
    // A name that is, or looks like, someone else's gets a short tag. Whoever had it first keeps it.
    if (await d.prepare('SELECT 1 x FROM chat_people WHERE who != ?1 AND (look = ?2 OR (look IS NULL AND lower(name) = lower(?3))) LIMIT 1').bind(m.who, lookOf(name), name).first()) name = `${name} ${await tagOf(m.who)}`;
    await d.prepare(`INSERT INTO chat_people (who, name, seen, look) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(who) DO UPDATE SET name = excluded.name, seen = excluded.seen, look = excluded.look`).bind(m.who, name, now, lookOf(name)).run();
    p = { who: m.who, name, role: p?.role ?? 'member', muted: p?.muted ?? 0, banned: p?.banned ?? 0, seen: now };
  } else if (now - p.seen > SEEN_MS) {
    await d.prepare('UPDATE chat_people SET seen = ? WHERE who = ?').bind(now, m.who).run();
  }
  return { who: p.who, name: p.name, role: p.role === 'desk' ? 'desk' : 'member', muted: p.muted, banned: p.banned };
}

const meOut = (me, now = Date.now()) => ({ name: me.name, role: me.role, muted: me.muted > now ? me.muted : 0, banned: !!me.banned });

// A mention is of a person, not of a name two people could share; messages from before 2026-12-21 are matched by name.
const MENTIONED = '(instr(ment, ?) > 0 OR (ment IS NULL AND instr(lower(body), lower(?)) > 0))';

async function heads(d, me, since) {
  const [on, ...h] = await d.batch([
    d.prepare('SELECT COUNT(*) n FROM chat_people WHERE seen > ? AND banned = 0').bind(Date.now() - ONLINE_MS),
    // One look-up per channel: the message count makes no difference (2026-12-21).
    ...CHANNELS.map((c) => d.prepare('SELECT id FROM chat_msg WHERE ch = ? AND gone = 0 ORDER BY id DESC LIMIT 1').bind(c.id)),
  ]);
  const last = Object.fromEntries(CHANNELS.flatMap((c, i) => (h[i].results?.[0] ? [[c.id, h[i].results[0].id]] : [])));
  let mentions = [];
  if (since && me.role !== 'review') {
    const r = await d.prepare(`SELECT DISTINCT ch FROM chat_msg WHERE id > ? AND gone = 0 AND who != ? AND ${MENTIONED} LIMIT 10`)
      .bind(since, me.who, `,${me.who},`, `@${me.name}`).all();
    mentions = (r.results ?? []).map((x) => x.ch);
  }
  // The owner counts as online while they have the chat open, like anyone; a review session is not counted.
  return { heads: last, online: on.results?.[0]?.n ?? 0, mentions };
}

/**
 * Notifications (Office switch flag_chatnotify): unread counts per channel since the reader's own last-read ids (others' messages only,
 * at most 99 shown), and the messages since `after` that mention the reader or reply to one of theirs, for pop-ups and browser alerts.
 */
async function notify(d, me, readRaw, after) {
  const read = parseRead(readRaw), args = [me.who], parts = [];
  for (const c of CHANNELS) { parts.push('(ch = ? AND id > ?)'); args.push(c.id, read[c.id] ?? 0); }
  const r = await d.prepare(`SELECT ch, COUNT(*) n FROM chat_msg WHERE gone = 0 AND who != ? AND (${parts.join(' OR ')}) GROUP BY ch`).bind(...args).all();
  const counts = Object.fromEntries((r.results ?? []).map((x) => [x.ch, Math.min(x.n, 99)]));
  if (!after || me.role === 'review') return { counts, alerts: [] };
  const [m, rp] = await d.batch([
    d.prepare(`SELECT id, ch, name, body FROM chat_msg WHERE id > ? AND gone = 0 AND who != ? AND ${MENTIONED} ORDER BY id DESC LIMIT 5`).bind(after, me.who, `,${me.who},`, `@${me.name}`),
    d.prepare('SELECT m.id, m.ch, m.name, m.body FROM chat_msg m JOIN chat_msg p ON p.id = m.reply WHERE m.id > ? AND m.gone = 0 AND p.who = ? AND m.who != ? ORDER BY m.id DESC LIMIT 5').bind(after, me.who, me.who),
  ]);
  return { counts, alerts: mergeAlerts(m.results ?? [], rp.results ?? []) };
}

async function replies(d, rows) {
  const ids = [...new Set(rows.map((r) => r.reply).filter(Boolean))];
  if (!ids.length) return new Map();
  const r = await d.prepare(`SELECT id, name, body, gone FROM chat_msg WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  return new Map((r.results ?? []).map((x) => [x.id, x]));
}

export async function onRequestGet({ request, env }) {
  const g = await gate(request, env);
  if (g.res) return g.res;
  const { d, me } = g, url = new URL(request.url), q = (k) => url.searchParams.get(k);
  const conf = await readConf(d);
  if (q('people')) {
    if (me.role !== 'owner') return out({ error: 'The owner only.' }, 403);
    const r = await d.prepare('SELECT who, name, role, muted, banned, seen, (SELECT COUNT(*) FROM chat_msg m WHERE m.who = p.who) posts FROM chat_people p ORDER BY seen DESC LIMIT 300').all();
    return out({ people: r.results ?? [], channels: conf.channels, words: conf.words.join('\n') });
  }
  const base = { me: meOut(me), channels: conf.channels.map((c) => ({ ...c, canPost: mayPost(c.mode, me.role) && !me.banned })), notice: NOTICE, max: MAX_LEN };
  if (me.role === 'review') {
    const ch = q('ch') || 'general-desk', shown = { ...base, heads: {}, online: 0, mentions: [], notify: false };
    if (q('heads')) return out(shown);
    if (!CH.has(ch)) return out({ error: 'No such channel.' }, 404);
    const note = { id: 1, ch, name: 'Ryuu Capital', role: 'owner', at: Date.now(), pin: false, mine: false, body: 'Members\' messages are private, so a review session does not show them.', gone: false, reply: null };
    return out({ ...shown, ch, messages: int(q('after')) || int(q('before')) ? [] : [note], more: false, pins: [], removed: [] });
  }
  const h = await heads(d, me, int(q('since')));
  const on = allowed((await settings(env)).flag_chatnotify, me.role === 'owner' ? 'owner' : 'member');
  Object.assign(h, { notify: on }, on ? await notify(d, me, q('read'), int(q('alerts'))) : {});
  if (q('heads')) return out({ ...base, ...h });
  const ch = q('ch') || 'general-desk';
  if (!CH.has(ch)) return out({ error: 'No such channel.' }, 404);
  const after = int(q('after')), before = int(q('before')), from = int(q('from'));
  let rows;
  if (after) rows = (await d.prepare('SELECT * FROM chat_msg WHERE ch = ? AND id > ? AND gone = 0 ORDER BY id LIMIT 100').bind(ch, after).all()).results ?? [];
  else {
    const sql = before ? 'SELECT * FROM chat_msg WHERE ch = ? AND id < ? AND gone = 0 ORDER BY id DESC LIMIT ?' : 'SELECT * FROM chat_msg WHERE ch = ? AND gone = 0 ORDER BY id DESC LIMIT ?';
    rows = ((before ? await d.prepare(sql).bind(ch, before, PAGE).all() : await d.prepare(sql).bind(ch, PAGE).all()).results ?? []).reverse();
  }
  const [pins, gone] = await d.batch([
    d.prepare('SELECT * FROM chat_msg WHERE ch = ? AND pin = 1 AND gone = 0 ORDER BY id DESC LIMIT 5').bind(ch),
    d.prepare('SELECT id FROM chat_msg WHERE ch = ? AND id >= ? AND gone = 1 ORDER BY id DESC LIMIT 200').bind(ch, from || Number.MAX_SAFE_INTEGER),
  ]);
  const rep = await replies(d, [...rows, ...(pins.results ?? [])]);
  return out({
    ...base, ...h, ch,
    messages: rows.map((r) => shape(r, me, rep)),
    more: !after && rows.length === PAGE,
    pins: (pins.results ?? []).map((r) => shape(r, me, rep)),
    removed: (gone.results ?? []).map((r) => r.id),
  });
}

export async function onRequestPost({ request, env }) {
  const g = await gate(request, env);
  if (g.res) return g.res;
  const { d, me } = g;
  let b;
  try { b = await request.json(); } catch { return out({ error: 'Send JSON.' }, 400); }
  const now = Date.now(), owner = me.role === 'owner', staff = owner || me.role === 'desk';
  const msg = async (id) => (int(id) ? await d.prepare('SELECT * FROM chat_msg WHERE id = ?').bind(int(id)).first() : null);

  if (b?.action === 'post') {
    const ch = String(b.ch || '');
    if (!CH.has(ch)) return out({ error: 'No such channel.' }, 404);
    const conf = await readConf(d), c = conf.channels.find((x) => x.id === ch), body = cleanText(b.body);
    const [recent, last] = staff || me.role === 'review' ? [0, 0] : await Promise.all([
      d.prepare('SELECT COUNT(*) n FROM chat_msg WHERE who = ? AND at > ?').bind(me.who, now - BURST.ms).first().then((r) => r?.n ?? 0),
      d.prepare('SELECT MAX(at) t FROM chat_msg WHERE who = ? AND ch = ?').bind(me.who, ch).first().then((r) => r?.t ?? 0),
    ]);
    const code = postProblem({ body, mode: c.mode, role: me.role, muted: me.muted, banned: me.banned, now, words: conf.words, recent, lastHere: last, slow: c.slow });
    if (code) return out({ error: PROBLEMS[code]({ muted: me.muted, slow: c.slow }), code, muted: me.muted, slow: c.slow }, code === 'review' || code === 'banned' ? 403 : 400);
    const q = await msg(b.reply), reply = q && q.ch === ch && !q.gone ? q.id : null;
    const people = body.includes('@') ? [{ who: 'owner', name: 'Ryuu Capital' }, ...((await d.prepare("SELECT who, name FROM chat_people WHERE instr(lower(?), '@' || lower(name)) > 0").bind(body).all()).results ?? [])] : [];
    const r = await d.prepare('INSERT INTO chat_msg (ch, who, name, role, body, reply, at, ment) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *')
      .bind(ch, me.who, me.name, me.role, body, reply, now, mentionsOf(body, people)).first();
    return out({ ok: true, message: shape(r, me, await replies(d, [r])) });
  }

  if (b?.action === 'delete' || b?.action === 'pin') {
    const m = await msg(b.id);
    if (!m || m.gone) return out({ error: 'That message is gone already.' }, 404);
    if (b.action === 'delete') {
      if (!staff && m.who !== me.who) return out({ error: 'You can delete only your own messages.' }, 403);
      await d.prepare('UPDATE chat_msg SET gone = 1, pin = 0 WHERE id = ?').bind(m.id).run();
      if (m.who !== me.who) await audit(env, 'chat message deleted', m.name, `#${m.ch}: ${m.body.slice(0, 200)}`);
      return out({ ok: true });
    }
    if (!staff) return out({ error: 'Only the desk pins messages.' }, 403);
    await d.prepare('UPDATE chat_msg SET pin = ? WHERE id = ?').bind(b.on ? 1 : 0, m.id).run();
    return out({ ok: true });
  }

  if (!owner) return out({ error: 'The owner only.' }, 403);
  if (b?.action === 'conf') {
    const rows = [];
    if (b.channels && typeof b.channels === 'object') {
      const keep = {};
      for (const c of CHANNELS) {
        const v = b.channels[c.id];
        if (v && ['open', 'readonly', 'locked'].includes(v.mode)) keep[c.id] = { mode: v.mode, slow: Math.max(0, Math.min(600, int(v.slow))) };
      }
      rows.push(['channels', JSON.stringify(keep)]);
    }
    if (typeof b.words === 'string') rows.push(['words', parseWords(b.words).join('\n')]);
    if (rows.length) await d.batch(rows.map(([k, v]) => d.prepare('INSERT INTO chat_conf (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v)));
    await audit(env, 'chat settings saved', '', rows.map(([k]) => k).join(', '));
    return out({ ok: true, ...(await readConf(d)) });
  }
  // The person an action is about: named directly (the Office list) or as the author of a message (the chat's own menu).
  const target = typeof b?.who === 'string' && b.who ? b.who : (await msg(b?.id))?.who;
  if (!target || target === 'owner' || target === 'review') return out({ error: 'Choose a member.' }, 400);
  const p = await d.prepare('SELECT who, name FROM chat_people WHERE who = ?').bind(target).first();
  if (!p) return out({ error: 'That member has not used the chat.' }, 404);
  if (b.action === 'mute') {
    const mins = Math.min(int(b.minutes), 60 * 24 * 30), until = mins ? now + mins * 60_000 : 0;
    await d.prepare('UPDATE chat_people SET muted = ? WHERE who = ?').bind(until, p.who).run();
    await audit(env, mins ? 'chat mute' : 'chat unmute', p.name, mins ? `${mins} min` : '');
    return out({ ok: true, muted: until });
  }
  if (b.action === 'ban') {
    await d.prepare('UPDATE chat_people SET banned = ? WHERE who = ?').bind(b.on ? 1 : 0, p.who).run();
    await audit(env, b.on ? 'chat ban' : 'chat unban', p.name, '');
    return out({ ok: true });
  }
  if (b.action === 'role') {
    const role = b.role === 'desk' ? 'desk' : 'member';
    await d.prepare('UPDATE chat_people SET role = ? WHERE who = ?').bind(role, p.who).run();
    await audit(env, 'chat role', p.name, role);
    return out({ ok: true });
  }
  return out({ error: 'Unknown action.' }, 400);
}
