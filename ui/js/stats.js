/* Dulidan Web · stats.js – kleine Jahres-Statistik für „Dulidan Wrapped“ (nur lokal, nie hochgeladen)
   Aufbau: Speicher je Jahr (dw_stats_<jahr>) · Zähler (bump) · Minutentakt (aktive Zeit je Stunde/Tag, Musik)
   Zählt nur Mengen, keine Adressen: die Top-Seiten kommen aus dem Verlauf. Inkognito zählt nicht mit. */
import { store } from './util.js';
import { audio } from './audio.js';

const year = () => new Date().getFullYear();
const KEY = y => 'dw_stats_' + y;
const blank = () => ({ since: Date.now(), tabs: 0, searches: 0, disco: 0, snips: 0, rooms: 0, music: 0, active: 0, hours: Array(24).fill(0), days: {} });
let y = year(), S = { ...blank(), ...store.get(KEY(y), {}) };
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => store.set(KEY(y), S), 1500); };
function roll() { if (year() !== y) { store.set(KEY(y), S); y = year(); S = blank(); } }

export function bump(k, n = 1) {
  roll();
  if (typeof S[k] !== 'number') return;
  S[k] += n; save();
}
export const stats = (yy = year()) => (yy === y ? S : store.get(KEY(yy), null));

/* Jede Minute: war das Fenster im Vordergrund oder lief Musik? Dann zählt die Minute zur Stunde und zum Tag */
let musicT = 0;
export function initStats() {
  setInterval(() => {
    roll();
    const on = document.hasFocus() || audio.active;
    if (!on) return;
    const d = new Date();
    S.active++; S.hours[d.getHours()]++;
    const k = d.toISOString().slice(0, 10);
    S.days[k] = (S.days[k] || 0) + 1;
    save();
  }, 60000);
  /* Musik in 5-s-Schritten, solange irgendein Tab Ton macht */
  musicT = setInterval(() => { if (audio.active) { S.music += 5; save(); } }, 5000);
}
