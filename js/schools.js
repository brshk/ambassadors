// Каталог шкіл міста: список, картка, редагування, вибір у зупинці, імпорт зі старої таблиці, Excel.
import { t } from './i18n.js';
import { call, peek } from './api.js';
import { $, $$, esc, fmtDate, toast, modal, confirmDialog, errText } from './util.js';
import { icon } from './icons.js';
import { downloadXlsx } from './xlsx.js';

const phoneHref = p => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
const mapHref = s => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([s.address, s.city].filter(Boolean).join(', ') || s.name);
const coopChip = s => s.cooperate === 'yes' ? `<span class="chip ok">${esc(t('schoolYes'))}</span>` : s.cooperate === 'no' ? `<span class="chip bad">${esc(t('schoolNo'))}</span>` : '';

export function listPayload(city) { return city ? { city } : {}; }
export async function loadSchools(city) {
  return call('listSchools', listPayload(city));
}

export function schoolsRows(list) {
  const head = ['Школа', 'Район', 'Адреса', 'Класи', 'Кількість класів', 'Формат', 'Зміни', 'Співпрацюємо', 'Причина відмови', 'Контакти', 'Канікули', 'Останній візит', 'Візитів', 'Примітка'];
  return [head, ...list.map(s => [s.name, s.district, s.address, s.grades, s.classCount ?? '', s.format, s.shifts,
    s.cooperate === 'yes' ? 'Так' : s.cooperate === 'no' ? 'Ні' : '', s.refusal,
    s.contacts.map(c => [c.name, c.role, c.phone].filter(Boolean).join(', ')).join('\n'),
    s.vacations.map(v => `${v.title ? v.title + ': ' : ''}${v.from} – ${v.to}${v.plan ? ' (' + v.plan + ')' : ''}`).join('\n'), s.lastVisit, s.visits, s.note])];
}

