// Досягнення: бали, рівні, бейджі, кубки, рейтинг. Усе рахує сервер (дія achievements), тут лише малюємо.
import { t, getLang } from './i18n.js';
import { call, peek } from './api.js';
import { esc, modal, errText, avatarHtml, toast } from './util.js';
import { icon } from './icons.js';
import { state } from './app.js';

const BADGE_ICON = { days: 'calendar', streak: 'flame', stops: 'pin', km: 'route', hours: 'clock', photos: 'camera', audio: 'mic', schools: 'school', classes: 'users', notes: 'edit', full: 'check', team: 'target', challenges: 'target',
  comebacks: 'sun', perfectWeeks: 'medal', pioneer: 'locate', kudosGot: 'star', kudosGiven: 'send', duels: 'target', seasons: 'trophy', potw: 'image',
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
    <p class="muted small">${esc(t(d.kind === 'amb' ? 'howPoints' : 'howPointsLead'))}</p>${d.kind === 'amb' && !d.view ? `<button class="btn soft small" id="recap">${icon('share')} ${esc(t('recapBtn'))}</button>` : ''}</section>`;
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
    return `<div class="badge t${b.tier}">${medal(b.tier, BADGE_ICON[b.id] || 'star')}<b>${esc(t('b_' + b.id))}</b>${t('bd_' + b.id) !== 'bd_' + b.id ? `<em class="bd">${esc(t('bd_' + b.id))}</em>` : ''}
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



const potwCache = new Map();
async function potwUrl(id, fn = 'potwFile') {
  if (potwCache.has(id)) return potwCache.get(id);
  const f = await call(fn, { id }), url = `data:${f.mime};base64,${f.base64}`;
  potwCache.set(id, url); return url;
}

function duel(d) {
  const x = d.duel; if (!x) return '';
  const tot = (x.mine + x.theirs) || 1, pct = x.mine / tot * 100, lead = x.mine > x.theirs ? 'duelLeading' : x.mine < x.theirs ? 'duelTrailing' : 'duelTie';
  return `<section class="card duel"><h3>${icon('target')} ${esc(t('duelTitle'))}</h3>
    <div class="vs"><b>${esc(d.city)}</b><span>VS</span><b>${esc(x.opp)}</b></div>
    <div class="vsbar"><i style="width:${Math.max(4, Math.min(96, pct))}%"></i></div>
    <div class="vsnums"><span>${fmt(x.mine)}</span><span>${fmt(x.theirs)}</span></div>
    <p class="muted small">${esc(t(lead))} · ${esc(t('duelLeft', { n: x.daysLeft }))} · ${esc(t('duelWins', { n: x.wins }))}</p>
    <p class="muted small">${esc(t('duelHow'))}</p></section>`;
}

function totem(d) {
  const T = d.totem; if (!T) return '';
  const slabs = Array.from({ length: T.n }, (_, i) => { const w = 92 - i * 9, y = 128 - i * 15; return `<rect x="${60 - w / 2}" y="${y}" width="${w}" height="13" rx="5" fill="url(#tg)" opacity="${(.55 + i * .06).toFixed(2)}"/>`; }).join('');
  const topY = 128 - (T.n - 1) * 15 - 16, pct = T.next ? (T.pts - T.from) / (T.next - T.from) * 100 : 100;
  return `<section class="card totem"><h3>${icon('flame')} ${esc(t('totemTitle'))}${d.city ? ` · ${esc(d.city)}` : ''}</h3><div class="trow"><svg viewBox="0 0 120 150" aria-hidden="true"><defs><linearGradient id="tg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c8f542"/><stop offset="1" stop-color="#4a5cff"/></linearGradient></defs>${slabs}<circle cx="60" cy="${topY}" r="9" fill="#c8f542"/><circle cx="60" cy="${topY}" r="15" fill="#c8f542" opacity=".25"/></svg>
    <div class="tx"><h2>${esc(t('totem' + Math.min(8, T.n)))}</h2><p class="muted small">${esc(t('totemPts', { v: fmt(T.pts) }))}</p>${bar(pct, 'lime')}
    <p class="muted small">${T.next ? esc(t('totemNext', { name: t('totem' + Math.min(8, T.n + 1)), n: fmt(T.next - T.pts) })) : esc(t('maxLevel'))}</p></div></div></section>`;
}

function potw(d, lead) {
  const p = d.potw;
  const pick = lead ? `<button class="btn soft small" id="potw-pick">${icon('image')} ${esc(t(p && p.current ? 'potwChange' : 'potwPick'))}</button>` : '';
  if (!p && !lead) return '';
  return `<section class="card potw"><h3>${icon('image')} ${esc(t('potwTitle'))}</h3>${p ? `<div class="potw-img" data-potw="${esc(p.file)}"><div class="spinner"></div></div><p class="muted small">${esc(t('potwBy', { name: p.name }))} · ${esc(p.week)}</p>` : `<p class="muted">${esc(t('potwNone'))}</p>`}${pick}</section>`;
}

function seasonCard(d) {
  const S = d.season; if (!S || !S.top.some(r => r.points > 0)) return '';
  const me = state.boot?.user?.email;
  return `<section class="card"><h3>${icon('trophy')} ${esc(t('seasonTitle', { key: S.key }))}</h3><ul class="board">${S.top.map(r => `<li class="${r.email === me ? 'me' : ''}" data-who="${esc(r.email)}" tabindex="0" role="button"><span class="rk r${r.rank}">${r.rank <= 3 ? icon('trophy') : r.rank}</span>${avatarHtml(r, 'sm')}<span class="nm">${esc(r.name)}</span><span class="sc">${fmt(r.points)}</span><span class="go" aria-hidden="true">›</span></li>`).join('')}</ul><p class="muted small">${esc(t('seasonHow'))}</p></section>`;
}

function kudosCard(d) {
  const list = d.kudos || [];
  return `<section class="card"><h3>${icon('star')} ${esc(t('kudosTitle'))}</h3>${list.length ? `<ul class="kudos">${list.map(k => `<li>${icon(k.sticker)}<span><b>${esc(k.from)}</b> → <b>${esc(k.to)}</b> <span class="muted small">· ${esc(t('st_' + k.sticker))}</span></span></li>`).join('')}</ul>` : `<p class="muted">${esc(t('kudosNone'))}</p>`}<p class="muted small">${esc(t('kudosHow'))}</p></section>`;
}

async function openPotwPicker(city, done) {
  const m = modal({ title: t('potwPickTitle'), body: '<div class="spinner"></div>', actions: [{ label: t('close') }] });
  try {
    const list = await call('potwCandidates', { city });
    const body = m.el.querySelector('.modal-body');
    if (!list.length) { body.innerHTML = `<p class="muted">${esc(t('potwEmpty'))}</p>`; return; }
    body.innerHTML = `<div class="potw-grid">${list.map(x => `<button class="potw-opt" data-id="${esc(x.id)}"><span class="im"><div class="spinner"></div></span><small>${esc(x.name)} · ${esc(x.date)}</small></button>`).join('')}</div>`;
    body.querySelectorAll('.potw-opt').forEach(b => b.addEventListener('click', async () => {
      try { await call('potwSet', { city, fileId: b.dataset.id }); m.close(); toast(t('potwSaved')); done(); } catch (e) { toast(errText(e), 'bad'); }
    }));
    for (const b of body.querySelectorAll('.potw-opt')) {
      if (!b.isConnected) break;
      try { const u = await potwUrl(b.dataset.id, 'getFile'); b.querySelector('.im').innerHTML = `<img src="${u}" alt="">`; } catch (e) { b.querySelector('.im').innerHTML = icon('alert'); }
    }
  } catch (e) { m.close(); toast(errText(e), 'bad'); }
}

/** Картка «Мій місяць»: малюємо на полотні, ділимося як картинкою. */
function openRecap(d) {
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), F = 'Inter, system-ui, -apple-system, Segoe UI, sans-serif';
  const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#2a2f86'); gr.addColorStop(.55, '#12143a'); gr.addColorStop(1, '#090a12'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const rg = g.createRadialGradient(W - 120, 160, 10, W - 120, 160, 520); rg.addColorStop(0, 'rgba(200,245,66,.45)'); rg.addColorStop(1, 'rgba(200,245,66,0)'); g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const u = state.boot?.user, month = new Date(d.today + 'T12:00:00').toLocaleDateString(getLang() === 'ru' ? 'ru-RU' : 'uk-UA', { month: 'long', year: 'numeric' });
  const txt = (s, x, y, size, color, weight = 600, align = 'left') => { g.font = `${weight} ${size}px ${F}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  txt('STEP IT Academy Ambassadors', 80, 110, 34, 'rgba(255,255,255,.7)');
  txt(month, 80, 230, 64, '#c8f542', 700);
  txt(u?.name || u?.fullName || '', 80, 310, 46, '#ffffff', 600);
  txt(`${d.city || ''} · ${levelName(d.level.n)}`, 80, 365, 34, 'rgba(255,255,255,.7)', 500);
  txt(fmt(d.monthStat.points), 80, 600, 220, '#ffffff', 700); txt(t('pts'), 80, 665, 44, 'rgba(255,255,255,.7)', 500);
  const earned = d.badges.filter(b => b.tier).length;
  const cells = [[d.monthStat.days, t('recapDays')], [d.monthStat.stops, t('recapVisits')], [d.monthStat.fullPct + '%', t('recapFull')], [d.me ? `${d.me.rank}/${d.me.total}` : '—', t('recapRank')], [d.streak.cur, t('recapStreak')], [earned + '/' + d.badges.length, t('recapBadges')]];
  cells.forEach((cl, i) => { const x = 80 + (i % 2) * 470, y = 750 + Math.floor(i / 2) * 175; g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.roundRect(x, y, 450, 150, 36); g.fill(); txt(String(cl[0]), x + 36, y + 78, 62, '#ffffff', 700); txt(cl[1], x + 36, y + 122, 28, 'rgba(255,255,255,.65)', 500); });
  if (d.monthStat.kudos) txt(`${t('recapKudos')}: ${d.monthStat.kudos}`, 80, 1300, 32, '#c8f542', 600);
  const url = c.toDataURL('image/png');
  const toBlob = () => new Promise(r => c.toBlob(r, 'image/png'));
  modal({ title: t('recapTitle'), body: `<img class="recap" src="${url}" alt="">`, actions: [
    { label: t('recapShare'), kind: 'primary', onClick: async () => {
      const blob = await toBlob(), file = new File([blob], 'my-month.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: t('recapTitle') }); } catch (e) { /* закрито */ } }
      else { const a = document.createElement('a'); a.href = url; a.download = 'my-month.png'; a.click(); }
      return false; } },
    { label: t('recapSave'), onClick: () => { const a = document.createElement('a'); a.href = url; a.download = 'my-month.png'; a.click(); return false; } },
    { label: t('close') }] });
}

/** Тотем виріс: вітаємо один раз (перший запуск лише запам'ятовує рівень). */
function checkTotem(d) {
  if (!d.totem || !d.city) return;
  const key = 'totem_' + d.city, prev = +localStorage.getItem(key) || 0;
  localStorage.setItem(key, String(d.totem.n));
  if (!prev || d.totem.n <= prev) return;
  confetti();
  modal({ title: t('totemUp'), body: `<div class="center-text"><h2>${esc(t('totem' + Math.min(8, d.totem.n)))}</h2><p class="muted">${esc(t('totemUpText', { name: t('totem' + Math.min(8, d.totem.n)) }))}</p></div>`, actions: [{ label: t('great') }] });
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
    const shelf = d.seasons?.list?.length ? `<h3>${esc(t('seasonShelf'))}</h3><div class="achips">${d.seasons.list.map(x => `<span class="achip ${x.rank === 1 ? 'cup' : ''}">${icon(x.rank === 1 ? 'trophy' : 'medal')} ${esc(x.key)} · ${x.rank}/${x.total}</span>`).join('')}</div>` : '';
    const mineView = email === state.boot?.user?.email;
    const give = !mineView ? `<h3>${esc(t('kudosGive'))}</h3><div class="stickers">${['flame', 'star', 'trophy', 'target', 'shield', 'check'].map(s => `<button class="sticker" data-st="${s}" title="${esc(t('st_' + s))}">${icon(s)}<small>${esc(t('st_' + s))}</small></button>`).join('')}</div><p class="muted small">${esc(t('kudosHow'))}</p>` : '';
    const grid = earned.length ? `<div class="badges pub">${earned.map(b => `<div class="badge t${b.tier}">${medal(b.tier, BADGE_ICON[b.id] || 'star')}<b>${esc(t('b_' + b.id))}</b><span class="tl">${esc(t('tier' + b.tier))}</span></div>`).join('')}</div>` : `<p class="muted">${esc(t('noBadgesYet'))}</p>`;
    const body = `<div class="center-text pf"><span class="hero-av">${avatarHtml(w, 'lg')}<em>${L.n}</em></span><h2>${esc(w.name || '')}</h2><p class="muted">${esc(w.city || d.city || '')} · ${esc(levelName(L.n))} · ${fmt(d.points)} ${esc(t('pts'))}</p>
      ${d.me ? `<p class="muted small">${esc(t('rankOf2', { r: d.me.rank, n: d.me.total }))} · ${fmt(d.monthStat.points)} ${esc(t('pts'))}</p>` : ''}</div>${chips}${team}
      ${shelf}<h3>${esc(t('badges'))} <span class="muted small">${earned.length} / ${d.badges.length}</span></h3>${grid}${give}`;
    m.el.querySelector('.modal-body').innerHTML = body;
    m.el.querySelectorAll('.sticker').forEach(b => b.addEventListener('click', async () => {
      m.el.querySelectorAll('.sticker').forEach(x => x.disabled = true);
      try { await call('sendKudos', { to: email, sticker: b.dataset.st }); toast(t('kudosSent')); confetti(); m.close(); }
      catch (e) { toast(e.code === 'limit' ? t('kudosLimit') : errText(e), 'bad'); m.el.querySelectorAll('.sticker').forEach(x => x.disabled = false); }
    }));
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
    el.innerHTML = `${hero(d)}${goal(d)}${challenge(d, lead)}${duel(d)}${totem(d)}${quests(d)}${potw(d, lead)}${badges(d)}${pick}${board(d)}${seasonCard(d)}${kudosCard(d)}${cities(d)}`;
    el.querySelector('#recap')?.addEventListener('click', () => openRecap(d));
    el.querySelector('#potw-pick')?.addEventListener('click', () => openPotwPicker(d.city, () => awardsPage(el, d.city)));
    el.querySelectorAll('.potw-img[data-potw]').forEach(async b => { try { const u = await potwUrl(b.dataset.potw); b.innerHTML = `<img src="${u}" alt="">`; } catch (e) { b.innerHTML = icon('alert'); } });
    el.querySelector('#ch-set')?.addEventListener('click', () => openChallengeForm(d, () => awardsPage(el, d.city)));
    el.querySelector('#aw-city')?.addEventListener('change', e => awardsPage(el, e.target.value));
    el.querySelectorAll('li[data-who]').forEach(li => { const go = () => { if (li.dataset.who !== state.boot?.user?.email) openProfile(li.dataset.who); }; li.addEventListener('click', go); li.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); });
    checkLevelUp(d); checkTotem(d);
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
