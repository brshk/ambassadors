// Екрани амбасадора: зміна, пауза, зупинки, вихідний, історія.
import { t } from './i18n.js';
import { call, peek } from './api.js';
import { enqueue, stats, onQueueChange, setShiftResultHandler } from './queue.js';
import { $, $$, esc, uuid, ymd, hm, fmtDur, fmtDist, fmtDate, haversine, toast, modal, confirmDialog, errText, compressImage, blobToBase64, statusChip, flagChips, weekday, addDays } from './util.js';
import { header, bindHeader, openMenu, state, rerender } from './app.js';
import { icon } from './icons.js';
import { geoCard, bindGeoCard, getPosition, setFix, showHelp } from './geo.js';
import { openPocket, closePocket } from './pocket.js';
import { awardsPage, awardMini } from './awards.js';
import { mountSchools, pickSchool } from './schools.js';
import { downloadXlsx } from './xlsx.js';

let rootEl = null, boot = null;
const ROUGH_ACC_M = 500, MIN_STEP_M = 15, MAX_ACC_M = 80, WEAK_WARN_MS = 60000, HEARTBEAT_MS = 30000, GAP_MS = 5 * 60000, LEAVE_STOP_M = 150;

// ---------- стан зміни (localStorage, переживає перезапуск) ----------
const key = () => 'shift_' + (boot?.user?.email || '');
function loadShift() { try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { return null; } }
function saveShift(s) { if (s) localStorage.setItem(key(), JSON.stringify(s)); else localStorage.removeItem(key()); }
let shift = null;

function isPaused(s = shift) { const p = s?.pauses?.[s.pauses.length - 1]; return !!(p && !p.to); }
function workedMs(s = shift, now = Date.now()) {
  if (!s) return 0;
  const end = s.endedAt ? Date.parse(s.endedAt) : now;
  const paused = s.pauses.reduce((a, p) => a + ((p.to ? Date.parse(p.to) : end) - Date.parse(p.from)), 0);
  return Math.max(0, end - Date.parse(s.startedAt) - paused);
}

function shiftPayload(s) {
  return { id: s.id, startedAt: s.startedAt, endedAt: s.endedAt || '', pauses: s.pauses, distanceM: Math.round(s.distanceM), trackingGaps: s.trackingGaps, lastPointAt: s.lastPointAt || '', reminded: s.reminded,
    startLat: s.startPos?.lat ?? '', startLng: s.startPos?.lng ?? '', endLat: s.endedAt ? s.lastPos?.lat ?? '' : '', endLng: s.endedAt ? s.lastPos?.lng ?? '' : '' };
}
function queueShift() { return enqueue({ action: 'syncShift', payload: shiftPayload(shift), coalesce: 'shift:' + shift.id }); }
function queueStop(st) {
  return enqueue({ action: 'syncStop', ref: st.id, coalesce: 'stop:' + st.id,
    payload: { id: st.id, shiftId: shift?.id || st.shiftId, name: st.name, arrivedAt: st.arrivedAt, leftAt: st.leftAt || '', lat: st.lat, lng: st.lng,
      photos: st.photos || 0, audio: st.audio ? 1 : 0, comment: st.comment || '', classes: st.classes ?? '', schoolId: st.schoolId || '' } });
}

// ---------- геолокація ----------
let watchId = null, heartbeat = null, wakeLock = null, lastFix = null, weakSince = 0, lastFlush = Date.now();

async function requestWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* */ }
}
function releaseWakeLock() { try { wakeLock?.release(); } catch (e) { /* */ } wakeLock = null; }

function startWatch() {
  if (!('geolocation' in navigator) || watchId !== null) return;
  weakSince = 0;
  watchId = navigator.geolocation.watchPosition(onPosition, onGeoError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 60000 });
  requestWakeLock();
  if (!heartbeat) heartbeat = setInterval(onHeartbeat, HEARTBEAT_MS);
}
function stopWatch() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  releaseWakeLock();
}
function stopHeartbeat() { clearInterval(heartbeat); heartbeat = null; }

function onGeoError(err) {
  if (err.code === 1) { localStorage.setItem('geo', 'denied'); toast(t('gpsDenied'), 'bad'); renderGps(null, true); }
}

function onPosition(pos) {
  setFix(pos.coords);
  if (!shift || shift.endedAt || isPaused()) return;
  const now = Date.now();
  const c = pos.coords;
  lastFix = { lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy), t: now };
  shift.lastAliveAt = new Date(now).toISOString();
  if (c.accuracy <= MAX_ACC_M) weakSince = 0; else if (!weakSince) weakSince = now;
  renderGps(lastFix);
  renderAccWarn();
  if (roughFix()) warnOnce();
  if (c.accuracy > MAX_ACC_M) { shift.lastPointAt = new Date(now).toISOString(); saveShift(shift); return; }
  const p = { lat: c.latitude, lng: c.longitude };
  const prev = shift.lastPos;
  const d = prev ? haversine(prev, p) : 0;
  if (!prev || d >= MIN_STEP_M || now - prev.t >= 60000) {
    if (prev && d >= MIN_STEP_M && c.accuracy <= 50 && d < 2000) shift.distanceM += d;
    shift.lastPos = { ...p, t: now };
    shift.buf.push([now, +p.lat.toFixed(5), +p.lng.toFixed(5), Math.round(c.accuracy)]);
    shift.lastPointAt = new Date(now).toISOString();
  }
  // автоматичний час відходу з зупинки
  const cur = shift.stops.find(s => s.id === shift.currentStopId);
  if (cur && cur.lat != null && haversine(cur, p) > LEAVE_STOP_M) {
    cur.leftAt = new Date(now).toISOString(); shift.currentStopId = null; queueStop(cur);
  }
  if (shift.buf.length >= 20 || now - lastFlush > 120000) flushTrack();
  saveShift(shift);
  renderDistance();
}

function flushTrack() {
  if (!shift || !shift.buf.length) return;
  shift.trackSeq += 1;
  const points = shift.buf; shift.buf = []; lastFlush = Date.now();
  saveShift(shift);
  enqueue({ action: 'addTrack', payload: { shiftId: shift.id, seq: shift.trackSeq, points } });
  queueShift();
}