/** Малює каталог усередині box. opts: { city, canDelete, canImport, onStop(school), picked } */
export function mountSchools(box, opts) {
  const st = { list: [], q: '', filter: 'all', sel: opts.selected || '', visits: null };
  const city = opts.city || '';
  const payload = listPayload(city);
  box.innerHTML = '<div class="spinner"></div>';

  const filtered = () => {
    const q = st.q.trim().toLowerCase();
    return st.list.filter(s => (st.filter === 'all' || s.cooperate === st.filter) &&
      (!q || [s.name, s.address, s.district, s.contacts.map(c => c.name + ' ' + c.phone).join(' ')].join(' ').toLowerCase().includes(q)));
  };

  function listHtml() {
    const rows = filtered();
    if (!st.list.length) return `<p class="muted">${esc(t('schoolEmpty'))}</p>`;
    if (!rows.length) return `<p class="muted">${esc(t('schoolNone'))}</p>`;
    return `<ul class="sch-items">${rows.map(s => `<li><button type="button" class="sch-item ${s.id === st.sel ? 'on' : ''}" data-id="${esc(s.id)}">
      <span class="sch-name">${esc(s.name)}</span>
      <span class="muted small">${esc([s.grades && s.grades + ' кл.', s.address].filter(Boolean).join(' · '))}</span>
      <span class="row wrap gap sch-tags">${coopChip(s)}${s.onVacation ? `<span class="chip warn">${esc(t('schoolOnVac', { title: s.onVacation }))}</span>` : ''}${s.lastVisit ? `<span class="chip">${esc(fmtDate(s.lastVisit, { day: 'numeric', month: 'short' }))}</span>` : ''}</span>
    </button></li>`).join('')}</ul>`;
  }

  function cardHtml() {
    const s = st.list.find(x => x.id === st.sel);
    if (!s) return `<div class="sch-empty muted">${icon('school')}<p>${esc(t('pickTitle'))}</p></div>`;
    const info = (label, val) => val ? `<div class="sch-row"><span class="muted small">${esc(label)}</span><span>${val}</span></div>` : '';
    const classesLine = [s.grades, s.classCount != null ? `${s.classCount}` : ''].filter(Boolean);
    return `<article class="card sch-body">
      <button type="button" class="btn soft small sch-back" id="sch-back">${icon('back')} ${esc(t('schoolBack'))}</button>
      <h2>${esc(s.name)}</h2>
      <div class="row wrap gap">${coopChip(s)}${s.onVacation ? `<span class="chip warn">${esc(t('schoolOnVac', { title: s.onVacation }))}</span>` : ''}${s.visits ? `<span class="chip">${esc(t('schoolVisitsN', { n: s.visits }))}</span>` : ''}</div>
      ${s.lastVisit ? `<p class="muted small">${esc(t('schoolLast', { date: fmtDate(s.lastVisit) }))}</p>` : ''}
      ${info(t('sf_address'), s.address ? `${esc(s.address)} · <a href="${esc(mapHref(s))}" target="_blank" rel="noopener">${esc(t('schoolMapLink'))}</a>` : '')}
      ${info(t('sf_district'), esc(s.district))}
      ${info(t('sf_grades'), esc(s.grades))}
      ${info(t('sf_classCount'), s.classCount != null ? String(s.classCount) : '')}
      ${info(t('sf_format'), esc(s.format))}
      ${info(t('sf_shifts'), esc(s.shifts))}
      ${info(t('sf_ways'), esc(s.ways))}
      ${s.cooperate === 'no' ? info(t('sf_refusal'), esc(s.refusal)) : ''}
      ${info(t('sf_note'), s.note ? `<span class="pre">${esc(s.note)}</span>` : '')}
      <h3>${esc(t('sf_contacts'))}</h3>
      ${s.contacts.length ? `<ul class="sch-contacts">${s.contacts.map(c => `<li><b>${esc(c.name || '—')}</b>${c.role ? ` <span class="muted small">${esc(c.role)}</span>` : ''}${c.phone ? `<a class="btn small soft" href="${esc(phoneHref(c.phone))}">${icon('phone')} ${esc(c.phone)}</a>` : ''}</li>`).join('')}</ul>` : `<p class="muted small">—</p>`}
      <h3>${esc(t('sf_vacations'))}</h3>
      ${s.vacations.length ? `<ul class="plain">${s.vacations.map(v => `<li>${esc(v.title || '')} <span class="muted">${esc(fmtDate(v.from, { day: 'numeric', month: 'short' }))} – ${esc(fmtDate(v.to, { day: 'numeric', month: 'short' }))}</span>${v.plan ? `<div class="small muted">${esc(t('vacPlan'))}: ${esc(v.plan)}</div>` : ''}</li>`).join('')}</ul>` : `<p class="muted small">—</p>`}
      <button class="btn soft small" id="sch-vac">${icon('plus')} ${esc(t('sf_addVac'))}</button>
      <div class="row wrap gap sch-actions">
        ${opts.onStop ? `<button class="btn accent" id="sch-stop">${icon('plus')} ${esc(t('schoolOnStop'))}</button>` : ''}
        <button class="btn soft" id="sch-edit">${icon('edit')} ${esc(t('schoolEdit'))}</button>
        ${opts.canDelete ? `<button class="btn ghost" id="sch-del">${esc(t('schoolDelete'))}</button>` : ''}
      </div>
      <h3>${esc(t('schoolVisits'))}</h3>
      <div id="sch-visits">${st.visits ? visitsHtml() : '<div class="spinner"></div>'}</div>
    </article>`;
  }
  function visitsHtml() {
    if (!st.visits.length) return `<p class="muted small">${esc(t('schoolNoVisits'))}</p>`;
    return `<ul class="sch-visits">${st.visits.map(v => `<li><div class="row between"><b>${v.date ? esc(fmtDate(v.date, { day: 'numeric', month: 'short', year: 'numeric' })) : '—'}</b><span class="muted small">${v.archive ? `<span class="chip">${esc(t('archiveTag'))}</span> ` : ''}${esc(v.who)}${v.classes != null ? ' · ' + esc(t('stopClassesShort', { n: v.classes })) : ''}</span></div>${v.event ? `<p class="small muted">${esc(v.event)}</p>` : ''}${v.comment ? `<p class="small pre">${esc(v.comment)}</p>` : ''}${v.link && /^https?:/.test(v.link) ? `<a class="small" href="${esc(v.link)}" target="_blank" rel="noopener">${esc(v.link.length > 50 ? v.link.slice(0, 50) + '…' : v.link)}</a>` : ''}</li>`).join('')}</ul>`;
  }

  function paint() {
    box.innerHTML = `<div class="schools ${st.sel ? 'has-card' : ''}">
      <section class="sch-list">
        <div class="sch-tools">
          <input type="search" id="sch-q" placeholder="${esc(t('schoolSearch'))}" value="${esc(st.q)}" autocomplete="off">
          <select id="sch-f" aria-label="${esc(t('sf_coop'))}"><option value="all">${esc(t('schoolAll'))}</option><option value="yes" ${st.filter === 'yes' ? 'selected' : ''}>${esc(t('schoolYes'))}</option><option value="no" ${st.filter === 'no' ? 'selected' : ''}>${esc(t('schoolNo'))}</option></select>
        </div>
        <div class="row wrap gap sch-top">
          <button class="btn primary small" id="sch-add">${icon('plus')} ${esc(t('schoolAdd'))}</button>
          <button class="btn soft small" id="sch-xl">${icon('download')} ${esc(t('exportXlsx'))}</button>
          ${opts.canArchive ? `<button class="btn soft small" id="sch-arc">${icon('sheet')} ${esc(t('archiveBtn'))}</button>` : ''}
          ${opts.canImport ? `<button class="btn soft small" id="sch-imp">${icon('sheet')} ${esc(t('importSchools'))}</button>` : ''}
        </div>
        <div id="sch-ul">${listHtml()}</div>
      </section>
      <section class="sch-card" id="sch-card">${cardHtml()}</section>
    </div>`;
    bind();
    if (st.sel && !st.visits) fetchVisits();
  }
  function repaintList() { $('#sch-ul', box).innerHTML = listHtml(); bindItems(); }
  function bindItems() { $$('.sch-item', box).forEach(b => b.addEventListener('click', () => select(b.dataset.id))); }
  function select(id) { st.sel = id; st.visits = null; paint(); $('.sch-card', box)?.scrollIntoView?.({ block: 'start' }); window.scrollTo(0, 0); }
  async function fetchVisits() {
    const id = st.sel;
    try {
      const r = await call('getSchool', { id });
      if (st.sel !== id) return;
      st.visits = r.visits;
      const idx = st.list.findIndex(x => x.id === id); if (idx >= 0) st.list[idx] = r.school;
      const el = $('#sch-visits', box); if (el) el.innerHTML = visitsHtml();
    } catch (e) { const el = $('#sch-visits', box); if (el) el.innerHTML = `<div class="alert bad">${esc(errText(e))}</div>`; }
  }
  function bind() {
    $('#sch-q', box).addEventListener('input', e => { st.q = e.target.value; repaintList(); });
    $('#sch-f', box).addEventListener('change', e => { st.filter = e.target.value; repaintList(); });
    $('#sch-add', box).addEventListener('click', () => editSchool(null, city || opts.city, async s => { await reload(); select(s.id); }));
    $('#sch-xl', box).addEventListener('click', () => downloadXlsx(`Школи ${city || ''}`.trim(), schoolsRows(filtered()), 'Школи'));
    $('#sch-arc', box)?.addEventListener('click', () => archiveDialog(city || opts.city));
    $('#sch-imp', box)?.addEventListener('click', () => importDialog(city, reload));
    bindItems();
    $('#sch-back', box)?.addEventListener('click', () => { st.sel = ''; st.visits = null; paint(); });
    const s = st.list.find(x => x.id === st.sel);
    $('#sch-edit', box)?.addEventListener('click', () => editSchool(s, s.city, async () => { st.visits = null; await reload(); }));
    $('#sch-vac', box)?.addEventListener('click', () => addVacation(s, async () => { st.visits = null; await reload(); }));
    $('#sch-stop', box)?.addEventListener('click', () => opts.onStop(s));
    $('#sch-del', box)?.addEventListener('click', async () => {
      if (!(await confirmDialog(t('schoolDeleteAsk', { name: s.name }), t('schoolDeleteText'), t('schoolDelete'), t('cancel'), 'danger'))) return;
      try { await call('deleteSchool', { id: s.id }); toast(t('schoolDeletedMsg')); st.sel = ''; await reload(); } catch (e) { toast(errText(e), 'bad'); }
    });
  }
  async function reload() {
    try { st.list = await call('listSchools', payload); } catch (e) { toast(errText(e), 'bad'); }
    paint();
  }
  const old = peek('listSchools', payload);
  if (old) { st.list = old; paint(); }
  call('listSchools', payload).then(r => { if (!box.isConnected) return; if (JSON.stringify(r) !== JSON.stringify(st.list)) { st.list = r; paint(); } else if (!old) paint(); })
    .catch(e => { if (!old) box.innerHTML = `<div class="alert bad">${esc(errText(e))}</div>`; });
  return { reload };
}

