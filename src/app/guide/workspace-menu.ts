import { el } from '../dom.ts';
import { t, tn } from '../i18n.ts';
import { clock } from '../format.ts';
import type { Kept } from './workspace-keep.ts';
import { GRID_LAYOUTS, LAYOUT_ORDER, DESK_LAYOUTS, NARROW_PX, type GridLayout } from './workspace-grid.ts';
import { layoutNow, pickLayout, namedNow, saveWorkspace, loadWorkspace, deleteWorkspace, defaultWorkspace, isVisitor, keptNow, putBack } from './workspace-tabs.ts';

/**
 * Ryuu Capital (2026-12-20, owner: "multiple windows / workspaces"): the menu under the tab bar's ◫ button. Layout: up to four tabs on the
 * screen at once (cells the open tabs cannot fill get new Chart tabs). Workspaces: the tabs, layout and each chart's settings and
 * indicators saved under a name, opened again with one click; members' workspaces follow them to any browser (workspace-sync.ts), a
 * visitor's are not kept.
 */

const layoutName = (k: GridLayout): string => ({ '1': t('One'), '2v': t('Two side by side'), '2h': t('Two stacked'), '3': t('Three'), '4': t('Four') })[k];
/** What a kept copy was made before (workspace-keep.ts). */
const keptName = (k: Kept): string => k.why === 'open' ? t('Before opening "{name}"', { name: k.name ?? '' }) : k.why === 'default' ? t('Before going back to the default') : k.why === 'back' ? t('Before putting a copy back') : t('Before your account\'s tabs were put here');
let pop: HTMLElement | null = null, unhook: (() => void) | null = null;

