/**
 * Ryuu Capital (2026-12-20, owner: "multiple windows / workspaces"): the pure parts of the terminal's multi-window layouts and named
 * workspaces (workspace-tabs.ts draws them). Kept apart so the tests can check the maths without a page.
 *
 * - A layout puts up to four tabs on the screen at once: one, two side by side, two stacked, one large with two beside it, or four.
 * - Each Chart tab keeps its settings under a storage slot of its own (`ryuu-c2@<tab id>:`), so every chart has its own coin, timeframe,
 *   chart type and indicators. Chart tabs made before slots existed keep the old shared keys (`ryuu-c2:`), the first of them only.
 * - A named workspace is the tabs, the layout and each chart's settings and indicators, saved under a name the member chooses.
 */

export type GridLayout = '1' | '2v' | '2h' | '3' | '4';
export interface Cell { x: number; y: number; w: number; h: number }
export const GRID_LAYOUTS: Readonly<Record<GridLayout, readonly Cell[]>> = {
  '1': [{ x: 0, y: 0, w: 1, h: 1 }],
  '2v': [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }],
  '2h': [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }],
  '3': [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }],
  '4': [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }],
};
export const LAYOUT_ORDER: readonly GridLayout[] = ['1', '2v', '2h', '3', '4'];
export const isLayout = (v: unknown): v is GridLayout => typeof v === 'string' && v in GRID_LAYOUTS;

export interface Rect { left: number; top: number; width: number; height: number }
/**
 * The cells of `layout` in whole pixels inside a `width` × `height` area: neighbouring cells share an edge exactly (no gap and no overlap
 * from rounding), and every cell but those on the right and bottom edges gives up `gap` pixels for the divider line.
 */
export function cellRects(layout: GridLayout, width: number, height: number, gap = 1): Rect[] {
  const W = Math.max(0, Math.round(width)), H = Math.max(0, Math.round(height));
  return GRID_LAYOUTS[layout].map(c => {
    const l = Math.round(c.x * W), r = Math.round((c.x + c.w) * W), t = Math.round(c.y * H), b = Math.round((c.y + c.h) * H);
    const gr = r < W ? gap : 0, gb = b < H ? gap : 0;
    return { left: l, top: t, width: Math.max(0, r - l - gr), height: Math.max(0, b - t - gb) };
  });
}

/**
 * The tabs shown in the layout's cells: the saved ones that are still open and not repeated, the focused tab always among them (in its
 * saved cell, else the first), and empty cells filled with the open tabs in their order. Fewer open tabs than cells gives fewer cells.
 */
export function fillPanes(layout: GridLayout, saved: readonly string[], open: readonly string[], focused: string): string[] {
  const n = GRID_LAYOUTS[layout].length, seen = new Set<string>(), out: string[] = [];
  for (const id of saved) if (open.includes(id) && !seen.has(id) && out.length < n) { seen.add(id); out.push(id); }
  if (open.includes(focused) && !seen.has(focused)) { if (out.length >= n) seen.delete(out.pop()!); out.unshift(focused); seen.add(focused); }
  for (const id of open) { if (out.length >= n) break; if (!seen.has(id)) { seen.add(id); out.push(id); } }
  return out;
}
/** The layout to use for `count` panes: the asked one when it has room for all of them, else the largest that is filled. */
export function layoutFor(layout: GridLayout, count: number): GridLayout {
  if (count >= GRID_LAYOUTS[layout].length) return layout;
  return count >= 3 ? '3' : count === 2 ? (layout === '2h' ? '2h' : '2v') : '1';
}
/** The layouts the Desk (the terminal's own tab, whose page holds the tab bar) can share: it takes the left column, full height. */
export const DESK_LAYOUTS: readonly GridLayout[] = ['1', '2v', '3'];
/** Below this width (px) a layout of three or four cells is drawn as two side by side: each cell would be narrower than a phone's chart. */
export const NARROW_PX = 1024;
/**
 * The layout drawn at a width (Tester, 2026-12-20): on a phone one tab (no cells, so no hidden charts load in the background), below
 * NARROW_PX at most two side by side, else the layout chosen. The layout chosen is kept, and comes back on a wider screen.
 */
