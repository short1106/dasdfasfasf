/* Dulidan Web · together.js – Oberfläche für „Zusammen surfen“ (Raum, Code, wer ist wo, Folgen, Reaktionen)
   Aufbau: Zustand · Knopf in der Titelleiste · Panel (Anmelden / Lobby / Raum) · Ereignisse aus Main · Palette
   Verbindung und Seiten-Agent laufen im Main-Prozess (main/together.js), hier nur Anzeige und Befehle. */
import { $, h, api, toast, hostOf, scramble, anim } from './util.js';
import { registerPanel, openPanel, closePanel, panelOpen } from './panels.js';
import { bump } from './stats.js';

let st = { status: 'off', members: [] }, ctx = null, known = new Set();
const REACTS = ['🔥', '❤️', '😂', '😮', '👏', '💜'];
const inRoom = () => st.status && st.status !== 'off' && !!st.code;
const live = () => st.status === 'live';
const ini = n => String(n || '?').trim().charAt(0).toUpperCase();
const PLAT = { pc: 'PC', android: 'HANDY' };

/* ===== Knopf in der Titelleiste: Symbol, im Raum Avatare + LIVE ===== */
function paint() {
  const b = $('#btnTogether');
  if (!b) return;
  b.classList.toggle('on', inRoom());
  b.classList.toggle('live', live());
  const av = b.querySelector('.tg-av');
  const others = (st.members || []).filter(m => !m.me);
  av.replaceChildren(...others.slice(0, 3).map(m => h('i', { style: `--c:${m.color}` }, ini(m.name))),
    ...(others.length > 3 ? [h('i', { class: 'more' }, '+' + (others.length - 3))] : []));
  b.dataset.cursor = !inRoom() ? 'ZUSAMMEN SURFEN' : live() ? `RAUM ${st.codeFmt} · ${st.members.length} DRIN` : 'VERBINDE …';
}

