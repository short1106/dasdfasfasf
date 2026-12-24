/* Dulidan Web · inventory.js – Zwischenablage als RPG-Inventar und Zitat-Sammelkarten
   Aufbau: Gegenstände aus dem Kopieren in Webseiten (Main-Ereignis inv) · Seltenheit nach Art (Text, Link, Zahl, Mail, Code, Langtext)
   · Panel #inv mit 8×6-Raster, Ziehen = umsortieren, auf den Mülleimer = weg, auf die Adressleiste = suchen, Klick = in die Zwischenablage
   · Sammelkarten per Rechtsklick „Als Zitat-Karte sammeln“: Seltenheit gewürfelt, Enthüllung im Vollbild, Holo-Glanz ab „episch“
   Gespeichert lokal in dw_inv (nie aus Inkognito-Tabs, das filtert Main). */
import { $, h, store, toast, anim, hostOf } from './util.js';
import * as view from './view.js';
import { registerPanel, openPanel, panelOpen } from './panels.js';

const SLOTS = 48, MAX_CARDS = 300;
const RAR = { gew: ['GEWÖHNLICH', '#a49cb6'], sel: ['SELTEN', '#5fe08a'], rar: ['RAR', '#5fb4ff'], epi: ['EPISCH', '#c879ff'], leg: ['LEGENDÄR', '#ffc94d'] };
const KIND = { text: ['Notiz', 'T'], link: ['Link', '↗'], num: ['Zahl', '#'], mail: ['Adresse', '@'], code: ['Code', '{}'], long: ['Schriftrolle', '≡'] };
let S = store.get('dw_inv', null) || { items: [], cards: [], n: 0 };
let tab = 'items', fresh = null;
const save = () => store.set('dw_inv', S);

function classify(text) {
  if (/^https?:\/\/\S+$/i.test(text)) return ['link', 'sel'];
  if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(text)) return ['mail', 'rar'];
  if (/^[-+]?[\d\s.,€$%]+$/.test(text) && /\d/.test(text)) return ['num', 'sel'];
  if (/[{};]|=>|function |const |<\/?\w+>|def |import /.test(text) && text.includes('\n')) return ['code', 'rar'];
  if (text.length > 400) return ['long', 'epi'];
  return ['text', 'gew'];
}
const roll = () => { const r = Math.random(); return r < 0.07 ? 'leg' : r < 0.25 ? 'epi' : r < 0.55 ? 'rar' : 'gew'; };

function addItem(e) {
  const text = String(e.text || '').trim(); if (!text) return;
  if (e.card) return addCard(e);
  const same = S.items.findIndex(i => i.text === text);
  if (same >= 0) { const [it] = S.items.splice(same, 1); it.t = Date.now(); it.n = (it.n || 1) + 1; S.items.unshift(it); save(); pulse(); return; }
  const [kind, rar] = classify(text);
  const it = { id: ++S.n, kind, rar, text, title: e.title || '', url: e.url || '', t: Date.now(), n: 1 };
  S.items.unshift(it);
  if (S.items.length > SLOTS) S.items.length = SLOTS;
  save(); fresh = it.id; pulse();
  toast(`+1 ${KIND[kind][0].toUpperCase()} · ${RAR[rar][0]}`);
  if (panelOpen() === 'inv') render();
}
function addCard(e) {
  const rar = roll(), c = { id: ++S.n, no: S.cards.length + 1, rar, text: String(e.text).slice(0, 1200), title: e.title || '', url: e.url || '', host: hostOf(e.url || ''), t: Date.now() };
  S.cards.unshift(c); if (S.cards.length > MAX_CARDS) S.cards.length = MAX_CARDS;
  save(); pulse(); reveal(c);
  if (panelOpen() === 'inv') render();
}
function pulse() { const b = $('#btnInv'); if (!b) return; b.classList.remove('bounce'); void b.offsetWidth; b.classList.add('bounce'); paintBadge(); }
function paintBadge() { const bd = $('#invBadge'); if (bd) { bd.hidden = !S.items.length; bd.textContent = S.items.length; } }

/* ----- Karte ----- */
function card(c, big) {
  const [rn, rc] = RAR[c.rar];
  return h('div', { class: 'qc qc-' + c.rar + (big ? ' big' : ''), style: '--rc:' + rc, dataset: { id: c.id } },
    h('div', { class: 'qc-top mono' }, h('span', {}, '#' + String(c.no).padStart(3, '0')), h('b', {}, rn)),
    h('blockquote', {}, '„' + (c.text.length > (big ? 420 : 160) ? c.text.slice(0, big ? 420 : 160) + ' …' : c.text) + '“'),
    h('div', { class: 'qc-src' }, h('b', {}, c.title || c.host || 'Unbekannte Quelle'), h('small', { class: 'mono' }, (c.host || '') + ' · ' + new Date(c.t).toLocaleDateString('de-DE'))),
    h('i', { class: 'qc-holo' }));
}
async function reveal(c) {
  const box = $('#cardReveal'); if (!box) return;
  await view.hold('card');
  box.replaceChildren(h('div', { class: 'cr-burst' }), card(c, true), h('p', { class: 'cr-t mono' }, 'NEUE SAMMELKARTE · ' + RAR[c.rar][0]));
  box.dataset.rar = c.rar; box.hidden = false;
  if (anim() !== 'aus' && (c.rar === 'leg' || c.rar === 'epi') && window.dwBurst) window.dwBurst();
  const close = () => { if (box.hidden) return; box.hidden = true; view.release('card'); };
  box.onclick = close;
  setTimeout(close, 2600);
}

