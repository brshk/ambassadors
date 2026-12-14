// Режим «у кишені»: чорний екран, який не гасне й не реагує на випадкові дотики, поки триває запис маршруту.
import { t } from './i18n.js';
import { esc } from './util.js';

const HOLD_MS = 1500;
let box = null, timer = null, info = null;

export function openPocket(getInfo) {
  if (box) return;
  info = getInfo;
  box = document.createElement('div');
  box.className = 'pocket';
  box.innerHTML = `
    <div class="pocket-body">
      <div class="pocket-time" id="pk-time"></div>
      <p id="pk-dist"></p>
      <p id="pk-gps"></p>
      <p class="pocket-warn" id="pk-warn" hidden></p>
    </div>
    <p class="pocket-hint">${esc(t('pocketHint'))}</p>
    <button type="button" class="pocket-unlock" id="pk-exit">${esc(t('pocketExit'))}</button>`;
  document.body.appendChild(box);
  // дотики в кишені нічого не роблять: ні прокрутки, ні оновлення сторінки
  box.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  box.addEventListener('contextmenu', e => e.preventDefault());
  const btn = box.querySelector('#pk-exit');
  let hold = null;
  const stop = () => { clearTimeout(hold); hold = null; btn.classList.remove('holding'); };
  btn.addEventListener('pointerdown', () => { stop(); btn.classList.add('holding'); hold = setTimeout(closePocket, HOLD_MS); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => btn.addEventListener(n, stop));
  btn.addEventListener('keydown', e => { if (e.key === 'Enter') closePocket(); });
  try { document.documentElement.requestFullscreen?.()?.catch(() => {}); } catch (e) { /* iPhone не вміє */ }
  timer = setInterval(update, 1000);
  update();
}

function update() {
  if (!box) return;
  const i = info?.();
  if (!i) return closePocket();
  box.querySelector('#pk-time').textContent = i.time;
  box.querySelector('#pk-dist').textContent = i.distance;
  box.querySelector('#pk-gps').textContent = i.gps;
  const warn = box.querySelector('#pk-warn');
  warn.textContent = i.warn || ''; warn.hidden = !i.warn;
  // напис трохи пересувається, щоб не «випалювати» екран
  const k = Math.floor(Date.now() / 60000) % 4;
  box.querySelector('.pocket-body').style.transform = `translate(${[0, 8, 0, -8][k]}px, ${[-12, 0, 12, 0][k]}px)`;
}

export function closePocket() {
  clearInterval(timer); timer = null;
  box?.remove(); box = null;
  try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch (e) { /* */ }
}