/* ===== Panel ===== */
function render() {
  const body = $('#tgBody');
  if (!body) return;
  if (st.configured === false) return body.replaceChildren(h('div', { class: 'tg-hero' }, h('b', {}, 'Server fehlt'), h('span', {}, 'Für „Zusammen surfen“ braucht Dulidan Web den Konto-Server.')));
  if (!st.signedIn) {
    return body.replaceChildren(hero(),
      h('p', { class: 'tg-txt' }, 'Surft gemeinsam, PC und Handy gemischt: Ihr seht die Zeiger der anderen, Videos laufen bei allen gleich, und wer will, folgt einem anderen auf jede Seite.'),
      h('button', { class: 'btn fx tg-big', onclick: () => { closePanel(); ctx.account(); } }, 'Mit Dulidan-Konto anmelden'));
  }
  if (!inRoom()) return body.replaceChildren(...lobby());
  body.replaceChildren(...room().filter(Boolean));
}
function hero() {
  /* Kleines Sternbild: Avatare kreisen um ein D */
  return h('div', { class: 'tg-orbit' }, h('b', { class: 'tg-core' }, 'D'),
    ...['#ff7ae6', '#7af3ff', '#ffe27a'].map((c, i) => h('i', { style: `--c:${c};--i:${i}` })));
}
function lobby() {
  const inp = h('input', { class: 'tg-code-in', id: 'tgCodeIn', maxlength: 8, placeholder: 'ABCD-123', spellcheck: 'false', autocomplete: 'off',
    oninput: e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7); e.target.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v; },
    onkeydown: e => { if (e.key === 'Enter') join(); } });
  const err = h('p', { class: 'tg-err', id: 'tgErr' }, st.error || '');
  return [hero(),
    h('p', { class: 'tg-txt' }, 'Erstelle einen Raum und gib den Code weiter. Am Handy: Menü → „Zusammen“.'),
    h('button', { class: 'btn fx tg-big', id: 'tgCreate', onclick: create }, '+ Raum erstellen'),
    h('div', { class: 'tg-or mono' }, 'ODER CODE EINGEBEN'),
    h('div', { class: 'tg-join' }, inp, h('button', { class: 'btn ghost fx', id: 'tgJoin', onclick: join }, 'Beitreten')),
    err];
}
function room() {
  const codeEl = h('div', { class: 'tg-code', id: 'tgCode', title: 'Klicken zum Kopieren', onclick: copy }, st.codeFmt);
  const others = st.members.filter(m => !m.me);
  return [
    h('div', { class: 'tg-status mono ' + st.status }, h('i'), live() ? `LIVE · ${st.members.length} IM RAUM` : st.status === 'error' ? (st.error || 'FEHLER').toUpperCase() : 'VERBINDE …'),
    codeEl,
    h('div', { class: 'tg-acts' }, h('button', { class: 'btn ghost fx', onclick: copy }, 'Code kopieren'), h('button', { class: 'btn ghost fx', id: 'tgLeave', onclick: leave }, 'Verlassen')),
    h('div', { class: 'tg-sub mono' }, 'IM RAUM'),
    h('div', { class: 'tg-list', id: 'tgList' }, ...st.members.map(member)),
    others.length ? null : h('p', { class: 'tg-txt dim' }, 'Noch allein. Schick den Code an Freunde: Sie öffnen Dulidan Web, „Zusammen surfen“ → Code eingeben.'),
    h('button', { class: 'btn ghost fx tg-big', id: 'tgRace', onclick: () => openPanel('race', null) }, '🏁 Wikipedia-Wettrennen starten'),
    h('button', { class: 'btn ghost fx tg-big', id: 'tgKino', onclick: () => startKino() }, '🍿 Kino-Saal 3D (Video zusammen)'),
    h('div', { class: 'tg-sub mono' }, 'REAKTION'),
    h('div', { class: 'tg-rx' }, ...REACTS.map(e => h('button', { class: 'fx', onclick: ev => { api.together('react', e); burst(ev.currentTarget); } }, e))),
    st.tab && st.tab.priv ? h('p', { class: 'tg-txt dim' }, 'Dein aktiver Tab ist inkognito: Die anderen sehen nicht, wo du bist.') : null
  ];
}
function member(m) {
  const follow = st.follow === m.key;
  return h('div', { class: 'tg-m' + (m.me ? ' me' : '') + (follow ? ' fol' : ''), style: `--c:${m.color}`, dataset: { key: m.key } },
    h('b', { class: 'tg-ava' }, ini(m.name)),
    h('div', { class: 'tg-who' },
      h('div', { class: 'tg-n' }, h('span', {}, m.name + (m.me ? ' (du)' : '')),
        h('em', { class: 'mono' }, PLAT[m.platform] || m.platform.toUpperCase()),
        m.role ? h('em', { class: 'mono role' }, m.role.toUpperCase()) : null,
        !m.me && m.same ? h('em', { class: 'mono same' }, 'HIER') : null),
      h('small', {}, m.url ? (m.title || hostOf(m.url)) + ' · ' + hostOf(m.url) : 'Startseite oder privat')),
    m.me ? null : h('div', { class: 'tg-mb' },
      m.url && !m.same ? h('button', { class: 'btn ghost fx sm', onclick: () => { ctx.go(m.url); } }, 'Hin') : null,
      h('button', { class: 'btn fx sm' + (follow ? ' on' : ''), onclick: () => api.together('follow', follow ? null : m.key).then(set) }, follow ? 'Folge ich' : 'Folgen')));
}
function burst(btn) {
  if (anim() === 'aus') return;
  btn.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.6) rotate(-12deg)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.2,1.6,.4,1)' });
}

