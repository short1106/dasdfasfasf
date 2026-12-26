/* Dulidan Web · remote.js – Handy-Fernbedienung, Seite der Oberfläche
   Aufbau: Schalter (Einstellung remote) · Pille #remotePill, solange ein Handy verbunden ist · Befehle aus Main ausführen · Tab-Liste ans Handy
   Main (main/remote.js) hält die verschlüsselte Leitung und steuert Maus/Tippen/Medien; Tabs und Navigation laufen hier,
   damit Startseite, Suchmaschine und Gruppen genauso funktionieren wie per Hand. */
import { $, api, toast, hostOf } from './util.js';
import { settings, setSetting, onSettings } from './settings.js';
import { resolve } from './omnibox.js';

let ctx = null, peers = [], lastTabs = '';

function paint() {
  const p = $('#remotePill');
  if (!p) return;
  p.hidden = !peers.length;
  p.querySelector('b').textContent = peers.length ? (peers.length > 1 ? peers.length + ' HANDYS' : peers[0].name.toUpperCase().slice(0, 18)) : '';
  document.documentElement.dataset.remote = peers.length;
}
/* Tab-Liste fürs Handy (Inkognito ohne Titel/Adresse) */
function sendTabs() {
  if (!peers.length) return;
  const list = ctx.tabs().map(t => ({ id: t.id, title: t.incognito ? 'Inkognito-Tab' : t.home ? 'Startseite' : (t.title || hostOf(t.url) || 'Neuer Tab'), host: t.incognito || t.home ? '' : hostOf(t.url), active: !!t.active, inco: !!t.incognito, home: !!t.home }));
  const j = JSON.stringify(list);
  if (j === lastTabs) return;
  lastTabs = j;
  api.remote('tabs', list);
}
function run(e) {
  const t = e.id ? ctx.tabs().find(x => x.id === e.id) : ctx.active();
  switch (e.c) {
    case 'tab': if (t) ctx.activate(t); break;
    case 'close': if (t) ctx.closeTab(t); break;
    case 'new': ctx.newTab(); break;
    case 'back': ctx.back(); break;
    case 'fwd': ctx.forward(); break;
    case 'reload': ctx.reload(); break;
    case 'home': ctx.home(); break;
    case 'zoomin': ctx.zoom(1); break;
    case 'zoomout': ctx.zoom(-1); break;
    case 'disco': ctx.disco(); break;
    case 'orbit': ctx.overview(); break;
    case 'go': { const r = resolve(e.q); if (r && r.url) ctx.go(r.url); break; }
  }
  lastTabs = '';
  setTimeout(sendTabs, 400);
}

export function initRemote(c) {
  ctx = c;   /* {tabs(), active(), activate, closeTab, newTab, go(url), back, forward, reload, home, zoom, disco, overview} */
  api.remote('enable', settings.remote !== false).then(s => { peers = s.peers || []; paint(); }).catch(() => {});
  onSettings(k => { if (k === 'remote') api.remote('enable', settings.remote !== false); });
  $('#remotePill')?.addEventListener('click', () => toast('📱 Fernbedienung: ' + peers.map(p => p.name).join(', ') + ' · ausschalten in den Einstellungen'));
  api.on(e => {
    if (e.type === 'remote') {
      if (!e.peers) return;
      const before = new Set(peers.map(p => p.key));
      peers = e.peers;
      for (const p of peers) if (!before.has(p.key)) toast('📱 ' + p.name + ' steuert jetzt diesen PC');
      lastTabs = ''; paint(); sendTabs();
    } else if (e.type === 'remote-cmd') run(e);
  });
  setInterval(sendTabs, 1200);
}
export const remoteCommands = () => [
  { icon: 'globe', name: 'Handy-Fernbedienung ' + (settings.remote !== false ? 'ausschalten' : 'einschalten'), key: '', run: () => { setSetting('remote', settings.remote === false); toast(settings.remote !== false ? '📱 Fernbedienung an: Handy-App → Menü → Fernbedienung (gleiches Dulidan-Konto)' : 'Fernbedienung aus'); } }
];
