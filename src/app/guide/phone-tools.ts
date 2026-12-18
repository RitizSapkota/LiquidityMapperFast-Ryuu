import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import { openSheet } from '../sheet.ts';

/**
 * Ryuu (2026-12-18, owner: "for the phone mode can we have it like this please. easy to see and use", with a charting app's Tools list):
 * every study, panel and library indicator of the phone's chart in one sheet, in groups. A row lit is on, a dimmed row off; tapping the row
 * switches it, its "?" opens a line on what it shows. The page hands over the rows (what each reads and switches).
 */
export type ToolGroup = 'chart' | 'flow' | 'studies' | 'panels' | 'library' | 'scripts';
export interface ToolRow { id: string; name: string; about: string; group: ToolGroup; on(): boolean; set(on: boolean): void }

/** The groups in order with their headings (exported for the tests). */
export function toolGroups(): { id: ToolGroup; label: string }[] {
  return [
    { id: 'chart', label: t('Chart') },
    { id: 'flow', label: t('Ryuu order flow') },
    { id: 'studies', label: t('Studies') },
    { id: 'panels', label: t('Panels under the chart') },
    { id: 'library', label: t('Classic indicators') },
    { id: 'scripts', label: t('Your scripts') },
  ];
}

/** How many rows are on (the chart bar's badge). */
export const toolsOn = (rows: readonly ToolRow[]): number => rows.filter(r => r.on()).length;

export function openTools(rows: readonly ToolRow[], changed: () => void): void {
  openSheet(t('Tools'), body => {
    body.classList.add('pt-body');
    const count = el('p', { class: 'pt-count' });
    const paintCount = (): void => { count.textContent = t('{n} on', { n: toolsOn(rows) }); };
    const list = el('div', { class: 'pt-list' });
    for (const g of toolGroups()) {
      const mine = rows.filter(r => r.group === g.id);
      if (!mine.length) continue;
      list.append(el('h3', { class: 'pt-head', textContent: g.label }));
      for (const r of mine) {
        const about = el('p', { class: 'pt-about', textContent: r.about, hidden: true });
        const sw = el('span', { class: 'pt-switch', ariaHidden: 'true' });
        const main = el('button', { type: 'button', class: 'pt-main', role: 'switch' }, el('span', { class: 'pt-name', textContent: r.name }), sw);
        const help = el('button', { type: 'button', class: 'pt-help', ariaLabel: t('What is {name}?', { name: r.name }), textContent: '?', onclick: () => { about.hidden = !about.hidden; help.classList.toggle('on', !about.hidden); } });
        const row = el('div', { class: 'pt-row' }, el('div', { class: 'pt-line' }, main, help), about);
        const paint = (): void => { const on = r.on(); row.classList.toggle('on', on); main.setAttribute('aria-checked', String(on)); };
        main.onclick = () => { r.set(!r.on()); paint(); paintCount(); changed(); };
        paint();
        list.append(row);
      }
    }
    paintCount();
    body.append(count, list, el('p', { class: 'pb-note', textContent: t('Not financial advice.') }));
  });
}
