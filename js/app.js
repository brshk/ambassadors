import { t, getLang, setLang } from './i18n.js';
import { call, DEMO, getToken, setToken, setAuthLostHandler, demoReset } from './api.js';
import { $, esc, toast, errText, modal, ymd, roleKey, confirmDialog, avatarHtml, avatarFromFile, getTheme, setTheme, applyTheme } from './util.js';
import { onQueueChange, stats, kick, clearAll, failedInfo, retryFailed } from './queue.js';
import { seedDemo, DEMO_USERS } from './demo.js';
import { supportFooter } from './support.js';
import { icon, LOGO } from './icons.js';
import { installCard, bindInstall } from './install.js';
import { geoCard, bindGeoCard } from './geo.js';
import * as Amb from './amb.js';
import * as Admin from './admin.js';

const CFG = window.APP_CONFIG || {};
export const state = { boot: null };
const root = () => $('#app');

// ---------- PWA ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------- shell ----------
export function langSwitch() {
  return `<div class="lang-switch" role="group" aria-label="${esc(t('language'))}">
    <button data-lang="uk" class="${getLang() === 'uk' ? 'on' : ''}">УКР</button><button data-lang="ru" class="${getLang() === 'ru' ? 'on' : ''}">РУС</button></div>`;
}
export function themeSwitch() {
  const cur = getTheme();
  return `<div class="lang-switch" role="group" aria-label="${esc(t('theme'))}">${[['auto', 'themeAuto'], ['light', 'themeLight'], ['dark', 'themeDark']]
    .map(([m, k]) => `<button type="button" data-mode="${m}" class="${cur === m ? 'on' : ''}">${esc(t(k))}</button>`).join('')}</div>`;
}
function bindLang(rootEl, rerender) {
  rootEl.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
    setLang(b.dataset.lang);
    if (getToken()) call('setLang', { lang: b.dataset.lang }).catch(() => {});
    rerender();
  }));
}

applyTheme();
const initials = u => ((u?.firstName?.[0] || u?.name?.[0] || '') + (u?.lastName?.[0] || '')).toUpperCase();

// Стара адреса лишилась тільки для того, щоб довідправити незавершене й показати нову.
const NEW_URL = 'https://itstep-ambassadors.vercel.app/';
const OLD_ADDRESS = location.hostname === 'brshk.github.io';

/** Чи є на телефоні те, що на нову адресу не перенесеться: відкрита зміна або черга. */
async function hasUnsent() {
  if (Object.keys(localStorage).some(k => k.startsWith('shift_'))) return true;
  const [st, f] = await Promise.all([stats(), failedInfo()]);
  return st.pending > 0 || f.retryable > 0;
}

function renderMoved() {
  root().innerHTML = `
  <main class="screen">
    <div class="row between brand"><span class="row gap">${LOGO}<b>${esc(t('appName'))}</b></span>${langSwitch()}</div>
    <h1>${esc(t('movedTitle'))}</h1>
    <p>${esc(t('movedText'))}</p>
    <section class="card">
      <ol class="steps"><li>${esc(t('moved1'))}</li><li>${esc(t('moved2'))}</li><li>${esc(t('moved3'))}</li></ol>
      <p class="small"><b>${esc(NEW_URL)}</b></p>
      <a class="btn primary big" href="${NEW_URL}" target="_blank" rel="noopener">${esc(t('movedOpen'))}</a>
      <button class="btn soft wide" id="moved-copy">${esc(t('movedCopy'))}</button>
    </section>
  </main>`;
  bindLang(root(), renderMoved);
  $('#moved-copy').addEventListener('click', () => navigator.clipboard.writeText(NEW_URL).then(() => toast(t('movedCopied'))).catch(() => {}));
}

/** Шапка застосунку: аватар, ім'я, статус синхронізації, меню. */
export function header(extra = '') {
  const u = state.boot?.user;
  return `
  ${DEMO ? `<div class="demo-bar">${esc(t('demoBanner'))}</div>` : ''}
  ${OLD_ADDRESS ? `<div class="alert bad">${esc(t('movedSoon'))}</div>` : ''}
  <header class="topbar">
    <button class="avatar" id="menu-btn" aria-label="${esc(t('navProfile'))}">${avatarHtml(u)}</button>
    <div class="who">
      <div class="who-name">${esc(u?.firstName ? u.firstName + ' ' + u.lastName : u?.name || '')}</div>
      <div class="who-sub">${esc(t(u ? roleKey(u) : 'role_ambassador'))}${u?.city && u.role === 'ambassador' ? ' · ' + esc(u.city) : ''}</div>
    </div>
    ${extra}
    <span id="sync-pill" class="sync-pill" hidden></span>
  </header>`;
}

