// Офлайн-черга запитів у IndexedDB. Усе, що амбасадор робить на зміні,
// спершу лягає сюди, а потім вивантажується на сервер у порядку створення.
import { call } from './api.js';
import { blobToBase64 } from './util.js';

const DB_NAME = 'ambassadors', VER = 1;
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('queue')) d.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      if (!d.objectStoreNames.contains('failed')) d.createObjectStore('failed', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const x = d.transaction(store, mode); const s = x.objectStore(store);
    let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
    x.oncomplete = () => res(out); x.onerror = () => rej(x.error); x.onabort = () => rej(x.error);
  }));
}
const getAll = (store) => tx(store, 'readonly', s => s.getAll());

let inflightId = null;
const listeners = new Set();
export function onQueueChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
async function emit() { const st = await stats(); listeners.forEach(f => { try { f(st); } catch (e) { /* */ } }); }

/**
 * Додати в чергу. item: {action, payload, ref?, coalesce?, blob?}
 * coalesce — ключ: неприйнятий ще запит з тим самим ключем замінюється новим (напр. стан зміни).
 */
export async function enqueue(item) {
  item = { ...item, createdAt: Date.now(), tries: 0 };
  if (item.coalesce) {
    const all = await getAll('queue');
    const ex = all.find(x => x.coalesce === item.coalesce && x.id !== inflightId);
    if (ex) { ex.payload = item.payload; await tx('queue', 'readwrite', s => s.put(ex)); emit(); kick(); return; }
  }
  await tx('queue', 'readwrite', s => s.add(item));
  emit(); kick();
}

export async function stats() {
  const [q, f] = await Promise.all([getAll('queue'), getAll('failed')]);
  const refs = new Set(q.map(x => x.ref).filter(Boolean));
  return { pending: q.length, failed: f.length, pendingRefs: refs };
}

let running = false, timer = null;
let onShiftResult = null;
export function setShiftResultHandler(fn) { onShiftResult = fn; }

export function kick(delay = 50) { clearTimeout(timer); timer = setTimeout(run, delay); }

async function run() {
  if (running) return;
  if (!navigator.onLine) return;
  running = true;
  try {
    while (true) {
      const all = await getAll('queue');
      if (!all.length) break;
      const item = all.sort((a, b) => a.id - b.id)[0];
      inflightId = item.id;
      let payload = item.payload;
      if (item.blob) payload = { ...payload, data: await blobToBase64(item.blob) };
      try {
        const res = await call(item.action, payload);
        await tx('queue', 'readwrite', s => s.delete(item.id));
        if (item.action === 'syncShift' && onShiftResult) onShiftResult(res);
        emit();
      } catch (e) {
        const upload = item.action === 'uploadFile';
        if (e.network || e.code === 'retry' || e.code === 'server_error' || e.code === 'auth') {
          item.tries++;
          // файл, який сервер не може прийняти, не повинен назавжди тримати за собою дані зміни
          if (upload && (e.code === 'retry' || e.code === 'server_error')) item.hard = (item.hard || 0) + 1;
          if (upload && item.hard >= (e.code === 'server_error' ? 5 : 20)) { await park(item, e.code); emit(); continue; }
          await tx('queue', 'readwrite', s => s.put(item)); break;
        }
        // постійна помилка: відкладаємо, щоб не блокувати чергу
        item.tries++; item.error = e.code || String(e);
        if (item.tries >= 3) await park(item, item.error);
        else await tx('queue', 'readwrite', s => s.put(item));
        emit();
        if (item.tries < 3) break;
      }
    }
  } finally {
    inflightId = null; running = false;
  }
}

/** Відкладає запит, який сервер не приймає. Фото й аудіо лишаються на телефоні разом із файлом. */
async function park(item, error) {
  // спершу копія в «відкладені», потім видалення з черги: файл не губиться, навіть якщо застосунок закриють
  await tx('failed', 'readwrite', s => s.put({ ...item, error }));
  await tx('queue', 'readwrite', s => s.delete(item.id));
}

const canRetry = x => x.action === 'uploadFile' && !!x.blob;

export async function failedInfo() {
  const f = await getAll('failed');
  return { retryable: f.filter(canRetry).length, total: f.length, codes: [...new Set(f.map(x => x.error).filter(Boolean))].join(', ') };
}

/** Повертає відкладені фото й аудіо в кінець черги. */
export async function retryFailed() {
  const f = (await getAll('failed')).filter(canRetry);
  for (const { id, error, ...item } of f) {
    await tx('queue', 'readwrite', s => s.add({ ...item, tries: 0, hard: 0 }));
    await tx('failed', 'readwrite', s => s.delete(id));
  }
  if (f.length) { emit(); kick(); }
  return f.length;
}

export async function clearAll() {
  await tx('queue', 'readwrite', s => s.clear());
  await tx('failed', 'readwrite', s => s.clear());
  emit();
}

window.addEventListener('online', () => kick());
setInterval(() => kick(), 30000);
// кожен запуск застосунку дає відкладеним файлам ще одну спробу (напр. після виправлення на сервері)
retryFailed().catch(() => {});
