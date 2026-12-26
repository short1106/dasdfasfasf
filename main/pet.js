'use strict';
/* Dulidan Web · main/pet.js – Dulidan-Haustier: kleines durchsichtiges Begleiter-Fenster über dem Browser
   Aufbau: Fenster (kind von win, ohne Rahmen, ohne Fokus, klickt durch) · Platz (läuft unten am Fensterrand, folgt beim Verschieben)
   · Ereignisse an die Figur (Musik, Laden, Ruhezeit des Systems, Einstellungen) · Befehle der Figur (laufen, Maus, Einstellungen öffnen)
   Das Gehirn (Verhalten, Zeichnen) steckt in ui/pet/pet.js. Hier nur Fenster und Daten. */
const { BrowserWindow, ipcMain, powerMonitor, screen } = require('electron');
const path = require('node:path');

const W = 250, H = 230;          /* Platz für Figur + Sprechblase */
let pw = null, host = null, cfg = { on: false }, fx = 0.82, hidden = false, idleIv = null, opts = null;

function place() {
  if (!pw || pw.isDestroyed() || !host || host.isDestroyed()) return;
  const b = host.getContentBounds();
  const span = Math.max(0, b.width - W);
  const x = Math.round(b.x + span * Math.min(1, Math.max(0, fx)));
  const y = Math.round(b.y + b.height - H);
  pw.setBounds({ x, y, width: W, height: H });
}
function visible() {
  if (!pw || pw.isDestroyed()) return;
  const show = cfg.on && host && !host.isDestroyed() && host.isVisible() && !host.isMinimized() && !hidden;
  if (show && !pw.isVisible()) { place(); pw.showInactive(); }
  if (!show && pw.isVisible()) pw.hide();
}
const send = (ch, d) => { if (pw && !pw.isDestroyed() && pw.webContents && !pw.webContents.isLoading()) pw.webContents.send(ch, d); };

function create() {
  if (pw && !pw.isDestroyed()) return;
  pw = new BrowserWindow({
    width: W, height: H, parent: host, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    focusable: false, skipTaskbar: true, hasShadow: false, show: false, backgroundColor: '#00000000', title: 'Dulidan-Haustier',
    webPreferences: { preload: path.join(opts.root, 'pet-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  pw.setIgnoreMouseEvents(true, { forward: true });
  pw.loadURL('dulidan://app/ui/pet/index.html');
  pw.webContents.on('did-finish-load', () => { send('pet:cfg', cfg); place(); visible(); });
  pw.webContents.on('will-navigate', e => e.preventDefault());
  pw.on('closed', () => { pw = null; });
}

function init(o) {
  opts = o;   /* {win, root, openSettings(), say} */
  host = o.win;
  ['move', 'resize', 'maximize', 'unmaximize', 'restore'].forEach(e => host.on(e, () => { place(); visible(); }));
  ['minimize', 'hide'].forEach(e => host.on(e, visible));
  host.on('show', visible);
  host.on('enter-full-screen', () => { hidden = true; visible(); });
  host.on('leave-full-screen', () => { hidden = false; place(); visible(); });
  host.on('closed', () => { if (pw && !pw.isDestroyed()) pw.destroy(); clearInterval(idleIv); });
  /* Nur vom eigenen Haustier-Fenster */
  const own = e => pw && !pw.isDestroyed() && e.sender === pw.webContents;
  ipcMain.on('pet:x', (e, v) => { if (!own(e)) return; const n = Number(v); if (isFinite(n)) { fx = Math.min(1, Math.max(0, n)); place(); } });
  ipcMain.on('pet:mouse', (e, over) => { if (own(e)) pw.setIgnoreMouseEvents(!over, { forward: true }); });
  ipcMain.on('pet:open', e => { if (own(e)) opts.openSettings(); });
  ipcMain.handle('pet:width', e => (own(e) && host ? host.getContentBounds().width : 0));
  /* Ruhezeit des ganzen Systems (Maus/Tastatur irgendwo): Grundlage für die Pausen-Erinnerung */
  idleIv = setInterval(() => { if (cfg.on) send('pet:idle', powerMonitor.getSystemIdleTime()); }, Number(process.env.DW_PET_IDLE_EVERY) || 20000);
}
function config(c) {
  const kinds = ['blob', 'katze', 'drache', 'roboter', 'geist', 'fuchs'];
  cfg = {
    on: !!(c && c.on), kind: kinds.includes(c && c.kind) ? c.kind : 'blob', name: String((c && c.name) || 'Duli').slice(0, 16),
    brk: Math.min(240, Math.max(0, Number(c && c.brk) || 0)), col: Array.isArray(c && c.col) ? c.col.slice(0, 3).map(s => String(s).slice(0, 9)) : [], anim: String((c && c.anim) || 'episch')
  };
  if (cfg.on) create();
  send('pet:cfg', cfg);
  visible();
  return cfg;
}
/* Ereignisse aus dem Browser */
const audio = (b, k) => { if (cfg.on) send('pet:audio', [b, k]); };
const loading = on => { if (cfg.on) send('pet:load', !!on); };
const say = t => { if (cfg.on) send('pet:say', String(t).slice(0, 120)); };
const hide = on => { hidden = !!on; visible(); };
const win = () => pw;

module.exports = { init, config, audio, loading, say, hide, win };
