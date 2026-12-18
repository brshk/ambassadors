// Досягнення: бали, рівні, бейджі, кубки, рейтинг. Усе рахує сервер (дія achievements), тут лише малюємо.
import { t, getLang } from './i18n.js';
import { call, peek } from './api.js';
import { esc, modal, errText, avatarHtml, toast } from './util.js';
import { icon } from './icons.js';
import { state } from './app.js';

const BADGE_ICON = { days: 'calendar', streak: 'flame', stops: 'pin', km: 'route', hours: 'clock', photos: 'camera', audio: 'mic', schools: 'school', classes: 'users', notes: 'edit', full: 'check', team: 'target', challenges: 'target',
  users: 'users', schoolsEdit: 'school', fixes: 'shield', teamDays: 'calendar', teamStops: 'pin' };
const fmt = n => (+n || 0).toLocaleString(getLang() === 'ru' ? 'ru-RU' : 'uk-UA');
const levelName = n => t('lvl' + Math.min(12, Math.max(1, n)));
const bar = (pct, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.max(0, Math.min(100, Math.round(pct)))}%"></i></div>`;


const TIER = [ // [світла, середня, темна] для обідка; колір іконки
  ['#5b6080', '#3a3e58', '#262940', '#8a8fab'],
  ['#ffd2a1', '#d98a4a', '#8f4a1c', '#ffcf9f'],
  ['#ffffff', '#c3cadb', '#7b849d', '#e8ecf6'],
  ['#fff1a8', '#f2b81c', '#b57a05', '#ffe27a'],
  ['#b7f3ff', '#8f8bff', '#e07bf0', '#d6f8ff']];
let medalN = 0;
/** Медаль-шестикутник: обідок із градієнтом за рівнем, темна грань, відблиск, іконка всередині. */
function medal(tier, ic) {
  const c = TIER[tier] || TIER[0], id = 'm' + (++medalN);
  return `<span class="medal t${tier}"><svg viewBox="0 0 100 108" aria-hidden="true">
    <defs><linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".5" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>
    <linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tier ? '#2a2e54' : '#2a2d42'}"/><stop offset="1" stop-color="${tier ? '#0f1126' : '#161828'}"/></linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <path d="M50 3 92 27v50L50 101 8 77V27z" fill="url(#${id}r)" stroke-linejoin="round" stroke="${c[2]}" stroke-width="1.5"/>
    <path d="M50 12 84 31.500v41L50 92 16 72.500v-41z" fill="url(#${id}f)"/>
    <path d="M50 12 84 31.500v41L50 92 16 72.500v-41z" fill="none" stroke="${c[0]}" stroke-opacity=".55" stroke-width="1"/>
    <path d="M50 3 92 27v50L50 101 8 77V27z" fill="url(#${id}s)"/>
  </svg><span class="mi" style="color:${c[3]}">${icon(ic)}</span></span>`;
}

export function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti';
  const cols = ['#c9f458', '#3a5bff', '#ff7a1a', '#e8b422', '#db2777', '#16a34a'];
  box.innerHTML = Array.from({ length: 44 }, () => `<i style="left:${Math.random() * 100}%;background:${cols[Math.floor(Math.random() * cols.length)]};animation-delay:${(Math.random() * .6).toFixed(2)}s;animation-duration:${(2 + Math.random() * 1.4).toFixed(2)}s"></i>`).join('');
  document.body.appendChild(box); setTimeout(() => box.remove(), 4200);
}

/** Новий рівень: вітаємо один раз. Перший запуск лише запам'ятовує рівень. */
function checkLevelUp(d) {
  const key = 'lvl_' + (state.boot?.user?.email || ''), prev = +localStorage.getItem(key) || 0;
  localStorage.setItem(key, String(d.level.n));
  if (!prev || d.level.n <= prev) return;
  confetti();
  modal({ title: t('levelUp'), body: `<div class="center-text"><div class="big-ic">${medal(Math.min(4, Math.ceil(d.level.n / 3)), 'trophy')}</div><h2>${esc(levelName(d.level.n))}</h2><p class="muted">${esc(t('levelUpText', { name: levelName(d.level.n) }))}</p></div>`, actions: [{ label: t('great') }] });
}