function checkGap() {
  if (!shift || shift.endedAt || isPaused() || !shift.lastAliveAt) return;
  const silent = Date.now() - Date.parse(shift.lastAliveAt);
  if (silent > GAP_MS) {
    shift.trackingGaps += 1; shift.lastAliveAt = new Date().toISOString(); saveShift(shift); queueShift();
    toast(t('gapDetected', { min: Math.round(silent / 60000) }), 'warn');
  }
}

function onHeartbeat() {
  if (!shift || shift.endedAt) return;
  checkGap();
  renderAccWarn();
  if (!isPaused()) shift.lastAliveAt = new Date().toISOString();
  const limit = (boot.settings.remindAfterHours || 5) * 3600000;
  if (!shift.reminded && workedMs() >= limit) {
    shift.reminded = true; queueShift();
    notify(t('remindEnd', { h: boot.settings.remindAfterHours }));
  }
  if (Date.now() - lastFlush > 120000) flushTrack();
  saveShift(shift);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && shift && !shift.endedAt) { checkGap(); if (!isPaused()) requestWakeLock(); }
});

async function notify(text) {
  toast(text, 'warn');
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) reg.showNotification(t('appName'), { body: text, icon: 'icons/icon-192.png', tag: 'amb-reminder' });
      else new Notification(t('appName'), { body: text });
    }
  } catch (e) { /* */ }
}

// ---------- дії зміни ----------
async function startShift() {
  if (!('geolocation' in navigator)) return toast(t('gpsUnsupported'), 'bad');
  let pos = null;
  try { pos = await getPosition(); } catch (e) {
    if (e.code === 1) return showHelp(draw);
  }
  try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch (e) { /* */ }
  const now = new Date();
  shift = { id: uuid(), date: ymd(now), startedAt: now.toISOString(), endedAt: null, pauses: [], distanceM: 0, lastPos: null, lastPointAt: null,
    lastAliveAt: now.toISOString(), trackingGaps: 0, trackSeq: 0, buf: [], stops: [], currentStopId: null, reminded: false };
  if (pos) { lastFix = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy), t: Date.now() }; shift.lastPos = { lat: lastFix.lat, lng: lastFix.lng, t: Date.now() }; shift.buf.push([Date.now(), +lastFix.lat.toFixed(5), +lastFix.lng.toFixed(5), lastFix.acc]); shift.lastPointAt = now.toISOString(); }
  if (pos) shift.startPos = { lat: lastFix.lat, lng: lastFix.lng };
  saveShift(shift);
  await queueShift();
  flushTrack();
  startWatch();
  draw();
  if (roughFix()) warnOnce();
}

async function pauseShift(reason, comment = '') {
  if (!shift || isPaused()) return;
  flushTrack();
  shift.pauses.push({ from: new Date().toISOString(), to: '', reason, comment });
  saveShift(shift); queueShift();
  stopWatch();
  draw();
}

function resumeShift() {
  if (!shift || !isPaused()) return;
  const note = $('#pause-note');
  if (note) shift.pauses[shift.pauses.length - 1].comment = note.value.trim().slice(0, 300);
  shift.pauses[shift.pauses.length - 1].to = new Date().toISOString();
  shift.lastAliveAt = new Date().toISOString();
  shift.lastPos = null;
  saveShift(shift); queueShift();
  startWatch();
  draw();
}

async function endShift(silent = false, serverClosed = null) {
  if (!shift) return;
  const now = new Date().toISOString();
  if (isPaused()) shift.pauses[shift.pauses.length - 1].to = serverClosed || now;
  const cur = shift.stops.find(s => s.id === shift.currentStopId);
  if (cur && !cur.leftAt) { cur.leftAt = serverClosed || now; queueStop(cur); }
  if (!serverClosed) flushTrack();
  shift.endedAt = serverClosed || now;
  stopWatch(); stopHeartbeat();
  if (!serverClosed) await queueShift();
  localStorage.setItem('last_' + key(), JSON.stringify({ id: shift.id, date: shift.date, workedMs: workedMs(), endedAt: shift.endedAt, auto: !!serverClosed, stops: shift.stops }));
  shift = null; saveShift(null);
  if (!silent) toast(t('shiftEnded', { time: hm(new Date()) }));
  state.boot.todayStatus = { ...(state.boot.todayStatus || {}), status: 'worked' };
  if (silent) location.hash = '#/';
  else openReport();
  draw();
}

setShiftResultHandler(res => {
  if (res?.autoClosed && shift && res.id === shift.id && !shift.endedAt) {
    endShift(true, res.endedAt);
    modal({ title: t('shift'), body: `<p>${esc(t('shiftAutoClosed'))}</p>`, actions: [{ label: t('close') }] });
  }
});

function askPause() {
  const reasons = ['alert', 'personal', 'tech', 'other'];
  const m = modal({
    title: t('pauseTitle'),
    body: `<div class="stack" id="reasons">${reasons.map(r => `<button class="btn ${r === 'alert' ? 'danger' : 'soft'}" data-r="${r}">${r === 'alert' ? icon('siren') + ' ' : ''}${esc(t('pr_' + r))}</button>`).join('')}</div>
      <div class="field" id="other-box" hidden><label for="pc">${esc(t('comment'))}</label><textarea id="pc" rows="2"></textarea>
      <button class="btn primary" id="other-ok">${esc(t('pauseBtn'))}</button></div>`
  });
  m.el.querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => {
    const r = b.dataset.r;
    if (r === 'other') { $('#other-box', m.el).hidden = false; $('#pc', m.el).focus(); return; }
    m.close(); pauseShift(r);
  }));
  $('#other-ok', m.el).addEventListener('click', () => {
    const c = $('#pc', m.el).value.trim();
    if (!c) return toast(t('commentRequired'), 'bad');
    m.close(); pauseShift('other', c);
  });
}

