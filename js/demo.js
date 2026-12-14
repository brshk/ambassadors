// Демо-дані: кілька користувачів і два тижні змін у Кривому Розі.
import { demoEnv } from './api.js';
import { ymd, addDays, weekday, uuid } from './util.js';

export const DEMO_USERS = {
  amb: { email: 'olena.koval@company.ua', name: 'Коваль Олена Іванівна', hd: 'company.ua' },
  amb2: { email: 'dmytro.sydorenko@gmail.com', name: 'Dmytro Sydorenko', hd: '' },
  newbie: { email: 'new.ambassador@gmail.com', name: 'Iryna M.', hd: '' },
  director: { email: 'director.kr@company.ua', name: 'Мельник Андрій Олегович', hd: 'company.ua' },
  marketer: { email: 'marketing@company.ua', name: 'Бондар Ірина Петрівна', hd: 'company.ua' },
  admin: { email: 'admin@company.ua', name: 'Адміністратор Демо', hd: 'company.ua' }
};

function put(t, obj) {
  const s = demoEnv().store; const cols = window.AppCore.TABLES[t].cols; const o = {};
  cols.forEach(c => { const v = obj[c]; o[c] = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? '1' : '') : String(v); });
  s.upsert(t, o);
}

function ensureUser(u, extra) {
  const ex = demoEnv().store.all('users').find(x => x.email === u.email);
  if (ex && ex.phone && ex.city) return;
  const [lastName, firstName, middleName] = (extra.fullName || u.name).split(' ');
  put('users', {
    email: u.email, fullName: extra.fullName ?? u.name, googleName: u.name, city: extra.city || '', lastName, firstName, middleName, phone: extra.phone, role: extra.role, cities: extra.cities || [],
    active: true, corporate: !!u.hd, consentAt: extra.role === 'ambassador' ? new Date().toISOString() : '', lang: '',
    createdAt: addDays(ymd(), -40) + 'T06:00:00.000Z', createdBy: 'demo', lastLoginAt: ''
  });
}

const CENTER = { lat: 47.9105, lng: 33.3918 };
const SCHOOLS = ['Школа №8', 'Ліцей №15', 'Гімназія №44', 'Школа №91', 'Ліцей «Мрія»', 'Школа №23', 'Гімназія №2'];

function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function makeDay(email, date, opts, r) {
  const shiftId = uuid();
  const start = new Date(`${date}T${opts.start || '09:05'}:00+02:00`).getTime();
  const durMin = opts.durMin || 230;
  const end = start + durMin * 60000;
  let lat = CENTER.lat + (r() - 0.5) * 0.06, lng = CENTER.lng + (r() - 0.5) * 0.08;
  const pts = [];
  let dist = 0, heading = r() * Math.PI * 2;
  for (let t = start; t < end; t += 60000) {
    if (opts.pause && t > start + opts.pause.at * 60000 && t < start + (opts.pause.at + opts.pause.min) * 60000) continue;
    heading += (r() - 0.5) * 0.8;
    const step = 12 + r() * 22;
    const dLat = Math.cos(heading) * step / 111000, dLng = Math.sin(heading) * step / 74000;
    lat += dLat; lng += dLng; dist += step;
    pts.push([t, +lat.toFixed(5), +lng.toFixed(5), Math.round(5 + r() * 15)]);
  }
  const pauses = opts.pause ? [{ from: new Date(start + opts.pause.at * 60000).toISOString(), to: new Date(start + (opts.pause.at + opts.pause.min) * 60000).toISOString(), reason: opts.pause.reason, comment: opts.pause.comment || '' }] : [];
  put('shifts', {
    id: shiftId, email, city: 'Кривий Ріг', date, startedAt: new Date(start).toISOString(), endedAt: new Date(end).toISOString(), pauses,
    distanceM: Math.round(dist), autoClosed: !!opts.auto, trackingGaps: opts.gap ? 1 : 0, lastPointAt: new Date(end).toISOString(), reminded: '', updatedAt: new Date(end).toISOString()
  });
  for (let i = 0; i * 120 < pts.length; i++) put('track', { key: shiftId + '#' + (i + 1), shiftId, seq: i + 1, points: pts.slice(i * 120, (i + 1) * 120) });
  const nStops = opts.stops ?? 2;
  for (let s = 0; s < nStops; s++) {
    const idx = Math.floor(pts.length * (s + 1) / (nStops + 1));
    const p = pts[idx] || pts[pts.length - 1];
    put('stops', {
      id: uuid(), shiftId, email, city: 'Кривий Ріг', date, name: SCHOOLS[Math.floor(r() * SCHOOLS.length)],
      arrivedAt: new Date(p[0]).toISOString(), leftAt: new Date(p[0] + (35 + r() * 25) * 60000).toISOString(), lat: p[1], lng: p[2], updatedAt: new Date().toISOString()
    });
  }
}

export function seedDemo() {
  if (!demoEnv().store.all('settings').some(s => s.key === 'corporateDomains')) put('settings', { key: 'corporateDomains', value: 'company.ua' });
  ensureUser(DEMO_USERS.admin, { role: 'superadmin', fullName: 'Демо Адміністратор Тестович', city: 'Кривий Ріг', phone: '+380670000001' });
  ensureUser(DEMO_USERS.director, { role: 'director', cities: ['Кривий Ріг'], city: 'Кривий Ріг', phone: '+380670000002' });
  ensureUser(DEMO_USERS.marketer, { role: 'marketer', cities: ['Кривий Ріг'], city: 'Кривий Ріг', phone: '+380670000005' });
  ensureUser(DEMO_USERS.amb, { role: 'ambassador', city: 'Кривий Ріг', phone: '+380670000003' });
  ensureUser(DEMO_USERS.amb2, { role: 'ambassador', city: 'Кривий Ріг', fullName: 'Сидоренко Дмитро Васильович', phone: '+380670000004' });
  if (demoEnv().store.all('shifts').length) return;
  const today = ymd();
  const r = rnd(42);
  for (let i = 14; i >= 1; i--) {
    const d = addDays(today, -i), wd = weekday(d);
    if (wd === 0 || wd === 6) continue;
    // Олена
    if (i === 3) put('daysOff', { key: DEMO_USERS.amb.email + '|' + d, email: DEMO_USERS.amb.email, date: d, reason: 'Лікар', at: new Date().toISOString() });
    else makeDay(DEMO_USERS.amb.email, d, { stops: 1 + Math.floor(r() * 3), pause: i === 2 ? { at: 70, min: 40, reason: 'alert' } : null }, r);
    // Дмитро
    if (i === 5) continue; // не вийшов
    makeDay(DEMO_USERS.amb2.email, d, { start: '09:20', stops: 1 + Math.floor(r() * 2), auto: i === 6, durMin: i === 6 ? 420 : 210, gap: i === 4,
      pause: i === 8 ? { at: 50, min: 25, reason: 'tech', comment: 'Сів телефон' } : null }, r);
  }
  put('holidays', { id: uuid(), from: addDays(today, 20), to: addDays(today, 37), title: 'Зимові канікули', cities: [], createdBy: DEMO_USERS.admin.email });
}
