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
export const roleKey = u => 'role_' + (u.role === 'superadmin' && u.chief === false ? 'admin' : u.role);

/** Своє фото або веселий аватар із пошти: той самий тварина й колір щоразу. */
const AV_ICONS = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐨', '🐙', '🦄', '🐧', '🦉', '🐳', '🐝', '🦋', '🐢', '🦖', '🐰', '🐻', '🦔', '🐬', '🦜', '🐞', '🦦', '🐲', '🦩'];
export function avatarHtml(u, cls = '') {
  if (u && u.avatar) return `<span class="av ${cls}"><img src="${esc(u.avatar)}" alt=""></span>`;
  let h = 7; const s = String((u && u.email) || (u && u.name) || '?');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hue = h % 360, ic = AV_ICONS[(h >>> 8) % AV_ICONS.length];
  return `<span class="av gen ${cls}" style="background:linear-gradient(135deg,hsl(${hue} 85% 70%),hsl(${(hue + 50) % 360} 80% 58%))"><i>${ic}</i></span>`;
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
