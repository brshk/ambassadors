// Встановлення на телефон: кнопка (Android ставить одразу) і покрокова інструкція для iPhone та Android.
import { t } from './i18n.js';
import { call, getToken } from './api.js';
import { icon } from './icons.js';
import { esc, toast, modal } from './util.js';

let promptEvt = null;
const ua = navigator.userAgent;
const isIos = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
// Вбудовані браузери месенджерів не вміють ні встановлювати, ні входити через Google.
const inApp = /FBAN|FBAV|Instagram|Telegram|Viber|TikTok|Line\/|; wv\)/i.test(ua);
let tab = isIos ? 'ios' : 'android';

export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEvt = e; refresh(); });
window.addEventListener('appinstalled', () => {
  promptEvt = null;
  toast(t('installDone'));
  if (getToken()) call('clientEvent', { type: 'install' }).catch(() => {});
  refresh();
});

const STEP_ICONS = { ios: ['phone', 'share', 'addbox', 'check'], android: ['phone', 'more', 'addbox', 'check'] };

function stepsHtml(os) {
  return `<ol class="guide">${STEP_ICONS[os].map((ic, i) => `
    <li><span class="guide-ic">${icon(ic)}</span><div><b>${esc(t(`ins_${os}${i + 1}t`))}</b><p>${esc(t(`ins_${os}${i + 1}`))}</p></div></li>`).join('')}</ol>`;
}

export function installCard() {
  if (isStandalone()) return '';
  return `<section class="card install" id="install-card">${inner()}</section>`;
}

function inner() {
  return `
    <h3>${icon('download')} ${esc(t('installTitle'))}</h3>
    <p class="muted small">${esc(t('installLead'))}</p>
    ${inApp ? `<div class="alert warn">${esc(t('installInApp'))}</div>` : ''}
    <button class="btn accent big" data-install>${icon('addbox')} ${esc(t('installBtn'))}</button>
    <div class="seg" role="tablist">
      <button data-os="ios" class="${tab === 'ios' ? 'on' : ''}">iPhone</button>
      <button data-os="android" class="${tab === 'android' ? 'on' : ''}">Android</button>
    </div>
    ${stepsHtml(tab)}
    <button class="btn soft wide" data-copy>${icon('copy')} ${esc(t('copyLink'))}</button>`;
}

function refresh() {
  const el = document.getElementById('install-card');
  if (el) { if (isStandalone()) el.remove(); else { el.innerHTML = inner(); bindInstall(); } }
}

export function bindInstall() {
  const el = document.getElementById('install-card'); if (!el) return;
  el.querySelectorAll('[data-os]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.os; refresh(); }));
  el.querySelector('[data-install]')?.addEventListener('click', install);
  el.querySelector('[data-copy]')?.addEventListener('click', async () => {
    const url = location.origin + location.pathname;
    try { await navigator.clipboard.writeText(url); toast(t('linkCopied')); } catch (e) { toast(url); }
  });
}

/** Android/Chrome: системне вікно встановлення. iPhone: Apple не дає це зробити кнопкою, тому показуємо кроки. */
export async function install() {
  if (promptEvt) {
    promptEvt.prompt();
    await promptEvt.userChoice;
    promptEvt = null;
    return;
  }
  const os = isIos ? 'ios' : isAndroid ? 'android' : tab;
  modal({
    title: t(os === 'ios' ? 'installModalIos' : 'installModalAndroid'),
    body: `<p class="muted">${esc(t(os === 'ios' ? 'installIosWhy' : 'installAndroidWhy'))}</p>${stepsHtml(os)}`,
    actions: [{ label: t('understood'), kind: 'primary' }]
  });
}
