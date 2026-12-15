// Ryuu Capital (Epic 4, 2026-12-15): the back office's Chat tab: channel modes and slow mode, the blocked word list, and the people who use
// the Member Desk Chat (mute, ban, desk role). Everything a member wrote is set as text, never as HTML.
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var toast = function (text, bad) { var t = $('#toast'); if (!t) return; t.textContent = text; t.className = 'bo-toast' + (bad ? ' err' : ''); t.hidden = false; setTimeout(function () { t.hidden = true; }, 4000); };
  var el = function (tag, props, kids) { var e = document.createElement(tag); Object.assign(e, props || {}); (kids || []).forEach(function (k) { e.append(k); }); return e; };
  var MODES = [['open', 'Open'], ['readonly', 'Read-only'], ['locked', 'Locked']];
  var ago = function (t) { if (!t) return '–'; var m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'online' : m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };

  function call(body) {
    return fetch('/api/chat', { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Failed'); return j; }); });
  }

  function load() {
    fetch('/api/chat?people=1', { credentials: 'same-origin' }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Failed'); return j; }); })
      .then(paint).catch(function (e) { toast(e.message, true); });
  }

  function paint(j) {
    var box = $('#chat-channels');
    box.replaceChildren.apply(box, j.channels.map(function (c) {
      var mode = el('select', { className: 'bo-input', name: 'mode-' + c.id });
      MODES.forEach(function (m) { mode.append(el('option', { value: m[0], textContent: m[1], selected: c.mode === m[0] })); });
      var slow = el('input', { className: 'bo-input', name: 'slow-' + c.id, type: 'number', min: 0, max: 600, value: c.slow, style: 'width:90px' });
      return el('label', { className: 'bo-flag' }, [el('span', {}, [el('b', { textContent: '#' + c.id }), el('small', { textContent: c.about })]), mode, slow]);
    }));
    $('#chat-conf').words.value = j.words || '';
    var body = $('#chat-people tbody');
    if (!j.people.length) { body.replaceChildren(el('tr', {}, [el('td', { colSpan: 6, textContent: 'Nobody has opened the chat yet.' })])); return; }
    var now = Date.now();
    body.replaceChildren.apply(body, j.people.map(function (p) {
      var status = p.banned ? 'Banned' : p.muted > now ? 'Muted until ' + new Date(p.muted).toLocaleString() : 'OK';
      var btn = function (text, action) { return el('button', { className: 'bo-ghost', type: 'button', textContent: text, onclick: action }); };
      var act = function (b, done) { return function () { b.who = p.who; call(b).then(function () { toast(done); load(); }).catch(function (e) { toast(e.message, true); }); }; };
      var tools = el('td', {}, [
        p.muted > now ? btn('Unmute', act({ action: 'mute', minutes: 0 }, 'Unmuted ' + p.name)) : btn('Mute 1 h', act({ action: 'mute', minutes: 60 }, 'Muted ' + p.name + ' for an hour')),
        p.muted > now ? '' : btn('Mute 24 h', act({ action: 'mute', minutes: 1440 }, 'Muted ' + p.name + ' for a day')),
        btn(p.banned ? 'Unban' : 'Ban', act({ action: 'ban', on: !p.banned }, (p.banned ? 'Unbanned ' : 'Banned ') + p.name)),
        btn(p.role === 'desk' ? 'Make member' : 'Make desk', act({ action: 'role', role: p.role === 'desk' ? 'member' : 'desk' }, p.name + ' is now ' + (p.role === 'desk' ? 'a member' : 'desk'))),
      ]);
      return el('tr', {}, [el('td', { textContent: p.name }), el('td', { textContent: p.role === 'desk' ? 'Desk' : 'Member' }), el('td', { textContent: String(p.posts) }), el('td', { textContent: ago(p.seen) }), el('td', { textContent: status }), tools]);
    }));
  }

  addEventListener('DOMContentLoaded', function () {
    var form = $('#chat-conf'); if (!form) return;
    form.onsubmit = function (e) {
      e.preventDefault();
      var channels = {};
      form.querySelectorAll('select[name^="mode-"]').forEach(function (s) { var id = s.name.slice(5); channels[id] = { mode: s.value, slow: +form.querySelector('[name="slow-' + id + '"]').value || 0 }; });
      call({ action: 'conf', channels: channels, words: form.words.value }).then(function () { toast('Chat settings saved'); load(); }).catch(function (er) { toast(er.message, true); });
    };
    $('#chat-refresh').onclick = load;
    document.querySelector('.bo-tabs button[data-tab="chat"]').addEventListener('click', load);
  });
})();
