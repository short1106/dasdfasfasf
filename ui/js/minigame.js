/* Dulidan Web · minigame.js – Mini-Spiel, während eine Seite lädt (nur im Partikel-Übergang, wenn das Laden dauert)
   Aufbau: zwei Spiele im Wechsel: Runner (das D springt über Würfel, Leertaste/Klick) und Breakout (Maus/←→)
   · Spielt jemand, wartet der Übergang auf die Seite (bis 15 s), statt nach 4,5 s halb geladen aufzudecken · Rekord in dw_mini */
import { $, h, store, anim } from './util.js';
import { accentColors, settings } from './settings.js';

let on = false, played = false, raf = 0, cv, g, game, last = 0, score = 0, kind = 'runner', st = {}, input = { jump: false, x: null, l: false, r: false };
const best = () => store.get('dw_mini', {}) || {};

function initRunner() { st = { y: 0, vy: 0, obs: [], speed: 360, t: 0, next: 0.8, dead: false }; }
function initBreak() {
  const bricks = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) bricks.push({ x: 40 + c * 58, y: 40 + r * 22, alive: true, r });
  st = { px: 300, bx: 300, by: 260, vx: 210, vy: -240, bricks, dead: false };
}
function step(dt) {
  const W = 600, H = 300;
  if (kind === 'runner') {
    st.t += dt; st.speed += dt * 12;
    if (input.jump && st.y === 0) { st.vy = 620; played = true; }
    input.jump = false;
    st.vy -= 1700 * dt; st.y = Math.max(0, st.y + st.vy * dt); if (st.y === 0) st.vy = Math.max(0, st.vy);
    st.next -= dt; if (st.next <= 0) { st.obs.push({ x: W + 20, w: 18 + Math.random() * 16, hgt: 22 + Math.random() * 30 }); st.next = 0.7 + Math.random() * 0.9; }
    for (const o of st.obs) o.x -= st.speed * dt;
    st.obs = st.obs.filter(o => o.x > -40);
    for (const o of st.obs) if (o.x < 92 && o.x + o.w > 64 && st.y < o.hgt) { st.dead = true; }
    if (!st.dead) score = Math.floor(st.t * 10);
    else { save(); initRunner(); score = 0; }
  } else {
    const sp = 520;
    if (input.x != null) st.px += (input.x - st.px) * Math.min(1, dt * 14);
    if (input.l) st.px -= sp * dt; if (input.r) st.px += sp * dt;
    st.px = Math.max(45, Math.min(W - 45, st.px));
    st.bx += st.vx * dt; st.by += st.vy * dt;
    if (st.bx < 6 || st.bx > W - 6) st.vx *= -1;
    if (st.by < 6) st.vy = Math.abs(st.vy);
    if (st.by > H - 28 && st.by < H - 16 && Math.abs(st.bx - st.px) < 48 && st.vy > 0) { st.vy = -Math.abs(st.vy) * 1.03; st.vx += (st.bx - st.px) * 4; played = true; }
    for (const b of st.bricks) if (b.alive && st.bx > b.x && st.bx < b.x + 52 && st.by > b.y && st.by < b.y + 16) { b.alive = false; st.vy *= -1; score += 10; break; }
    if (st.by > H + 10 || !st.bricks.some(b => b.alive)) { save(); const s = score; initBreak(); score = st.bricks.some(b => b.alive) ? 0 : s; }
  }
}
function save() { const b = best(); if (score > (b[kind] || 0)) { b[kind] = score; store.set('dw_mini', b); } }
function draw() {
  const W = 600, H = 300, [c1, c2, c3] = accentColors();
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(7,6,11,.72)'; g.beginPath(); g.roundRect(0, 0, W, H, 18); g.fill();
  g.strokeStyle = 'rgba(255,122,230,.35)'; g.lineWidth = 1.5; g.stroke();
  g.font = '700 11px "JetBrains Mono",monospace'; g.fillStyle = '#a49cb6'; g.textAlign = 'left';
  g.fillText((kind === 'runner' ? 'DULIDAN-RUNNER · LEERTASTE / KLICK' : 'BREAKOUT · MAUS ODER ← →') + ' · SEITE LÄDT …', 18, 24);
  g.textAlign = 'right'; g.fillStyle = '#fff'; g.fillText(String(score).padStart(5, '0') + '  REKORD ' + String(best()[kind] || 0).padStart(5, '0'), W - 18, 24);
  if (kind === 'runner') {
    const gy = H - 50;
    g.strokeStyle = c2; g.shadowColor = c2; g.shadowBlur = 10; g.beginPath(); g.moveTo(16, gy); g.lineTo(W - 16, gy); g.stroke();
    for (let x = (-(st.t * st.speed) % 40) + 16; x < W - 16; x += 40) { g.fillStyle = 'rgba(255,122,230,.25)'; g.fillRect(x, gy + 8, 14, 2); }
    /* das D */
    const y = gy - st.y;
    g.fillStyle = c3; g.shadowColor = c3; g.shadowBlur = 16;
    g.beginPath(); g.moveTo(64, y); g.lineTo(64, y - 30); g.lineTo(78, y - 30); g.arc(78, y - 15, 15, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fill();
    g.fillStyle = '#07060b'; g.shadowBlur = 0; g.beginPath(); g.moveTo(71, y - 8); g.lineTo(71, y - 22); g.lineTo(78, y - 22); g.arc(78, y - 15, 7, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fill();
    g.shadowBlur = 12; g.shadowColor = c1;
    for (const o of st.obs) { g.fillStyle = c1; g.fillRect(o.x, gy - o.hgt, o.w, o.hgt); }
    g.shadowBlur = 0;
  } else {
    for (const b of st.bricks) if (b.alive) { g.fillStyle = [c1, c2, c3, '#ffe27a'][b.r]; g.shadowColor = g.fillStyle; g.shadowBlur = 8; g.beginPath(); g.roundRect(b.x, b.y, 52, 16, 4); g.fill(); }
    g.shadowBlur = 14; g.shadowColor = c3; g.fillStyle = c3; g.beginPath(); g.roundRect(st.px - 45, H - 26, 90, 9, 5); g.fill();
    g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.beginPath(); g.arc(st.bx, st.by, 6, 0, 7); g.fill(); g.shadowBlur = 0;
  }
}
function loop(t) {
  if (!on) return;
  const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
  step(dt); draw();
  $('#miniGame').dataset.score = score;
  raf = requestAnimationFrame(loop);
}
const kd = e => {
  if (!on) return;
  if (/^(Space|Arrow)/.test(e.code)) played = true;   /* jede Eingabe zählt als „spielt“ */
  if (e.code === 'Space' || e.code === 'ArrowUp') { input.jump = true; e.preventDefault(); }
  if (e.code === 'ArrowLeft') { input.l = true; input.x = null; e.preventDefault(); }
  if (e.code === 'ArrowRight') { input.r = true; input.x = null; e.preventDefault(); }
};
const ku = e => { if (e.code === 'ArrowLeft') input.l = false; if (e.code === 'ArrowRight') input.r = false; };
export function beginMini() {
  if (on || settings.miniGame === false || anim() === 'aus') return;
  on = true; played = false; score = 0;
  const n = (store.get('dw_mini_n', 0) || 0) + 1; store.set('dw_mini_n', n);
  kind = n % 2 ? 'runner' : 'break';
  kind === 'runner' ? initRunner() : initBreak();
  const box = $('#miniGame');
  cv = h('canvas', { width: 1200, height: 600, style: 'width:600px;height:300px' });
  cv.addEventListener('pointerdown', () => { input.jump = true; played = true; });
  cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); input.x = (e.clientX - r.left) / r.width * 600; });
  box.replaceChildren(cv); box.dataset.kind = kind; box.hidden = false;
  g = cv.getContext('2d'); g.scale(2, 2);
  addEventListener('keydown', kd, true); addEventListener('keyup', ku, true);
  last = 0; raf = requestAnimationFrame(loop);
}
export function endMini() {
  if (!on) return;
  on = false; cancelAnimationFrame(raf); save();
  removeEventListener('keydown', kd, true); removeEventListener('keyup', ku, true);
  input = { jump: false, x: null, l: false, r: false };
  const box = $('#miniGame'); box.classList.add('out');
  setTimeout(() => { box.hidden = true; box.classList.remove('out'); }, 300);
}
/* Wurde gespielt, darf der Übergang länger auf die Seite warten */
export const miniPlayed = () => on && played;
export const miniOn = () => on;