export function openMenu(rerender) {
  const u = state.boot?.user;
  const m = modal({
    title: u?.name || '',
    body: `<div class="me-photo">${avatarHtml(u, 'lg')}<div class="row gap wrap"><button class="btn soft small" id="av-pick">${esc(t(u?.avatar ? 'avatarChange' : 'avatarAdd'))}</button>${u?.avatar ? `<button class="btn ghost small" id="av-del">${esc(t('avatarRemove'))}</button>` : ''}</div><input type="file" id="av-file" accept="image/*" hidden><p class="muted small">${esc(t('avatarHint'))}</p></div>
      <p class="muted">${esc(u?.email || '')}${u?.phone ? '<br>' + esc(u.phone) : ''}</p>
      <div class="field"><label>${esc(t('language'))}</label>${langSwitch()}</div>
      <div class="field"><label>${esc(t('theme'))}</label>${themeSwitch()}</div>
      <button class="btn soft wide" id="edit-me">${icon('edit')} ${esc(t('editProfile'))}</button>
      ${installCard()}
      ${DEMO ? `<hr><button class="btn ghost small" id="demo-reset">${esc(t('demoReset'))}</button>` : ''}
      ${supportFooter()}`,
    actions: [{ label: t('logout'), kind: 'danger', value: 'logout' }],
    onClose: v => { if (v === 'logout') logout(); }
  });
  bindInstall();
  m.el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    setTheme(b.dataset.mode);
    m.el.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
  }));
  bindLang(m.el, () => { m.close(); rerender(); });
  const saveAv = async v => {
    try { await call('setAvatar', { avatar: v }); state.boot.user.avatar = v; toast(t(v ? 'avatarDone' : 'avatarGone')); m.close(); rerender(); }
    catch (e) { toast(errText(e), 'bad'); }
  };
  m.el.querySelector('#av-pick').addEventListener('click', () => m.el.querySelector('#av-file').click());
  m.el.querySelector('#av-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    let v = ''; try { v = await avatarFromFile(f); } catch (x) { return toast(t('avatarBad'), 'bad'); }
    saveAv(v);
  });
  m.el.querySelector('#av-del')?.addEventListener('click', () => saveAv(''));
  m.el.querySelector('#edit-me').addEventListener('click', () => { m.close(); renderProfile(); });
  m.el.querySelector('#demo-reset')?.addEventListener('click', async () => {
    demoReset(); await clearAll(); localStorage.removeItem('shift'); setToken(''); location.hash = ''; location.reload();
  });
}

export function bindHeader(rerender) {
  $('#menu-btn')?.addEventListener('click', () => openMenu(rerender));
  $('#sync-pill')?.addEventListener('click', showFailed);
  updateSyncPill();
}

/** Дотик по «! N»: що не вивантажилось і повторна спроба. */
async function showFailed() {
  if (!$('#sync-pill')?.classList.contains('bad')) return;
  const f = await failedInfo();
  if (!f.retryable) return toast(t('syncLost', { n: f.total, e: f.codes }), 'bad');
  if (await confirmDialog(t('syncKeptTitle'), t('syncKept', { n: f.retryable, e: f.codes }), t('retry'), t('cancel'))) await retryFailed();
}