// ---------- редактор школи ----------
export function editSchool(s, city, done) {
  const v = s || { name: '', district: '', address: '', grades: '', classCount: null, format: '', shifts: '', ways: '', cooperate: '', refusal: '', contacts: [], vacations: [], note: '' };
  const f = (id, key, extra = '') => `<div class="field"><label for="sf-${id}">${esc(t('sf_' + key))}</label><input id="sf-${id}" value="${esc(v[id] ?? '')}" ${extra}></div>`;
  const contactRow = (c = {}) => `<div class="sf-contact"><input data-k="name" placeholder="${esc(t('sf_contactName'))}" value="${esc(c.name || '')}"><input data-k="role" placeholder="${esc(t('sf_contactRole'))}" value="${esc(c.role || '')}"><input data-k="phone" type="tel" placeholder="${esc(t('sf_contactPhone'))}" value="${esc(c.phone || '')}"><button type="button" class="icon-btn" data-rm aria-label="${esc(t('delete'))}">${icon('x')}</button><textarea data-k="plan" rows="2" maxlength="400" placeholder="${esc(t('vacPlanPh'))}">${esc(x.plan || '')}</textarea></div>`;
  const vacRow = (x = {}) => `<div class="sf-vac"><input data-k="title" placeholder="${esc(t('sf_vacTitle'))}" value="${esc(x.title || '')}"><input data-k="from" type="date" value="${esc(x.from || '')}" aria-label="${esc(t('sf_from'))}"><input data-k="to" type="date" value="${esc(x.to || '')}" aria-label="${esc(t('sf_to'))}"><button type="button" class="icon-btn" data-rm aria-label="${esc(t('delete'))}">${icon('x')}</button></div>`;
  const m = modal({
    title: t(s ? 'schoolEdit' : 'schoolAdd'), wide: true,
    body: `<form id="sf" class="sf">
      ${f('name', 'name', 'required maxlength="150"')}
      <div class="grid2">${f('district', 'district')}${f('grades', 'grades', 'placeholder="1-11"')}</div>
      ${f('address', 'address')}
      <div class="grid2"><div class="field"><label for="sf-classCount">${esc(t('sf_classCount'))}</label><input id="sf-classCount" type="number" inputmode="numeric" min="0" max="200" value="${esc(v.classCount ?? '')}"></div>${f('format', 'format')}</div>
      ${f('shifts', 'shifts')}
      <div class="field"><label for="sf-ways">${esc(t('sf_ways'))}</label><textarea id="sf-ways" rows="2">${esc(v.ways || '')}</textarea></div>
      <div class="grid2"><div class="field"><label for="sf-cooperate">${esc(t('sf_coop'))}</label><select id="sf-cooperate">
        <option value="">${esc(t('coopUnknown'))}</option><option value="yes" ${v.cooperate === 'yes' ? 'selected' : ''}>${esc(t('coopYes'))}</option><option value="no" ${v.cooperate === 'no' ? 'selected' : ''}>${esc(t('coopNo'))}</option></select></div>
        <div class="field" id="sf-ref-box" ${v.cooperate === 'no' ? '' : 'hidden'}><label for="sf-refusal">${esc(t('sf_refusal'))}</label><input id="sf-refusal" value="${esc(v.refusal || '')}"></div></div>
      <h3>${esc(t('sf_contacts'))}</h3><div id="sf-contacts">${(v.contacts.length ? v.contacts : [{}]).map(contactRow).join('')}</div>
      <button type="button" class="btn soft small" id="sf-addc">${icon('plus')} ${esc(t('sf_addContact'))}</button>
      <h3>${esc(t('sf_vacations'))}</h3><div id="sf-vacs">${v.vacations.map(vacRow).join('')}</div>
      <button type="button" class="btn soft small" id="sf-addv">${icon('plus')} ${esc(t('sf_addVac'))}</button>
      <div class="field"><label for="sf-note">${esc(t('sf_note'))}</label><textarea id="sf-note" rows="3">${esc(v.note || '')}</textarea></div>
    </form>`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: () => { save(); return false; } }]
  });
  const el = m.el;
  $('#sf-cooperate', el).addEventListener('change', e => { $('#sf-ref-box', el).hidden = e.target.value !== 'no'; });
  $('#sf-addc', el).addEventListener('click', () => { $('#sf-contacts', el).insertAdjacentHTML('beforeend', contactRow()); });
  $('#sf-addv', el).addEventListener('click', () => { $('#sf-vacs', el).insertAdjacentHTML('beforeend', vacRow()); });
  el.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) b.parentElement.remove(); });
  $('#sf', el).addEventListener('submit', e => { e.preventDefault(); save(); });
  const rows = (sel) => $$(sel, el).map(r => Object.fromEntries($$('input, textarea', r).map(i => [i.dataset.k, i.value.trim()])));
  async function save() {
    const g = id => $('#sf-' + id, el).value.trim();
    if (!g('name')) { toast(t('err_bad_request'), 'bad'); return $('#sf-name', el).focus(); }
    const body = { id: s?.id, city, name: g('name'), district: g('district'), address: g('address'), grades: g('grades'), classCount: g('classCount'),
      format: g('format'), shifts: g('shifts'), ways: g('ways'), cooperate: g('cooperate'), refusal: g('refusal'), note: g('note'),
      contacts: rows('.sf-contact'), vacations: rows('.sf-vac') };
    try {
      const saved = await call('saveSchool', body);
      m.close(); toast(t('schoolSavedMsg')); done && done(saved);
    } catch (e) { toast(errText(e), 'bad'); }
  }
}