function hero(d) {
  const L = d.level, span = L.next ? L.next - L.from : 1, pct = L.next ? (d.points - L.from) / span * 100 : 100;
  const chips = d.kind === 'amb' ? `<div class="achips">
      <span class="achip hot">${icon('flame')} ${esc(t('streakNow', { n: d.streak.cur }))}</span>
      <span class="achip">${icon('star')} ${esc(t('streakBest', { n: d.streak.best }))}</span>
      <span class="achip" title="${esc(t('shieldHint'))}">${icon('shield')} ${esc(t(d.streak.shield ? 'shieldOn' : 'shieldUsed'))}</span>
      <span class="achip" title="${esc(t('fullHint'))}">${icon('check')} ${esc(t('fullPct', { n: d.monthStat.fullPct }))}</span>
      <span class="achip cup" title="${esc(t('cupsHint'))}">${icon('trophy')} ${esc(t('cupsGold', { n: d.cups.gold }))}</span>
      <span class="achip">${icon('medal')} ${esc(t('cupsPodium', { n: d.cups.podium }))}</span></div>` : '';
  return `<section class="card award-hero">
    <div class="row top"><span class="hero-av">${avatarHtml(state.boot?.user, 'lg')}<em>${L.n}</em></span><div><div class="lvl-n">${esc(t('levelN', { n: L.n }))}</div><h2 class="lvl-name">${esc(levelName(L.n))}</h2></div></div>
    <div class="pts"><b>${fmt(d.points)}</b> ${esc(t('pts'))}</div>${bar(pct, 'lime')}
    <p class="muted small">${esc(L.next ? t('toNext', { n: fmt(L.next - d.points), name: levelName(L.n + 1) }) : t('maxLevel'))}</p>${chips}
    <p class="muted small">${esc(t(d.kind === 'amb' ? 'howPoints' : 'howPointsLead'))}</p></section>`;
}

function goal(d) {
  if (d.kind === 'amb') return `<section class="card"><h3>${icon('target')} ${esc(t('monthGoal', { d: d.monthStat.days, g: d.goal }))}</h3>${bar(d.monthStat.days / d.goal * 100)}</section>`;
  if (!d.team || !d.team.goal) return '';
  return `<section class="card"><h3>${icon('target')} ${esc(t('teamGoal', { d: d.team.days, g: d.team.goal }))}</h3>${bar(d.team.days / d.team.goal * 100)}</section>`;
}

