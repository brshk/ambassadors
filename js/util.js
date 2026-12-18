import { t, getLang } from './i18n.js';
import { icon } from './icons.js';

export const TZ = 'Europe/Kyiv';
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}

const ymdFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export function ymd(d = new Date()) { return ymdFmt.format(d); }
export function hm(d = new Date()) { if (!d) return ''; const x = d instanceof Date ? d : new Date(d); return isNaN(x) ? '' : hmFmt.format(x); }
export function weekday(ymdStr) { return new Date(ymdStr + 'T12:00:00Z').getUTCDay(); }
export function addDays(ymdStr, n) { const d = new Date(ymdStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

export function fmtDate(ymdStr, opts = { weekday: 'short', day: 'numeric', month: 'long' }) {
  const loc = getLang() === 'ru' ? 'ru-RU' : 'uk-UA';
  return new Intl.DateTimeFormat(loc, { ...opts, timeZone: 'UTC' }).format(new Date(ymdStr + 'T12:00:00Z'));
}

export function fmtDur(msVal, withSec = false) {
  const s = Math.max(0, Math.floor(msVal / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (withSec) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return h ? `${h} ${t('hours')} ${m} ${t('minutes')}` : `${m} ${t('minutes')}`;
}
export function fmtDist(m) { m = +m || 0; return m >= 1000 ? `${(m / 1000).toFixed(1)} ${t('km')}` : `${Math.round(m)} ${t('m')}`; }
export function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ'; }

export function haversine(a, b) {
  const R = 6371000, toR = x => x * Math.PI / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const FLAG_ICON = { paused: 'pause', auto: 'alert', gap: 'signal', manual: 'edit', open: 'alert' };

export function statusChip(status) {
  return `<span class="chip st-${esc(status)}">${esc(t('st_' + status))}</span>`;
}
export function flagChips(flags = []) {
  return flags.map(f => `<span class="flag fl-${esc(f)}" title="${esc(t('fl_' + f))}">${icon(FLAG_ICON[f] || 'alert')} ${esc(t('fl_' + f))}</span>`).join('');
}

// ---------- toast & modal ----------
export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 3200);
}

export function errText(e) {
  const code = e?.code || 'generic';
  const key = 'err_' + code;
  const s = t(key);
  return s === key ? t('err_generic', { msg: e?.message || code }) : s;
}

/** Модальне вікно. body — HTML. Повертає {el, close}. */
export function modal({ title = '', body = '', actions = [], onClose, wide = false }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `
    <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      ${title ? `<div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="${esc(t('close'))}">${icon('x')}</button></div>` : ''}
      <div class="modal-body">${body}</div>
      ${actions.length ? `<div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.kind || ''}" data-act="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('modal-open');
  let closed = false;
  const close = (v) => {
    if (closed) return; closed = true;
    wrap.remove();
    if (!document.querySelector('.modal-wrap')) document.body.classList.remove('modal-open');
    onClose && onClose(v);
  };
  wrap.addEventListener('click', ev => {
    if (ev.target === wrap || ev.target.closest('[data-close]')) close(null);
    const b = ev.target.closest('[data-act]');
    if (b) { const a = actions[+b.dataset.act]; if (a.onClick) { const r = a.onClick(wrap); if (r !== false) close(a.value); } else close(a.value); }
  });
  return { el: wrap, close };
}

export function confirmDialog(title, text, yes = t('yes'), no = t('no'), yesKind = 'primary') {
  return new Promise(res => {
    modal({ title, body: `<p>${esc(text)}</p>`, actions: [{ label: no, value: false }, { label: yes, kind: yesKind, value: true }], onClose: v => res(!!v) });
  });
}

export function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}
export function base64ToBlob(b64, mime) {
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/** Стиснення фото: найбільша сторона 1600 px, JPEG 0.75. */
export async function compressImage(file, max = 1600, q = 0.75) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    return blob && blob.size < file.size ? blob : file;
  } catch (e) { return file; }
}

export function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : 'other';
  const br = /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : /Firefox/.test(ua) ? 'Firefox' : 'browser';
  const pwa = matchMedia('(display-mode: standalone)').matches || navigator.standalone ? ' PWA' : '';
  return `${os} ${br}${pwa}`;
}

// другий і наступні повні адміністратори підписані просто «Адміністратор»
export const roleKey = u => 'role_' + (u.boss ? 'boss' : u.role === 'superadmin' && u.chief === false ? 'admin' : u.role);

