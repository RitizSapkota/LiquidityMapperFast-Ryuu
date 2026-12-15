import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { currentCoin, switchCoin } from '../coin.ts';
import type { Store } from '../store.ts';
import { chipFor, pieces, unread } from './text.ts';

/**
 * Ryuu Capital (Epic 4, 2026-12-15): the Member Desk Chat in the terminal, a Chat tab on the right edge beside Watchlist and Wallets. The same
 * chat as the member area's /chat page (functions/api/chat.js), polled every few seconds while the panel is open and every half minute for
 * the unread dot while it is closed. A visitor sees a locked preview; the Office switch flag_chat hides the tab (root data-ryuu-off). Messages
 * are drawn as text only. `[BTC · 15m]` in a message is a chip that opens that coin.
 */

type Role = 'owner' | 'desk' | 'member' | 'review';
interface Me { name: string; role: Role; muted: number; banned: boolean }
interface Channel { id: string; mode: string; slow: number; canPost: boolean }
interface Quote { id: number; name: string; body: string; gone: boolean }
interface Msg { id: number; ch: string; name: string; role: Role; at: number; pin: boolean; mine: boolean; body: string; reply: Quote | null }
interface Answer {
  me: Me; channels: Channel[]; heads: Record<string, number>; online: number; mentions: string[];
  ch?: string; messages?: Msg[]; more?: boolean; pins?: Msg[]; removed?: number[];
}
interface Refusal { error?: string; code?: string; slow?: number; muted?: number }

const OPEN_KEY = 'ryuu-chat-open', CH_KEY = 'ryuu-chat-ch', READ_KEY = 'ryuu-chat-read', FAST = 4000, SLOW = 30_000;

const readMap = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(READ_KEY) ?? '{}') as Record<string, number>; } catch { return {}; } };
const markRead = (ch: string, id: number): void => {
  const r = readMap();
  if ((r[ch] ?? 0) >= id) return;
  r[ch] = id;
  try { localStorage.setItem(READ_KEY, JSON.stringify(r)); } catch { /* private mode */ }
};
const hhmm = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** What each channel is for, in the page's language. */
function about(id: string): string {
  switch (id) {
    case 'announcements': return t('Desk briefings and updates from Ryuu Capital.');
    case 'general-desk': return t('Market structure talk for all members.');
    case 'btc-orderflow': return t('Bitcoin order book, tape and liquidation levels.');
    case 'altcoin-flow': return t('Order flow on everything that is not Bitcoin.');
    case 'chart-markups': return t('Educational chart reviews.');
    default: return '';
  }
}

/** Why the server refused, in the page's language (its English when the code is new). */
function refusal(j: Refusal): string {
  switch (j.code) {
    case 'banned': return t('You can no longer post in the desk chat.');
    case 'review': return t('Review access is read-only.');
    case 'locked': return t('This channel is locked.');
    case 'readonly': return t('Only the desk posts in this channel.');
    case 'muted': return t('You are muted until {time}.', { time: hhmm(j.muted ?? 0) });
    case 'empty': return t('Write a message first.');
    case 'blocked': return t('That message has a word the desk does not allow. Please rephrase it.');
    case 'burst': return t('Slow down: a few seconds between messages.');
    case 'slow': return t('Slow mode: one message every {n} s in this channel.', { n: j.slow ?? 0 });
    case 'off': return t('The desk chat is switched off for now.');
    default: return j.error ?? t('The chat did not answer. It will try again.');
  }
}

class ChatError extends Error { constructor(readonly body: Refusal & { locked?: boolean; off?: boolean }, readonly status: number) { super(refusal(body)); } }

