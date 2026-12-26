/* Dulidan Web · keysound.js – Tastatur- und Klick-Soundpacks (alles live per Web Audio, keine Dateien)
   Aufbau: Klangbausteine (Rauschen, Ton, Zupfsaite nach Karplus-Strong, Glocke) · Packs · Auslöser (Oberfläche + Webseiten über Main) · Einstellung
   Packs: mechanisch, arcade, raumschiff, japan (Holzblock + Koto), russland (Glöckchen), kasachstan (Dombra). „Wie Design“ wählt passend zum Design.
   Aus Webseiten kommt nur die Art des Tastendrucks (Taste/Leer/Enter/Löschen/Klick), nie welche Taste. */
import { api } from './util.js';
import { settings, onSettings } from './settings.js';

export const PACKS = [
  ['aus', 'AUS'], ['auto', 'WIE DESIGN'], ['mechanisch', 'MECHANISCH'], ['arcade', 'ARCADE'],
  ['raumschiff', 'RAUMSCHIFF'], ['japan', 'KOTO 和'], ['russland', 'GLÖCKCHEN'], ['kasachstan', 'DOMBRA']
];
const BY_THEME = { dulidan: 'raumschiff', japan: 'japan', russland: 'russland', kasachstan: 'kasachstan' };
export const packNow = () => settings.soundpack === 'auto' ? (BY_THEME[settings.theme] || 'raumschiff') : settings.soundpack;

let ctx = null, out = null, noiseBuf = null;
function ac() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain(); out.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  out.gain.value = (settings.soundpackVol ?? 0.6) * 0.9;
  return ctx;
}
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];

/* Gefiltertes Rauschen: Anschlag, Klack, Holz */
function burst(dur, freq, q, gain, type = 'bandpass', at = 0) {
  const c = ac(), t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf; s.playbackRate.value = rnd(0.9, 1.1);
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
}
function tone(freq, dur, type, gain, slide = 0, at = 0) {
  const c = ac(), t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.03);
}
/* Glocke: unharmonische Teiltöne, die verschieden schnell verklingen */
function bell(f, gain, dur = 1.2, at = 0) {
  [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]].forEach(([m, a], i) => tone(f * m, dur / (1 + i * 0.8), 'sine', gain * a, 0, at));
}
/* Zupfsaite (Karplus-Strong), je Ton einmal berechnet und gemerkt */
const strings = new Map();
function pluck(f, gain, bright = 0.5, at = 0) {
  const c = ac(), key = Math.round(f) + ':' + bright;
  let b = strings.get(key);
  if (!b) {
    const sr = c.sampleRate, n = Math.round(sr * 0.9), p = Math.max(2, Math.round(sr / f));
    b = c.createBuffer(1, n, sr); const d = b.getChannelData(0), ring = new Float32Array(p);
    for (let i = 0; i < p; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    const damp = 0.996 - (1 - bright) * 0.01;
    for (let i = 0; i < n; i++) {
      const nx = (idx + 1) % p, v = ring[idx];
      ring[idx] = damp * (bright * v + (1 - bright) * 0.5 * (v + ring[nx]));
      d[i] = v; idx = nx;
    }
    strings.set(key, b);
  }
  const t = c.currentTime + at, s = c.createBufferSource(), g = c.createGain();
  s.buffer = b; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
  s.connect(g).connect(out); s.start(t);
}

/* Tonleitern: Hirajoshi (Japan), Moll (Russland), Dombra-Quarten (Kasachstan), Pentatonik (Arcade) */
const scale = (root, steps) => steps.map(s => root * Math.pow(2, s / 12));
const HIRA = scale(392, [0, 2, 3, 7, 8, 12, 14, 15]);
const RUS = scale(1046, [0, 3, 5, 7, 10, 12]);
const DOM = scale(196, [0, 2, 5, 7, 9, 12, 14, 17]);
const PENTA = scale(523, [0, 2, 4, 7, 9, 12, 14, 16]);

/* k = Taste, s = Leertaste, e = Enter, b = Löschen, c = Klick */
const LIB = {
  mechanisch: {
    k: () => { burst(0.012, rnd(3500, 5200), 0.9, 0.5, 'highpass'); burst(0.04, rnd(500, 700), 2.5, 0.35); },
    s: () => { burst(0.014, 2600, 0.8, 0.4, 'highpass'); burst(0.09, 260, 2, 0.6); },
    e: () => { burst(0.016, 3000, 0.8, 0.6, 'highpass'); burst(0.07, 420, 2, 0.6); burst(0.03, 1800, 3, 0.2, 'bandpass', 0.05); },
    b: () => { burst(0.01, 4200, 0.9, 0.4, 'highpass'); burst(0.035, 800, 2.5, 0.3); },
    c: () => { burst(0.008, 5000, 1, 0.35, 'highpass'); burst(0.02, 1200, 3, 0.2); }
  },
  arcade: {
    k: () => tone(pick(PENTA), 0.05, 'square', 0.12),
    s: () => tone(220, 0.07, 'square', 0.12, 0.5),
    e: () => { [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.07, 'square', 0.1, 0, i * 0.045)); },
    b: () => tone(330, 0.09, 'square', 0.11, 0.45),
    c: () => tone(1046, 0.03, 'square', 0.08)
  },
  raumschiff: {
    k: () => { tone(rnd(900, 1500), 0.08, 'sine', 0.16, rnd(1.4, 1.9)); burst(0.03, 6000, 4, 0.06); },
    s: () => { tone(180, 0.22, 'sawtooth', 0.06, 2.4); burst(0.18, 900, 1.2, 0.12, 'lowpass'); },
    e: () => { tone(300, 0.35, 'sine', 0.2, 4); tone(600, 0.3, 'triangle', 0.07, 3, 0.05); burst(0.3, 3000, 0.7, 0.08); },
    b: () => tone(1400, 0.12, 'sine', 0.14, 0.35),
    c: () => { tone(2400, 0.05, 'sine', 0.09, 0.6); }
  },
  japan: {
    k: () => { burst(0.05, rnd(1500, 2100), 14, 0.9); tone(rnd(780, 860), 0.05, 'sine', 0.08); },
    s: () => { burst(0.08, 900, 12, 1); tone(420, 0.08, 'sine', 0.1); },
    e: () => { pluck(pick(HIRA), 0.6, 0.6); pluck(HIRA[0] / 2, 0.35, 0.5, 0.06); },
    b: () => burst(0.05, 1200, 10, 0.8),
    c: () => burst(0.035, 2600, 16, 0.7)
  },
  russland: {
    k: () => bell(pick(RUS) * 2, 0.05, 0.5),
    s: () => bell(RUS[0], 0.08, 0.9),
    e: () => { bell(RUS[0] / 2, 0.12, 2); bell(RUS[2], 0.05, 1.2, 0.08); bell(RUS[4], 0.04, 1, 0.16); },
    b: () => bell(RUS[1], 0.05, 0.4),
    c: () => bell(RUS[5] * 2, 0.035, 0.3)
  },
  kasachstan: {
    k: () => pluck(pick(DOM.slice(2)), 0.38, 0.7),
    s: () => pluck(DOM[0], 0.45, 0.6),
    e: () => { pluck(DOM[0], 0.5, 0.65); pluck(DOM[3], 0.4, 0.65, 0.07); pluck(DOM[5], 0.35, 0.7, 0.14); },
    b: () => pluck(DOM[1], 0.3, 0.5),
    c: () => pluck(DOM[7], 0.22, 0.8)
  }
};

