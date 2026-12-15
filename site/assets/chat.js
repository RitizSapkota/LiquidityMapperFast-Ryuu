// Ryuu Capital (Epic 4, 2026-12-15): the Member Desk Chat page (/chat). The terminal's Chat tab (src/app/chat/) is the same chat in the
// terminal's languages. Polls /api/chat every few seconds while the page is on screen. Every message is set as text, never as HTML.
(function () {
  'use strict';
  var root = document.querySelector('[data-chat]'); if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  var el = function (tag, props, kids) { var e = document.createElement(tag); if (props) Object.keys(props).forEach(function (k) { if (k === 'cls') e.className = props[k]; else e[k] = props[k]; }); (kids || []).forEach(function (k) { if (k != null && k !== '') e.append(k); }); return e; };
  var READ = 'ryuu-chat-read', POLL = 4000;
  var state = { ch: localStorage.getItem('ryuu-chat-ch') || 'general-desk', me: null, channels: [], last: 0, first: 0, more: false, reply: null, heads: {}, mentions: [], timer: 0, busy: false, ids: new Set() };
  var read = function () { try { return JSON.parse(localStorage.getItem(READ) || '{}'); } catch (e) { return {}; } };
  var markRead = function (ch, id) { var r = read(); if (!(r[ch] >= id)) { r[ch] = id; try { localStorage.setItem(READ, JSON.stringify(r)); } catch (e) { /* private mode */ } } };
  var minRead = function () { var r = read(), v = Object.keys(r).map(function (k) { return r[k]; }); return v.length ? Math.min.apply(null, v) : 0; };
  var hhmm = function (t) { var d = new Date(t); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  var day = function (t) { return new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }); };

  function api(q, body) {
    return fetch('/api/chat' + (q ? '?' + q : ''), { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; if (!r.ok) { var e = new Error(j.error || 'The chat did not answer.'); e.j = j; throw e; } return j; }); });
  }

  /** A message's text as nodes: @mentions and [COIN · 15m] chart chips picked out, the rest plain text. */
  function body(text) {
    var out = [], re = /(@[\p{L}\p{N}._-]+(?: [0-9a-f]{4}\b)?)|\[([A-Z0-9]{2,12})(?: · ([0-9]{1,2}[smhdwM]))?\]/gu, i = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > i) out.push(text.slice(i, m.index));
      if (m[1]) out.push(el('span', { cls: 'ch-at' + (state.me && m[1].toLowerCase() === '@' + state.me.name.toLowerCase() ? ' me' : ''), textContent: m[1] }));
      else out.push(el('a', { cls: 'ch-chip', href: '/terminal/?coin=' + encodeURIComponent(m[2]), textContent: m[2] + (m[3] ? ' · ' + m[3] : ''), title: 'Open ' + m[2] + ' in the terminal' }));
      i = re.lastIndex;
    }
    if (i < text.length) out.push(text.slice(i));
    return out;
  }

  var badge = function (role) { return role === 'owner' ? el('span', { cls: 'ch-badge owner', textContent: 'Owner' }) : role === 'desk' ? el('span', { cls: 'ch-badge desk', textContent: 'Desk' }) : ''; };

  function row(m) {
    var staff = state.me && (state.me.role === 'owner' || state.me.role === 'desk');
    var tools = el('div', { cls: 'ch-tools' }, [
      canPost() ? el('button', { type: 'button', textContent: 'Reply', onclick: function () { setReply(m); } }) : '',
      staff ? el('button', { type: 'button', textContent: m.pin ? 'Unpin' : 'Pin', onclick: function () { act({ action: 'pin', id: m.id, on: !m.pin }); } }) : '',
      m.mine || staff ? el('button', { type: 'button', textContent: 'Delete', onclick: function () { if (confirm('Delete this message?')) act({ action: 'delete', id: m.id }); } }) : '',
      state.me && state.me.role === 'owner' && !m.mine && m.role !== 'owner' ? el('button', { type: 'button', textContent: 'Mute 1 h', onclick: function () { act({ action: 'mute', id: m.id, minutes: 60 }, m.name + ' is muted for an hour.'); } }) : '',
    ]);
    var quote = m.reply ? el('div', { cls: 'ch-quote' }, [el('b', { textContent: m.reply.name }), ' ', m.reply.gone ? el('i', { textContent: 'deleted message' }) : m.reply.body]) : '';
    var name = el('button', { type: 'button', cls: 'ch-name', textContent: m.name, title: 'Mention ' + m.name, onclick: function () { mention(m.name); } });
    return el('article', { cls: 'ch-msg' + (m.mine ? ' mine' : '') + (m.role !== 'member' ? ' staff' : ''), id: 'm' + m.id },
      [quote, el('header', {}, [name, badge(m.role), el('time', { textContent: hhmm(m.at), title: new Date(m.at).toLocaleString() }), m.pin ? el('span', { cls: 'ch-pinned', textContent: 'Pinned' }) : '']),
        el('p', {}, body(m.body)), tools]);
  }

  function canPost() { var c = channel(); return !!(c && c.canPost && state.me && !state.me.banned && state.me.role !== 'review'); }
  function channel() { return state.channels.filter(function (c) { return c.id === state.ch; })[0]; }

  function paintChannels() {
    var r = read();
    $('[data-channels]').replaceChildren.apply($('[data-channels]'), state.channels.map(function (c) {
      var unread = (state.heads[c.id] || 0) > (r[c.id] || 0) && c.id !== state.ch, at = state.mentions.indexOf(c.id) >= 0 && c.id !== state.ch;
      return el('button', { type: 'button', cls: 'ch-chan' + (c.id === state.ch ? ' on' : '') + (unread ? ' unread' : '') + (at ? ' at' : ''), onclick: function () { open(c.id); } },
        [el('span', { textContent: '# ' + c.id }), c.mode !== 'open' ? el('small', { textContent: c.mode === 'readonly' ? 'read-only' : 'locked' }) : '', at ? el('i', { textContent: '@' }) : unread ? el('i', { textContent: '•' }) : '']);
    }));
  }

  function paintHead() {
    var c = channel(); if (!c) return;
    $('[data-title]').textContent = '# ' + c.id;
    $('[data-about]').textContent = c.about + (c.slow ? ' · Slow mode ' + c.slow + ' s' : '');
    var box = $('[data-compose]'), why = $('[data-why]');
    var ok = canPost();
    box.hidden = !ok; why.hidden = ok;
    why.textContent = !state.me ? '' : state.me.role === 'review' ? 'Review access is read-only.' : state.me.banned ? 'You can no longer post in the desk chat.' : c.mode === 'locked' ? 'This channel is locked.' : 'Only the desk posts in this channel.';
    if (ok && state.me.muted > Date.now()) { box.hidden = true; why.hidden = false; why.textContent = 'You are muted until ' + hhmm(state.me.muted) + '.'; }
  }

  function paintPins(pins) {
    var box = $('[data-pins]');
    box.hidden = !pins.length;
    box.replaceChildren.apply(box, pins.slice(0, 3).map(function (p) { return el('a', { href: '#m' + p.id, cls: 'ch-pin', onclick: function (e) { var t = document.getElementById('m' + p.id); if (t) { e.preventDefault(); t.scrollIntoView({ block: 'center' }); t.classList.add('flash'); setTimeout(function () { t.classList.remove('flash'); }, 1200); } } }, [el('b', { textContent: 'Pinned · ' + p.name + ': ' }), p.body.slice(0, 160)]); }));
  }

  function add(list, where) {
    var feed = $('[data-feed]'), nearEnd = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80, h = feed.scrollHeight;
    var nodes = [], prev = where === 'top' ? null : feed.lastElementChild && feed.lastElementChild.dataset.at;
    list.forEach(function (m) {
      if (state.ids.has(m.id)) return; state.ids.add(m.id);
      var d = day(m.at);
      if (d !== prev) { nodes.push(el('div', { cls: 'ch-day', textContent: d })); prev = d; }
      var r = row(m); r.dataset.at = d; nodes.push(r);
    });
    if (where === 'top') { var next = feed.firstElementChild; feed.prepend.apply(feed, nodes); if (next && next.className === 'ch-day' && next.textContent === prev) next.remove(); feed.scrollTop = feed.scrollHeight - h; }
    else { feed.append.apply(feed, nodes); if (nearEnd || where === 'start') feed.scrollTop = feed.scrollHeight; }
    if (!feed.querySelector('.ch-msg')) feed.replaceChildren(el('p', { cls: 'ch-empty', textContent: 'No messages here yet. Say hello to the desk.' }));
    else { var e = feed.querySelector('.ch-empty'); if (e) e.remove(); }
  }

  function take(j) {
    state.me = j.me; state.channels = j.channels; state.heads = j.heads || {}; state.mentions = j.mentions || [];
    $('[data-online]').textContent = (j.online || 0) + ' online';
    $('[data-notice]').textContent = j.notice || '';
    root.classList.add('ready');
  }

  function open(ch) {
    state.ch = ch; try { localStorage.setItem('ryuu-chat-ch', ch); } catch (e) { /* private mode */ }
    state.last = 0; state.first = 0; state.ids = new Set(); state.reply = null; setReply(null);
    $('[data-feed]').replaceChildren(el('p', { cls: 'ch-empty', textContent: 'Loading…' }));
    load('start');
  }

  function load(mode) {
    var q = 'ch=' + encodeURIComponent(state.ch) + '&since=' + minRead();
    if (mode === 'poll' && state.last) q += '&after=' + state.last + '&from=' + state.first;
    if (mode === 'top') q += '&before=' + state.first;
    return api(q).then(function (j) {
      take(j);
      if (!state.channels.some(function (c) { return c.id === state.ch; })) { open('general-desk'); return; }
      if (mode === 'start' && j.ch !== state.ch) return;
      var list = j.messages || [];
      if (list.length) {
        if (mode !== 'top' || !state.last) state.last = Math.max(state.last, list[list.length - 1].id);
        state.first = state.first ? Math.min(state.first, list[0].id) : list[0].id;
      }
      if (mode !== 'poll') state.more = !!j.more;
      add(list, mode === 'top' ? 'top' : mode === 'start' ? 'start' : 'end');
      (j.removed || []).forEach(function (id) { var n = document.getElementById('m' + id); if (n) n.remove(); });
      if (state.last) markRead(state.ch, state.last);
      paintPins(j.pins || []); paintChannels(); paintHead();
    }).catch(fail);
  }

  function fail(e) {
    var j = (e && e.j) || {};
    if (j.locked) { location.replace('/signin?next=/chat'); return; }
    var n = $('[data-note]'); n.textContent = e.message; n.hidden = false;
    if (j.off) { root.classList.add('off'); clearInterval(state.timer); }
  }

  function act(b, done) {
    return api('', b).then(function () { if (done) say(done); return reload(); }).catch(function (e) { say(e.message, true); });
  }
  function reload() { state.last = 0; state.first = 0; state.ids = new Set(); $('[data-feed]').replaceChildren(); return load('start'); }
  function say(text, bad) { var n = $('[data-note]'); n.textContent = text; n.hidden = false; n.classList.toggle('bad', !!bad); clearTimeout(say.t); say.t = setTimeout(function () { n.hidden = true; }, 5000); }
  function mention(name) { var t = $('[data-text]'); if (!canPost()) return; t.value = (t.value ? t.value.replace(/\s*$/, ' ') : '') + '@' + name + ' '; t.focus(); }
  function setReply(m) {
    state.reply = m; var bar = $('[data-reply]');
    bar.hidden = !m;
    if (m) { bar.replaceChildren(el('span', {}, ['Replying to ', el('b', { textContent: m.name }), ': ', m.body.slice(0, 80)]), el('button', { type: 'button', textContent: '×', title: 'Cancel reply', onclick: function () { setReply(null); } })); $('[data-text]').focus(); }
  }

  function send() {
    var t = $('[data-text]'), text = t.value.trim(); if (!text || state.busy) return;
    state.busy = true;
    api('', { action: 'post', ch: state.ch, body: text, reply: state.reply ? state.reply.id : null }).then(function () {
      t.value = ''; setReply(null); count(); return load(state.last ? 'poll' : 'start');
    }).catch(function (e) { say(e.message, true); }).then(function () { state.busy = false; });
  }
  function count() { var t = $('[data-text]'); $('[data-count]').textContent = t.value.length > 800 ? t.value.length + ' / 1000' : ''; }

  $('[data-text]').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $('[data-text]').addEventListener('input', count);
  $('[data-send]').onclick = send;
  $('[data-feed]').addEventListener('scroll', function () { var f = $('[data-feed]'); if (f.scrollTop < 40 && state.more && !state.busy && state.first) { state.more = false; load('top'); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.last) load('poll'); });
  open(state.ch);
  state.timer = setInterval(function () { if (!document.hidden && !state.busy) load(state.last ? 'poll' : 'start'); }, POLL);
})();
