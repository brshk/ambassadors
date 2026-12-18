// Панель керівництва: директор і маркетолог (свої міста) та адміністратори (усе).
// Маркетолог тільки переглядає; директор ще й редагує анкети амбасадорів.
import { t } from './i18n.js';
import { call, peek } from './api.js';
import { $, $$, esc, ymd, hm, addDays, fmtDate, fmtDur, fmtDist, fmtSize, toast, modal, confirmDialog, errText, statusChip, flagChips, base64ToBlob, roleKey, avatarHtml } from './util.js';
import { header, bindHeader, state, rerender } from './app.js';
import { icon } from './icons.js';
import { loadLeaflet } from './map.js';
import { mountSchools } from './schools.js';
import { awardsPage } from './awards.js';
import { downloadXlsx } from './xlsx.js';

// Дані для кнопок «Завантажити в Excel»: кожен екран кладе сюди функцію, що повертає рядки.
const exportData = {};
const xlBtn = key => `<button class="btn soft small" data-xl="${key}">${icon('download')} ${esc(t('exportXlsx'))}</button>`;
if (!window.__xlBound) {
  window.__xlBound = true;
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-xl]'); if (!b) return;
    const d = exportData[b.dataset.xl]; if (d) { const x = d(); downloadXlsx(x.name, x.rows, x.sheet); }
  });
}
const statusName = s => { const k = 'st_' + s; const v = t(k); return v === k ? s : v; };

let rootEl = null, boot = null;
const isAdmin = () => ['admin', 'superadmin'].includes(boot.user.role);
const isViewer = () => ['director', 'marketer'].includes(boot.user.role);
// нових людей додають і запрошують адміністратори, директор і маркетолог
const canAdd = () => isAdmin() || isViewer();
const personHref = email => '#/amb/' + encodeURIComponent(email);
const COLORS = ['#2563eb', '#db2777', '#16a34a', '#ea580c', '#7c3aed', '#0891b2'];

function getCity() {
  const allowed = boot.allowedCities || [];
  let c = localStorage.getItem('adminCity');
  if (!allowed.includes(c)) c = allowed[0] || '';
  return c;
}
function setCity(c) { localStorage.setItem('adminCity', c); }