async function updateSyncPill(st) {
  const el = $('#sync-pill'); if (!el) return;
  st = st || await stats();
  if (!navigator.onLine) { el.hidden = false; el.className = 'sync-pill off'; el.textContent = 'offline' + (st.pending ? ` · ${st.pending}` : ''); el.title = t('offline'); return; }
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
  ${DEMO ? `<div class="demo-bar">${esc(t('demoBanner'))}</div>` : ''}
  <main class="screen login">
    <div class="row between brand"><span class="row gap">${LOGO}<b>${esc(t('appName'))}</b></span>${langSwitch()}</div>
    <section class="hero">
      <h1>${esc(t('heroTitle'))}</h1>
      <p>${esc(t('heroText'))}</p>
      <div class="hero-chips"><span>${icon('clock')} ${esc(t('shift'))}</span><span>${icon('route')} GPS</span><span>${icon('camera')} ${esc(t('photos'))}</span></div>
    </section>
    ${msg ? `<div class="alert bad">${esc(msg)}</div>` : ''}
    <section class="card signin">
      <p class="small muted">${esc(t('signInGoogle'))}</p>
      <div id="gbtn" class="gbtn"></div>
      <div class="or-line"><span>${esc(t('orEmail'))}</span></div>
      <form id="mail-form">
        <div class="field"><label for="mail-in">${esc(t('emailAny'))}</label><input id="mail-in" name="email" type="email" required autocomplete="email" inputmode="email"></div>
        <button class="btn primary wide" type="submit">${esc(t('getCode'))}</button>
      </form>
      ${DEMO ? `
        <p class="muted small">${esc(t('demoLoginAs'))}</p>
        <div class="stack">
          <button class="btn soft" data-demo="amb">${esc(t('demoAmb'))}</button>
          <button class="btn soft" data-demo="amb2">${esc(t('demoAmb2'))}</button>
          <button class="btn soft" data-demo="newbie">${esc(t('demoNew'))}</button>
          <button class="btn soft" data-demo="director">${esc(t('demoDirector'))}</button>
          <button class="btn soft" data-demo="marketer">${esc(t('demoMarketer'))}</button>
          <button class="btn soft" data-demo="admin">${esc(t('demoAdmin'))}</button>
        </div>` : ''}
    </section>
    ${installCard()}
  </main>`;
  bindLang(root(), () => renderLogin(msg));
  bindInstall();
  root().querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', () => {
    seedDemo();
    const u = DEMO_USERS[b.dataset.demo];
    doLogin('demo:' + JSON.stringify(u));
  }));
  bindMailLogin();
  if (!DEMO) mountGoogleButton();
}

// ---------- вхід кодом на пошту ----------
const busy = (form, on) => form.querySelectorAll('button').forEach(b => { b.disabled = on; });

function bindMailLogin() {
  const form = $('#mail-form');
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const email = String(new FormData(form).get('email')).trim().toLowerCase();
    busy(form, true);
    try { const r = await call('requestCode', { email }); renderCode(email, r.demoCode); }
    catch (e) { busy(form, false); toast(e.code === 'bad_request' ? t('err_email') : errText(e), 'bad'); }
  });
}

function renderCode(email, demoCode) {
  const box = $('.signin');
  box.innerHTML = `
    <p class="small">${esc(t('codeSent', { email }))}</p>
    ${demoCode ? `<p class="alert muted" id="demo-code">${esc(t('demoCode', { code: demoCode }))}</p>` : ''}
    <form id="code-form">
      <div class="field"><label for="code-in">${esc(t('codeLabel'))}</label><input id="code-in" name="code" class="code-in" required inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}"></div>
      <button class="btn primary wide" type="submit">${esc(t('signIn'))}</button>
      <button class="btn ghost wide" type="button" id="code-back">${esc(t('otherEmail'))}</button>
    </form>`;
  $('#code-back').addEventListener('click', () => renderLogin());
  const form = $('#code-form');
  $('#code-in').focus();
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    busy(form, true);
    try { await enter(await call('loginCode', { email, code: new FormData(form).get('code') })); }
    catch (e) {
      if (e.code === 'inactive') return renderLogin(errText(e));
      busy(form, false); toast(errText(e), 'bad');
    }
  });
}

async function enter(r) {
  setToken(r.token);
  if (r.user.lang) setLang(r.user.lang);
  await boot();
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
  root().querySelector('.signin')?.classList.add('busy');
  try {
    await enter(await call('login', { idToken }));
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

// ---------- зміна власної пошти ----------
function changeEmail() {
  let target = '';
  const m = modal({
    title: t('changeEmail'),
    body: `<form id="ce">
      <p class="small muted">${esc(t('changeEmailText', { email: state.boot.user.email }))}</p>
      <div class="field"><label for="ce-mail">${esc(t('newEmail'))}</label><input id="ce-mail" type="email" required autocomplete="email"></div>
      <div class="field" id="ce-step" hidden><label for="ce-code">${esc(t('codeLabel'))}</label><input id="ce-code" class="code-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6"><p class="small muted" id="ce-note"></p></div>
    </form>`,
    actions: [{ label: t('cancel') }, { label: t('continue'), kind: 'primary', onClick: () => { submit(); return false; } }]
  });
  const mail = $('#ce-mail', m.el);
  $('#ce', m.el).addEventListener('submit', ev => { ev.preventDefault(); submit(); });
  async function submit() {
    try {
      if (!target) {
        const email = mail.value.trim().toLowerCase();
        const r = await call('requestCode', { email });
        target = email; mail.readOnly = true; $('#ce-step', m.el).hidden = false;
        $('#ce-note', m.el).textContent = r.demoCode ? t('demoCode', { code: r.demoCode }) : t('codeSent', { email });
        return $('#ce-code', m.el).focus();
      }
      await call('changeEmail', { email: target, code: $('#ce-code', m.el).value });
      m.close(); toast(t('emailChanged')); state.boot = null; boot();
    } catch (e) { toast(e.code === 'bad_request' ? t('err_email') : errText(e), 'bad'); }
  }
}

// ---------- запит директора чи маркетолога на місто ----------
function askCity() {
  const u = state.boot.user;
  const m = modal({
    title: t('askCity'),
    body: `<p class="muted small">${esc(t('askCityText'))}</p>
      <div class="field"><label class="check"><input type="radio" name="ct-type" value="add" checked> ${esc(t('askAdd'))}</label>
        <label class="check"><input type="radio" name="ct-type" value="change"> ${esc(t('askChange'))}</label></div>
      <div class="field"><label for="ct-new">${esc(t('city'))}</label><select id="ct-new"><option value="">${esc(t('chooseCity'))}</option>
        ${state.boot.settings.cities.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>`,
    actions: [{ label: t('cancel') }, { label: t('askSend'), kind: 'primary', onClick: () => { send(); return false; } }]
  });
  async function send() {
    const city = $('#ct-new', m.el).value, type = $('[name="ct-type"]:checked', m.el).value;
    if (!city) return toast(t('chooseCity'), 'bad');
    try {
      state.boot.user = await call('requestCity', { city, type });
      m.close(); toast(t('askSent')); renderProfile();
    } catch (e) {
      const field = 'err_' + e.message;
      toast(t(field) !== field ? t(field) : errText(e), 'bad');
    }
  }
}

// ---------- анкета (прізвище, ім'я, по батькові, телефон, місто, згода) ----------
function renderProfile(err = '', draft = null) {
  const b = state.boot, u = b.user;
  const amb = u.role === 'ambassador';
  // роль обирають під час реєстрації або поки заявка директора чекає на розгляд
  const pickRole = amb && (b.needsProfile || !!u.requestedRole);
  const v = draft || u;
  const asked = v.role && v.role !== 'ambassador' ? v.role : !draft ? u.requestedRole : '';
  const wanted = asked === 'director' || asked === 'marketer' ? asked : 'ambassador';
  // місто обирають один раз; далі його міняє адміністратор
  const staff = u.role === 'director' || u.role === 'marketer';
  const locked = !['admin', 'superadmin'].includes(u.role) && !!u.city && b.settings.cities.includes(u.city);
  const cityOptions = !locked && staff && u.cities.length ? u.cities : b.settings.cities;
  const input = (name, extra = '', required = true) => `<div class="field"><label for="f-${name}">${esc(t(name))}${required ? ' *' : ` <span class="muted">${esc(t('optional'))}</span>`}</label>
    <input id="f-${name}" name="${name}" ${required ? 'required' : ''} value="${esc(v[name] || '')}" ${extra}></div>`;
  root().innerHTML = `
  ${DEMO ? `<div class="demo-bar">${esc(t('demoBanner'))}</div>` : ''}
  <main class="screen">
    <div class="row between brand">${LOGO}${langSwitch()}</div>
    <h1>${esc(t('profileTitle'))}</h1>
    <p class="muted">${esc(t('profileLead', { email: u.email }))}</p>
    ${err ? `<div class="alert bad" role="alert">${esc(err)}</div>` : ''}
    <form id="pf" class="card">
      <div class="field"><label for="f-email">${esc(t('email'))}</label>
        <input id="f-email" value="${esc(u.email)}" readonly>
        <button class="btn ghost small" type="button" id="pf-email">${esc(t('changeEmail'))}</button></div>
      ${input('lastName', 'autocomplete="family-name" minlength="2" maxlength="60"')}
      ${input('firstName', 'autocomplete="given-name" minlength="2" maxlength="60"')}
      ${input('middleName', 'autocomplete="additional-name" minlength="2" maxlength="60"')}
      <fieldset class="field role-pick"><legend>${esc(t('gender'))} *</legend>
        <label class="check"><input type="radio" name="gender" value="m" required ${(v.gender || u.gender) === 'm' ? 'checked' : ''}> ${esc(t('genderM'))}</label>
        <label class="check"><input type="radio" name="gender" value="f" ${(v.gender || u.gender) === 'f' ? 'checked' : ''}> ${esc(t('genderF'))}</label></fieldset>
      ${input('phone', `type="tel" autocomplete="tel" inputmode="tel" minlength="10" maxlength="20" placeholder="${esc(t('phonePh'))}"`)}
      <div class="field"><label for="ct">${esc(t('city'))} *</label>
        <select id="ct" name="city" required ${locked ? 'disabled' : ''}><option value="">${esc(t('chooseCity'))}</option>
        ${cityOptions.map(c => `<option ${c === (locked ? u.city : v.city) ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        ${locked && !staff ? `<p class="muted small">${esc(t('cityLocked'))}</p>` : ''}
        ${staff && !b.needsProfile ? `<p class="muted small">${esc(t('myCities', { city: u.cities.join(', ') || '—' }))}</p>
        ${u.cityRequest ? `<p class="small">${esc(t('cityPending', { what: t(u.cityRequest.type === 'add' ? 'cityReqAdd' : 'cityReqChange', { city: u.cityRequest.city }) }))}</p>` : ''}
        <button class="btn ghost small" type="button" id="pf-city">${esc(t('askCity'))}</button>` : ''}</div>
      ${pickRole ? `<fieldset class="field role-pick"><legend>${esc(t('role'))} *</legend>
        <label class="check"><input type="radio" name="role" value="ambassador" ${wanted === 'ambassador' ? 'checked' : ''}> ${esc(t('role_ambassador'))}</label>
        <label class="check"><input type="radio" name="role" value="director" ${wanted === 'director' ? 'checked' : ''}> ${esc(t('role_director'))}</label>
        <label class="check"><input type="radio" name="role" value="marketer" ${wanted === 'marketer' ? 'checked' : ''}> ${esc(t('role_marketer'))}</label>
        <p class="small muted" id="role-note">${esc(t('directorNote'))}</p>
      </fieldset>` : ''}
      ${amb ? `<div class="consent">
        <h3>${icon('shield')} ${esc(t('consentTitle'))}</h3>
        <p class="small">${esc(t('consentText'))}</p>
        <label class="check"><input type="checkbox" name="consent" ${u.consent ? 'checked disabled' : 'required'}> ${esc(t('consentCheck'))}</label>
      </div>` : ''}
      <button class="btn primary big" type="submit">${esc(t('continue'))}</button>
      ${b.needsProfile ? '' : `<button class="btn ghost wide" type="button" id="pf-cancel">${esc(t('cancel'))}</button>`}
    </form>
  </main>`;
  bindLang(root(), () => renderProfile(err, draft));
  const form = $('#pf');
  const isStaff = () => pickRole && new FormData(form).get('role') !== 'ambassador';
  const syncRole = () => {   // директору згода на геолокацію не потрібна
    const dir = isStaff(), box = form.querySelector('.consent');
    if (box) { box.hidden = dir; box.querySelector('input').required = !dir && !u.consent; }
    const note = $('#role-note'); if (note) note.hidden = !dir;
  };
  form.querySelectorAll('[name="role"]').forEach(x => x.addEventListener('change', syncRole));
  syncRole();
  $('#pf-cancel')?.addEventListener('click', route);
  $('#pf-email').addEventListener('click', changeEmail);
  $('#pf-city')?.addEventListener('click', askCity);
  $('#pf').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const data = { lastName: f.get('lastName'), firstName: f.get('firstName'), middleName: f.get('middleName'), phone: f.get('phone'), gender: f.get('gender') || '', city: locked ? u.city : f.get('city') };
    if (pickRole) data.role = f.get('role');
    try {
      const r = await call('saveProfile', { ...data, consent: amb && !isStaff() ? (u.consent || !!f.get('consent')) : false, lang: getLang() });
      state.boot.user = r.user; state.boot.needsProfile = r.needsProfile;
      if (amb && !r.user.requestedRole && !localStorage.getItem('setupSeen')) return renderSetup();
      boot();
    } catch (e) {
      const field = 'err_' + e.message;
      renderProfile(e.code === 'bad_request' && t(field) !== field ? t(field) : errText(e), data);
    }
  });
}

