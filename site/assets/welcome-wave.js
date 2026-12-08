// Ryuu Capital (2026-12-07): the welcome animation, from the product manager's design (Senior product strategist/
// ryuu_capital_welcome_animation.html). Once per sign-in, the member area and the terminal dim behind a liquidity oscilloscope (four
// layered waves, particles riding them, a scanning cursor), the R. emblem, an eyebrow line, the headline decoding letter by letter and a
// live status strip. The owner also gets the founder HUD ring. After about two seconds the waves flatten into a horizon line that flashes
// and the page comes back. A tap or a key ends it early, reduced motion shows it still, and the Account page can turn it off.
// Colours follow the page's accent (emerald, or orange on the RYUU DESK theme). The strip states only what is true: 7 venues, 11 markets.
// Directive 12 §2.4 (2026-12-07): members are greeted by first name; the owner's strip counts the terminal's books live (N/11 VENUES LIVE).
// Used as window.ryuuWelcome(account, { force }) with the answer of /api/account; site.js and the terminal (src/app/guide/session.ts) call it.
(function () {
  var SEEN = 'ryuu-welcomed', OFF = 'ryuu-welcome-off';
  var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  var set = function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  var STRIP = '11 MARKETS · 7 VENUES';
  var CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+#%$';

  function css() {
    if (document.getElementById('ryuu-ww-css')) return;
    var s = document.createElement('style'); s.id = 'ryuu-ww-css';
    s.textContent =
      '.ryuu-ww{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;cursor:pointer;' +
        'background:radial-gradient(circle at 50% 50%,rgba(10,14,19,.72) 0%,rgba(6,8,10,.94) 100%);-webkit-backdrop-filter:blur(5px) saturate(.8);backdrop-filter:blur(5px) saturate(.8);' +
        'opacity:0;transition:opacity .45s cubic-bezier(.16,1,.3,1)}' +
      '.ryuu-ww.on{opacity:1}.ryuu-ww.off{opacity:0}' +
      '.ryuu-ww canvas{position:absolute;inset:0;width:100%;height:100%;display:block}' +
      '.ryuu-ww-flash{position:absolute;left:50%;top:50%;height:2px;width:0;transform:translate(-50%,-50%);opacity:0;pointer-events:none;' +
        'background:linear-gradient(90deg,transparent 0%,rgba(var(--ww-rgb),.9) 25%,#fff 50%,rgba(var(--ww-rgb),.9) 75%,transparent 100%);box-shadow:0 0 24px 3px rgba(var(--ww-rgb),.85)}' +
      '.ryuu-ww-flash.fire{animation:ryuu-ww-sweep .55s cubic-bezier(.16,1,.3,1) forwards}' +
      '@keyframes ryuu-ww-sweep{0%{width:12%;opacity:0}25%{width:65%;opacity:1}100%{width:115%;opacity:0}}' +
      '.ryuu-ww-hud{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;text-align:center;padding:0 24px;max-width:900px;' +
        'font-family:"JetBrains Mono","Cascadia Mono",Consolas,ui-monospace,monospace;color:#E6E8E9;transition:opacity .35s ease,transform .45s cubic-bezier(.16,1,.3,1)}' +
      '.ryuu-ww-hud.out{opacity:0;transform:scale(.97) translateY(-4px)}' +
      '.ryuu-ww-em{position:relative;width:54px;height:54px;display:flex;align-items:center;justify-content:center;margin-bottom:22px;border:1px solid rgba(var(--ww-rgb),.45);' +
        'background:rgba(6,8,10,.85);box-shadow:0 0 24px rgba(var(--ww-rgb),.18),inset 0 0 12px rgba(var(--ww-rgb),.08);font:700 24px/1 "Space Grotesk","JetBrains Mono",sans-serif;letter-spacing:-.04em;color:#fff}' +
      '.ryuu-ww-em::before,.ryuu-ww-em::after{content:"";position:absolute;width:7px;height:7px;border-color:var(--ww);border-style:solid}' +
      '.ryuu-ww-em::before{top:-1px;left:-1px;border-width:2px 0 0 2px}.ryuu-ww-em::after{bottom:-1px;right:-1px;border-width:0 2px 2px 0}.ryuu-ww-em i{font-style:normal;color:var(--ww)}' +
      '.ryuu-ww-eye{font-size:11px;font-weight:600;letter-spacing:.24em;text-transform:uppercase;color:var(--ww);margin-bottom:12px;opacity:0;transform:translateY(6px);transition:opacity .4s ease,transform .4s ease}' +
      '.ryuu-ww-h{margin:0;min-height:1.2em;font:700 clamp(22px,4.2vw,44px)/1.15 "Space Grotesk","JetBrains Mono",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#F4F7F9;' +
        'text-shadow:0 0 32px rgba(var(--ww-rgb),.28)}' +
      '.ryuu-ww-strip{margin-top:18px;padding:6px 14px;display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(var(--ww-rgb),.22);background:rgba(11,15,19,.78);' +
        'font-size:11px;letter-spacing:.12em;color:#9AA3A9;text-transform:uppercase;opacity:0;transform:translateY(6px);transition:opacity .45s ease .15s,transform .45s ease .15s}' +
      '.ryuu-ww-dot{width:6px;height:6px;background:var(--ww);box-shadow:0 0 8px var(--ww);animation:ryuu-ww-pulse 1.2s infinite ease-in-out}' +
      '@keyframes ryuu-ww-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.8)}}' +
      '.ryuu-ww.on .ryuu-ww-eye,.ryuu-ww.on .ryuu-ww-strip{opacity:1;transform:none}' +
      '@media (max-width:560px){.ryuu-ww-strip{font-size:9.5px;letter-spacing:.08em}.ryuu-ww-eye{font-size:10px;letter-spacing:.16em}}' +
      '@media (prefers-reduced-motion:reduce){.ryuu-ww,.ryuu-ww-hud,.ryuu-ww-eye,.ryuu-ww-strip{transition:none!important}.ryuu-ww-dot{animation:none}}';
    document.head.appendChild(s);
  }

  /** The page's accent as [r, g, b]: the terminal's or the site's --accent, else Ryuu emerald. */
  function accent() {
    var probe = document.createElement('span'); probe.style.color = 'var(--accent, #00E5A0)'; probe.style.display = 'none';
    document.body.appendChild(probe);
    var m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g); probe.remove();
    return m && m.length >= 3 ? [Math.round(+m[0]), Math.round(+m[1]), Math.round(+m[2])] : [0, 229, 160];
  }

  /** The headline decodes from random characters, left to right. */
  function decode(el, text, ms, timers) {
    var t0 = performance.now();
    var id = setInterval(function () {
      var p = Math.min(1, (performance.now() - t0) / ms), shown = Math.floor(p * text.length), out = '';
      for (var i = 0; i < text.length; i++) { var ch = text[i]; out += ch === ' ' || ch === ',' || i < shown ? ch : CHARS[Math.floor(Math.random() * CHARS.length)]; }
      el.textContent = out;
      if (p >= 1) { el.textContent = text; clearInterval(id); }
    }, 28);
    timers.push(id);
  }

  /** Shows the greeting for this sign-in, once. Returns whether it showed. */
  window.ryuuWelcome = function (a, opts) {
    if (!a || !a.signedIn || !a.session || get(OFF) === '1' || (get(SEEN) === a.session && !(opts && opts.force))) return false;
    set(SEEN, a.session);
    css();
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Directive 16 §1: the name the member chose ("What should we call you?"); older accounts get their first name or email's, else TRADER.
    var owner = !!a.owner, name = String(a.name || '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 24) || 'TRADER', inTerminal = /^\/terminal/.test(location.pathname);
    var rgb = accent(), prim = rgb.join(','), sec = '56,189,248';
    var eyebrow = owner ? 'SYSTEM OVERRIDE // FOUNDER DESK' : a.review ? 'RYUU CAPITAL // PRODUCT REVIEW ACCESS' : inTerminal ? 'RYUU CAPITAL // TERMINAL ACCESS GRANTED' : 'RYUU CAPITAL // MEMBER ACCESS GRANTED';
    var headline = owner ? 'WELCOME BACK, RYUU' : inTerminal ? 'WELCOME TO THE TERMINAL, ' + name : 'WELCOME BACK, ' + name;
    var strip = STRIP + (owner ? ' · BACK OFFICE ARMED' : ' · LIQUIDITY ENGINE ONLINE');

    var wrap = document.createElement('div'); wrap.className = 'ryuu-ww'; wrap.setAttribute('role', 'status'); wrap.setAttribute('aria-live', 'polite');
    wrap.setAttribute('aria-label', headline); wrap.style.setProperty('--ww', 'rgb(' + prim + ')'); wrap.style.setProperty('--ww-rgb', prim);
    var canvas = document.createElement('canvas'), flash = document.createElement('div'); flash.className = 'ryuu-ww-flash';
    var hud = document.createElement('div'); hud.className = 'ryuu-ww-hud';
    var em = document.createElement('div'); em.className = 'ryuu-ww-em'; em.setAttribute('aria-hidden', 'true'); em.textContent = 'R'; var dot = document.createElement('i'); dot.textContent = '.'; em.appendChild(dot);
    var eye = document.createElement('div'); eye.className = 'ryuu-ww-eye'; eye.textContent = eyebrow;
    var h = document.createElement('p'); h.className = 'ryuu-ww-h'; h.setAttribute('aria-hidden', 'true'); h.textContent = still ? headline : ' ';
    var st = document.createElement('div'); st.className = 'ryuu-ww-strip'; var pulse = document.createElement('span'); pulse.className = 'ryuu-ww-dot'; var stt = document.createElement('span'); stt.textContent = strip;
    st.appendChild(pulse); st.appendChild(stt);
    // Directive 12 §2.4: the owner's telemetry counts the terminal's books live as they connect (window.ryuuVenueLamp, from the desk strip's
    // venue watch); off the terminal, where no book is open, the strip says what is there instead.
    var telemetry = function () { var l = window.ryuuVenueLamp; stt.textContent = l && l.total ? l.live + '/' + l.total + ' VENUES LIVE · BACK OFFICE ARMED' : strip; };
    hud.appendChild(em); hud.appendChild(eye); hud.appendChild(h); hud.appendChild(st);
    if (!still) wrap.appendChild(canvas);
    wrap.appendChild(flash); wrap.appendChild(hud); document.body.appendChild(wrap);

    var timers = [], raf = 0, t0 = performance.now(), exitAt = 0, gone = false;
    var W = 0, H = 0, ctx = canvas.getContext && canvas.getContext('2d');
    var size = function () { var dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr); if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    var parts = []; for (var k = 0; k < 28; k++) parts.push({ x: Math.random(), v: 0.06 + Math.random() * 0.14, w: k % 3, r: 1.3 + Math.random() * 1.8, a: 0.35 + Math.random() * 0.65 });
    var waves = [
      { amp: 46, f: 0.0042, s: 3.1, c: prim, a: 0.85, lw: 2.0, g: 14 }, { amp: 32, f: 0.0068, s: -2.4, c: sec, a: 0.55, lw: 1.4, g: 8 },
      { amp: 60, f: 0.0028, s: 1.7, c: prim, a: 0.30, lw: 1.1, g: 0 }, { amp: 18, f: 0.0115, s: 4.5, c: '255,255,255', a: 0.22, lw: 0.9, g: 0 },
    ];
    var yAt = function (wv, x, t, amp) { return Math.sin(x * wv.f + t * wv.s) * Math.cos(x * (wv.f * 0.37) - t * 1.1) * wv.amp * Math.sin(x / W * Math.PI) * amp; };

    function ring(cx, cy, t, comp) {
      var al = (1 - comp) * 0.85; if (al <= 0.01) return;
      var r1 = Math.min(W, H) * 0.19 * (1 + Math.sin(t * 3.2) * 0.025) * (1 - comp * 0.35), r2 = r1 * 1.18, r3 = r1 * 0.78, i;
      ctx.save(); ctx.translate(cx, cy - 18);
      ctx.save(); ctx.rotate(t * 0.38); ctx.strokeStyle = 'rgba(' + prim + ',' + 0.28 * al + ')'; ctx.lineWidth = 1.2;
      for (i = 0; i < 6; i++) { var sa = i * Math.PI / 3 + 0.12; ctx.beginPath(); ctx.arc(0, 0, r2, sa, sa + Math.PI / 4.2); ctx.stroke(); }
      ctx.restore();
      ctx.save(); ctx.rotate(-t * 0.22); ctx.strokeStyle = 'rgba(' + sec + ',' + 0.34 * al + ')'; ctx.lineWidth = 1;
      for (i = 0; i < 48; i++) { var an = i / 48 * Math.PI * 2, maj = i % 6 === 0, inn = r1 - (maj ? 8 : 3), out = r1 + (maj ? 3 : 0); ctx.beginPath(); ctx.moveTo(Math.cos(an) * inn, Math.sin(an) * inn); ctx.lineTo(Math.cos(an) * out, Math.sin(an) * out); ctx.stroke(); }
      ctx.restore();
      ctx.save(); ctx.rotate(t * 0.65); ctx.setLineDash([14, 10, 4, 10]); ctx.strokeStyle = 'rgba(' + prim + ',' + 0.42 * al + ')'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, r3, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      ctx.restore();
    }

    function frame(now) {
      if (gone) return;
      var el = now - t0, t = el / 1000, comp = 0;
      if (!exitAt && el >= 1900) exit();
      if (exitAt) { var e = Math.min(1, (now - exitAt) / 420); comp = e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2; if (now - exitAt >= 560) { done(); return; } }
      var amp = Math.min(1, el / 350) * (1 - comp), cy = H / 2, cx = W / 2, step = Math.max(4, Math.floor(W / 160));
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(' + prim + ',' + 0.12 * (1 - comp) + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.stroke();
      if (owner) ring(cx, cy, t, comp);
      waves.forEach(function (wv) {
        ctx.save(); ctx.beginPath(); ctx.strokeStyle = 'rgba(' + wv.c + ',' + wv.a * (1 - comp * 0.5) + ')'; ctx.lineWidth = wv.lw;
        if (wv.g) { ctx.shadowColor = 'rgba(' + wv.c + ',.7)'; ctx.shadowBlur = wv.g * (1 - comp); }
        for (var x = 0; x <= W; x += step) { var y = cy + yAt(wv, x, t, amp); if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.stroke(); ctx.restore();
      });
      parts.forEach(function (p) {
        p.x = (p.x + p.v * 0.008) % 1; var x = p.x * W, wv = waves[p.w];
        ctx.save(); ctx.fillStyle = 'rgba(' + wv.c + ',' + p.a * amp + ')'; ctx.shadowColor = 'rgba(' + wv.c + ',.9)'; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(x, cy + yAt(wv, x, t, amp), p.r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      });
      if (comp < 0.75) {
        var sn = (t * 0.62) % 1.25;
        if (sn <= 1) {
          var sx = sn * W, gr = ctx.createLinearGradient(sx - 70, 0, sx, 0);
          gr.addColorStop(0, 'rgba(' + prim + ',0)'); gr.addColorStop(1, 'rgba(' + prim + ',' + 0.14 * (1 - comp) + ')');
          ctx.fillStyle = gr; ctx.fillRect(sx - 70, cy - 110, 70, 220);
          ctx.strokeStyle = 'rgba(' + prim + ',' + 0.55 * (1 - comp) + ')'; ctx.beginPath(); ctx.moveTo(sx, cy - 110); ctx.lineTo(sx, cy + 110); ctx.stroke();
        }
      }
      raf = requestAnimationFrame(frame);
    }

    function exit() {
      if (exitAt || gone) return;
      exitAt = performance.now(); hud.classList.add('out'); flash.classList.add('fire');
      if (still || !ctx) setTimeout(done, 400);
    }
    function done() {
      if (gone) return; gone = true; cancelAnimationFrame(raf); timers.forEach(clearInterval);
      removeEventListener('resize', size); removeEventListener('keydown', exit, true);
      wrap.classList.remove('on'); wrap.classList.add('off'); setTimeout(function () { wrap.remove(); }, 480);
    }
    wrap.addEventListener('click', exit);
    addEventListener('keydown', exit, true);
    requestAnimationFrame(function () { wrap.classList.add('on'); });
    if (owner) { telemetry(); timers.push(setInterval(telemetry, 150)); }
    if (still || !ctx) { setTimeout(exit, 2200); return true; }
    size(); addEventListener('resize', size);
    decode(h, headline, 760, timers);
    raf = requestAnimationFrame(frame);
    return true;
  };
  window.ryuuWelcomeOff = function (off) { set(OFF, off ? '1' : '0'); };
  window.ryuuWelcomeIsOff = function () { return get(OFF) === '1'; };
})();