// ---------- архів візитів зі старих таблиць ----------
export async function archiveDialog(city) {
  const m = modal({ title: t('archiveTitle') + ' · ' + city, wide: true, body: '<div class="spinner"></div>' });
  try {
    const rows = await call('listArchive', { city });
    const body = $('.modal-body', m.el) || m.el;
    const html = rows.length ? `<div class="row wrap gap"><button class="btn soft small" id="arc-xl">${icon('download')} ${esc(t('exportXlsx'))}</button></div>
      <ul class="sch-visits">${rows.map(v => `<li><div class="row between"><b>${esc(v.date ? fmtDate(v.date, { day: 'numeric', month: 'short', year: 'numeric' }) : v.rawDate || '—')}</b><span class="muted small">${esc(v.ambassador)}${v.classes ? ' · ' + esc(v.classes) : ''}</span></div>
        <p class="small"><b>${esc(v.school || t('archiveNoSchool'))}</b>${v.event ? ' · ' + esc(v.event) : ''}</p>${v.result ? `<p class="small pre">${esc(v.result)}</p>` : ''}${v.link && /^https?:/.test(v.link) ? `<a class="small" href="${esc(v.link)}" target="_blank" rel="noopener">${esc(v.link.slice(0, 50))}</a>` : ''}</li>`).join('')}</ul>` : `<p class="muted">${esc(t('archiveEmpty'))}</p>`;
    body.innerHTML = html;
    $('#arc-xl', m.el)?.addEventListener('click', () => downloadXlsx(`Архів візитів ${city}`, [['Дата', 'Школа', 'Захід', 'Результат', 'Класів', 'Амбасадор', 'Посилання'], ...rows.map(v => [v.date || v.rawDate, v.school, v.event, v.result, v.classes, v.ambassador, v.link])], 'Архів'));
  } catch (e) { toast(errText(e), 'bad'); m.close(); }
}

