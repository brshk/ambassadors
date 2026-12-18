/*
 * Серверне ядро застосунку амбасадорів.
 * Один і той самий код працює:
 *   - у Google Apps Script (бекенд на Google Таблиці + Google Диск), файл backend/Code.gs;
 *   - у браузері в демо-режимі (дані в localStorage).
 * Сховище, перевірку Google-токена, файли й час дає адаптер `env`.
 * Без ES-модулів: файл має виконуватися і в Apps Script.
 */
var AppCore = (function () {
  'use strict';

  var TABLES = {
    users:     { sheet: 'Користувачі',      key: 'email', cols: ['email', 'fullName', 'googleName', 'city', 'role', 'cities', 'active', 'corporate', 'consentAt', 'lang', 'createdAt', 'createdBy', 'lastLoginAt', 'lastName', 'firstName', 'middleName', 'phone', 'requestedRole', 'cityRequest', 'archivedAt', 'avatar', 'gender'] },
    logins:    { sheet: 'Входи',            key: null,    cols: ['at', 'event', 'email', 'googleName', 'fullName', 'city', 'role', 'corporate', 'hd', 'device'] },
    sessions:  { sheet: 'Сесії',            key: 'token', cols: ['token', 'email', 'createdAt', 'lastSeenAt', 'device', 'revoked'] },
    shifts:    { sheet: 'Зміни',            key: 'id',    cols: ['id', 'email', 'city', 'date', 'startedAt', 'endedAt', 'pauses', 'distanceM', 'autoClosed', 'trackingGaps', 'lastPointAt', 'reminded', 'updatedAt'] },
    track:     { sheet: 'Трек',             key: 'key',   cols: ['key', 'shiftId', 'seq', 'points'] },
    stops:     { sheet: 'Зупинки',          key: 'id',    cols: ['id', 'shiftId', 'email', 'city', 'date', 'name', 'arrivedAt', 'leftAt', 'lat', 'lng', 'updatedAt', 'photos', 'audio', 'comment', 'classes', 'schoolId'] },
    schools:   { sheet: 'Школи',           key: 'id',    cols: ['id', 'city', 'name', 'district', 'address', 'grades', 'classCount', 'format', 'shifts', 'ways', 'cooperate', 'refusal', 'contacts', 'vacations', 'note', 'active', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'],
      titles: ['ID', 'Місто', 'Школа', 'Район', 'Адреса', 'Класи (від–до)', 'Кількість класів', 'Формат навчання', 'Зміни', 'Як співпрацюємо', 'Співпрацюємо', 'Причина відмови', 'Контакти', 'Канікули', 'Примітка', 'Активна', 'Створив', 'Створено', 'Змінив', 'Змінено'] },
    archive:   { sheet: 'Архів візитів',   key: 'id',    cols: ['id', 'city', 'date', 'rawDate', 'time', 'schoolId', 'schoolName', 'event', 'result', 'link', 'classes', 'ambassador', 'importedAt'],
      titles: ['ID', 'Місто', 'Дата', 'Дата (як було)', 'Час', 'ID школи', 'Школа', 'Захід', 'Результат візиту', 'Посилання', 'Класів', 'Амбасадор', 'Імпортовано'] },
    files:     { sheet: 'Файли',            key: 'id',    cols: ['id', 'stopId', 'kind', 'name', 'mime', 'size', 'driveId', 'createdAt', 'shiftId'] },
    kudos:     { sheet: 'Підтримка',        key: 'id',    cols: ['id', 'from', 'to', 'sticker', 'date', 'at'] },
    daysOff:   { sheet: 'Вихідні',          key: 'key',   cols: ['key', 'email', 'date', 'reason', 'at'] },
    holidays:  { sheet: 'Неробочі періоди', key: 'id',    cols: ['id', 'from', 'to', 'title', 'cities', 'createdBy'] },
    overrides: { sheet: 'Ручні статуси',    key: 'key',   cols: ['key', 'email', 'date', 'status', 'by', 'at', 'note'] },
    settings:  { sheet: 'Налаштування',     key: 'key',   cols: ['key', 'value'] },
    codes:     { sheet: 'Коди входу',       key: 'email', cols: ['email', 'hash', 'expiresAt', 'attempts', 'sentAt', 'windowStart', 'sent'] },
    // Накопичувальні аркуші для людей: кожна дія окремим рядком і підсумок дня по кожній людині.
    events:    { sheet: 'Журнал подій',     key: null,    cols: ['date', 'time', 'event', 'fullName', 'email', 'city', 'role', 'details', 'lat', 'lng', 'map', 'device'],
      titles: ['Дата', 'Час', 'Подія', 'ПІБ', 'Пошта', 'Місто', 'Роль', 'Подробиці', 'Широта', 'Довгота', 'На карті', 'Пристрій'] },
    report:    { sheet: 'Звіт по днях',     key: 'key',   cols: ['key', 'date', 'city', 'fullName', 'email', 'phone', 'status', 'start', 'end', 'workedHours', 'pauseMin', 'distanceKm', 'stops', 'places', 'photos', 'audio', 'gaps', 'autoClosed', 'updatedAt'],
      titles: ['Ключ', 'Дата', 'Місто', 'ПІБ', 'Пошта', 'Телефон', 'Статус', 'Початок', 'Кінець', 'Годин роботи', 'Пауза, хв', 'Відстань, км', 'Зупинок', 'Де був', 'Фото', 'Аудіо', 'Перерв GPS', 'Автозавершення', 'Оновлено'] }
  };

  // 12 міст проєкту; адміністратор може змінити список у налаштуваннях.
  var DEFAULT_SETTINGS = {
    cities: JSON.stringify(['Кривий Ріг', 'Кам’янське', 'Івано-Франківськ', 'Тернопіль', 'Кременчук', 'Кропивницький', 'Біла Церква', 'Суми', 'Олександрія', 'Ірпінь', 'Бровари', 'Мукачево']),
    remindAfterHours: '5',
    startReminderTime: '10:00',
    autoCloseTime: '20:00',
    corporateDomains: 'itstep.org',
    emailReminders: '0'
  };

  var ROLES = ['ambassador', 'marketer', 'director', 'admin', 'superadmin'];
  var DAY_STATUSES = ['worked', 'dayoff', 'holiday', 'missed'];
  var PAUSE_REASONS = ['alert', 'personal', 'tech', 'other'];

  // ---------- helpers ----------
  function AppError(code, message) { var e = new Error(message || code); e.code = code; return e; }
  function truthy(v) { return v === true || v === '1' || v === 'true' || v === 'TRUE'; }
  function J(v, d) { if (v === null || v === undefined || v === '') return d; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (e) { return d; } }
  function str(v) { if (v === null || v === undefined) return ''; if (typeof v === 'boolean') return v ? '1' : ''; if (typeof v === 'object') return JSON.stringify(v); return String(v); }
  function clean(s, max) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function isHm(s) { return /^\d{2}:\d{2}$/.test(String(s || '')); }
  function addDays(ymd, n) { var d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function weekday(ymd) { return new Date(ymd + 'T12:00:00Z').getUTCDay(); }
  function isWeekend(ymd) { var w = weekday(ymd); return w === 0 || w === 6; }
  function ms(iso) { var t = Date.parse(iso); return isNaN(t) ? 0 : t; }
  function validIso(s) { return s && !isNaN(Date.parse(s)) ? new Date(Date.parse(s)).toISOString() : ''; }

  // ---------- context: кеш таблиць у межах одного запиту ----------
  function Ctx(env) { this.env = env; this.store = env.store; this._all = {}; this._map = {}; }
  Ctx.prototype.all = function (t) { if (!this._all[t]) this._all[t] = this.store.all(t); return this._all[t]; };
  Ctx.prototype.map = function (t) {
    if (!this._map[t]) { var k = TABLES[t].key, m = {}; this.all(t).forEach(function (r) { m[r[k]] = r; }); this._map[t] = m; }
    return this._map[t];
  };
  Ctx.prototype.get = function (t, key) { return this.map(t)[key] || null; };
  Ctx.prototype.norm = function (t, obj) { var o = {}; TABLES[t].cols.forEach(function (c) { o[c] = str(obj[c]); }); return o; };
  Ctx.prototype.put = function (t, obj) {
    var o = this.norm(t, obj); this.store.upsert(t, o);
    var k = TABLES[t].key, ex = this._map[t] && this._map[t][o[k]];
    if (ex) { for (var c in o) ex[c] = o[c]; }
    else { delete this._all[t]; delete this._map[t]; }
    return o;
  };
  Ctx.prototype.add = function (t, obj) { this.store.append(t, this.norm(t, obj)); delete this._all[t]; delete this._map[t]; };
  Ctx.prototype.del = function (t, key) { this.store.remove(t, key); delete this._all[t]; delete this._map[t]; };
  Ctx.prototype.where = function (t, col, values) {
    if (this.store.where) return this.store.where(t, col, values);
    var set = {}; values.forEach(function (v) { set[v] = 1; });
    return this.all(t).filter(function (r) { return set[r[col]]; });
  };
  Ctx.prototype.nowIso = function () { return this.env.now().toISOString(); };
  Ctx.prototype.today = function () { return this.env.ymd(this.env.now()); };
  Ctx.prototype.nowHm = function () { return this.env.hm(this.env.now()); };

  function settings(ctx) {
    if (ctx._settings) return ctx._settings;
    var s = {}; for (var k in DEFAULT_SETTINGS) s[k] = DEFAULT_SETTINGS[k];
    ctx.all('settings').forEach(function (r) { if (r.key) s[r.key] = r.value; });
    ctx._settings = s; return s;
  }
  function cityList(ctx) { return J(settings(ctx).cities, []); }
  function publicSettings(ctx) {
    var s = settings(ctx);
    return { cities: cityList(ctx), remindAfterHours: +s.remindAfterHours || 5, startReminderTime: s.startReminderTime, autoCloseTime: s.autoCloseTime };
  }

  // ---------- users / roles ----------
  function isAdmin(u) { return u && (u.role === 'admin' || u.role === 'superadmin'); }
  // директор і маркетолог бачать і редагують лише амбасадорів своїх міст; додають нових і запрошують теж; своє місто змінюють лише через адміністратора
  function isViewer(u) { return u && (u.role === 'director' || u.role === 'marketer'); }
  function canSee(ctx, u, t) { return isAdmin(u) || (isViewer(u) && ownAmbassador(ctx, u, t)); }
  function displayName(u) { return (u && (u.fullName || u.googleName || u.email)) || ''; }
  var BOSSES = []; // пошти з позначкою «Бос» (права як у головних адміністраторів, крім назви)
  var SUPERS = []; // пошти з повними правами; перша в списку — головний адміністратор
  function publicUser(u) {
    var isSuper = SUPERS.indexOf(u.email) >= 0;
    return {
      chief: u.email === SUPERS[0], boss: BOSSES.indexOf(u.email) >= 0,
      email: u.email, fullName: u.fullName, lastName: u.lastName || '', firstName: u.firstName || '', middleName: u.middleName || '', phone: u.phone || '', googleName: u.googleName, name: displayName(u), city: u.city, role: isSuper ? 'superadmin' : u.role,
      cities: J(u.cities, []), active: truthy(u.active), corporate: truthy(u.corporate), consent: !!u.consentAt,
      lang: u.lang || '', createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, requestedRole: u.requestedRole || '', cityRequest: J(u.cityRequest, null), archived: !!u.archivedAt, avatar: u.avatar || '', gender: u.gender || guessGender(u.middleName)
    };
  }
  /** Стать для аватара: за по батькові, поки людина не вказала її сама. */
  function guessGender(mid) {
    var m = String(mid || '').trim().toLowerCase();
    if (/(івна|ївна|овна|евна|ична|инична)$/.test(m)) return 'f';
    if (/(ович|йович|евич|ич)$/.test(m)) return 'm';
    return '';
  }
  function needsProfile(u) { return !u.lastName || !u.firstName || !u.middleName || !u.city || (u.role === 'ambassador' && !u.requestedRole && !u.consentAt); }
  function cleanName(v) {
    var x = clean(v, 60);
    return /^[A-Za-zА-Яа-яЁёІіЇїЄєҐґ'’ʼ\- ]{2,}$/.test(x) ? x : '';
  }
  function cleanPhone(v) {
    var d = String(v || '').replace(/[^\d+]/g, '');
    if (/^0\d{9}$/.test(d)) return '+38' + d;
    if (/^380\d{9}$/.test(d)) return '+' + d;
    if (/^\+380/.test(d)) return /^\+380\d{9}$/.test(d) ? d : '';   // український номер: рівно 9 цифр після +380
    return /^\+\d{10,15}$/.test(d) ? d : '';
  }
  function isCorporate(ctx, email, hd) {
    var domain = email.split('@')[1] || '';
    // порожнє налаштування не робить корпоративною будь-яку пошту Workspace: діє домен за замовчуванням (itstep.org)
    var list = String(settings(ctx).corporateDomains || DEFAULT_SETTINGS.corporateDomains).toLowerCase().split(/[\s,;]+/).filter(Boolean);
    return list.indexOf(domain) >= 0;
  }
  function isSuperEmail(ctx, email) { return (ctx.env.superadmins || []).map(function (e) { return String(e).toLowerCase().trim(); }).indexOf(email) >= 0; }
  /** Коли onlyListedSuper увімкнено, головним адміністратором може бути лише пошта з env.superadmins. */
  function lockRole(ctx, u) {
    if (ctx.env.onlyListedSuper && u.role === 'superadmin' && !isSuperEmail(ctx, u.email)) u.role = 'ambassador';
  }
  function allowedCities(ctx, u) {
    if (isAdmin(u)) return cityList(ctx);
    if (isViewer(u)) return J(u.cities, []);
    return u.city ? [u.city] : [];
  }
  function assertCity(ctx, u, city) {
    if (!city) throw AppError('bad_request', 'city');
    if (allowedCities(ctx, u).indexOf(city) < 0 && !isAdmin(u)) throw AppError('forbidden');
  }

  // ---------- auth ----------
  function auth(ctx, token) {
    if (!token) throw AppError('auth');
    var s = ctx.get('sessions', token);
    if (!s || truthy(s.revoked)) throw AppError('auth');
    var now = ctx.env.now().getTime();
    if (now - ms(s.createdAt) > 180 * 864e5) throw AppError('auth');
    var u = ctx.get('users', s.email);
    if (!u) throw AppError('auth');
    if (!truthy(u.active)) throw AppError('inactive');
    u = JSON.parse(JSON.stringify(u)); lockRole(ctx, u);
    if (isSuperEmail(ctx, u.email) && (u.role !== 'superadmin' || u.requestedRole)) { u.role = 'superadmin'; u.requestedRole = ''; ctx.put('users', u); }
    if (now - ms(s.lastSeenAt) > 10 * 60000) { s.lastSeenAt = ctx.nowIso(); ctx.put('sessions', s); }
    return { user: u, session: s };
  }

  var EVENT_NAMES = {
    login: 'Вхід', logout: 'Вихід', profile: 'Анкету заповнено', blocked: 'Спроба входу (заблокований)',
    shiftStart: 'Початок зміни', pause: 'Пауза', resume: 'Продовження після паузи', shiftEnd: 'Кінець зміни', autoClose: 'Автозавершення зміни',
    gps: 'Місцезнаходження', stop: 'Прибуття на зупинку', leave: 'Відхід із зупинки', photo: 'Фото', audio: 'Аудіо', attached: 'Прикріплено',
    dayOff: 'Вихідний', dayOffCancel: 'Вихідний скасовано',
    gpsGranted: 'Дозвіл на геодані надано', gpsDenied: 'Дозвіл на геодані відхилено', install: 'Застосунок встановлено на телефон',
    userSaved: 'Адмін: змінено користувача', holidaySaved: 'Адмін: неробочий період', holidayDeleted: 'Адмін: видалено неробочий період',
    dayStatus: 'Статус дня змінено', dayProof: 'Докази до виправленого дня', userArchived: 'Користувача відправлено в архів', userRestored: 'Користувача повернуто з архіву', userDeleted: 'Користувача видалено', challengeSet: 'Виклик тижня встановлено', schoolAdded: 'Школу додано', schoolSaved: 'Школу змінено', schoolDeleted: 'Школу видалено', schoolImported: 'Імпорт шкіл', settingsSaved: 'Адмін: змінено налаштування', invited: 'Надіслано запрошення', cityAsked: 'Запит на зміну міста'
  };
  var PAUSE_NAMES = { alert: 'Повітряна тривога', personal: 'Особисті справи', tech: 'Технічна проблема', other: 'Інше' };
  var STATUS_NAMES = { worked: 'Відпрацював', active: 'На зміні', dayoff: 'Вихідний', holiday: 'Неробочий період', missed: 'Пропуск', none: '' };

  function hasCoords(lat, lng) {
    return lat !== '' && lng !== '' && lat !== null && lng !== null && lat !== undefined && lng !== undefined && isFinite(+lat) && isFinite(+lng) && Math.abs(+lat) <= 90 && Math.abs(+lng) <= 180;
  }
  /** Рядок у «Журнал подій». o: {at, details, lat, lng, device} */
  function journal(ctx, event, u, o) {
    o = o || {};
    var when = o.at && !isNaN(Date.parse(o.at)) ? new Date(Date.parse(o.at)) : ctx.env.now();
    var coords = hasCoords(o.lat, o.lng), lat = coords ? (+o.lat).toFixed(5) : '', lng = coords ? (+o.lng).toFixed(5) : '';
    ctx.add('events', {
      date: ctx.env.ymd(when), time: ctx.env.hm(when), event: EVENT_NAMES[event] || event, fullName: displayName(u), email: u.email,
      city: u.city || '', role: u.role || '', details: clean(o.details, 400), lat: lat, lng: lng,
      map: coords ? 'https://maps.google.com/?q=' + lat + ',' + lng : '', device: clean(o.device, 120)
    });
  }

  /** Перераховує рядок «Звіт по днях» для людини за дату. */
  function updateReport(ctx, email, date) {
    var u = ctx.get('users', email); if (!u) return;
    var shs = ctx.all('shifts').filter(function (x) { return x.email === email && x.date === date; })
      .sort(function (a, b) { return ms(a.startedAt) - ms(b.startedAt); });
    var stops = ctx.all('stops').filter(function (x) { return x.email === email && x.date === date; })
      .sort(function (a, b) { return ms(a.arrivedAt) - ms(b.arrivedAt); });
    var files = stops.length ? ctx.where('files', 'stopId', stops.map(function (x) { return x.id; })) : [];
    if (shs.length) files = files.concat(ctx.where('files', 'shiftId', shs.map(function (x) { return x.id; })));
    var key = email + '|' + date, ov = ctx.get('overrides', key), off = ctx.get('daysOff', key), hol = holidayIn(cityHolidays(ctx, u.city, date, date), date);
    var nowMs = ctx.env.now().getTime(), worked = 0, paused = 0, dist = 0, gaps = 0, open = false, auto = false, end = 0;
    shs.forEach(function (x) {
      worked += workedMs(x, nowMs); paused += pausedMs(x, x.endedAt ? ms(x.endedAt) : nowMs);
      dist += +x.distanceM || 0; gaps += +x.trackingGaps || 0;
      if (!x.endedAt) open = true; else end = Math.max(end, ms(x.endedAt));
      if (truthy(x.autoClosed)) auto = true;
    });
    var status = ov ? ov.status : shs.length ? (open ? 'active' : 'worked') : hol ? 'holiday' : off ? 'dayoff' : 'none';
    ctx.put('report', {
      key: key, date: date, city: shs.length ? shs[0].city : u.city, fullName: displayName(u), email: email, phone: u.phone || '',
      status: STATUS_NAMES[status] || status,
      start: shs.length ? ctx.env.hm(new Date(ms(shs[0].startedAt))) : '', end: !open && end ? ctx.env.hm(new Date(end)) : '',
      workedHours: shs.length ? (worked / 36e5).toFixed(2).replace('.', ',') : '', pauseMin: shs.length ? String(Math.round(paused / 6e4)) : '',
      distanceKm: shs.length ? (dist / 1000).toFixed(2).replace('.', ',') : '', stops: String(stops.length),
      places: clean(stops.map(function (x) { return x.name; }).join('; '), 1000),
      photos: String(files.filter(function (f) { return f.kind === 'photo'; }).length), audio: String(files.filter(function (f) { return f.kind === 'audio'; }).length),
      gaps: shs.length ? String(gaps) : '', autoClosed: auto ? 'так' : '', updatedAt: ctx.env.ymd(ctx.env.now()) + ' ' + ctx.env.hm(ctx.env.now())
    });
  }

  function logEvent(ctx, event, u, extra, device) {
    extra = extra || {};
    journal(ctx, event, u, { device: device, details: event === 'profile' ? 'тел. ' + u.phone : '' });
    ctx.add('logins', {
      at: ctx.nowIso(), event: event, email: u.email, googleName: u.googleName || extra.googleName || '', fullName: u.fullName || '',
      city: u.city || '', role: u.role || '', corporate: u.corporate, hd: extra.hd || '', device: clean(device, 180)
    });
  }

  function login(ctx, p, _u, _s, req) {
    var info = ctx.env.verifyIdToken(p.idToken);
    if (!info || !info.email) throw AppError('auth', 'Google token');
    return startSession(ctx, String(info.email).toLowerCase().trim(), info, req);
  }

  function startSession(ctx, email, info, req) {
    var now = ctx.nowIso();
    var corporate = isCorporate(ctx, email, info.hd);
    var u = ctx.get('users', email);
    if (!u) {
      u = {
        email: email, fullName: '', googleName: clean(info.name, 120), city: '',
        role: 'ambassador', cities: '[]', active: '1', corporate: corporate ? '1' : '', consentAt: '', lang: '',
        createdAt: now, createdBy: 'self', lastLoginAt: ''
      };
    } else {
      u = JSON.parse(JSON.stringify(u));
    }
    if (isSuperEmail(ctx, email)) { u.role = 'superadmin'; u.active = '1'; }
    lockRole(ctx, u);
    u.googleName = clean(info.name, 120) || u.googleName;
    u.corporate = corporate ? '1' : '';
    if (!truthy(u.active)) {
      logEvent(ctx, 'blocked', u, { hd: info.hd }, req.device);
      throw AppError('inactive');
    }
    u.lastLoginAt = now;
    ctx.put('users', u);
    var token = ctx.env.uuid() + ctx.env.uuid().replace(/-/g, '');
    ctx.add('sessions', { token: token, email: email, createdAt: now, lastSeenAt: now, device: clean(req.device, 180), revoked: '' });
    logEvent(ctx, 'login', u, { hd: info.hd }, req.device);
    return { token: token, user: publicUser(u), needsProfile: needsProfile(u) };
  }

  // ---------- вхід кодом на будь-яку пошту ----------
  var CODE_TTL_MIN = 10, CODE_PAUSE_SEC = 60, CODE_PER_HOUR = 5, CODE_ATTEMPTS = 5, CODE_PER_DAY = 70;   // поштовий ліміт Gmail — 100 листів на добу

  function cleanEmail(v) {
    var e = clean(v, 120).toLowerCase();
    return /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(e) ? e : '';
  }
  function codeHash(ctx, email, code) { var s = email + ':' + code; return ctx.env.hash ? ctx.env.hash(s) : 'h:' + s; }

  function requestCode(ctx, p) {
    var email = cleanEmail(p.email);
    if (!email) throw AppError('bad_request', 'email');
    if (!ctx.env.sendMail) throw AppError('mail_failed');
    var now = ctx.env.now().getTime(), ex = ctx.get('codes', email);
    var inWindow = ex && now - ms(ex.windowStart) < 36e5, sent = inWindow ? +ex.sent || 0 : 0;
    if (ex && now - ms(ex.sentAt) < CODE_PAUSE_SEC * 1000) throw AppError('too_soon');
    if (sent >= CODE_PER_HOUR) throw AppError('too_many');
    var day = ctx.today(), st = settings(ctx), used = st.codeDay === day ? +st.codeCount || 0 : 0;
    if (used >= CODE_PER_DAY && !isSuperEmail(ctx, email)) throw AppError('too_many');
    var code = ('00000' + (parseInt(ctx.env.uuid().replace(/-/g, '').slice(0, 8), 16) % 1000000)).slice(-6);
    try {
      ctx.env.sendMail(email, 'Код входу: ' + code, 'Ваш код для входу в застосунок «Амбасадори»: ' + code + '\nКод діє ' + CODE_TTL_MIN + ' хвилин. Якщо ви не намагалися увійти, просто не звертайте уваги на цей лист.');
    } catch (e) { throw AppError('mail_failed'); }
    ctx.put('codes', {
      email: email, hash: codeHash(ctx, email, code), expiresAt: new Date(now + CODE_TTL_MIN * 60000).toISOString(), attempts: '0',
      sentAt: ctx.nowIso(), windowStart: inWindow ? ex.windowStart : ctx.nowIso(), sent: String(sent + 1)
    });
    ctx.put('settings', { key: 'codeDay', value: day });
    ctx.put('settings', { key: 'codeCount', value: String(used + 1) });
    ctx._settings = null;
    var out = { sent: true };
    if (ctx.env.demo) out.demoCode = code;   // у демо листи не надсилаються
    return out;
  }

  /** Перевіряє код і гасить його. Помилки не мають коду 'auth', щоб застосунок не викидав із сесії. */
  function useCode(ctx, email, code) {
    var ex = ctx.get('codes', email);
    if (!ex || !ex.hash || ctx.env.now().getTime() > ms(ex.expiresAt) || +ex.attempts >= CODE_ATTEMPTS) throw AppError('code_expired');
    var row = JSON.parse(JSON.stringify(ex));
    if (codeHash(ctx, email, String(code || '').replace(/\D/g, '')) !== row.hash) {
      row.attempts = String((+row.attempts || 0) + 1); ctx.put('codes', row);
      throw AppError('code_wrong');
    }
    row.hash = ''; ctx.put('codes', row);
  }

  function loginCode(ctx, p, _u, _s, req) {
    var email = cleanEmail(p.email);
    if (!email) throw AppError('bad_request', 'email');
    useCode(ctx, email, p.code);
    return startSession(ctx, email, { name: '', hd: '' }, req);
  }

  /** Переносить людину та її дані на іншу пошту. Журнали входів і подій лишаються як історія. */
  function moveEmail(ctx, from, to, keepToken) {
    var u = ctx.get('users', from); if (!u) throw AppError('not_found');
    if (ctx.get('users', to)) throw AppError('exists');
    if (isSuperEmail(ctx, from) || isSuperEmail(ctx, to)) throw AppError('forbidden');
    var nu = JSON.parse(JSON.stringify(u));
    nu.email = to; nu.corporate = isCorporate(ctx, to, '') ? '1' : ''; nu.googleName = '';
    ctx.put('users', nu); ctx.del('users', from);
    ['shifts', 'stops'].forEach(function (t) {
      ctx.all(t).filter(function (r) { return r.email === from; }).forEach(function (r) { var c = JSON.parse(JSON.stringify(r)); c.email = to; ctx.put(t, c); });
    });
    ['daysOff', 'overrides', 'report'].forEach(function (t) {
      ctx.all(t).filter(function (r) { return r.email === from; }).forEach(function (r) {
        var c = JSON.parse(JSON.stringify(r)); c.email = to; c.key = to + '|' + r.date; ctx.put(t, c); ctx.del(t, r.key);
      });
    });
    ctx.all('sessions').filter(function (s) { return s.email === from; }).forEach(function (s) {
      var c = JSON.parse(JSON.stringify(s)); c.email = to; if (c.token !== keepToken) c.revoked = '1'; ctx.put('sessions', c);
    });
    return nu;
  }

  /** Людина змінює власну пошту: нову адресу підтверджує кодом. */
  function changeEmail(ctx, p, u, s) {
    var to = cleanEmail(p.email);
    if (!to || to === u.email) throw AppError('bad_request', 'email');
    useCode(ctx, to, p.code);
    var nu = moveEmail(ctx, u.email, to, s.token);
    journal(ctx, 'userSaved', nu, { details: 'пошту змінено: ' + u.email + ' → ' + to });
    return publicUser(nu);
  }

  function logout(ctx, p, u, s, req) {
    s.revoked = '1'; ctx.put('sessions', s);
    logEvent(ctx, 'logout', u, {}, req.device);
    return true;
  }

  function saveProfile(ctx, p, u, s, req) {
    var last = cleanName(p.lastName), first = cleanName(p.firstName), middle = cleanName(p.middleName), phone = cleanPhone(p.phone);
    if (!last) throw AppError('bad_request', 'lastName');
    if (!first) throw AppError('bad_request', 'firstName');
    if (!middle) throw AppError('bad_request', 'middleName');
    if (!phone) throw AppError('bad_request', 'phone');
    var city = clean(p.city, 80);
    if (cityList(ctx).indexOf(city) < 0) throw AppError('bad_request', 'city');
    // місто обирають один раз; далі його міняє тільки адміністратор
    if (!isAdmin(u)) {
      if (u.city && cityList(ctx).indexOf(u.city) >= 0) { if (city !== u.city) throw AppError('bad_request', 'city_locked'); }
      else if (isViewer(u) && J(u.cities, []).length && J(u.cities, []).indexOf(city) < 0) throw AppError('bad_request', 'city');
    }
    // роль обирають лише під час реєстрації (або поки заявка директора ще не розглянута)
    var requested = u.requestedRole || '';
    if (u.role === 'ambassador' && p.role && (needsProfile(u) || requested)) requested = p.role === 'director' || p.role === 'marketer' ? p.role : '';
    if (u.role === 'ambassador' && !requested && !p.consent && !u.consentAt) throw AppError('bad_request', 'consent');
    var nu = JSON.parse(JSON.stringify(u));
    nu.requestedRole = requested;
    nu.lastName = last; nu.firstName = first; nu.middleName = middle; nu.phone = phone;
    nu.fullName = last + ' ' + first + ' ' + middle;
    if (p.gender === 'm' || p.gender === 'f') nu.gender = p.gender;
    nu.city = city;
    if (p.consent && !nu.consentAt) nu.consentAt = ctx.nowIso();
    if (p.lang === 'uk' || p.lang === 'ru') nu.lang = p.lang;
    ctx.put('users', nu);
    logEvent(ctx, 'profile', nu, {}, req.device);
    return { user: publicUser(nu), needsProfile: needsProfile(nu) };
  }

  /** Своє фото: квадрат до 160 пікселів у JPEG. Порожнє значення прибирає фото. */
  function setAvatar(ctx, p, u) {
    var v = p.avatar === undefined || p.avatar === null ? '' : String(p.avatar);
    if (v && (v.length > 30000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v))) throw AppError('bad_request', 'avatar');
    var nu = JSON.parse(JSON.stringify(u)); nu.avatar = v; ctx.put('users', nu);
    return { avatar: v };
  }

  function setLang(ctx, p, u) {
    if (p.lang !== 'uk' && p.lang !== 'ru') throw AppError('bad_request');
    var nu = JSON.parse(JSON.stringify(u)); nu.lang = p.lang; ctx.put('users', nu); return true;
  }

  // ---------- shifts ----------
  function workedMs(sh, nowMs) {
    var st = ms(sh.startedAt); if (!st) return 0;
    var en = sh.endedAt ? ms(sh.endedAt) : nowMs;
    var paused = pausedMs(sh, en);
    return Math.max(0, en - st - paused);
  }
  function pausedMs(sh, endMs) {
    return J(sh.pauses, []).reduce(function (a, x) {
      var f = ms(x.from), t = x.to ? ms(x.to) : endMs; return a + Math.max(0, t - f);
    }, 0);
  }
  function cleanPauses(list) {
    return (Array.isArray(list) ? list : []).slice(0, 50).map(function (x) {
      return { from: validIso(x.from), to: validIso(x.to), reason: PAUSE_REASONS.indexOf(x.reason) >= 0 ? x.reason : 'other', comment: clean(x.comment, 300) };
    }).filter(function (x) { return x.from; });
  }

  function syncShift(ctx, p, u) {
    var id = clean(p.id, 64); if (!id) throw AppError('bad_request', 'id');
    var startedAt = validIso(p.startedAt); if (!startedAt) throw AppError('bad_request', 'startedAt');
    var ex = ctx.get('shifts', id);
    if (ex && ex.email !== u.email) throw AppError('forbidden');
    var sh = ex ? JSON.parse(JSON.stringify(ex)) : { id: id, email: u.email, city: u.city, date: ctx.env.ymd(new Date(startedAt)), autoClosed: '', reminded: '' };
    var serverClosed = ex && truthy(ex.autoClosed) && ex.endedAt;
    var oldPauses = ex ? J(ex.pauses, []) : [], oldEnd = ex ? ex.endedAt : '';
    sh.startedAt = startedAt;
    sh.pauses = cleanPauses(p.pauses);
    sh.distanceM = Math.max(0, Math.round(+p.distanceM || 0));
    sh.trackingGaps = Math.max(0, Math.round(+p.trackingGaps || 0));
    sh.lastPointAt = validIso(p.lastPointAt) || sh.lastPointAt || '';
    if (serverClosed && !p.endedAt) {
      // система вже закрила зміну: клієнт має її завершити в себе
    } else {
      sh.endedAt = validIso(p.endedAt);
      if (sh.endedAt && !serverClosed) sh.autoClosed = '';
    }
    if (p.reminded) sh.reminded = '1';
    sh.updatedAt = ctx.nowIso();
    ctx.put('shifts', sh);
    if (!ex) journal(ctx, 'shiftStart', u, { at: sh.startedAt, lat: p.startLat, lng: p.startLng });
    sh.pauses.forEach(function (x, i) {
      var old = oldPauses[i];
      if (!old) journal(ctx, 'pause', u, { at: x.from, details: PAUSE_NAMES[x.reason] + (x.comment ? ': ' + x.comment : '') });
      if (x.to && (!old || !old.to) && x.to !== sh.endedAt) journal(ctx, 'resume', u, { at: x.to });
    });
    if (sh.endedAt && !oldEnd) journal(ctx, 'shiftEnd', u, { at: sh.endedAt, lat: p.endLat, lng: p.endLng,
      details: 'відпрацьовано ' + Math.round(workedMs(sh, ms(sh.endedAt)) / 6e4) + ' хв, ' + (sh.distanceM / 1000).toFixed(1) + ' км' });
    updateReport(ctx, u.email, sh.date);
    return { id: sh.id, endedAt: sh.endedAt || '', autoClosed: truthy(sh.autoClosed) };
  }

  function ownShift(ctx, u, shiftId) {
    var sh = ctx.get('shifts', shiftId);
    if (!sh) throw AppError('retry', 'shift not synced yet');
    if (sh.email !== u.email) throw AppError('forbidden');
    return sh;
  }

  function addTrack(ctx, p, u) {
    var sh = ownShift(ctx, u, clean(p.shiftId, 64));
    var seq = Math.max(0, Math.round(+p.seq || 0));
    var pts = (Array.isArray(p.points) ? p.points : []).slice(0, 2000).map(function (x) {
      return [Math.round(+x[0]) || 0, Math.round(+x[1] * 1e5) / 1e5, Math.round(+x[2] * 1e5) / 1e5, Math.round(+x[3] || 0)];
    }).filter(function (x) { return x[0] && isFinite(x[1]) && isFinite(x[2]) && Math.abs(x[1]) <= 90 && Math.abs(x[2]) <= 180; });
    var key = sh.id + '#' + seq, isNew = !ctx.where('track', 'key', [key]).length;
    ctx.put('track', { key: key, shiftId: sh.id, seq: seq, points: pts });
    if (isNew && pts.length) {
      var lp = pts[pts.length - 1];
      journal(ctx, 'gps', u, { at: new Date(lp[0]).toISOString(), lat: lp[1], lng: lp[2], details: 'точність ±' + lp[3] + ' м, точок у пачці: ' + pts.length });
    }
    return true;
  }

  function syncStop(ctx, p, u) {
    var id = clean(p.id, 64); if (!id) throw AppError('bad_request', 'id');
    var sh = ownShift(ctx, u, clean(p.shiftId, 64));
    var name = clean(p.name, 150); if (!name) throw AppError('bad_request', 'name');
    var ex = ctx.get('stops', id);
    if (ex && ex.email !== u.email) throw AppError('forbidden');
    var oldLeft = ex ? ex.leftAt : '';
    // застосунок старої версії коментар не надсилає: тоді лишаємо збережений
    var classes = p.classes === undefined ? (ex && ex.classes) || '' : (isFinite(+p.classes) && p.classes !== '' && p.classes !== null && +p.classes >= 0 ? String(Math.min(99, Math.floor(+p.classes))) : '');
    var schoolId = clean(p.schoolId, 64);
    if (schoolId) { var sc = ctx.get('schools', schoolId); if (!sc || sc.city !== sh.city) schoolId = ''; }
    if (p.schoolId === undefined) schoolId = (ex && ex.schoolId) || '';
    var comment = p.comment === undefined ? (ex && ex.comment) || '' : clean(p.comment, 1000);
    var row = ctx.put('stops', {
      id: id, shiftId: sh.id, email: u.email, city: sh.city, date: sh.date, name: name,
      arrivedAt: validIso(p.arrivedAt), leftAt: validIso(p.leftAt),
      lat: isFinite(+p.lat) && p.lat !== null && p.lat !== '' ? +p.lat : '', lng: isFinite(+p.lng) && p.lng !== null && p.lng !== '' ? +p.lng : '',
      updatedAt: ctx.nowIso(),
      // скільки прикріпили на телефоні (щоб порівняти з тим, що дійшло на Диск)
      photos: attached(p.photos, ex && ex.photos), audio: attached(p.audio, ex && ex.audio), comment: comment, classes: classes, schoolId: schoolId
    });
    if (!ex) journal(ctx, 'stop', u, { at: row.arrivedAt, details: (classes !== '' ? name + ' (класів: ' + classes + ')' : name) + (comment ? ': ' + comment : ''), lat: row.lat, lng: row.lng });
    if (row.leftAt && !oldLeft) journal(ctx, 'leave', u, { at: row.leftAt, details: name });
    updateReport(ctx, u.email, sh.date);
    return true;
  }

  // порожньо = застосунок старої версії не повідомив
  function attached(sent, old) {
    return sent === undefined ? (old || '') : Math.max(+old || 0, Math.min(Math.max(Math.floor(+sent) || 0, 0), 100));
  }

  /** Фото й аудіо після зміни: скільки прикріпили, окремим рядком у журналі. */
  function noteMedia(ctx, p, u) {
    var sh = ownShift(ctx, u, clean(p.shiftId, 64));
    journal(ctx, 'attached', u, { details: 'після зміни ' + sh.date + ': фото ' + attached(p.photos, 0) + ', аудіо ' + attached(p.audio, 0) });
    return true;
  }

  /** Фото й аудіо: до зупинки (stopId) або після завершення зміни (shiftId). */
  function uploadFile(ctx, p, u) {
    var id = clean(p.id, 64); if (!id) throw AppError('bad_request', 'id');
    if (ctx.get('files', id)) return { id: id, duplicate: true };
    var stopId = clean(p.stopId, 64), st = null, sh = null;
    if (stopId) {
      st = ctx.get('stops', stopId);
      if (!st) throw AppError('retry', 'stop not synced yet');
      if (st.email !== u.email) throw AppError('forbidden');
    } else sh = ownShift(ctx, u, clean(p.shiftId, 64));
    var kind = p.kind === 'audio' ? 'audio' : 'photo';
    var mime = clean(p.mime, 80) || (kind === 'audio' ? 'audio/webm' : 'image/jpeg');
    if (!p.data) throw AppError('bad_request', 'data');
    var size = Math.round(String(p.data).length * 3 / 4);
    if (size > 40 * 1024 * 1024) throw AppError('too_large');
    var src = st || sh, label = st ? st.name : 'Кінець зміни';
    var t = ctx.env.hm(new Date(ms(st ? st.arrivedAt : sh.endedAt) || ctx.env.now().getTime())).replace(':', '-');
    var base = (t + ' ' + label + ' ' + (kind === 'audio' ? 'аудіо' : 'фото') + ' ' + id.slice(0, 4)).replace(/[\\\/:*?"<>|]/g, '_');
    var ext = clean(p.name, 120).split('.').pop();
    if (!ext || ext.length > 5) ext = kind === 'audio' ? (mime.indexOf('mp4') >= 0 ? 'm4a' : 'webm') : 'jpg';
    var fileName = base + '.' + ext;
    var driveId = ctx.env.saveFile({ path: [src.city, src.date, displayName(u)], name: fileName, mime: mime, base64: p.data });
    ctx.put('files', { id: id, stopId: st ? st.id : '', shiftId: sh ? sh.id : '', kind: kind, name: fileName, mime: mime, size: size, driveId: driveId, createdAt: ctx.nowIso() });
    journal(ctx, kind, u, { details: label + ' · ' + fileName, lat: st ? st.lat : '', lng: st ? st.lng : '' });
    updateReport(ctx, u.email, src.date);
    return { id: id };
  }

  function getFile(ctx, p, u) {
    var f = ctx.get('files', clean(p.id, 64)); if (!f) throw AppError('not_found');
    var src;
    if (String(f.shiftId).indexOf('proof:') === 0) {
      var pe = String(f.shiftId).slice(6).split('|')[0], po = ctx.get('users', pe);
      src = po ? { email: po.email, city: po.city } : null;
    } else src = f.stopId ? ctx.get('stops', f.stopId) : ctx.get('shifts', f.shiftId);
    if (!src) throw AppError('not_found');
    if (src.email !== u.email) {
      if (u.role === 'ambassador') throw AppError('forbidden');
      var owner = ctx.get('users', src.email);
      if (!(owner && canSee(ctx, u, owner))) assertCity(ctx, u, src.city);
    }
    var data = ctx.env.readFile(f.driveId);
    if (!data) throw AppError('not_found');
    return { id: f.id, mime: f.mime, name: f.name, base64: data };
  }

  function setDayOff(ctx, p, u) {
    if (!isYmd(p.date)) throw AppError('bad_request', 'date');
    var key = u.email + '|' + p.date;
    if (p.cancel) {
      if (ctx.get('daysOff', key)) { ctx.del('daysOff', key); journal(ctx, 'dayOffCancel', u, { details: p.date }); updateReport(ctx, u.email, p.date); }
      return true;
    }
    ctx.put('daysOff', { key: key, email: u.email, date: p.date, reason: clean(p.reason, 300), at: ctx.nowIso() });
    journal(ctx, 'dayOff', u, { details: p.date + (p.reason ? ': ' + clean(p.reason, 300) : '') });
    updateReport(ctx, u.email, p.date);
    return true;
  }

  // ---------- події з телефона (дозвіл на GPS, встановлення) ----------
  function clientEvent(ctx, p, u, s, req) {
    if (['gpsGranted', 'gpsDenied', 'install'].indexOf(p.type) < 0) throw AppError('bad_request', 'type');
    journal(ctx, p.type, u, { details: p.accuracy ? 'точність ±' + Math.round(+p.accuracy) + ' м' : '', device: req.device });
    return true;
  }

  // ---------- day statuses ----------
  function holidayIn(list, date) {
    for (var i = 0; i < list.length; i++) if (list[i].from <= date && list[i].to >= date) return list[i];
    return null;
  }
  function cityHolidays(ctx, city, from, to) {
    return ctx.all('holidays').filter(function (h) {
      var cs = J(h.cities, []);
      return h.to >= from && h.from <= to && (!cs.length || cs.indexOf(city) >= 0);
    });
  }

  function buildIndex(ctx, city, from, to, email) {
    var ix = { shifts: {}, stops: {}, overrides: {}, daysOff: {}, emails: {}, holidays: cityHolidays(ctx, city, from, to) };
    function inRange(r) { return r.date >= from && r.date <= to && (!email || r.email === email); }
    ctx.all('shifts').forEach(function (s) {
      if (!inRange(s) || (city && s.city !== city)) return;
      var k = s.email + '|' + s.date; (ix.shifts[k] = ix.shifts[k] || []).push(s); ix.emails[s.email] = 1;
    });
    ctx.all('stops').forEach(function (s) {
      if (!inRange(s) || (city && s.city !== city)) return;
      var k = s.email + '|' + s.date; (ix.stops[k] = ix.stops[k] || []).push(s);
    });
    ctx.all('overrides').forEach(function (o) { if (inRange(o)) ix.overrides[o.key] = o; });
    ctx.all('daysOff').forEach(function (o) { if (inRange(o)) ix.daysOff[o.key] = o; });
    return ix;
  }

  function statusOf(ctx, ix, u, date) {
    var today = ctx.today(), nowHm = ctx.nowHm(), nowMs = ctx.env.now().getTime();
    var k = u.email + '|' + date, sh = ix.shifts[k] || [], ov = ix.overrides[k], off = ix.daysOff[k], hol = holidayIn(ix.holidays, date);
    var r = { email: u.email, name: displayName(u), status: '', flags: [], reason: '', workedMs: 0, pausedMs: 0, distanceM: 0, stops: (ix.stops[k] || []).length };
    function flag(f) { if (r.flags.indexOf(f) < 0) r.flags.push(f); }
    var open = false;
    sh.forEach(function (s) {
      r.workedMs += workedMs(s, nowMs);
      r.pausedMs += pausedMs(s, s.endedAt ? ms(s.endedAt) : nowMs);
      r.distanceM += +s.distanceM || 0;
      if (J(s.pauses, []).length) flag('paused');
      if (truthy(s.autoClosed)) flag('auto');
      if (+s.trackingGaps > 0) flag('gap');
      if (!s.endedAt) open = true;
    });
    if (ov) { r.status = ov.status; flag('manual'); r.note = ov.note || ''; r.by = ov.by || ''; }
    else if (sh.length) r.status = open ? 'active' : 'worked';
    else if (hol) { r.status = 'holiday'; r.reason = hol.title; }
    else if (off) { r.status = 'dayoff'; r.reason = off.reason; }
    else if (isWeekend(date)) r.status = 'weekend';
    else if (u.createdAt && date < ctx.env.ymd(new Date(ms(u.createdAt)))) r.status = 'none';
    else if (date < today || (date === today && nowHm >= settings(ctx).autoCloseTime)) r.status = 'missed';
    else if (date > today) r.status = 'future';
    else r.status = 'pending';
    if (open && r.status !== 'active' && r.status !== 'worked') flag('open');
    return r;
  }

  function cityPeople(ctx, city, ix) {
    var list = ctx.all('users').filter(function (u) { return u.role === 'ambassador' && !u.requestedRole && u.city === city && (truthy(u.active) || ix.emails[u.email]); });
    Object.keys(ix.emails).forEach(function (e) {
      if (!list.some(function (u) { return u.email === e; })) { var u = ctx.get('users', e); if (u) list.push(u); }
    });
    return list.sort(function (a, b) { return displayName(a).localeCompare(displayName(b)); });
  }

  function rangeArgs(ctx, p) {
    var to = isYmd(p.to) ? p.to : ctx.today();
    var from = isYmd(p.from) ? p.from : addDays(to, -20);
    if (from > to) throw AppError('bad_request', 'range');
    if (addDays(from, 92) < to) from = addDays(to, -92);
    return { from: from, to: to };
  }

  function feed(ctx, p, u) {
    var rg = rangeArgs(ctx, p), city, people, ix;
    if (u.role === 'ambassador') {
      city = u.city; ix = buildIndex(ctx, null, rg.from, rg.to, u.email); people = [u];
    } else {
      city = clean(p.city, 80); assertCity(ctx, u, city);
      ix = buildIndex(ctx, city, rg.from, rg.to, null); people = cityPeople(ctx, city, ix);
    }
    var days = [];
    for (var d = rg.to; d >= rg.from; d = addDays(d, -1)) {
      var hol = holidayIn(ix.holidays, d);
      days.push({ date: d, weekend: isWeekend(d), holiday: hol ? hol.title : '', people: people.map(function (pu) { return statusOf(ctx, ix, pu, d); }) });
    }
    return { city: city, from: rg.from, to: rg.to, days: days, people: people.map(function (x) { return { email: x.email, name: displayName(x) }; }) };
  }

  function shiftView(sh, nowMs) {
    var end = sh.endedAt ? ms(sh.endedAt) : nowMs;
    return {
      id: sh.id, startedAt: sh.startedAt, endedAt: sh.endedAt, pauses: J(sh.pauses, []), distanceM: +sh.distanceM || 0,
      workedMs: workedMs(sh, nowMs), pausedMs: pausedMs(sh, end), autoClosed: truthy(sh.autoClosed), trackingGaps: +sh.trackingGaps || 0
    };
  }

  function fileView(f) { return { id: f.id, kind: f.kind, name: f.name, mime: f.mime, size: +f.size || 0 }; }

  /** Людина, чию картку дозволено відкрити цьому керівнику. */
  function personFor(ctx, u, email) {
    var t = ctx.get('users', cleanEmail(email)); if (!t) throw AppError('not_found');
    if (!canSee(ctx, u, t)) throw AppError('forbidden');
    return t;
  }

  /** Лічильники фото й аудіо: ключ — id зупинки або зміни. */
  function mediaCounts(ctx) {
    var m = {};
    ctx.all('files').forEach(function (f) {
      var k = f.stopId || f.shiftId; if (!m[k]) m[k] = { photo: 0, audio: 0 };
      m[k][f.kind === 'audio' ? 'audio' : 'photo']++;
    });
    return m;
  }

  /** Рядок дня для картки й статистики: статус, час, зупинки, файли. */
  function dayRow(ctx, ix, media, u, date) {
    var r = statusOf(ctx, ix, u, date), k = u.email + '|' + date;
    var shs = (ix.shifts[k] || []).slice().sort(function (a, b) { return ms(a.startedAt) - ms(b.startedAt); });
    var open = shs.some(function (x) { return !x.endedAt; });
    r.date = date;
    r.startedAt = shs.length ? shs[0].startedAt : '';
    r.endedAt = shs.length && !open ? shs[shs.length - 1].endedAt : '';
    r.photos = 0; r.audio = 0;
    shs.concat(ix.stops[k] || []).forEach(function (x) { var c = media[x.id]; if (c) { r.photos += c.photo; r.audio += c.audio; } });
    return r;
  }

  var SUM_KEYS = ['workedMs', 'stops', 'distanceM', 'photos', 'audio'];
  function emptyTotals() { return { worked: 0, missed: 0, off: 0, workedMs: 0, stops: 0, distanceM: 0, photos: 0, audio: 0 }; }
  function addDay(total, r) {
    if (r.status === 'worked' || r.status === 'active') total.worked++;
    else if (r.status === 'missed') total.missed++;
    else if (r.status === 'dayoff' || r.status === 'holiday') total.off++;
    SUM_KEYS.forEach(function (k) { total[k] += r[k]; });
  }

  /** Картка амбасадора: анкета, дні за період і підсумки. */
  function person(ctx, p, u) {
    var t = personFor(ctx, u, p.email), rg = rangeArgs(ctx, p);
    var ix = buildIndex(ctx, null, rg.from, rg.to, t.email); ix.holidays = cityHolidays(ctx, t.city, rg.from, rg.to);
    var media = mediaCounts(ctx), days = [], totals = emptyTotals();
    for (var d = rg.to; d >= rg.from; d = addDays(d, -1)) {
      var r = dayRow(ctx, ix, media, t, d);
      addDay(totals, r); days.push(r);
    }
    return { person: publicUser(t), canEdit: isAdmin(u) || isViewer(u), from: rg.from, to: rg.to, days: days, totals: totals };
  }

  /** Статистика одного міста за період: підсумки, по людях і по днях. */
  function cityStats(ctx, p, u) {
    if (u.role === 'ambassador') throw AppError('forbidden');
    var rg = rangeArgs(ctx, p), city = clean(p.city, 80); assertCity(ctx, u, city);
    var ix = buildIndex(ctx, city, rg.from, rg.to, null), people = cityPeople(ctx, city, ix), media = mediaCounts(ctx);
    var rows = people.map(function (pu) { var t = emptyTotals(); t.email = pu.email; t.name = displayName(pu); return t; });
    var totals = emptyTotals(), days = [], today = ctx.today();
    for (var d = rg.from; d <= rg.to && d <= today; d = addDays(d, 1)) {
      var day = { date: d, people: 0, workedMs: 0, stops: 0 };
      people.forEach(function (pu, i) {
        var r = dayRow(ctx, ix, media, pu, d);
        addDay(rows[i], r); addDay(totals, r);
        if (r.status === 'worked' || r.status === 'active') day.people++;
        day.workedMs += r.workedMs; day.stops += r.stops;
      });
      days.push(day);
    }
    return { city: city, from: rg.from, to: rg.to, totals: totals, people: rows, days: days };
  }

  function day(ctx, p, u) {
    if (!isYmd(p.date)) throw AppError('bad_request', 'date');
    var date = p.date, city, people, ix;
    if (u.role === 'ambassador') {
      city = u.city; ix = buildIndex(ctx, null, date, date, u.email); people = [u];
    } else if (p.email) {
      var target = personFor(ctx, u, p.email);
      city = target.city; ix = buildIndex(ctx, null, date, date, target.email); ix.holidays = cityHolidays(ctx, city, date, date); people = [target];
    } else {
      city = clean(p.city, 80); assertCity(ctx, u, city);
      ix = buildIndex(ctx, city, date, date, null); people = cityPeople(ctx, city, ix);
    }
    var nowMs = ctx.env.now().getTime();
    var shiftIds = [];
    people.forEach(function (pu) { (ix.shifts[pu.email + '|' + date] || []).forEach(function (s) { shiftIds.push(s.id); }); });
    var trackRows = shiftIds.length ? ctx.where('track', 'shiftId', shiftIds) : [];
    var stopIds = [];
    people.forEach(function (pu) { (ix.stops[pu.email + '|' + date] || []).forEach(function (s) { stopIds.push(s.id); }); });
    var fileRows = stopIds.length ? ctx.where('files', 'stopId', stopIds) : [];
    var endRows = shiftIds.length ? ctx.where('files', 'shiftId', shiftIds) : [];
    var hol = holidayIn(ix.holidays, date);
    return {
      city: city, date: date, holiday: hol ? hol.title : '', canEdit: isAdmin(u) || isViewer(u),
      people: people.map(function (pu) {
        var k = pu.email + '|' + date, shs = (ix.shifts[k] || []).slice().sort(function (a, b) { return ms(a.startedAt) - ms(b.startedAt); });
        var ids = shs.map(function (s) { return s.id; });
        var track = [];
        trackRows.filter(function (r) { return ids.indexOf(r.shiftId) >= 0; })
          .sort(function (a, b) { return ids.indexOf(a.shiftId) - ids.indexOf(b.shiftId) || (+a.seq - +b.seq); })
          .forEach(function (r) { track = track.concat(J(r.points, [])); });
        var stops = (ix.stops[k] || []).slice().sort(function (a, b) { return ms(a.arrivedAt) - ms(b.arrivedAt); }).map(function (s) {
          return {
            id: s.id, name: s.name, comment: s.comment || '', classes: s.classes === '' || s.classes === undefined ? null : +s.classes, arrivedAt: s.arrivedAt, leftAt: s.leftAt, lat: s.lat === '' ? null : +s.lat, lng: s.lng === '' ? null : +s.lng,
            files: fileRows.filter(function (f) { return f.stopId === s.id; }).map(fileView)
          };
        });
        var st = statusOf(ctx, ix, pu, date);
        var off = ix.daysOff[k];
        st.dayOffReason = off ? off.reason : '';
        st.shifts = shs.map(function (s) { return shiftView(s, nowMs); });
        st.track = track;
        st.stopList = stops;
        st.canEdit = canSee(ctx, u, pu);
        st.shiftFiles = endRows.filter(function (f) { return ids.indexOf(f.shiftId) >= 0; }).map(fileView);
        st.proofFiles = ctx.where('files', 'shiftId', ['proof:' + k]).map(fileView);
        return st;
      })
    };
  }

  /** Огляд усіх доступних міст за один день: лічильники по містах і рядок на кожну людину. */
  function overview(ctx, p, u) {
    if (u.role === 'ambassador') throw AppError('forbidden');
    var date = isYmd(p.date) ? p.date : ctx.today();
    var cities = [], people = [], shiftIds = [];
    allowedCities(ctx, u).forEach(function (city) {
      var ix = buildIndex(ctx, city, date, date, null), list = cityPeople(ctx, city, ix), hol = holidayIn(ix.holidays, date);
      var c = { city: city, holiday: hol ? hol.title : '', total: list.length, active: 0, worked: 0, pending: 0, missed: 0, off: 0, workedMs: 0, stops: 0, distanceM: 0 };
      list.forEach(function (pu) {
        var st = statusOf(ctx, ix, pu, date), k = pu.email + '|' + date;
        var shs = (ix.shifts[k] || []).slice().sort(function (a, b) { return ms(a.startedAt) - ms(b.startedAt); });
        if (st.status === 'active') c.active++;
        else if (st.status === 'worked') c.worked++;
        else if (st.status === 'pending') c.pending++;
        else if (st.status === 'missed') c.missed++;
        else if (st.status === 'dayoff' || st.status === 'holiday' || st.status === 'weekend') c.off++;
        c.workedMs += st.workedMs; c.stops += st.stops; c.distanceM += st.distanceM;
        var open = shs.some(function (x) { return !x.endedAt; });
        st.city = city;
        st.startedAt = shs.length ? shs[0].startedAt : '';
        st.endedAt = shs.length && !open ? shs[shs.length - 1].endedAt : '';
        st.shiftIds = shs.map(function (x) { return x.id; });
        shiftIds = shiftIds.concat(st.shiftIds);
        people.push(st);
      });
      cities.push(c);
    });
    // остання відома точка кожної людини за день
    var rows = shiftIds.length ? ctx.where('track', 'shiftId', shiftIds) : [], lastBy = {};
    rows.forEach(function (r) {
      J(r.points, []).forEach(function (pt) { if (!lastBy[r.shiftId] || pt[0] > lastBy[r.shiftId][0]) lastBy[r.shiftId] = pt; });
    });
    people.forEach(function (st) {
      var best = null;
      st.shiftIds.forEach(function (id) { var pt = lastBy[id]; if (pt && (!best || pt[0] > best[0])) best = pt; });
      st.last = best; delete st.shiftIds;
    });
    return { date: date, today: ctx.today(), now: ctx.nowIso(), cities: cities, people: people, requests: isAdmin(u) ? directorRequests(ctx).length + cityRequests(ctx).length : 0 };
  }

  function bootstrap(ctx, p, u) {
    var out = {
      user: publicUser(u), needsProfile: needsProfile(u), settings: publicSettings(ctx), today: ctx.today(), now: ctx.nowIso(),
      demo: !!ctx.env.demo, spreadsheetUrl: isAdmin(u) ? (ctx.env.spreadsheetUrl || '') : '', allowedCities: allowedCities(ctx, u)
    };
    if (u.role === 'ambassador' && !u.requestedRole && u.city) {
      var today = out.today;
      var ix = buildIndex(ctx, null, today, today, u.email);
      ix.holidays = cityHolidays(ctx, u.city, today, today);
      out.todayStatus = statusOf(ctx, ix, u, today);
      var open = ctx.all('shifts').filter(function (s) { return s.email === u.email && !s.endedAt; });
      out.openShift = open.length ? shiftView(open[open.length - 1], ctx.env.now().getTime()) : null;
      var closed = ctx.all('shifts').filter(function (s) { return s.email === u.email && truthy(s.autoClosed); });
      out.autoClosedIds = closed.slice(-5).map(function (s) { return s.id; });
    }
    return out;
  }

  // ---------- admin ----------
  function directorRequests(ctx) {
    return ctx.all('users').filter(function (x) { return !!x.requestedRole && truthy(x.active) && !needsProfile(x); });
  }
  function cityRequests(ctx) {
    return ctx.all('users').filter(function (x) { return isViewer(x) && !!J(x.cityRequest, null) && truthy(x.active); });
  }
  var CITY_WAIT_MS = 10 * 60000;

  /** Пошти всіх, хто може підтвердити запит. */
  function adminEmails(ctx) {
    var list = (ctx.env.superadmins || []).map(function (e) { return String(e).toLowerCase().trim(); });
    ctx.all('users').forEach(function (x) { if (isAdmin(x) && truthy(x.active) && list.indexOf(x.email) < 0) list.push(x.email); });
    return list;
  }

  /** Директор або маркетолог просить додати чи змінити своє місто. */
  function requestCity(ctx, p, u) {
    if (!isViewer(u)) throw AppError('forbidden');
    var city = clean(p.city, 80), type = p.type === 'change' ? 'change' : 'add', mine = J(u.cities, []);
    if (cityList(ctx).indexOf(city) < 0) throw AppError('bad_request', 'city');
    if (mine.indexOf(city) >= 0 && (type === 'add' || mine.length === 1)) throw AppError('bad_request', 'city_same');
    var prev = J(u.cityRequest, null);
    if (prev && prev.city === city && prev.type === type) return publicUser(u);
    if (prev && ctx.env.now().getTime() - ms(prev.at) < CITY_WAIT_MS) throw AppError('bad_request', 'city_wait');
    var nu = JSON.parse(JSON.stringify(u));
    nu.cityRequest = JSON.stringify({ type: type, city: city, at: ctx.nowIso() });
    ctx.put('users', nu);
    var what = (type === 'add' ? 'додати місто ' : 'змінити місто на ') + city;
    journal(ctx, 'cityAsked', u, { details: what });
    if (ctx.env.sendMail) adminEmails(ctx).forEach(function (to) {
      try {
        ctx.env.sendMail(to, 'Запит на місто: ' + displayName(u),
          displayName(u) + ' (' + u.email + ', ' + (u.role === 'director' ? 'директор' : 'маркетолог') + ') просить ' + what + '.\n' +
          'Зараз: ' + (mine.join(', ') || '—') + '.\n\nПідтвердити або відхилити: ' + APP_URL + '#/users');
      } catch (e) { /* запит однаково видно в застосунку */ }
    });
    return publicUser(nu);
  }

  function decideCity(ctx, p, u) {
    var email = cleanEmail(p.email), ex = ctx.get('users', email), rq = ex && J(ex.cityRequest, null);
    if (!rq || !isViewer(ex)) throw AppError('not_found');
    var nu = JSON.parse(JSON.stringify(ex));
    nu.cityRequest = '';
    if (p.approve) {
      var mine = J(ex.cities, []);
      if (rq.type === 'change') { nu.cities = [rq.city]; nu.city = rq.city; }
      else { if (mine.indexOf(rq.city) < 0) mine.push(rq.city); nu.cities = mine; }
    }
    ctx.put('users', nu);
    journal(ctx, 'userSaved', u, { details: email + (p.approve ? ', місто підтверджено: ' : ', запит на місто відхилено: ') + rq.city });
    return publicUser(nu);
  }

  /** Адміністратор підтверджує або відхиляє заявку на роль директора. */
  function decideDirector(ctx, p, u) {
    var email = clean(p.email, 120).toLowerCase(), ex = ctx.get('users', email);
    if (!ex || (ex.requestedRole !== 'director' && ex.requestedRole !== 'marketer')) throw AppError('not_found');
    var nu = JSON.parse(JSON.stringify(ex));
    nu.requestedRole = '';
    if (p.approve) { nu.role = ex.requestedRole; nu.cities = ex.city ? [ex.city] : []; }
    ctx.put('users', nu);
    journal(ctx, 'userSaved', u, { details: email + (p.approve ? ', роль підтверджено: ' : ', заявку відхилено: ') + ex.requestedRole });
    return publicUser(nu);
  }

  function ownAmbassador(ctx, director, x) {
    return x.role === 'ambassador' && !x.requestedRole && !isSuperEmail(ctx, x.email) && J(director.cities, []).indexOf(x.city) >= 0;
  }

  function listUsers(ctx, p, u) {
    if (!isViewer(u) && !isAdmin(u)) throw AppError('forbidden');
    var rows = ctx.all('users');
    if (isViewer(u)) rows = rows.filter(function (x) { return ownAmbassador(ctx, u, x); });
    return rows.map(publicUser).sort(function (a, b) {
      return ROLES.indexOf(b.role) - ROLES.indexOf(a.role) || String(a.city).localeCompare(String(b.city)) || a.name.localeCompare(b.name);
    });
  }

  /** ПІБ і телефон із форми керівника. Порожнє поле дозволене, неправильне — ні. */
  function applyPerson(nu, p) {
    if (p.lastName === undefined) { if (p.fullName !== undefined) nu.fullName = clean(p.fullName, 120); return; }
    ['lastName', 'firstName', 'middleName'].forEach(function (k) {
      var raw = clean(p[k], 60), v = cleanName(raw);
      if (raw && !v) throw AppError('bad_request', k);
      nu[k] = v;
    });
    var rawPhone = clean(p.phone, 40), phone = cleanPhone(rawPhone);
    if (rawPhone && !phone) throw AppError('bad_request', 'phone');
    nu.phone = phone;
    if (p.gender === 'm' || p.gender === 'f') nu.gender = p.gender;
    var full = [nu.lastName, nu.firstName, nu.middleName].filter(Boolean).join(' ');
    if (full) nu.fullName = full;
  }

  function newUser(ctx, email, by) {
    return { email: email, fullName: '', googleName: '', corporate: isCorporate(ctx, email, '') ? '1' : '', consentAt: '', lang: '', createdAt: ctx.nowIso(), createdBy: by, lastLoginAt: '' };
  }

  function revokeSessions(ctx, email) {
    ctx.all('sessions').filter(function (s) { return s.email === email && !truthy(s.revoked); }).forEach(function (s) { s.revoked = '1'; ctx.put('sessions', s); });
  }

  /** Директор і маркетолог ведуть лише амбасадорів своїх міст і роль не змінюють; місто наявного амбасадора міняє тільки адміністратор. */
  function saveAmbassador(ctx, p, u) {
    var email = cleanEmail(p.email);
    if (!email) throw AppError('bad_request', 'email');
    var ex = ctx.get('users', email);
    if (p.isNew && ex) throw AppError('exists');
    if (!p.isNew && !ex) throw AppError('not_found');
    if (isSuperEmail(ctx, email) || (ex && !ownAmbassador(ctx, u, ex))) throw AppError('forbidden');
    var city = clean(p.city, 80);
    if (J(u.cities, []).indexOf(city) < 0 || cityList(ctx).indexOf(city) < 0) throw AppError('bad_request', 'city');
    if (ex && ex.city && ex.city !== city) throw AppError('forbidden');
    var nu = ex ? JSON.parse(JSON.stringify(ex)) : newUser(ctx, email, u.email);
    applyPerson(nu, p);
    nu.city = city; nu.role = 'ambassador'; nu.requestedRole = ''; nu.cities = [];
    nu.active = p.active === false ? '' : '1';
    if (truthy(nu.active)) nu.archivedAt = '';
    ctx.put('users', nu);
    if (!truthy(nu.active)) revokeSessions(ctx, email);
    journal(ctx, 'userSaved', u, { details: email + ', амбасадор, ' + city + (truthy(nu.active) ? '' : ', деактивовано') });
    return publicUser(nu);
  }

  function saveUser(ctx, p, u) {
    if (isViewer(u)) return saveAmbassador(ctx, p, u);
    if (!isAdmin(u)) throw AppError('forbidden');
    var email = cleanEmail(p.email);
    if (!email) throw AppError('bad_request', 'email');
    var role = ROLES.indexOf(p.role) >= 0 ? p.role : 'ambassador';
    var ex = ctx.get('users', email);
    if (p.isNew && ex) throw AppError('exists');
    if (!p.isNew && !ex) throw AppError('not_found');
    if ((role === 'superadmin' || (ex && ex.role === 'superadmin')) && u.role !== 'superadmin') throw AppError('forbidden');
    if (ctx.env.onlyListedSuper && role === 'superadmin' && !isSuperEmail(ctx, email)) throw AppError('forbidden');
    // анкету головного адміністратора змінює тільки головний адміністратор
    if (isSuperEmail(ctx, email) && u.role !== 'superadmin') throw AppError('forbidden');
    if (email === u.email && (role !== u.role || p.active === false)) throw AppError('self_edit');
    // нову пошту замість старої ставлять адміністратори; свою так не міняють
    var newEmail = p.newEmail ? cleanEmail(p.newEmail) : '';
    if (p.newEmail && !newEmail) throw AppError('bad_request', 'email');
    if (newEmail === email) newEmail = '';
    if (newEmail) {
      if (email === u.email) throw AppError('self_edit');
      if (!ex || isSuperEmail(ctx, email) || isSuperEmail(ctx, newEmail)) throw AppError('forbidden');
      if (ctx.get('users', newEmail)) throw AppError('exists');
    }
    var cities = cityList(ctx);
    var nu = ex ? JSON.parse(JSON.stringify(ex)) : newUser(ctx, email, u.email);
    applyPerson(nu, p);
    nu.city = cities.indexOf(p.city) >= 0 ? p.city : '';
    nu.role = role;
    nu.requestedRole = '';
    nu.cityRequest = '';   // адміністратор щойно задав міста сам
    nu.cities = (Array.isArray(p.cities) ? p.cities : []).filter(function (c) { return cities.indexOf(c) >= 0; });
    nu.active = p.active === false ? '' : '1';
    if (isSuperEmail(ctx, email)) { nu.role = 'superadmin'; nu.active = '1'; }
    if (truthy(nu.active)) nu.archivedAt = '';
    ctx.put('users', nu);
    if (!truthy(nu.active)) revokeSessions(ctx, email);
    journal(ctx, 'userSaved', u, { details: email + ', роль: ' + nu.role + (truthy(nu.active) ? '' : ', деактивовано') });
    if (newEmail) {
      nu = moveEmail(ctx, email, newEmail, '');
      journal(ctx, 'userSaved', u, { details: 'пошту змінено: ' + email + ' → ' + newEmail });
    }
    return publicUser(nu);
  }

  /** Кого можна відправити в архів чи видалити: адміністратор — будь-кого, крім головних; директор і маркетолог — амбасадорів своїх міст. */
  function manageTarget(ctx, p, u) {
    if (!isViewer(u) && !isAdmin(u)) throw AppError('forbidden');
    var email = cleanEmail(p.email), ex = email && ctx.get('users', email);
    if (!ex) throw AppError('not_found');
    if (email === u.email || isSuperEmail(ctx, email)) throw AppError('self_edit');
    if (ex.role === 'superadmin' && u.role !== 'superadmin') throw AppError('forbidden');
    if (isViewer(u) && !ownAmbassador(ctx, u, ex)) throw AppError('forbidden');
    return ex;
  }
  function archiveUser(ctx, p, u) {
    var ex = manageTarget(ctx, p, u), nu = JSON.parse(JSON.stringify(ex));
    if (p.archive === false) { nu.archivedAt = ''; nu.active = '1'; }
    else { nu.archivedAt = ctx.nowIso(); nu.active = ''; }
    ctx.put('users', nu);
    if (p.archive !== false) revokeSessions(ctx, nu.email);
    journal(ctx, p.archive === false ? 'userRestored' : 'userArchived', u, { details: nu.email });
    return publicUser(nu);
  }
  function deleteUser(ctx, p, u) {
    var ex = manageTarget(ctx, p, u);
    ctx.all('sessions').filter(function (s) { return s.email === ex.email; }).forEach(function (s) { ctx.del('sessions', s.token); });
    ctx.del('users', ex.email);
    journal(ctx, 'userDeleted', u, { details: ex.email + (ex.fullName ? ' (' + ex.fullName + ')' : '') });
    return true;
  }

  var APP_URL = 'https://itstep-ambassadors.vercel.app/';

  /** Лист-запрошення: адміністратор шле будь-кому, директор і маркетолог — своїм амбасадорам. */
  function invite(ctx, p, u) {
    if (!isAdmin(u) && !isViewer(u)) throw AppError('forbidden');
    var t = ctx.get('users', cleanEmail(p.email)); if (!t) throw AppError('not_found');
    if (!canSee(ctx, u, t)) throw AppError('forbidden');
    if (!truthy(t.active)) throw AppError('inactive');
    if (!ctx.env.sendMail) throw AppError('mail_failed');
    try {
      ctx.env.sendMail(t.email, 'Запрошення в застосунок «Амбасадори»',
        'Вас додано в застосунок «Амбасадори».\n\n' +
        '1. Відкрийте на телефоні: ' + APP_URL + '\n' +
        '2. Увійдіть з поштою ' + t.email + ' (кнопка Google або код на пошту).\n' +
        '3. Перевірте анкету й підтвердьте згоду.\n\n' +
        'Щоб додати застосунок на головний екран: на iPhone відкрийте в Safari «Поділитися» → «На початковий екран»; на Android у меню Chrome натисніть «Встановити застосунок».');
    } catch (e) { throw AppError('mail_failed'); }
    journal(ctx, 'invited', u, { details: t.email });
    return true;
  }

  function listHolidays(ctx) {
    return ctx.all('holidays').map(function (h) { return { id: h.id, from: h.from, to: h.to, title: h.title, cities: J(h.cities, []) }; })
      .sort(function (a, b) { return a.from < b.from ? 1 : -1; });
  }
  function saveHoliday(ctx, p, u) {
    if (!isYmd(p.from) || !isYmd(p.to) || p.from > p.to) throw AppError('bad_request', 'dates');
    var cities = cityList(ctx);
    var h = { id: clean(p.id, 64) || ctx.env.uuid(), from: p.from, to: p.to, title: clean(p.title, 120) || '—',
      cities: (Array.isArray(p.cities) ? p.cities : []).filter(function (c) { return cities.indexOf(c) >= 0; }), createdBy: u.email };
    ctx.put('holidays', h);
    journal(ctx, 'holidaySaved', u, { details: h.title + ', ' + h.from + ' – ' + h.to });
    return true;
  }
  function deleteHoliday(ctx, p, u) {
    var h = ctx.get('holidays', p.id);
    if (h) { journal(ctx, 'holidayDeleted', u, { details: h.title }); ctx.del('holidays', p.id); }
    return true;
  }

  /** Докази до виправленого дня: фото чи відео, зберігаються як файли дня. */
  function saveProofs(ctx, u, date, key, proofs) {
    proofs.forEach(function (f) {
      var id = clean(f.id, 64) || ctx.env.uuid();
      if (ctx.get('files', id)) return;
      var video = f.kind === 'video';
      var mime = clean(f.mime, 80) || (video ? 'video/mp4' : 'image/jpeg');
      var ext = clean(f.name, 120).split('.').pop();
      if (!ext || ext.length > 5) ext = video ? 'mp4' : 'jpg';
      var fileName = (date + ' доказ ' + (video ? 'відео' : 'фото') + ' ' + id.slice(0, 4) + '.' + ext).replace(/[\\\/:*?"<>|]/g, '_');
      var driveId = ctx.env.saveFile({ path: [u.city, date, displayName(u)], name: fileName, mime: mime, base64: f.data });
      ctx.put('files', { id: id, stopId: '', shiftId: 'proof:' + key, kind: video ? 'video' : 'photo', name: fileName, mime: mime,
        size: Math.round(String(f.data).length * 3 / 4), driveId: driveId, createdAt: ctx.nowIso() });
    });
    journal(ctx, 'dayProof', u, { details: date + ': доказів ' + proofs.length });
  }

  function setDayStatus(ctx, p, u) {
    if (!isYmd(p.date)) throw AppError('bad_request', 'date');
    var self = u.role === 'ambassador';
    var target = self ? u : ctx.get('users', clean(p.email, 120).toLowerCase()); if (!target) throw AppError('not_found');
    if (!self && !canSee(ctx, u, target)) throw AppError('forbidden');
    var key = target.email + '|' + p.date, note = clean(p.note, 300);
    if (self) {
      // амбасадор правит лише свої минулі дні (до 31 дня), з поясненням; чужі правки адміністратора не чіпає
      var oldOv = ctx.get('overrides', key);
      if (p.date >= ctx.today() || p.date < addDays(ctx.today(), -31)) throw AppError('forbidden');
      if (oldOv && oldOv.by !== u.email) throw AppError('forbidden');
      if (p.status && ['worked', 'dayoff'].indexOf(p.status) < 0) throw AppError('bad_request', 'status');
      if (p.status && !note) throw AppError('bad_request', 'note');
      // «Працював(ла)» за минулий день — лише з доказом (фото чи відео); вихідний без нього
      if (p.status === 'worked') {
        var proofs = (Array.isArray(p.proofs) ? p.proofs : []).filter(function (f) { return f && f.data; }).slice(0, 6);
        if (!proofs.length) throw AppError('bad_request', 'proof');
        proofs.forEach(function (f) { if (Math.round(String(f.data).length * 3 / 4) > 30 * 1024 * 1024) throw AppError('too_large'); });
        saveProofs(ctx, u, p.date, key, proofs);
      }
    }
    if (!p.status) {
      if (ctx.get('overrides', key)) ctx.del('overrides', key);
      journal(ctx, 'dayStatus', u, { details: target.email + ' ' + p.date + ': автоматичний' }); updateReport(ctx, target.email, p.date); return true;
    }
    if (DAY_STATUSES.indexOf(p.status) < 0) throw AppError('bad_request', 'status');
    ctx.put('overrides', { key: key, email: target.email, date: p.date, status: p.status, by: u.email, at: ctx.nowIso(), note: note });
    journal(ctx, 'dayStatus', u, { details: target.email + ' ' + p.date + ': ' + (STATUS_NAMES[p.status] || p.status) + (note ? ' (' + note + ')' : '') });
    updateReport(ctx, target.email, p.date);
    return true;
  }

  // ---------- школи: єдиний каталог міста ----------
  function normName(s) { return String(s || '').toLowerCase().replace(/[«»"'’`ʼ.,]/g, '').replace(/\s+/g, ' ').trim(); }
  function schoolCities(ctx, u, p) {
    if (u.role === 'ambassador') return u.city ? [u.city] : [];
    var city = clean(p && p.city, 80);
    if (city) { assertCity(ctx, u, city); return [city]; }
    return allowedCities(ctx, u);
  }
  function cleanContacts(list) {
    return (Array.isArray(list) ? list : []).slice(0, 12).map(function (c) {
      return { name: clean(c && c.name, 120), role: clean(c && c.role, 80), phone: clean(c && c.phone, 80) };
    }).filter(function (c) { return c.name || c.phone; });
  }
  function cleanVacations(list) {
    return (Array.isArray(list) ? list : []).slice(0, 12).map(function (v) {
      return { title: clean(v && v.title, 60), from: v && v.from, to: v && v.to, plan: clean(v && v.plan, 400) };
    }).filter(function (v) { return isYmd(v.from) && isYmd(v.to) && v.from <= v.to; });
  }
  function schoolStops(ctx, schools) {
    var byId = {}, byName = {};
    schools.forEach(function (s) { byId[s.id] = s; byName[s.city + '|' + normName(s.name)] = s; });
    var res = {};
    ctx.all('stops').forEach(function (st) {
      var s = (st.schoolId && byId[st.schoolId]) || byName[st.city + '|' + normName(st.name)];
      if (s) (res[s.id] = res[s.id] || []).push(st);
    });
    ctx.all('archive').forEach(function (a) {
      var s = (a.schoolId && byId[a.schoolId]) || null;
      if (s) (res[s.id] = res[s.id] || []).push({ id: a.id, date: a.date, arrivedAt: a.date ? a.date + 'T00:00:00' : '', comment: a.result, classes: a.classes, archive: true, ambassador: a.ambassador, link: a.link, event: a.event });
    });
    return res;
  }
  function schoolView(s, stops, today) {
    var vac = J(s.vacations, []), list = stops || [], last = '';
    list.forEach(function (x) { if (x.date > last) last = x.date; });
    var onVac = vac.filter(function (v) { return v.from <= today && today <= v.to; })[0];
    return {
      id: s.id, city: s.city, name: s.name, district: s.district, address: s.address, grades: s.grades, classCount: s.classCount === '' ? null : +s.classCount,
      format: s.format, shifts: s.shifts, ways: s.ways, cooperate: s.cooperate, refusal: s.refusal, contacts: J(s.contacts, []), vacations: vac,
      note: s.note, lastVisit: last, visits: list.length, onVacation: onVac ? onVac.title || 'Канікули' : '', updatedBy: s.updatedBy, updatedAt: s.updatedAt
    };
  }
  function listSchools(ctx, p, u) {
    var cities = schoolCities(ctx, u, p), today = ctx.today();
    var rows = ctx.all('schools').filter(function (s) { return truthy(s.active) && cities.indexOf(s.city) >= 0; });
    var st = schoolStops(ctx, rows);
    return rows.map(function (s) { return schoolView(s, st[s.id], today); })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'uk', { numeric: true }); });
  }
  function getSchool(ctx, p, u) {
    var s = ctx.get('schools', clean(p.id, 64));
    if (!s || !truthy(s.active)) throw AppError('not_found');
    assertCity(ctx, u, s.city);
    var st = schoolStops(ctx, [s])[s.id] || [];
    var visits = st.sort(function (a, b) { return (a.arrivedAt || '') < (b.arrivedAt || '') ? 1 : -1; }).slice(0, 60).map(function (x) {
      if (x.archive) return { id: x.id, date: x.date, at: x.arrivedAt, who: x.ambassador || '', comment: x.comment || '', classes: x.classes === '' || isNaN(parseInt(x.classes, 10)) ? null : parseInt(x.classes, 10), archive: true, link: x.link || '', event: x.event || '' };
      var who = ctx.get('users', x.email);
      return { id: x.id, date: x.date, at: x.arrivedAt, who: who ? displayName(who) : x.email, comment: x.comment || '', classes: x.classes === '' ? null : +x.classes };
    });
    return { school: schoolView(s, st, ctx.today()), visits: visits };
  }
  var SCHOOL_LABELS = { name: 'назва', district: 'район', address: 'адреса', grades: 'класи', classCount: 'кількість класів', format: 'формат', shifts: 'зміни', ways: 'співпраця', cooperate: 'статус співпраці', refusal: 'причина відмови', contacts: 'контакти', vacations: 'канікули', note: 'примітка' };
  function fillSchool(o, p) {
    o.name = clean(p.name, 150);
    o.district = clean(p.district, 80); o.address = clean(p.address, 200); o.grades = clean(p.grades, 40);
    var n = p.classCount === '' || p.classCount === null || p.classCount === undefined ? '' : Math.floor(+p.classCount);
    o.classCount = n === '' || !isFinite(n) || n < 0 ? '' : String(Math.min(n, 200));
    o.format = clean(p.format, 60); o.shifts = clean(p.shifts, 120); o.ways = clean(p.ways, 400);
    o.cooperate = p.cooperate === 'yes' || p.cooperate === 'no' ? p.cooperate : '';
    o.refusal = o.cooperate === 'no' ? clean(p.refusal, 300) : '';
    o.contacts = JSON.stringify(cleanContacts(p.contacts)); o.vacations = JSON.stringify(cleanVacations(p.vacations));
    o.note = clean(p.note, 1000);
    return o;
  }
  function saveSchool(ctx, p, u) {
    var ex = p.id ? ctx.get('schools', clean(p.id, 64)) : null;
    var city = ex ? ex.city : (u.role === 'ambassador' ? u.city : clean(p.city, 80));
    assertCity(ctx, u, city);
    if (ex && !truthy(ex.active)) throw AppError('not_found');
    var o = fillSchool(ex ? JSON.parse(JSON.stringify(ex)) : { id: ctx.env.uuid(), city: city, active: '1', createdBy: u.email, createdAt: ctx.nowIso() }, p);
    if (!o.name) throw AppError('bad_request', 'name');
    var nn = normName(o.name);
    var dup = ctx.all('schools').filter(function (x) { return x.city === city && truthy(x.active) && x.id !== o.id && normName(x.name) === nn; })[0];
    if (dup) throw AppError('duplicate', dup.id);
    var changed = [];
    if (ex) Object.keys(SCHOOL_LABELS).forEach(function (k) { if (String(ex[k]) !== String(o[k])) changed.push(SCHOOL_LABELS[k]); });
    if (ex && !changed.length) return schoolView(ex, null, ctx.today());
    o.updatedBy = u.email; o.updatedAt = ctx.nowIso();
    ctx.put('schools', o);
    journal(ctx, ex ? 'schoolSaved' : 'schoolAdded', u, { details: o.name + (ex ? ' (' + changed.join(', ') + ')' : '') });
    return schoolView(o, null, ctx.today());
  }
  function deleteSchool(ctx, p, u) {
    var s = ctx.get('schools', clean(p.id, 64)); if (!s) return true;
    assertCity(ctx, u, s.city);
    s.active = ''; s.updatedBy = u.email; s.updatedAt = ctx.nowIso(); ctx.put('schools', s);
    journal(ctx, 'schoolDeleted', u, { details: s.name });
    return true;
  }
  /** Одноразовий імпорт шкіл зі старої таблиці: оновлює школи з тією ж назвою, решту додає. */
  function importSchools(ctx, p, u) {
    var city = clean(p.city, 80); assertCity(ctx, u, city);
    var rows = Array.isArray(p.rows) ? p.rows.slice(0, 500) : [], added = 0, updated = 0;
    var byName = {};
    ctx.all('schools').forEach(function (x) { if (x.city === city && truthy(x.active)) byName[normName(x.name)] = x; });
    rows.forEach(function (r) {
      var name = clean(r && r.name, 150); if (!name) return;
      var ex = byName[normName(name)];
      // порожні значення з імпорту не стирають те, що вже є в картці
      var rr = {};
      ['name', 'district', 'address', 'grades', 'classCount', 'format', 'shifts', 'ways', 'cooperate', 'refusal', 'note', 'contacts', 'vacations'].forEach(function (k) {
        var v = r[k], empty = v === '' || v == null || (Array.isArray(v) && !v.length);
        if (!empty) rr[k] = v;
        else if (ex) rr[k] = (k === 'contacts' || k === 'vacations') ? J(ex[k], []) : ex[k];
      });
      var o = fillSchool(ex ? JSON.parse(JSON.stringify(ex)) : { id: ctx.env.uuid(), city: city, active: '1', createdBy: u.email, createdAt: ctx.nowIso() }, rr);
      o.updatedBy = u.email; o.updatedAt = ctx.nowIso();
      ctx.put('schools', o); byName[normName(name)] = o;
      if (ex) updated++; else added++;
    });
    journal(ctx, 'schoolImported', u, { details: city + ': додано ' + added + ', оновлено ' + updated });
    return { added: added, updated: updated };
  }

  /** Імпорт візитів зі старих таблиць (архів). Повторний імпорт не дублює записи. */
  function importArchive(ctx, p, u) {
    var city = clean(p.city, 80); assertCity(ctx, u, city);
    var rows = Array.isArray(p.rows) ? p.rows.slice(0, 600) : [], added = 0, skipped = 0, linked = 0;
    var schools = ctx.all('schools').filter(function (x) { return x.city === city && truthy(x.active); });
    var byName = {}; schools.forEach(function (x) { byName[normName(x.name)] = x; });
    var seen = {}; ctx.all('archive').forEach(function (a) { if (a.city === city) seen[a.id] = 1; });
    function hash(str) { var h = 5381; for (var i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0; return h.toString(36); }
    function findSchool(name) {
      var n = normName(name); if (!n) return null;
      if (byName[n]) return byName[n];
      var nums = n.match(/\d+/g); if (!nums || nums.length !== 1) return null;
      var hit = schools.filter(function (x) { return (normName(x.name).match(/\d+/g) || []).indexOf(nums[0]) >= 0; });
      return hit.length === 1 ? hit[0] : null;
    }
    rows.forEach(function (r) {
      var school = clean(r && r.school, 200), result = clean(r && r.result, 3000), date = isYmd(r && r.date) ? r.date : '';
      if (!result && !school && !clean(r && r.event, 200)) { skipped++; return; }
      var id = 'a' + hash([city, date, clean(r.rawDate, 40), school, result.slice(0, 120), clean(r.ambassador, 100)].join('|'));
      if (seen[id]) { skipped++; return; }
      var sc = findSchool(school); if (sc) linked++;
      ctx.put('archive', { id: id, city: city, date: date, rawDate: clean(r.rawDate, 40), time: clean(r.time, 40), schoolId: sc ? sc.id : '', schoolName: school,
        event: clean(r.event, 200), result: result, link: clean(r.link, 400), classes: clean(r.classes, 80), ambassador: clean(r.ambassador, 100), importedAt: ctx.nowIso() });
      seen[id] = 1; added++;
    });
    journal(ctx, 'archiveImported', u, { details: city + ': додано ' + added + ', пропущено ' + skipped });
    return { added: added, skipped: skipped, linked: linked };
  }
  function listArchive(ctx, p, u) {
    if (u.role === 'ambassador') throw AppError('forbidden');
    var city = clean(p.city, 80); assertCity(ctx, u, city);
    return ctx.all('archive').filter(function (a) { return a.city === city; })
      .sort(function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; })
      .map(function (a) { return { id: a.id, date: a.date, rawDate: a.rawDate, time: a.time, schoolId: a.schoolId, school: a.schoolName, event: a.event, result: a.result, link: a.link, classes: a.classes, ambassador: a.ambassador }; });
  }

  function getSettings(ctx) {
    var s = settings(ctx);
    return { cities: cityList(ctx), remindAfterHours: s.remindAfterHours, startReminderTime: s.startReminderTime, autoCloseTime: s.autoCloseTime,
      corporateDomains: s.corporateDomains, emailReminders: truthy(s.emailReminders), spreadsheetUrl: ctx.env.spreadsheetUrl || '', driveUrl: ctx.env.driveUrl || '' };
  }
  function saveSettings(ctx, p, u) {
    var out = {};
    if (Array.isArray(p.cities)) {
      var cs = []; p.cities.forEach(function (c) { c = clean(c, 80); if (c && cs.indexOf(c) < 0) cs.push(c); });
      if (!cs.length) throw AppError('bad_request', 'cities');
      out.cities = JSON.stringify(cs);
    }
    if (p.remindAfterHours !== undefined) { var h = +p.remindAfterHours; if (!(h >= 1 && h <= 16)) throw AppError('bad_request', 'remindAfterHours'); out.remindAfterHours = String(h); }
    if (p.startReminderTime !== undefined) { if (!isHm(p.startReminderTime)) throw AppError('bad_request', 'startReminderTime'); out.startReminderTime = p.startReminderTime; }
    if (p.autoCloseTime !== undefined) { if (!isHm(p.autoCloseTime)) throw AppError('bad_request', 'autoCloseTime'); out.autoCloseTime = p.autoCloseTime; }
    if (p.corporateDomains !== undefined) out.corporateDomains = clean(p.corporateDomains, 300).toLowerCase();
    if (p.emailReminders !== undefined) out.emailReminders = p.emailReminders ? '1' : '';
    for (var k in out) ctx.put('settings', { key: k, value: out[k] });
    ctx._settings = null;
    journal(ctx, 'settingsSaved', u, { details: Object.keys(out).join(', ') });
    return getSettings(ctx);
  }

  function listLogins(ctx, p) {
    var rows = ctx.all('logins'); var n = Math.min(1000, +p.limit || 300);
    return rows.slice(-n).reverse().map(function (r) { return { at: r.at, event: r.event, email: r.email, googleName: r.googleName, fullName: r.fullName, city: r.city, role: r.role, corporate: truthy(r.corporate), device: r.device }; });
  }

  // ---------- гейміфікація: бали, рівні, бейджі, кубки ----------
  var LEVEL_AT = [0, 40, 120, 260, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000];
  var AMB_BADGES = [
    ['days', [1, 10, 30, 100]], ['streak', [3, 7, 14, 30]], ['stops', [5, 30, 100, 300]], ['km', [10, 50, 200, 500]],
    ['hours', [10, 50, 150, 400]], ['photos', [10, 50, 150, 500]], ['audio', [5, 25, 75, 200]], ['schools', [3, 10, 25, 60]],
    ['classes', [10, 50, 200, 600]], ['notes', [5, 30, 100, 300]], ['full', [5, 25, 75, 200]], ['team', [1, 4, 10, 25]],
    ['comebacks', [1, 2, 4, 8]], ['perfectWeeks', [1, 4, 10, 25]], ['pioneer', [1, 5, 15, 40]], ['kudosGot', [3, 10, 30, 80]], ['kudosGiven', [5, 20, 50, 120]], ['duels', [1, 3, 6, 12]], ['seasons', [1, 2, 3, 4]], ['potw', [1, 2, 4, 8]]
  ];
  var KUDOS_STICKERS = ['flame', 'star', 'trophy', 'target', 'shield', 'check'];
  var TOTEM_AT = [0, 300, 1000, 2500, 5000, 9000, 15000, 25000];
  function stepInfo(pts, arr) { var i = 0; while (i + 1 < arr.length && pts >= arr[i + 1]) i++; return { n: i + 1, from: arr[i], next: i + 1 < arr.length ? arr[i + 1] : null }; }
  function quarterOf(ymd) { var y = +ymd.slice(0, 4), q = Math.floor((+ymd.slice(5, 7) - 1) / 3), m1 = q * 3 + 1; return { key: y + '-Q' + (q + 1), from: y + '-' + ('0' + m1).slice(-2) + '-01', to: y + '-' + ('0' + (m1 + 2)).slice(-2) + '-31' }; }
  var LEAD_BADGES = [['users', [1, 5, 15, 30]], ['schoolsEdit', [3, 15, 50, 150]], ['fixes', [3, 15, 50, 150]], ['teamDays', [20, 100, 300, 800]], ['teamStops', [50, 300, 1000, 3000]], ['challenges', [1, 4, 10, 25]]];
  var MONTH_GOAL = 15;

  function levelInfo(pts) {
    var i = 0; while (i + 1 < LEVEL_AT.length && pts >= LEVEL_AT[i + 1]) i++;
    return { n: i + 1, from: LEVEL_AT[i], next: i + 1 < LEVEL_AT.length ? LEVEL_AT[i + 1] : null };
  }
  function tierOf(value, tiers) { var n = 0; tiers.forEach(function (x) { if (value >= x) n++; }); return n; }

  /** Підсумки однієї людини за період (або за весь час, якщо from/to порожні). */
  function ambTotals(shs, sts, media, nowMs, from, to) {
    function inR(r) { return (!from || r.date >= from) && (!to || r.date <= to); }
    var days = {}, ms0 = 0, dist = 0, photos = 0, audio = 0, schools = {}, classes = 0, notes = 0, nstops = 0, full = 0;
    function addMedia(id) { var c = media[id]; if (c) { photos += c.photo; audio += c.audio; } }
    shs.filter(inR).forEach(function (s) { days[s.date] = 1; ms0 += workedMs(s, nowMs); dist += +s.distanceM || 0; addMedia(s.id); });
    sts.filter(inR).forEach(function (s) {
      nstops++; if (s.schoolId) schools[s.schoolId] = 1; classes += +s.classes || 0;
      var hasNote = String(s.comment || '').trim().length >= 3, mc = media[s.id];
      if (hasNote) notes++;
      if (hasNote && mc && mc.photo > 0 && mc.audio > 0) full++;
      addMedia(s.id);
    });
    var km = Math.floor(dist / 1000);
    var dn = Object.keys(days).length;
    return {
      dayMap: days, days: dn, hours: Math.floor(ms0 / 3600000), km: km, stops: nstops, photos: photos, audio: audio,
      schools: Object.keys(schools).length, classes: classes, notes: notes, full: full,
      points: dn * 10 + nstops * 3 + photos + audio * 2 + km + notes + full * 3
    };
  }

  /** Серія робочих днів поспіль: вихідні, відпустки й неробочі дні серію не рвуть.
      Щит: один пропущений робочий день на місяць серію теж не рве. */
  function streaks(ctx, u, days, today) {
    var first = Object.keys(days).sort()[0]; if (!first) return { cur: 0, best: 0, shield: true, saved: false };
    if (first < addDays(today, -400)) first = addDays(today, -400);
    var offs = {}; ctx.all('daysOff').forEach(function (o) { if (o.email === u.email) offs[o.date] = 1; });
    var hols = cityHolidays(ctx, u.city, first, today), cur = 0, best = 0, used = {};
    for (var d = first; d <= today; d = addDays(d, 1)) {
      if (days[d]) { cur++; if (cur > best) best = cur; }
      else if (isWeekend(d) || offs[d] || holidayIn(hols, d) || d === today) { /* серію не рве */ }
      else if (cur > 0 && !used[d.slice(0, 7)]) used[d.slice(0, 7)] = 1;
      else cur = 0;
    }
    var mo = today.slice(0, 7);
    return { cur: cur, best: best, shield: !used[mo], saved: !!used[mo] };
  }

  // ---------- тижневий виклик міста ----------
  var CHALLENGE_METRICS = ['visits', 'full', 'days'];
  function weekStart(ymd) { var w = weekday(ymd); return addDays(ymd, -((w + 6) % 7)); }
  function challengeKey(city, from) { return 'challenge:' + city + ':' + from; }
  function challengeValue(metric, list, totalsFor, from, to) {
    var v = 0;
    list.forEach(function (x) { var tt = totalsFor(x.email, from, to); v += metric === 'full' ? tt.full : metric === 'days' ? tt.days : tt.stops; });
    return v;
  }

  function setChallenge(ctx, p, u) {
    if (!isViewer(u) && !isAdmin(u)) throw AppError('forbidden');
    var city = clean(p.city, 80); assertCity(ctx, u, city);
    var metric = String(p.metric || ''), goal = Math.floor(+p.goal);
    if (CHALLENGE_METRICS.indexOf(metric) < 0 || !(goal >= 1 && goal <= 5000)) throw AppError('bad_request', 'challenge');
    var from = weekStart(ctx.today());
    ctx.put('settings', { key: challengeKey(city, from), value: JSON.stringify({ metric: metric, goal: goal, by: u.email }) });
    ctx._settings = null;
    journal(ctx, 'challengeSet', u, { city: city, details: metric + ' ' + goal });
    return { ok: true };
  }

  function achievements(ctx, p, u) {
    var today = ctx.today(), nowMs = ctx.env.now().getTime(), month = today.slice(0, 7);
    var media = mediaCounts(ctx), shiftsBy = {}, stopsBy = {}, users = ctx.all('users');
    ctx.all('shifts').forEach(function (s) { (shiftsBy[s.email] = shiftsBy[s.email] || []).push(s); });
    ctx.all('stops').forEach(function (s) { (stopsBy[s.email] = stopsBy[s.email] || []).push(s); });
    function totalsFor(email, from, to) { return ambTotals(shiftsBy[email] || [], stopsBy[email] || [], media, nowMs, from, to); }
    function cityPeopleList(city) {
      return users.filter(function (x) { return x.role === 'ambassador' && !x.requestedRole && x.city === city && (truthy(x.active) || shiftsBy[x.email]); });
    }
    var kudosAll = ctx.all('kudos'), userBy = {}; users.forEach(function (x) { userBy[x.email] = x; });
    /** Бали підтримки: отримав +2, надіслав +1. */
    function kp(email, from, to) { var n = 0; kudosAll.forEach(function (k) { if ((from && k.date < from) || (to && k.date > to)) return; if (k.to === email) n += 2; if (k.from === email) n += 1; }); return n; }
    function boardFor(city, from, to) {
      var rows = cityPeopleList(city).map(function (x) {
        var tt = totalsFor(x.email, from, to);
        return { email: x.email, name: displayName(x), avatar: x.avatar || '', gender: x.gender || guessGender(x.middleName), points: tt.points + kp(x.email, from, to), days: tt.days, stops: tt.stops };
      }).sort(function (a, b) { return b.points - a.points || a.name.localeCompare(b.name); });
      rows.forEach(function (r, i) { r.rank = i + 1; });
      return rows;
    }
    var out = { role: u.role, today: today, month: month, goal: MONTH_GOAL };
    // чужий профіль: бачать усі зі свого міста (керівники: зі своїх міст); лише бали, бейджі, кубки, без контактів
    var subj = u, viewing = false, wanted = String(p.email || '').toLowerCase().trim();
    if (wanted && wanted !== u.email) {
      var tg = users.filter(function (x) { return x.email === wanted; })[0];
      if (!tg || tg.role !== 'ambassador' || tg.requestedRole || (!isAdmin(u) && allowedCities(ctx, u).indexOf(tg.city) < 0)) throw AppError('forbidden');
      subj = tg; viewing = true;
    }
    var weekFrom = weekStart(today), settingRows = ctx.all('settings');
    function challengeFor(city) {
      var list = cityPeopleList(city), row = settingRows.filter(function (r) { return r.key === challengeKey(city, weekFrom); })[0], cfg = row ? J(row.value, null) : null, auto = false;
      if (!cfg) { cfg = { metric: 'visits', goal: Math.max(10, list.length * 8) }; auto = true; }
      var value = challengeValue(cfg.metric, list, totalsFor, weekFrom, today), left = addDays(weekFrom, 6) >= today ? Math.round((new Date(addDays(weekFrom, 6) + 'T12:00:00Z') - new Date(today + 'T12:00:00Z')) / 864e5) : 0;
      return { city: city, metric: cfg.metric, goal: cfg.goal, value: value, from: weekFrom, to: addDays(weekFrom, 6), daysLeft: left, auto: auto, done: value >= cfg.goal };
    }
    /** Скільки тижневих викликів директорів місто вже виконало (повні минулі тижні). */
    function challengeDone(city) {
      var n = 0, list = cityPeopleList(city);
      settingRows.forEach(function (r) {
        var pre = 'challenge:' + city + ':'; if (r.key.indexOf(pre) !== 0) return;
        var from = r.key.slice(pre.length); if (from >= weekFrom) return;
        var cfg = J(r.value, null); if (!cfg) return;
        if (challengeValue(cfg.metric, list, totalsFor, from, addDays(from, 6)) >= cfg.goal) n++;
      });
      return n;
    }
    var mFrom = month + '-01', mTo = month + '-31';

    // ---------- командні режими міста: дуелі, тотем, сезон, фото тижня, стрічка підтримки ----------
    var avgMemo = {};
    function cityWeekAvg(city, from) {
      var k = city + '|' + from; if (avgMemo[k] !== undefined) return avgMemo[k];
      var list = cityPeopleList(city), v = 0, to = addDays(from, 6);
      list.forEach(function (x) { v += totalsFor(x.email, from, to).points + kp(x.email, from, to); });
      return (avgMemo[k] = list.length ? Math.round(v / list.length * 10) / 10 : 0);
    }
    function duelFor(city, from) {
      var cs = cityList(ctx).filter(function (c) { return cityPeopleList(c).length > 0; }).sort(function (a, b) { return a.localeCompare(b); }), n = cs.length;
      if (n < 2 || cs.indexOf(city) < 0) return null;
      var r = Math.floor(new Date(from + 'T12:00:00Z').getTime() / (7 * 864e5)) % n, rot = cs.slice(r).concat(cs.slice(0, r));
      for (var i = 0; i + 1 < rot.length; i += 2) {
        if (rot[i] === city || rot[i + 1] === city) { var opp = rot[i] === city ? rot[i + 1] : rot[i]; return { opp: opp, mine: cityWeekAvg(city, from), theirs: cityWeekAvg(opp, from) }; }
      }
      return null;
    }
    function duelWins(city) {
      var w = 0; for (var i = 1; i <= 8; i++) { var d = duelFor(city, addDays(weekFrom, -7 * i)); if (d && d.mine > 0 && d.mine > d.theirs) w++; }
      return w;
    }
    function potwRows(city) { var pre = 'potw:' + city + ':'; return settingRows.filter(function (r) { return r.key.indexOf(pre) === 0; }).sort(function (a, b) { return a.key < b.key ? 1 : -1; }); }
    function cityExtras(city) {
      var o = {}; if (!city) return o;
      var d = duelFor(city, weekFrom);
      if (d) { d.from = weekFrom; d.to = addDays(weekFrom, 6); d.daysLeft = Math.max(0, Math.round((new Date(d.to + 'T12:00:00Z') - new Date(today + 'T12:00:00Z')) / 864e5)); d.wins = duelWins(city); o.duel = d; }
      var tot = 0; cityPeopleList(city).forEach(function (x) { tot += totalsFor(x.email).points + kp(x.email); });
      var ti = stepInfo(tot, TOTEM_AT); ti.pts = tot; o.totem = ti;
      var q = quarterOf(today), sb = boardFor(city, q.from, q.to);
      o.season = { key: q.key, top: sb.slice(0, 5), total: sb.length };
      var pr = potwRows(city)[0]; if (pr) { var pc = J(pr.value, null); if (pc) o.potw = { file: pc.file, name: pc.name || '', week: pr.key.split(':')[2], current: pr.key.split(':')[2] === weekFrom }; }
      o.kudos = kudosAll.filter(function (k) { var t2 = userBy[k.to]; return t2 && t2.city === city; }).slice(-8).reverse().map(function (k) { var a = userBy[k.from], b = userBy[k.to]; return { from: a ? displayName(a) : '', to: b ? displayName(b) : '', sticker: k.sticker, date: k.date }; });
      return o;
    }

    // рейтинг міст за місяць: його бачать усі
    out.cities = cityList(ctx).map(function (c) {
      var list = boardFor(c, mFrom, mTo), pts = 0, dd = 0; list.forEach(function (r) { pts += r.points; dd += r.days; });
      return { city: c, points: pts, days: dd, people: list.length };
    }).sort(function (a, b) { return b.points - a.points || a.city.localeCompare(b.city); });

    if (subj.role === 'ambassador') {
      var all = totalsFor(subj.email), st = streaks(ctx, subj, all.dayMap, today), mt = totalsFor(subj.email, mFrom, mTo), td = totalsFor(subj.email, today, today);
      var ex = cityExtras(subj.city), firstBy = {}, rare = { comebacks: 0, perfectWeeks: 0, pioneer: 0 };
      Object.keys(ex).forEach(function (k) { out[k] = ex[k]; });
      var dk = Object.keys(all.dayMap).sort(), wk = {};
      dk.forEach(function (d0, i) { if (i && (new Date(d0 + 'T12:00:00Z') - new Date(dk[i - 1] + 'T12:00:00Z')) / 864e5 >= 14) rare.comebacks++; var w0 = weekStart(d0); if (!isWeekend(d0)) { wk[w0] = wk[w0] || {}; wk[w0][d0] = 1; } });
      Object.keys(wk).forEach(function (w0) { if (Object.keys(wk[w0]).length >= 5) rare.perfectWeeks++; });
      ctx.all('stops').forEach(function (s0) { if (!s0.schoolId) return; var f0 = firstBy[s0.schoolId]; if (!f0 || ms(s0.arrivedAt) < ms(f0.arrivedAt)) firstBy[s0.schoolId] = s0; });
      Object.keys(firstBy).forEach(function (k) { if (firstBy[k].email === subj.email) rare.pioneer++; });
      var kGot = kudosAll.filter(function (k) { return k.to === subj.email; }).length, kGiven = kudosAll.filter(function (k) { return k.from === subj.email; }).length;
      var potwWon = settingRows.filter(function (r) { return r.key.indexOf('potw:') === 0 && (J(r.value, {}) || {}).email === subj.email; }).length;
      // сезони (квартали): місце в місті за повні попередні квартали
      var seasonList = [], seasonGold = 0, qd = quarterOf(today).from;
      for (var qi = 0; qi < 4; qi++) {
        var qprev = quarterOf(addDays(qd, -1)); qd = qprev.from;
        var qb = boardFor(subj.city, qprev.from, qprev.to), qm = qb.filter(function (r) { return r.email === subj.email; })[0];
        if (qm && qm.points > 0) { seasonList.push({ key: qprev.key, rank: qm.rank, total: qb.length, points: qm.points }); if (qm.rank === 1) seasonGold++; }
      }
      out.seasons = { gold: seasonGold, list: seasonList };
      out.kudosStat = { got: kGot, given: kGiven, left: Math.max(0, 5 - kudosAll.filter(function (k) { return k.from === u.email && k.date === today; }).length) };
      var vals = { comebacks: rare.comebacks, perfectWeeks: rare.perfectWeeks, pioneer: rare.pioneer, kudosGot: kGot, kudosGiven: kGiven, duels: out.duel ? out.duel.wins : 0, seasons: seasonGold, potw: potwWon, days: all.days, streak: st.best, stops: all.stops, km: all.km, hours: all.hours, photos: all.photos, audio: all.audio, schools: all.schools, classes: all.classes, notes: all.notes, full: all.full, team: challengeDone(subj.city) };
      out.kind = 'amb'; out.city = subj.city;
      if (viewing) out.who = { email: subj.email, name: displayName(subj), avatar: subj.avatar || '', gender: subj.gender || guessGender(subj.middleName), city: subj.city };
      var kAll = kp(subj.email); out.points = all.points + kAll; out.level = levelInfo(out.points); out.streak = st;
      out.badges = AMB_BADGES.map(function (b) { return { id: b[0], value: vals[b[0]], tiers: b[1], tier: tierOf(vals[b[0]], b[1]) }; });
      out.monthStat = { days: mt.days, points: mt.points + kp(subj.email, mFrom, mTo), kudos: kudosAll.filter(function (k) { return k.to === subj.email && k.date >= mFrom && k.date <= mTo; }).length, stops: mt.stops, full: mt.full, fullPct: mt.stops ? Math.round(mt.full / mt.stops * 100) : 0 };
      out.challenge = challengeFor(subj.city); out.view = viewing;
      out.quests = [
        { id: 'shift', done: td.days >= 1, value: Math.min(td.days, 1), goal: 1 },
        { id: 'stops', done: td.stops >= 3, value: Math.min(td.stops, 3), goal: 3 },
        { id: 'photo', done: td.photos >= 1, value: Math.min(td.photos, 1), goal: 1 },
        { id: 'note', done: td.notes >= 1, value: Math.min(td.notes, 1), goal: 1 }
      ];
      var board = boardFor(subj.city, mFrom, mTo);
      out.board = board.slice(0, 10);
      var me = board.filter(function (r) { return r.email === subj.email; })[0];
      out.me = me ? { rank: me.rank, total: board.length } : null;
      if (me && out.board.indexOf(me) < 0) out.board.push(me);
      // кубки: перше місце в місті за повні попередні місяці (12 місяців)
      var gold = 0, podium = 0, firstDay = Object.keys(all.dayMap).sort()[0] || '', mm = month;
      for (var i = 0; i < 12 && firstDay; i++) {
        mm = addDays(mm + '-01', -1).slice(0, 7);
        if (mm < firstDay.slice(0, 7)) break;
        var bd = boardFor(subj.city, mm + '-01', mm + '-31'), mine = bd.filter(function (r) { return r.email === subj.email; })[0];
        if (mine && mine.points > 0) { if (mine.rank === 1) gold++; if (mine.rank <= 3) podium++; }
      }
      out.cups = { gold: gold, podium: podium };
      return out;
    }

    // керівники: бали за роботу з командою, каталогом і виправленнями
    var cities = allowedCities(ctx, u), team = users.filter(function (x) { return x.role === 'ambassador' && !x.requestedRole && (isAdmin(u) || cities.indexOf(x.city) >= 0); });
    var teamDays = 0, teamStops = 0;
    team.forEach(function (x) { var tt = totalsFor(x.email); teamDays += tt.days; teamStops += tt.stops; });
    var lv = {
      users: users.filter(function (x) { return x.createdBy === u.email; }).length,
      challenges: settingRows.filter(function (r) { return r.key.indexOf('challenge:') === 0 && (J(r.value, {}) || {}).by === u.email; }).length,
      schoolsEdit: ctx.all('schools').filter(function (x) { return x.updatedBy === u.email || x.createdBy === u.email; }).length,
      fixes: ctx.all('overrides').filter(function (x) { return x.by === u.email; }).length,
      teamDays: teamDays, teamStops: teamStops
    };
    var pts = lv.users * 5 + lv.schoolsEdit * 2 + lv.fixes * 2 + lv.teamDays + Math.floor(lv.teamStops / 2) + lv.challenges * 3;
    out.kind = 'lead'; out.points = pts; out.level = levelInfo(pts);
    out.badges = LEAD_BADGES.map(function (b) { return { id: b[0], value: lv[b[0]], tiers: b[1], tier: tierOf(lv[b[0]], b[1]) }; });
    var city = clean(p.city, 80); if (!city || (!isAdmin(u) && cities.indexOf(city) < 0)) city = cities[0] || '';
    out.city = city;
    var cb = city ? boardFor(city, mFrom, mTo) : [];
    out.board = cb.slice(0, 10);
    var tdays = 0; cb.forEach(function (r) { tdays += r.days; });
    out.challenge = city ? challengeFor(city) : null;
    out.team = { city: city, people: cb.length, days: tdays, goal: cb.length * MONTH_GOAL };
    out.allowedCities = cities;
    var lex = cityExtras(city); Object.keys(lex).forEach(function (k) { out[k] = lex[k]; });
    return out;
  }

  // ---------- підтримка між колегами, фото тижня ----------
  function sendKudos(ctx, p, u) {
    var to = cleanEmail(p.to), sticker = String(p.sticker || '');
    if (KUDOS_STICKERS.indexOf(sticker) < 0 || !to || to === u.email) throw AppError('bad_request', 'kudos');
    var tg = ctx.get('users', to);
    if (!tg || tg.role !== 'ambassador' || tg.requestedRole || (!isAdmin(u) && allowedCities(ctx, u).indexOf(tg.city) < 0)) throw AppError('forbidden');
    var today = ctx.today(), mine = ctx.all('kudos').filter(function (k) { return k.from === u.email && k.date === today; });
    if (mine.length >= 5) throw AppError('limit', 'kudos');
    if (mine.some(function (k) { return k.to === to; })) throw AppError('limit', 'kudos');
    ctx.put('kudos', { id: ctx.env.uuid(), from: u.email, to: to, sticker: sticker, date: today, at: ctx.nowIso() });
    return { ok: true, left: 4 - mine.length };
  }
  function potwSrc(ctx, f) { return f.stopId ? ctx.get('stops', f.stopId) : (String(f.shiftId).indexOf('proof:') === 0 ? null : ctx.get('shifts', f.shiftId)); }
  function potwCandidates(ctx, p, u) {
    if (!isViewer(u) && !isAdmin(u)) throw AppError('forbidden');
    var city = clean(p.city, 80); assertCity(ctx, u, city);
    var limit = ctx.env.now().getTime() - 14 * 864e5, out = [], fs = ctx.all('files');
    for (var i = fs.length - 1; i >= 0 && out.length < 12; i--) {
      var f = fs[i]; if (f.kind !== 'photo' || ms(f.createdAt) < limit) continue;
      var src = potwSrc(ctx, f); if (!src || src.city !== city) continue;
      var ow = ctx.get('users', src.email);
      out.push({ id: f.id, email: src.email, name: displayName(ow), date: src.date });
    }
    return out;
  }
  function potwSet(ctx, p, u) {
    if (!isViewer(u) && !isAdmin(u)) throw AppError('forbidden');
    var city = clean(p.city, 80); assertCity(ctx, u, city);
    var f = ctx.get('files', clean(p.fileId, 64)); if (!f || f.kind !== 'photo') throw AppError('not_found');
    var src = potwSrc(ctx, f); if (!src || src.city !== city) throw AppError('forbidden');
    var ow = ctx.get('users', src.email);
    ctx.put('settings', { key: 'potw:' + city + ':' + weekStart(ctx.today()), value: JSON.stringify({ file: f.id, email: src.email, name: displayName(ow), by: u.email }) });
    ctx._settings = null;
    journal(ctx, 'potwSet', u, { city: city, details: displayName(ow) });
    return { ok: true };
  }
  function potwFile(ctx, p, u) {
    var id = clean(p.id, 64), hit = null;
    ctx.all('settings').forEach(function (r) { if (r.key.indexOf('potw:') === 0 && (J(r.value, {}) || {}).file === id) hit = r.key.split(':')[1]; });
    if (!hit || (!isAdmin(u) && allowedCities(ctx, u).indexOf(hit) < 0)) throw AppError('forbidden');
    var f = ctx.get('files', id); if (!f) throw AppError('not_found');
    var data = ctx.env.readFile(f.driveId); if (!data) throw AppError('not_found');
    return { id: f.id, mime: f.mime, name: f.name, base64: data };
  }

  // ---------- routing ----------
  var ACTIONS = {
    login:        { pub: true, fn: login },
    requestCode:  { pub: true, fn: requestCode },
    loginCode:    { pub: true, fn: loginCode },
    changeEmail:  { incomplete: true, fn: changeEmail },
    bootstrap:    { incomplete: true, fn: bootstrap },
    saveProfile:  { incomplete: true, fn: saveProfile },
    setLang:      { incomplete: true, fn: setLang },
    setAvatar:    { fn: setAvatar },
    achievements: { fn: achievements },
    setChallenge: { fn: setChallenge },
    sendKudos:    { fn: sendKudos },
    potwCandidates: { fn: potwCandidates },
    potwSet:      { fn: potwSet },
    potwFile:     { fn: potwFile },
    clientEvent:  { incomplete: true, fn: clientEvent },
    logout:       { incomplete: true, fn: logout },
    syncShift:    { role: 'ambassador', fn: syncShift },
    addTrack:     { role: 'ambassador', fn: addTrack },
    syncStop:     { role: 'ambassador', fn: syncStop },
    uploadFile:   { role: 'ambassador', fn: uploadFile },
    noteMedia:    { role: 'ambassador', fn: noteMedia },
    setDayOff:    { role: 'ambassador', fn: setDayOff },
    feed:         { fn: feed },
    day:          { fn: day },
    overview:     { fn: overview },
    cityStats:    { fn: cityStats },
    person:       { fn: person },
    getFile:      { fn: getFile },
    listHolidays: { fn: listHolidays },
    listUsers:    { fn: listUsers },
    decideDirector:{ admin: true, fn: decideDirector },
    decideCity:   { admin: true, fn: decideCity },
    requestCity:  { fn: requestCity },
    saveUser:     { fn: saveUser },
    archiveUser:  { fn: archiveUser },
    deleteUser:   { fn: deleteUser },
    saveHoliday:  { admin: true, fn: saveHoliday },
    deleteHoliday:{ admin: true, fn: deleteHoliday },
    setDayStatus: { fn: setDayStatus },
    invite:       { fn: invite },
    getSettings:  { admin: true, fn: getSettings },
    saveSettings: { admin: true, fn: saveSettings },
    listLogins:   { admin: true, fn: listLogins },
    listSchools:  { fn: listSchools },
    getSchool:    { fn: getSchool },
    saveSchool:   { fn: saveSchool },
    deleteSchool: { admin: true, fn: deleteSchool },
    importSchools:{ admin: true, fn: importSchools },
    importArchive:{ admin: true, fn: importArchive },
    listArchive:  { fn: listArchive }
  };
  var READ_ONLY = ['bootstrap', 'feed', 'day', 'overview', 'cityStats', 'person', 'getFile', 'potwCandidates', 'potwFile', 'listHolidays', 'listUsers', 'getSettings', 'listLogins', 'listSchools', 'getSchool', 'listArchive'];

  function handleRequest(req, env) {
    try {
      req = req || {};
      SUPERS = (env.superadmins || []).map(function (e) { return String(e).toLowerCase().trim(); });
      BOSSES = (env.bosses || []).map(function (e) { return String(e).toLowerCase().trim(); });
      var a = ACTIONS[req.action];
      if (!a) throw AppError('unknown_action');
      var ctx = new Ctx(env), user = null, session = null;
      if (!a.pub) {
        var r = auth(ctx, req.token); user = r.user; session = r.session;
        if (!a.incomplete && needsProfile(user)) throw AppError('profile_required');
        if (!a.incomplete && user.requestedRole) throw AppError('pending_approval');
        if (a.admin && !isAdmin(user)) throw AppError('forbidden');
        if (a.role && user.role !== a.role) throw AppError('forbidden');
      }
      return { ok: true, data: a.fn(ctx, req.payload || {}, user, session, req) };
    } catch (e) {
      return { ok: false, error: e.code || 'server_error', message: String((e && e.message) || e) };
    }
  }

  // ---------- періодичне завдання: автозавершення, нагадування ----------
  function cron(env) {
    var ctx = new Ctx(env), s = settings(ctx), today = ctx.today(), nowHm = ctx.nowHm(), now = env.now().getTime();
    var report = { autoClosed: 0, mails: 0 };
    ctx.all('shifts').forEach(function (sh) {
      if (sh.endedAt) return;
      var due = sh.date < today || (sh.date === today && nowHm >= s.autoCloseTime);
      if (due) {
        var c = JSON.parse(JSON.stringify(sh));
        var end = Math.max(ms(c.startedAt), ms(c.lastPointAt), ms(c.updatedAt));
        var endIso = new Date(end).toISOString();
        var pauses = J(c.pauses, []); pauses.forEach(function (x) { if (!x.to) x.to = endIso; });
        c.pauses = pauses; c.endedAt = endIso; c.autoClosed = '1'; c.updatedAt = ctx.nowIso();
        ctx.put('shifts', c); report.autoClosed++;
        var who = ctx.get('users', c.email);
        if (who) { journal(ctx, 'autoClose', who, { at: endIso }); updateReport(ctx, c.email, c.date); }
        return;
      }
      if (truthy(s.emailReminders) && env.sendMail && !truthy(sh.reminded) && workedMs(sh, now) >= (+s.remindAfterHours || 5) * 36e5) {
        var c2 = JSON.parse(JSON.stringify(sh)); c2.reminded = '1'; ctx.put('shifts', c2);
        env.sendMail(sh.email, 'Нагадування: завершіть зміну', 'Ваша зміна триває вже понад ' + s.remindAfterHours + ' год. Якщо роботу завершено, натисніть «Завершити роботу» в застосунку.');
        report.mails++;
      }
    });
    if (truthy(s.emailReminders) && env.sendMail && !isWeekend(today) && nowHm >= s.startReminderTime && s.lastStartReminder !== today) {
      ctx.put('settings', { key: 'lastStartReminder', value: today });
      cityList(ctx).forEach(function (city) {
        var ix = buildIndex(ctx, city, today, today, null);
        cityPeople(ctx, city, ix).forEach(function (u) {
          if (statusOf(ctx, ix, u, today).status === 'pending') {
            env.sendMail(u.email, 'Нагадування: зміна ще не розпочата', 'Сьогодні зміну ще не розпочато. Якщо у вас вихідний, позначте це в застосунку кнопкою «У мене вихідний».');
            report.mails++;
          }
        });
      });
    }
    return report;
  }

  return {
    TABLES: TABLES, DEFAULT_SETTINGS: DEFAULT_SETTINGS, READ_ONLY: READ_ONLY,
    handleRequest: handleRequest, cron: cron, addDays: addDays
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AppCore;