const CH_KEY = { visits: 'chVisits', full: 'chFull', days: 'chDays' };
function challenge(d, lead) {
  const c = d.challenge; if (!c) return '';
  const pct = c.goal ? c.value / c.goal * 100 : 0;
  return `<section class="card"><h3>${icon('target')} ${esc(t('chTitle'))}${c.city ? ` · ${esc(c.city)}` : ''}</h3>
    <p>${esc(t(CH_KEY[c.metric], { n: c.goal }))}: <b>${c.value}</b> / ${c.goal}</p>${bar(pct, c.done ? 'lime' : '')}
    <p class="muted small">${esc(c.done ? t('chDone') : t('chLeft', { n: c.daysLeft }))}${c.auto ? ' ' + esc(t('chAuto')) : ''}</p>
    ${lead ? `<button class="btn soft small" id="ch-set">${icon('plus')} ${esc(t('chSet'))}</button>` : ''}</section>`;
}
function openChallengeForm(d, done) {
  const m = modal({ title: t('chSet') + ' · ' + d.city, body: `<div class="field"><label>${esc(t('chMetric'))}</label><select id="chm">${['visits', 'full', 'days'].map(k => `<option value="${k}">${esc(t(CH_KEY[k], { n: '…' }))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('chGoal'))} (${esc(t('chPeople'))})</label><input id="chg" type="number" min="1" max="5000" value="${d.challenge?.goal || 40}"></div>`,
    actions: [{ label: t('cancel') }, { label: t('save'), kind: 'primary', onClick: () => { submit(); return false; } }] });
  async function submit() {
    const goal = +m.el.querySelector('#chg').value, metric = m.el.querySelector('#chm').value;
    try { await call('setChallenge', { city: d.city, metric, goal }); toast(t('chSaved')); m.close(); done(); } catch (e) { toast(errText(e), 'bad'); }
  }
}

function quests(d) {
  if (d.kind !== 'amb') return '';
  return `<section class="card"><h3>${icon('check')} ${esc(t('quests'))}</h3>${d.quests.map(q =>
    `<div class="quest ${q.done ? 'done' : ''}"><span class="qi">${icon('check')}</span><span>${esc(t('q_' + q.id))}</span></div>`).join('')}</section>`;
}

function badges(d) {
  const got = d.badges.filter(b => b.tier).length;
  return `<h2>${esc(t('badges'))} <span class="muted small">${got} / ${d.badges.length}</span></h2><div class="badges">${d.badges.map(b => {
    const next = b.tiers[b.tier], prev = b.tier ? b.tiers[b.tier - 1] : 0;
    const info = next === undefined ? t('badgeMax', { v: fmt(b.value) }) : t('badgeNext', { v: fmt(b.value), n: fmt(next) });
    const pips = [1, 2, 3, 4].map(i => `<i class="${i <= b.tier ? 'on' : ''}"></i>`).join('');
    return `<div class="badge t${b.tier}">${medal(b.tier, BADGE_ICON[b.id] || 'star')}<b>${esc(t('b_' + b.id))}</b>
      <span class="pips" aria-hidden="true">${pips}</span><span class="tl">${esc(b.tier ? t('tier' + b.tier) : t('locked'))}</span>${next === undefined ? '' : bar((b.value - prev) / (next - prev) * 100)}<small>${esc(info)}</small></div>`;
  }).join('')}</div>`;
}

function board(d) {
  const me = state.boot?.user?.email, rows = d.board || [];
  const mine = d.me ? `<p class="muted small">${esc(t('rankOf', { r: d.me.rank, n: d.me.total }))}</p>` : '';
  const list = rows.length && rows.some(r => r.points > 0) ? `<ul class="board">${rows.map(r => `<li class="${r.email === me ? 'me' : ''}" data-who="${esc(r.email)}" tabindex="0" role="button">
      <span class="rk r${r.rank}">${r.rank <= 3 ? icon('trophy') : r.rank}</span>${avatarHtml(r, 'sm')}<span class="nm">${esc(r.name)}</span><span class="sc">${fmt(r.points)}</span><span class="go" aria-hidden="true">›</span></li>`).join('')}</ul>`
    : `<p class="muted">${esc(t('boardEmpty'))}</p>`;
  return `<section class="card"><h3>${icon('trophy')} ${esc(t('boardTitle'))}${d.city ? ` · ${esc(d.city)}` : ''}</h3>${mine}${list}</section>`;
}


/** Публічна картка людини: рівень, кубки, серія, бейджі. Без контактів. */
export async function openProfile(email) {
  const m = modal({ title: t('profileTitle'), body: '<div class="spinner"></div>', actions: [{ label: t('close') }] });
  try {
    const d = await call('achievements', { email });
    const w = d.who || state.boot?.user, L = d.level, earned = d.badges.filter(b => b.tier);
    const chips = `<div class="achips"><span class="achip hot">${icon('flame')} ${esc(t('streakNow', { n: d.streak.cur }))}</span><span class="achip">${icon('star')} ${esc(t('streakBest', { n: d.streak.best }))}</span>
      <span class="achip cup">${icon('trophy')} ${esc(t('cupsGold', { n: d.cups.gold }))}</span><span class="achip">${icon('medal')} ${esc(t('cupsPodium', { n: d.cups.podium }))}</span>
      <span class="achip">${icon('check')} ${esc(t('fullPct', { n: d.monthStat.fullPct }))}</span></div>`;
    const team = d.challenge ? `<p class="muted small">${icon('target')} ${esc(t('profileTeam', { v: fmt(d.challenge.value), g: fmt(d.challenge.goal) }))}</p>` : '';
    const grid = earned.length ? `<div class="badges pub">${earned.map(b => `<div class="badge t${b.tier}">${medal(b.tier, BADGE_ICON[b.id] || 'star')}<b>${esc(t('b_' + b.id))}</b><span class="tl">${esc(t('tier' + b.tier))}</span></div>`).join('')}</div>` : `<p class="muted">${esc(t('noBadgesYet'))}</p>`;
    const body = `<div class="center-text pf"><span class="hero-av">${avatarHtml(w, 'lg')}<em>${L.n}</em></span><h2>${esc(w.name || '')}</h2><p class="muted">${esc(w.city || d.city || '')} · ${esc(levelName(L.n))} · ${fmt(d.points)} ${esc(t('pts'))}</p>
      ${d.me ? `<p class="muted small">${esc(t('rankOf2', { r: d.me.rank, n: d.me.total }))} · ${fmt(d.monthStat.points)} ${esc(t('pts'))}</p>` : ''}</div>${chips}${team}
      <h3>${esc(t('badges'))} <span class="muted small">${earned.length} / ${d.badges.length}</span></h3>${grid}`;
    m.el.querySelector('.modal-body').innerHTML = body;
  } catch (e) { m.close(); toast(errText(e)); }
}

function cities(d) {
  const max = Math.max(1, ...d.cities.map(c => c.points));
  return `<section class="card"><h3>${icon('medal')} ${esc(t('cityRating'))}</h3>${d.cities.map(c =>
    `<div class="citybar ${c.city === d.city ? 'me' : ''}"><span>${esc(c.city)} ${c.people ? `<span class="muted small">· ${c.people} ${esc(t('people'))}</span>` : ''}</span><b>${fmt(c.points)}</b>${bar(c.points / max * 100)}</div>`).join('')}</section>`;
}

/** Повний екран досягнень. Керівники вибирають місто для рейтингу й цілі команди. */
export async function awardsPage(el, city = '') {
  const lead = state.boot?.user?.role !== 'ambassador', payload = lead && city ? { city } : {};
  const paint = d => {
    const pick = lead && d.allowedCities?.length > 1 ? `<div class="field"><label for="aw-city">${esc(t('city'))}</label><select id="aw-city">${d.allowedCities.map(c => `<option ${c === d.city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>` : '';
    el.innerHTML = `${hero(d)}${goal(d)}${challenge(d, lead)}${quests(d)}${badges(d)}${pick}${board(d)}${cities(d)}`;
    el.querySelector('#ch-set')?.addEventListener('click', () => openChallengeForm(d, () => awardsPage(el, d.city)));
    el.querySelector('#aw-city')?.addEventListener('change', e => awardsPage(el, e.target.value));
    el.querySelectorAll('.board li[data-who]').forEach(li => { const go = () => { if (li.dataset.who !== state.boot?.user?.email) openProfile(li.dataset.who); }; li.addEventListener('click', go); li.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
    checkLevelUp(d);
  };
  const old = peek('achievements', payload);
  if (old) paint(old);
  else el.innerHTML = '<div class="spinner"></div>';
  try { const d = await call('achievements', payload); if (el.isConnected) paint(d); }
  catch (e) { if (!old && el.isConnected) el.innerHTML = `<div class="alert bad">${esc(errText(e))}</div>`; }
}

/** Маленька картка на головному екрані амбасадора. */
export async function awardMini(el) {
  if (!el) return;
  const paint = d => {
    const L = d.level, pct = L.next ? (d.points - L.from) / (L.next - L.from) * 100 : 100;
    el.innerHTML = `<a class="card award-mini" href="#/awards">${medal(Math.min(4, Math.ceil(L.n / 3)), 'trophy')}<span class="mid"><b>${esc(levelName(L.n))} · ${fmt(d.points)} ${esc(t('pts'))}</b>${bar(pct, 'lime')}</span>
      <span class="achip hot" title="${esc(t('streakKeep'))}">${icon('flame')} ${d.streak.cur}</span></a>${d.streak.cur > 0 && !d.quests[0].done ? `<p class="muted small center-text">${esc(t('streakKeep'))}: ${d.streak.cur}</p>` : ''}`;
  };
  const old = peek('achievements', {});
  if (old) paint(old);
  try { const d = await call('achievements', {}); if (el.isConnected) { paint(d); checkLevelUp(d); } } catch (e) { /* без мережі лишається збережене */ }
}