// ---------- заявка директора чекає на адміністратора ----------
function renderPending() {
  const u = state.boot.user;
  root().innerHTML = `
  ${DEMO ? `<div class="demo-bar">${esc(t('demoBanner'))}</div>` : ''}
  <main class="screen">
    <div class="row between brand">${LOGO}${langSwitch()}</div>
    <h1>${esc(t('pendingTitle'))}</h1>
    <p class="muted">${esc(t('pendingText', { city: u.city, role: t('role_' + u.requestedRole).toLowerCase() }))}</p>
    <p class="muted small">${esc(u.email)}</p>
    <div class="stack">
      <button class="btn primary big" id="pend-check">${esc(t('pendingCheck'))}</button>
      <button class="btn soft" id="pend-change">${esc(t('pendingChange'))}</button>
      <button class="btn ghost" id="pend-out">${esc(t('logout'))}</button>
    </div>
  </main>`;
  bindLang(root(), renderPending);
  $('#pend-check').addEventListener('click', boot);
  $('#pend-change').addEventListener('click', () => renderProfile());
  $('#pend-out').addEventListener('click', logout);
}

function renderSetup() {
  root().innerHTML = `
  <main class="screen">
    <h1>${esc(t('setupTitle'))}</h1>
    <p class="muted">${esc(t('setupText'))}</p>
    ${geoCard()}
    <ol class="steps">
      <li>${esc(t('setup1'))}</li><li>${esc(t('setup2'))}</li><li>${esc(t('setup3'))}</li><li>${esc(t('setup4'))}</li>
    </ol>
    ${installCard()}
    <button class="btn primary big" id="ok">${esc(t('understood'))}</button>
  </main>`;
  bindGeoCard();
  bindInstall();
  $('#ok').addEventListener('click', () => { localStorage.setItem('setupSeen', '1'); boot(); });
}

