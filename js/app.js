import { t, getLang, setLang } from './i18n.js';
import { call, DEMO, getToken, setToken, setAuthLostHandler, demoReset } from './api.js';
import { $, esc, toast, errText, modal } from './util.js';
import { onQueueChange, stats, kick, clearAll } from './queue.js';
import { seedDemo, DEMO_USERS } from './demo.js';
import * as Amb from './amb.js';
import * as Admin from './admin.js';

const CFG = window.APP_CONFIG || {};
export const state = { boot: null };
const root = () => $('#app');

// ---------- PWA ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; renderInstall(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
function isStandalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone; }
function renderInstall() {
  const el = $('#install-slot'); if (!el) return;
  if (isStandalone()) { el.innerHTML = ''; return; }
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  if (installEvt) el.innerHTML = `<button class="btn ghost small" id="install-btn">📲 ${esc(t('install'))}</button>`;
  else if (ios) el.innerHTML = `<p class="muted small">📲 ${esc(t('installIos'))}</p>`;
  else el.innerHTML = '';
  $('#install-btn')?.addEventListener('click', async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; renderInstall(); });
}

// ---------- shell ----------
export function langSwitch() {
  return `<div class="lang-switch" role="group" aria-label="${esc(t('language'))}">
    <button data-lang="uk" class="${getLang() === 'uk' ? 'on' : ''}">УКР</button><button data-lang="ru" class="${getLang() === 'ru' ? 'on' : ''}">РУС</button></div>`;
}
function bindLang(rootEl, rerender) {
  rootEl.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
    setLang(b.dataset.lang);
    if (getToken()) call('setLang', { lang: b.dataset.lang }).catch(() => {});
    rerender();
  }));
}

/** Шапка застосунку: ім'я, роль, статус синхронізації, меню. */
export function header(extra = '') {
  const u = state.boot?.user;
  return `
  ${DEMO ? `<div class="demo-bar">🧪 ${esc(t('demoBanner'))}</div>` : ''}
  <header class="topbar">
    <div class="who">
      <div class="who-name">${esc(u?.name || '')}</div>
      <div class="who-sub">${esc(t('role_' + (u?.role || 'ambassador')))}${u?.city && u.role === 'ambassador' ? ' · ' + esc(u.city) : ''}</div>
    </div>
    ${extra}
    <span id="sync-pill" class="sync-pill" hidden></span>
    <button class="icon-btn" id="menu-btn" aria-label="Menu">☰</button>
  </header>`;
}

export function bindHeader(rerender) {
  $('#menu-btn')?.addEventListener('click', () => {
    const u = state.boot?.user;
    const m = modal({
      title: u?.name || '',
      body: `<p class="muted">${esc(u?.email || '')}</p>
        <div class="field"><label>${esc(t('language'))}</label>${langSwitch()}</div>
        <div id="install-slot"></div>
        ${DEMO ? `<hr><button class="btn ghost small" id="demo-reset">${esc(t('demoReset'))}</button>` : ''}`,
      actions: [{ label: t('logout'), kind: 'danger', value: 'logout' }],
      onClose: v => { if (v === 'logout') logout(); }
    });
    renderInstall();
    bindLang(m.el, () => { m.close(); rerender(); });
    m.el.querySelector('#demo-reset')?.addEventListener('click', async () => {
      demoReset(); await clearAll(); localStorage.removeItem('shift'); setToken(''); location.hash = ''; location.reload();
    });
  });
  updateSyncPill();
}

async function updateSyncPill(st) {
  const el = $('#sync-pill'); if (!el) return;
  st = st || await stats();
  if (!navigator.onLine) { el.hidden = false; el.className = 'sync-pill off'; el.textContent = '⚡ offline' + (st.pending ? ` · ${st.pending}` : ''); el.title = t('offline'); return; }
  if (st.pending) { el.hidden = false; el.className = 'sync-pill wait'; el.textContent = `⇡ ${st.pending}`; el.title = t('pendingUploads', { n: st.pending }); return; }
  if (st.failed) { el.hidden = false; el.className = 'sync-pill bad'; el.textContent = `! ${st.failed}`; el.title = t('syncFailed', { n: st.failed }); return; }
  el.hidden = true;
}
onQueueChange(st => updateSyncPill(st));
window.addEventListener('online', () => updateSyncPill());
window.addEventListener('offline', () => updateSyncPill());

// ---------- login ----------
function renderLogin(msg = '') {
  root().innerHTML = `
  ${DEMO ? `<div class="demo-bar">🧪 ${esc(t('demoBanner'))}</div>` : ''}
  <main class="screen center login">
    <div class="logo">🎒</div>
    <h1>${esc(t('appName'))}</h1>
    <p class="muted">${esc(t('tagline'))}</p>
    ${msg ? `<div class="alert bad">${esc(msg)}</div>` : ''}
    <div class="card">
      <p>${esc(t('signInGoogle'))}</p>
      <div id="gbtn" class="gbtn"></div>
      ${DEMO ? `
        <p class="muted small">${esc(t('demoLoginAs'))}</p>
        <div class="stack">
          <button class="btn" data-demo="amb">👤 ${esc(t('demoAmb'))}</button>
          <button class="btn" data-demo="amb2">👤 ${esc(t('demoAmb2'))}</button>
          <button class="btn" data-demo="newbie">✨ ${esc(t('demoNew'))}</button>
          <button class="btn" data-demo="director">👁 ${esc(t('demoDirector'))}</button>
          <button class="btn" data-demo="admin">🛠 ${esc(t('demoAdmin'))}</button>
        </div>` : ''}
    </div>
    ${langSwitch()}
    <div id="install-slot"></div>
  </main>`;
  bindLang(root(), () => renderLogin(msg));
  renderInstall();
  root().querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', () => {
    seedDemo();
    const u = DEMO_USERS[b.dataset.demo];
    doLogin('demo:' + JSON.stringify(u));
  }));
  if (!DEMO) mountGoogleButton();
}

