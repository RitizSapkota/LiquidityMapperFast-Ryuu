import { el } from './dom.ts';
import { togglePanel, type Panel } from './ui.ts';
import { t } from './i18n.ts';

/** Who publishes this page. */
export const AUTHOR = Object.freeze({
  name: 'Ryuu Capital',
  line: 'Ryuu Terminal',
  /** Where the page is published: what a screenshot and an alert's chart link carry. The address it is served from, wherever that is. */
  site: typeof location === 'undefined' || !/^https?:$/.test(location.protocol) ? 'https://ryuucapital.example/' : new URL('./', location.href).href,
  /** The licence notices and credits the code and its data owe (public/licenses/): kept, out of the way. */
  licenses: 'licenses/',
});

function link(href: string, label: string): HTMLAnchorElement {
  return el('a', { class: 'author-link', href, target: '_blank', rel: 'noopener noreferrer' }, el('b', { textContent: label }));
}

/** The about box: what this page is and who publishes it, with the licences one link away. Opens under `anchor`. */
export function toggleAuthor(anchor: HTMLElement): Panel | null {
  return togglePanel(anchor, { title: t('About'), width: 340, align: 'right' }, (_tools, body) => {
    body.classList.add('author-body');
    body.append(
      el('div', { class: 'author-card' },
        el('div', { class: 'avatar', textContent: 'R', ariaHidden: 'true' }),
        el('div', {}, el('strong', { textContent: AUTHOR.name }), el('p', { textContent: AUTHOR.line }))),
      el('p', { class: 'fine', textContent: t('It reads public exchange data straight from your browser, and nothing you do here is sent anywhere.') }),
      el('p', { class: 'fine', textContent: t('Notify, once you set it up, sends your alerts from your browser to the Telegram bot, ntfy topic or Discord webhook you chose, never through this site.') }),
      el('div', { class: 'author-links' }, link(AUTHOR.licenses, t('Licences'))),
    );
  });
}
