/* Dulidan Web · piano.js – Tastatur-Klavier & Beatmaker (Strg+Umschalt+K)
   Aufbau: Instrumente live per Web Audio (Sci-Fi-Synth, Japan-Flöte, Russland-Bass, Dombra, Arcade; „Wie Design“) · Tasten nach Position (e.code,
   gleich auf QWERTZ/QWERTY) · Oktave Y/X · Beatmaker 16 Schritte × 4 Drums (Leertaste spielt, 1–4 live) · Bühne mit Funken und Spektrum
   Läuft in der Oberfläche über der versteckten View; Esc schließt. */
import { $, h, anim } from './util.js';
import * as view from './view.js';
import { settings, accentColors } from './settings.js';

const KEYS = [['KeyA', 'A', 0], ['KeyW', 'W', 1], ['KeyS', 'S', 2], ['KeyE', 'E', 3], ['KeyD', 'D', 4], ['KeyF', 'F', 5], ['KeyT', 'T', 6], ['KeyG', 'G', 7], ['KeyY', 'Z', 8], ['KeyH', 'H', 9],
  ['KeyU', 'U', 10], ['KeyJ', 'J', 11], ['KeyK', 'K', 12], ['KeyO', 'O', 13], ['KeyL', 'L', 14], ['KeyP', 'P', 15], ['Semicolon', 'Ö', 16]];
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'H'];
const INSTR = [['auto', 'WIE DESIGN'], ['scifi', 'SCI-FI-SYNTH'], ['flute', 'JAPAN-FLÖTE 和'], ['bass', 'RUSSLAND-BASS'], ['dombra', 'DOMBRA'], ['arcade', 'ARCADE']];
const DRUMS = ['KICK', 'SNARE', 'HAT', 'CLAP'];
let open = false, ac = null, out = null, an = null, inst = 'auto', oct = 0, voices = new Map(), grid = DRUMS.map(() => new Array(16).fill(false)), playing = false, step = 0, nextT = 0, bpm = 112, schedT = 0, raf = 0, played = 0;
const instNow = () => inst !== 'auto' ? inst : ({ japan: 'flute', russland: 'bass', kasachstan: 'dombra' })[settings.theme] || 'scifi';
const freq = n => 261.63 * Math.pow(2, (n + oct * 12) / 12);

