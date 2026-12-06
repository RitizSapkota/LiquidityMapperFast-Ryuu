// Ryuu Capital (2026-12-06): the welcome wave. Once per sign-in, the member area and the terminal greet the person for about two seconds:
// "WELCOME BACK, ALEX" (the owner: "WELCOME, RYUU") with a line under it, the letters rising in a wave. It never blocks a click (pointer
// events pass through), a tap dismisses it early, reduced motion shows it still, and the Account page can turn it off for this browser.
// Used as window.ryuuWelcome(account) with the answer of /api/account; site.js calls it on the site, the terminal loads this file itself.
(function () {
  var SEEN = 'ryuu-welcomed', OFF = 'ryuu-welcome-off';
  var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var set = function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };

  function css() {
    if (document.getElementById('ryuu-ww-css')) return;
    var s = document.createElement('style'); s.id = 'ryuu-ww-css';
    s.textContent = '.ryuu-ww{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;pointer-events:none;background:radial-gradient(ellipse at center,rgba(10,12,14,.82),rgba(10,12,14,.35) 60%,transparent 80%);opacity:0;transition:opacity .35s ease}' +
      '.ryuu-ww.on{opacity:1}.ryuu-ww-box{text-align:center;font-family:"JetBrains Mono","Cascadia Mono",Consolas,ui-monospace,monospace;padding:22px 30px;border-top:1px solid rgba(240,160,48,.55);border-bottom:1px solid rgba(240,160,48,.55);background:rgba(10,12,14,.72);pointer-events:auto;cursor:pointer}' +
      '.ryuu-ww-h{margin:0;font-size:clamp(22px,4.4vw,46px);font-weight:800;letter-spacing:.08em;color:#E6E8E9;white-space:nowrap}' +
      '.ryuu-ww-h span{display:inline-block;animation:ryuu-ww-rise .9s cubic-bezier(.2,.8,.2,1) both}.ryuu-ww-h .nm{color:#F0A030}' +
      '.ryuu-ww-sub{display:inline-block;margin:12px 0 0;padding-right:4px;font-size:clamp(10px,1.4vw,13px);letter-spacing:.18em;color:#9AA3A9;white-space:nowrap;border-right:2px solid #F0A030;clip-path:inset(0 100% 0 0);animation:ryuu-ww-type 1s steps(40,end) .45s forwards,ryuu-ww-caret .7s step-end infinite}' +
      '.ryuu-ww-sub b{color:#26B57A;font-weight:600}' +
      '@keyframes ryuu-ww-rise{0%{opacity:0;transform:translateY(.6em)}60%{opacity:1;transform:translateY(-.12em)}100%{opacity:1;transform:none}}' +
      '@keyframes ryuu-ww-type{to{clip-path:inset(0 0 0 0)}}@keyframes ryuu-ww-caret{50%{border-color:transparent}}' +
      '@media (prefers-reduced-motion:reduce){.ryuu-ww,.ryuu-ww-h span,.ryuu-ww-sub{animation:none!important;transition:none}.ryuu-ww-sub{clip-path:none;border-right:0}}';
    document.head.appendChild(s);
  }

  /** Shows the greeting for this sign-in, once. Returns whether it showed. */
  window.ryuuWelcome = function (a, opts) {
    if (!a || !a.signedIn || !a.session || get(OFF) === '1' || (get(SEEN) === a.session && !(opts && opts.force))) return false;
    set(SEEN, a.session);
    css();
    var owner = !!a.owner, name = owner ? 'RYUU' : String(a.name || '').toUpperCase();
    var head = owner ? 'WELCOME, ' : name ? 'WELCOME BACK, ' : 'WELCOME BACK';
    var sub = owner ? 'RYUU CORE // ALL VENUES & TELEMETRY ONLINE' : 'RYUU MARKET INTELLIGENCE // SESSION AUTHENTICATED';
    var wrap = document.createElement('div'); wrap.className = 'ryuu-ww'; wrap.setAttribute('role', 'status'); wrap.setAttribute('aria-live', 'polite');
    var box = document.createElement('div'); box.className = 'ryuu-ww-box';
    var h = document.createElement('p'); h.className = 'ryuu-ww-h'; h.setAttribute('aria-label', head + (owner || name ? name : ''));
    var i = 0, letters = function (text, cls) { text.split('').forEach(function (ch) { var sp = document.createElement('span'); sp.textContent = ch === ' ' ? ' ' : ch; sp.setAttribute('aria-hidden', 'true'); if (cls) sp.className = cls; sp.style.animationDelay = (i++ * 0.035) + 's'; h.appendChild(sp); }); };
    letters(head); if (owner || name) letters(name, 'nm');
    var p = document.createElement('p'); p.className = 'ryuu-ww-sub';
    var parts = sub.split(' // '); p.innerHTML = ''; p.appendChild(document.createTextNode(parts[0] + ' // ')); var b = document.createElement('b'); b.textContent = parts[1]; p.appendChild(b);
    box.appendChild(h); box.appendChild(document.createElement('br')); box.appendChild(p); wrap.appendChild(box); document.body.appendChild(wrap);
    var gone = false, close = function () { if (gone) return; gone = true; wrap.classList.remove('on'); setTimeout(function () { wrap.remove(); }, 400); };
    box.addEventListener('click', close);
    requestAnimationFrame(function () { wrap.classList.add('on'); });
    setTimeout(close, 2800);
    return true;
  };
  window.ryuuWelcomeOff = function (off) { set(OFF, off ? '1' : '0'); };
  window.ryuuWelcomeIsOff = function () { return get(OFF) === '1'; };
})();
