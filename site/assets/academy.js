// Ryuu Academy page: lessons with progress, tools (calculators) and a trade journal (in the member's account since sprint 4). Ryuu Capital, 2026-12-05.
(function () {
  var L = window.RYUU_LESSONS || [], G = window.RYUU_GLOSSARY || [];
  var DONE = 'ryuu-academy-done', JOURNAL = 'ryuu-academy-journal';
  var main = document.getElementById('main'), list = document.getElementById('list');
  var load = function (k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  var save = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var done = load(DONE, {});
  // Directive 11 §4: each module's walkthrough (walkthroughs.js) and the owner's video for it, set in the back office (Site tab) and read
  // from /api/site. A lesson with no video shows only the walkthrough: nothing is shown as coming that is not there.
  var MOD = { 'Foundations': 'foundations', 'Reading the terminal': 'terminal', 'Auction theory': 'auction', 'Indicators': 'indicators', 'Risk and process': 'risk', 'Setups and playbooks': 'setups', 'Institutional indicators': 'institutional', 'Execution': 'terminal' };
  // Lessons folded into others (2026-12-21): an old link opens the lesson that holds them now.
  var MOVED = { quant: 'evidence', riskrails: 'psychology' };
  var videos = {};
  var siteFlags = {};
  // Directive 21 §6.3: the owner's Academy editor (Back Office, Academy): per lesson a title, a plain-English note, a narrated video with its
  // captions (.vtt), and Published or Draft. Drafts are shown to the owner only, marked DRAFT.
  var cms = {}, isOwner = false;
  var videoSite = fetch('/api/site').then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { videos = j.videos || {}; siteFlags = j.flags || {}; cms = j.academy || {}; }).catch(function () {});
  var ownerCheck = fetch('/api/account', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (a) { isOwner = !!(a && a.owner); }).catch(function () {});
  var ALL = L.slice();
  function applyCms() {
    L = ALL.filter(function (l) { var c = cms[l.id]; return !(c && c.status === 'draft') || isOwner; }).map(function (l) {
      var c = cms[l.id]; if (!c) return l;
      var o = Object.assign({}, l); if (c.title) o.title = c.title; o.note = c.note || ''; o.vtt = c.vtt || ''; o.draft = c.status === 'draft'; if (c.video) o.video = c.video; return o;
    });
  }
  /** An embeddable player for an MP4, YouTube, Loom or Cloudflare Stream link; '' for anything else. */
  function player(url, vtt) {
    var u; try { u = new URL(url, location.origin); } catch (e) { return ''; }
    if (u.protocol !== 'https:' && u.origin !== location.origin) return '';
    var host = u.hostname.replace(/^www\./, ''), id, frame = function (src) { return '<div class="vid"><iframe src="' + esc(src) + '" title="Video lesson" loading="lazy" allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>'; };
    var track = ''; try { if (vtt) { var t = new URL(vtt, location.origin); if (t.protocol === 'https:' || t.origin === location.origin) track = '<track kind="captions" srclang="en" label="English" src="' + esc(t.href) + '" default>'; } } catch (e) { /* no captions */ }
    if (/\.mp4$/i.test(u.pathname)) return '<div class="vid"><video src="' + esc(u.href) + '" controls preload="metadata" playsinline>' + track + '</video></div>';
    if (host === 'youtu.be') id = u.pathname.slice(1); else if (/(^|\.)youtube\.com$/.test(host)) id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)/) || [])[1];
    if (id && /^[\w-]{6,20}$/.test(id)) return frame('https://www.youtube-nocookie.com/embed/' + id + '?rel=0');
    var loom = host === 'loom.com' && u.pathname.match(/^\/(?:share|embed)\/([0-9a-f]{20,40})/);
    if (loom) return frame('https://www.loom.com/embed/' + loom[1]);
    var cf = (host === 'videodelivery.net' || host === 'iframe.videodelivery.net' || /\.cloudflarestream\.com$/.test(host)) && u.pathname.match(/^\/([0-9a-f]{32})/);
    if (cf) return frame(/\.cloudflarestream\.com$/.test(host) ? 'https://' + host + '/' + cf[1] + '/iframe' : 'https://iframe.videodelivery.net/' + cf[1]);
    return '';
  }
  function media(key, lessonId) {
    var v = player(videos[lessonId] || videos[key] || '');
    return (v ? '<div class="vid-block"><span class="eyebrow">Video lesson</span>' + v + '</div>' : '') + '<div class="walk" data-walk="' + key + '"></div>';
  }
  function mountMedia() { if (window.RyuuWalk) window.RyuuWalk.scan(main); }
  // Ryuu Capital (2026-12-06): the animated illustration at the top of each lesson (sims.js), and a usage ping per lesson opened or studied.
  var SIM = { market: 'book', perps: 'book', liquidations: 'risk', heatmap: 'heatmap', orderflow: 'heatmap', profile: 'profile', auction: 'profile', vwap: 'rsi', sessions: 'profile', indicators: 'rsi', sizing: 'risk', expectancy: 'replay', playbook: 'replay', lob: 'heatmap', amtvwap: 'profile', sfp: 'replay', sfpfvg: 'replay', structure: 'replay' };
  var ping = function (lessonId, studied) {
    var send = function () { if (window.ryuuPing) window.ryuuPing({ page: 'academy', lesson: lessonId, done: !!studied }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', send); else send();   // site.js (deferred) defines ryuuPing
  };


  // Directive 20 §5.3 (2026-12-08): the Socratic drill. Astraeus asks about the open lesson one question at a time and helps the member reason
  // to the answer (functions/api/ai.js, mode "tutor"). Each reply counts toward the member's Astraeus questions for the day. The owner turns
  // it on or off in the back office (Site tab, "Socratic drill"); before Astraeus launches only the owner can use it.
  var aiState = fetch('/api/ai', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  function lessonText(l) {
    var d = document.createElement('div'); d.innerHTML = l.body;
    return l.lead + '\n\n' + d.textContent.replace(/\n{3,}/g, '\n\n').trim() + '\n\nCheck questions:\n' + l.quiz.map(function (q, i) { return (i + 1) + '. ' + q.q + '\n   Answer: ' + q.a; }).join('\n');
  }
  function said(text) {   // **bold** and bullets, from text nodes only
    var box = document.createElement('div'), ul = null;
    text.split('\n').forEach(function (raw) {
      var line = raw.trim(); if (!line) { ul = null; return; }
      var bullet = /^[-*•]\s+/.test(line), node = document.createElement(bullet ? 'li' : 'p');
      line.replace(/^[-*•]\s+/, '').replace(/^#+\s*/, '').split(/(\*\*[^*]+\*\*)/).forEach(function (bit) {
        if (/^\*\*[^*]+\*\*$/.test(bit)) { var b = document.createElement('b'); b.textContent = bit.slice(2, -2); node.appendChild(b); } else node.appendChild(document.createTextNode(bit));
      });
      if (bullet) { if (!ul) { ul = document.createElement('ul'); box.appendChild(ul); } ul.appendChild(node); } else { ul = null; box.appendChild(node); }
    });
    return box;
  }
  function drill(l) {
    var box = document.getElementById('drill'); if (!box) return;
    Promise.all([videoSite, aiState]).then(function (r) {
      var st = r[1] || {}, flag = siteFlags.drill || 'everyone';
      if (flag === 'off' || (flag === 'owner' && !st.owner) || !document.getElementById('drill')) return;
      var turns = [], busy = false;
      box.hidden = false;
      box.innerHTML = '<span class="eyebrow">Socratic drill</span><h3>Drill this lesson with Astraeus</h3>' +
        '<p class="fine">Astraeus asks one question at a time and helps you reason your way to the answer, from the idea to reading it on a chart. Each reply counts toward your Astraeus questions for the day.</p>' +
        '<div class="drill-log" role="log" aria-live="polite"></div>' +
        '<form class="drill-form" hidden><textarea rows="2" maxlength="2000" placeholder="Your answer…" aria-label="Your answer"></textarea><button class="btn btn-primary btn-sm" type="submit">Answer</button></form>' +
        '<p class="drill-row"><button class="btn btn-primary btn-sm" type="button" data-go>Start the drill</button> <span class="fine drill-note"></span></p>';
      var log = box.querySelector('.drill-log'), form = box.querySelector('form'), input = form.querySelector('textarea'), go = box.querySelector('[data-go]'), noteEl = box.querySelector('.drill-note');
      var note = function (t) { noteEl.textContent = t || ''; };
      if (!st.live) { go.disabled = true; note(st.member ? 'Opens when Astraeus launches.' : 'For members: sign in to drill.'); return; }
      var bubble = function (role, text) { var m = document.createElement('div'); m.className = 'drill-msg ' + role; if (role === 'user') m.textContent = text; else m.appendChild(said(text)); log.appendChild(m); m.scrollIntoView({ block: 'nearest' }); return m; };
      function send(text) {
        if (busy) return; busy = true; note('Astraeus is thinking…');
        turns.push({ role: 'user', content: text });
        if (text !== 'Start the drill.') bubble('user', text);
        var out = bubble('assistant', '…'), answer = '';
        fetch('/api/ai', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: turns.slice(-10), mode: 'tutor', lesson: { id: l.id, title: l.title, text: lessonText(l) } }) })
          .then(function (res) {
            if (!res.ok || !res.body) return res.json().catch(function () { return {}; }).then(function (e) { throw new Error(e.error || 'Astraeus could not answer just now. Try again.'); });
            var reader = res.body.getReader(), dec = new TextDecoder(), buf = '';
            var pump = function () {
              return reader.read().then(function (x) {
                if (x.done) return;
                buf += dec.decode(x.value, { stream: true });
                var parts = buf.split('\n\n'); buf = parts.pop();
                parts.forEach(function (part) {
                  var ev = 'message', data = '';
                  part.split('\n').forEach(function (line) { if (line.indexOf('event:') === 0) ev = line.slice(6).trim(); else if (line.indexOf('data:') === 0) data += line.slice(5).trim(); });
                  var d; try { d = JSON.parse(data); } catch (e) { return; }
                  if (ev === 'text' && d.t) { answer += d.t; out.replaceChildren(said(answer)); }
                  else if (ev === 'done' && typeof d.left === 'number') note(d.left + ' Astraeus questions left today.');
                  else if (ev === 'error') note(d.error || 'Astraeus could not answer just now.');
                });
                return pump();
              });
            };
            return pump();
          })
          .then(function () { if (answer) turns.push({ role: 'assistant', content: answer }); else { out.remove(); turns.pop(); } if (noteEl.textContent === 'Astraeus is thinking…') note(''); })
          .catch(function (e) { out.remove(); turns.pop(); note(e.message); })
          .then(function () { busy = false; form.hidden = false; go.textContent = 'Start again'; input.focus(); });
      }
      go.onclick = function () { turns = []; log.innerHTML = ''; send('Start the drill.'); };
      form.onsubmit = function (e) { e.preventDefault(); var t = input.value.trim(); if (!t) return; input.value = ''; send(t); };
      input.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
    });
  }

  function progress() {
    var n = L.filter(function (l) { return done[l.id]; }).length;
    document.getElementById('bar').style.width = (L.length ? n / L.length * 100 : 0) + '%';
    document.getElementById('progress-text').textContent = n + ' of ' + L.length + ' lessons studied';
    var mn = document.getElementById('menu-n'); if (mn) mn.textContent = n + '/' + L.length;
  }

  function renderList(current) {
    var html = '', mod = '';
    L.forEach(function (l, i) {
      if (l.module !== mod) { mod = l.module; html += '<h5>' + esc(mod) + '</h5>'; }
      html += '<a href="#learn/' + l.id + '"' + (l.id === current ? ' aria-current="page"' : '') + '><span class="tick">' + (done[l.id] ? '✓' : '') + '</span><span>' + (i + 1) + '. ' + esc(l.title) + '</span></a>';
    });
    list.innerHTML = html; list.hidden = false;
  }

  // The check questions (2026-12-21): three choices each, marked on the press, with the explanation and a score. The right choice is first in
  // the data; its place on the page is fixed per question, so it does not move between visits. The best score is kept in this browser.
  var SCORES = 'ryuu-academy-scores', scores = load(SCORES, {});
  function mixed(l, i) { var n = l.id.length * 5 + i * 7 + l.id.charCodeAt(0), o = l.quiz[i].o.map(function (t, k) { return { t: t, right: k === 0 }; }); return [[0, 1, 2], [1, 0, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0]][n % 6].map(function (k) { return o[k]; }); }
  // Chart pictures for the check questions: drawn, with invented numbers, so nothing to download and sharp at any size. The label tells a
  // screen reader what is drawn, not what it means.
  var PICS = {
    pulled: function () {
      var mins = ['14:00', '14:01', '14:02', '14:03', '14:04', '14:05'], bid = [6, 6, 6, 1, 0, 0], sold = [0, 0, 0, 0, 1, 0], px = [99985, 99970, 99945, 99915, 99885, 99855];   // px at mid-minute: it reaches 99,900 as 14:04 begins
      var X = function (i) { return 62 + i * 47; }, Y = function (p) { return 30 + (100000 - p) * 0.72; }, out = '';
      var t = function (x, y, s, a, c) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || 'start') + '"' + (c ? ' fill="' + c + '"' : '') + '>' + s + '</text>'; };
      [100000, 99950, 99900, 99850].forEach(function (p) { out += t(56, Y(p) + 4, p.toLocaleString('en-US'), 'end') + '<path d="M62 ' + Y(p) + 'H344" stroke="#23282D"/>'; });
      bid.forEach(function (b, i) { if (b) out += '<rect x="' + (X(i) + 1) + '" y="' + (Y(99900) - 6) + '" width="45" height="12" fill="#F0A030" opacity="' + (b > 3 ? 0.95 : 0.2) + '"/>'; });
      out += '<polyline fill="none" stroke="#E6E8E9" stroke-width="2" points="' + px.map(function (p, i) { return (X(i) + 23) + ',' + Y(p); }).join(' ') + '"/>' + t(X(1) + 34, Y(99970) - 2, 'Price', '', '#E6E8E9');
      out += t(8, 172, 'Bid left at 99,900 (end of minute)') + t(8, 212, 'Sold into it (during the minute)');
      mins.forEach(function (m, i) { var c = X(i) + 23; out += t(c, 190, bid[i] ? '$' + bid[i] + 'M' : '0', 'middle', '#F0A030') + t(c, 230, sold[i] ? '$' + sold[i] + 'M' : '0', 'middle', '#E05252') + t(c, 252, m, 'middle'); });
      return '<figure class="q-pic"><svg viewBox="0 0 348 260" role="img" aria-label="Price falls from 99,985 at 14:00 to 99,855 at 14:05 and passes 99,900 as 14:04 begins. The bid left at 99,900 at the end of each minute is $6M until 14:02, $1M at 14:03, then 0. Sold into it: nothing until 14:03, $1M at 14:04, then nothing.">' + out + '</svg><figcaption>Illustration, invented numbers. Bright band: more size resting.</figcaption></figure>';
    }
  };
  function quizHtml(l) {
    return '<div class="quiz" id="quiz">' + l.quiz.map(function (q, i) {
      return '<fieldset class="q" data-q="' + i + '"><legend>' + (i + 1) + '. ' + esc(q.q) + '</legend>' + (q.pic && PICS[q.pic] ? PICS[q.pic]() : '') + mixed(l, i).map(function (o) { return '<button type="button" class="q-o"' + (o.right ? ' data-right' : '') + '>' + esc(o.t) + '</button>'; }).join('') + '<p class="q-a" role="status"></p></fieldset>';
    }).join('') + '<p class="q-score" role="status"></p></div>';
  }
  function mountQuiz(l) {
    var box = document.getElementById('quiz'); if (!box) return;
    var total = l.quiz.length, right = 0, answered = 0, line = box.querySelector('.q-score');
    var best = function () { return scores[l.id] ? 'Best so far: ' + Math.min(scores[l.id].right, total) + ' of ' + total + '.' : ''; };
    line.textContent = best();
    box.onclick = function (e) {
      var b = e.target.closest('.q-o'); if (!b || b.disabled) return;
      var f = b.closest('.q'), ok = b.hasAttribute('data-right');
      f.querySelectorAll('.q-o').forEach(function (x) { x.setAttribute('aria-disabled', 'true'); x.classList.toggle('right', x.hasAttribute('data-right')); });
      if (f.dataset.done) return; f.dataset.done = '1';
      if (!ok) b.classList.add('wrong');
      f.querySelector('.q-a').textContent = (ok ? 'Right. ' : 'That is not it. ') + l.quiz[+f.dataset.q].a;
      answered++; if (ok) right++;
      if (answered < total) { line.textContent = right + ' right so far, ' + (total - answered) + ' to go.'; return; }
      if (!scores[l.id] || scores[l.id].right < right) { scores[l.id] = { right: right, of: total }; save(SCORES, scores); }
      line.textContent = 'Score: ' + right + ' of ' + total + '. ' + best() + ' ';
      var again = document.createElement('button'); again.type = 'button'; again.className = 'btn btn-ghost btn-sm'; again.textContent = 'Try again';
      again.onclick = function () { box.outerHTML = quizHtml(l); mountQuiz(l); }; line.appendChild(again);
    };
  }

  function lesson(id) {
    id = MOVED[id] || id;
    var i = Math.max(0, L.findIndex(function (l) { return l.id === id; })), l = L[i];
    if (!l) { main.innerHTML = '<p>No lessons yet.</p>'; return; }
    renderList(l.id);
    main.innerHTML = '<article data-id="' + l.id + '">' + media(MOD[l.module] || 'foundations', l.id) + '<span class="eyebrow">' + esc(l.module) + ' · ' + l.minutes + ' min</span><h1>' + esc(l.title) + (l.draft ? ' <small class="draft-tag">DRAFT</small>' : '') + '</h1><p class="lead">' + esc(l.lead) + '</p>' + (l.note ? '<p class="note">' + esc(l.note) + '</p>' : '') + l.body +
      '<div class="practise"><b>Practise in the terminal.</b> ' + esc(l.terminal) + '</div>' +
      '<h3>Check yourself</h3>' + quizHtml(l) +
      '<section class="drill" id="drill" hidden></section>' +
      '<div class="ac-nav"><label><input type="checkbox" id="done"' + (done[l.id] ? ' checked' : '') + '> Studied</label><span>' +
      (i > 0 ? '<a class="btn btn-ghost btn-sm" href="#learn/' + L[i - 1].id + '">← Previous</a> ' : '') +
      (i < L.length - 1 ? '<a class="btn btn-primary btn-sm" href="#learn/' + L[i + 1].id + '">Next →</a>' : '<a class="btn btn-primary btn-sm" href="#tools">Open the tools →</a>') + '</span></div></article>';
    document.getElementById('done').onchange = function (e) { done[l.id] = e.target.checked; save(DONE, done); progress(); renderList(l.id); if (e.target.checked) ping(l.id, true); };
    if (window.RyuuSim) window.RyuuSim.scan(main);
    mountQuiz(l);
    drill(l);
    mountMedia();
    // The owner's video arrives a moment later: put it in when it does (only if this lesson is still open and had none).
    videoSite.then(function () { var art = main.querySelector('article'); if (art && art.dataset.id === l.id && !art.querySelector('.vid-block')) { var v = player(l.video || videos[l.id] || videos[MOD[l.module]] || '', l.vtt); if (v) art.insertAdjacentHTML('afterbegin', '<div class="vid-block"><span class="eyebrow">Video lesson</span>' + v + '</div>'); } });
    ping(l.id, false);
    window.scrollTo({ top: 0 });
  }

  var num = function (id) { return parseFloat(document.getElementById(id).value); };
  var money = function (x) { return '$' + x.toLocaleString('en-US', { maximumFractionDigits: 2 }); };

  function tools() {
    list.hidden = true;
    main.innerHTML = '<h1>Tools</h1><p class="lead">Do the maths before the trade. Nothing here is sent anywhere.</p>' + media('tools', 'tools') + '<div class="tools">' +
      '<div class="tool"><h3>Position size</h3><p class="fine">How big a position risks exactly what you choose.</p>' +
        '<div class="row2"><label>Account ($)<input id="ps-acct" type="number" value="10000"></label><label>Risk per trade (%)<input id="ps-risk" type="number" value="1" step="0.1"></label></div>' +
        '<div class="row2"><label>Entry<input id="ps-entry" type="number" value="60000"></label><label>Stop<input id="ps-stop" type="number" value="59400"></label></div>' +
        '<label>Leverage (×)<input id="ps-lev" type="number" value="10"></label><div class="out" id="ps-out"></div></div>' +
      '<div class="tool"><h3>Liquidation price</h3><p class="fine">Isolated, USDT-margined, fees ignored: an approximation; your exchange shows the exact figure.</p>' +
        '<div class="row2"><label>Side<select id="lq-side"><option value="long">Long</option><option value="short">Short</option></select></label><label>Entry<input id="lq-entry" type="number" value="60000"></label></div>' +
        '<div class="row2"><label>Leverage (×)<input id="lq-lev" type="number" value="10"></label><label>Maintenance margin (%)<input id="lq-mmr" type="number" value="0.5" step="0.05"></label></div><div class="out" id="lq-out"></div></div>' +
      '<div class="tool"><h3>Expectancy</h3><p class="fine">What a set of results is worth per trade, in R.</p>' +
        '<div class="row2"><label>Win rate (%)<input id="ex-win" type="number" value="40"></label><label>Average win (R)<input id="ex-aw" type="number" value="2.5" step="0.1"></label></div>' +
        '<div class="row2"><label>Average loss (R)<input id="ex-al" type="number" value="1" step="0.1"></label><label>Trades<input id="ex-n" type="number" value="100"></label></div><div class="out" id="ex-out"></div></div>' +
      '<div class="tool"><h3>Drawdown recovery</h3><p class="fine">The gain needed to get back after a loss.</p><label>Loss (%)<input id="dd-loss" type="number" value="25"></label><div class="out" id="dd-out"></div></div>' +
      '<div class="tool"><h3>Funding cost</h3><p class="fine">What holding a perp position costs (or earns) in funding.</p>' +
        '<div class="row2"><label>Position ($)<input id="fd-pos" type="number" value="10000"></label><label>Rate per period (%)<input id="fd-rate" type="number" value="0.01" step="0.005"></label></div>' +
        '<div class="row2"><label>Periods per day<select id="fd-per"><option value="3">3 (every 8h)</option><option value="6">6 (every 4h)</option><option value="24">24 (hourly)</option></select></label><label>Days held<input id="fd-days" type="number" value="7"></label></div><div class="out" id="fd-out"></div></div>' +
      '</div>';
    var calc = function () {
      var acct = num('ps-acct'), risk = num('ps-risk') / 100, e = num('ps-entry'), s = num('ps-stop'), lev = num('ps-lev'), d = Math.abs(e - s);
      if (d > 0 && acct > 0) {
        var size = acct * risk / d, notional = size * e, margin = notional / lev, long = s < e, liq = long ? e * (1 - 1 / lev + 0.005) : e * (1 + 1 / lev - 0.005);
        var safe = long ? liq < s : liq > s;
        document.getElementById('ps-out').textContent = 'Risk: ' + money(acct * risk) + '\nSize: ' + size.toFixed(4) + ' coins (' + money(notional) + ')\nMargin at ' + lev + '×: ' + money(margin) + (margin > acct ? '  (more than the account!)' : '') +
          '\nApprox. liquidation: ' + money(liq) + (safe ? '  (beyond the stop: ok)' : '  (inside the stop: lower the leverage)');
      }
      var side = document.getElementById('lq-side').value, le = num('lq-entry'), ll = num('lq-lev'), mmr = num('lq-mmr') / 100;
      if (le > 0 && ll > 0) {
        var lp = side === 'long' ? le * (1 - 1 / ll + mmr) : le * (1 + 1 / ll - mmr);
        document.getElementById('lq-out').textContent = 'Liquidation ≈ ' + money(lp) + '\nDistance: ' + (Math.abs(lp - le) / le * 100).toFixed(2) + '% from entry';
      }
      var w = num('ex-win') / 100, aw = num('ex-aw'), al = num('ex-al'), n = num('ex-n'), ex = w * aw - (1 - w) * al;
      document.getElementById('ex-out').textContent = 'Expectancy: ' + ex.toFixed(3) + 'R per trade\nOver ' + n + ' trades: ' + (ex * n).toFixed(1) + 'R before costs\nBreak-even win rate at this payoff: ' + (al / (aw + al) * 100).toFixed(1) + '%';
      var loss = num('dd-loss') / 100;
      document.getElementById('dd-out').textContent = loss > 0 && loss < 1 ? 'Gain needed: ' + (loss / (1 - loss) * 100).toFixed(1) + '%' : 'Enter a loss between 0 and 100%.';
      var pos = num('fd-pos'), rate = num('fd-rate') / 100, per = num('fd-per'), days = num('fd-days'), cost = pos * rate * per * days;
      document.getElementById('fd-out').textContent = 'Total funding: ' + money(Math.abs(cost)) + ' (' + (cost >= 0 ? 'a long pays, a short receives' : 'a short pays, a long receives') + ')\nAnnualised rate: ' + (rate * per * 365 * 100).toFixed(1) + '%';
    };
    mountMedia();
    main.querySelectorAll('input, select').forEach(function (x) { x.oninput = calc; });
    calc();
  }

  // Sprint 4 §2.4: the journal lives in the member's account (RYUU_DB, /api/me/journal): trades in R, and the Log Setup snapshots the
  // terminal saves (chart picture, price, funding, OI, flow, stress, tags, entry / SL / TP). Trades kept in this browser before are copied in
  // once (the browser's copy stays). If the account cannot be reached, the journal works in this browser as before.
  function journal() {
    list.hidden = true;
    var trades = [], setups = [], remote = false, IMPORTED = 'ryuu-academy-journal-imported';
    var newKey = function (p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
    var api = function (method, key, value) {
      return fetch('/api/me/journal' + (method === 'DELETE' ? '?key=' + encodeURIComponent(key) : ''), { method: method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: method === 'PUT' ? JSON.stringify({ key: key, value: value }) : undefined });
    };
    var stats = function () {
      var n = trades.length; if (!n) return 'No trades yet.';
      var wins = trades.filter(function (t) { return t.r > 0; }), losses = trades.filter(function (t) { return t.r <= 0; });
      var avg = function (a) { return a.length ? a.reduce(function (s, t) { return s + t.r; }, 0) / a.length : 0; };
      var total = trades.reduce(function (s, t) { return s + t.r; }, 0), kept = trades.filter(function (t) { return t.plan === 'yes'; }).length;
      return n + ' trades · win rate ' + (wins.length / n * 100).toFixed(0) + '% · avg win ' + avg(wins).toFixed(2) + 'R · avg loss ' + avg(losses).toFixed(2) + 'R · expectancy ' + (total / n).toFixed(2) + 'R · total ' + total.toFixed(1) + 'R · followed the plan ' + (kept / n * 100).toFixed(0) + '%';
    };
    main.innerHTML = '<h1>Journal</h1><p class="lead" id="j-lead">Every trade, in R, and the setups you log from the terminal.</p>' +
      '<div class="tool"><div class="row2"><label>Date<input id="j-date" type="date"></label><label>Market<input id="j-mkt" value="BTC perp"></label></div>' +
      '<div class="row2"><label>Setup<input id="j-setup" placeholder="e.g. Value edge fade"></label><label>Side<select id="j-side"><option>Long</option><option>Short</option></select></label></div>' +
      '<div class="row2"><label>Result (R)<input id="j-r" type="number" step="0.1" placeholder="e.g. 2 or -1"></label><label>Followed the plan?<select id="j-plan"><option value="yes">Yes</option><option value="no">No</option></select></label></div>' +
      '<label>Notes<input id="j-note" placeholder="What did you see? What would you repeat or change?"></label>' +
      '<button class="btn btn-primary btn-sm" id="j-add" type="button">Add trade</button> <button class="btn btn-ghost btn-sm" id="j-export" type="button">Export CSV</button><p class="fine" id="j-stats" style="margin-top:12px"></p>' +
      '<table class="j"><thead><tr><th>Date</th><th>Market</th><th>Setup</th><th>Side</th><th>R</th><th>Plan</th><th>Notes</th><th></th></tr></thead><tbody id="j-rows"></tbody></table></div>' +
      '<h2 style="margin-top:28px">Setup snapshots</h2><p class="fine">Logged from the Ryuu Terminal with the camera button (Log Setup). Your own plans: data synthesis only, not financial advice.</p><div class="j-setups" id="j-setups"></div>';
    document.getElementById('j-date').valueAsDate = new Date();
    var num = function (v, d, pct) { return v == null ? 'n/a' : (pct && v >= 0 ? '+' : '') + Number(v).toFixed(d) + (pct ? '%' : ''); };
    var draw = function () {
      document.getElementById('j-stats').textContent = stats();
      document.getElementById('j-rows').innerHTML = trades.map(function (t, i) {
        return '<tr><td>' + esc(t.date) + '</td><td>' + esc(t.mkt) + '</td><td>' + esc(t.setup) + '</td><td>' + esc(t.side) + '</td><td>' + esc(t.r) + '</td><td>' + esc(t.plan) + '</td><td>' + esc(t.note) + '</td><td><button type="button" data-del="' + i + '" class="btn btn-ghost btn-sm" aria-label="Delete this trade">×</button></td></tr>';
      }).reverse().join('');
      main.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () {
        var t = trades[+b.dataset.del];
        if (remote && t._key) api('DELETE', t._key).catch(function () {});
        trades.splice(+b.dataset.del, 1); if (!remote) save(JOURNAL, trades); draw();
      }; });
      var box = document.getElementById('j-setups');
      box.innerHTML = setups.length ? setups.map(function (s, i) {
        return '<article class="j-card">' + (s.image && /^data:image\/jpeg;base64,/.test(s.image) ? '<img src="' + s.image + '" alt="Chart snapshot">' : '') +
          '<div class="j-body"><b>' + esc(s.coin) + ' · ' + esc(s.timeframe) + '</b> <small>' + esc(new Date(s.at).toISOString().slice(0, 16).replace('T', ' ')) + ' UTC</small>' +
          '<p class="fine">Price ' + esc(s.price == null ? 'n/a' : s.price) + ' · Funding APR ' + num(s.fundingApr, 1, true) + ' · OI Δ 1h ' + num(s.oiPct1h, 2, true) + ' · ' + esc(s.flow || '') + ' · Stress ' + esc(s.stress == null ? 'n/a' : s.stress + '/100') + '</p>' +
          (s.tags && s.tags.length ? '<p>' + s.tags.map(function (t) { return '<span class="j-tag">' + esc(t) + '</span>'; }).join(' ') + '</p>' : '') +
          ((s.entry || s.sl || s.tp) ? '<p class="fine">Entry ' + esc(s.entry || '–') + ' · SL ' + esc(s.sl || '–') + ' · TP ' + esc(s.tp || '–') + '</p>' : '') +
          (s.notes ? '<p>' + esc(s.notes) + '</p>' : '') +
          '<button type="button" class="btn btn-ghost btn-sm" data-sdel="' + i + '">Delete</button></div></article>';
      }).join('') : '<p class="fine">' + (remote ? 'No snapshots yet. In the terminal, press the camera-and-plus button (Log Setup).' : 'Snapshots are saved to your account: sign in as a member to see them.') + '</p>';
      box.querySelectorAll('[data-sdel]').forEach(function (b) { b.onclick = function () {
        var s = setups[+b.dataset.sdel]; api('DELETE', s._key).catch(function () {}); setups.splice(+b.dataset.sdel, 1); draw();
      }; });
    };
    document.getElementById('j-add').onclick = function () {
      var r = parseFloat(document.getElementById('j-r').value); if (isNaN(r)) { document.getElementById('j-r').focus(); return; }
      var t = { type: 'trade', date: document.getElementById('j-date').value, mkt: document.getElementById('j-mkt').value, setup: document.getElementById('j-setup').value, side: document.getElementById('j-side').value, r: r, plan: document.getElementById('j-plan').value, note: document.getElementById('j-note').value };
      if (remote) { t._key = newKey('t'); api('PUT', t._key, t).catch(function () {}); } else { trades.push(t); save(JOURNAL, trades); }
      if (remote) trades.push(t);
      document.getElementById('j-r').value = ''; document.getElementById('j-note').value = ''; draw();
    };
    document.getElementById('j-export').onclick = function () {
      var csv = 'date,market,setup,side,R,followed_plan,notes\n' + trades.map(function (t) { return [t.date, t.mkt, t.setup, t.side, t.r, t.plan, t.note].map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'ryuu-journal.csv'; a.click();
    };
    trades = load(JOURNAL, []); draw();
    fetch('/api/me/journal', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || j.readOnly) { document.getElementById('j-lead').textContent = 'Every trade, in R. Kept in this browser; export it to keep a copy.'; return; }
      remote = true;
      var items = (j.items || []).slice().sort(function (x, y) { return x.updated - y.updated; });
      var mine = items.filter(function (x) { return x.value && x.value.type !== 'setup'; }).map(function (x) { var v = x.value; v._key = x.key; return v; });
      setups = items.filter(function (x) { return x.value && x.value.type === 'setup'; }).map(function (x) { var v = x.value; v._key = x.key; return v; }).reverse();
      var local = load(JOURNAL, []);
      if (local.length && !localStorage.getItem(IMPORTED)) {
        local.forEach(function (t, i) { var v = Object.assign({ type: 'trade' }, t); v._key = 't0' + i.toString(36) + Date.now().toString(36); api('PUT', v._key, v).catch(function () {}); mine.push(v); });
        try { localStorage.setItem(IMPORTED, '1'); } catch (e) { /* private mode */ }
      }
      trades = mine;
      document.getElementById('j-lead').textContent = 'Every trade, in R, and the setups you log from the terminal. Saved to your Ryuu Capital account, so they follow you to any browser.';
      draw();
    }).catch(function () {});
  }

  function glossary() {
    list.hidden = true;
    main.innerHTML = '<h1>Glossary</h1><dl class="gl">' + G.map(function (g) { return '<dt>' + esc(g[0]) + '</dt><dd>' + esc(g[1]) + '</dd>'; }).join('') + '</dl>';
  }

  function route() {
    var h = location.hash.replace(/^#/, ''), parts = h.split('/'), view = parts[0] || 'learn';
    document.querySelectorAll('[data-view]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.view === view)); });
    if (view === 'tools') tools(); else if (view === 'journal') journal(); else if (view === 'glossary') glossary();
    else lesson(parts[1] || (L.find(function (l) { return !done[l.id]; }) || L[0] || {}).id);
    // Directive 21 §4.1: Tools, Journal and Glossary show only themselves; on a phone the lesson menu stays folded after a lesson is picked.
    var menu = document.getElementById('menu');
    if (menu) { menu.hidden = view !== 'learn'; menu.open = !matchMedia('(max-width: 900px)').matches; }
    if (view !== 'learn' || parts[1]) { var top = document.querySelector('.ac-main'); if (top && matchMedia('(max-width: 900px)').matches && window.scrollY > top.offsetTop) window.scrollTo(0, Math.max(0, top.offsetTop - 70)); }
    progress();
  }
  document.querySelectorAll('[data-view]').forEach(function (b) { b.onclick = function () { location.hash = b.dataset.view; }; });
  window.addEventListener('hashchange', route);
  route();
  Promise.all([videoSite, ownerCheck]).then(function () { if (Object.keys(cms).length) { applyCms(); route(); } });
})();
