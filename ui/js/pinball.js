/* Dulidan Web · pinball.js – Tab-Pinball: die offenen Tabs sind die Bumper
   Aufbau: Tisch 520×820 (logisch, skaliert) · Kugel mit Schwerkraft, 10 Teilschritte je Frame · Wände und Flipper als Strecken
   (Flipper geben ihre Drehgeschwindigkeit an die Kugel weiter) · Bumper = Tabs mit Favicon und Titel, 3 Treffer = „TAB GEZÜNDET“
   · Abschuss rechts (Leertaste halten = aufladen) · 3 Kugeln, Highscore lokal (dw_pinball)
   Steuerung: links ← / A / Umschalt links, rechts → / D / Umschalt rechts, Maus links/rechts, Esc beendet, R neu. */
import { $, h, store, anim } from './util.js';
import * as view from './view.js';
import { accentColors } from './settings.js';

const TW = 520, TH = 820, R = 9, G = 1150;
const WALLS = [[20, 640, 20, 120], [20, 120, 80, 40], [80, 40, 440, 40], [440, 40, 510, 110], [510, 110, 510, 820], [480, 270, 480, 640],
  [20, 640, 168, 732], [480, 640, 352, 732], [62, 520, 62, 600], [62, 600, 128, 650], [438, 520, 438, 600], [438, 600, 372, 650], [480, 812, 510, 812]];
const KICK = [[62, 520, 128, 650], [438, 520, 372, 650]];   /* Schleudern: geben Extra-Schwung */
let open = false, ctx = null, cv = null, g = null, raf = 0, last = 0, keys = { l: false, r: false, sp: false };
let ball, flip, bumpers, score, balls, charge, msg, msgT, best, over, hits, sparks;
const FL = { len: 80, rest: 0.52, up: -0.46 };

function reset(full) {
  if (full) { score = 0; balls = 3; over = false; hits = 0; }
  ball = { x: 495, y: 770, vx: 0, vy: 0, lane: true };
  charge = 0;
}
function build() {
  const tabs = (ctx.tabs() || []).slice(0, 14);
  const n = Math.max(3, tabs.length), pos = [];
  /* Bumper im oberen Tischteil verteilen: versetzte Reihen */
  const rows = n <= 4 ? [n] : n <= 7 ? [3, n - 3] : n <= 10 ? [3, 4, n - 7] : [4, 5, n - 9];
  rows.forEach((c, ri) => { for (let i = 0; i < c; i++) pos.push([70 + (i + 0.5) * (370 / c) + (ri % 2 ? 12 : 0), 150 + ri * 105]); });
  const [c1, c2, c3] = accentColors();
  bumpers = pos.map(([x, y], i) => {
    const t = tabs[i] || { title: ['DULIDAN', 'DREAM', 'DOMINATE'][i % 3] };
    const b = { x, y, r: 27, t, lit: 0, hits: 0, col: [c1, c2, c3][i % 3], img: null };
    if (t.favicon) { const im = new Image(); im.onload = () => { b.img = im; }; im.src = t.favicon; }
    return b;
  });
  flip = [{ x: 168, y: 732, a: FL.rest, w: 0, side: 1 }, { x: 352, y: 732, a: Math.PI - FL.rest, w: 0, side: -1 }];
  sparks = [];
}
const say = (t, ms = 1400) => { msg = t; msgT = performance.now() + ms; };

function segHit(b, ax, ay, bx, by, rest, sv) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.y - ay) * dy) / l2));
  const px = ax + t * dx, py = ay + t * dy;
  let nx = b.x - px, ny = b.y - py; const d = Math.hypot(nx, ny);
  if (d >= R || d === 0) return false;
  nx /= d; ny /= d;
  b.x = px + nx * R; b.y = py + ny * R;
  const [svx, svy] = sv ? sv(px, py) : [0, 0];
  const rvx = b.vx - svx, rvy = b.vy - svy, vn = rvx * nx + rvy * ny;
  if (vn < 0) { b.vx = rvx - (1 + rest) * vn * nx + svx; b.vy = rvy - (1 + rest) * vn * ny + svy; }
  return true;
}
function tip(f) { const a = f.a; return [f.x + Math.cos(a) * FL.len, f.y + Math.sin(a) * FL.len]; }

