import { t } from '../i18n.ts';
import { el } from '../dom.ts';

/**
 * Ryuu (2026-12-15, owner): the pen. Freehand strokes on the chart, kept per coin in this browser, in time and price, so they move and zoom
 * with the candles (the map paints them: heat-pane.ts `#paintPen`). The pen button sits on the drawing rail; while it is armed a sheet over
 * the plot takes the pointer: drag to draw, Ctrl/Cmd+Z takes the last stroke back, Esc (or the button again) puts the pen down.
 */

export interface PenStroke { color: string; width: number; points: [number, number][] }
const KEY = 'ryuu-pen-v1', MAX_STROKES = 200, MAX_POINTS = 4000;
export const PEN_COLORS = ['#ffd166', '#3ad8ff', '#2bffb0', '#ff5c6c', '#f4f4f5'] as const;

let saved: Record<string, PenStroke[]> = read();
let live: PenStroke | null = null, liveCoin = '';
let armed = false, color: string = PEN_COLORS[0];
const listeners = new Set<() => void>();
const changed = (): void => { for (const f of listeners) f(); };

function read(): Record<string, PenStroke[]> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, PenStroke[]>;
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}
function write(): void { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage full or off */ } }

/** The strokes to paint for a coin, the one being drawn included. */
export function penStrokes(coin: string): readonly PenStroke[] {
  const list = saved[coin] ?? [];
  return live && liveCoin === coin ? [...list, live] : list;
}
export const penArmed = (): boolean => armed;
export function onPen(f: () => void): () => void { listeners.add(f); return () => listeners.delete(f); }
export function setPenArmed(on: boolean): void { if (armed === on) return; armed = on; changed(); }
export const penColor = (): string => color;
export function setPenColor(c: string): void { color = c; changed(); }
export function undoPen(coin: string): void { const l = saved[coin]; if (l?.length) { l.pop(); write(); changed(); } }
export function clearPen(coin: string): void { if (saved[coin]?.length) { delete saved[coin]; write(); changed(); } }

/** A stroke's points with any that would not move the line by a pixel left out (kept for tests). */
export function thinned(points: readonly [number, number][], minStep: (a: [number, number], b: [number, number]) => boolean): [number, number][] {
  const out: [number, number][] = [];
  for (const p of points) if (!out.length || minStep(out[out.length - 1]!, p)) out.push(p);
  return out;
}

export interface PenHost {
  /** The plot's box on the page. */
  box(): { left: number; top: number; width: number; height: number };
  /** The time and price under a point of the page. */
  at(clientX: number, clientY: number): [number, number];
  coin(): string;
  redraw(): void;
}

/** The pen's rail button, and the sheet that takes the pointer while it is armed. */
export function mountPen(host: PenHost): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'draw-icon draw-pen', ariaLabel: t('Pen'), tip: t('Pen: draw freehand on the chart. Ctrl+Z takes the last stroke back, Esc puts the pen down.') });
  button.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.5-1L19 8.5 15.5 5 5 15.5z"/><path d="M13.5 7l3.5 3.5"/></svg>';
  const sheet = el('div', { class: 'pen-sheet' });
  const colors = el('div', { class: 'pen-bar' },
    ...PEN_COLORS.map(c => { const b = el('button', { type: 'button', class: 'pen-swatch', ariaLabel: c }); b.style.background = c; b.onclick = () => setPenColor(c); return b; }),
    el('button', { type: 'button', class: 'pen-act', textContent: t('Undo'), onclick: () => { undoPen(host.coin()); host.redraw(); } }),
    el('button', { type: 'button', class: 'pen-act', textContent: t('Clear'), onclick: () => { clearPen(host.coin()); host.redraw(); } }),
    el('button', { type: 'button', class: 'pen-act', textContent: t('Done'), onclick: () => setPenArmed(false) }));
  sheet.hidden = colors.hidden = true;
  document.body.append(sheet, colors);
  button.onclick = () => setPenArmed(!armed);

  const place = (): void => {
    const b = host.box();
    Object.assign(sheet.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    colors.style.left = `${b.left + b.width / 2}px`; colors.style.top = `${b.top + 8}px`;
  };
  const sync = (): void => {
    sheet.hidden = colors.hidden = !armed;
    button.classList.toggle('on', armed); button.setAttribute('aria-pressed', String(armed));
    for (const s of colors.querySelectorAll<HTMLElement>('.pen-swatch')) s.classList.toggle('on', s.ariaLabel === color);
    if (armed) place();
  };
  onPen(() => { sync(); host.redraw(); });
  addEventListener('resize', () => { if (armed) place(); });

  let last = { x: 0, y: 0 };
  sheet.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); sheet.setPointerCapture(e.pointerId);
    liveCoin = host.coin(); live = { color, width: 2, points: [host.at(e.clientX, e.clientY)] }; last = { x: e.clientX, y: e.clientY };
    host.redraw();
  });
  sheet.addEventListener('pointermove', e => {
    if (!live || Math.hypot(e.clientX - last.x, e.clientY - last.y) < 2 || live.points.length >= MAX_POINTS) return;
    last = { x: e.clientX, y: e.clientY }; live.points.push(host.at(e.clientX, e.clientY)); host.redraw();
  });
  const end = (): void => {
    if (!live) return;
    if (live.points.length > 1) { const l = saved[liveCoin] ??= []; l.push(live); if (l.length > MAX_STROKES) l.shift(); write(); }
    live = null; changed();
  };
  sheet.addEventListener('pointerup', end); sheet.addEventListener('pointercancel', end);
  // The wheel still zooms the chart under the sheet.
  sheet.addEventListener('wheel', () => { sheet.hidden = true; setTimeout(() => { if (armed) sheet.hidden = false; }, 250); }, { passive: true });
  addEventListener('keydown', e => {
    if (!armed) return;
    if (e.key === 'Escape') setPenArmed(false);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoPen(host.coin()); host.redraw(); }
  });
  sync();
  return button;
}