function shell(content, active) {
  const city = getCity();
  const tabs = [['overview', 'home'], ['feed', 'calendar'], ['stats', 'route'], ['schools', 'school'], ['awards', 'trophy']].concat(isAdmin() ? [['users', 'users'], ['holidays', 'sun'], ['settings', 'settings'], ['logins', 'key']] : isViewer() ? [['users', 'users']] : []);
  return `${header()}
  <div class="admin-layout">
    <aside class="admin-side">
      <nav class="tabs">${tabs.map(([k, ic]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}">${icon(ic)} <span>${esc(t(k === 'users' && isViewer() ? 'ambassadors' : k))}</span></a>`).join('')}</nav>
      ${active === 'feed' || active === 'stats' || active === 'schools' ? `<div class="admin-bar"><label for="city-sel">${esc(t('city'))}</label>
        <select id="city-sel">${(boot.allowedCities || []).map(c => `<option ${c === city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>` : ''}
    </aside>
    <main class="screen admin-main page-${active}">${content}</main>
  </div>`;
}
function bindShell() {
  bindHeader(rerender);
  $('#city-sel')?.addEventListener('change', e => { setCity(e.target.value); if (location.hash.startsWith('#/day/')) location.hash = '#/feed'; else draw(); });
}

// ---------- спершу збережене, потім свіже ----------
/** Малює останні відомі дані одразу, а тоді оновлює. quiet: фонове оновлення, помилку не показуємо. */
function loader(action, payload, el, paint) {
  let shown = '';
  const draw = (r, stale) => {
    el.classList.toggle('refreshing', stale);
    const json = JSON.stringify(r);
    if (json === shown) return;
    shown = json; paint(r);
  };
  return async quiet => {
    if (!shown) {
      const old = peek(action, payload);
      if (old) { el.dataset.refreshing = t('refreshing'); draw(old, true); }
    }
    let r;
    try { r = await call(action, payload); }
    catch (e) {
      if (!el.isConnected) return;
      el.classList.remove('refreshing');
      if (!quiet) { if (shown) toast(errText(e), 'bad'); else el.innerHTML = `<div class="alert bad">${esc(errText(e))}</div>`; }
      return;
    }
    if (el.isConnected) draw(r, false);
  };
}

// ---------- огляд усіх міст ----------
let ovDate = '';   // порожньо = сьогодні
const STATUS_ORDER = { active: 0, worked: 1, pending: 2, missed: 3, dayoff: 4, holiday: 5, weekend: 6, none: 7, future: 8 };
const STATUS_COLOR = { active: '#16a34a', worked: '#2563eb' };

async function renderOverview() {
  const date = ovDate || ymd();
  rootEl.innerHTML = shell(`
    <div class="ov-head" id="ov-head-${date}">
      <h1>${esc(t('overview'))}</h1>
      <div class="ov-date">
        <button class="btn small" id="ov-prev" aria-label="${esc(t('prevDay'))}">‹</button>
        <input type="date" id="ov-day" value="${date}" max="${ymd()}" aria-label="${esc(t('date'))}">
        <button class="btn small" id="ov-next" aria-label="${esc(t('nextDay'))}" ${date >= ymd() ? 'disabled' : ''}>›</button>
        <button class="btn small soft" id="ov-today">${esc(t('today'))}</button>
        <button class="btn small primary" id="ov-refresh">${esc(t('refresh'))}</button>
      </div>
    </div>
    <div id="ov"><div class="spinner"></div></div>`, 'overview');
  bindShell();
  const go = d => { ovDate = d && d < ymd() ? d : ''; renderOverview(); };
  $('#ov-prev').addEventListener('click', () => go(addDays(date, -1)));
  $('#ov-next').addEventListener('click', () => go(addDays(date, 1)));
  $('#ov-today').addEventListener('click', () => go(''));
  $('#ov-day').addEventListener('change', e => go(e.target.value));
  $('#ov-refresh').addEventListener('click', renderOverview);

  let map = null;
  const box = $('#ov');
  const load = loader('overview', { date }, box, async r => {
    paintOverview(box, r);
    map = await drawOverviewMap(r, map);
  });
  await load(false);
  if (isAdmin() && !peek('listUsers')) call('listUsers').catch(() => {}); // щоб «Користувачі» відкрились одразу
  // нові зміни з’являються самі, без кнопки «Оновити»
  if (date === ymd()) autoRefresh(() => $('#ov-head-' + date), () => load(true));
}

function paintOverview(el, r) {
  const sum = k => r.cities.reduce((n, c) => n + c[k], 0);
  const tiles = [
    ['active', t('kpiActive'), sum('active'), 'ok'], ['worked', t('kpiWorked'), sum('worked'), ''],
    ['pending', t('kpiPending'), sum('pending'), 'warn'], ['missed', t('kpiMissed'), sum('missed'), 'bad'],
    ['hours', t('workTime'), fmtDur(sum('workedMs')), ''], ['stops', t('stops'), sum('stops'), ''], ['dist', t('distance'), fmtDist(sum('distanceM')), '']
  ];
  const cities = r.cities.slice().sort((a, b) => b.active - a.active || b.worked - a.worked || b.total - a.total || a.city.localeCompare(b.city));
  const people = r.people.slice().sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
  const num = (n, cls = '') => n ? `<b class="${cls}">${n}</b>` : `<span class="muted">0</span>`;

  exportData.ov = () => ({ name: 'Огляд ' + (ovDate || ymd()), sheet: 'Огляд', rows: [
    ['Місто', 'Людей', 'На зміні', 'Відпрацювали', 'Ще не почали', 'Не вийшли', 'Вихідні', 'Годин', 'Зупинок', 'Відстань, км'],
    ...cities.map(c => [c.city, c.total, c.active, c.worked, c.pending, c.missed, c.off, +(c.workedMs / 3600000).toFixed(2), c.stops, +(c.distanceM / 1000).toFixed(2)]),
    [], ['Амбасадор', 'Місто', 'Статус', 'Початок', 'Кінець', 'Годин', 'Зупинок', 'Відстань, км'],
    ...people.map(p => [p.name, p.city, statusName(p.status), p.startedAt ? hm(p.startedAt) : '', p.endedAt ? hm(p.endedAt) : '', +((p.workedMs || 0) / 3600000).toFixed(2), p.stops, +((p.distanceM || 0) / 1000).toFixed(2)])] });
  const keep = $('#ov-map', el);   // карту не перестворюємо, щоб не збивати масштаб
  el.innerHTML = `
    ${r.requests ? `<a class="alert warn req-alert" href="#/users">${esc(t('requestsAlert', { n: r.requests }))}</a>` : ''}
    <div class="kpis">${tiles.map(([k, label, v, tone]) => `<div class="kpi ${v && tone ? tone : ''}" data-kpi="${k}"><b>${esc(v)}</b><span>${esc(label)}</span></div>`).join('')}</div>
    <div class="ov-grid">
      <section>
        <div class="row between wrap gap"><h2>${esc(t('citiesTitle'))}</h2>${xlBtn('ov')}</div>
        <div class="table-wrap"><table class="tbl ov-tbl">
          <thead><tr><th>${esc(t('city'))}</th><th>${esc(t('colPeople'))}</th><th>${esc(t('kpiActive'))}</th><th>${esc(t('kpiWorked'))}</th><th>${esc(t('kpiPending'))}</th><th>${esc(t('kpiMissed'))}</th><th>${esc(t('colOff'))}</th><th>${esc(t('workTime'))}</th><th>${esc(t('stops'))}</th><th>${esc(t('distance'))}</th></tr></thead>
          <tbody>${cities.map(c => `<tr class="${c.total ? '' : 'empty'}">
            <th scope="row"><button class="link-btn" data-city="${esc(c.city)}">${esc(c.city)}</button>${c.holiday ? `<div class="muted small">${esc(c.holiday)}</div>` : ''}</th>
            <td>${num(c.total)}</td><td>${num(c.active, 'ok-text')}</td><td>${num(c.worked)}</td><td>${num(c.pending, 'warn-text')}</td><td>${num(c.missed, 'bad-text')}</td><td>${num(c.off)}</td>
            <td>${c.workedMs ? esc(fmtDur(c.workedMs)) : '<span class="muted">—</span>'}</td><td>${num(c.stops)}</td><td>${c.distanceM ? esc(fmtDist(c.distanceM)) : '<span class="muted">—</span>'}</td>
          </tr>`).join('')}</tbody>
        </table></div>
      </section>
      <section>
        <h2>${esc(t('whereTitle'))}</h2>
        <div id="ov-map" class="map"></div>
        <p class="muted small">${esc(t('mapLegend'))}</p>
      </section>
    </div>
    <h2>${esc(t('ambassadors'))}</h2>
    ${people.length ? `<div class="table-wrap"><table class="tbl ov-tbl">
      <thead><tr><th>${esc(t('fullName'))}</th><th>${esc(t('city'))}</th><th></th><th>${esc(t('shift'))}</th><th>${esc(t('workTime'))}</th><th>${esc(t('stops'))}</th><th>${esc(t('distance'))}</th><th>${esc(t('colLastGeo'))}</th></tr></thead>
      <tbody>${people.map(p => `<tr>
        <th scope="row"><a class="link-btn" href="${personHref(p.email)}">${esc(p.name)}</a></th>
        <td>${esc(p.city)}</td>
        <td>${statusChip(p.status)} ${flagChips(p.flags)}</td>
        <td>${p.startedAt ? `${hm(p.startedAt)} – ${p.endedAt ? hm(p.endedAt) : '…'}` : '<span class="muted">—</span>'}</td>
        <td>${p.workedMs ? esc(fmtDur(p.workedMs)) : '<span class="muted">—</span>'}</td>
        <td>${num(p.stops)}</td>
        <td>${p.distanceM ? esc(fmtDist(p.distanceM)) : '<span class="muted">—</span>'}</td>
        <td>${p.last ? `<a target="_blank" rel="noopener" href="https://maps.google.com/?q=${+p.last[1]},${+p.last[2]}">${icon('pin')} ${hm(p.last[0])}</a>` : '<span class="muted">—</span>'}</td>
      </tr>`).join('')}</tbody></table></div>` : `<div class="alert muted">${esc(t('noPeople'))}</div>`}
    <p class="muted small">${esc(t('updatedAt', { time: hm(r.now) }))}</p>`;

  if (keep) $('#ov-map', el).replaceWith(keep);
  $$('[data-city]').forEach(b => b.addEventListener('click', () => { setCity(b.dataset.city); location.hash = '#/feed'; }));
}

async function drawOverviewMap(r, state) {
  let L;
  try { L = await loadLeaflet(); } catch (e) { const x = $('#ov-map'); if (x) x.innerHTML = `<p class="muted center-text">${esc(t('mapUnavailable'))}</p>`; return null; }
  const el = $('#ov-map'); if (!el) return null;
  if (el._ov) state = el._ov;   // дві відповіді поспіль (збережена й свіжа) малюють одну карту
  else {
    const map = L.map(el);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    state = el._ov = { el, map, layer: L.layerGroup().addTo(map), fitted: false };
  }
  state.layer.clearLayers();
  el.querySelector('.map-empty')?.remove();
  const bounds = [];
  r.people.filter(p => p.last).forEach(p => {
    const at = [p.last[1], p.last[2]];
    L.circleMarker(at, { radius: 8, color: '#fff', weight: 3, fillOpacity: 1, fillColor: STATUS_COLOR[p.status] || '#6b7280' }).addTo(state.layer)
      .bindTooltip(`${esc(p.name)} · ${esc(p.city)} · ${hm(p.last[0])}`);
    bounds.push(at);
  });
  if (bounds.length && !state.fitted) { state.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 }); state.fitted = true; }
  else if (!bounds.length) { if (!state.fitted) state.map.setView([48.5, 31.5], 5); el.insertAdjacentHTML('beforeend', `<div class="map-empty">${esc(t('noPoints'))}</div>`); }
  return state;
}

// ---------- самооновлення, поки екран відкритий ----------
const REFRESH_MS = 30000;
let refreshTimer = null, refreshFn = null;
function autoRefresh(alive, fn) {
  if (!alive()) return;   // екран уже змінили, поки дані вантажились
  stopRefresh();
  refreshFn = () => { if (!alive()) return stopRefresh(); if (document.visibilityState === 'visible' && !document.querySelector('.modal-wrap')) fn(); };
  refreshTimer = setInterval(refreshFn, REFRESH_MS);
}
function stopRefresh() { clearInterval(refreshTimer); refreshTimer = null; refreshFn = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshFn?.(); });