function audio() {
  if (ac) return ac;
  ac = new AudioContext();
  out = ac.createGain(); out.gain.value = 0.55;
  const delay = ac.createDelay(1), fb = ac.createGain(), wet = ac.createGain();
  delay.delayTime.value = 0.28; fb.gain.value = 0.32; wet.gain.value = 0.22;
  out.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet);
  an = ac.createAnalyser(); an.fftSize = 256;
  out.connect(an); wet.connect(an); an.connect(ac.destination);
  return ac;
}
const noiseBuf = (() => { let b = null; return () => { if (b) return b; b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }; })();
/* Dombra: Karplus-Strong (Rauschen in einer kurzen, gedämpften Schleife), je Ton einmal gerechnet */
const ksCache = new Map();
function pluck(f) {
  const k = Math.round(f);
  if (ksCache.has(k)) return ksCache.get(k);
  const sr = ac.sampleRate, n = Math.round(sr * 1.6), b = ac.createBuffer(1, n, sr), d = b.getChannelData(0), p = Math.max(2, Math.round(sr / f)), ring = new Float32Array(p);
  for (let i = 0; i < p; i++) ring[i] = Math.random() * 2 - 1;
  for (let i = 0, j = 0; i < n; i++, j = (j + 1) % p) { const v = ring[j]; d[i] = v; ring[j] = 0.497 * (v + ring[(j + 1) % p]); }
  ksCache.set(k, b); return b;
}
function noteOn(code, n) {
  audio(); if (ac.state === 'suspended') ac.resume();
  if (voices.has(code)) return;
  const t = ac.currentTime, f = freq(n), kind = instNow(), g = ac.createGain(), nodes = [];
  g.connect(out);
  const osc = (type, fr, det = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = fr; o.detune.value = det; nodes.push(o); return o; };
  if (kind === 'scifi') {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 9; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(4200, t + 0.12); lp.frequency.exponentialRampToValueAtTime(1400, t + 0.6);
    lp.connect(g); osc('sawtooth', f, -9).connect(lp); osc('sawtooth', f, 9).connect(lp); osc('square', f / 2).connect(lp);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.02);
  } else if (kind === 'flute') {
    const o = osc('sine', f), vib = osc('sine', 5.2), vg = ac.createGain(); vg.gain.value = f * 0.012; vib.connect(vg); vg.connect(o.frequency); o.connect(g);
    const br = ac.createBufferSource(); br.buffer = noiseBuf(); br.loop = true; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 2; const bg = ac.createGain(); bg.gain.value = 0.05;
    br.connect(bp); bp.connect(bg); bg.connect(g); nodes.push(br);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.3, t + 0.09);
  } else if (kind === 'bass') {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1600, t); lp.frequency.exponentialRampToValueAtTime(380, t + 0.25); lp.Q.value = 4; lp.connect(g);
    osc('sawtooth', f / 2).connect(lp); osc('square', f / 4).connect(lp);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.42, t + 0.008); g.gain.exponentialRampToValueAtTime(0.25, t + 0.3);
  } else if (kind === 'dombra') {
    const s = ac.createBufferSource(); s.buffer = pluck(f); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800; s.connect(lp); lp.connect(g); nodes.push(s);
    g.gain.value = 0.6;
  } else {
    const o = osc('square', f); o.frequency.setValueAtTime(f * 2, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05); o.connect(g);
    g.gain.setValueAtTime(0.13, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  }
  nodes.forEach(o => o.start(t));
  voices.set(code, { g, nodes, oneShot: kind === 'dombra' || kind === 'arcade' });
  played++; $('#piano').dataset.played = played; $('#piano').dataset.last = kind + ':' + NAMES[((n % 12) + 12) % 12];
  light(code, n, true);
}
function noteOff(code) {
  const v = voices.get(code); if (!v) return;
  voices.delete(code); light(code, 0, false);
  const t = ac.currentTime, rel = v.oneShot ? 1.6 : 0.35;
  v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(Math.max(0.0001, v.g.gain.value), t); v.g.gain.exponentialRampToValueAtTime(0.0001, t + rel);
  v.nodes.forEach(o => { try { o.stop(t + rel + 0.05); } catch {} });
}
function drum(i, t = ac.currentTime) {
  const g = ac.createGain(); g.connect(out);
  if (i === 0) { const o = ac.createOscillator(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.connect(g); o.start(t); o.stop(t + 0.4); }
  else {
    const s = ac.createBufferSource(); s.buffer = noiseBuf(); const f = ac.createBiquadFilter();
    f.type = i === 2 ? 'highpass' : 'bandpass'; f.frequency.value = i === 2 ? 7500 : i === 1 ? 1800 : 1200; f.Q.value = i === 3 ? 1.5 : 0.8;
    s.connect(f); f.connect(g);
    const len = i === 2 ? 0.05 : 0.18;
    if (i === 3) { g.gain.setValueAtTime(0.0001, t); [0, 0.012, 0.024].forEach(d => { g.gain.setValueAtTime(0.7, t + d); g.gain.exponentialRampToValueAtTime(0.05, t + d + 0.01); }); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); }
    else { g.gain.setValueAtTime(i === 2 ? 0.35 : 0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); }
    if (i === 1) { const o = ac.createOscillator(); o.frequency.value = 190; const og = ac.createGain(); og.gain.setValueAtTime(0.4, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1); o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.12); }
    s.start(t); s.stop(t + len + 0.05);
  }
  const p = $('#piano'); p.dataset.drums = (+p.dataset.drums || 0) + 1;
  setTimeout(() => flashDrum(i), Math.max(0, (t - ac.currentTime) * 1000));
}
/* Beatmaker: vorausplanen (25 ms Takt, 120 ms Vorlauf), damit der Rhythmus auch unter Last sauber bleibt */
function sched() {
  const dt = 60 / bpm / 4;
  while (nextT < ac.currentTime + 0.12) {
    grid.forEach((row, i) => { if (row[step]) drum(i, nextT); });
    const s = step; setTimeout(() => markStep(s), Math.max(0, (nextT - ac.currentTime) * 1000));
    step = (step + 1) % 16; nextT += dt;
  }
}
function play(on) {
  audio(); if (ac.state === 'suspended') ac.resume();
  playing = on ?? !playing;
  clearInterval(schedT);
  if (playing) { step = 0; nextT = ac.currentTime + 0.05; schedT = setInterval(sched, 25); sched(); }
  else markStep(-1);
  const b = $('#pnPlay'); if (b) b.textContent = playing ? '■ STOP' : '▶ BEAT';
}

