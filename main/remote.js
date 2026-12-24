'use strict';
/* Dulidan Web · main/remote.js – Handy-Fernbedienung am PC
   Aufbau: Leitung (shared/remote/link.js, Schlüssel aus dem Dulidan-Konto) · Befehle vom Handy · Eingaben in den aktiven Tab · Zustand ans Handy
   Nur Geräte mit demselben Konto finden den Kanal und können Befehle schicken (verschlüsselt, mit Wiederholungs-Sperre).
   Tabs/Navigation erledigt die Oberfläche (ui('remote-cmd')), Maus/Scrollen/Tippen/Medien gehen hier direkt in den aktiven Tab.
   Inkognito-Tabs: steuerbar, aber Titel und Adresse gehen nie ans Handy. */
const fs = require('node:fs');
const path = require('node:path');
const L = require('../shared/remote/link.js');

const WORLD = 1347;
let o = null, link = null, rk = '', enabled = true, peers = [], tabsUi = [], lastSent = '', ptr = { x: 0.5, y: 0.5 }, stT = 0, chkT = 0;

function config() {
  if (process.env.DW_RT_BASE) return { url: process.env.DW_RT_BASE, key: process.env.DW_SUPA_KEY || 'test' };
  try {
    const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'account', 'config.json'), 'utf8'));
    if (c.url && c.key) return { url: String(c.url), key: String(c.key) };
  } catch {}
  return null;
}
const phones = () => peers.filter(p => p.role === 'phone');

/* ===== Leitung an/aus je nach Konto und Einstellung ===== */
async function check() {
  const a = o.account();
  const want = enabled && a.signedIn && config() ? o.remoteKey() : '';
  if (want === rk) return;
  if (link) { link.stop(); link = null; peers = []; o.ui('remote', { peers: [] }); }
  rk = want;
  if (!rk) return;
  const c = config();
  link = L.createLink({
    url: c.url, key: c.key, WS: globalThis.WebSocket, rk,
    me: { key: a.device.id, name: a.device.name || 'PC', role: 'pc', platform: 'windows' },
    onPeers: list => {
      const before = phones().map(p => p.key).join();
      peers = list;
      o.ui('remote', { peers: phones() });
      if (phones().map(p => p.key).join() !== before) { lastSent = ''; pushState(); }
    },
    onMsg: (from, m) => { if (from.role === 'phone') onCmd(from, m).catch(() => {}); },
    onStatus: s => o.ui('remote', { status: s, peers: phones() })
  });
  await link.start().catch(() => { link = null; rk = ''; });
}

/* ===== Aktiver Tab ===== */
function activeWc() {
  const t = o.active();
  return t && t.view && !t.view.webContents.isDestroyed() && o.viewVisible() ? { t, wc: t.view.webContents } : null;
}
const run = (wc, code, gesture = false) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }], gesture).catch(() => null);
/* Sichtbarer Zeiger in der Seite (geschlossenes Shadow DOM, nur createElement, Seite sieht nichts) */
const CURSOR = `(function(){ if (window.__dwR) return; let host, dot, tm;
  const mk = () => { host = document.createElement('dulidan-remote'); host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    const sh = host.attachShadow({ mode: 'closed' }); dot = document.createElement('div');
    dot.style.cssText = 'position:absolute;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:2px solid #ff7ae6;background:rgba(255,122,230,.25);box-shadow:0 0 14px #ff7ae6,0 0 4px #fff inset;transition:transform .12s,opacity .3s';
    sh.appendChild(dot); document.documentElement.appendChild(host); };
  window.__dwR = (x, y, click) => { if (!host || !host.isConnected) mk(); dot.style.left = x + 'px'; dot.style.top = y + 'px'; dot.style.opacity = '1';
    if (click) { dot.animate([{ transform: 'scale(1.8)', background: 'rgba(255,255,255,.7)' }, { transform: 'scale(1)' }], { duration: 260 }); }
    clearTimeout(tm); tm = setTimeout(() => { dot.style.opacity = '0'; }, 2500); host.dataset.x = Math.round(x); host.dataset.y = Math.round(y); host.dataset.n = (+(host.dataset.n || 0) + (click ? 1 : 0)); };
})(); 1`;
function point(wc) {
  const b = o.active().view.getBounds();
  return { x: Math.round(ptr.x * b.width), y: Math.round(ptr.y * b.height), w: b.width, h: b.height };
}
async function cursor(wc, click) { const p = point(wc); await run(wc, CURSOR); run(wc, `window.__dwR(${p.x}, ${p.y}, ${click ? 1 : 0}); 1`); }