// ---------- стрічка днів ----------
let feedDays = 21;
async function renderFeed() {
  const city = getCity();
  rootEl.innerHTML = shell(`<div id="feed"><div class="spinner"></div></div>`, 'feed');
  bindShell();
  if (!city) { $('#feed').innerHTML = `<p class="muted">—</p>`; return; }
  const box = $('#feed');
  const load = loader('feed', { city, from: addDays(ymd(), -(feedDays - 1)), to: ymd() }, box, r => {
    exportData.feed = () => ({ name: `Стрічка ${city}`, sheet: 'Стрічка', rows: [['Дата', 'Амбасадор', 'Статус', 'Годин', 'Зупинок', 'Відстань, км', 'Пояснення'],
      ...r.days.flatMap(d => d.people.map(p => [d.date, p.name, statusName(p.status), +((p.workedMs || 0) / 3600000).toFixed(2), p.stops, +((p.distanceM || 0) / 1000).toFixed(2), p.note || '']))] });
    box.innerHTML = `
      ${xlBtn('feed')}
      ${!r.people.length ? `<div class="alert muted">${esc(t('noAmbassadors'))}</div>` : ''}
      <ul class="day-list">${r.days.map(d => `
        <li><a class="day-card link ${d.weekend ? 'weekend' : ''}" href="#/day/${d.date}">
          <div class="day-date">${esc(fmtDate(d.date))}${d.holiday ? ` <span class="muted small">· ${esc(d.holiday)}</span>` : ''}</div>
          ${d.people.map(p => `<div class="person-line">
            <span class="pname">${esc(p.name)}</span>
            <span class="row wrap gap">${statusChip(p.status)}${flagChips(p.flags)}</span>
            ${p.workedMs ? `<span class="muted small metrics">${icon('clock')} ${fmtDur(p.workedMs)} ${icon('school')} ${p.stops} ${icon('route')} ${fmtDist(p.distanceM)}</span>` : ''}
          </div>`).join('')}
        </a></li>`).join('')}</ul>
      <button class="btn ghost" id="more">${esc(t('more'))}</button>`;
    $('#more').addEventListener('click', () => { feedDays += 21; renderFeed(); });
  });
  await load(false);
  autoRefresh(() => box.isConnected, () => load(true));
}

// ---------- екран дня ----------
async function renderDay(date, email = '') {
  const city = getCity();
  rootEl.innerHTML = shell(`
    <div class="row between"><a class="btn ghost small" href="${email ? personHref(email) : '#/feed'}">${icon('back')} ${esc(t('back'))}</a><h1 class="day-h">${esc(fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' }))}</h1><span></span></div>
    <div class="day-split">
      <div id="map" class="map"></div>
      <div id="day"><div class="spinner"></div></div>
    </div>`, email ? 'users' : 'feed');
  bindShell();
  const box = $('#day');
  await loader('day', email ? { date, email } : { city, date }, box, data => {
    const r = { ...data, single: !!email };
    box.innerHTML = (r.holiday ? `<div class="alert muted">${esc(r.holiday)}</div>` : '') +
      (r.people.length ? r.people.map((p, i) => personBlock(p, i, r)).join('') : `<div class="alert muted">${esc(t('noAmbassadors'))}</div>`);
    bindDay(r);
    drawMap(r);
  })(false);
}

// спочатку галерея фото, під нею аудіозаписи
function filesHtml(files) {
  const photos = files.filter(f => f.kind === 'photo'), videos = files.filter(f => f.kind === 'video'), audio = files.filter(f => f.kind === 'audio');
  return `${photos.length ? `<div class="files">${photos.map(f => `<button class="ph" data-file="${esc(f.id)}" data-kind="photo" title="${esc(f.name)}">${icon('camera')}</button>`).join('')}</div>` : ''}
    ${videos.length ? `<div class="files">${videos.map(f => `<div class="vd" data-file="${esc(f.id)}" data-kind="video"><button class="btn small" data-watch>${icon('play')} ${esc(f.name)}</button> <span class="muted small">${fmtSize(f.size)}</span></div>`).join('')}</div>` : ''}
    ${audio.length ? `<div class="files">${audio.map(f => `<div class="au" data-file="${esc(f.id)}" data-kind="audio"><button class="btn small" data-listen>${icon('play')} ${esc(t('listen'))}</button> <span class="muted small">${fmtSize(f.size)}</span></div>`).join('')}</div>` : ''}`;
}

function personBlock(p, i, r) {
  const color = COLORS[i % COLORS.length];
  const opts = ['', 'worked', 'dayoff', 'holiday', 'missed'];
  return `<section class="card person">
    <div class="row between"><h2><span class="dot" style="background:${color}"></span>${r.single ? esc(p.name) : `<a class="link-btn" href="${personHref(p.email)}">${esc(p.name)}</a>`}</h2></div>
    <div class="row wrap gap">${statusChip(p.status)}${flagChips(p.flags)}</div>
    ${p.reason || p.dayOffReason ? `<p class="muted small">${esc(p.reason || p.dayOffReason)}</p>` : ''}
    ${p.shifts.length ? p.shifts.map(s => `
      <dl class="facts">
        <dt>${esc(t('shift'))}</dt><dd>${hm(s.startedAt)} – ${s.endedAt ? hm(s.endedAt) : '…'} ${s.autoClosed ? icon('alert') + ' ' + esc(t('fl_auto')) : ''}</dd>
        <dt>${esc(t('workTime'))}</dt><dd><b>${fmtDur(s.workedMs)}</b></dd>
        <dt>${esc(t('distance'))}</dt><dd>${fmtDist(s.distanceM)}</dd>
        <dt>${esc(t('pausesLabel'))}</dt><dd>${s.pauses.length ? s.pauses.map(x => `${hm(x.from)}–${x.to ? hm(x.to) : '…'} · ${esc(t('pr_' + x.reason))}${x.comment ? ' — ' + esc(x.comment) : ''}`).join('<br>') + `<br><span class="muted small">Σ ${fmtDur(s.pausedMs)}</span>` : esc(t('noPauses'))}</dd>
        ${s.trackingGaps ? `<dt>${icon('signal')}</dt><dd>${esc(t('fl_gap'))} ×${s.trackingGaps}</dd>` : ''}
      </dl>`).join('') : `<p class="muted">${esc(t('noShift'))}</p>`}
    ${p.stopList.length ? `<h3>${esc(t('stops'))}</h3><ol class="stop-detail">${p.stopList.map(s => `
      <li><div><b>${esc(s.name)}</b> <span class="muted small">${hm(s.arrivedAt)}${s.leftAt ? '–' + hm(s.leftAt) : ''}</span>${s.classes == null ? '' : ` <span class="muted small">· ${esc(t('stopClassesShort', { n: s.classes }))}</span>`}
        ${s.lat == null ? '' : ` <a class="small" target="_blank" rel="noopener" href="https://maps.google.com/?q=${+s.lat},${+s.lng}">${icon('pin')} ${esc(t('onMap'))}</a>`}</div>
        ${s.comment ? `<p class="small stop-comment">${esc(s.comment)}</p>` : ''}
        ${filesHtml(s.files)}
      </li>`).join('')}</ol>` : ''}
    ${p.shiftFiles?.length ? `<h3>${esc(t('endMedia'))}</h3>${filesHtml(p.shiftFiles)}` : ''}
    ${p.proofFiles?.length ? `<h3>${esc(t('proofTitle'))}</h3>${filesHtml(p.proofFiles)}` : ''}
    ${p.canEdit ? `<div class="field inline"><label>${esc(t('changeStatus'))}</label>
      <select data-status-for="${esc(p.email)}">${opts.map(o => `<option value="${o}" ${(p.flags.includes('manual') ? p.status : '') === o ? 'selected' : ''}>${o ? esc(t('st_' + o)) : esc(t('autoStatus'))}</option>`).join('')}</select></div>` : ''}
  </section>`;
}

