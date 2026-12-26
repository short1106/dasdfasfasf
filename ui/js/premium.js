/* Dulidan Web · premium.js – Premium-Karte, wenn eine Premium-Funktion ohne Abo gestartet wird (Disko, Lyric Motion)
   Aufbau: View halten · schillernde Karte mit Krone und Funktionsliste · „Premium holen“ öffnet die Konto-Seite (#premium) */
import { $, h } from './util.js';
import * as view from './view.js';
import { ACCOUNT_PAGE } from './accountsync.js';

const TXT = {
  disco: ['Disko-Modus ist Premium', 'Musik im Vollbild, Lyrics Wort für Wort, Drops, Partikel und Lyric Motion in 10 Welten.'],
  lab: ['Welt-Labor ist Premium', 'Welt-TV, Weltradio, Satellit, ISS, Schatzsuche und mehr.']
};
let open = false, openTab = null;
export function initPremium(c) { openTab = c.open; const b = $('#premBox'); if (b) b.addEventListener('click', closePremium); }
export async function openPremium(kind = 'disco') {
  if (open) return;
  open = true;
  await view.hold('premium');
  const box = $('#premBox');
  const [title, sub] = TXT[kind] || TXT.disco;
  box.replaceChildren(h('div', { class: 'pm-card', onclick: e => e.stopPropagation() },
    h('i', { class: 'pm-holo' }),
    h('div', { class: 'pm-crown' }, '✦'),
    h('small', { class: 'mono' }, 'DULIDAN PREMIUM'),
    h('b', { class: 'pm-t' }, title),
    h('p', { class: 'pm-s' }, sub),
    h('ul', { class: 'pm-list' }, h('li', {}, 'Disko-Modus + Lyric Motion'), h('li', {}, 'Welt-Labor in Dulidan Maps'), h('li', {}, 'Monatlich kündbar')),
    h('div', { class: 'pm-acts' },
      h('button', { class: 'btn ghost fx', onclick: closePremium }, 'Später'),
      h('button', { class: 'btn fx pm-buy', id: 'pmBuy', onclick: () => { closePremium(); openTab && openTab(ACCOUNT_PAGE + '#premium'); } }, 'Premium holen · 6 € / Monat'))));
  box.hidden = false;
  box.dataset.kind = kind;
}
export function closePremium() { if (!open) return; open = false; $('#premBox').hidden = true; view.release('premium'); }
addEventListener('keydown', e => { if (open && e.key === 'Escape') closePremium(); });