export function fitLayout(layout: GridLayout, width: number, phone: boolean): GridLayout {
  if (phone) return '1';
  return width < NARROW_PX && GRID_LAYOUTS[layout].length > 2 ? '2v' : layout;
}
/**
 * The cells of a layout for the open tabs: `fillPanes`, with the Desk kept to the first cell of a layout it can share and left out of the
 * others (where the focused tab, if it is the Desk, gives way to the first other tab). Returns the layout actually used and its tabs.
 */
export function arrangePanes(layout: GridLayout, saved: readonly string[], open: readonly string[], focused: string, desk = 'terminal'): { layout: GridLayout; panes: string[] } {
  const deskOk = DESK_LAYOUTS.includes(layout);
  const pool = deskOk ? open : open.filter(id => id !== desk);
  const focus = pool.includes(focused) ? focused : saved.find(id => pool.includes(id)) ?? pool[0] ?? focused;
  let panes = fillPanes(layout, saved, pool, focus);
  const at = panes.indexOf(desk);
  if (at > 0) panes = [desk, ...panes.filter(id => id !== desk)];
  const used = layoutFor(layout, panes.length);
  if (used !== layout && !DESK_LAYOUTS.includes(used)) panes = panes.filter(id => id !== desk);
  return { layout: layoutFor(used, panes.length), panes };
}
/** Put tab `id` in the focused cell (it was shown elsewhere: the two swap places). */
export function placeInPane(panes: readonly string[], focused: string, id: string): string[] {
  const at = panes.indexOf(focused), was = panes.indexOf(id), out = [...panes];
  if (at < 0) return out;
  if (was >= 0) out[was] = focused;
  out[at] = id;
  return out;
}

// ---- chart slots ----------------------------------------------------------------------------------------------------------------------------

/** A slot name as the page's address carries it: the tab's id, letters, digits and dashes only. */
export const cleanSlot = (v: unknown): string | null => typeof v === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(v) ? v : null;
/** The storage prefix of a chart's own keys: the old shared one with no slot. */
export const slotPrefix = (slot: string | null): string => slot ? `ryuu-c2@${slot}:` : 'ryuu-c2:';
/** The keys of a chart kept in a named workspace: its settings (coin, timeframe, chart type, layers), its indicators and its drawings. */
/** A chart's coin and the coin its saved choices were made on: its own in every Chart tab (ryuu-extras.ts `isolateSecondChart`). */
export const CHART_COIN_KEYS: readonly string[] = ['lmf.coin', 'lmf.coin.saved'];
export const PRESET_KEYS = ['hlm-app-v2', 'hlm-scripts-v1', 'hlm-drawings-v1', 'lmf.coin', 'lmf.coin.saved'] as const;
/** The slot a storage key belongs to (null: not a slotted chart's key). */
export const slotOfKey = (key: string): string | null => /^ryuu-c2@([A-Za-z0-9-]{1,40}):/.exec(key)?.[1] ?? null;
/** The slotted keys no open Chart tab (nor a chart window of its own) uses any more: to be removed. */
export const staleSlotKeys = (keys: readonly string[], inUse: ReadonlySet<string>): string[] => keys.filter(k => { const s = slotOfKey(k); return s !== null && !inUse.has(s); });
/** Whether `key` is one of a slotted chart's settings, indicators or drawings (the keys that follow a member to any browser). */
export const isSlotKey = (key: string): boolean => /^ryuu-c2@[A-Za-z0-9-]{1,40}:(hlm-app-v2|hlm-scripts-v1|hlm-drawings-v1|lmf\.coin|lmf\.coin\.saved)$/.test(key);

// ---- named workspaces -----------------------------------------------------------------------------------------------------------------------

/** Each chart tab's saved settings by its slot ('' for the old shared one): storage key (without prefix) → value. */
export type ChartSettings = Record<string, Partial<Record<(typeof PRESET_KEYS)[number], string>>>;
export interface NamedWs<W = unknown> {
  name: string; at: number; ws: W;
  /** The charts' settings as they are (saves from before 2026-12-20's packing, or where the browser cannot pack). */
  charts?: ChartSettings;
  /** The charts' settings packed (`packCharts`): what a save holds. */
  z?: string;
}
export const MAX_NAMED = 20, NAMED_LIMIT = 300_000;
const nameOf = (v: unknown): string | undefined => { const n = typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 32) : ''; return n || undefined; };
export { nameOf as cleanWsName };