async function askEnd() {
  if (await confirmDialog(t('endConfirm'), t('endConfirmText'), t('endShift'), t('cancel'), 'danger')) endShift();
}

// ---------- вихідний ----------
function dayOffKey() { return 'dayoff_' + key() + '_' + ymd(); }
function askDayOff() {
  const m = modal({
    title: t('dayOffBtn'),
    body: `<div class="field"><label for="dr">${esc(t('dayOffReason'))}</label><input id="dr" maxlength="200"></div>`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: el => {
      const reason = $('#dr', el).value.trim();
      localStorage.setItem(dayOffKey(), JSON.stringify({ reason }));
      enqueue({ action: 'setDayOff', payload: { date: ymd(), reason } });
      toast(t('dayOffSaved')); draw();
    } }]
  });
  $('#dr', m.el).focus();
}
function cancelDayOff() {
  localStorage.removeItem(dayOffKey());
  enqueue({ action: 'setDayOff', payload: { date: ymd(), cancel: true } });
  if (state.boot.todayStatus?.status === 'dayoff') state.boot.todayStatus.status = 'pending';
  draw();
}

// ---------- зупинка ----------
let stopDraft = null, recorder = null, recChunks = [], recTimer = null;

async function openStop(school = null) {
  if (!shift || isPaused()) return;
  const now = new Date();
  stopDraft = { id: uuid(), shiftId: shift.id, name: '', schoolId: '', comment: '', classes: '', arrivedAt: now.toISOString(), leftAt: '', lat: lastFix?.lat ?? shift.lastPos?.lat ?? null, lng: lastFix?.lng ?? shift.lastPos?.lng ?? null, photos: [], audio: null };
  if (school) { stopDraft.name = school.name; stopDraft.schoolId = school.id; stopDraft.school = school; }
  location.hash = '#/stop';
  if (!lastFix || Date.now() - lastFix.t > 60000) {
    getPosition(10000).then(p => { if (stopDraft) { stopDraft.lat = p.coords.latitude; stopDraft.lng = p.coords.longitude; const el = $('#stop-coords'); if (el) el.textContent = coordsText(stopDraft); } }).catch(() => {});
  }
}
function coordsText(s) { return s.lat != null ? `${(+s.lat).toFixed(5)}, ${(+s.lng).toFixed(5)}` : t('coordsNone'); }

function schoolInfo(sc) {
  if (!sc) return '';
  const c = (sc.contacts || []).find(x => x.phone);
  return `<div class="school-info">
    ${sc.classCount != null ? `<div class="small">${esc(t('schoolClassesIn', { n: sc.classCount }))}</div>` : ''}
    ${c ? `<div class="small">${esc(c.name || '')} <a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a></div>` : ''}
    ${sc.onVacation ? `<div class="chip warn">${esc(t('schoolOnVac', { title: sc.onVacation }))}</div>` : ''}
    ${sc.cooperate === 'no' ? `<div class="chip bad">${esc(t('schoolNo'))}${sc.refusal ? ': ' + esc(sc.refusal) : ''}</div>` : ''}
  </div>`;
}

function renderStopForm() {
  if (!stopDraft) { location.hash = '#/'; return; }
  const s = stopDraft, final = !!s.final;
  const head = final ? `
    <h1>${esc(t('reportTitle'))}</h1>
    <p class="muted small">${esc(t('reportLead'))}</p>` : `
    <div class="row between"><button class="btn soft small" id="stop-back">${icon('back')} ${esc(t('back'))}</button><span class="timer-mini" id="timer-mini"></span></div>
    <h1>${esc(t('stopTitle'))}</h1>
    <p class="muted small">${esc(t('arrivedAt'))}: ${hm(s.arrivedAt)} · <span id="stop-coords">${coordsText(s)}</span></p>
    <div class="field"><label for="sn">${esc(t('stopName'))} *</label>
      <button type="button" class="btn soft wide" id="pick-school">${icon('school')} ${esc(t(s.schoolId ? 'changeSchool' : 'pickSchool'))}</button>
      <input id="sn" maxlength="150" placeholder="${esc(t('stopNamePh'))}" value="${esc(s.name)}" autocomplete="off">
      <div id="school-info">${schoolInfo(s.school)}</div></div>
    <div class="field"><label for="sk">${esc(t('stopClasses'))}</label><input id="sk" type="number" inputmode="numeric" min="0" max="99" step="1" value="${esc(s.classes ?? '')}"></div>
    <div class="field"><label for="sc">${esc(t('stopComment'))}</label><textarea id="sc" rows="3" maxlength="1000" placeholder="${esc(t('stopCommentPh'))}">${esc(s.comment || '')}</textarea></div>`;
  rootEl.innerHTML = `${header()}
  <main class="screen">${head}
    <section class="card">
      <h3>${icon('camera')} ${esc(t('photos'))}</h3>
      <div class="thumbs" id="thumbs"></div>
      <div class="row gap">
        <label class="btn"><input type="file" accept="image/*" capture="environment" id="ph-cam" hidden>${icon('camera')} ${esc(t('takePhoto'))}</label>
        <label class="btn soft"><input type="file" accept="image/*" multiple id="ph-gal" hidden>${icon('image')} ${esc(t('fromGallery'))}</label>
      </div>
    </section>
    <section class="card">
      <h3>${icon('mic')} ${esc(t('audio'))}</h3>
      <div id="audio-box"></div>
    </section>
    <p class="muted small">${esc(t('optionalNote'))}</p>
    <button class="btn primary big" id="stop-save">${icon('check')} ${esc(t(final ? 'save' : 'saveStop'))}</button>
    ${final ? `<button class="btn ghost wide" id="report-skip">${esc(t('reportSkip'))}</button>` : ''}
  </main>`;
  bindHeader(rerender);
  renderThumbs(); renderAudioBox();
  $('#sn')?.addEventListener('input', e => {
    s.name = e.target.value;
    if (s.schoolId && s.school && s.name !== s.school.name) { s.schoolId = ''; s.school = null; $('#school-info').innerHTML = ''; $('#pick-school').lastChild.textContent = ' ' + t('pickSchool'); }
  });
  $('#pick-school')?.addEventListener('click', () => pickSchool(boot.user.city, sc => {
    if (sc) { s.name = sc.name; s.schoolId = sc.id; s.school = sc; } else { s.schoolId = ''; s.school = null; }
    renderStopForm(); if (!sc) $('#sn')?.focus();
  }));
  $('#sc')?.addEventListener('input', e => { s.comment = e.target.value; });
  $('#sk')?.addEventListener('input', e => { s.classes = e.target.value; });
  $('#report-skip')?.addEventListener('click', () => { cleanupRecorder(); stopDraft = null; location.hash = '#/'; });
  $('#stop-back')?.addEventListener('click', () => { cleanupRecorder(); stopDraft = null; location.hash = '#/'; });
  const onPhotos = async e => {
    for (const f of Array.from(e.target.files || [])) {
      const blob = await compressImage(f);
      s.photos.push({ id: uuid(), blob, name: (f.name || 'photo').replace(/\.\w+$/, '') + '.jpg', url: URL.createObjectURL(blob) });
    }
    e.target.value = ''; renderThumbs();
  };
  $('#ph-cam').addEventListener('change', onPhotos);
  $('#ph-gal').addEventListener('change', onPhotos);
  $('#stop-save').addEventListener('click', final ? saveReport : saveStop);
  if (!final) tickTimer();
}

