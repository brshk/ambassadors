// Виклики бекенду. Якщо API_URL не задано — демо-режим: те саме серверне ядро
// виконується в браузері, дані в localStorage.
import { deviceLabel, uuid, ymd, hm } from './util.js';

const CFG = window.APP_CONFIG || {};
export const DEMO = !CFG.API_URL;

let token = localStorage.getItem('token') || '';
export function getToken() { return token; }
export function setToken(v) { token = v || ''; if (v) localStorage.setItem('token', v); else localStorage.removeItem('token'); }

let onAuthLost = null;
export function setAuthLostHandler(fn) { onAuthLost = fn; }

function mkErr(code, message, network = false) { const e = new Error(message || code); e.code = code; e.network = network; return e; }

export async function call(action, payload = {}) {
  const req = { action, token, payload, device: deviceLabel() };
  let res;
  if (DEMO) {
    if (!navigator.onLine) throw mkErr('network', 'offline', true);
    await new Promise(r => setTimeout(r, 120));
    res = window.AppCore.handleRequest(JSON.parse(JSON.stringify(req)), demoEnv());
  } else {
    let r;
    // слабкий інтернет: не чекаємо вічно, інакше зависає і запуск, і черга відправки
    const abort = new AbortController();
    const limit = setTimeout(() => abort.abort(), action === 'uploadFile' ? 180000 : 45000);
    try {
      try {
        r = await fetch(CFG.API_URL, { method: 'POST', body: JSON.stringify(req), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: abort.signal });
      } catch (e) { throw mkErr('network', e.message, true); }
      if (!r.ok) throw mkErr('network', 'HTTP ' + r.status, true);
      try { res = await r.json(); } catch (e) { throw mkErr('network', 'bad json', true); }
    } finally { clearTimeout(limit); }
  }
  if (!res.ok) {
    if ((res.error === 'auth' || res.error === 'inactive') && action !== 'login' && action !== 'loginCode' && onAuthLost) onAuthLost(res.error);
    throw mkErr(res.error, res.message);
  }
  return res.data;
}

// ---------------- демо-середовище ----------------
const LS = 'ambdemo_';
const memFiles = new Map();
let demoEnvObj = null;
export function demoEnv() {
  if (demoEnvObj) return demoEnvObj;
  const tables = () => window.AppCore.TABLES;
  const read = t => { try { return JSON.parse(localStorage.getItem(LS + t) || '[]'); } catch (e) { return []; } };
  const write = (t, arr) => localStorage.setItem(LS + t, JSON.stringify(arr));
  const store = {
    all: t => read(t),
    upsert(t, obj) {
      const key = tables()[t].key, arr = read(t);
      const i = key ? arr.findIndex(r => r[key] === obj[key]) : -1;
      if (i >= 0) arr[i] = obj; else arr.push(obj);
      write(t, arr);
    },
    append(t, obj) { const arr = read(t); arr.push(obj); write(t, arr); },
    remove(t, k) { const key = tables()[t].key; write(t, read(t).filter(r => r[key] !== k)); }
  };
  demoEnvObj = {
    demo: true,
    store,
    now: () => new Date(),
    ymd: d => ymd(d),
    hm: d => hm(d),
    uuid,
    superadmins: ['admin@company.ua'],
    sendMail() {},
    spreadsheetUrl: '',
    verifyIdToken(idToken) {
      try { const x = JSON.parse(String(idToken).replace(/^demo:/, '')); return { email: x.email, name: x.name || '', hd: x.hd || '' }; } catch (e) { return null; }
    },
    saveFile(f) {
      const id = 'f_' + uuid();
      memFiles.set(id, f.base64);
      try { localStorage.setItem(LS + 'file_' + id, f.base64); } catch (e) { /* немає місця — лишаємо в пам'яті */ }
      return id;
    },
    readFile(id) { return memFiles.get(id) || localStorage.getItem(LS + 'file_' + id) || ''; }
  };
  return demoEnvObj;
}

export function demoReset() {
  Object.keys(localStorage).filter(k => k.startsWith(LS)).forEach(k => localStorage.removeItem(k));
}
