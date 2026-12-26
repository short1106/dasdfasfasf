/* Dulidan Web · fun.js – kleine Extras: QR-Code-Beamer, Klick-Combo, Lade-Fakten in der Adressleiste, Retro-Arcade-Startseite
   Aufbau: QR (shared/qr.js, Neon-Karte mit Welle, Halten der View) · Combo (schnelle Aktionen → „5x MEGA-SURFER!“ mit Funken)
   · Fakten (Seite lädt > 1,2 s → Fakt in der Adressleiste) · CRT (Konami-Code auf der Startseite oder Palette, Einstellung crt) */
import { $, h, toast, anim } from './util.js';
import * as view from './view.js';
import { settings, setSetting, onSettings, accentColors } from './settings.js';
import { fact } from './facts.js';

/* ===== QR-Code-Beamer ===== */
let qrOpen = false;
export async function showQR(url, title) {
  if (!url || !window.DW_QR) return;
  if (qrOpen) return closeQR();
  let q;
  try { q = window.DW_QR.make(url); } catch { toast('Adresse zu lang für einen QR-Code'); return; }
  qrOpen = true;
  await view.hold('qr');
  const box = $('#qrBox');
  const S = Math.max(6, Math.floor(340 / (q.size + 8))), W = (q.size + 8) * S;
  const cv = h('canvas', { width: W * 2, height: W * 2, style: `width:${W}px;height:${W}px`, id: 'qrCanvas' });
  const [c1, c2, c3] = accentColors();
  box.replaceChildren(h('div', { class: 'qr-card', onclick: e => e.stopPropagation() },
    h('small', { class: 'mono' }, 'HANDY-KAMERA DRAUFHALTEN'),
    h('div', { class: 'qr-frame' }, cv, h('i', { class: 'qr-scan' })),
    h('b', { class: 'qr-t' }, title || ''), h('span', { class: 'qr-u mono' }, url.replace(/^https?:\/\//, '').slice(0, 80)),
    h('div', { class: 'qr-acts' }, h('button', { class: 'btn ghost fx', onclick: () => navigator.clipboard.writeText(url).then(() => toast('Link kopiert')) }, 'Link kopieren'), h('button', { class: 'btn fx', id: 'qrClose', onclick: closeQR }, 'Fertig'))));
  box.hidden = false;
  box.dataset.size = q.size;
  const g = cv.getContext('2d'); g.scale(2, 2);
  /* Helle Karte, dunkle Module: so lesen alle Kameras (umgekehrt nicht jede) */
  const bg = g.createLinearGradient(0, 0, W, W); bg.addColorStop(0, '#fff'); bg.addColorStop(1, '#ffe9fb');
  const cells = [];
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(x, y)) cells.push([x, y, Math.hypot(x - q.size / 2, y - q.size / 2)]);
  const finder = (x, y) => (x < 7 && y < 7) || (x >= q.size - 7 && y < 7) || (x < 7 && y >= q.size - 7);
  const t0 = performance.now(), dur = anim() === 'aus' ? 0 : 700, maxD = q.size * 0.75;
  const frame = t => {
    if (!qrOpen) return;
    const k = dur ? Math.min(1, (t - t0) / dur) : 1;
    g.clearRect(0, 0, W, W); g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, W, W, 18); g.fill();
    for (const [x, y, d] of cells) {
      const a = Math.max(0, Math.min(1, (k * maxD * 1.3 - d) / 3));
      if (!a) continue;
      const sc = 0.4 + 0.6 * a, px = (x + 4) * S + S * (1 - sc) / 2, py = (y + 4) * S + S * (1 - sc) / 2;
      g.fillStyle = finder(x, y) ? '#3a0b55' : '#07060b';
      g.beginPath(); g.roundRect(px, py, S * sc + 0.4, S * sc + 0.4, finder(x, y) ? 1.5 : S * 0.32); g.fill();
    }
    /* Mitte: kleines D-Logo (Fehlerkorrektur M verkraftet das bei kleiner Fläche nicht sicher, darum nur als Rahmen-Glanz) */
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  cv.style.boxShadow = `0 0 40px -6px ${c2}, 0 0 90px -20px ${c1}`;
  box.style.setProperty('--c3', c3);
}
export function closeQR() { if (!qrOpen) return; qrOpen = false; $('#qrBox').hidden = true; view.release('qr'); }

/* ===== Klick-Combo ===== */
const LEVELS = [[20, 'DULIDAN-DOMINATOR'], [12, 'GODLIKE'], [8, 'ULTRA-SURFER'], [5, 'MEGA-SURFER'], [3, 'COMBO']];
let combo = 0, comboT = 0, lastHit = 0;
export function hit(kind) {
  if (settings.combo === false) return;
  const now = performance.now();
  if (now - lastHit < 60) return;            /* doppelte Meldungen derselben Aktion zählen nicht */
  combo = now - lastHit < 1700 ? combo + 1 : 1;
  lastHit = now;
  clearTimeout(comboT);
  comboT = setTimeout(() => { combo = 0; const el = $('#combo'); el.classList.remove('on'); }, 1800);
  if (combo < 3) return;
  const el = $('#combo'), lv = LEVELS.find(l => combo >= l[0]);
  el.replaceChildren(h('b', {}, combo + '×'), h('span', {}, lv[1] + '!'));
  el.dataset.n = combo; el.dataset.kind = kind || '';
  el.classList.add('on'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  if (anim() !== 'aus') sparks(el, Math.min(14, 3 + combo));
}
function sparks(el, n) {
  const r = el.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const s = h('i', { class: 'cb-spark' }); document.body.appendChild(s);
    s.style.left = r.left + r.width / 2 + 'px'; s.style.top = r.top + r.height / 2 + 'px';
    const a = Math.random() * Math.PI * 2, d = 20 + Math.random() * 46;
    s.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d - 3}px,${Math.sin(a) * d * 0.6 - 3}px) scale(.2)`, opacity: 0 }], { duration: 500 + Math.random() * 300, easing: 'cubic-bezier(.1,.8,.3,1)' }).onfinish = () => s.remove();
  }
}
export const comboNow = () => combo;

/* ===== Lade-Fakten in der Adressleiste ===== */
let factT = 0;
export function loading(on) {
  const el = $('#omniFact');
  clearTimeout(factT);
  if (!on || settings.loadFacts === false) { el.classList.remove('on'); return; }
  factT = setTimeout(() => {
    const [k, t] = fact();
    el.replaceChildren(h('em', { class: 'mono' }, 'WUSSTEST DU? · ' + k), h('span', {}, t));
    el.classList.add('on');
  }, 1200);
}

/* ===== Retro-Arcade-Startseite (CRT) ===== */
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let kpos = 0, kval = null;
const applyCrt = () => document.documentElement.classList.toggle('crt', !!settings.crt);
export function toggleCrt() {
  setSetting('crt', !settings.crt);
  toast(settings.crt ? '▓ RETRO-ARCADE AN · INSERT COIN ▓' : 'Zurück in die Zukunft');
}
export function initFun({ isHome }) {
  applyCrt();
  onSettings(k => { if (k === 'crt') applyCrt(); });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && qrOpen) { e.preventDefault(); closeQR(); return; }
    if (!isHome()) { kpos = 0; return; }
    /* Auch im (leeren) Suchfeld der Startseite: dort steht meist der Fokus. „b“ landet kurz im Feld und wird beim Treffer wieder entfernt */
    const inp = /INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '') ? e.target : null;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const was = kpos;
    kpos = k === KONAMI[kpos] ? kpos + 1 : k === KONAMI[0] ? 1 : 0;
    if (kpos === 1 && was !== 1) kval = inp ? inp.value : null;
    if (kpos === 1 && inp && inp.value) kpos = 0;          /* nur im leeren Feld, getippter Text bleibt unberührt */
    if (kpos === KONAMI.length) {
      kpos = 0; e.preventDefault();
      /* Pfeile/„b“ haben evtl. Vorschläge gewählt oder getippt: Feld wieder leeren */
      if (inp && kval !== null) setTimeout(() => { inp.value = kval; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }, 0);
      toggleCrt();
    }
  }, true);
  const qb = $('#qrBox'); if (qb) qb.addEventListener('click', closeQR);
}
