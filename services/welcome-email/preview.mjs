// node preview.mjs: writes the welcome email to preview.html, to look at in a browser. Uses SITE_URL etc. from the environment.
import { writeFile } from 'node:fs/promises';
import { renderWelcome } from './email.mjs';
import { settings } from './handler.mjs';

const { html } = renderWelcome(settings().links);
await writeFile('preview.html', html, 'utf8');
console.log('Wrote preview.html');
