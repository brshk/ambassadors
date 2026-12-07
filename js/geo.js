// Геодані: стан дозволу, кнопка «Дозволити», карта з реальним місцезнаходженням телефона.
import { t } from './i18n.js';
import { call } from './api.js';
import { icon } from './icons.js';
import { $, esc, modal, toast } from './util.js';
import { loadLeaflet } from './map.js';

let last = null;          // остання реальна точка з датчика
let map = null, marker = null, circle = null;
export const lastFix = () => last;

/** 'granted' | 'denied' | 'prompt' | 'unsupported' */
export async function permissionState() {
  if (!('geolocation' in navigator)) return 'unsupported';
  try {
    if (navigator.permissions?.query) {
      const s = await navigator.permissions.query({ name: 'geolocation' });
      if (s.state !== 'prompt') { localStorage.setItem('geo', s.state); return s.state; }
    }
  } catch (e) { /* старі iOS не вміють */ }
  return localStorage.getItem('geo') || 'prompt';
}

export function setFix(coords) {
  last = { lat: coords.latitude, lng: coords.longitude, acc: Math.round(coords.accuracy), t: Date.now() };
  localStorage.setItem('geo', 'granted');
  drawFix();
  return last;
}

export function getPosition(timeout = 15000) {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) return rej(Object.assign(new Error('unsupported'), { code: 'unsupported' }));
    navigator.geolocation.getCurrentPosition(p => { setFix(p.coords); res(p); }, e => { if (e.code === 1) localStorage.setItem('geo', 'denied'); rej(e); },
      { enableHighAccuracy: true, timeout, maximumAge: 15000 });
  });
}

function report(type, extra = {}) {
  const day = type + '_' + new Date().toDateString();
  if (localStorage.getItem('rep_geo') === day) return;
  localStorage.setItem('rep_geo', day);
  call('clientEvent', { type, ...extra }).catch(() => localStorage.removeItem('rep_geo'));
}

/** Запит дозволу з кнопки: телефон показує своє системне вікно. */
export async function askPermission() {
  try {
    await getPosition(20000);
    report('gpsGranted', { accuracy: last.acc });   // координати поза зміною не пишемо (так обіцяє згода)
    toast(t('geoGrantedToast'));
    return true;
  } catch (e) {
    if (e.code === 1) { report('gpsDenied'); showHelp(); }
    else toast(t(e.code === 'unsupported' ? 'gpsUnsupported' : 'geoTimeout'), 'bad');
    return false;
  }
}

/** Браузер не дозволяє відкрити системні налаштування з сайту, тому показуємо шлях по кроках. */
export function showHelp(onRetry) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const steps = t(ios ? 'geoHelpIos' : 'geoHelpAndroid').split('|');
  modal({
    title: t('geoHelpTitle'),
    body: `<p class="muted">${esc(t('geoHelpIntro'))}</p><ol class="steps">${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>`,
    actions: [{ label: t('close') }, { label: t('geoRetry'), kind: 'primary', onClick: () => { askPermission().then(() => onRetry?.()); } }]
  });
}

export function geoCard() {
  return `<section class="card geo" id="geo-card">
    <div class="row between"><h3>${icon('pin')} ${esc(t('geoTitle'))}</h3><span class="chip" id="geo-state">…</span></div>
    <p class="muted small" id="geo-text"></p>
    <div class="map mini" id="geo-map" hidden></div>
    <button class="btn primary wide" id="geo-allow" hidden>${icon('shield')} ${esc(t('geoAllow'))}</button>
    <div class="row gap" id="geo-tools" hidden>
      <button class="btn soft grow" id="geo-refresh">${icon('locate')} ${esc(t('geoRefresh'))}</button>
      <button class="btn soft" id="geo-help">${icon('settings')} ${esc(t('geoPerms'))}</button>
    </div>
  </section>`;
}

export async function bindGeoCard() {
  const card = $('#geo-card'); if (!card) return;
  map = null; marker = null; circle = null;
  const refresh = async () => {
    const state = await permissionState();
    if (!card.isConnected) return;
    const chip = $('#geo-state', card);
    chip.className = 'chip geo-' + state;
    chip.textContent = t('geo_' + state);
    $('#geo-allow', card).hidden = state === 'granted' || state === 'unsupported';
    $('#geo-tools', card).hidden = state !== 'granted';
    $('#geo-text', card).textContent = t('geoText_' + state);
    if (state === 'granted') {
      if (!last || Date.now() - last.t > 60000) getPosition().catch(() => {});
      drawFix();
    }
  };
  $('#geo-allow', card).addEventListener('click', async () => { await askPermission(); refresh(); });
  $('#geo-help', card).addEventListener('click', () => showHelp(refresh));
  $('#geo-refresh', card).addEventListener('click', async () => {
    try { await getPosition(); if (map) map.setView([last.lat, last.lng], 16); } catch (e) { toast(t('geoTimeout'), 'bad'); }
  });
  refresh();
}

async function drawFix() {
  const el = $('#geo-map'); if (!el || !last) return;
  const text = $('#geo-text');
  if (text) text.textContent = `${last.lat.toFixed(5)}, ${last.lng.toFixed(5)} · ±${last.acc} ${t('m')}`;
  el.hidden = false;
  let L;
  try { L = await loadLeaflet(); } catch (e) { el.hidden = true; return; }
  if (!el.isConnected) return;
  const ll = [last.lat, last.lng];
  if (!map || map.getContainer() !== el) {
    map = L.map(el, { zoomControl: false, attributionControl: true }).setView(ll, 16);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    circle = L.circle(ll, { radius: last.acc, color: '#3a5bff', weight: 1, fillOpacity: .12 }).addTo(map);
    marker = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#3a5bff', fillOpacity: 1 }).addTo(map);
    setTimeout(() => map?.invalidateSize(), 100);
  } else {
    marker.setLatLng(ll); circle.setLatLng(ll).setRadius(last.acc); map.panTo(ll);
  }
}