let last = 0;
export function keySound(kind, force) {
  const p = force || packNow();
  if (!LIB[p] || !LIB[p][kind]) return;
  /* Höchstens alle 18 ms, sonst klingt Auto-Wiederholung wie ein Presslufthammer */
  const now = performance.now();
  if (!force && now - last < 18) return;
  last = now;
  try { LIB[p][kind](); } catch {}
  /* Zähler für Tests */
  const r = document.documentElement; r.dataset.ks = (+r.dataset.ks || 0) + 1; r.dataset.ksLast = p + ':' + kind;
}
export const previewPack = p => { if (LIB[p]) ['k', 'k', 'k', 's', 'k', 'e'].forEach((k, i) => setTimeout(() => keySound(k, p), i * 120)); };

const kindOf = e => e.key === ' ' ? 's' : e.key === 'Enter' ? 'e' : (e.key === 'Backspace' || e.key === 'Delete') ? 'b' : (e.key.length === 1 ? 'k' : '');
const on = () => !!LIB[packNow()];

export function initKeySound() {
  /* Oberfläche: Adressleiste, Palette, Panels */
  addEventListener('keydown', e => { if (!on() || e.ctrlKey || e.metaKey || e.altKey) return; const k = kindOf(e); if (k) keySound(k); }, true);
  addEventListener('pointerdown', e => { if (on() && e.button === 0 && e.target.closest('button,a,.tab,.fx,[role=button]')) keySound('c'); }, true);
  /* Webseiten: der Tab-Preload meldet nur die Art, Main reicht es nur vom aktiven Tab weiter */
  const pages = () => api.keysound && api.keysound(on() && settings.soundpackPages !== false);
  pages();
  onSettings(k => { if (k === 'soundpack' || k === 'soundpackPages' || k === 'theme') pages(); });
}
export const onPageKey = k => { if (on() && 'ksebc'.includes(k) && k.length === 1) keySound(k); };
