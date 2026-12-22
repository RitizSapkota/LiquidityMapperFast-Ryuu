import { EMBEDDED } from '../ryuu-extras.ts';
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { currentCoin, switchCoin } from '../coin.ts';
import { switchedOff } from '../guide/announce.ts';
import { TIMEFRAME_IDS } from '../store.ts';
import type { Store } from '../store.ts';
import { cardFor, pieces, unread } from './text.ts';
import { liveCard } from './live-card.ts';
import { ALERTED_KEY, PREFS_KEY, badgeText, baseline, freshAlerts, readPrefs, readQuery, totalUnread, type Alert, type Prefs } from './notify.ts';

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
  notify?: boolean; counts?: Record<string, number>; alerts?: Alert[];
}
interface Refusal { error?: string; code?: string; slow?: number; muted?: number }

const OPEN_KEY = 'ryuu-chat-open', CH_KEY = 'ryuu-chat-ch', READ_KEY = 'ryuu-chat-read', FAST = 4000, SLOW = 20_000;

const saveKey = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
const stored = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const prefs = (): Prefs => readPrefs(stored(PREFS_KEY));
const savePrefs = (p: Prefs): void => saveKey(PREFS_KEY, JSON.stringify(p));

/** A short soft tone for a mention or reply (only when the member turned sound on). */
function chime(): void {
  try {
    const ac = new AudioContext(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.08, ac.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.25); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.3);
    o.onended = () => void ac.close();
  } catch { /* no audio */ }
}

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
  const dot = el('i', { class: 'ct-dot', ariaLive: 'polite' });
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
  const share = el('button', { type: 'button', class: 'ct-share', tip: t('Add a live chart of the coin you are on, for example re BTC 15m. You can also type re, a ticker and a timeframe yourself.') }, t('+ Chart'));
  const send = el('button', { type: 'button', class: 'ct-send' }, t('Send'));
  const preview = el('div', { class: 'ct-preview' });
  const compose = el('div', { class: 'ct-compose' }, preview, text, el('div', { class: 'ct-actions' }, share, send));
  const gear = el('button', { type: 'button', class: 'ct-gear', textContent: '⚙', ariaLabel: t('Chat settings'), tip: t('Chat settings') });
  const menu = el('div', { class: 'ct-menu', role: 'menu' });
  const toasts = el('div', { class: 'ct-toasts', ariaLive: 'polite' });
  menu.hidden = true; gear.hidden = true;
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
      gear,
      el('a', { class: 'ct-full', href: '/chat', target: '_blank', rel: 'noopener', textContent: '↗', tip: t('Open the chat in its own page') }),
      el('button', { type: 'button', class: 'ct-x', textContent: '×', ariaLabel: t('Close'), onclick: () => toggle(false) })),
    menu, chans, room, lock);
  document.body.append(tab, panel, toasts);

  const s = {
    ch: (() => { try { return localStorage.getItem(CH_KEY) || 'general-desk'; } catch { return 'general-desk'; } })(),
    me: null as Me | null, channels: [] as Channel[], heads: {} as Record<string, number>, mentions: [] as string[],
    last: 0, first: 0, more: false, reply: null as Msg | null, ids: new Set<number>(), busy: false, timer: 0, dead: false,
    notify: false, counts: {} as Record<string, number>,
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
  /** A card's coin and timeframe on the main chart (the timeframe only where the chart has it). */
  const openChart = (coin: string, tf: string): void => { switchCoin(coin); if (TIMEFRAME_IDS.includes(tf)) store.set({ timeframe: tf }); };
  const bodyNodes = (body: string, at?: number): (Node | string)[] => pieces(body, s.me?.name).map(p => {
    if (p.kind === 'text') return p.text;
    if (p.kind === 'mention') return el('span', { class: `ct-at${p.me ? ' me' : ''}`, textContent: p.text });
    if (p.kind === 'card') return liveCard(p.coin, p.tf, openChart, at);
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
      el('p', {}, ...bodyNodes(m.body, m.at)), tools);
  };

  const paintChannels = (): void => {
    const read = readMap(), p = prefs();
    chans.replaceChildren(...s.channels.map(c => {
      const here = open() && c.id === s.ch, at = !here && s.mentions.includes(c.id), news = !here && unread(s.heads, read, c.id);
      const n = s.notify && !here ? s.counts[c.id] ?? 0 : 0, quiet = s.notify && p.muted.includes(c.id);
      const mark = at ? [el('i', { textContent: '@' })] : n ? [el('i', { class: 'ct-n', textContent: badgeText(n) })] : news ? [el('i', { textContent: '•' })] : [];
      return el('button', { type: 'button', role: 'tab', class: `ct-chan${c.id === s.ch ? ' on' : ''}${news ? ' unread' : ''}${at ? ' at' : ''}${quiet ? ' quiet' : ''}`, ariaSelected: String(c.id === s.ch), tip: quiet ? `${about(c.id)} · ${t('Muted')}` : about(c.id), onclick: () => choose(c.id) },
        `#${c.id}`, ...mark);
    }));
    // The Chat button: how many unread (muted channels left out; a mention shows brighter). Without notifications, a dot as before.
    const total = s.notify ? totalUnread(s.counts, p, open() ? s.ch : '') : 0;
    const any = s.channels.some(c => unread(s.heads, read, c.id) && !(open() && c.id === s.ch) && !(s.notify && p.muted.includes(c.id)));
    dot.textContent = badgeText(total);
    dot.className = `ct-dot${s.mentions.length ? ' at' : ''}${total ? ' count' : any ? ' on' : ''}`;
    tab.ariaLabel = total ? `${t('Chat')} · ${t('{n} unread', { n: badgeText(total) })}` : t('Chat');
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
    s.notify = !!j.notify && !switchedOff('chatnotify'); gear.hidden = !s.notify; if (!s.notify) menu.hidden = true;
    s.counts = j.counts ?? {};
    // First visit: what is already there counts as read; the first answer only sets where pop-ups start.
    const read = readMap(), base = baseline(read, s.heads);
    if (base !== read) saveKey(READ_KEY, JSON.stringify(base));
    const newest = Math.max(0, ...Object.values(s.heads));
    if (stored(ALERTED_KEY) === null) saveKey(ALERTED_KEY, String(newest));
    else if (s.notify) alertOn(j.alerts ?? []);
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
  /** What the server needs for counts and alerts: the last read id per channel and the newest alert already shown. */
  const notifyParams = (): string => `&read=${encodeURIComponent(readQuery(readMap()))}&alerts=${Number(stored(ALERTED_KEY)) || 0}`;

  /** Pop-ups (and, with the page in the background, a browser alert) for mentions of me and replies to me. */
  function alertOn(list: Alert[]): void {
    const shown = Number(stored(ALERTED_KEY)) || 0, fresh = freshAlerts(list, shown, open() && !document.hidden ? s.ch : '');
    const top = Math.max(shown, ...list.map(a => a.id));
    if (top > shown) saveKey(ALERTED_KEY, String(top));
    if (!fresh.length) return;
    const p = prefs();
    for (const a of fresh.slice(-3)) {
      const title = a.kind === 'reply' ? t('{name} replied to you in #{ch}', { name: a.name, ch: a.ch }) : t('{name} mentioned you in #{ch}', { name: a.name, ch: a.ch });
      const go = (): void => { toggle(true); if (s.ch !== a.ch) choose(a.ch); };
      const card = el('button', { type: 'button', class: 'ct-toast', onclick: () => { card.remove(); go(); } }, el('b', { textContent: title }), el('span', { textContent: a.body }));
      toasts.append(card);
      window.setTimeout(() => card.remove(), 9000);
      if (p.desktop && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { const n = new Notification(title, { body: a.body, tag: `ryuu-chat-${a.id}`, icon: '/favicon-32.png' }); n.onclick = () => { window.focus(); go(); n.close(); }; } catch { /* not allowed here */ }
      }
    }
    while (toasts.childElementCount > 3) toasts.firstElementChild?.remove();
    if (p.sound) chime();
  }

  /** The settings menu: mute this channel, sound for mentions, browser alerts, mark all read. */
  const paintMenu = (): void => {
    const p = prefs(), muted = p.muted.includes(s.ch);
    const item = (label: string, on: boolean | null, run: () => void | Promise<void>): HTMLButtonElement =>
      el('button', { type: 'button', role: 'menuitem', class: `ct-mi${on ? ' on' : ''}`, onclick: () => { void Promise.resolve(run()).then(() => { paintMenu(); paintChannels(); }); } },
        el('span', { textContent: label }), ...(on === null ? [] : [el('i', { textContent: on ? t('On') : t('Off') })]));
    const blocked = typeof Notification !== 'undefined' && Notification.permission === 'denied';
    menu.replaceChildren(
      item(muted ? t('Unmute #{ch}', { ch: s.ch }) : t('Mute #{ch}', { ch: s.ch }), null, () => savePrefs({ ...p, muted: muted ? p.muted.filter(c => c !== s.ch) : [...p.muted, s.ch] })),
      item(t('Sound for mentions and replies'), p.sound, () => { savePrefs({ ...p, sound: !p.sound }); if (!p.sound) chime(); }),
      item(t('Browser alerts when this tab is in the background'), p.desktop && !blocked, async () => {
        if (p.desktop) { savePrefs({ ...p, desktop: false }); return; }
        if (typeof Notification === 'undefined') { say(t('This browser cannot show alerts.'), true); return; }
        const answer = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
        if (answer === 'granted') savePrefs({ ...p, desktop: true }); else say(t('Alerts are blocked for this site in your browser settings.'), true);
      }),
      item(t('Mark all read'), null, () => { saveKey(READ_KEY, JSON.stringify({ ...readMap(), ...s.heads })); s.counts = {}; s.mentions = []; menu.hidden = true; }),
      el('p', { class: 'ct-mnote', textContent: t('Muted channels add nothing to the Chat button; mentions and replies still reach you.') }));
  };
  gear.onclick = () => { menu.hidden = !menu.hidden; if (!menu.hidden) paintMenu(); };

  /** Loads the open channel: 'start' (its newest page), 'poll' (what is new) or 'top' (the page before the oldest shown). */
  const load = async (mode: 'start' | 'poll' | 'top'): Promise<void> => {
    let q = `ch=${encodeURIComponent(s.ch)}&since=${sinceParam()}${notifyParams()}`;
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
      if (s.last) { markRead(s.ch, s.last); delete s.counts[s.ch]; }
      paintPins(j.pins ?? []); paintChannels(); paintRoom();
    } catch (e) { fail(e); }
  };
  /** The unread dot while the panel is closed. */
  const heads = async (): Promise<void> => {
    try { take(await api<Answer>(`heads=1&since=${sinceParam()}${notifyParams()}`)); paintChannels(); } catch (e) { fail(e); }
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
      text.value = ''; text.oninput?.(new Event('input')); setReply(null);
      await load(s.last ? 'poll' : 'start');
    } catch (e) { say(e instanceof Error ? e.message : String(e), true); }
    s.busy = false;
  };

  /** Live chart cards being written show above the box before they are sent. */
  let previewKey = '';
  text.oninput = () => {
    const cards = pieces(text.value).filter(p => p.kind === 'card').slice(0, 3), key = cards.map(c => `${c.coin}:${c.tf}`).join(',');
    if (key === previewKey) return;
    previewKey = key; preview.replaceChildren(...cards.map(c => liveCard(c.coin, c.tf)));
  };
  text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void post(); } };
  send.onclick = () => void post();
  share.onclick = () => { const chip = cardFor(currentCoin().coin, store.state.timeframe); text.value = `${text.value.replace(/\s*$/, text.value ? ' ' : '')}${chip} `; text.oninput?.(new Event('input')); text.focus(); };
  feed.onscroll = () => { if (feed.scrollTop < 40 && s.more && !s.busy && s.first) { s.more = false; void load('top'); } };

  let hiddenAt = 0;
  const schedule = (): void => {
    window.clearInterval(s.timer);
    if (s.dead) return;
    s.timer = window.setInterval(() => {
      if (s.busy) return;
      // In the background: a light check every 20 s, only for a member who turned browser alerts on.
      if (document.hidden) { if (s.notify && prefs().desktop && Date.now() - hiddenAt > SLOW) { hiddenAt = Date.now(); void heads(); } return; }
      if (open()) void load(s.last ? 'poll' : 'start'); else if (!EMBEDDED) void heads();   // the Desk already checks for new messages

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
  if (wasOpen) toggle(true); else { if (!EMBEDDED) void heads(); schedule(); }
}