function physics(dt) {
  /* Flipper drehen */
  flip.forEach((f, i) => {
    const want = (i === 0 ? keys.l : keys.r) ? (i === 0 ? FL.up : Math.PI - FL.up) : (i === 0 ? FL.rest : Math.PI - FL.rest);
    const prev = f.a, sp = 22 * dt, d = want - f.a;
    f.a += Math.abs(d) < sp ? d : Math.sign(d) * sp;
    f.w = (f.a - prev) / dt;
  });
  const b = ball;
  if (b.lane) {
    if (keys.sp) charge = Math.min(1, charge + dt * 1.2);
    b.x = 495; b.vx = 0;
    if (!keys.sp && charge > 0) { b.vy = -(1050 + charge * 900); charge = 0; b.lane = false; }
    else { b.y = 770; b.vy = 0; return; }
  }
  b.vy += G * dt;
  b.x += b.vx * dt; b.y += b.vy * dt;
  for (const w of WALLS) segHit(b, ...w, 0.45);
  for (const [ax, ay, bx, by] of KICK) {
    if (segHit(b, ax, ay, bx, by, 0.4)) { const nx = by - ay, ny = -(bx - ax), l = Math.hypot(nx, ny), s = ax < 250 ? 1 : -1; b.vx += s * nx / l * 380; b.vy += s * ny / l * 380; score += 25; spark(b.x, b.y, '#ffe27a', 8); sfx(500, 0.05); }
  }
  flip.forEach(f => {
    const [tx, ty] = tip(f);
    segHit(b, f.x, f.y, tx, ty, 0.25, (px, py) => [-f.w * (py - f.y), f.w * (px - f.x)]);
  });
  for (const u of bumpers) {
    const dx = b.x - u.x, dy = b.y - u.y, d = Math.hypot(dx, dy);
    if (d < u.r + R && d > 0) {
      const nx = dx / d, ny = dy / d; b.x = u.x + nx * (u.r + R); b.y = u.y + ny * (u.r + R);
      const sp = Math.max(620, Math.hypot(b.vx, b.vy) * 0.9); b.vx = nx * sp; b.vy = ny * sp;
      u.lit = 1; u.hits++; hits++; score += 100; spark(u.x + nx * u.r, u.y + ny * u.r, u.col, 14); sfx(300 + u.hits * 90, 0.08);
      if (u.hits === 3) { score += 1000; say('TAB GEZÜNDET · ' + (u.t.title || '').slice(0, 18).toUpperCase() + ' +1000'); spark(u.x, u.y, '#fff', 40); }
    }
  }
  /* zurück in die Abschussbahn gerollt: wieder auf die Feder legen */
  if (b.x > 482 && b.y > 770 && Math.abs(b.vy) < 90) { b.lane = true; b.y = 770; b.vy = 0; }
  const v = Math.hypot(b.vx, b.vy); if (v > 2400) { b.vx *= 2400 / v; b.vy *= 2400 / v; }
  /* Ins Loch */
  if (b.y > TH + 30) {
    balls--;
    if (balls <= 0) { over = true; if (score > best) { best = score; store.set('dw_pinball', best); say('NEUER HIGHSCORE!', 4000); } else say('GAME OVER', 4000); }
    else { say('KUGEL WEG · NOCH ' + balls); reset(false); }
  }
}
let ac = null;
function sfx(f, len) {
  try { if (!ac) ac = new AudioContext(); const t = ac.currentTime, o = ac.createOscillator(), gn = ac.createGain(); o.type = 'square'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.5, t + len); gn.gain.setValueAtTime(0.07, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(gn); gn.connect(ac.destination); o.start(t); o.stop(t + len + 0.02); } catch {}
}
function spark(x, y, c, n) { if (anim() === 'aus') return; for (let i = 0; i < n; i++) { const a = Math.random() * 7, v = 80 + Math.random() * 260; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 0.4 + Math.random() * 0.4, c }); } }