/* ===== Bühne ===== */
function light(code, n, on) {
  const k = document.querySelector(`.pn-k[data-code="${code}"]`);
  if (k) k.classList.toggle('on', on);
  if (on && k && anim() !== 'aus') {
    const r = k.getBoundingClientRect(), st = $('#pnStage').getBoundingClientRect(), [c1, c2, c3] = accentColors();
    for (let i = 0; i < 6; i++) {
      const s = h('i', { class: 'pn-note' }, i ? '' : NAMES[((n % 12) + 12) % 12]);
      s.style.left = (r.left - st.left + r.width / 2) + 'px'; s.style.top = (r.top - st.top) + 'px'; s.style.color = [c1, c2, c3][i % 3];
      $('#pnStage').appendChild(s);
      s.animate([{ transform: 'translate(-50%,0) scale(1)', opacity: 1 }, { transform: `translate(${-50 + (Math.random() * 120 - 60)}%,${-120 - Math.random() * 160}px) scale(${i ? 0.4 : 1.4})`, opacity: 0 }], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.1,.7,.3,1)' }).onfinish = () => s.remove();
    }
  }
}
function markStep(s) { document.querySelectorAll('.pn-step').forEach(c => c.classList.toggle('now', +c.dataset.s === s)); }
function flashDrum(i) { const r = document.querySelector(`.pn-row[data-r="${i}"] .pn-lab`); if (r) { r.classList.remove('hit'); void r.offsetWidth; r.classList.add('hit'); } }
function scope() {
  if (!open) return;
  const cv = $('#pnScope'), g = cv.getContext('2d'), W = cv.width = cv.clientWidth * 2, H = cv.height = cv.clientHeight * 2;
  g.clearRect(0, 0, W, H);
  if (an) {
    const d = new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(d);
    const [c1, c2] = accentColors(), grd = g.createLinearGradient(0, H, 0, 0); grd.addColorStop(0, c1); grd.addColorStop(1, c2);
    g.fillStyle = grd;
    const n = 64, w = W / n;
    for (let i = 0; i < n; i++) { const v = d[Math.floor(i * d.length / n / 1.4)] / 255; g.globalAlpha = 0.25 + v * 0.75; g.fillRect(i * w + 2, H - v * H, w - 4, v * H); }
  }
  raf = requestAnimationFrame(scope);
}
function build() {
  const p = $('#piano');
  const instRow = h('div', { class: 'pn-inst', id: 'pnInst' }, ...INSTR.map(([k, n]) => h('button', { class: 'fx' + (inst === k ? ' on' : ''), dataset: { v: k }, onclick: e => { inst = k; [...e.currentTarget.parentNode.children].forEach(c => c.classList.toggle('on', c === e.currentTarget)); $('#pnName').textContent = instLabel(); } }, n)));
  const keys = h('div', { class: 'pn-keys' }, ...KEYS.map(([code, lab, n]) => h('button', { class: 'pn-k' + ([1, 3, 6, 8, 10, 13, 15].includes(n) ? ' blk' : ''), dataset: { code }, onpointerdown: () => noteOn(code, n), onpointerup: () => noteOff(code), onpointerleave: () => noteOff(code) }, h('b', {}, lab), h('small', {}, NAMES[n % 12]))));
  const beat = h('div', { class: 'pn-beat' }, ...DRUMS.map((d, i) => h('div', { class: 'pn-row', dataset: { r: i } }, h('button', { class: 'pn-lab mono', onclick: () => { audio(); drum(i); } }, (i + 1) + ' · ' + d),
    ...grid[i].map((on, s) => h('button', { class: 'pn-step' + (on ? ' on' : '') + (s % 4 === 0 ? ' bar' : ''), dataset: { s }, onclick: e => { grid[i][s] = !grid[i][s]; e.currentTarget.classList.toggle('on', grid[i][s]); } })))));
  p.replaceChildren(
    h('div', { class: 'pn-head' }, h('small', { class: 'mono' }, 'TASTATUR-KLAVIER & BEATMAKER'), h('h2', { id: 'pnName' }, instLabel()), instRow),
    h('div', { class: 'pn-stage', id: 'pnStage' }, h('canvas', { id: 'pnScope', class: 'pn-scope' }), keys),
    h('div', { class: 'pn-ctl' }, h('button', { class: 'btn fx', id: 'pnPlay', onclick: () => play() }, playing ? '■ STOP' : '▶ BEAT'),
      h('label', { class: 'mono' }, 'TEMPO ', h('input', { type: 'range', min: 70, max: 170, value: bpm, oninput: e => { bpm = +e.target.value; $('#pnBpm').textContent = bpm; } }), h('b', { id: 'pnBpm' }, String(bpm))),
      h('button', { class: 'btn ghost fx', onclick: () => { grid = DRUMS.map((_, i) => new Array(16).fill(false).map((_, s) => [s % 4 === 0, s % 8 === 4, s % 2 === 0, s === 12][i])); build(); } }, 'Vorlage'),
      h('button', { class: 'btn ghost fx', onclick: () => { grid = DRUMS.map(() => new Array(16).fill(false)); build(); } }, 'Leeren'),
      h('span', { class: 'pn-help mono' }, 'TASTEN A–Ö SPIELEN · Y/X OKTAVE · LEERTASTE BEAT · 1–4 DRUMS · ESC ZU')),
    beat);
}
const instLabel = () => (INSTR.find(i => i[0] === instNow()) || INSTR[1])[1] + (inst === 'auto' ? ' · PASSEND ZUM DESIGN' : '') + (oct ? ` · OKTAVE ${oct > 0 ? '+' : ''}${oct}` : '');