function close(): void { pop?.remove(); pop = null; unhook?.(); unhook = null; }
function icon(layout: GridLayout): HTMLElement {
  const box = el('span', { class: 'wsm-icon' });
  for (const c of GRID_LAYOUTS[layout]) {
    const cell = el('i');
    Object.assign(cell.style, { left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` });
    box.append(cell);
  }
  return box;
}

function render(anchor: HTMLElement, note = ''): void {
  if (!pop) return;
  const now = layoutNow(), visitor = isVisitor(), list = namedNow();
  const layouts = el('div', { class: 'wsm-layouts', role: 'group' });
  layouts.setAttribute('aria-label', t('Layout'));
  for (const k of LAYOUT_ORDER) {
    const b = el('button', { type: 'button', class: 'wsm-layout', onclick: () => { pickLayout(k); render(anchor); } }, icon(k), el('span', { textContent: layoutName(k) }));
    b.setAttribute('aria-pressed', String(k === now));
    // Three or four cells need a wide screen (workspace-grid.ts `fitLayout`): below it they are drawn as two side by side.
    const narrow = innerWidth < NARROW_PX && GRID_LAYOUTS[k].length > 2;
    if (narrow) b.classList.add('wsm-narrow');
    b.title = DESK_LAYOUTS.includes(k) ? layoutName(k) : `${layoutName(k)} · ${t('Chart and app tabs only: the Desk shares the side-by-side layouts')}`;
    if (narrow) b.title += ` · ${t('Shown as two side by side on a screen narrower than {px} px', { px: NARROW_PX })}`;
    layouts.append(b);
  }
  const rows = list.map(w => {
    const charts = ((w.ws as { tabs?: { kind?: string }[] }).tabs ?? []).filter(x => x.kind === 'chart').length;
    const open = el('button', { type: 'button', class: 'wsm-open', onclick: () => { void loadWorkspace(w.name); close(); } },
      el('b', { textContent: w.name }), el('span', { textContent: `${tn((w.ws as { tabs?: unknown[] }).tabs?.length ?? 1, '{n} tab', '{n} tabs')} · ${tn(charts, '{n} chart', '{n} charts')}` }));
    const del = el('button', { type: 'button', class: 'wsm-del', textContent: '×', onclick: () => {
      if (del.dataset.sure) { deleteWorkspace(w.name); render(anchor); return; }
      del.dataset.sure = '1'; del.textContent = t('Delete?'); del.classList.add('sure');
    } });
    del.setAttribute('aria-label', t('Delete {name}', { name: w.name }));
    return el('div', { class: 'wsm-row' }, open, del);
  });
  // What was open before a workspace or the default took its place: each goes back with one press (workspace-keep.ts).
  const kept = keptNow().map(k => {
    const b = el('button', { type: 'button', class: 'wsm-open', onclick: () => { putBack(k.id); close(); } },
      el('b', { textContent: keptName(k) }), el('span', { textContent: `${clock(k.at, true)} · ${tn((k.ws as { tabs?: unknown[] }).tabs?.length ?? 1, '{n} tab', '{n} tabs')}` }));
    b.title = t('Put these tabs back, with their charts\' settings, drawings and alerts');
    return el('div', { class: 'wsm-row' }, b);
  });
  const name = el('input', { type: 'text', class: 'wsm-name', maxLength: 32, placeholder: t('Name, e.g. Scalp BTC'), disabled: visitor }) as HTMLInputElement;
  name.setAttribute('aria-label', t('Workspace name'));
  const save = async (): Promise<void> => {
    const r = await saveWorkspace(name.value);
    if (!pop?.isConnected) return;
    render(anchor, r === 'saved' ? t('Saved "{name}".', { name: name.value.trim() }) : r === 'many' ? t('{n} workspaces are kept at most: delete one first.', { n: 20 }) : r === 'full' ? t('Too large to keep: delete a saved workspace first.') : t('Give it a name first.'));
  };
  name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') void save(); else if (e.key === 'Escape') close(); });
  const saveBtn = el('button', { type: 'button', class: 'wsm-save', textContent: t('Save'), disabled: visitor, onclick: () => void save() });
  pop.replaceChildren(
    el('h4', { textContent: t('Layout') }), layouts,
    el('p', { class: 'wsm-hint', textContent: t('Click a tab to show it in the outlined cell. Empty cells get new Chart tabs, each with its own coin, timeframe and indicators.') }),
    el('h4', { textContent: t('Workspaces') }),
    ...(rows.length ? rows : [el('p', { class: 'wsm-hint', textContent: t('No saved workspaces yet.') })]),
    el('div', { class: 'wsm-saverow' }, name, saveBtn),
    el('p', { class: 'wsm-hint', textContent: visitor ? t('Members can save workspaces to their account.') : t('Saves the open tabs, the layout and each chart\'s settings, indicators and drawings. Kept in your account.') }),
    ...(note ? [el('p', { class: 'wsm-note', role: 'status', textContent: note })] : []),
    el('button', { type: 'button', class: 'wsm-default', textContent: t('Back to the default (the Desk alone)'), onclick: () => { defaultWorkspace(); close(); } }),
    ...(kept.length ? [el('h4', { textContent: t('Kept before a change') }), ...kept] : []),
  );
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.round(Math.max(4, Math.min(r.left, innerWidth - 324)))}px`;
  pop.style.top = `${Math.round(r.bottom + 2)}px`;
}

export function toggleWorkspaceMenu(anchor: HTMLElement): void {
  if (pop) { close(); return; }
  pop = el('div', { class: 'ws-pop wsm', role: 'dialog' });
  pop.setAttribute('aria-label', t('Layouts and workspaces'));
  document.body.append(pop);
  render(anchor);
  const away = (e: MouseEvent): void => { if (pop && !pop.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
  addEventListener('mousedown', away, true);
  addEventListener('keydown', esc);
  // Another window saved or deleted one: drawn again, unless a name is being typed here.
  const saved = (): void => { if (pop && !pop.querySelector<HTMLInputElement>('.wsm-name')?.value) render(anchor); };
  addEventListener('ryuu-ws-saved', saved);
  unhook = () => { removeEventListener('mousedown', away, true); removeEventListener('keydown', esc); removeEventListener('ryuu-ws-saved', saved); };
}