function draw(t) {
  const s = Math.min(cv.width / TW, cv.height / TH), ox = (cv.width - TW * s) / 2, oy = (cv.height - TH * s) / 2;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  g.setTransform(s, 0, 0, s, ox, oy);
  const [c1, c2, c3] = accentColors();
  /* Tisch */
  const bg = g.createLinearGradient(0, 0, 0, TH); bg.addColorStop(0, '#120a1e'); bg.addColorStop(1, '#07060b');
  g.fillStyle = bg; g.beginPath(); g.moveTo(20, 640); g.lineTo(20, 120); g.lineTo(80, 40); g.lineTo(440, 40); g.lineTo(510, 110); g.lineTo(510, 820); g.lineTo(20, 820); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.04)'; g.lineWidth = 1;
  for (let y = 60; y < TH; y += 30) { g.beginPath(); g.moveTo(20, y); g.lineTo(480, y); g.stroke(); }
  g.lineCap = 'round';
  g.shadowBlur = 14; g.shadowColor = c2; g.strokeStyle = c2; g.lineWidth = 4;
  for (const [ax, ay, bx, by] of WALLS) { g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
  g.strokeStyle = '#ffe27a'; g.shadowColor = '#ffe27a';
  for (const [ax, ay, bx, by] of KICK) { g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
  /* Bumper */
  for (const u of bumpers) {
    u.lit = Math.max(0, u.lit - 0.04);
    const glow = u.hits >= 3 ? 1 : u.lit;
    g.shadowColor = u.col; g.shadowBlur = 18 + glow * 30;
    g.fillStyle = u.hits >= 3 ? u.col : '#1a1028'; g.beginPath(); g.arc(u.x, u.y, u.r + glow * 4, 0, 7); g.fill();
    g.strokeStyle = u.col; g.lineWidth = 3; g.stroke();
    g.shadowBlur = 0;
    if (u.img) g.drawImage(u.img, u.x - 10, u.y - 10, 20, 20);
    else { g.fillStyle = '#fff'; g.font = '800 15px "Space Grotesk",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(((u.t.title || '?').trim()[0] || '?').toUpperCase(), u.x, u.y + 1); }
    g.fillStyle = 'rgba(239,234,247,.75)'; g.font = '600 9px "JetBrains Mono",monospace'; g.textAlign = 'center'; g.textBaseline = 'top';
    g.fillText((u.t.title || '').slice(0, 14), u.x, u.y + u.r + 6);
    for (let k = 0; k < 3; k++) { g.fillStyle = k < u.hits ? u.col : 'rgba(255,255,255,.15)'; g.beginPath(); g.arc(u.x - 8 + k * 8, u.y + u.r + 20, 2.4, 0, 7); g.fill(); }
  }
  /* Flipper */
  g.shadowBlur = 16; g.shadowColor = c3; g.strokeStyle = c3; g.lineWidth = 13;
  for (const f of flip) { const [tx, ty] = tip(f); g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(tx, ty); g.stroke(); }
  g.fillStyle = '#fff'; for (const f of flip) { g.beginPath(); g.arc(f.x, f.y, 4, 0, 7); g.fill(); }
  /* Abschuss-Feder */
  g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(484, 790, 24, 26);
  if (ball.lane) { g.fillStyle = c1; g.fillRect(484, 790 + charge * 24, 24, 26 - charge * 24); }
  /* Kugel */
  g.shadowBlur = 20; g.shadowColor = '#fff';
  const bgr = g.createRadialGradient(ball.x - 3, ball.y - 3, 1, ball.x, ball.y, R); bgr.addColorStop(0, '#fff'); bgr.addColorStop(1, '#b9b2cc');
  g.fillStyle = bgr; g.beginPath(); g.arc(ball.x, ball.y, R, 0, 7); g.fill();
  g.shadowBlur = 0;
  /* Funken */
  g.globalCompositeOperation = 'lighter';
  for (let i = sparks.length - 1; i >= 0; i--) { const p = sparks[i]; p.l -= 1 / 60; if (p.l <= 0) { sparks.splice(i, 1); continue; } p.x += p.vx / 60; p.y += p.vy / 60; p.vy += 5; g.globalAlpha = Math.min(1, p.l * 2); g.fillStyle = p.c; g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  /* Anzeige */
  g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = '#fff'; g.font = '800 22px "JetBrains Mono",monospace';
  g.fillText(String(score).padStart(7, '0'), 34, 54);
  g.font = '600 10px "JetBrains Mono",monospace'; g.fillStyle = '#a49cb6';
  g.fillText('KUGELN ' + '●'.repeat(Math.max(0, balls)) + '   BEST ' + best, 34, 82);
  if (ball.lane && !over) { g.textAlign = 'right'; g.fillStyle = c1; g.fillText('LEERTASTE HALTEN ▲', 470, 790); }
  if (msg && t < msgT) { g.textAlign = 'center'; g.font = '800 20px "Space Grotesk",sans-serif'; g.fillStyle = '#fff'; g.shadowBlur = 20; g.shadowColor = c2; g.fillText(msg, 250, 520); g.shadowBlur = 0; }
  if (over) { g.textAlign = 'center'; g.font = '600 12px "JetBrains Mono",monospace'; g.fillStyle = '#a49cb6'; g.fillText('R = NOCHMAL · ESC = ZURÜCK ZUM SURFEN', 250, 560); }
}
function loop(t) {
  if (!open) return;
  const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
  if (!over) { const n = 10; for (let i = 0; i < n; i++) physics(dt / n); }
  draw(t);
  const el = $('#pinball'); el.dataset.score = score; el.dataset.balls = balls; el.dataset.hits = hits; el.dataset.lane = ball.lane ? '1' : '0'; el.dataset.by = Math.round(ball.y);
  raf = requestAnimationFrame(loop);
}
function key(e, down) {
  if (!open) return;
  const k = e.code;
  if (down && k === 'Escape') { e.preventDefault(); stopPinball(); return; }
  if (down && k === 'KeyR' && over) { reset(true); build(); return; }
  let used = true;
  if (k === 'ArrowLeft' || k === 'KeyA' || k === 'ShiftLeft') keys.l = down;
  else if (k === 'ArrowRight' || k === 'KeyD' || k === 'ShiftRight' || k === 'KeyL') keys.r = down;
  else if (k === 'Space' || k === 'ArrowDown') keys.sp = down;
  else used = false;
  if (used) { e.preventDefault(); e.stopPropagation(); if (down && !e.repeat && (k !== 'Space' && k !== 'ArrowDown')) sfx(180, 0.04); }
}
const kd = e => key(e, true), ku = e => key(e, false);
function size() { if (!cv) return; cv.width = innerWidth * devicePixelRatio; cv.height = cv.clientHeight * devicePixelRatio; }
export async function startPinball() {
  if (open) return;
  open = true; best = store.get('dw_pinball', 0) || 0;
  await view.hold('pinball');
  const el = $('#pinball');
  cv = h('canvas', { class: 'pb-cv', id: 'pbCanvas' });
  cv.addEventListener('pointerdown', e => { if (ball.lane) keys.sp = true; else if (e.clientX < innerWidth / 2) keys.l = true; else keys.r = true; });
  addEventListener('pointerup', pu);
  el.replaceChildren(cv, h('div', { class: 'pb-help mono' }, '← / A FLIPPER LINKS · → / D FLIPPER RECHTS · LEERTASTE ABSCHUSS · ESC ZURÜCK'));
  el.hidden = false;
  size(); g = cv.getContext('2d');
  reset(true); build(); say('TAB-PINBALL · DEINE TABS SIND DIE BUMPER', 2200);
  addEventListener('keydown', kd, true); addEventListener('keyup', ku, true); addEventListener('resize', size);
  last = 0; raf = requestAnimationFrame(loop);
}
const pu = () => { keys.l = keys.r = false; keys.sp = false; };
export function stopPinball() {
  if (!open) return;
  open = false; cancelAnimationFrame(raf);
  removeEventListener('keydown', kd, true); removeEventListener('keyup', ku, true); removeEventListener('resize', size); removeEventListener('pointerup', pu);
  keys = { l: false, r: false, sp: false };
  $('#pinball').hidden = true; view.release('pinball');
}
export const pinballOpen = () => open;
export function initPinball(c) { ctx = c; }