/** Своє фото або намальований чоловічок: вигляд залежить від пошти й не змінюється. */
function seeded(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SKIN = ['#fde0c8', '#f6c9a0', '#e8b088', '#d29a6e', '#a8704a', '#7a4a30'];
const HAIR = ['#2b2118', '#4a3020', '#7a4a28', '#b9792f', '#d9b25a', '#c4452f', '#8d8d96', '#1c1c28'];
const SHIRT = ['#3a5bff', '#16a34a', '#e0531f', '#8b5cf6', '#0ea5a4', '#e11d74', '#f5b301', '#12141c'];
const BG = [['#dbe4ff', '#b9c9ff'], ['#d9f5e3', '#aee6c4'], ['#ffe5d2', '#ffc9a3'], ['#eadcff', '#d3bcff'], ['#d5f3f2', '#a7e4e2'], ['#ffdce9', '#ffb9d3'], ['#fff1c4', '#ffe08a'], ['#e4e6ee', '#c9ccd8']];
export function personSvg(key, gender) {
  const r = seeded(String(key || '?')), pick = a => a[Math.floor(r() * a.length)], chance = p => r() < p;
  const coin = chance(0.5), woman = gender === 'f' ? true : gender === 'm' ? false : coin, skin = pick(SKIN), hair = pick(HAIR), shirt = pick(SHIRT), bg = pick(BG);
  const shade = 'rgba(0,0,0,.12)', ink = '#2b2b3a', id = 'g' + Math.floor(r() * 1e9);
  const style = Math.floor(r() * (woman ? 5 : 5)), glasses = chance(woman ? 0.25 : 0.3), beard = !woman && chance(0.35), earr = woman && chance(0.5);
  const smile = Math.floor(r() * 3), brows = chance(0.5);
  let back = '', front = '';
  if (woman) {
    if (style === 0) back = `<path d="M27 46C23 72 27 86 34 92H66C73 86 77 72 73 46C73 22 27 22 27 46Z" fill="${hair}"/>`;      // довге
    if (style === 1) back = `<path d="M28 46C25 62 27 70 33 73H67C73 70 75 62 72 46C72 22 28 22 28 46Z" fill="${hair}"/>`;       // каре
    if (style === 2) back = `<circle cx="50" cy="15" r="9" fill="${hair}"/>`;                                                     // пучок
    if (style === 3) back = `<path d="M66 30C82 32 84 58 76 76C72 62 70 50 66 40Z" fill="${hair}"/>`;                              // хвіст
    if (style === 4) back = `<path d="M30 46C26 58 28 66 34 68L66 68C72 66 74 58 70 46C70 24 30 24 30 46Z" fill="${hair}"/>`;      // коротке каре
    front = `<path d="M32 44C32 28 42 22 50 22C60 22 68 28 68 44C62 36 56 31 49 31C42 33 36 36 32 44Z" fill="${hair}"/>`;
    if (style === 2 || style === 3) front = `<path d="M32 43C32 27 42 22 50 22C60 22 68 28 68 43C64 34 56 30 48 31C40 33 35 37 32 43Z" fill="${hair}"/>`;
  } else {
    if (style === 0) front = `<path d="M32 44C30 24 42 19 50 19C60 19 70 25 68 44C65 36 58 31 50 31C42 31 36 36 32 44Z" fill="${hair}"/>`;                                   // коротка
    if (style === 1) front = `<path d="M31 46C27 22 50 12 67 26C71 33 70 41 68 46C65 35 52 30 41 32C36 34 33 40 31 46Z" fill="${hair}"/>`;                                // зачіска набік
    if (style === 2) front = [[36, 30, 8], [46, 24, 9], [57, 24, 9], [66, 31, 8], [32, 40, 6], [68, 41, 6]].map(c => `<circle cx="${c[0]}" cy="${c[1]}" r="${c[2]}" fill="${hair}"/>`).join(''); // кучері
    if (style === 3) front = `<path d="M34 38C36 28 44 26 50 26C58 26 64 28 66 38C60 33 40 33 34 38Z" fill="${hair}"/>`;                                                   // дуже коротка
    if (style === 4) front = `<path d="M33 44C33 26 44 18 52 20C62 20 68 30 67 44C63 36 56 32 48 31C42 32 36 36 33 44Z" fill="${hair}"/><path d="M46 20C48 14 56 14 60 20Z" fill="${hair}"/>`; // чуб
  }
  const mouth = smile === 0 ? `<path d="M43.5 56Q50 62 56.5 56" stroke="#8a3b3b" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
    : smile === 1 ? `<path d="M44 56Q50 59.5 56 56" stroke="#8a3b3b" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
    : `<path d="M44 55.5Q50 63 56 55.5Z" fill="#8a3b3b"/><path d="M46 56.4H54" stroke="#fff" stroke-width="1.6"/>`;
  const eyeY = 47;
  return `<svg viewBox="0 0 100 100" width="100%" height="100%" role="img" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs>
<rect width="100" height="100" fill="url(#${id})"/>${back}
<path d="M12 100C12 80 28 71 50 71C72 71 88 80 88 100Z" fill="${shirt}"/><path d="M42 71L50 82L58 71Z" fill="${skin}"/>
<rect x="43.500" y="58" width="13" height="16" rx="5" fill="${skin}"/><path d="M43.500 66Q50 72 56.500 66V72H43.500Z" fill="${shade}"/>
<ellipse cx="32.500" cy="50" rx="3.500" ry="5" fill="${skin}"/><ellipse cx="67.500" cy="50" rx="3.500" ry="5" fill="${skin}"/>
<ellipse cx="50" cy="47" rx="17.500" ry="20" fill="${skin}"/>
${beard ? `<path d="M33 50C34 66 42 71 50 71C58 71 66 66 67 50C64 58 58 61 50 61C42 61 36 58 33 50Z" fill="${hair}"/><path d="M44 58Q50 56 56 58" stroke="${hair}" stroke-width="3" fill="none" stroke-linecap="round"/>` : ''}
${woman ? `<circle cx="39" cy="54" r="3.500" fill="#ff8aa5" opacity=".35"/><circle cx="61" cy="54" r="3.500" fill="#ff8aa5" opacity=".35"/>` : ''}
<circle cx="43" cy="${eyeY}" r="2" fill="${ink}"/><circle cx="57" cy="${eyeY}" r="2" fill="${ink}"/>
${brows ? `<path d="M39.500 42.500Q43 40.500 46.500 42.500M53.500 42.500Q57 40.500 60.500 42.500" stroke="${hair === '#d9b25a' ? '#a8842f' : hair}" stroke-width="1.600" fill="none" stroke-linecap="round"/>` : ''}
${mouth}${front}
${glasses ? `<g fill="none" stroke="${ink}" stroke-width="1.500"><circle cx="43" cy="${eyeY}" r="5.500"/><circle cx="57" cy="${eyeY}" r="5.500"/><path d="M48.500 ${eyeY}H51.500"/></g>` : ''}
${earr ? `<circle cx="32" cy="56" r="1.800" fill="#f5b301"/><circle cx="68" cy="56" r="1.800" fill="#f5b301"/>` : ''}</svg>`;
}
export function avatarHtml(u, cls = '') {
  if (u && u.avatar) return `<span class="av ${cls}"><img src="${esc(u.avatar)}" alt=""></span>`;
  return `<span class="av gen ${cls}">${personSvg((u && (u.email || u.name)) || '?', u && u.gender)}</span>`;
}

/** Обрізає фото до квадрата 160×160 і повертає data:image/jpeg. */
export async function avatarFromFile(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height), N = 160;
  const c = document.createElement('canvas'); c.width = c.height = N;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, N, N);
  bmp.close && bmp.close();
  return c.toDataURL('image/jpeg', 0.8);
}

// ---------- тема: авто (як у системі), світла, темна ----------
export function getTheme() { const v = localStorage.getItem('theme'); return v === 'light' || v === 'dark' ? v : 'auto'; }
export function applyTheme() {
  const m = getTheme(), root = document.documentElement, col = { light: '#f4f4f0', dark: '#0d0e13' };
  if (m === 'auto') delete root.dataset.theme; else root.dataset.theme = m;
  document.querySelectorAll('meta[name="theme-color"]').forEach(el => {
    if (!el.dataset.orig) el.dataset.orig = el.getAttribute('content');
    el.setAttribute('content', m === 'auto' ? el.dataset.orig : col[m]);
  });
}
export function setTheme(m) {
  if (m === 'light' || m === 'dark') localStorage.setItem('theme', m); else localStorage.removeItem('theme');
  applyTheme();
}