const fileCache = new Map();
async function fetchFile(id) {
  if (fileCache.has(id)) return fileCache.get(id);
  const f = await call('getFile', { id });
  const url = URL.createObjectURL(base64ToBlob(f.base64, f.mime));
  const v = { url, name: f.name, mime: f.mime };
  fileCache.set(id, v); return v;
}

function bindDay(r) {
  // фото підвантажуються одразу, аудіо — на клік
  $$('.ph[data-file]').forEach(async b => {
    try { const f = await fetchFile(b.dataset.file); b.innerHTML = `<img src="${f.url}" alt="">`; b.addEventListener('click', () => modal({ title: f.name, body: `<img class="full" src="${f.url}" alt=""><a class="btn ghost small" download="${esc(f.name)}" href="${f.url}">${icon('download')} ${esc(t('download'))}</a>`, wide: true })); }
    catch (e) { b.innerHTML = icon('alert'); b.title = errText(e); }
  });
  $$('.vd[data-file] [data-watch]').forEach(b => b.addEventListener('click', async () => {
    const box = b.closest('.vd'); b.disabled = true; b.textContent = '…';
    try { const f = await fetchFile(box.dataset.file); box.innerHTML = `<video controls playsinline style="max-width:100%" src="${f.url}"></video><a class="small" download="${esc(f.name)}" href="${f.url}">${icon('download')} ${esc(t('download'))}</a>`; }
    catch (e) { b.disabled = false; toast(errText(e), 'bad'); }
  }));
  $$('.au[data-file] [data-listen]').forEach(b => b.addEventListener('click', async () => {
    const box = b.closest('.au'); b.disabled = true; b.textContent = '…';
    try { const f = await fetchFile(box.dataset.file); box.innerHTML = `<audio controls autoplay src="${f.url}"></audio><a class="small" download="${esc(f.name)}" href="${f.url}">${icon('download')} ${esc(t('download'))}</a>`; }
    catch (e) { b.disabled = false; b.textContent = t('listen'); toast(errText(e), 'bad'); }
  }));
  $$('[data-status-for]').forEach(s => s.addEventListener('change', async () => {
    try { await call('setDayStatus', { email: s.dataset.statusFor, date: r.date, status: s.value }); toast(t('statusChanged')); draw(); }
    catch (e) { toast(errText(e), 'bad'); }
  }));
}