// ---------- boot / routing ----------
export async function boot() {
  if (OLD_ADDRESS && !(await hasUnsent())) return renderMoved();
  if (!getToken()) return renderLogin();
  // спершу показуємо збережене на пристрої, свіже з сервера підтягуємо потім
  const saved = !state.boot && savedBoot();
  if (saved) {
    state.boot = saved; state.boot.offline = true;
    if (saved.user.lang && saved.user.lang !== getLang()) setLang(saved.user.lang);
    route();
  }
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
  // не перемальовуємо форму зупинки, поки людина її заповнює
  // панель керівника вже намальована й оновлюється сама: вдруге не перемальовуємо, якщо права ті самі
  const same = saved && saved.user.role !== 'ambassador' && shape(saved) === shape(state.boot);
  if (!same && (!['#/stop', '#/report'].includes(location.hash) || !saved)) route();
  kick();
}

function savedBoot() {
  try {
    const b = JSON.parse(localStorage.getItem('boot') || 'null');
    if (!b?.user || b.needsProfile || b.user.requestedRole) return null;
    if (b.today !== ymd()) delete b.todayStatus; // вчорашній статус сьогодні не показуємо
    return b;
  } catch (e) { return null; }
}

const shape = b => JSON.stringify([b.user.role, b.user.cities, b.user.cityRequest, b.user.city, b.user.name, b.allowedCities, b.settings?.cities, !!b.needsProfile, b.user.requestedRole]);

export function route() {
  const b = state.boot; if (!b) return;
  if (b.needsProfile) return renderProfile();
  if (b.user.requestedRole) return renderPending();
  if (b.user.role === 'ambassador') Amb.render(root(), b);
  else Admin.render(root(), b);
}
window.addEventListener('hashchange', () => { if (state.boot && !state.boot.needsProfile) route(); });

export function rerender() { route(); }

boot();
