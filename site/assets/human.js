// Ryuu Capital (2026-12-10): the "I am human" check (Cloudflare Turnstile) on a form. It draws itself into the page's #human box only when
// the back office has switched it on; otherwise nothing shows and RyuuHuman.token() is ''. A token works once, so the box resets after each try.
(function () {
  var box = document.getElementById('human'), id = null, key = '';
  var api = { token: function () { try { return id !== null && window.turnstile ? (window.turnstile.getResponse(id) || '') : ''; } catch (e) { return ''; } },
    reset: function () { try { if (id !== null && window.turnstile) window.turnstile.reset(id); } catch (e) { /* not drawn */ } },
    on: false };
  window.RyuuHuman = api;
  if (!box) return;
  fetch('/api/site', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) {
    if (!s.human || !s.human.key) return;
    key = s.human.key; api.on = true;
    window.ryuuHumanReady = function () {
      id = window.turnstile.render(box, { sitekey: key, theme: 'dark' });
    };
    var sc = document.createElement('script');
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ryuuHumanReady&render=explicit';
    sc.async = true; sc.defer = true;
    document.head.appendChild(sc);
  }).catch(function () { /* the check stays off */ });
})();
