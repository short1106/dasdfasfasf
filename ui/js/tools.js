/* Dulidan Web · tools.js – Werkzeuge: Notfall-Kapsel, Seiten-Archäologe, Temp-Mail, Akku-Notstrom
   Aufbau: Kapsel (Panel #capsule, Strg+Umschalt+O) · Archäologe (Pille #btnArch, nur Angebot) · Temp-Mail (Panel #tmail,
   Abruf alle 6 s solange offen, sonst 30 s) · Notstrom (Battery-API, unter 15 % ohne Ladekabel → html.overdrive) */
import { $, h, toast, hostOf } from './util.js';
import { registerPanel, openPanel, panelOpen, closePanel } from './panels.js';
import { settings } from './settings.js';

const api = window.dulidan;
let ctx = null;
const day = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/* replaceChildren nimmt null als Text „null“: Lücken vorher raus */
const fill = (el, ...k) => el.replaceChildren(...k.filter(x => x != null && x !== false));
const kb = n => (n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

/* ===================== Notfall-Kapsel ===================== */
let caps = [];
async function capSave() {
  const b = $('#btnCapsule');
  b && b.classList.add('sealing');
  const r = await api.tools('cap-save', ctx.activeId());
  setTimeout(() => b && b.classList.remove('sealing'), 900);
  if (!r.ok) return toast(r.error || 'Ging nicht');
  toast('In der Notfall-Kapsel: ' + r.entry.title.slice(0, 60) + ' · offline lesbar');
  const fx = h('div', { class: 'cap-seal' }, h('b', {}, 'VERSIEGELT'), h('span', { class: 'mono' }, 'OFFLINE · MIT BILDERN · ' + kb(r.entry.size)));
  document.body.append(fx); setTimeout(() => fx.remove(), 1800);
  if ((panelOpen() === 'capsule')) renderCaps();
}
async function renderCaps() {
  const body = $('#capBody'); if (!body) return;
  const r = await api.tools('cap-list'); caps = r.list || [];
  fill(body, 
    h('p', { class: 'tg-txt dim' }, 'Seiten für den Notfall: einmal einkapseln, später ohne Internet lesen – mit Bildern. Gespeichert nur auf diesem PC.'),
    h('button', { class: 'btn fx', id: 'capSaveBtn', onclick: capSave }, 'Diese Seite einkapseln'),
    caps.length ? h('div', { class: 'cap-list', id: 'capList' }, ...caps.map(c => h('div', { class: 'cap-item', 'data-id': c.id },
      c.img ? h('img', { src: c.img, alt: '' }) : h('div', { class: 'cap-noimg' }),
      h('div', { class: 'cap-tx' }, h('b', {}, c.title), h('span', { class: 'mono' }, hostOf(c.url) + ' · ' + day(c.t) + ' · ' + kb(c.size))),
      h('div', { class: 'cap-act' },
        h('button', { class: 'btn sm fx', onclick: async () => { const o = await api.tools('cap-open', c.id); if (o.ok) { closePanel(); ctx.open(o.url); } } }, 'Offline öffnen'),
        h('button', { class: 'btn sm ghost fx', onclick: async () => { await api.tools('cap-del', c.id); renderCaps(); } }, 'Löschen')))))
      : h('p', { class: 'tg-txt dim' }, 'Noch leer.'));
}

/* ===================== Seiten-Archäologe ===================== */
const offers = new Map();   /* Tab-ID → Angebot */
function paintArch() {
  const b = $('#btnArch'); if (!b) return;
  const o = offers.get(ctx.activeId());
  b.hidden = !o;
  if (o) {
    const d = o.ts.slice(6, 8) + '.' + o.ts.slice(4, 6) + '.' + o.ts.slice(0, 4);
    b.querySelector('span').textContent = 'ARCHIV ' + d;
    b.dataset.href = o.href;
    b.title = (o.code === 404 || o.code === 410 ? 'Seite verschwunden (' + o.code + ')' : 'Seite nicht erreichbar') + ' – Stand vom ' + d + ' im Internet Archive ansehen';
  }
}
export function onArchaeo(e) {
  offers.set(e.id, e); paintArch();
  if (e.id === ctx.activeId()) {
    const b = $('#btnArch'); b.classList.remove('dig'); void b.offsetWidth; b.classList.add('dig');
    toast('Seiten-Archäologe: Diese Seite gibt es im Archiv – oben auf „Archiv“ klicken');
  }
}
/* neue Navigation im Tab: altes Angebot verfällt (außer es ist die Archiv-Seite selbst) */
export function archNav(id, url) { const o = offers.get(id); if (o && !String(url || '').includes('/web/' + o.ts)) { offers.delete(id); paintArch(); } }
export const archRefresh = () => paintArch();

/* ===================== Temp-Mail ===================== */
let M = { address: null, list: [], open: null, err: '' }, mT = 0, seenN = 0;
async function mailPoll(render) {
  if (!M.address) return;
  const r = await api.tools('mail-inbox');
  if (r.ok) {
    M.list = r.list; M.err = '';
    const fresh = r.list.filter(m => !m.seen).length;
    const badge = $('#mailBadge'); if (badge) { badge.hidden = !fresh; badge.textContent = fresh; }
    if (r.list.length > seenN && seenN >= 0 && !(panelOpen() === 'tmail') && r.list.length) toast('Neue Wegwerf-Mail: ' + r.list[0].subject.slice(0, 60));
    seenN = r.list.length;
  } else M.err = r.error;
  if (render && (panelOpen() === 'tmail')) renderMail();
}
function schedule() { clearInterval(mT); if (M.address) mT = setInterval(() => mailPoll(true), (panelOpen() === 'tmail') ? 6000 : 30000); }
function renderMail() {
  const body = $('#mailBody'); if (!body) return;
  if (!M.address) {
    fill(body, 
      h('p', { class: 'tg-txt' }, 'Eine Wegwerf-Adresse für Anmeldungen, Newsletter und Gewinnspiele – dein echtes Postfach bleibt sauber.'),
      h('button', { class: 'btn fx', id: 'mailNew', onclick: async () => { body.classList.add('busy'); const r = await api.tools('mail-new'); body.classList.remove('busy'); if (!r.ok) return toast(r.error); M.address = r.address; M.list = []; seenN = 0; schedule(); renderMail(); } }, 'Wegwerf-Adresse erzeugen'),
      h('p', { class: 'tg-txt dim' }, 'Über mail.tm (frei). Mails sind für jeden mit der Adresse lesbar und verschwinden nach einigen Tagen – nichts Wichtiges darüber laufen lassen. Bestätigungslinks klickst du selbst.'));
    return;
  }
  if (M.open) {
    const m = M.open;
    fill(body, 
      h('button', { class: 'btn sm ghost fx', onclick: () => { M.open = null; renderMail(); } }, '← Postfach'),
      h('div', { class: 'tm-read' }, h('b', { class: 'tm-subj' }, m.subject || '(ohne Betreff)'), h('span', { class: 'mono tm-from' }, m.from + ' · ' + day(m.t)),
        h('pre', { class: 'tm-text', id: 'mailText' }, m.text || '(leer)'),
        m.links.length ? h('div', { class: 'tm-links' }, h('span', { class: 'mono' }, 'LINKS IN DER MAIL · KLICK ÖFFNET IN NEUEM TAB'),
          ...m.links.map(u => h('button', { class: 'tm-link fx', title: u, onclick: () => { closePanel(); ctx.open(u); } }, hostOf(u) + ' · ' + u.replace(/^https?:\/\/[^/]+/, '').slice(0, 60)))) : null));
    return;
  }
  fill(body, 
    h('div', { class: 'tm-addr' }, h('span', { class: 'mono' }, 'DEINE WEGWERF-ADRESSE'),
      h('button', { class: 'tm-mail fx', id: 'mailAddr', title: 'Kopieren', onclick: () => { navigator.clipboard.writeText(M.address).then(() => toast('Adresse kopiert')); } }, M.address)),
    h('div', { class: 'tm-row' },
      h('button', { class: 'btn sm ghost fx', onclick: () => mailPoll(true) }, 'Aktualisieren'),
      h('button', { class: 'btn sm ghost fx', onclick: async () => { await api.tools('mail-new').then(r => { if (r.ok) { M.address = r.address; M.list = []; seenN = 0; toast('Neue Adresse'); } else toast(r.error); }); renderMail(); } }, 'Neue Adresse'),
      h('button', { class: 'btn sm ghost fx', onclick: async () => { await api.tools('mail-forget'); M = { address: null, list: [], open: null, err: '' }; schedule(); renderMail(); } }, 'Löschen')),
    M.err ? h('p', { class: 'tg-txt dim' }, M.err) : null,
    M.list.length ? h('ul', { class: 'tm-list', id: 'mailList' }, ...M.list.map(m => h('li', { class: m.seen ? '' : 'new', onclick: async () => { const r = await api.tools('mail-read', m.id); if (!r.ok) return toast(r.error); M.open = r.msg; m.seen = true; renderMail(); } },
      h('b', {}, m.subject), h('span', { class: 'mono' }, m.from + ' · ' + day(m.t)), h('em', {}, m.intro))))
      : h('div', { class: 'tm-wait' }, h('i'), h('span', { class: 'mono' }, 'WARTE AUF POST …')));
}

/* ===================== Akku-Notstrom ===================== */
let bat = null, forced = 0;
function overdrive() {
  const low = bat && !bat.charging && bat.level < 0.15;
  const on = settings.overdrive !== false && (low || Date.now() < forced);
  const was = document.documentElement.classList.contains('overdrive');
  document.documentElement.classList.toggle('overdrive', on);
  const pct = bat ? Math.round(bat.level * 100) : 0;
  const tag = $('#odTag'); if (tag) tag.textContent = 'NOTSTROM · ' + (Date.now() < forced ? 'TEST' : pct + ' %');
  if (on && !was) { toast('Akku fast leer – Notstrom-Modus: keine Effekte, nur das Nötigste'); ctx.onOverdrive && ctx.onOverdrive(true); }
  if (!on && was) ctx.onOverdrive && ctx.onOverdrive(false);
}
export function testOverdrive() { forced = Date.now() + 20000; overdrive(); setTimeout(overdrive, 20100); }

export function initTools(c) {
  ctx = c;
  registerPanel('capsule', renderCaps);
  registerPanel('tmail', () => { M.open = null; renderMail(); mailPoll(true); schedule(); });
  $('#btnCapsule')?.addEventListener('click', () => openPanel('capsule', $('#btnCapsule')));
  $('#btnMail')?.addEventListener('click', () => openPanel('tmail', $('#btnMail')));
  $('#btnArch')?.addEventListener('click', () => { const href = $('#btnArch').dataset.href; if (href) ctx.navigate(href); });
  api.tools('mail-state').then(r => { if (r.ok && r.address) { M.address = r.address; seenN = -1; mailPoll(false).then(() => { seenN = M.list.length; }); schedule(); } });
  if (navigator.getBattery) navigator.getBattery().then(b => { bat = b; for (const ev of ['levelchange', 'chargingchange']) b.addEventListener(ev, overdrive); overdrive(); }).catch(() => {});
  document.body.append(h('div', { class: 'od-tag mono', id: 'odTag' }, 'NOTSTROM'));
}
export const toolsState = () => ({ caps: caps.length, mail: M.address, mails: M.list.length });
export const toolCommands = () => [
  { icon: 'dl', name: 'Notfall-Kapsel: Seite offline speichern', key: 'Strg ⇧ O', run: capSave },
  { icon: 'dl', name: 'Notfall-Kapsel öffnen', key: '', run: () => openPanel('capsule', $('#btnCapsule')) },
  { icon: 'globe', name: 'Temp-Mail (Wegwerf-Adresse)', key: '', run: () => openPanel('tmail', $('#btnMail')) },
  { icon: 'bolt', name: 'Notstrom-Modus testen (20 s)', key: '', run: testOverdrive }
];
export const capsuleSave = capSave;