async function api<T>(query: string, body?: object): Promise<T> {
  const r = await fetch(`/api/chat${query ? `?${query}` : ''}`, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin',
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const j = await r.json().catch(() => ({})) as T & Refusal;
  if (!r.ok) throw new ChatError(j, r.status);
  return j;
}

/** Mounts the Chat tab and its panel (once). */
export function mountChat(store: Store): void {
  if (document.querySelector('.ct-tab')) return;
  const dot = el('i', { class: 'ct-dot' });
  const tab = el('button', { type: 'button', class: 'ct-tab', tip: t('Desk chat: talk market structure with other Ryuu members.') }, el('i', { class: 'edge-chev', ariaHidden: 'true' }), el('span', { textContent: t('Chat') }), dot);
  const panel = el('aside', { class: 'ct-panel', ariaLabel: t('Desk chat') });
  const online = el('span', { class: 'ct-online' });
  const chans = el('div', { class: 'ct-chans', role: 'tablist' });
  const aboutLine = el('p', { class: 'ct-about' });
  const pins = el('div', { class: 'ct-pins' });
  const feed = el('div', { class: 'ct-feed', role: 'log' });
  const note = el('p', { class: 'ct-note', role: 'status' });
  const replyBar = el('div', { class: 'ct-reply' });
  const why = el('p', { class: 'ct-why' });
  const text = el('textarea', { class: 'ct-text', rows: 2, maxLength: 1000, placeholder: t('Message the desk. Enter sends, Shift+Enter for a new line.') });
  const share = el('button', { type: 'button', class: 'ct-share', tip: t('Add a link to the chart you are on, for example [BTC · 15m]') }, t('+ Chart'));
  const send = el('button', { type: 'button', class: 'ct-send' }, t('Send'));
  const compose = el('div', { class: 'ct-compose' }, text, el('div', { class: 'ct-actions' }, share, send));
  const room = el('div', { class: 'ct-room' }, aboutLine,
    el('p', { class: 'ct-notice', textContent: t('Educational market-structure discussion only · Not financial advice · No promotional links.') }),
    pins, feed, note, replyBar, why, compose);
  const lock = el('div', { class: 'ct-lock' },
    el('b', { textContent: t('The members\' desk chat') }),
    el('p', { textContent: t('Ryuu members talk order flow, levels and chart reviews here, with desk briefings from Ryuu Capital.') }),
    el('div', { class: 'ct-lock-links' },
      el('a', { class: 'ct-join', href: '/join', textContent: t('Become a member') }),
      el('a', { href: `/signin?next=${encodeURIComponent(location.pathname + location.search)}`, textContent: t('Sign in') })));
  panel.append(
    el('header', { class: 'ct-head' }, el('b', { textContent: t('DESK CHAT') }), online,
      el('a', { class: 'ct-full', href: '/chat', target: '_blank', rel: 'noopener', textContent: '↗', tip: t('Open the chat in its own page') }),
      el('button', { type: 'button', class: 'ct-x', textContent: '×', ariaLabel: t('Close'), onclick: () => toggle(false) })),
    chans, room, lock);
  document.body.append(tab, panel);

  const s = {
    ch: (() => { try { return localStorage.getItem(CH_KEY) || 'general-desk'; } catch { return 'general-desk'; } })(),
    me: null as Me | null, channels: [] as Channel[], heads: {} as Record<string, number>, mentions: [] as string[],
    last: 0, first: 0, more: false, reply: null as Msg | null, ids: new Set<number>(), busy: false, timer: 0, dead: false,
  };
  const open = (): boolean => panel.classList.contains('open');
  const say = (msg: string, bad = false): void => {
    note.textContent = msg; note.classList.toggle('bad', bad);
    window.setTimeout(() => { if (note.textContent === msg) note.textContent = ''; }, 6000);
  };
  const channel = (): Channel | undefined => s.channels.find(c => c.id === s.ch);
  const canPost = (): boolean => !!(channel()?.canPost && s.me && !s.me.banned && s.me.role !== 'review' && !(s.me.muted > Date.now()));
  const staff = (): boolean => s.me?.role === 'owner' || s.me?.role === 'desk';

  const badge = (role: Role): HTMLElement | string => role === 'owner' ? el('span', { class: 'ct-badge owner', textContent: t('Owner') })
    : role === 'desk' ? el('span', { class: 'ct-badge desk', textContent: t('Desk') }) : '';
  const bodyNodes = (body: string): (Node | string)[] => pieces(body, s.me?.name).map(p => {
    if (p.kind === 'text') return p.text;
    if (p.kind === 'mention') return el('span', { class: `ct-at${p.me ? ' me' : ''}`, textContent: p.text });
    return el('button', { type: 'button', class: 'ct-chip', textContent: p.tf ? `${p.coin} · ${p.tf}` : p.coin, tip: t('Open {coin} on the chart', { coin: p.coin }), onclick: () => switchCoin(p.coin) });
  });

  const row = (m: Msg): HTMLElement => {
    const tool = (label: string, run: () => void): HTMLButtonElement => el('button', { type: 'button', textContent: label, onclick: run });
    const tools = el('div', { class: 'ct-tools' },
      ...(canPost() ? [tool(t('Reply'), () => setReply(m))] : []),
      ...(staff() ? [tool(m.pin ? t('Unpin') : t('Pin'), () => void act({ action: 'pin', id: m.id, on: !m.pin }))] : []),
      ...(m.mine || staff() ? [tool(t('Delete'), () => { if (confirm(t('Delete this message?'))) void act({ action: 'delete', id: m.id }); })] : []),
      ...(s.me?.role === 'owner' && !m.mine && m.role !== 'owner' ? [tool(t('Mute 1 h'), () => void act({ action: 'mute', id: m.id, minutes: 60 }, t('{name} is muted for an hour.', { name: m.name })))] : []));
    const name = el('button', { type: 'button', class: 'ct-name', textContent: m.name, tip: t('Mention {name}', { name: m.name }), onclick: () => mention(m.name) });
    return el('article', { class: `ct-msg${m.mine ? ' mine' : ''}`, id: `ct-m${m.id}` },
      ...(m.reply ? [el('div', { class: 'ct-quote' }, el('b', { textContent: m.reply.name }), ' ', m.reply.gone ? el('i', { textContent: t('deleted message') }) : m.reply.body)] : []),
      el('header', {}, name, badge(m.role), el('time', { textContent: hhmm(m.at) }), ...(m.pin ? [el('span', { class: 'ct-pinned', textContent: t('Pinned') })] : [])),
      el('p', {}, ...bodyNodes(m.body)), tools);
  };

  const paintChannels = (): void => {
    const read = readMap();
    chans.replaceChildren(...s.channels.map(c => {
      const at = c.id !== s.ch && s.mentions.includes(c.id), news = c.id !== s.ch && unread(s.heads, read, c.id);
      return el('button', { type: 'button', role: 'tab', class: `ct-chan${c.id === s.ch ? ' on' : ''}${news ? ' unread' : ''}${at ? ' at' : ''}`, ariaSelected: String(c.id === s.ch), tip: about(c.id), onclick: () => choose(c.id) },
        `#${c.id}`, ...(at ? [el('i', { textContent: '@' })] : news ? [el('i', { textContent: '•' })] : []));
    }));
    // The tab's dot: something unread anywhere (a mention shows brighter); nothing while the panel is open on the only unread channel.
    const any = s.channels.some(c => unread(s.heads, read, c.id) && !(open() && c.id === s.ch));
    dot.className = `ct-dot${s.mentions.length ? ' at' : any ? ' on' : ''}`;
  };

  const paintRoom = (): void => {
    const c = channel();
    aboutLine.textContent = c ? `#${c.id} · ${about(c.id)}${c.slow ? ` · ${t('Slow mode {n} s', { n: c.slow })}` : ''}` : '';
    const ok = canPost();
    compose.hidden = !ok; why.hidden = ok;
    const me = s.me;
    why.textContent = !me ? '' : me.role === 'review' ? t('Review access is read-only.') : me.banned ? t('You can no longer post in the desk chat.')
      : me.muted > Date.now() ? t('You are muted until {time}.', { time: hhmm(me.muted) }) : c?.mode === 'locked' ? t('This channel is locked.') : t('Only the desk posts in this channel.');
  };

  const paintPins = (list: Msg[]): void => {
    pins.hidden = !list.length;
    pins.replaceChildren(...list.slice(0, 3).map(p => el('button', { type: 'button', class: 'ct-pin', onclick: () => {
      const n = document.getElementById(`ct-m${p.id}`);
      if (n) { n.scrollIntoView({ block: 'center' }); n.classList.add('flash'); window.setTimeout(() => n.classList.remove('flash'), 1200); }
    } }, el('b', { textContent: `${t('Pinned')} · ${p.name}: ` }), p.body.slice(0, 120))));
  };

  const add = (list: Msg[], where: 'start' | 'end' | 'top'): void => {
    const nearEnd = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80, h = feed.scrollHeight;
    const nodes = list.filter(m => !s.ids.has(m.id)).map(m => { s.ids.add(m.id); return row(m); });
    feed.querySelector('.ct-empty')?.remove();
    if (where === 'top') { feed.prepend(...nodes); feed.scrollTop = feed.scrollHeight - h; }
    else { feed.append(...nodes); if (nearEnd || where === 'start') feed.scrollTop = feed.scrollHeight; }
    if (!feed.querySelector('.ct-msg')) feed.replaceChildren(el('p', { class: 'ct-empty', textContent: t('No messages here yet. Say hello to the desk.') }));
  };

  const take = (j: Answer): void => {
    s.me = j.me; s.channels = j.channels; s.heads = j.heads ?? {}; s.mentions = j.mentions ?? [];
    online.textContent = t('Online: {n}', { n: j.online ?? 0 });
    panel.classList.remove('locked'); tab.classList.remove('locked');
  };

  const fail = (e: unknown): void => {
    if (e instanceof ChatError && (e.body.locked || e.status === 401)) {
      s.dead = true; panel.classList.add('locked'); tab.classList.add('locked'); window.clearInterval(s.timer); return;
    }
    if (e instanceof ChatError && e.body.off) { s.dead = true; tab.hidden = true; panel.classList.remove('open'); window.clearInterval(s.timer); return; }
    if (open()) say(e instanceof Error ? e.message : t('The chat did not answer. It will try again.'), true);
  };

  const sinceParam = (): number => { const v = Object.values(readMap()); return v.length ? Math.min(...v) : 0; };

  /** Loads the open channel: 'start' (its newest page), 'poll' (what is new) or 'top' (the page before the oldest shown). */
  const load = async (mode: 'start' | 'poll' | 'top'): Promise<void> => {
    let q = `ch=${encodeURIComponent(s.ch)}&since=${sinceParam()}`;
    if (mode === 'poll' && s.last) q += `&after=${s.last}&from=${s.first}`;
    if (mode === 'top') q += `&before=${s.first}`;
    try {
      const want = s.ch, j = await api<Answer>(q);
      take(j);
      if (want !== s.ch) return;
      if (!s.channels.some(c => c.id === s.ch)) { choose('general-desk'); return; }
      const list = j.messages ?? [];
      if (list.length) {
        if (mode !== 'top' || !s.last) s.last = Math.max(s.last, list[list.length - 1]!.id);
        s.first = s.first ? Math.min(s.first, list[0]!.id) : list[0]!.id;
      }
      if (mode !== 'poll') s.more = !!j.more;
      add(list, mode === 'top' ? 'top' : mode === 'start' ? 'start' : 'end');
      for (const id of j.removed ?? []) document.getElementById(`ct-m${id}`)?.remove();
      if (s.last) markRead(s.ch, s.last);
      paintPins(j.pins ?? []); paintChannels(); paintRoom();
    } catch (e) { fail(e); }
  };
  /** The unread dot while the panel is closed. */
  const heads = async (): Promise<void> => {
    try { take(await api<Answer>(`heads=1&since=${sinceParam()}`)); paintChannels(); } catch (e) { fail(e); }
  };

  const choose = (ch: string): void => {
    s.ch = ch; s.last = 0; s.first = 0; s.ids = new Set(); setReply(null);
    try { localStorage.setItem(CH_KEY, ch); } catch { /* private mode */ }
    feed.replaceChildren(el('p', { class: 'ct-empty', textContent: t('Loading…') }));
    void load('start');
  };
  const reload = (): Promise<void> => { s.last = 0; s.first = 0; s.ids = new Set(); feed.replaceChildren(); return load('start'); };
  const act = async (b: object, done?: string): Promise<void> => {
    try { await api('', b); if (done) say(done); await reload(); } catch (e) { say(e instanceof Error ? e.message : String(e), true); }
  };
  const mention = (name: string): void => { if (!canPost()) return; text.value = `${text.value.replace(/\s*$/, text.value ? ' ' : '')}@${name} `; text.focus(); };
  function setReply(m: Msg | null): void {
    s.reply = m; replyBar.hidden = !m;
    if (!m) { replyBar.replaceChildren(); return; }
    replyBar.replaceChildren(el('span', {}, t('Replying to {name}:', { name: m.name }), ' ', m.body.slice(0, 80)),
      el('button', { type: 'button', textContent: '×', ariaLabel: t('Cancel reply'), onclick: () => setReply(null) }));
    text.focus();
  }
  const post = async (): Promise<void> => {
    const body = text.value.trim();
    if (!body || s.busy) return;
    s.busy = true;
    try {
      await api('', { action: 'post', ch: s.ch, body, reply: s.reply?.id ?? null });
      text.value = ''; setReply(null);
      await load(s.last ? 'poll' : 'start');
    } catch (e) { say(e instanceof Error ? e.message : String(e), true); }
    s.busy = false;
  };

  text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void post(); } };
  send.onclick = () => void post();
  share.onclick = () => { const chip = chipFor(currentCoin().coin, store.state.timeframe); text.value = `${text.value.replace(/\s*$/, text.value ? ' ' : '')}${chip} `; text.focus(); };
  feed.onscroll = () => { if (feed.scrollTop < 40 && s.more && !s.busy && s.first) { s.more = false; void load('top'); } };

  const schedule = (): void => {
    window.clearInterval(s.timer);
    if (s.dead) return;
    s.timer = window.setInterval(() => {
      if (document.hidden || s.busy) return;
      if (open()) void load(s.last ? 'poll' : 'start'); else void heads();
    }, open() ? FAST : SLOW);
  };
  function toggle(on: boolean): void {
    // One side panel at a time: Watchlist and Wallets close for this one.
    if (on) for (const other of document.querySelectorAll<HTMLElement>('.wl-tab.on, .tw-tab.on')) other.click();
    panel.classList.toggle('open', on); tab.classList.toggle('on', on);
    document.documentElement.classList.toggle('ct-open', on);
    try { localStorage.setItem(OPEN_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    if (on && !s.dead) void (s.last ? load('poll') : load('start'));
    if (on) paintChannels();
    schedule();
  }
  tab.onclick = () => toggle(!open());
  // Watchlist or Wallets opening closes this one.
  document.addEventListener('click', e => { if ((e.target as Element | null)?.closest?.('.wl-tab, .tw-tab') && open()) toggle(false); }, true);
  addEventListener('visibilitychange', () => { if (!document.hidden && open() && s.last) void load('poll'); });

  let wasOpen = false;
  try { wasOpen = localStorage.getItem(OPEN_KEY) === '1'; } catch { /* private mode */ }
  if (wasOpen) toggle(true); else { void heads(); schedule(); }
}
