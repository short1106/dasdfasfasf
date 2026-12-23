/* Dulidan Web · race.js – Wikipedia-Wettrennen in der Oberfläche
   Aufbau: Panel (Ziel wählen, starten, letztes Ergebnis) · Countdown 3-2-1 · Renn-Leiste unter der Toolbar (Ziel, Uhr, Klicks, Mitspieler)
   · Ergebnis im Vollbild (Podest, Klick-Pfade) · Palette. Spur und Regeln liegen in main/race.js. */
import { $, h, api, toast, anim } from './util.js';
import { registerPanel, openPanel, closePanel, panelOpen } from './panels.js';
import * as view from './view.js';

let st = { on: false }, ctx = null, targets = [], pick = 'Kasachstan', clock = 0, shown = '', resOpen = false;
const fmt = ms => { const s = Math.max(0, ms) / 1000; return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0'); };
const ini = n => String(n || '?').trim().charAt(0).toUpperCase();

/* ===== Panel ===== */
function render() {
  const b = $('#raceBody');
  if (!b) return;
  const own = h('input', { class: 'rc-own', id: 'raceOwn', placeholder: 'Eigenes Ziel, z. B. Albert Einstein', maxlength: 120, spellcheck: 'false',
    oninput: e => { pick = e.target.value.trim() || 'Kasachstan'; paintTargets(); }, onkeydown: e => { if (e.key === 'Enter') start(); } });
  const room = ctx.inRoom();
  b.replaceChildren(...[
    h('p', { class: 'tg-txt' }, 'Ihr startet alle auf demselben zufälligen Wikipedia-Artikel. Wer per Link-Klicks zuerst beim Ziel ist, gewinnt. Eingetippte Adressen zählen als geschummelt.'),
    h('div', { class: 'tg-sub mono' }, 'ZIEL'),
    h('div', { class: 'rc-targets', id: 'raceTargets' }),
    own,
    h('button', { class: 'btn fx tg-big', id: 'raceStart', style: 'margin-top:14px', onclick: start }, room ? 'Rennen für alle im Raum starten' : 'Allein starten'),
    room ? null : h('p', { class: 'tg-txt dim' }, 'Gegen Freunde: zuerst „Zusammen surfen“ → Raum erstellen, Code weitergeben, dann hier starten.'),
    st.last ? lastEl(st.last) : null].filter(Boolean));
  paintTargets();
}
function paintTargets() {
  const box = $('#raceTargets');
  if (!box) return;
  box.replaceChildren(...['Kasachstan', 'Formel 1', '*', ...targets.filter(t => t !== 'Kasachstan' && t !== 'Formel 1').slice(0, 5)].map(t =>
    h('button', { class: pick === t ? 'on' : '', onclick: () => { pick = t; const o = $('#raceOwn'); if (o) o.value = ''; paintTargets(); } }, t === '*' ? '🎲 Zufall' : t)));
}
function lastEl(L) {
  return h('div', { class: 'rc-last' }, h('div', { class: 'tg-sub mono' }, 'LETZTES RENNEN · ' + L.from.title + ' → ' + L.to.title),
    h('ol', {}, L.players.map((p, i) => h('li', {}, h('span', {}, (i + 1) + '. ' + p.name), h('span', { class: 'mono' }, p.done ? fmt(p.ms) + ' · ' + p.clicks + ' Klicks' + (p.cheat ? ' · geschummelt' : '') : 'nicht angekommen')))),
    h('button', { class: 'btn ghost fx', style: 'margin-top:10px', onclick: () => results(L) }, 'Klick-Pfade ansehen'));
}
async function start() {
  const btn = $('#raceStart'); if (btn) { btn.disabled = true; btn.textContent = 'Suche Startartikel …'; }
  const r = await api.race('start', { to: pick });
  if (r.error) { toast(r.error); if (btn) { btn.disabled = false; render(); } return; }
  closePanel();
  set(r);
}

/* ===== Countdown ===== */
async function countdown() {
  const el = $('#raceCount');
  await view.hold('race');
  el.hidden = false;
  const left = () => Math.ceil((st.at - Date.now()) / 1000);
  let n = left();
  const show = t => el.replaceChildren(h('div', { class: 'rc-n' }, t), h('div', { class: 'rc-t' }, 'Von ', h('b', {}, st.from.title), ' nach ', h('b', {}, st.to.title)));
  while (st.on && n > 0) { show(String(n)); window.dwSound && window.dwSound('tick'); await new Promise(r => setTimeout(r, Math.max(50, st.at - Date.now() - (n - 1) * 1000))); n = left(); }
  if (st.on) { show('LOS!'); await new Promise(r => setTimeout(r, 450)); }
  el.hidden = true;
  view.release('race');
}

/* ===== Renn-Leiste ===== */
function bar() {
  const b = $('#raceBar');
  if (!st.on) { document.body.classList.remove('racing'); b.replaceChildren(); clearInterval(clock); clock = 0; return; }
  document.body.classList.add('racing');
  const me = st.me || {};
  const time = h('span', { class: 'rb-time', id: 'raceTime' }, fmt(me.done ? me.ms : 0));
  b.replaceChildren(...[
    h('span', { class: 'rb-goal' }, h('i'), 'ZIEL', h('b', {}, st.to.title)),
    time,
    h('span', { class: 'rb-n', id: 'raceClicks' }, (me.clicks || 0) + ' KLICKS' + (me.cheat ? ' · GESCHUMMELT' : '')),
    h('div', { class: 'rb-ps' }, ...st.players.map(p => h('span', { class: 'rb-p' + (p.done ? ' done' : ''), style: `--c:${p.color || '#ff7ae6'}`, dataset: { key: p.key } },
      h('em', {}, ini(p.name)), h('span', {}, (p.me ? 'Du' : p.name) + ' · ' + (p.done ? '🏁 ' + fmt(p.ms) : p.gave ? 'aufgegeben' : p.title + ' (' + p.clicks + ')'))))),
    me.done ? h('button', { class: 'btn fx', onclick: () => results(st) }, 'Ergebnis') : null,
    h('button', { class: 'btn ghost fx', id: 'raceQuit', onclick: () => api.race('quit').then(set) }, me.done ? 'Beenden' : 'Aufgeben')].filter(Boolean));
  clearInterval(clock);
  if (!me.done) clock = setInterval(() => { const t = $('#raceTime'); if (t && st.on && started) t.textContent = fmt(Date.now() - started); }, 100);
}
let started = 0;

/* ===== Ergebnis ===== */
async function results(R) {
  const el = $('#raceRes');
  resOpen = true;
  await view.hold('raceres');
  const ps = R.players || [];
  const pod = ps.filter(p => p.done && !p.cheat).slice(0, 3);
  const order = [1, 0, 2].filter(i => pod[i]);
  el.replaceChildren(...[
    h('div', { class: 'rr-head' }, h('small', {}, 'WIKIPEDIA-WETTRENNEN'), h('h2', {}, R.from.title + ' → ' + R.to.title),
      h('p', {}, pod.length ? (pod[0].me ? 'Du gewinnst' : pod[0].name + ' gewinnt') + ' mit ' + fmt(pod[0].ms) + ' und ' + pod[0].clicks + ' Klicks' : 'Niemand ist sauber angekommen')),
    pod.length ? h('div', { class: 'rr-pod' }, ...order.map((i, k) => h('div', { class: 'rr-st', style: `--c:${pod[i].color || '#ff7ae6'};--i:${k};--h:${[110, 80, 60][i]}px` },
      h('em', {}, ini(pod[i].name)), h('b', {}, pod[i].me ? 'Du' : pod[i].name), h('span', {}, fmt(pod[i].ms) + ' · ' + pod[i].clicks + ' Klicks'), h('i', {}, String(i + 1))))) : null,
    ...ps.map(p => h('div', { class: 'rr-path', style: `--c:${p.color || '#ff7ae6'}` },
      h('h3', {}, h('em'), (p.me ? 'Du' : p.name), h('span', { class: p.cheat ? 'cheat' : '' }, p.done ? fmt(p.ms) + ' · ' + p.clicks + ' KLICKS' + (p.cheat ? ' · GESCHUMMELT' : '') : p.gave ? 'AUFGEGEBEN' : 'UNTERWEGS · ' + p.clicks + ' KLICKS')),
      h('div', { class: 'rr-chain' }, ...(p.path || []).flatMap((t, k, a) => [
        h('a', { class: p.done && k === a.length - 1 ? 'goal' : '', style: `--k:${k}`, title: 'Artikel öffnen', onclick: () => { closeRes(); ctx.open('https://de.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_'))); } }, t),
        k < a.length - 1 ? h('i', { style: `--k:${k}` }, '→') : null]).filter(Boolean)))),
    h('div', { class: 'rr-acts' }, h('button', { class: 'btn fx', onclick: () => { closeRes(); api.race('quit').then(set).then(() => openPanel('race', null)); } }, 'Nochmal'),
      h('button', { class: 'btn ghost fx', id: 'raceResClose', onclick: closeRes }, 'Schließen'))].filter(Boolean));
  el.hidden = false;
  if (anim() !== 'aus') el.animate([{ opacity: 0, transform: 'scale(1.04)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'ease-out' });
}
function closeRes() { const el = $('#raceRes'); if (!resOpen) return; resOpen = false; el.hidden = true; view.release('raceres'); }

/* ===== Zustand aus Main ===== */
function set(s) {
  if (!s) return;
  const prev = st;
  st = s;
  if (s.on && shown !== s.id) { shown = s.id; started = 0; countdown(); }
  /* Mitspieler am Ziel: kurz aufblitzen + Meldung */
  if (s.on && prev.on && prev.id === s.id) for (const p of s.players) { const o = prev.players.find(x => x.key === p.key); if (p.done && o && !o.done) toast((p.me ? 'Du bist' : p.name + ' ist') + ' am Ziel! ' + fmt(p.ms)); }
  if (s.on && s.me && s.me.done && !(prev.me && prev.me.done) && prev.id === s.id) { window.dwBurst && window.dwBurst(); setTimeout(() => results(st), 900); }
  bar();
  if (panelOpen() === 'race') render();
}
export function initRace(c) {
  ctx = c;  /* {open(url) → Tab, inRoom()} */
  registerPanel('race', () => { render(); api.race('targets').then(t => { targets = t || []; paintTargets(); }).catch(() => {}); });
  api.on(async e => {
    if (e.type === 'race') set(e.d);
    else if (e.type === 'race-open') {
      const t = await ctx.open(e.url);
      started = Date.now();
      if (t && t.id != null) set(await api.race('tab', t.id));
    }
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && resOpen) closeRes(); }, true);
  api.race('state').then(set).catch(() => {});
}
export const raceCommands = () => [
  { icon: 'flag', name: 'Wikipedia-Wettrennen …', key: '', run: () => openPanel('race', null) },
  ...(st.on ? [{ icon: 'x', name: 'Wettrennen aufgeben', key: '', run: () => api.race('quit').then(set) }] : [])
];