async function drawMap(r) {
  const el = $('#map'); if (!el) return;
  let L;
  try { L = await loadLeaflet(); } catch (e) { el.innerHTML = `<p class="muted center-text">${esc(t('mapUnavailable'))}</p>`; return; }
  if (!el.isConnected) return;
  // дані оновились, поки екран відкритий: стару карту прибираємо
  if (el._map) { el._map.remove(); el.innerHTML = ''; }
  const map = el._map = L.map(el, { zoomControl: true, attributionControl: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const bounds = [];
  r.people.forEach((p, i) => {
    const color = COLORS[i % COLORS.length];
    const latlngs = p.track.map(x => [x[1], x[2]]);
    if (latlngs.length) {
      L.polyline(latlngs, { color, weight: 4, opacity: 0.85 }).addTo(map);
      L.circleMarker(latlngs[0], { radius: 6, color, fillColor: '#fff', fillOpacity: 1, weight: 3 }).addTo(map).bindTooltip(`${p.name}: ${hm(p.track[0][0])}`);
      bounds.push(...latlngs);
    }
    p.stopList.forEach((s, j) => {
      if (s.lat == null) return;
      const icon = L.divIcon({ className: 'stop-pin', html: `<span style="background:${color}">${j + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
      L.marker([s.lat, s.lng], { icon }).addTo(map).bindTooltip(`${esc(s.name)} · ${hm(s.arrivedAt)}`, { permanent: true, direction: 'top', offset: [0, -12], className: 'stop-label' });
      bounds.push([s.lat, s.lng]);
    });
  });
  if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
  else { map.setView([48.5, 31.5], 6); el.insertAdjacentHTML('beforeend', `<div class="map-empty">${esc(t('noRoute'))}</div>`); }
}

// ---------- користувачі ----------
let usersArchive = false;
async function renderUsers() {
  rootEl.innerHTML = shell(`<div class="row between"><h1>${esc(t(isViewer() ? 'ambassadors' : 'users'))}</h1>${canAdd() ? `<button class="btn primary small" id="add-user">${icon('plus')} ${esc(t(isViewer() ? 'addAmbassador' : 'addUser'))}</button>` : ''}</div><div id="users"><div class="spinner"></div></div>`, 'users');
  bindShell();
  $('#add-user')?.addEventListener('click', () => editUser(null, renderUsers));
  const box = $('#users');
  await loader('listUsers', {}, box, all => {
    const archivedCount = all.filter(x => x.archived).length;
    const list = all.filter(x => !!x.archived === usersArchive);
    exportData.users = () => ({ name: 'Користувачі', sheet: 'Користувачі', rows: [['ПІБ', 'Пошта', 'Телефон', 'Роль', 'Місто', 'Активний', 'Останній вхід'],
      ...list.map(u => [u.fullName || u.googleName || '', u.email, u.phone || '', t(roleKey(u)), u.role === 'director' || u.role === 'marketer' ? (u.cities || []).join(', ') : u.city || '', u.active ? 'Так' : 'Ні', u.lastLoginAt || ''])] });
    const requests = isAdmin() ? list.filter(u => u.requestedRole && u.active) : [];
    const moves = isAdmin() ? list.filter(u => u.cityRequest && u.active && ['director', 'marketer'].includes(u.role)) : [];
    box.innerHTML = `${xlBtn('users')}${archivedCount || usersArchive ? `<button class="btn ghost small" id="arc-toggle">${esc(usersArchive ? t('hideArchive') : t('showArchive', { n: archivedCount }))}</button>` : ''}${moves.length ? `<section class="requests"><h2>${esc(t('cityRequestsTitle'))}</h2><ul class="user-list">${moves.map(u => `
      <li class="card">
        <b>${esc(u.fullName || u.name)}</b> <span class="chip role-${u.role}">${esc(t(roleKey(u)))}</span>
        <div class="muted small">${esc(u.email)}</div>
        <div class="small">${esc(t(u.cityRequest.type === 'add' ? 'cityReqAdd' : 'cityReqChange', { city: u.cityRequest.city }))} · ${esc(t('cityNow', { city: u.cities.join(', ') || '—' }))}</div>
        <div class="row gap req-actions"><button class="btn primary small" data-city="1" data-who="${esc(u.email)}">${esc(t('approve'))}</button>
          <button class="btn ghost small" data-city="" data-who="${esc(u.email)}">${esc(t('reject'))}</button></div>
      </li>`).join('')}</ul></section>` : ''}${requests.length ? `<section class="requests"><h2>${esc(t('requestsTitle'))}</h2><ul class="user-list">${requests.map(u => `
      <li class="card">
        <b>${esc(u.fullName || u.googleName || '—')}</b> <span class="chip role-${u.requestedRole}">${esc(t('role_' + u.requestedRole))}</span>
        <div class="muted small">${esc(u.email)} · ${esc(u.corporate ? t('corporate') : t('personal'))}</div>
        <div class="small">${esc(u.city || '—')}${u.phone ? ` · <a href="tel:${esc(u.phone)}">${esc(u.phone)}</a>` : ''}</div>
        <div class="row gap req-actions"><button class="btn primary small" data-decide="1" data-who="${esc(u.email)}">${esc(t('approve'))}</button>
          <button class="btn ghost small" data-decide="" data-who="${esc(u.email)}">${esc(t('reject'))}</button></div>
      </li>`).join('')}</ul></section>` : ''}<ul class="user-list">${list.map(u => `
      <li class="card user ${u.active ? '' : 'off'}" data-email="${esc(u.email)}">
        <div class="row between"><span class="row user-head">${avatarHtml(u, 'sm')}<b>${esc(u.fullName || u.googleName || '—')}</b></span><span class="chip role-${u.role}">${esc(u.requestedRole ? t('awaiting') : t(roleKey(u)))}</span></div>
        <div class="muted small">${esc(u.email)} · ${esc(u.corporate ? t('corporate') : t('personal'))}</div>
        ${u.phone ? `<div class="small"><a href="tel:${esc(u.phone)}">${esc(u.phone)}</a></div>` : ''}
        ${u.googleName ? `<div class="muted small">Google: ${esc(u.googleName)}</div>` : ''}
        <div class="small">${u.role === 'director' || u.role === 'marketer' ? esc(u.cities.join(', ') || '—') : u.role === 'ambassador' ? esc(u.city || '—') : esc(t('allCities'))}
          ${u.archived ? ` · <b class="bad-text">${esc(t('inArchive'))}</b>` : u.active ? '' : ` · <b class="bad-text">${esc(t('inactive'))}</b>`}</div>
        <div class="muted small">${esc(t('lastLogin'))}: ${u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : esc(t('never'))}</div>
      </li>`).join('')}</ul>${list.length ? '' : `<div class="alert muted">${esc(t('noAmbassadors'))}</div>`}`;
    $('#arc-toggle')?.addEventListener('click', () => { usersArchive = !usersArchive; renderUsers(); });
    $$('[data-city]').forEach(b => b.addEventListener('click', async () => {
      const who = list.find(x => x.email === b.dataset.who), approve = !!b.dataset.city, rq = who.cityRequest;
      if (!await confirmDialog(t(approve ? 'approveAsk' : 'rejectAsk'), `${who.fullName || who.name} · ${t(rq.type === 'add' ? 'cityReqAdd' : 'cityReqChange', { city: rq.city })}`, t(approve ? 'approve' : 'reject'), t('cancel'), approve ? 'primary' : 'danger')) return;
      try { await call('decideCity', { email: who.email, approve }); toast(t('userSaved')); renderUsers(); } catch (e) { toast(errText(e), 'bad'); }
    }));
    $$('[data-decide]').forEach(b => b.addEventListener('click', async () => {
      const who = list.find(x => x.email === b.dataset.who), approve = !!b.dataset.decide;
      if (!await confirmDialog(t(approve ? 'approveAsk' : 'rejectAsk'), `${who.fullName} · ${t('role_' + who.requestedRole)} · ${who.city}`, t(approve ? 'approve' : 'reject'), t('cancel'), approve ? 'primary' : 'danger')) return;
      try { await call('decideDirector', { email: who.email, approve }); toast(t('userSaved')); renderUsers(); } catch (e) { toast(errText(e), 'bad'); }
    }));
    $$('.user[data-email]').forEach(li => li.addEventListener('click', e => {
      if (e.target.closest('a')) return;
      const u = list.find(x => x.email === li.dataset.email);
      if (u.role === 'ambassador' && !u.requestedRole) location.hash = personHref(u.email);
      else if (isAdmin()) editUser(u, renderUsers);
    }));
  })(false);
}

function editUser(u, done) {
  const isNew = !u, dir = isViewer();
  u = u || { email: '', fullName: '', city: '', role: 'ambassador', cities: [], active: true };
  const cities = dir ? boot.allowedCities || [] : boot.settings.cities;
  // директор і маркетолог ведуть лише амбасадорів; роль головного адміністратора не міняється
  const roles = dir ? ['ambassador'] : u.role === 'superadmin' ? ['superadmin'] : ['ambassador', 'marketer', 'director', 'admin'];
  const canMove = !isNew && isAdmin() && u.role !== 'superadmin' && u.email !== boot.user.email;
  // у записів, доданих лише з повним ім'ям, розкладаємо його по полях
  const parts = String(u.fullName || '').split(' ');
  const val = { lastName: u.lastName || parts[0] || '', firstName: u.firstName || parts[1] || '', middleName: u.middleName || parts.slice(2).join(' '), phone: u.phone || '' };
  const text = (name, extra = '') => `<div class="field"><label>${esc(t(name))}</label><input name="${name}" value="${esc(val[name])}" ${extra}></div>`;
  // директор і маркетолог обирають місто лише новій людині
  const cityField = `<select name="city" ${dir ? 'required' : ''} ${dir && !isNew ? 'disabled' : ''}><option value="">—</option>${cities.map(c => `<option ${c === u.city || (dir && cities.length === 1) ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  const canManage = !isNew && u.email !== boot.user.email && u.role !== 'superadmin' && !u.chief && (isAdmin() || (dir && u.role === 'ambassador'));
  const m = modal({
    title: isNew ? t(dir ? 'addAmbassador' : 'addUser') : t('editUser'),
    body: `<form id="uf">
      <div class="field"><label>${esc(t('email'))}</label><input name="email" type="email" required value="${esc(u.email)}" ${isNew || canMove ? '' : 'readonly'}>
        ${canMove ? `<p class="muted small">${esc(t('moveEmailHint'))}</p>` : ''}</div>
      ${text('lastName')}${text('firstName')}${text('middleName')}
      <div class="field"><label>${esc(t('gender'))}</label><select name="gender"><option value="m" ${u.gender === 'm' ? 'selected' : ''}>${esc(t('genderM'))}</option><option value="f" ${u.gender === 'f' ? 'selected' : ''}>${esc(t('genderF'))}</option></select></div>
      ${text('phone', 'type="tel"')}
      <div class="field" ${dir ? 'hidden' : ''}><label>${esc(t('role'))}</label><select name="role">${roles.map(r => `<option value="${r}" ${r === u.role ? 'selected' : ''}>${esc(t(r === u.role ? roleKey(u) : 'role_' + r))}</option>`).join('')}</select></div>
      <div class="field" data-for="ambassador"><label>${esc(t('city'))}</label>${cityField}</div>
      <div class="field" data-for="director marketer"><label>${esc(t('directorCities'))}</label><div class="checks">${cities.map(c => `<label class="check"><input type="checkbox" name="cities" value="${esc(c)}" ${u.cities.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div></div>
      <label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> ${esc(t('active'))}</label>
    </form>
    ${canManage ? `<div class="row gap wrap" style="margin-top:12px"><button type="button" class="btn soft small" id="u-arc">${esc(t(u.archived ? 'fromArchive' : 'toArchive'))}</button><button type="button" class="btn ghost small bad-text" id="u-del">${icon('trash')} ${esc(t('deleteUser'))}</button></div>` : ''}`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: () => { submit(); return false; } }]
  });
  const form = $('#uf', m.el);
  const sync = () => { const r = form.role.value; $$('[data-for]', form).forEach(x => { x.hidden = !x.dataset.for.split(' ').includes(r); }); };
  form.role.addEventListener('change', sync); sync();
  const who = `${u.fullName || u.name || ''} · ${u.email}`;
  $('#u-arc', m.el)?.addEventListener('click', async () => {
    const back = !!u.archived;
    if (!await confirmDialog(t(back ? 'restoreAsk' : 'archiveAsk'), back ? who : `${who}\n${t('archiveAskText')}`, t(back ? 'fromArchive' : 'toArchive'), t('cancel'), 'primary')) return;
    try { await call('archiveUser', { email: u.email, archive: back ? false : true }); m.close(); toast(t(back ? 'userRestoredToast' : 'userArchivedToast')); done(u.email); } catch (e) { toast(errText(e), 'bad'); }
  });
  $('#u-del', m.el)?.addEventListener('click', async () => {
    if (!await confirmDialog(t('deleteAsk'), `${who}\n${t('deleteAskText')}`, t('deleteUser'), t('cancel'), 'danger')) return;
    try { await call('deleteUser', { email: u.email }); m.close(); toast(t('userDeletedToast')); location.hash = '#/users'; if (done === renderUsers) done(); } catch (e) { toast(errText(e), 'bad'); }
  });
  async function submit() {
    const f = new FormData(form);
    const typed = String(f.get('email')).trim().toLowerCase();
    const data = {
      isNew, email: isNew ? typed : u.email, lastName: f.get('lastName'), firstName: f.get('firstName'), middleName: f.get('middleName'), gender: f.get('gender'), phone: f.get('phone'),
      role: f.get('role'), city: dir && !isNew ? u.city : f.get('city'), cities: f.getAll('cities'), active: !!f.get('active')
    };
    if (canMove && typed !== u.email) {
      if (!await confirmDialog(t('moveEmailAsk'), `${u.email} → ${typed}`, t('save'), t('cancel'), 'primary')) return;
      data.newEmail = typed;
    }
    try {
      await call('saveUser', data);
      m.close(); toast(t('userSaved')); done(data.newEmail || data.email);
      if (isNew && data.active && canAdd()) inviteModal({ email: data.email, fullName: [data.lastName, data.firstName].filter(Boolean).join(' ') });
    } catch (e) {
      const field = 'err_' + e.message;
      toast(e.code === 'bad_request' && t(field) !== field ? t(field) : errText(e), 'bad');
    }
  }
}

// ---------- запрошення ----------
function inviteModal(u) {
  const url = location.origin + location.pathname;
  // у посилання для Telegram повну пошту не кладемо
  const masked = u.email.replace(/^(.{1,3})[^@]*/, '$1***');
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(t('inviteShare', { email: masked }))}`;
  const m = modal({
    title: t('inviteTitle'),
    body: `<p><b>${esc(u.fullName || u.email)}</b><br><span class="muted small">${esc(u.email)}</span></p>
      <div class="invite-actions">
        <button class="btn primary" id="inv-mail">${esc(t('inviteMail'))}</button>
        <a class="btn soft" target="_blank" rel="noopener" href="${esc(share)}">${esc(t('inviteTg'))}</a>
        <button class="btn ghost" id="inv-copy">${esc(t('inviteCopy'))}</button>
      </div>`,
    actions: [{ label: t('close') }]
  });
  const mail = $('#inv-mail', m.el);
  mail.addEventListener('click', async () => {
    mail.disabled = true;
    try { await call('invite', { email: u.email }); mail.textContent = t('inviteSent'); toast(t('inviteSent')); }
    catch (e) { mail.disabled = false; toast(errText(e), 'bad'); }
  });
  $('#inv-copy', m.el).addEventListener('click', async () => {
    const text = t('inviteText', { url, email: u.email });
    try { await navigator.clipboard.writeText(text); toast(t('inviteCopied')); }
    catch (e) { modal({ title: t('inviteCopy'), body: `<textarea rows="6" style="width:100%" readonly>${esc(text)}</textarea>`, actions: [{ label: t('close') }] }); }
  });
}

// ---------- період для картки й статистики ----------
const PERIODS = ['p7', 'p30', 'pMonth', 'pPrev'];
let period = 'p30';
function periodRange() {
  const today = ymd(), first = today.slice(0, 8) + '01';
  if (period === 'p7') return { from: addDays(today, -6), to: today };
  if (period === 'pMonth') return { from: first, to: today };
  if (period === 'pPrev') { const to = addDays(first, -1); return { from: to.slice(0, 8) + '01', to }; }
  return { from: addDays(today, -29), to: today };
}
const periodBar = () => `<div class="seg" role="group">${PERIODS.map(p => `<button class="btn small ${p === period ? 'primary' : 'soft'}" data-period="${p}">${esc(t(p))}</button>`).join('')}</div>`;
function bindPeriod(redraw) { $$('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; redraw(); })); }
const dash = '<span class="muted">—</span>';
const cell = v => v ? esc(v) : dash;
const tiles = list => `<div class="kpis">${list.map(([label, v]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(label)}</span></div>`).join('')}</div>`;
const totalTiles = x => tiles([[t('daysWorked'), x.worked], [t('kpiMissed'), x.missed], [t('colOff'), x.off], [t('workTime'), fmtDur(x.workedMs)],
  [t('stops'), x.stops], [t('distance'), fmtDist(x.distanceM)], [t('photos'), x.photos], [t('audio'), x.audio]]);

// ---------- картка амбасадора ----------
async function renderPerson(email) {
  rootEl.innerHTML = shell(`<div class="row between"><button class="btn ghost small" id="p-back">${icon('back')} ${esc(t('back'))}</button>${periodBar()}</div><div id="pc-card"><div class="spinner"></div></div>`, 'users');
  bindShell();
  $('#p-back').addEventListener('click', () => history.length > 1 ? history.back() : (location.hash = '#/users'));
  bindPeriod(() => renderPerson(email));
  const range = periodRange();
  const el = $('#pc-card');
  const load = loader('person', { email, ...range }, el, r => {
    const u = r.person;
    // порожні вихідні дні не показуємо
    const days = r.days.filter(d => !['weekend', 'none', 'future'].includes(d.status) || d.startedAt || d.stops);
    el.innerHTML = `
      <section class="card">
        <div class="row between"><span class="row user-head">${avatarHtml(u, 'sm')}<h1>${esc(u.fullName || u.name)}</h1></span><span class="row gap">${canAdd() && u.active ? `<button class="btn ghost small" id="p-invite">${esc(t('invite'))}</button>` : ''}${r.canEdit ? `<button class="btn soft small" id="p-edit">${icon('edit')} ${esc(t('edit'))}</button>` : ''}</span></div>
        <div class="muted small">${esc(u.email)} · ${esc(u.corporate ? t('corporate') : t('personal'))}</div>
        <div class="small">${esc(u.city || '—')}${u.phone ? ` · <a href="tel:${esc(u.phone)}">${esc(u.phone)}</a>` : ''}${u.active ? '' : ` · <b class="bad-text">${esc(t('inactive'))}</b>`}</div>
      </section>
      ${totalTiles(r.totals)}
      <div class="table-wrap"><table class="tbl ov-tbl card-tbl">
        <thead><tr><th>${esc(t('date'))}</th><th></th><th>${esc(t('shift'))}</th><th>${esc(t('workTime'))}</th><th>${esc(t('stops'))}</th><th>${esc(t('distance'))}</th><th>${esc(t('photos'))}</th><th>${esc(t('audio'))}</th></tr></thead>
        <tbody>${days.map(d => `<tr data-day="${d.date}">
          <th scope="row"><a class="link-btn" href="${personHref(email)}/${d.date}">${esc(fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</a></th>
          <td>${statusChip(d.status)} ${flagChips(d.flags)}</td>
          <td>${d.startedAt ? `${hm(d.startedAt)} – ${d.endedAt ? hm(d.endedAt) : '…'}` : dash}</td>
          <td>${d.workedMs ? esc(fmtDur(d.workedMs)) : dash}</td><td>${cell(d.stops)}</td><td>${d.distanceM ? esc(fmtDist(d.distanceM)) : dash}</td>
          <td>${cell(d.photos)}</td><td>${cell(d.audio)}</td></tr>`).join('')}</tbody></table></div>
      ${days.length ? `<p class="muted small">${esc(t('cardHint'))}</p>` : `<div class="alert muted">${esc(t('noData'))}</div>`}`;
    $('#p-invite')?.addEventListener('click', () => inviteModal(u));
    $('#p-edit')?.addEventListener('click', () => editUser(u, mail => { location.hash = personHref(mail); renderPerson(mail); }));
    $$('tr[data-day]', el).forEach(tr => tr.addEventListener('click', e => e.target.closest('a') || (location.hash = personHref(email) + '/' + tr.dataset.day)));
  });
  await load(false);
  autoRefresh(() => location.hash === personHref(email) && $('#pc-card'), () => load(true));
}

// ---------- статистика по місту ----------
async function renderStats() {
  const city = getCity();
  rootEl.innerHTML = shell(`<div class="row between wrap gap"><h1>${esc(t('stats'))}${city ? ' · ' + esc(city) : ''}</h1>${periodBar()}</div><div id="stats"><div class="spinner"></div></div>`, 'stats');
  bindShell();
  bindPeriod(renderStats);
  if (!city) { $('#stats').innerHTML = dash; return; }
  const el = $('#stats');
  await loader('cityStats', { city, ...periodRange() }, el, r => paintStats(el, r))(false);
}

function paintStats(el, r) {
  const people = r.people.slice().sort((a, b) => b.workedMs - a.workedMs || a.name.localeCompare(b.name));
  const top = Math.max(1, ...r.days.map(d => d.workedMs));
  exportData.stats = () => ({ name: `Статистика ${r.city || getCity()} ${r.from}–${r.to}`, sheet: 'Статистика', rows: [['Амбасадор', 'Днів відпрацьовано', 'Пропусків', 'Вихідних', 'Годин', 'Зупинок', 'Відстань, км', 'Фото', 'Аудіо'],
    ...people.map(p => [p.name, p.worked, p.missed, p.off, +((p.workedMs || 0) / 3600000).toFixed(2), p.stops, +((p.distanceM || 0) / 1000).toFixed(2), p.photos, p.audio])] });
  el.innerHTML = `
    ${xlBtn('stats')}
    <p class="muted small">${esc(fmtDate(r.from, { day: 'numeric', month: 'long' }))} – ${esc(fmtDate(r.to, { day: 'numeric', month: 'long' }))}</p>
    ${totalTiles(r.totals)}
    <h2>${esc(t('byDays'))}</h2>
    <div class="bars">${r.days.map(d => `<div class="bar" title="${esc(fmtDate(d.date))}: ${esc(fmtDur(d.workedMs))}, ${esc(t('stops'))} ${d.stops}"><i style="height:${Math.round(d.workedMs / top * 100)}%"></i><span>${+d.date.slice(8)}</span></div>`).join('')}</div>
    <h2>${esc(t('ambassadors'))}</h2>
    ${people.length ? `<div class="table-wrap"><table class="tbl ov-tbl">
      <thead><tr><th>${esc(t('fullName'))}</th><th>${esc(t('daysWorked'))}</th><th>${esc(t('kpiMissed'))}</th><th>${esc(t('colOff'))}</th><th>${esc(t('workTime'))}</th><th>${esc(t('stops'))}</th><th>${esc(t('distance'))}</th><th>${esc(t('photos'))}</th><th>${esc(t('audio'))}</th></tr></thead>
      <tbody>${people.map(p => `<tr><th scope="row"><a class="link-btn" href="${personHref(p.email)}">${esc(p.name)}</a></th>
        <td>${cell(p.worked)}</td><td>${cell(p.missed)}</td><td>${cell(p.off)}</td><td>${p.workedMs ? esc(fmtDur(p.workedMs)) : dash}</td>
        <td>${cell(p.stops)}</td><td>${p.distanceM ? esc(fmtDist(p.distanceM)) : dash}</td><td>${cell(p.photos)}</td><td>${cell(p.audio)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="alert muted">${esc(t('noAmbassadors'))}</div>`}`;
}

// ---------- неробочі періоди ----------
async function renderHolidays() {
  rootEl.innerHTML = shell(`<div class="row between"><h1>${esc(t('holidays'))}</h1><button class="btn primary small" id="add-h">${icon('plus')} ${esc(t('addHoliday'))}</button></div><div id="hol"><div class="spinner"></div></div>`, 'holidays');
  bindShell();
  $('#add-h').addEventListener('click', () => editHoliday());
  const box = $('#hol');
  await loader('listHolidays', {}, box, list => {
    box.innerHTML = list.length ? `<ul class="user-list">${list.map(h => `
      <li class="card"><div class="row between"><b>${esc(h.title)}</b><button class="btn ghost small" data-del="${esc(h.id)}">${esc(t('delete'))}</button></div>
      <div>${esc(fmtDate(h.from, { day: 'numeric', month: 'short', year: 'numeric' }))} – ${esc(fmtDate(h.to, { day: 'numeric', month: 'short', year: 'numeric' }))}</div>
      <div class="muted small">${esc(h.cities.length ? h.cities.join(', ') : t('allCities'))}</div></li>`).join('')}</ul>` : `<p class="muted">${esc(t('noHolidays'))}</p>`;
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!await confirmDialog(t('delete') + '?', list.find(x => x.id === b.dataset.del)?.title || '', t('delete'), t('cancel'), 'danger')) return;
      try { await call('deleteHoliday', { id: b.dataset.del }); renderHolidays(); } catch (e) { toast(errText(e), 'bad'); }
    }));
  })(false);
}

function editHoliday() {
  const cities = boot.settings.cities;
  const m = modal({
    title: t('addHoliday'),
    body: `<form id="hf">
      <div class="field"><label>${esc(t('title'))}</label><input name="title" placeholder="${esc(t('holidayTitlePh'))}" required></div>
      <div class="row gap"><div class="field grow"><label>${esc(t('from'))}</label><input type="date" name="from" required></div><div class="field grow"><label>${esc(t('to'))}</label><input type="date" name="to" required></div></div>
      <div class="field"><label>${esc(t('citiesLabel'))}</label>
        <label class="check"><input type="checkbox" id="all-c" checked> <b>${esc(t('allCities'))}</b></label>
        <div class="checks" id="cl" hidden>${cities.map(c => `<label class="check"><input type="checkbox" name="cities" value="${esc(c)}"> ${esc(c)}</label>`).join('')}</div></div>
    </form>`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: () => { submit(); return false; } }]
  });
  const form = $('#hf', m.el);
  $('#all-c', m.el).addEventListener('change', e => { $('#cl', m.el).hidden = e.target.checked; });
  async function submit() {
    const f = new FormData(form);
    try {
      await call('saveHoliday', { title: f.get('title'), from: f.get('from'), to: f.get('to'), cities: $('#all-c', m.el).checked ? [] : f.getAll('cities') });
      m.close(); renderHolidays();
    } catch (e) { toast(errText(e), 'bad'); }
  }
}

// ---------- налаштування ----------
async function renderSettings() {
  rootEl.innerHTML = shell(`<h1>${esc(t('settings'))}</h1><div id="st"><div class="spinner"></div></div>`, 'settings');
  bindShell();
  try {
    const s = await call('getSettings');
    $('#st').innerHTML = `<form id="sf" class="card">
      <div class="field"><label>${esc(t('remindAfterHours'))}</label><input type="number" name="remindAfterHours" min="1" max="16" step="0.5" value="${esc(s.remindAfterHours)}"></div>
      <div class="field"><label>${esc(t('startReminderTime'))}</label><input type="time" name="startReminderTime" value="${esc(s.startReminderTime)}"></div>
      <div class="field"><label>${esc(t('autoCloseTime'))}</label><input type="time" name="autoCloseTime" value="${esc(s.autoCloseTime)}"></div>
      <div class="field"><label>${esc(t('corporateDomains'))}</label><input name="corporateDomains" placeholder="company.ua" value="${esc(s.corporateDomains)}"><p class="muted small">${esc(t('corporateDomainsHint'))}</p></div>
      <label class="check"><input type="checkbox" name="emailReminders" ${s.emailReminders ? 'checked' : ''}> ${esc(t('emailReminders'))}</label>
      <div class="field"><label>${esc(t('citiesList'))}</label><textarea name="cities" rows="8">${esc(s.cities.join('\n'))}</textarea></div>
      <button class="btn primary" type="submit">${esc(t('save'))}</button>
    </form>
    <div class="stack">
      ${s.spreadsheetUrl ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(s.spreadsheetUrl)}">${icon('sheet')} ${esc(t('openSheet'))}</a>` : ''}
      ${s.driveUrl ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(s.driveUrl)}">${icon('folder')} ${esc(t('openDrive'))}</a>` : ''}
    </div>`;
    $('#sf').addEventListener('submit', async ev => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      try {
        const ns = await call('saveSettings', {
          remindAfterHours: f.get('remindAfterHours'), startReminderTime: f.get('startReminderTime'), autoCloseTime: f.get('autoCloseTime'),
          corporateDomains: f.get('corporateDomains'), emailReminders: !!f.get('emailReminders'),
          cities: String(f.get('cities')).split('\n').map(x => x.trim()).filter(Boolean)
        });
        boot.settings.cities = ns.cities;
        state.boot = await call('bootstrap'); boot = state.boot;
        toast(t('settingsSaved'));
      } catch (e) { toast(errText(e), 'bad'); }
    });
  } catch (e) { $('#st').innerHTML = `<div class="alert bad">${esc(errText(e))}</div>`; }
}

// ---------- журнал входів ----------
async function renderLogins() {
  rootEl.innerHTML = shell(`<h1>${esc(t('logins'))}</h1><div id="lg"><div class="spinner"></div></div>`, 'logins');
  bindShell();
  const box = $('#lg');
  await loader('listLogins', { limit: 300 }, box, rows => {
    exportData.logins = () => ({ name: 'Входи', sheet: 'Входи', rows: [['Час', 'Подія', 'Пошта', 'ПІБ', 'Місто', 'Тип пошти', 'Пристрій'],
      ...rows.map(r => [new Date(r.at).toLocaleString(), t('ev_' + r.event), r.email, r.fullName || r.googleName || '', r.city || '', r.corporate ? t('corporate') : t('personal'), r.device || ''])] });
    box.innerHTML = `${xlBtn('logins')}<div class="table-wrap"><table class="tbl"><thead><tr><th>${icon('clock')}</th><th></th><th>${esc(t('email'))}</th><th>${esc(t('fullName'))}</th><th>${esc(t('city'))}</th><th>${esc(t('device'))}</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${esc(new Date(r.at).toLocaleString())}</td><td>${esc(t('ev_' + r.event))}</td><td>${esc(r.email)}<br><span class="muted small">${esc(r.corporate ? t('corporate') : t('personal'))}</span></td>
        <td>${esc(r.fullName || r.googleName)}</td><td>${esc(r.city)}</td><td class="small">${esc(r.device)}</td></tr>`).join('')}</tbody></table></div>`;
  })(false);
}

// ---------- школи ----------
async function renderSchools() {
  const city = getCity();
  rootEl.innerHTML = shell(`<h1>${esc(t('schools'))}${city ? ' · ' + esc(city) : ''}</h1><div id="sch-box"></div>`, 'schools');
  bindShell();
  if (!city) { $('#sch-box').innerHTML = dash; return; }
  mountSchools($('#sch-box'), { city, canDelete: isAdmin(), canImport: isAdmin(), canArchive: true, onStop: null });
}

function renderAwardsTab() {
  rootEl.innerHTML = shell(`<h1>${esc(t('awards'))}</h1><div id="aw-box"></div>`, 'awards');
  bindShell();
  awardsPage($('#aw-box'));
}

// ---------- маршрутизація ----------
let lastHash = '';
function draw() {
  stopRefresh();
  const h = location.hash || '#/overview';
  if (h !== lastHash) { lastHash = h; window.scrollTo(0, 0); }
  const m = h.match(/^#\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (m) return renderDay(m[1]);
  const a = h.match(/^#\/amb\/([^/]+)(?:\/(\d{4}-\d{2}-\d{2}))?$/);
  if (a) return a[2] ? renderDay(a[2], decodeURIComponent(a[1])) : renderPerson(decodeURIComponent(a[1]));
  if (h === '#/awards') return renderAwardsTab();
  if (h === '#/stats') return renderStats();
  if (h === '#/schools') return renderSchools();
  if (h === '#/users' && (isAdmin() || isViewer())) return renderUsers();
  if (isAdmin()) {
    if (h === '#/holidays') return renderHolidays();
    if (h === '#/settings') return renderSettings();
    if (h === '#/logins') return renderLogins();
  }
  if (h === '#/feed') return renderFeed();
  return renderOverview();
}

export function render(el, b) { rootEl = el; boot = b; draw(); }