function renderThumbs() {
  const el = $('#thumbs'); if (!el) return;
  el.innerHTML = stopDraft.photos.map((p, i) => `<div class="thumb"><img src="${p.url}" alt=""><button class="x" data-i="${i}" aria-label="${esc(t('delete'))}">${icon('x')}</button></div>`).join('');
  $$('.x', el).forEach(b => b.addEventListener('click', () => { stopDraft.photos.splice(+b.dataset.i, 1); renderThumbs(); }));
}

function pickMime() {
  const c = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
  return c.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

function renderAudioBox() {
  const el = $('#audio-box'); if (!el) return;
  const a = stopDraft.audio;
  if (recorder) {
    el.innerHTML = `<div class="rec"><span class="rec-dot"></span> ${esc(t('recording'))} <b id="rec-time">00:00</b></div>
      <button class="btn danger" id="rec-stop">${icon('stop')} ${esc(t('stopRec'))}</button>`;
    $('#rec-stop').addEventListener('click', () => recorder?.stop());
    return;
  }
  if (a) {
    el.innerHTML = `<audio controls src="${a.url}"></audio><p class="muted small">${esc(a.name)} · ${(a.blob.size / 1048576).toFixed(1)} МБ</p>
      <button class="btn ghost small" id="au-rm">${icon('x')} ${esc(t('removeAudio'))}</button>`;
    $('#au-rm').addEventListener('click', () => { stopDraft.audio = null; renderAudioBox(); });
    return;
  }
  el.innerHTML = `<div class="row gap">
      <button class="btn" id="rec-start" ${window.MediaRecorder ? '' : 'disabled'}>${icon('record')} ${esc(t('record'))}</button>
      <label class="btn soft"><input type="file" accept="audio/*" id="au-file" hidden>${icon('clip')} ${esc(t('attachAudio'))}</label></div>`;
  $('#rec-start')?.addEventListener('click', startRec);
  $('#au-file').addEventListener('change', e => {
    const f = e.target.files?.[0]; if (!f) return;
    stopDraft.audio = { id: uuid(), blob: f, name: f.name, mime: f.type || 'audio/mpeg', url: URL.createObjectURL(f) };
    renderAudioBox();
  });
}

async function startRec() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { return toast(t('micDenied'), 'bad'); }
  const mime = pickMime();
  recChunks = [];
  recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 });
  const started = Date.now();
  recorder.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
  recorder.onstop = () => {
    stream.getTracks().forEach(tr => tr.stop());
    clearInterval(recTimer);
    const type = recorder.mimeType || mime || 'audio/webm';
    const blob = new Blob(recChunks, { type });
    recorder = null;
    if (stopDraft && blob.size) {
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      stopDraft.audio = { id: uuid(), blob, name: `audio.${ext}`, mime: type.split(';')[0], url: URL.createObjectURL(blob) };
    }
    renderAudioBox();
  };
  recorder.start(5000);
  renderAudioBox();
  recTimer = setInterval(() => { const el = $('#rec-time'); if (el) { const s = Math.floor((Date.now() - started) / 1000); el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; } }, 500);
}
function cleanupRecorder() { try { recorder?.stop(); } catch (e) { /* */ } }

async function saveStop() {
  const s = stopDraft;
  s.name = ($('#sn')?.value || '').trim();
  s.comment = ($('#sc')?.value ?? s.comment ?? '').trim();
  s.classes = ($('#sk')?.value ?? s.classes ?? '').toString().trim();
  if (!s.name) { toast(t('stopNameRequired'), 'bad'); $('#sn')?.focus(); return; }
  if (recorder) { recorder.stop(); await new Promise(r => setTimeout(r, 300)); }
  // попередня зупинка: час відходу
  const prev = shift.stops.find(x => x.id === shift.currentStopId);
  if (prev && !prev.leftAt) { prev.leftAt = s.arrivedAt; queueStop(prev); }
  const rec = { id: s.id, shiftId: shift.id, name: s.name, schoolId: s.schoolId || '', comment: s.comment, classes: s.classes, arrivedAt: s.arrivedAt, leftAt: '', lat: s.lat, lng: s.lng, photos: s.photos.length, audio: !!s.audio };
  shift.stops.push(rec); shift.currentStopId = rec.id;
  saveShift(shift);
  flushTrack();
  await queueStop(rec);
  await queueMedia(s, rec.id, { stopId: rec.id });
  stopDraft = null;
  location.hash = '#/';
  toast(t('stopSaved'));
  if (await confirmDialog(t('endAfterStop'), t('endAfterStopText'), t('endShift'), t('continueWork'), 'danger')) endShift();
}