// ---------- швидке додавання канікул ----------
export function addVacation(s, done) {
  const m = modal({
    title: t('sf_addVac') + ' · ' + s.name,
    body: `<form id="vf" class="sf"><div class="field"><label for="vf-title">${esc(t('sf_vacTitle'))}</label><input id="vf-title" maxlength="80" placeholder="Осінні, зимові, весняні…"></div>
      <div class="grid2"><div class="field"><label for="vf-from">${esc(t('sf_from'))}</label><input id="vf-from" type="date" required></div><div class="field"><label for="vf-to">${esc(t('sf_to'))}</label><input id="vf-to" type="date" required></div></div>
      <div class="field"><label for="vf-plan">${esc(t('vacPlan'))} <span class="muted small">${esc(t('optional'))}</span></label><textarea id="vf-plan" rows="3" maxlength="400" placeholder="${esc(t('vacPlanPh'))}"></textarea><p class="muted small">${esc(t('vacPlanHint'))}</p></div></form>`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: () => { save(); return false; } }]
  });
  const el = m.el;
  $('#vf', el).addEventListener('submit', e => { e.preventDefault(); save(); });
  async function save() {
    const title = $('#vf-title', el).value.trim(), from = $('#vf-from', el).value, to = $('#vf-to', el).value, plan = $('#vf-plan', el).value.trim();
    if (!from || !to || to < from) { toast(t('err_bad_request'), 'bad'); return; }
    const body = { id: s.id, city: s.city, name: s.name, district: s.district || '', address: s.address || '', grades: s.grades || '', classCount: s.classCount ?? '',
      format: s.format || '', shifts: s.shifts || '', ways: s.ways || '', cooperate: s.cooperate || '', refusal: s.refusal || '', note: s.note || '',
      contacts: s.contacts || [], vacations: [...(s.vacations || []), { title, from, to, plan }] };
    try { await call('saveSchool', body); m.close(); toast(t('schoolSavedMsg')); done && done(); } catch (e) { toast(errText(e), 'bad'); }
  }
}

