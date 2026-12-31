/* Dulidan Web · graffiti.js – Graffiti-Gästebuch in der Oberfläche (Knopf, Panel, Bewertung, Liste der Notizen)
   Aufbau: Einstellung graffiti (Ebene an/aus) → Main · Panel: Ebene, Sterne, Sprühen/Easter Egg, Notizen dieser Seite · Ereignisse
   Laden, Einzeichnen und Server liegen in main/graffiti.js, im Tab zeichnet main/graffiti-agent.js. */
import { $, h, api, toast, anim } from './util.js';
import { registerPanel, openPanel, closePanel, panelOpen } from './panels.js';
import { settings, setSetting, onSettings } from './settings.js';

let st = { on: false, notes: [], rating: { avg: 0, n: 0, mine: 0 } }, ctx = null, msg = '';
const ago = t => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? 'vor ' + Math.max(1, m) + ' Min.' : m < 1440 ? 'vor ' + Math.round(m / 60) + ' Std.' : new Date(t).toLocaleDateString('de-DE'); };

function paint() {
  const b = $('#btnGraffiti'), bd = $('#gfBadge');
  if (!b) return;
  b.classList.toggle('on', !!st.on);
  const n = (st.notes || []).length + (st.eggs ? 1 : 0);
  bd.hidden = !st.on || !n; bd.textContent = String((st.notes || []).length || (st.eggs ? '✦' : ''));
  b.dataset.cursor = st.on ? (st.page ? `GRAFFITI · ${(st.notes || []).length} HIER` : 'GRAFFITI AN') : 'GRAFFITI (AUS)';
}
function stars() {
  const r = st.rating || { avg: 0, n: 0, mine: 0 };
  const row = h('div', { class: 'gf-stars', id: 'gfStars' }, ...[1, 2, 3, 4, 5].map(i => h('button', { class: 'fx' + (i <= r.mine ? ' on' : ''), title: i + ' Sterne', onclick: () => run('rate', i), onmouseenter: () => [...row.children].forEach((c, k) => c.classList.toggle('hov', k < i)), onmouseleave: () => [...row.children].forEach(c => c.classList.remove('hov')) }, '★')));
  return [h('div', { class: 'tg-sub mono' }, 'BEWERTUNG DIESER SEITE'), row,
    h('p', { class: 'tg-txt dim', id: 'gfAvg' }, r.n ? `Ø ${r.avg.toFixed(1).replace('.', ',')} ★ von ${r.n} Dulidan-${r.n === 1 ? 'Nutzer' : 'Nutzern'}` + (r.mine ? ' · deine: ' + r.mine : '') : 'Noch keine Bewertung. Sei der Erste!')];
}
function render() {
  const b = $('#gfBody');
  if (!b) return;
  const tog = h('div', { class: 'row' }, h('span', { class: 'set-d', style: 'margin:0' }, 'Graffiti-Ebene anzeigen'),
    h('button', { class: 'toggle' + (settings.graffiti ? ' on' : ''), id: 'gfToggle', 'aria-label': 'graffiti', onclick: () => setSetting('graffiti', !settings.graffiti) }, h('i')));
  const out = [h('p', { class: 'tg-txt' }, 'Eine unsichtbare Ebene über dem Internet: Nur Dulidan-Nutzer sehen Notizen, Bewertungen und versteckte Easter Eggs auf jeder Webseite.'), tog];
  if (!st.signedIn) out.push(h('button', { class: 'btn fx tg-big', onclick: () => { closePanel(); ctx.account(); } }, 'Mit Dulidan-Konto anmelden'));
  else if (!st.on) out.push(h('p', { class: 'tg-txt dim' }, 'Die Ebene ist aus. Schalte sie an, um Graffiti zu sehen und zu sprühen.'));
  else if (!st.page) out.push(h('p', { class: 'tg-txt dim' }, 'Öffne eine Webseite (nicht inkognito), dann siehst du hier ihre Graffiti.'));
  else {
    out.push(...stars(),
      h('div', { class: 'gf-acts' }, h('button', { class: 'btn fx', id: 'gfSpray', onclick: () => spray('note') }, '✎ Notiz sprühen'), h('button', { class: 'btn ghost fx', id: 'gfEgg', onclick: () => spray('egg') }, '✦ Easter Egg verstecken')),
      h('div', { class: 'tg-sub mono' }, `NOTIZEN HIER · ${st.notes.length}` + (st.eggs ? ` · ${st.eggs} VERSTECKTE EASTER EGG${st.eggs > 1 ? 'S' : ''}` : '')),
      st.notes.length ? h('div', { class: 'gf-list', id: 'gfList' }, ...st.notes.map(n => h('button', { class: 'gf-n fx', onclick: () => api.graffiti('focus', n.id) },
        h('b', {}, n.mine ? 'Du' : n.name || 'Jemand'), n.role ? h('em', { class: 'mono' }, n.role.toUpperCase()) : null, n.friend ? h('em', { class: 'mono fr' }, 'FREUND') : null, n.vis === 'freunde' ? h('em', { class: 'mono' }, 'NUR FREUNDE') : null,
        h('span', {}, n.body), h('small', { class: 'mono' }, ago(n.at))))) : h('p', { class: 'tg-txt dim' }, 'Hier hat noch niemand gesprüht.'));
  }
  if (msg || st.error) out.push(h('p', { class: 'tg-err', id: 'gfErr' }, msg || st.error));
  b.replaceChildren(...out.filter(Boolean));
}
async function run(op, arg) { msg = ''; const r = await api.graffiti(op, arg); if (r && r.error) msg = r.error; set(r); return r; }
async function spray(kind) {
  closePanel();
  toast(kind === 'egg' ? 'Klick auf die Seite, wo das Easter Egg versteckt sein soll' : 'Klick auf die Seite, wo dein Graffiti hin soll');
  const r = await run('spray', { kind });
  if (r && !r.error) toast(kind === 'egg' ? 'Easter Egg versteckt ✦' : 'Gesprüht!');
  else if (r && r.error) toast(r.error);
}
function set(s) { if (!s) return; st = s; paint(); if (panelOpen() === 'graffiti') render(); }

export function initGraffiti(c) {
  ctx = c;  /* {account()} */
  registerPanel('graffiti', () => { render(); api.graffiti('state').then(set).catch(() => {}); });
  const b = $('#btnGraffiti');
  if (b) b.addEventListener('click', () => openPanel('graffiti', b));
  const cfg = () => api.graffiti('cfg', { on: !!settings.graffiti }).then(set).catch(() => {});
  onSettings(k => { if (k === 'graffiti') { cfg(); if (panelOpen() === 'graffiti') render(); } });
  api.on(e => {
    if (e.type === 'graffiti') set(e.d);
    else if (e.type === 'graffiti-note') toast(e.text);
    else if (e.type === 'graffiti-egg') { toast('✦ Easter Egg gefunden' + (e.name ? ' – versteckt von ' + e.name : '') + '!'); window.dwBurst && anim() !== 'aus' && window.dwBurst(); }
  });
  cfg();
}
export const graffitiCommands = () => [
  { icon: 'star', name: 'Graffiti-Gästebuch', key: '', run: () => openPanel('graffiti', $('#btnGraffiti')) },
  { icon: 'star', name: 'Graffiti-Ebene ' + (settings.graffiti ? 'aus' : 'an'), key: '', run: () => setSetting('graffiti', !settings.graffiti) },
  ...(st.on && st.page ? [{ icon: 'star', name: 'Graffiti sprühen', key: '', run: () => spray('note') }, { icon: 'star', name: 'Easter Egg verstecken', key: '', run: () => spray('egg') }] : [])
];