// ---------- фото й аудіо після зміни ----------
const lastShift = () => { try { const x = JSON.parse(localStorage.getItem('last_' + key()) || 'null'); return x && x.date === ymd() ? x : null; } catch (e) { return null; } };

function openReport() {
  const last = lastShift();
  if (!last?.id) { location.hash = '#/'; return; }
  cleanupRecorder();
  stopDraft = { final: true, shiftId: last.id, photos: [], audio: null };
  location.hash = '#/report';
}

async function saveReport() {
  const s = stopDraft;
  if (recorder) { recorder.stop(); await new Promise(r => setTimeout(r, 300)); }
  if (!s.photos.length && !s.audio) return toast(t('reportEmpty'), 'bad');
  stopDraft = null;
  await enqueue({ action: 'noteMedia', payload: { shiftId: s.shiftId, photos: s.photos.length, audio: s.audio ? 1 : 0 } });
  await queueMedia(s, s.shiftId, { shiftId: s.shiftId });
  const last = lastShift();
  if (last && last.id === s.shiftId) {
    last.media = { photos: (last.media?.photos || 0) + s.photos.length, audio: (last.media?.audio || 0) + (s.audio ? 1 : 0) };
    localStorage.setItem('last_' + key(), JSON.stringify(last));
  }
  location.hash = '#/';
  toast(t('reportSaved'));
}

/** Ставить фото й аудіо в чергу вивантаження; owner — {stopId} або {shiftId}. */
async function queueMedia(s, ref, owner) {
  for (const p of s.photos) await enqueue({ action: 'uploadFile', ref, blob: p.blob, payload: { id: p.id, ...owner, kind: 'photo', name: p.name, mime: 'image/jpeg' } });
  if (s.audio) await enqueue({ action: 'uploadFile', ref, blob: s.audio.blob, payload: { id: s.audio.id, ...owner, kind: 'audio', name: s.audio.name, mime: s.audio.mime } });
}

// ---------- головний екран ----------
let uiTimer = null;
function tickTimer() {
  clearInterval(uiTimer);
  const upd = () => {
    if (!shift) return;
    const v = fmtDur(workedMs(), true);
    const a = $('#timer'); if (a) a.textContent = v;
    const b = $('#timer-mini'); if (b) b.textContent = v;
    const ring = $('#ring-fg');
    if (ring) ring.style.strokeDashoffset = String(RING * (1 - Math.min(1, workedMs() / ((boot.settings.remindAfterHours || 5) * 3600000))));
  };
  upd(); uiTimer = setInterval(upd, 1000);
}
function renderGps(fix, denied = false) {
  const el = $('#gps'); if (!el) return;
  el.textContent = denied ? '—' : fix ? `±${fix.acc} ${t('m')}` : '…';
  el.className = 'gps ' + (denied ? 'bad' : fix && fix.acc <= 50 ? 'ok' : 'wait');
}
const roughFix = () => !!lastFix && lastFix.acc > ROUGH_ACC_M;
// точки з похибкою понад MAX_ACC_M у маршрут не пишуться, тож про це треба сказати вголос
function gpsProblem() {
  if (!lastFix) return '';
  if (roughFix()) return 'rough';
  return weakSince && Date.now() - weakSince >= WEAK_WARN_MS ? 'weak' : '';
}
const gpsProblemText = kind => t(kind === 'rough' ? 'routeRough' : 'routeWeak', { acc: `±${lastFix.acc} ${t('m')}` });
function gpsAlert() {
  const kind = gpsProblem();
  return `<div class="gps-alert" id="acc-warn" role="alert" ${kind ? '' : 'hidden'}>
    <h3>${icon('alert')} ${esc(t('routeOffTitle'))}</h3>
    <p id="acc-text">${kind ? esc(gpsProblemText(kind)) : ''}</p>
    <button type="button" class="btn danger wide" id="acc-help">${icon('settings')} ${esc(t('routeFixBtn'))}</button>
  </div>`;
}
function renderAccWarn() {
  const el = $('#acc-warn'); if (!el) return;
  const kind = gpsProblem();
  el.hidden = !kind;
  if (kind) $('#acc-text', el).textContent = gpsProblemText(kind);
}
function showAccHelp() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const steps = t(ios ? 'preciseIos' : 'preciseAndroid').split('|');
  modal({
    title: t('preciseTitle'),
    body: `<ol class="steps">${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>`,
    actions: [{ label: t('close'), kind: 'primary' }]
  });
}
/** Інструкція сама відкривається раз за зміну, коли телефон дає лише приблизне місце. */
function warnOnce() {
  if (!shift || shift.accWarned || document.querySelector('.modal-wrap') || location.hash === '#/stop') return;
  shift.accWarned = true; saveShift(shift);
  showAccHelp();
}
function renderDistance() {
  const el = $('#dist'); if (el && shift) el.textContent = fmtDist(shift.distanceM);
}

async function stopsList(stops) {
  const st = await stats();
  const el = $('#stops-list'); if (!el) return;
  if (!stops.length) { el.innerHTML = `<p class="muted">${esc(t('noStops'))}</p>`; return; }
  el.innerHTML = stops.map(s => {
    const pending = st.pendingRefs.has(s.id);
    return `<li class="stop-item">
      <span class="stop-ic">${icon('school')}</span>
      <div class="grow"><b>${esc(s.name)}</b><div class="muted small">${hm(s.arrivedAt)}${s.leftAt ? '–' + hm(s.leftAt) : ''} ${s.classes !== '' && s.classes != null ? t('stopClassesShort', { n: s.classes }) : ''} ${s.photos ? icon('camera') + s.photos : ''} ${s.audio ? icon('mic') : ''}</div>${s.comment ? `<div class="small stop-comment">${esc(s.comment)}</div>` : ''}</div>
      <span class="up ${pending ? 'wait' : 'ok'}">${pending ? icon('clock') + ' ' + esc(t('waiting')) : icon('check') + ' ' + esc(t('uploaded'))}</span></li>`;
  }).join('');
}