// ---------- вибір школи у формі зупинки ----------
export async function pickSchool(city, onPick) {
  let list = peek('listSchools', {}) || [];
  const m = modal({
    title: t('pickTitle'),
    body: `<div class="pick"><input type="search" id="pk-q" placeholder="${esc(t('schoolSearch'))}" autocomplete="off"><div id="pk-list" class="pk-list"></div>
      <button type="button" class="btn soft" id="pk-new">${icon('plus')} ${esc(t('schoolAdd'))}</button>
      <button type="button" class="btn ghost" id="pk-other">${esc(t('otherSchool'))}</button></div>`
  });
  const draw = () => {
    const q = $('#pk-q', m.el).value.trim().toLowerCase();
    const rows = list.filter(s => !q || (s.name + ' ' + s.address).toLowerCase().includes(q));
    $('#pk-list', m.el).innerHTML = rows.length ? rows.map(s => `<button type="button" class="sch-item" data-id="${esc(s.id)}"><span class="sch-name">${esc(s.name)}</span><span class="muted small">${esc([s.grades && s.grades + ' кл.', s.address].filter(Boolean).join(' · '))}</span>${s.onVacation ? `<span class="chip warn">${esc(t('schoolOnVac', { title: s.onVacation }))}</span>` : ''}${s.cooperate === 'no' ? `<span class="chip bad">${esc(t('schoolNo'))}</span>` : ''}</button>`).join('') : `<p class="muted small">${esc(t('schoolNone'))}</p>`;
    $$('#pk-list [data-id]', m.el).forEach(b => b.addEventListener('click', () => { const s = list.find(x => x.id === b.dataset.id); m.close(); onPick(s); }));
  };
  draw();
  $('#pk-q', m.el).addEventListener('input', draw);
  $('#pk-other', m.el).addEventListener('click', () => { m.close(); onPick(null); });
  $('#pk-new', m.el).addEventListener('click', () => { m.close(); editSchool(null, city, s => onPick(s)); });
  try { list = await call('listSchools', {}); draw(); } catch (e) { /* лишаємо збережений список */ }
}

