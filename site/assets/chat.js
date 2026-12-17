// Ryuu Capital (Epic 4, 2026-12-15): the Member Desk Chat page (/chat). The terminal's Chat tab (src/app/chat/) is the same chat in the
// terminal's languages. Polls /api/chat every few seconds while the page is on screen. Every message is set as text, never as HTML.
(function () {
  'use strict';
  var root = document.querySelector('[data-chat]'); if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  var el = function (tag, props, kids) { var e = document.createElement(tag); if (props) Object.keys(props).forEach(function (k) { if (k === 'cls') e.className = props[k]; else e[k] = props[k]; }); (kids || []).forEach(function (k) { if (k != null && k !== '') e.append(k); }); return e; };
  var READ = 'ryuu-chat-read', POLL = 4000, HIDDEN_POLL = 20000;
  // 2026-12-17 notifications (Office switch flag_chatnotify): the same keys as the terminal's Chat tab (src/app/chat/notify.ts), so a channel muted
  // or an alert shown in one is muted or shown in both. Sound and browser alerts are off until the member turns them on.
  var PREFS = 'ryuu-chat-prefs', ALERTED = 'ryuu-chat-alerted';
  var getKey = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var setKey = function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  var prefs = function () { var o = {}; try { o = JSON.parse(getKey(PREFS) || '{}') || {}; } catch (e) { /* bad value */ } return { muted: Array.isArray(o.muted) ? o.muted.filter(function (x) { return typeof x === 'string'; }) : [], sound: o.sound === true, desktop: o.desktop === true }; };
  var savePrefs = function (p) { setKey(PREFS, JSON.stringify(p)); };
  var badgeText = function (n) { return n <= 0 ? '' : n > 99 ? '99+' : String(n); };
  var CARD_TFS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w'];
  var RC = function () { return /(?<![\p{L}\p{N}])[Rr][EeCc]\s+([A-Za-z0-9]{2,12})\s+([0-9]{1,2}[mhdwMH])(?![\p{L}\p{N}])/gu; };
  var state = { ch: localStorage.getItem('ryuu-chat-ch') || 'general-desk', me: null, channels: [], last: 0, first: 0, more: false, reply: null, heads: {}, mentions: [], timer: 0, busy: false, ids: new Set(), notify: false, counts: {}, hiddenAt: 0, title: document.title };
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
  function body(text, at) {
    var out = [], re = /(@[\p{L}\p{N}._-]+(?: [0-9a-f]{4}\b)?)|\[([A-Z0-9]{2,12})(?: · ([0-9]{1,2}[smhdwM]))?\]|(?<![\p{L}\p{N}])[Rr][EeCc]\s+([A-Za-z0-9]{2,12})\s+([0-9]{1,2}[mhdwMH])(?![\p{L}\p{N}])/gu, i = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > i) out.push(text.slice(i, m.index));
      var tf = m[5] ? m[5].replace(/H$/, 'h').replace(/M$/, 'm') : '';
      if (m[4] && CARD_TFS.indexOf(tf) >= 0) out.push(card(m[4].toUpperCase(), tf, true, at));
      else if (m[4]) out.push(m[0]);
      else if (m[1]) out.push(el('span', { cls: 'ch-at' + (state.me && m[1].toLowerCase() === '@' + state.me.name.toLowerCase() ? ' me' : ''), textContent: m[1] }));
      else out.push(el('a', { cls: 'ch-chip', href: '/terminal/?coin=' + encodeURIComponent(m[2]), textContent: m[2] + (m[3] ? ' · ' + m[3] : ''), title: 'Open ' + m[2] + ' in the terminal' }));
      i = re.lastIndex;
    }
    if (i < text.length) out.push(text.slice(i));
    return out;
  }

  /**
   * The chart picture for `re BTC 5m` (the same as the terminal's, src/app/chat/live-card.ts): up to 120 candles from the exchange's free public
   * candles with a price scale, time axis, volume, the high and the low marked and a last-price tag. In a sent message it is the chart as it was
   * when the message was posted; while writing, it is the chart now, refreshed every 15 s.
   */
  var candleCache = {};
  function candles(coin, tf, end) {
    var key = coin + ':' + tf + ':' + (end || 'now'), hit = candleCache[key];
    if (hit && (end || Date.now() - hit.at < 15000)) return hit.p;
    var get = function (base) { return fetch(base + '?symbol=' + encodeURIComponent(coin) + 'USDT&interval=' + tf + '&limit=120' + (end ? '&endTime=' + end : '')).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
    var p = get('https://fapi.binance.com/fapi/v1/klines').catch(function () { return get('https://api.binance.com/api/v3/klines'); })
      .then(function (rows) { if (!rows.length) throw new Error('empty'); return rows.map(function (k) { return { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }; }); });
    candleCache[key] = { at: Date.now(), p: p };
    p.catch(function () { delete candleCache[key]; });
    return p;
  }
  var fmtPrice = function (n) { return n >= 1000 ? n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : n >= 1 ? n.toFixed(3) : n.toPrecision(4); };
  var niceStep = function (span, n) { var raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; };
  var clock = function (ms) { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); };
  function drawChart(canvas, list, tf) {
    var dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth || 320, h = canvas.clientHeight || 180;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    var g = canvas.getContext('2d'); if (!g || !list.length) return;
    g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    var up = '#16c784', down = '#ea3943', ink = '#8b93a5', grid = 'rgba(255,255,255,0.06)', small = w < 360;
    g.font = (small ? 9 : 10) + 'px ui-monospace, SFMono-Regular, Menlo, monospace';
    var hi = -Infinity, lo = Infinity, hiAt = 0, loAt = 0, maxV = 0;
    list.forEach(function (b, i) { if (b.h > hi) { hi = b.h; hiAt = i; } if (b.l < lo) { lo = b.l; loAt = i; } maxV = Math.max(maxV, b.v); });
    var axis = Math.ceil(g.measureText(fmtPrice(hi)).width) + 12, timeH = 16, top = 6;
    var plotW = w - axis, plotH = h - timeH - top, volH = plotH * 0.16, priceH = plotH - volH - 2;
    var pad = (hi - lo || hi * 0.01) * 0.1, pHi = hi + pad, pLo = lo - pad;
    var y = function (v) { return top + (pHi - v) / (pHi - pLo) * priceH; };
    var step = niceStep(pHi - pLo, small ? 4 : 6), v, yy;
    g.textBaseline = 'middle'; g.textAlign = 'left';
    for (v = Math.ceil(pLo / step) * step; v <= pHi; v += step) {
      yy = Math.round(y(v)) + 0.5;
      g.strokeStyle = grid; g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke();
      g.fillStyle = ink; g.fillText(fmtPrice(v), plotW + 6, yy);
    }
    var n = list.length, sx = plotW / n, body = Math.max(1, Math.min(9, sx * 0.62)), base = top + plotH;
    list.forEach(function (b, i) {
      var x = i * sx + sx / 2, col = b.c >= b.o ? up : down, vh = maxV ? b.v / maxV * volH : 0;
      g.globalAlpha = 0.35; g.fillStyle = col; g.fillRect(x - body / 2, base - vh, body, vh);
      g.globalAlpha = 1; g.strokeStyle = col;
      g.beginPath(); g.moveTo(Math.round(x) + 0.5, y(b.h)); g.lineTo(Math.round(x) + 0.5, y(b.l)); g.stroke();
      var t2 = y(Math.max(b.o, b.c)); g.fillRect(x - body / 2, t2, body, Math.max(1, y(Math.min(b.o, b.c)) - t2));
    });
    var daily = /[dw]$/.test(tf), every = Math.max(1, Math.ceil(n / (small ? 4 : 6)));
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = ink;
    for (var i = every - 1; i < n; i += every) {
      var x = i * sx + sx / 2;
      g.strokeStyle = grid; g.beginPath(); g.moveTo(Math.round(x) + 0.5, top); g.lineTo(Math.round(x) + 0.5, base); g.stroke();
      if (x > 18 && x < plotW - 18) g.fillText(daily ? new Date(list[i].t).toLocaleDateString([], { day: 'numeric', month: 'short' }) : clock(list[i].t), x, h - 4);
    }
    var mark = function (i, price, above) {
      var x = i * sx + sx / 2, yy = y(price), tx = Math.min(Math.max(x, 26), plotW - 26);
      g.fillStyle = '#e6e8ee'; g.beginPath();
      if (above) { g.moveTo(x - 3, yy - 9); g.lineTo(x + 3, yy - 9); g.lineTo(x, yy - 4); } else { g.moveTo(x - 3, yy + 9); g.lineTo(x + 3, yy + 9); g.lineTo(x, yy + 4); }
      g.fill(); g.textAlign = 'center'; g.textBaseline = above ? 'bottom' : 'top';
      g.fillText(fmtPrice(price), tx, above ? yy - 10 : yy + 10);
    };
    mark(hiAt, hi, true); mark(loAt, lo, false);
    var last = list[n - 1], ly = Math.round(y(last.c)) + 0.5, lc = last.c >= last.o ? up : down;
    g.strokeStyle = lc; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, ly); g.lineTo(plotW, ly); g.stroke(); g.setLineDash([]);
    g.fillStyle = lc; g.fillRect(plotW + 1, ly - 7, axis - 1, 14);
    g.fillStyle = '#0b0e14'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(fmtPrice(last.c), plotW + 5, ly);
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.textBaseline = 'bottom'; g.font = '500 ' + (small ? 10 : 11) + 'px system-ui, sans-serif';
    g.fillText('Ryuu Capital', 6, base - volH - 4);
  }
  function card(coin, tf, link, at) {
    var canvas = el('canvas', { cls: 'ch-card-c' }), price = el('span', { cls: 'ch-card-p', textContent: '…' }), change = el('span', { cls: 'ch-card-d' });
    var stamp = el('time', { cls: 'ch-card-t', textContent: at ? clock(at) : 'Live' });
    var box = el(link ? 'a' : 'div', link ? { cls: 'ch-card', href: '/terminal/?coin=' + encodeURIComponent(coin), title: 'Open ' + coin + ' in the terminal' } : { cls: 'ch-card now' },
      [el('header', {}, [el('b', { textContent: coin + 'USDT · ' + tf + ' · BINANCE' }), price, change]), canvas, stamp]);
    var timer = 0, list = [];
    function paint() {
      if (!box.isConnected) { clearInterval(timer); return; }
      candles(coin, tf, at).then(function (rows) {
        list = rows; var last = rows[rows.length - 1], first = rows[0];
        box.classList.remove('bad'); price.textContent = fmtPrice(last.c);
        var pct = (last.c / first.o - 1) * 100; change.textContent = (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%'; change.className = 'ch-card-d ' + (pct >= 0 ? 'up' : 'down');
        drawChart(canvas, rows, tf);
      }).catch(function () { box.classList.add('bad'); price.textContent = 'No chart for ' + coin; change.textContent = ''; });
    }
    if (window.ResizeObserver) new ResizeObserver(function () { if (list.length) drawChart(canvas, list, tf); }).observe(canvas);
    requestAnimationFrame(function () { paint(); if (!at) timer = setInterval(function () { if (!box.isConnected) clearInterval(timer); else if (!document.hidden) paint(); }, 15000); });
    return box;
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
        el('p', {}, body(m.body, m.at)), tools]);
  }

  function canPost() { var c = channel(); return !!(c && c.canPost && state.me && !state.me.banned && state.me.role !== 'review'); }
  function channel() { return state.channels.filter(function (c) { return c.id === state.ch; })[0]; }

  function paintChannels() {
    var r = read(), p = prefs();
    $('[data-channels]').replaceChildren.apply($('[data-channels]'), state.channels.map(function (c) {
      var unread = (state.heads[c.id] || 0) > (r[c.id] || 0) && c.id !== state.ch, at = state.mentions.indexOf(c.id) >= 0 && c.id !== state.ch;
      var n = state.notify && c.id !== state.ch ? state.counts[c.id] || 0 : 0, quiet = state.notify && p.muted.indexOf(c.id) >= 0;
      return el('button', { type: 'button', cls: 'ch-chan' + (c.id === state.ch ? ' on' : '') + (unread ? ' unread' : '') + (at ? ' at' : '') + (quiet ? ' quiet' : ''), title: quiet ? 'Muted' : '', onclick: function () { open(c.id); } },
        [el('span', { textContent: '# ' + c.id }), c.mode !== 'open' ? el('small', { textContent: c.mode === 'readonly' ? 'read-only' : 'locked' }) : '', at ? el('i', { textContent: '@' }) : n ? el('i', { cls: 'ch-n', textContent: badgeText(n) }) : unread ? el('i', { textContent: '•' }) : '']);
    }));
    // The tab title counts what is unread in channels that are not muted, like a chat app's tab.
    var total = 0; if (state.notify) Object.keys(state.counts).forEach(function (ch) { if (ch !== state.ch && p.muted.indexOf(ch) < 0) total += state.counts[ch]; });
    document.title = (total ? '(' + badgeText(total) + ') ' : '') + state.title;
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
    state.notify = !!j.notify; $('[data-gear]').hidden = !state.notify; if (!state.notify) $('[data-menu]').hidden = true;
    state.counts = j.counts || {};
    // First visit: what is already there counts as read, and pop-ups start from now.
    if (getKey(READ) === null) setKey(READ, JSON.stringify(state.heads));
    var newest = Math.max.apply(null, [0].concat(Object.keys(state.heads).map(function (k) { return state.heads[k]; })));
    if (getKey(ALERTED) === null) setKey(ALERTED, String(newest)); else if (state.notify) alertOn(j.alerts || []);
  }

  var notifyParams = function () { var r = read(); return '&read=' + encodeURIComponent(Object.keys(r).filter(function (k) { return r[k] > 0; }).map(function (k) { return k + ':' + r[k]; }).join(',')) + '&alerts=' + (Number(getKey(ALERTED)) || 0); };

  function chime() {
    try { var ac = new AudioContext(), o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.08, ac.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.25); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.3); o.onended = function () { ac.close(); }; } catch (e) { /* no audio */ }
  }

  /** Pop-ups (and a browser alert while the page is in the background) for mentions of me and replies to me. */
  function alertOn(list) {
    var shown = Number(getKey(ALERTED)) || 0, top = shown, fresh = [];
    list.forEach(function (a) { if (a.id > top) top = a.id; if (a.id > shown && !(a.ch === state.ch && !document.hidden)) fresh.push(a); });
    if (top > shown) setKey(ALERTED, String(top));
    if (!fresh.length) return;
    var p = prefs(), box = document.querySelector('[data-toasts]');
    fresh.slice(-3).forEach(function (a) {
      var title = a.name + (a.kind === 'reply' ? ' replied to you in #' : ' mentioned you in #') + a.ch;
      var go = function () { if (state.ch !== a.ch) open(a.ch); };
      var t = el('button', { type: 'button', cls: 'ch-toast', onclick: function () { t.remove(); go(); } }, [el('b', { textContent: title }), el('span', { textContent: a.body })]);
      box.append(t); setTimeout(function () { t.remove(); }, 9000);
      if (p.desktop && document.hidden && window.Notification && Notification.permission === 'granted') {
        try { var n = new Notification(title, { body: a.body, tag: 'ryuu-chat-' + a.id, icon: '/favicon-32.png' }); n.onclick = function () { window.focus(); go(); n.close(); }; } catch (e) { /* not allowed here */ }
      }
    });
    while (box.childElementCount > 3) box.firstElementChild.remove();
    if (p.sound) chime();
  }

  /** The Alerts menu: mute this channel, sound, browser alerts, mark all read. */
  function paintMenu() {
    var p = prefs(), muted = p.muted.indexOf(state.ch) >= 0, menu = $('[data-menu]');
    var blocked = window.Notification && Notification.permission === 'denied';
    var item = function (label, on, run) {
      return el('button', { type: 'button', role: 'menuitem', cls: 'ch-mi' + (on ? ' on' : ''), onclick: function () { Promise.resolve(run()).then(function () { paintMenu(); paintChannels(); }); } },
        [el('span', { textContent: label }), on === null ? '' : el('i', { textContent: on ? 'On' : 'Off' })]);
    };
    menu.replaceChildren(
      item((muted ? 'Unmute #' : 'Mute #') + state.ch, null, function () { savePrefs({ muted: muted ? p.muted.filter(function (c) { return c !== state.ch; }) : p.muted.concat(state.ch), sound: p.sound, desktop: p.desktop }); }),
      item('Sound for mentions and replies', p.sound, function () { savePrefs({ muted: p.muted, sound: !p.sound, desktop: p.desktop }); if (!p.sound) chime(); }),
      item('Browser alerts when this tab is in the background', p.desktop && !blocked, function () {
        if (p.desktop) { savePrefs({ muted: p.muted, sound: p.sound, desktop: false }); return; }
        if (!window.Notification) { say('This browser cannot show alerts.', true); return; }
        return (Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(Notification.permission)).then(function (a) {
          if (a === 'granted') savePrefs({ muted: p.muted, sound: p.sound, desktop: true }); else say('Alerts are blocked for this site in your browser settings.', true);
        });
      }),
      item('Mark all read', null, function () { var r = read(); Object.keys(state.heads).forEach(function (k) { r[k] = Math.max(r[k] || 0, state.heads[k]); }); setKey(READ, JSON.stringify(r)); state.counts = {}; state.mentions = []; menu.hidden = true; $('[data-gear]').setAttribute('aria-expanded', 'false'); }),
      el('p', { cls: 'ch-mnote', textContent: 'Muted channels add nothing to the unread count; mentions and replies still reach you.' }));
  }

  function open(ch) {
    state.ch = ch; try { localStorage.setItem('ryuu-chat-ch', ch); } catch (e) { /* private mode */ }
    state.last = 0; state.first = 0; state.ids = new Set(); state.reply = null; setReply(null);
    $('[data-feed]').replaceChildren(el('p', { cls: 'ch-empty', textContent: 'Loading…' }));
    load('start');
  }

  function load(mode) {
    var q = 'ch=' + encodeURIComponent(state.ch) + '&since=' + minRead() + notifyParams();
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
      if (state.last) { markRead(state.ch, state.last); delete state.counts[state.ch]; }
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
      t.value = ''; setReply(null); count(); preview(); return load(state.last ? 'poll' : 'start');
    }).catch(function (e) { say(e.message, true); }).then(function () { state.busy = false; });
  }
  /** Live chart cards being written show above the box before they are sent. */
  var previewKey = '';
  function preview() {
    var t = $('[data-text]'), re = RC(), m, list = [];
    while ((m = re.exec(t.value)) && list.length < 3) { var tf = m[2].replace(/H$/, 'h').replace(/M$/, 'm'); if (CARD_TFS.indexOf(tf) >= 0) list.push([m[1].toUpperCase(), tf]); }
    var key = list.join(','); if (key === previewKey) return; previewKey = key;
    var box = $('[data-preview]'); box.replaceChildren.apply(box, list.map(function (c) { return card(c[0], c[1], false); }));
  }
  function count() { var t = $('[data-text]'); $('[data-count]').textContent = t.value.length > 800 ? t.value.length + ' / 1000' : ''; }

  $('[data-text]').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $('[data-text]').addEventListener('input', function () { count(); preview(); });
  $('[data-gear]').onclick = function () { var m = $('[data-menu]'); m.hidden = !m.hidden; this.setAttribute('aria-expanded', String(!m.hidden)); if (!m.hidden) paintMenu(); };
  $('[data-send]').onclick = send;
  $('[data-feed]').addEventListener('scroll', function () { var f = $('[data-feed]'); if (f.scrollTop < 40 && state.more && !state.busy && state.first) { state.more = false; load('top'); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.last) load('poll'); });
  open(state.ch);
  state.timer = setInterval(function () {
    if (state.busy) return;
    if (!document.hidden) { load(state.last ? 'poll' : 'start'); return; }
    // In the background: a light check every 20 s, only for a member who turned browser alerts on.
    if (state.notify && prefs().desktop && Date.now() - state.hiddenAt > HIDDEN_POLL) { state.hiddenAt = Date.now(); api('heads=1&since=' + minRead() + notifyParams()).then(function (j) { take(j); paintChannels(); }).catch(function () { /* next time */ }); }
  }, POLL);
})();