function startReminderDue() {
  const b = state.boot;
  if (shift || !b.todayStatus) return false;
  const wd = weekday(ymd());
  if (wd === 0 || wd === 6) return false;
  if (localStorage.getItem(dayOffKey())) return false;
  if (b.todayStatus.status !== 'pending') return false;
  return hm(new Date()) >= b.settings.startReminderTime;
}

function pocketInfo() {
  if (!shift || shift.endedAt || isPaused()) return null;
  const ago = lastFix ? Math.round((Date.now() - lastFix.t) / 1000) : null;
  return {
    time: fmtDur(workedMs(), true),
    distance: `${t('statDist')}: ${fmtDist(shift.distanceM)}`,
    gps: ago === null ? t('pocketNoFix') : `${t('pocketLastFix', { ago: ago < 90 ? `${ago} ${t('secShort')}` : `${Math.round(ago / 60)} ${t('minShort')}` })} · ±${lastFix.acc} ${t('m')}`,
    warn: gpsProblem() ? `${t('routeOffTitle')}. ${gpsProblemText(gpsProblem())}` : !('wakeLock' in navigator) || (!wakeLock && document.visibilityState === 'visible') ? t('pocketNoLock') : ''
  };
}

const RING = 2 * Math.PI * 92;
function ring(inner) {
  return `<div class="ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="ring-bg" cx="100" cy="100" r="92"/>
    <circle class="ring-fg" id="ring-fg" cx="100" cy="100" r="92" stroke-dasharray="${RING}" stroke-dashoffset="${RING}"/></svg><div class="ring-in">${inner}</div></div>`;
}
function stat(ic, label, value, id = '') {
  return `<div class="stat">${icon(ic)}<b ${id ? `id="${id}"` : ''}>${value}</b><span>${esc(label)}</span></div>`;
}
function bottomNav(active) {
  return `<nav class="bottom-nav">
    <a href="#/" class="${active === 'home' ? 'on' : ''}">${icon('home')}<span>${esc(t('navShift'))}</span></a>
    <a href="#/schools" class="${active === 'schools' ? 'on' : ''}">${icon('school')}<span>${esc(t('navSchools'))}</span></a>
    <a href="#/history" class="${active === 'history' ? 'on' : ''}">${icon('calendar')}<span>${esc(t('navDays'))}</span></a>
    <a href="#/awards" class="${active === 'awards' ? 'on' : ''}">${icon('trophy')}<span>${esc(t('navAwards'))}</span></a>
    <button type="button" id="nav-me">${icon('user')}<span>${esc(t('navProfile'))}</span></button>
  </nav>`;
}
function bindNav() { $('#nav-me')?.addEventListener('click', () => openMenu(rerender)); }

function renderHome() {
  const b = state.boot, u = b.user;
  const today = ymd();
  const showDist = localStorage.getItem('showDist') !== '0';
  let body = '';
  if (shift) {
    const paused = isPaused();
    const lp = shift.pauses[shift.pauses.length - 1];
    body = `
    ${paused ? '' : gpsAlert()}
    <section class="shift-card ${paused ? 'paused' : 'working'}">
      <div class="shift-state"><span class="pulse"></span>${esc(t(paused ? 'paused' : 'working'))}</div>
      ${ring(`<div class="timer" id="timer">00:00:00</div><div class="goal">${esc(t('shiftGoal', { h: b.settings.remindAfterHours || 5 }))}</div>`)}
      ${paused ? `<p class="pause-info">${esc(t('pauseSince', { time: hm(lp.from), reason: t('pr_' + lp.reason) }))}</p>
        <div class="field pause-note"><label for="pause-note">${esc(t('pauseNote'))}</label>
          <textarea id="pause-note" rows="3" maxlength="300" placeholder="${esc(t('pauseNotePh'))}">${esc(lp.comment || '')}</textarea></div>
        <button class="btn accent big" id="resume">${icon('play')} ${esc(t('resumeBtn'))}</button>` : `
        <button class="btn accent big" id="add-stop">${icon('plus')} ${esc(t('addStop'))}</button>`}
      <div class="row gap">
        ${paused ? '' : `<button class="btn glass grow" id="pause">${icon('pause')} ${esc(t('pauseBtn'))}</button>`}
        <button class="btn glass grow" id="end">${icon('stop')} ${esc(t('endShift'))}</button>
      </div>
    </section>
    ${paused && lp.reason === 'alert' ? `<button class="btn accent big" id="alert-end">${icon('play')} ${esc(t('alertEndBtn'))}</button>` : ''}
    ${paused ? '' : `<button class="btn danger big" id="alert">${icon('siren')} ${esc(t('alertBtn'))}</button>
      <button class="btn soft big" id="pocket">${icon('moon')} ${esc(t('pocketBtn'))}</button>
      <p class="muted small center-text">${esc(t('keepOpen'))}</p>`}
    <div class="stats">
      ${showDist ? stat('route', t('statDist'), fmtDist(shift.distanceM), 'dist') : ''}
      ${stat('school', t('statStops'), shift.stops.length)}
      ${stat('signal', t('statGps'), '<span id="gps" class="gps wait">…</span>')}
    </div>
    ${geoCard()}
    <h2>${esc(t('stopsToday'))}</h2>
    <ul class="stops" id="stops-list"></ul>
    <label class="check small"><input type="checkbox" id="show-dist" ${showDist ? 'checked' : ''}> ${esc(t('showDistance'))}</label>`;
  } else {
    const off = localStorage.getItem(dayOffKey());
    const last = (() => { try { const x = JSON.parse(localStorage.getItem('last_' + key()) || 'null'); return x && x.date === today ? x : null; } catch (e) { return null; } })();
    const ts = b.todayStatus || {};
    const wd = weekday(today), weekend = wd === 0 || wd === 6;
    let info = '';
    if (last) info = `<div class="alert ok">${icon('check')} ${esc(t('todayWorked', { time: fmtDur(last.workedMs) }))}${last.auto ? ' ' + icon('alert') : ''}</div>`;
    else if (off || ts.status === 'dayoff') info = `<div class="alert muted">${esc(t('todayDayOff'))}</div>`;
    else if (ts.status === 'holiday') info = `<div class="alert muted">${esc(t('todayHoliday', { title: ts.reason }))}</div>`;
    else if (weekend) info = `<div class="alert muted">${esc(t('todayWeekend'))}</div>`;
    if (startReminderDue() && !last) info += `<div class="alert warn">${icon('clock')} ${esc(t('startReminder', { time: b.settings.startReminderTime }))}</div>`;
    body = `
    <section class="hello">
      <p class="muted">${esc(fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      <h1>${esc(t('hello', { name: u.firstName || u.name }))}</h1>
    </section>
    ${info}
    <section class="shift-card idle">
      <button class="start-orb" id="start">${icon('play')}<span>${esc(t('startShift'))}</span></button>
      ${!weekend && !last ? (off || ts.status === 'dayoff'
        ? `<button class="btn glass" id="dayoff-cancel">${esc(t('dayOffCancel'))}</button>`
        : `<button class="btn glass" id="dayoff">${icon('moon')} ${esc(t('dayOffBtn'))}</button>`) : ''}
    </section>
    ${last?.id ? `<button class="btn soft big" id="report">${icon('camera')} ${esc(t('reportBtn'))}</button>
      ${last.media ? `<p class="muted small center-text">${esc(t('reportDone', { p: last.media.photos, a: last.media.audio }))}</p>` : ''}` : ''}
    ${geoCard()}
    ${last?.stops?.length ? `<h2>${esc(t('stopsToday'))}</h2><ul class="stops" id="stops-list"></ul>` : ''}`;
  }
  rootEl.innerHTML = `${header()}
  <main class="screen with-nav"><div id="award-slot"></div>${body}</main>${bottomNav('home')}`;
  bindHeader(rerender);
  bindNav();
  awardMini($('#award-slot'));
  bindGeoCard();
  $('#start')?.addEventListener('click', startShift);
  $('#acc-help')?.addEventListener('click', showAccHelp);
  $('#report')?.addEventListener('click', openReport);
  $('#dayoff')?.addEventListener('click', askDayOff);
  $('#dayoff-cancel')?.addEventListener('click', cancelDayOff);
  $('#add-stop')?.addEventListener('click', openStop);
  $('#pocket')?.addEventListener('click', () => { requestWakeLock(); openPocket(pocketInfo); });
  $('#alert')?.addEventListener('click', () => pauseShift('alert'));
  $('#pause')?.addEventListener('click', askPause);
  $('#resume')?.addEventListener('click', resumeShift);
  $('#alert-end')?.addEventListener('click', resumeShift);
  $('#pause-note')?.addEventListener('input', e => { const p = shift?.pauses[shift.pauses.length - 1]; if (p && !p.to) { p.comment = e.target.value.slice(0, 300); saveShift(shift); } });
  $('#pause-note')?.addEventListener('change', () => queueShift());
  $('#end')?.addEventListener('click', askEnd);
  $('#show-dist')?.addEventListener('change', e => { localStorage.setItem('showDist', e.target.checked ? '1' : '0'); draw(); });
  if (shift) { tickTimer(); renderGps(lastFix); stopsList(shift.stops); }
  else {
    clearInterval(uiTimer);
    const last = (() => { try { return JSON.parse(localStorage.getItem('last_' + key()) || 'null'); } catch (e) { return null; } })();
    if (last && last.date === today && last.stops?.length) stopsList(last.stops);
  }
}

