import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import { openSheet } from '../sheet.ts';
import { glyph, toolName, type GlyphName } from '../draw/bar.ts';
import type { DrawKind } from '../draw/model.ts';

/**
 * Ryuu (2026-12-18, owner: "Why the pencil on the chart top right. Have it at the bottom like on trading view and also add more tools like
 * the price range and stuff", with a charting app's Drawings sheet): every drawing tool as a tile in groups, a star on each to keep it in
 * Favourites at the top, and the brush, the price and date range, undo, redo and the list of drawings. A tile arms its tool and closes the sheet.
 * The price and date range is a drawing that stays (draw kind 'measure', 2026-12-18): it used to open the Range tool's report over the chart and
 * leave nothing drawn.
 */
export interface PhoneDrawHost {
  arm(kind: DrawKind): void;
  armed(): DrawKind | null;
  brush(): void;
  brushOn(): boolean;
  undo(): void;
  redo(): void;
  list(): void;
}
type TileId = DrawKind | 'brush';
interface Tile { id: TileId; name: string; glyph: GlyphName }

/** The groups of tiles in order (exported for the tests). */
export function drawGroups(): { label: string; tiles: Tile[] }[] {
  const k = (id: DrawKind, g: GlyphName = id as GlyphName): Tile => ({ id, name: toolName(id), glyph: g });
  return [
    { label: t('Lines'), tiles: [k('trend'), k('level'), k('vline'), k('channel')] },
    { label: t('Fibonacci'), tiles: [k('fib')] },
    { label: t('Forecasting and measurement'), tiles: [k('position'), k('measure', 'range')] },
    { label: t('Shapes and notes'), tiles: [k('zone'), k('note'), { id: 'brush', name: t('Brush'), glyph: 'brush' }] },
  ];
}

const FAV = 'ryuu-draw-favs-v1';
// A favourite kept from before the range became a drawing ('range') is the drawing now.
const readFavs = (): TileId[] => { try { const v = JSON.parse(localStorage.getItem(FAV) ?? '[]'); return Array.isArray(v) ? (v as string[]).map(x => (x === 'range' ? 'measure' : x) as TileId) : []; } catch { return []; } };
const writeFavs = (v: TileId[]): void => { try { localStorage.setItem(FAV, JSON.stringify(v)); } catch { /* storage off */ } };

export function openDrawings(host: PhoneDrawHost): void {
  const s = openSheet(t('Drawings'), body => {
    body.classList.add('pd-body');
    const all = drawGroups(), byId = new Map(all.flatMap(g => g.tiles).map(x => [x.id, x]));
    const run = (x: Tile): void => {
      s.close();
      if (x.id === 'brush') host.brush(); else host.arm(x.id);
    };
    const paint = (): void => {
      body.replaceChildren();
      const favs = readFavs().filter(id => byId.has(id));
      const on = (x: Tile): boolean => x.id === 'brush' ? host.brushOn() : host.armed() === x.id;
      const tile = (x: Tile): HTMLElement => {
        const fav = favs.includes(x.id);
        const star = el('button', { type: 'button', class: `pd-star${fav ? ' fav' : ''}`, ariaLabel: fav ? t('Remove from favourites') : t('Add to favourites'), textContent: fav ? '★' : '☆',
          onclick: e => { e.stopPropagation(); writeFavs(fav ? favs.filter(f => f !== x.id) : [...favs, x.id]); paint(); } });
        const b = el('button', { type: 'button', class: `pd-tile${on(x) ? ' on' : ''}`, onclick: () => run(x) }, glyph(x.glyph), el('span', { textContent: x.name }));
        return el('div', { class: 'pd-cell' }, b, star);
      };
      const group = (label: string, tiles: Tile[]): HTMLElement[] => tiles.length ? [el('h3', { class: 'pt-head', textContent: label }), el('div', { class: 'pd-grid' }, ...tiles.map(tile))] : [];
      body.append(
        ...group(t('Favourites'), favs.map(id => byId.get(id)!)),
        ...all.flatMap(g => group(g.label, g.tiles)),
        el('div', { class: 'pd-actions' },
          el('button', { type: 'button', class: 'pd-act', onclick: () => host.undo() }, glyph('undo'), el('span', { textContent: t('Undo') })),
          el('button', { type: 'button', class: 'pd-act', onclick: () => host.redo() }, glyph('redo'), el('span', { textContent: t('Redo') })),
          el('button', { type: 'button', class: 'pd-act', onclick: () => { s.close(); host.list(); } }, glyph('list'), el('span', { textContent: t('My drawings') }))),
      );
    };
    paint();
  });
}