function mountGoogleButton() {
  const el = $('#gbtn');
  if (!CFG.GOOGLE_CLIENT_ID) { el.innerHTML = `<div class="alert bad">${esc(t('googleNotConfigured'))}</div>`; return; }
  const init = () => {
    google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: r => doLogin(r.credential), ux_mode: 'popup', auto_select: false });
    google.accounts.id.renderButton(el, { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: getLang() === 'ru' ? 'ru' : 'uk', width: 280 });
  };
  if (window.google?.accounts?.id) return init();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = init;
  s.onerror = () => { el.innerHTML = `<div class="alert bad">${esc(t('err_network'))}</div>`; };
  document.head.appendChild(s);
}

async function doLogin(idToken) {
  root().querySelector('.card')?.classList.add('busy');
  try {
    const r = await call('login', { idToken });
    setToken(r.token);
    if (r.user.lang) setLang(r.user.lang);
    await boot();
  } catch (e) {
    renderLogin(errText(e));
  }
}

export async function logout() {
  try { await call('logout'); } catch (e) { /* */ }
  if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
  setToken(''); state.boot = null; localStorage.removeItem('boot');
  location.hash = '';
  renderLogin();
}

setAuthLostHandler(code => {
  setToken(''); state.boot = null; localStorage.removeItem('boot');
  renderLogin(t('err_' + code));
});

// ---------- profile (ПІБ + місто + згода) ----------
function renderProfile(err = '') {
  const b = state.boot, u = b.user;
  const amb = u.role === 'ambassador';
  root().innerHTML = `
  ${DEMO ? `<div class="demo-bar">🧪 ${esc(t('demoBanner'))}</div>` : ''}
  <main class="screen">
    <div class="row between"><h1>${esc(t('profileTitle'))}</h1>${langSwitch()}</div>
    <p class="muted">${esc(t(u.corporate ? 'profileIntroCorp' : 'profileIntro', { email: u.email }))}</p>
    ${err ? `<div class="alert bad">${esc(err)}</div>` : ''}
    <form id="pf" class="card">
      <div class="field"><label for="fn">${esc(t('fullName'))}</label>
        <input id="fn" name="fullName" required minlength="3" autocomplete="name" placeholder="${esc(t('fullNamePh'))}" value="${esc(u.fullName || '')}"></div>
      <div class="field"><label for="ct">${esc(t('city'))}</label>
        <select id="ct" name="city" ${amb ? 'required' : ''}><option value="">${esc(t('chooseCity'))}</option>
        ${b.settings.cities.map(c => `<option ${c === u.city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      ${amb ? `<div class="consent">
        <h3>📍 ${esc(t('consentTitle'))}</h3>
        <p class="small">${esc(t('consentText'))}</p>
        <label class="check"><input type="checkbox" name="consent" ${u.consent ? 'checked disabled' : 'required'}> ${esc(t('consentCheck'))}</label>
      </div>` : ''}
      <button class="btn primary big" type="submit">${esc(t('continue'))}</button>
    </form>
  </main>`;
  bindLang(root(), () => renderProfile(err));
  $('#pf').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    try {
      const r = await call('saveProfile', { fullName: f.get('fullName'), city: f.get('city'), consent: amb ? (u.consent || !!f.get('consent')) : false, lang: getLang() });
      state.boot.user = r.user; state.boot.needsProfile = r.needsProfile;
      if (amb && !localStorage.getItem('setupSeen')) return renderSetup();
      boot();
    } catch (e) { renderProfile(errText(e)); }
  });
}

function renderSetup() {
  root().innerHTML = `
  <main class="screen">
    <h1>📱 ${esc(t('setupTitle'))}</h1>
    <p>${esc(t('setupText'))}</p>
    <ol class="steps">
      <li>${esc(t('setup1'))}</li><li>${esc(t('setup2'))}</li><li>${esc(t('setup3'))}</li><li>${esc(t('setup4'))}</li>
    </ol>
    <div id="install-slot"></div>
    <button class="btn primary big" id="ok">${esc(t('understood'))}</button>
  </main>`;
  renderInstall();
  $('#ok').addEventListener('click', () => { localStorage.setItem('setupSeen', '1'); boot(); });
}

// ---------- boot / routing ----------
export async function boot() {
  if (!getToken()) return renderLogin();
  if (!state.boot) root().innerHTML = `<main class="screen center"><div class="spinner"></div><p class="muted">${esc(t('loading'))}</p></main>`;
  try {
    state.boot = await call('bootstrap');
    localStorage.setItem('boot', JSON.stringify(state.boot));
  } catch (e) {
    if (e.network) {
      const cached = localStorage.getItem('boot');
      if (cached) { state.boot = JSON.parse(cached); state.boot.offline = true; }
      else return renderLogin(t('err_network'));
    } else if (e.code === 'auth' || e.code === 'inactive') return; // обробник уже показав вхід
    else return renderLogin(errText(e));
  }
  if (state.boot.user.lang && state.boot.user.lang !== getLang()) setLang(state.boot.user.lang);
  route();
  kick();
}

export function route() {
  const b = state.boot; if (!b) return;
  if (b.needsProfile) return renderProfile();
  if (b.user.role === 'ambassador') Amb.render(root(), b);
  else Admin.render(root(), b);
}
window.addEventListener('hashchange', () => { if (state.boot && !state.boot.needsProfile) route(); });

export function rerender() { route(); }

boot();