// ---------- школи ----------
function renderSchools() {
  rootEl.innerHTML = `${header()}<main class="screen with-nav wide-screen">
    <h1>${esc(t('schools'))}</h1>
    <div id="sch-box"></div></main>${bottomNav('schools')}`;
  bindHeader(rerender);
  bindNav();
  mountSchools($('#sch-box'), {
    city: '', canDelete: false, canImport: false,
    onStop: school => { if (!shift || isPaused()) return toast(t('startShiftFirst'), 'bad'); openStop(school); }
  });
}

// ---------- виправлення минулого дня ----------
function dayFixBtn(d, p) {
  const me = boot.user.email;
  if (d.date >= ymd() || d.date < addDays(ymd(), -31)) return '';
  if (p.flags.includes('manual') && p.by === me) return `<button class="btn ghost small" data-fix="${esc(d.date)}" data-cancel="1">${esc(t('dayFixCancel'))}</button>`;
  if (p.status === 'missed') return `<button class="btn soft small" data-fix="${esc(d.date)}">${icon('edit')} ${esc(t('dayFix'))}</button>`;
  return '';
}
function fixDay(date, cancel, done) {
  const send = async body => { try { await call('setDayStatus', { date, ...body }); toast(t('dayFixSaved')); done(); } catch (e) { toast(errText(e), 'bad'); } };
  if (cancel) return send({ status: '' });
  const proofs = [];
  const m = modal({
    title: `${t('dayFixTitle')}: ${fmtDate(date)}`,
    body: `<div class="field"><label class="check"><input type="radio" name="df" value="worked" checked> ${esc(t('dayFixWorked'))}</label>
      <label class="check"><input type="radio" name="df" value="dayoff"> ${esc(t('dayFixOff'))}</label></div>
      <div class="field"><label for="df-note">${esc(t('dayFixNote'))}</label><textarea id="df-note" rows="3" maxlength="300" placeholder="${esc(t('dayFixNotePh'))}"></textarea></div>
      <div class="field" id="df-proof"><label>${esc(t('dayFixProof'))}</label>
        <p class="small muted">${esc(t('dayFixProofHint'))}</p>
        <div class="thumbs" id="df-list"></div>
        <label class="btn soft"><input type="file" accept="image/*,video/*" multiple id="df-file" hidden>${icon('image')} ${esc(t('dayFixProofAdd'))}</label></div>`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: () => {
      const note = $('#df-note', m.el).value.trim();
      if (!note) { toast(t('err_note'), 'bad'); return false; }
      const status = $('[name="df"]:checked', m.el).value;
      if (status === 'worked' && !proofs.length) { toast(t('err_proof'), 'bad'); return false; }
      (async () => {
        const list = [];
        for (const f of proofs) list.push({ id: f.id, kind: f.kind, name: f.name, mime: f.mime, data: await blobToBase64(f.blob) });
        send({ status, note, proofs: list });
      })();
    } }]
  });
  const toggleProof = () => { $('#df-proof', m.el).hidden = $('[name="df"]:checked', m.el).value !== 'worked'; };
  $$('[name="df"]', m.el).forEach(r => r.addEventListener('change', toggleProof));
  const paintProofs = () => { $('#df-list', m.el).innerHTML = proofs.map(f => `<span class="chip">${icon(f.kind === 'video' ? 'play' : 'image')} ${esc(f.name)}</span>`).join(' '); };
  $('#df-file', m.el).addEventListener('change', async e => {
    for (const f of Array.from(e.target.files || [])) {
      const video = f.type.startsWith('video/');
      const blob = video ? f : await compressImage(f);
      if (blob.size > 25 * 1024 * 1024) { toast(t('dayFixProofBig'), 'bad'); continue; }
      if (proofs.length < 6) proofs.push({ id: uuid(), kind: video ? 'video' : 'photo', name: f.name || (video ? 'video' : 'photo'), mime: blob.type || f.type, blob });
    }
    e.target.value = ''; paintProofs();
  });
}