const KEYS = { enter: 'Enter', back: 'Backspace', tab: 'Tab', esc: 'Escape', up: 'Up', down: 'Down', left: 'Left', right: 'Right', space: 'Space', pgup: 'PageUp', pgdn: 'PageDown', home: 'Home', end: 'End' };
const MEDIA = `(function(a, v){ const m = [...document.querySelectorAll('video,audio')].filter(x => x.readyState > 0 || x.src || x.currentSrc).sort((p, q) => (q.clientWidth * q.clientHeight) - (p.clientWidth * p.clientHeight) || (p.paused - q.paused))[0];
  if (!m) return null;
  if (a === 'toggle') m.paused ? m.play() : m.pause();
  else if (a === 'seek') m.currentTime = Math.max(0, Math.min((m.duration || 1e9) - 0.5, m.currentTime + v));
  else if (a === 'vol') { m.muted = false; m.volume = Math.max(0, Math.min(1, v)); }
  else if (a === 'mute') m.muted = !m.muted;
  else if (a === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else (m.closest('#movie_player,.html5-video-player') || m).requestFullscreen().catch(() => {}); }
  return { paused: m.paused, t: m.currentTime || 0, d: isFinite(m.duration) ? m.duration : 0, vol: m.muted ? 0 : m.volume };
})`;

/* ===== Befehle vom Handy ===== */
async function onCmd(from, m) {
  const c = String(m.c || '');
  if (c === 'hello' || c === 'state') { lastSent = ''; return pushState(); }
  /* Tabs & Navigation: die Oberfläche kennt Startseite, Gruppen, Suchmaschine */
  if (/^(tab|close|new|back|fwd|reload|go|home|disco|zoomin|zoomout|orbit)$/.test(c)) {
    o.ui('remote-cmd', { c, id: Number(m.id) || 0, q: String(m.q || '').slice(0, 2000), from: from.name });
    setTimeout(pushState, 700);
    return;
  }
  const A = activeWc();
  if (!A) return;
  const { wc } = A;
  if (c === 'move') {
    const p = point(wc);
    ptr.x = Math.max(0, Math.min(1, ptr.x + (Number(m.dx) || 0) / p.w));
    ptr.y = Math.max(0, Math.min(1, ptr.y + (Number(m.dy) || 0) / p.h));
    const q = point(wc);
    wc.sendInputEvent({ type: 'mouseMove', x: q.x, y: q.y });
    cursor(wc, false);
  } else if (c === 'click') {
    const p = point(wc), button = m.b === 'right' ? 'right' : 'left';
    wc.focus();
    wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button, clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button, clickCount: 1 });
    cursor(wc, true);
  } else if (c === 'scroll') {
    const p = point(wc);
    wc.sendInputEvent({ type: 'mouseWheel', x: p.x, y: p.y, deltaX: Number(m.dx) || 0, deltaY: Math.max(-3000, Math.min(3000, Number(m.dy) || 0)), canScroll: true   /* Finger hoch = Seite runter (wie am Handy) */ });
  } else if (c === 'type') {
    wc.focus();
    for (const ch of String(m.s || '').slice(0, 500)) wc.sendInputEvent({ type: 'char', keyCode: ch });
  } else if (c === 'key' && KEYS[m.k]) {
    wc.focus();
    const keyCode = KEYS[m.k];
    wc.sendInputEvent({ type: 'keyDown', keyCode }); if (m.k === 'enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode });
  } else if (c === 'media') {
    const a = String(m.a || '');
    if (a === 'next' || a === 'prev') {   /* YouTube & Co.: Umschalt+N / Umschalt+P */
      const keyCode = a === 'next' ? 'N' : 'P';
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['shift'] }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['shift'] });
    } else if (/^(toggle|seek|vol|mute|full)$/.test(a)) await run(wc, `${MEDIA}(${JSON.stringify(a)}, ${Number(m.v) || 0})`, true);
    setTimeout(pushState, 250);
  }
}

/* ===== Zustand ans Handy (nur wenn eins da ist; nur bei Änderung) ===== */
async function pushState() {
  if (!link || !phones().length) return;
  const A = activeWc();
  let media = null;
  if (A) media = await run(A.wc, `${MEDIA}('', 0)`);
  const s = { tabs: tabsUi, media };
  const j = JSON.stringify(s);
  if (j === lastSent) return;
  lastSent = j;
  link.send('', { c: 'state', s });
}

function init(opts) {
  o = opts;   /* {account(), remoteKey(), ui(type,data), active() → Tab, viewVisible()} */
  chkT = setInterval(() => check().catch(() => {}), Number(process.env.DW_REMOTE_CHECK) || 3000);
  stT = setInterval(() => pushState().catch(() => {}), 1500);
  setTimeout(() => check().catch(() => {}), 1500);
}
/* Seiten-API der Oberfläche */
function api(op, arg) {
  if (op === 'enable') { enabled = !!arg; check().catch(() => {}); }
  else if (op === 'tabs' && Array.isArray(arg)) { tabsUi = arg.slice(0, 80).map(t => ({ id: Number(t.id) || 0, title: String(t.title || '').slice(0, 120), host: String(t.host || '').slice(0, 80), active: !!t.active, inco: !!t.inco, home: !!t.home })); pushState().catch(() => {}); }
  return { on: enabled, status: link ? link.status : 'off', peers: phones() };
}
function quit() { if (link) link.stop(); clearInterval(chkT); clearInterval(stT); }

module.exports = { init, api, quit };