function key(e) {
  if (!open) return;
  if (e.key === 'Escape') { e.preventDefault(); togglePiano(false); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault(); e.stopPropagation();
  if (e.repeat) return;
  const k = KEYS.find(x => x[0] === e.code);
  if (k) return noteOn(k[0], k[2]);
  if (e.code === 'KeyZ') { oct = Math.max(-2, oct - 1); $('#pnName').textContent = instLabel(); }
  else if (e.code === 'KeyX') { oct = Math.min(2, oct + 1); $('#pnName').textContent = instLabel(); }
  else if (e.code === 'Space') play();
  else if (/^Digit[1-4]$/.test(e.code)) { audio(); drum(+e.code.slice(5) - 1); }
}
function keyUp(e) { if (!open) return; const k = KEYS.find(x => x[0] === e.code); if (k) noteOff(k[0]); }

export async function togglePiano(force) {
  const want = force ?? !open;
  if (want === open) return;
  open = want;
  const p = $('#piano');
  if (open) {
    await view.hold('piano');
    build(); p.hidden = false; audio(); if (ac.state === 'suspended') ac.resume();
    raf = requestAnimationFrame(scope);
  } else {
    play(false); [...voices.keys()].forEach(noteOff);
    p.hidden = true; cancelAnimationFrame(raf);
    view.release('piano');
  }
}
export function initPiano() {
  addEventListener('keydown', key, true);
  addEventListener('keyup', keyUp, true);
}
export const pianoOpen = () => open;
