import { t } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';

/** Блок техпідтримки внизу меню профілю. */
export function supportFooter() {
  const link = (url, ic, name) => `<a href="${url}" target="_blank" rel="noopener">${icon(ic)} ${name}</a>`;
  return `<footer class="support">
    <p>${esc(t('support'))}</p>
    <div>${link('https://t.me/borschedtech', 'send', 'Telegram')}${link('https://www.instagram.com/borsch.edtech/', 'instagram', 'Instagram')}</div>
  </footer>`;
}
