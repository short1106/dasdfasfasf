/* Dulidan Web · friends.js – Freunde + Online-Status (Panel, Titelleisten-Knopf, Meldungen)
   Aufbau: Zustand · Knopf (Zahl online / Anfragen) · Panel (Code, Hinzufügen, Anfragen, Liste, Sichtbarkeit) · Ereignisse · Palette
   Daten und Herzschlag laufen im Main (main/friends.js). Freunde sind kontoweit: Web, Music, Works … zeigen dieselbe Liste. */
import { $, h, api, toast, scramble, anim } from './util.js';
import { registerPanel, openPanel, closePanel, panelOpen } from './panels.js';

let st = { friends: [], online: 0, requests: 0 }, ctx = null, sure = '', msg = '';   /* msg: letzte Meldung beim Hinzufügen, bleibt beim Neuzeichnen stehen */
const ini = n => String(n || '?').trim().charAt(0).toUpperCase();
/* Farbe je Freund fest aus der ID, wenn das Profil keine hat */
const HUES = ['#ff7ae6', '#7af3ff', '#ffe27a', '#9d7aff', '#7aff9d', '#ff9d5c', '#5cb8ff', '#ff5c8a'];
const colorOf = f => f.color || HUES[[...f.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
const fmtRoom = r => r.slice(0, 4) + '-' + r.slice(4);
function ago(ms) {
  if (ms == null) return 'noch nie online';
  const m = Math.round(ms / 60000);
  if (m < 60) return 'zuletzt vor ' + Math.max(1, m) + ' Min.';
  const hh = Math.round(m / 60);
  if (hh < 48) return 'zuletzt vor ' + hh + ' Std.';
  return 'zuletzt vor ' + Math.round(hh / 24) + ' Tagen';
}
function line(f) {
  if (f.status === 'pending') return f.dir === 'in' ? 'möchte dein Freund sein' : 'Anfrage gesendet · wartet …';
  const a = f.apps[0];
  if (!f.online || !a) return ago(f.lastSeen);
  const bits = [a.label];
  if (a.room) bits.push('im Raum ' + fmtRoom(a.room));
  else if (a.what === 'hört' || a.app === 'music') bits.push(a.detail ? 'hört ' + a.detail : 'hört Musik');
  else if (a.detail || a.host) bits.push(a.detail || a.host);
  else if (a.what) bits.push(a.what);
  return bits.join(' · ');
}

/* ===== Knopf ===== */
function paint() {
  const b = $('#btnFriends');
  if (!b) return;
  const on = st.signedIn && st.online > 0;
  b.classList.toggle('on', on);
  b.classList.toggle('req', st.requests > 0);
  const n = b.querySelector('.fr-n');
  n.textContent = st.requests > 0 ? String(st.requests) : on ? String(st.online) : '';
  b.dataset.cursor = !st.signedIn ? 'FREUNDE' : st.requests ? `FREUNDE · ${st.requests} ANFRAGE${st.requests > 1 ? 'N' : ''}` : `FREUNDE · ${st.online} ONLINE`;
}

/* ===== Panel ===== */
function render() {
  const body = $('#frBody');
  if (!body) return;
  if (st.configured === false) return body.replaceChildren(h('p', { class: 'tg-txt' }, 'Kein Konto-Server eingerichtet.'));
  if (!st.signedIn) {
    return body.replaceChildren(hero(),
      h('p', { class: 'tg-txt' }, 'Ein Konto, ein Freundeskreis für alle Dulidan-Apps: Du siehst, wer gerade online ist, wo und in welcher App, und springst mit einem Klick in ihren Zusammen-Raum.'),
      h('button', { class: 'btn fx tg-big', onclick: () => { closePanel(); ctx.account(); } }, 'Mit Dulidan-Konto anmelden'));
  }
  const acc = st.friends.filter(f => f.status === 'accepted');
  const inc = st.friends.filter(f => f.status === 'pending' && f.dir === 'in');
  const out = st.friends.filter(f => f.status === 'pending' && f.dir === 'out');
  const inp = h('input', { class: 'tg-code-in fr-in', id: 'frCodeIn', maxlength: 9, placeholder: 'ABCD-2345', spellcheck: 'false', autocomplete: 'off',
    oninput: e => { if (msg) { msg = ''; $('#frErr').textContent = st.error || ''; } const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); e.target.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v; },
    onkeydown: e => { if (e.key === 'Enter') add(); } });
  body.replaceChildren(...[
    h('div', { class: 'fr-me' },
      h('div', { class: 'tg-sub mono' }, 'DEIN FREUNDESCODE'),
      h('div', { class: 'fr-code mono', id: 'frCode', title: 'Klicken zum Kopieren', onclick: copy }, st.codeFmt || '…'),
      h('small', {}, 'Gilt in allen Dulidan-Apps. Gib ihn weiter, damit dich andere hinzufügen.')),
    h('div', { class: 'tg-join' }, inp, h('button', { class: 'btn fx', id: 'frAdd', onclick: add }, 'Hinzufügen')),
    h('p', { class: 'tg-err', id: 'frErr' }, msg || st.error || ''),
    inc.length ? h('div', { class: 'tg-sub mono' }, 'ANFRAGEN') : null,
    inc.length ? h('div', { class: 'tg-list' }, ...inc.map(row)) : null,
    h('div', { class: 'tg-sub mono' }, acc.length ? `FREUNDE · ${st.online} ONLINE` : 'FREUNDE'),
    acc.length ? h('div', { class: 'tg-list', id: 'frList' }, ...acc.map(row))
      : h('p', { class: 'tg-txt dim' }, 'Noch keine Freunde. Tauscht eure Codes aus, dann seht ihr euch hier, egal ob am PC, am Handy oder in Dulidan Music.'),
    out.length ? h('div', { class: 'tg-sub mono' }, 'GESENDET') : null,
    out.length ? h('div', { class: 'tg-list' }, ...out.map(row)) : null,
    h('div', { class: 'tg-sub mono' }, 'WAS FREUNDE VON DIR SEHEN'),
    h('div', { class: 'fr-share', id: 'frShare' }, ...[['aus', 'Unsichtbar'], ['app', 'Online + Raum'], ['alles', 'Auch die Seite']].map(([k, l]) =>
      h('button', { class: 'fx' + (st.share === k ? ' on' : ''), dataset: { k }, onclick: () => api.friends('share', k).then(s => { set(s); toast(k === 'aus' ? 'Du bist jetzt unsichtbar' : 'Freunde sehen: ' + l); }) }, l))),
    h('p', { class: 'tg-txt dim' }, st.share === 'alles' ? 'Freunde sehen Titel und Seite deines aktiven Tabs. Inkognito-Tabs nie.' : st.share === 'aus' ? 'Du erscheinst offline, siehst deine Freunde aber weiter.' : 'Freunde sehen, dass du online bist und in welchem Zusammen-Raum, aber keine Seiten.')
  ].filter(Boolean));
}
function hero() {
  return h('div', { class: 'tg-orbit' }, h('b', { class: 'tg-core' }, 'D'),
    ...['#7aff9d', '#7af3ff', '#ff7ae6'].map((c, i) => h('i', { style: `--c:${c};--i:${i}` })));
}
function row(f) {
  const c = colorOf(f), a = f.apps[0];
  const acts = [];
  if (f.status === 'pending' && f.dir === 'in') {
    acts.push(h('button', { class: 'btn fx sm', onclick: () => api.friends('accept', f.id).then(s => { set(s); toast('Du bist jetzt mit ' + f.name + ' befreundet'); }) }, 'Annehmen'));
    acts.push(h('button', { class: 'btn ghost fx sm', onclick: () => api.friends('remove', f.id).then(set) }, 'Ablehnen'));
  } else if (f.status === 'pending') {
    acts.push(h('button', { class: 'btn ghost fx sm', onclick: () => api.friends('remove', f.id).then(set) }, 'Zurückziehen'));
  } else {
    if (f.online && a && a.room) acts.push(h('button', { class: 'btn fx sm fr-join', onclick: () => join(f, a.room) }, 'Beitreten'));
    /* Entfernen braucht zwei Klicks, damit niemand aus Versehen rausfliegt */
    acts.push(h('button', { class: 'btn ghost fx sm fr-x' + (sure === f.id ? ' sure' : ''), title: 'Freund entfernen', onclick: () => {
      if (sure !== f.id) { sure = f.id; render(); setTimeout(() => { if (sure === f.id) { sure = ''; render(); } }, 3000); return; }
      sure = ''; api.friends('remove', f.id).then(s => { set(s); toast(f.name + ' entfernt'); });
    } }, sure === f.id ? 'Sicher?' : '✕'));
  }
  return h('div', { class: 'tg-m fr-m' + (f.online ? ' live' : ''), style: `--c:${c}`, dataset: { id: f.id } },
    h('b', { class: 'tg-ava fr-ava' }, ini(f.name), h('i', { class: 'fr-dot' })),
    h('div', { class: 'tg-who' },
      h('div', { class: 'tg-n' }, h('span', {}, f.name),
        f.role ? h('em', { class: 'mono role' }, f.role.toUpperCase()) : null,
        f.online && a ? h('em', { class: 'mono app app-' + a.app }, a.app === 'web-android' ? 'HANDY' : a.app.toUpperCase()) : null),
      h('small', {}, line(f))),
    h('div', { class: 'tg-mb' }, ...acts));
}

/* ===== Befehle ===== */
async function add() {
  const v = ($('#frCodeIn') || {}).value || '';
  const r = await api.friends('add', v);
  const res = r.result || {};
  msg = res.ok ? '' : res.error || r.error || 'Ging nicht';
  set(r);
  if ($('#frErr')) $('#frErr').textContent = msg || st.error || '';
  if (!res.ok) return;
  toast(res.status === 'accepted' ? '★ Du bist jetzt mit ' + res.name + ' befreundet' : 'Anfrage an ' + res.name + ' gesendet');
  if ($('#frCodeIn')) $('#frCodeIn').value = '';
}
async function join(f, room) {
  closePanel();
  const r = await api.together('join', room);
  if (r && r.error) return toast(r.error);
  toast('Du gehst zu ' + f.name + ' in den Raum');
  setTimeout(() => ctx.openTogether(), 500);
}
function copy() {
  if (!st.codeFmt) return;
  navigator.clipboard.writeText(st.codeFmt).then(() => toast('Freundescode ' + st.codeFmt + ' kopiert')).catch(() => {});
}

/* ===== Zustand aus Main ===== */
function set(s) {
  if (!s) return;
  const newCode = s.codeFmt && s.codeFmt !== st.codeFmt;
  st = s;
  paint();
  if (panelOpen() === 'friends') {
    /* Beim Tippen nicht neu zeichnen, sonst verschwindet die Eingabe */
    const typing = document.activeElement && document.activeElement.id === 'frCodeIn';
    if (!typing) render();
    if (newCode && anim() !== 'aus') { const c = $('#frCode'); if (c) scramble(c, s.codeFmt); }
  }
}
const NOTE = {
  online: d => `● ${d.name} ist online${d.app ? ' · ' + d.app : ''}`,
  request: d => `★ ${d.name} möchte dein Freund sein`,
  accepted: d => `★ ${d.name} hat deine Anfrage angenommen`,
  room: d => `${d.name} ist im Raum ${fmtRoom(d.room)} · Freunde → Beitreten`
};

export function initFriends(c) {
  ctx = c;   /* {account(), openTogether()} */
  registerPanel('friends', () => { render(); api.friends('state').then(set).catch(() => {}); });
  const b = $('#btnFriends');
  if (b) b.addEventListener('click', () => openPanel('friends', b));
  api.on(e => {
    if (e.type === 'friends') set(e.d);
    else if (e.type === 'friend-note' && NOTE[e.d.kind]) toast(NOTE[e.d.kind](e.d));
  });
  api.friends('state').then(set).catch(() => {});
}
export const openFriends = () => openPanel('friends', $('#btnFriends'));
export function friendsCommands() {
  const out = [{ icon: 'friends', name: 'Freunde', key: 'Strg ⇧ F', run: openFriends }];
  if (st.codeFmt) out.push({ icon: 'friends', name: 'Freundescode kopieren · ' + st.codeFmt, key: '', run: copy });
  for (const f of st.friends.filter(x => x.online && x.apps[0] && x.apps[0].room)) out.push({ icon: 'together', name: 'Raum von ' + f.name + ' beitreten', key: '', run: () => join(f, f.apps[0].room) });
  return out;
}