// ---------- імпорт зі старої таблиці (вставка з Google Таблиць) ----------
function parseTsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row);
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
const norm = s => String(s || '').toLowerCase().replace(/[«»"'’`ʼ.,]/g, '').replace(/\s+/g, ' ').trim();
export function parseSchoolPaste(listText, contactsText) {
  const out = new Map();
  const find = (head, ...names) => head.findIndex(h => names.some(n => norm(h).startsWith(n)));
  const L = parseTsv(listText || '');
  if (L.length > 1) {
    const h = L[0], iN = find(h, 'школа'), iD = find(h, 'район'), iG = find(h, 'класи'), iA = find(h, 'адреса'), iF = find(h, 'формат'), iS = find(h, 'графік'), iW = find(h, 'як саме');
    const extra = h.map((x, i) => i).filter(i => ![iN, iD, iG, iA, iF, iS, iW].includes(i) && !norm(h[i]).startsWith('дата'));
    L.slice(1).forEach(r => {
      const name = (r[iN] || '').trim(); if (!name) return;
      const notes = [...new Set(extra.map(i => (r[i] || '').trim()).filter(Boolean))];
      out.set(norm(name), { name, district: r[iD] || '', grades: r[iG] || '', address: r[iA] || '', format: r[iF] || '', shifts: r[iS] || '',
        ways: (r[iW] || '').split(/\s*,\s*(?=[А-ЯІЇЄA-Z])/).join(', '), note: notes.join('. '), contacts: [], vacations: [], cooperate: '', refusal: '' });
    });
  }
  const C = parseTsv(contactsText || '');
  if (C.length > 1) {
    const h = C[0], iN = find(h, 'школа'), iG = find(h, 'класи'), iC = find(h, 'контакт'), iY = find(h, 'співпрацюємо'), iR = find(h, 'причина'), iM = find(h, 'коментар');
    C.slice(1).forEach(r => {
      const name = (r[iN] || '').trim(); if (!name) return;
      let s = out.get(norm(name));
      if (!s) { s = { name, district: '', grades: r[iG] || '', address: '', format: '', shifts: '', ways: '', note: '', contacts: [], vacations: [], cooperate: '', refusal: '' }; out.set(norm(name), s); }
      (r[iC] || '').split('\n').map(x => x.trim()).filter(Boolean).forEach(line => {
        const [nm, ...rest] = line.split(/\s*[·|]\s*/);
        s.contacts.push({ name: nm.trim(), role: '', phone: rest.join(', ').trim() });
      });
      const y = norm(r[iY]); s.cooperate = y.startsWith('так') ? 'yes' : y.startsWith('ні') ? 'no' : s.cooperate;
      s.refusal = (r[iR] || '').trim() || s.refusal;
      const cm = (r[iM] || '').trim(); if (cm) s.note = [s.note, cm].filter(Boolean).join('. ');
    });
  }
  return [...out.values()];
}
export function importDialog(city, done) {
  const m = modal({
    title: t('importSchools'), wide: true,
    body: `<p class="muted small">${esc(t('importHint'))}</p>
      <div class="field"><label for="im-l">${esc(t('importList'))}</label><textarea id="im-l" rows="5"></textarea></div>
      <div class="field"><label for="im-c">${esc(t('importContacts'))}</label><textarea id="im-c" rows="5"></textarea></div>`,
    actions: [{ label: t('cancel') }, { label: t('importRun'), kind: 'primary', onClick: () => { run(); return false; } }]
  });
  async function run() {
    const rows = parseSchoolPaste($('#im-l', m.el).value, $('#im-c', m.el).value);
    if (!rows.length) return toast(t('importNone'), 'bad');
    try {
      const r = await call('importSchools', { city, rows });
      m.close(); toast(t('importResult', { a: r.added, u: r.updated })); done && done();
    } catch (e) { toast(errText(e), 'bad'); }
  }
}