// ---------- історія ----------
async function renderHistory() {
  rootEl.innerHTML = `${header()}<main class="screen with-nav">
    <h1>${esc(t('myDays'))}</h1>
    <div id="hist"><div class="spinner"></div></div></main>${bottomNav('history')}`;
  bindHeader(rerender);
  bindNav();
  const box = $('#hist'), range = { from: addDays(ymd(), -30), to: ymd() };
  const paint = r => {
    box.innerHTML = `<button class="btn soft small" id="hist-xl">${icon('download')} ${esc(t('exportXlsx'))}</button><ul class="day-list">${r.days.map(d => {
      const p = d.people[0];
      return `<li class="day-card"><div class="day-date">${esc(fmtDate(d.date))}${d.holiday ? ` <span class="muted small">· ${esc(d.holiday)}</span>` : ''}</div>
        <div class="row wrap gap">${statusChip(p.status)}${flagChips(p.flags)}</div>
        ${p.note ? `<p class="small muted pre">${esc(t('dayFixNoteShow', { note: p.note }))}</p>` : ''}
        ${dayFixBtn(d, p)}
        ${p.workedMs ? `<div class="muted small metrics">${icon('clock')} ${fmtDur(p.workedMs)} ${icon('school')} ${p.stops} ${icon('route')} ${fmtDist(p.distanceM)}</div>` : ''}</li>`;
    }).join('')}</ul>`;
    $('#hist-xl').addEventListener('click', () => downloadXlsx('Мої дні', [['Дата', 'Статус', 'Годин', 'Зупинок', 'Відстань, км', 'Пояснення'],
      ...r.days.map(d => { const p = d.people[0]; return [d.date, p.status, +(p.workedMs / 3600000).toFixed(2), p.stops, +((p.distanceM || 0) / 1000).toFixed(2), p.note || '']; })], 'Мої дні'));
    $$('[data-fix]', box).forEach(b => b.addEventListener('click', () => fixDay(b.dataset.fix, b.dataset.cancel === '1', () => renderHistory())));
  };
  const old = peek('feed', range);
  if (old) paint(old);
  try {
    const r = await call('feed', range);
    if (box.isConnected) paint(r);
  } catch (e) { if (!old) box.innerHTML = `<div class="alert bad">${esc(errText(e))}</div>`; }
}

function renderAwards() {
  rootEl.innerHTML = `${header()}<main class="screen with-nav"><h1>${esc(t('awards'))}</h1><div id="aw-box"></div></main>${bottomNav('awards')}`;
  bindHeader(rerender);
  bindNav();
  awardsPage($('#aw-box'));
}

// ---------- вхідна точка ----------
let unsub = null;
function draw() {
  if (!pocketInfo()) closePocket();
  const h = location.hash;
  if (h === '#/stop' && shift && stopDraft && !stopDraft.final) return renderStopForm();
  if (h === '#/report' && !shift && stopDraft?.final) return renderStopForm();
  if (h === '#/history') return renderHistory();
  if (h === '#/schools') return renderSchools();
  if (h === '#/awards') return renderAwards();
  if (h === '#/stop' || h === '#/report') location.hash = '#/';
  renderHome();
}

export function render(el, b) {
  rootEl = el; boot = b;
  if (!shift) shift = loadShift();
  // зміна з іншого пристрою / після очищення сховища
  if (!shift && b.openShift && !b.offline && JSON.parse(localStorage.getItem('last_' + key()) || 'null')?.id !== b.openShift.id) {
    shift = { ...b.openShift, date: ymd(new Date(b.openShift.startedAt)), endedAt: null, lastPos: null, lastAliveAt: new Date().toISOString(), trackSeq: Math.floor(Date.now() / 1000), buf: [], stops: [], currentStopId: null, reminded: false };
    saveShift(shift);
  }
  if (shift && b.autoClosedIds?.includes(shift.id)) { endShift(true, shift.lastPointAt || new Date().toISOString()); modal({ title: t('shift'), body: `<p>${esc(t('shiftAutoClosed'))}</p>`, actions: [{ label: t('close') }] }); return; }
  if (shift && !shift.endedAt) {
    checkGap();
    if (!isPaused()) startWatch();
    if (!heartbeat) heartbeat = setInterval(onHeartbeat, HEARTBEAT_MS);
  }
  if (!unsub) unsub = onQueueChange(() => { const s = shift?.stops || []; if ($('#stops-list')) stopsList(s.length ? s : (JSON.parse(localStorage.getItem('last_' + key()) || 'null')?.stops || [])); });
  if (!shift && startReminderDue() && !sessionStorage.getItem('startReminded')) {
    sessionStorage.setItem('startReminded', '1');
    notify(t('startReminder', { time: b.settings.startReminderTime }));
  }
  draw();
}