/* ===== Befehle ===== */
async function create() { set(await api.together('create')); if (inRoom()) { toast('Raum ' + st.codeFmt + ' ist offen'); copy(true); } }
async function join() {
  const v = ($('#tgCodeIn') || {}).value || '';
  const r = await api.together('join', v);
  set(r);
  if (r.error && $('#tgErr')) $('#tgErr').textContent = r.error;
}
async function leave() { set(await api.together('leave')); toast('Raum verlassen'); }
function copy(quiet) {
  if (!st.code) return;
  navigator.clipboard.writeText(st.codeFmt).then(() => { if (quiet !== true) toast('Code ' + st.codeFmt + ' kopiert'); }).catch(() => {});
}

/* ===== Zustand aus Main ===== */
let lastRoom = '';
function set(s) {
  if (!s) return;
  /* Neuer Raum → zählt für Wrapped (einmal je Raum, Zwischenstände beim Verbinden zählen nicht) */
  if (s.status === 'off') lastRoom = '';
  else if (s.code && s.code !== lastRoom) { lastRoom = s.code; bump('rooms'); }
  const before = known, now = new Set((s.members || []).filter(m => !m.me).map(m => m.key));
  if (s.status === 'live' && st.status === 'live') {
    for (const m of s.members) if (!m.me && !before.has(m.key)) toast(`${m.name} ist da · ${PLAT[m.platform] || ''}`);
    for (const k of before) if (!now.has(k)) { const m = st.members.find(x => x.key === k); if (m) toast(m.name + ' ist gegangen'); }
  }
  const newCode = s.code && s.code !== st.code;
  known = now; st = s;
  paint();
  if (panelOpen() === 'together') {
    render();
    if (newCode && anim() !== 'aus') { const c = $('#tgCode'); if (c) scramble(c, s.codeFmt); }
  }
}

export function initTogether(c) {
  ctx = c;  /* {go(url), account(), toast} */
  /* Beim Öffnen frisch holen: Anmeldung kann sich seitdem geändert haben */
  registerPanel('together', () => { render(); api.together('state').then(x => { st = x; paint(); render(); }).catch(() => {}); });
  const b = $('#btnTogether');
  if (b) b.addEventListener('click', () => openPanel('together', b));
  api.on(e => {
    if (e.type === 'together') set(e.d);
    else if (e.type === 'kino-invite') onKinoInvite(e);
    else if (e.type === 'together-go') {
      const m = st.members.find(x => x.key === st.follow);
      ctx.go(e.url);
      toast((m ? m.name : 'Folgen') + ' → ' + hostOf(e.url));
    }
  });
  api.together('state').then(set).catch(() => {});
}
export const togetherState = () => st;
/* Kino-Saal: Panel zu (sonst ist die Seite versteckt), dann setzt Main den Saal in den Tab */
export async function startKino() {
  if (panelOpen()) closePanel();
  await new Promise(r => setTimeout(r, 350));
  const r = await api.kino('start');
  if (!r.ok) toast(r.error || 'Kino ging nicht');
  else { bump('kino'); if (!r.video) toast('Auf dieser Seite läuft kein Video – öffne eins (z. B. YouTube)'); }
}
export function onKinoInvite(e) { toast(e.name + ' sitzt im Kino-Saal 3D – öffne dasselbe Video und dann Palette „Kino-Saal“'); }
export function togetherCommands() {
  const out = [{ icon: 'user', name: 'Zusammen surfen', key: '', run: () => openPanel('together', $('#btnTogether')) }, { icon: 'disco', name: 'Kino-Saal 3D (Video zusammen schauen)', key: '', run: startKino }];
  if (!inRoom()) out.push({ icon: 'plus', name: 'Zusammen surfen: Raum erstellen', key: '', run: async () => { await create(); openPanel('together', $('#btnTogether')); } });
  else {
    out.push({ icon: 'x', name: 'Zusammen surfen: Raum verlassen', key: '', run: leave });
    for (const m of st.members.filter(x => !x.me)) out.push({ icon: 'user', name: 'Folgen: ' + m.name, key: '', run: () => api.together('follow', m.key).then(set) });
  }
  return out;
}
