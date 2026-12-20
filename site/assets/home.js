// Ryuu Capital — front page: the feature spotlight (site/index.html [data-spot]). A list of the terminal's features, each a tab; the stage shows
// the chosen one's short clip (site/media/features/<id>.mp4 or .webm, named on its tab as data-mp4 / data-webm) or, until the clip exists,
// a real screenshot of it (data-poster). One clip at a time, loaded only when the stage is on screen; muted, inline, looping. While nobody
// has touched it and it is on screen, it steps to the next feature every few seconds (after a clip has played once); any touch stops that.
(() => {
  'use strict';
  const spot = document.querySelector('[data-spot]'); if (!spot) return;
  const tabs = [...spot.querySelectorAll('[role=tab]')]; if (!tabs.length) return;
  const stage = spot.querySelector('[role=tabpanel]'), media = stage.querySelector('.hm-media');
  const img = stage.querySelector('[data-stage-img]'), video = stage.querySelector('[data-stage-video]');
  const out = { kicker: stage.querySelector('[data-stage-kicker]'), name: stage.querySelector('[data-stage-name]'), line: stage.querySelector('[data-stage-line]'),
    where: stage.querySelector('[data-stage-where]'), tag: stage.querySelector('[data-stage-tag]') };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DWELL = 7000;
  const safe = (u) => /^(\/|media\/|https:\/\/)[^\s"'<>]+$/.test(u || '');
  const webmOk = !!video && video.canPlayType('video/webm; codecs="vp9"') !== '';
  let at = Math.max(0, tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'));
  let inView = false, auto = !reduce, timer = 0, posterToken = 0;

  const clipOf = (t) => {
    const webm = t.dataset.webm, mp4 = t.dataset.mp4;
    if (webmOk && safe(webm)) return webm;
    return safe(mp4) ? mp4 : '';
  };

  function stopClip() {
    media.classList.remove('playing');
    if (!video) return;
    video.pause(); video.removeAttribute('src'); video.load(); video.hidden = true;
  }
  function playClip() {
    const src = clipOf(tabs[at]);
    if (!video || !src || !inView) { if (!src) stopClip(); return; }
    if (!video.src.endsWith(src)) { video.hidden = false; video.loop = !auto; video.src = src; }
    video.play().catch(() => {});
  }

  function schedule() {
    clearTimeout(timer);
    spot.classList.toggle('auto', auto && inView);
    if (!auto || !inView) return;
    // A clip steps on when it ends (it does not loop while the spotlight runs by itself); a screenshot after DWELL.
    if (clipOf(tabs[at]) && video) return;
    timer = setTimeout(() => show(at + 1), DWELL);
  }

  function show(n, { focus = false } = {}) {
    at = (n + tabs.length) % tabs.length;
    const t = tabs[at];
    tabs.forEach((b, i) => { const on = i === at; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    stage.setAttribute('aria-labelledby', t.id);
    if (focus) t.focus();
    // Keep the chosen chip in view inside its own row (phones) without scrolling the page.
    const list = t.parentElement;
    if (list && list.scrollWidth > list.clientWidth) list.scrollTo({ left: t.offsetLeft - 12, behavior: reduce ? 'auto' : 'smooth' });
    const n2 = String(at + 1).padStart(2, '0'), all = String(tabs.length).padStart(2, '0');
    out.kicker.textContent = `${n2} / ${all} · ${t.dataset.group || ''}`;
    out.name.textContent = t.querySelector('b').textContent;
    out.line.textContent = t.querySelector('span').textContent;
    out.where.textContent = t.dataset.where || '';
    out.tag.textContent = clipOf(t) ? 'Real terminal · screen recording' : 'Real terminal · screenshot';
    stopClip();
    // The newest choice wins: a picture still loading for a tab left behind is dropped when it arrives.
    const want = safe(t.dataset.poster) ? t.dataset.poster : '', token = ++posterToken;
    if (want && (!img.src.endsWith(want) || media.classList.contains('swap'))) {
      media.classList.add('swap');
      const next = new Image();
      next.onload = next.onerror = () => { if (token !== posterToken) return; img.src = want; img.alt = t.dataset.alt || ''; media.classList.remove('swap'); };
      next.src = want;
    } else if (want) { img.alt = t.dataset.alt || ''; media.classList.remove('swap'); }
    playClip();
    // Restart the progress bar on the newly chosen tab.
    const bar = t.querySelector('.hm-prog'); if (bar) { bar.style.animation = 'none'; void bar.offsetHeight; bar.style.animation = ''; }
    schedule();
    // Warm the next screenshot so the step is instant.
    const nx = tabs[(at + 1) % tabs.length].dataset.poster; if (safe(nx)) { const w = new Image(); w.src = nx; }
  }

  function userTook() { if (!auto) return; auto = false; spot.classList.remove('auto'); clearTimeout(timer); if (video) video.loop = true; }

  spot.style.setProperty('--hm-dwell', `${DWELL}ms`);
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { userTook(); show(i); });
    t.addEventListener('keydown', (e) => {
      const k = e.key, d = k === 'ArrowDown' || k === 'ArrowRight' ? 1 : k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); userTook(); show(at + d, { focus: true }); }
      else if (k === 'Home' || k === 'End') { e.preventDefault(); userTook(); show(k === 'Home' ? 0 : tabs.length - 1, { focus: true }); }
    });
  });
  // Hovering the spotlight holds the step (the progress bar pauses); leaving lets it run on.
  spot.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && auto) { clearTimeout(timer); spot.classList.add('paused'); } });
  spot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && auto) { spot.classList.remove('paused'); schedule(); } });

  if (video) {
    video.addEventListener('playing', () => media.classList.add('playing'));
    video.addEventListener('ended', () => { if (auto && inView) show(at + 1); });
    // A clip that will not load leaves the screenshot in place.
    video.addEventListener('error', () => { media.classList.remove('playing'); video.hidden = true; if (auto && inView) { clearTimeout(timer); timer = setTimeout(() => show(at + 1), DWELL); } });
  }

  const onView = (v) => {
    inView = v;
    if (v) playClip(); else if (video && !video.paused) video.pause();
    schedule();
  };
  if ('IntersectionObserver' in window) new IntersectionObserver((es) => es.forEach((e) => onView(e.isIntersecting)), { threshold: 0.35 }).observe(stage);
  else onView(true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); if (video) video.pause(); } else onView(inView); });

  show(at);
})();