/** The saved named workspaces, cleaned: a name and a tab set each, names unique (case aside, the newest kept), newest first, at most 20. */
export function readNamed<W>(saved: unknown, readWs: (v: unknown) => W): NamedWs<W>[] {
  const list = Array.isArray(saved) ? saved : [], out: NamedWs<W>[] = [], seen = new Set<string>();
  const sorted = list.filter(x => x && typeof x === 'object').sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  for (const x of sorted) {
    const name = nameOf(x.name);
    if (!name || seen.has(name.toLowerCase()) || out.length >= MAX_NAMED) continue;
    seen.add(name.toLowerCase());
    const item: NamedWs<W> = { name, at: Number(x.at) || 0, ws: readWs(x.ws) };
    if (typeof x.z === 'string' && x.z.startsWith(PACKED) && x.z.length <= NAMED_LIMIT) item.z = x.z;
    else item.charts = readCharts(x.charts);
    out.push(item);
  }
  return out;
}
/** Charts' settings as saved, cleaned: slots by name, and only the keys a workspace keeps. */
export function readCharts(saved: unknown): ChartSettings {
  const charts: ChartSettings = {};
  if (saved && typeof saved === 'object') for (const [slot, v] of Object.entries(saved as Record<string, unknown>)) {
    if (slot !== '' && !cleanSlot(slot) || !v || typeof v !== 'object') continue;
    const keep: ChartSettings[string] = {};
    for (const k of PRESET_KEYS) { const s = (v as Record<string, unknown>)[k]; if (typeof s === 'string') keep[k] = s; }
    charts[slot] = keep;
  }
  return charts;
}

/**
 * Packing (Ryuu, 2026-12-20, Tester: one four-chart workspace took 111,339 characters, its indicators alone 19,712 a chart, so the 180,000 the
 * account keeps held one): the charts' settings as JSON, deflated and written in base64 behind a version mark. Settings repeat a great deal (the
 * same indicator sources in every chart), so they pack many times smaller. Null where the browser has no CompressionStream: kept as they are.
 */
const PACKED = 'd1:';
export const packCharts = (charts: ChartSettings): Promise<string | null> => packText(JSON.stringify(charts));
export async function packText(text: string): Promise<string | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return PACKED + btoa(bin);
}
/** The charts' settings of a packed save; null when it cannot be read (damaged, or a browser with no DecompressionStream). */
export async function unpackCharts(z: string): Promise<ChartSettings | null> {
  try { const text = await unpackText(z); return text === null ? null : readCharts(JSON.parse(text)); } catch { return null; }
}
/** The text a pack holds; null when it cannot be read. */
export async function unpackText(z: string): Promise<string | null> {
  if (!z.startsWith(PACKED) || typeof DecompressionStream === 'undefined') return null;
  try {
    const bin = atob(z.slice(PACKED.length)), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
  } catch { return null; }
}
/** A named workspace's charts' settings, packed or not. */
export const chartsOf = async (w: NamedWs): Promise<ChartSettings> => w.z ? await unpackCharts(w.z) ?? {} : w.charts ?? {};

/** Save (or replace, by name) a workspace; refused (null) when the list would grow past the size the account keeps or past MAX_NAMED. */
export function saveNamed<W>(list: readonly NamedWs<W>[], item: NamedWs<W>): NamedWs<W>[] | null {
  const name = nameOf(item.name);
  if (!name) return null;
  const others = list.filter(x => x.name.toLowerCase() !== name.toLowerCase());
  // A new name past MAX_NAMED is refused, never pushes the oldest out unasked.
  if (others.length >= MAX_NAMED) return null;
  const next = [{ ...item, name }, ...others];
  return JSON.stringify(next).length > NAMED_LIMIT ? null : next;
}
export const dropNamed = <W>(list: readonly NamedWs<W>[], name: string): NamedWs<W>[] => list.filter(x => x.name.toLowerCase() !== name.toLowerCase());
