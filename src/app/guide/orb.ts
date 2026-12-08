import { pixelRatio } from '../pixel-ratio.ts';

/**
 * Ryuu Capital (2026-12-08, directive 20 §5.1): Astraeus's Neural Core, a monochrome particle sphere (white on dark themes) drawn on a canvas. It turns and breathes; the
 * Market Stress score (log-setup.ts `stressScore`: VPIN, Kyle's lambda, OFI) sets how fast and how densely, and it quickens while Astraeus is
 * answering. Light work: a few hundred points in 2D, drawn only while on screen, and a still picture for anyone who asks for less motion.
 */
export interface Orb { el: HTMLCanvasElement; setStress(score: number | null): void; setBusy(busy: boolean): void; destroy(): void }

export function makeOrb(size = 112): Orb {
  const el = document.createElement('canvas');
  el.className = 'ask-orb'; el.setAttribute('aria-hidden', 'true');
  const dpr = Math.min(2, pixelRatio());
  el.width = size * dpr; el.height = size * dpr; el.style.width = `${size}px`; el.style.height = `${size}px`;
  const c = el.getContext('2d')!;
  const N = 360, pts: [number, number, number][] = [];
  for (let i = 0; i < N; i++) {   // a Fibonacci sphere: points spread evenly over the surface
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * Math.PI * (3 - Math.sqrt(5));
    pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stress = 0.3, busy = 0, target = 0, angle = 0, t = 0, raf = 0, last = 0, gone = false, ink = '255,255,255', inkAt = 0;
  // The theme's text colour (white on the dark themes, near-black on the light ones), read from CSS now and then.
  const readInk = (): void => { const m = getComputedStyle(el).color.match(/\d+(\.\d+)?/g); if (m && m.length >= 3) ink = m.slice(0, 3).join(','); inkAt = performance.now(); };

  const draw = (): void => {
    if (performance.now() - inkAt > 1000) readInk();
    const w = el.width, h = el.height, cx = w / 2, cy = h / 2;
    const level = Math.max(0, Math.min(1, stress)), pulse = 1 + (0.035 + 0.05 * level + 0.05 * busy) * Math.sin(t * (1.4 + 2.2 * level + 3 * busy));
    const R = w * 0.33 * pulse, shown = Math.round(N * (0.55 + 0.45 * level + 0.2 * busy));
    c.clearRect(0, 0, w, h);
    const glow = c.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.45);
    glow.addColorStop(0, `rgba(${ink},${0.10 + 0.10 * level + 0.12 * busy})`); glow.addColorStop(1, `rgba(${ink},0)`);
    c.fillStyle = glow; c.beginPath(); c.arc(cx, cy, R * 1.45, 0, Math.PI * 2); c.fill();
    const ca = Math.cos(angle), sa = Math.sin(angle), tilt = 0.42, ct = Math.cos(tilt), st = Math.sin(tilt);
    for (let i = 0; i < shown; i++) {
      const [x0, y0, z0] = pts[(i * 7) % N]!;
      const x = x0 * ca + z0 * sa, z1 = -x0 * sa + z0 * ca, y = y0 * ct - z1 * st, z = y0 * st + z1 * ct;
      const depth = (z + 1) / 2, jitter = 1 + 0.03 * Math.sin(t * 3 + i) * (level + busy);
      c.fillStyle = `rgba(${ink},${0.15 + 0.75 * depth})`;
      c.beginPath(); c.arc(cx + x * R * jitter, cy + y * R * jitter, (0.55 + 1.25 * depth) * dpr, 0, Math.PI * 2); c.fill();
    }
  };
  const loop = (now: number): void => {
    raf = 0; if (gone) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    busy += (target - busy) * Math.min(1, dt * 3);
    t += dt; angle += dt * (0.25 + 0.6 * stress + 1.2 * busy);
    if (el.isConnected && el.offsetParent !== null) draw();
    raf = requestAnimationFrame(loop);
  };
  if (still) draw(); else raf = requestAnimationFrame(loop);
  return {
    el,
    setStress(score) { stress = score == null ? 0.3 : Math.max(0, Math.min(1, score / 100)); if (still) draw(); },
    setBusy(b) { target = b ? 1 : 0; if (still) { busy = target; draw(); } },
    destroy() { gone = true; if (raf) cancelAnimationFrame(raf); },
  };
}