/* ----- Panel ----- */
function slot(it, i) {
  if (!it) return h('div', { class: 'iv-s empty', dataset: { i } });
  const [rn, rc] = RAR[it.rar], [kn, ki] = KIND[it.kind];
  const s = h('button', { class: 'iv-s fx' + (fresh === it.id ? ' new' : ''), style: '--rc:' + rc, draggable: 'true', dataset: { i, id: it.id }, title: '',
    onclick: () => { navigator.clipboard.writeText(it.text).then(() => toast('Ausgerüstet: in der Zwischenablage')); },
    ondragstart: ev => { ev.dataTransfer.setData('text/plain', it.text); ev.dataTransfer.setData('application/x-dw-inv', String(it.id)); ev.dataTransfer.effectAllowed = 'copyMove'; s.classList.add('drag'); },
    ondragend: () => s.classList.remove('drag') },
    h('i', { class: 'iv-ico mono' }, ki), it.n > 1 ? h('em', { class: 'mono' }, '×' + it.n) : null,
    h('span', { class: 'iv-tip' }, h('b', {}, kn + ' · '), h('em', { class: 'mono', style: 'color:' + rc }, rn), h('span', {}, it.text.slice(0, 180)), h('small', { class: 'mono' }, (hostOf(it.url) || 'Dulidan') + ' · ' + new Date(it.t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }))));
  return s;
}
function render() {
  const b = $('#invBody'); if (!b) return;
  const tabs = h('div', { class: 'iv-tabs' },
    h('button', { class: 'fx' + (tab === 'items' ? ' on' : ''), onclick: () => { tab = 'items'; render(); } }, 'INVENTAR · ' + S.items.length + '/' + SLOTS),
    h('button', { class: 'fx' + (tab === 'cards' ? ' on' : ''), id: 'invCardsTab', onclick: () => { tab = 'cards'; render(); } }, 'SAMMELKARTEN · ' + S.cards.length));
  if (tab === 'items') {
    const grid = h('div', { class: 'iv-grid', id: 'invGrid' }, ...Array.from({ length: SLOTS }, (_, i) => slot(S.items[i], i)));
    grid.addEventListener('dragover', ev => { if (ev.dataTransfer.types.includes('application/x-dw-inv')) ev.preventDefault(); });
    grid.addEventListener('drop', ev => {
      const id = Number(ev.dataTransfer.getData('application/x-dw-inv')), tgt = ev.target.closest('.iv-s'); if (!id || !tgt) return;
      ev.preventDefault();
      const from = S.items.findIndex(x => x.id === id), to = Math.min(S.items.length - 1, Number(tgt.dataset.i));
      if (from < 0 || from === to) return;
      const [it] = S.items.splice(from, 1); S.items.splice(to, 0, it); save(); render();
    });
    const trash = h('div', { class: 'iv-trash mono', id: 'invTrash' }, '✕ HIERHER ZIEHEN = WEGWERFEN');
    trash.addEventListener('dragover', ev => { ev.preventDefault(); trash.classList.add('hot'); });
    trash.addEventListener('dragleave', () => trash.classList.remove('hot'));
    trash.addEventListener('drop', ev => { ev.preventDefault(); trash.classList.remove('hot'); const id = Number(ev.dataTransfer.getData('application/x-dw-inv')); S.items = S.items.filter(x => x.id !== id); save(); paintBadge(); render(); });
    b.replaceChildren(...[tabs, h('p', { class: 'tg-txt dim' }, 'Alles, was du auf Webseiten kopierst, landet hier. Klick = wieder in die Zwischenablage, ziehen = sortieren, auf die Adressleiste ziehen = suchen.'), grid, trash,
      S.items.length ? h('button', { class: 'btn ghost fx', onclick: () => { S.items = []; save(); paintBadge(); render(); } }, 'Inventar leeren') : null].filter(Boolean));
  } else {
    b.replaceChildren(tabs, S.cards.length ? h('div', { class: 'qc-list', id: 'invCards' }, ...S.cards.map(c => card(c)))
      : h('p', { class: 'tg-txt dim' }, 'Noch keine Karten. Markiere auf einer Webseite einen Satz, Rechtsklick → „Als Zitat-Karte sammeln“. Jede Karte hat eine zufällige Seltenheit: Gewöhnlich, Rar, Episch oder Legendär.'));
  }
  fresh = null;
}
export function initInventory() {
  registerPanel('inv', render);
  const b = $('#btnInv'); if (b) b.addEventListener('click', () => openPanel('inv', b));
  paintBadge();
}
export function onInv(e) { addItem(e); }
export const invCommands = () => [
  { icon: 'star', name: 'Inventar (Zwischenablage)', key: '', run: () => { tab = 'items'; openPanel('inv', $('#btnInv')); } },
  { icon: 'star', name: 'Zitat-Sammelkarten', key: '', run: () => { tab = 'cards'; openPanel('inv', $('#btnInv')); } }
];
export const invState = () => S;
