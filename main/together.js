'use strict';
/* Dulidan Web · main/together.js – „Zusammen surfen“ am PC (Crossplay mit dem Handy)
   Aufbau: Hub (shared/together/room.js, Verbindung zu Supabase Realtime) · Agent im aktiven Tab (Welt 1341) · Abholen alle 90 ms · Seiten-API
   Der aktive Tab bekommt shared/together/agent.js in eine isolierte Welt: die Seite sieht weder Zeiger-Ebene noch Warteschlange.
   Inkognito-Tabs werden nie geteilt (Adresse leer, keine Ereignisse). */
const fs = require('node:fs');
const path = require('node:path');
const R = require('../shared/together/room.js');

const WORLD = 1341;
let hub = null, opts = null, agentCode = '', pollT = 0, curWc = null;

function config() {
  if (process.env.DW_RT_BASE) return { url: process.env.DW_RT_BASE, key: process.env.DW_SUPA_KEY || 'test' };
  try {
    const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'account', 'config.json'), 'utf8'));
    if (c.url && c.key) return { url: String(c.url), key: String(c.key) };
  } catch {}
  return null;
}
function meNow() {
  const a = opts.account();
  return { key: a.device.id, uid: '', name: (a.user && a.user.name) || 'Gast', role: (a.user && a.user.role) || '', platform: 'pc' };
}

/* ===== Aktiver Tab ===== */
const usable = t => t && t.view && !t.view.webContents.isDestroyed() && /^https?:/i.test(t.view.webContents.getURL());
function run(wc, code) { return wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]).catch(() => null); }
async function arm() {
  if (!hub || !hub.inRoom) return;
  const t = opts.active();
  const wc = usable(t) && !t.incognito ? t.view.webContents : null;
  if (curWc && curWc !== wc && !curWc.isDestroyed()) run(curWc, 'window.__dwT && __dwT.stop()');
  curWc = wc;
  hub.setTab(t && t.view && !t.view.webContents.isDestroyed()
    ? { url: /^https?:/i.test(t.view.webContents.getURL()) ? t.view.webContents.getURL() : '', title: t.view.webContents.getTitle(), priv: !!t.incognito }
    : { url: '', title: '' });
  if (wc) await run(wc, agentCode + '\n;window.__dwT.start(); 1');
}
async function poll() {
  const wc = curWc;
  if (!wc || wc.isDestroyed()) return;
  const s = await run(wc, "window.__dwT ? __dwT.drain() : ''");
  if (typeof s === 'string' && s && wc === curWc) { try { hub.fromTab(JSON.parse(s)); } catch {} }
}

/* ===== Start / Ereignisse aus main.js ===== */
function init(o) {
  opts = o;  /* {emit(state), account(), active() → Tab, go(url)} */
  try { agentCode = fs.readFileSync(path.join(__dirname, '..', 'shared', 'together', 'agent.js'), 'utf8'); } catch {}
}
function ensureHub() {
  const c = config();
  if (!c) return null;
  if (!hub) {
    hub = R.createHub({
      url: c.url, key: c.key, WS: globalThis.WebSocket, me: meNow(),
      inject: b => { if (curWc && !curWc.isDestroyed()) run(curWc, `window.__dwT && __dwT.apply(${JSON.stringify(b)})`); },
      navigate: url => opts.go(url),
      emit: s => opts.emit({ ...s, configured: true, signedIn: !!opts.account().signedIn }),
      onGame: (from, g) => { if (opts.onGame) opts.onGame(from, g); }
    });
  }
  return hub;
}
/* Tab gewechselt, navigiert, Titel neu: entprellt neu ausrichten */
let armT = 0;
function refresh() {
  if (!hub || !hub.inRoom) return;
  clearTimeout(armT); armT = setTimeout(arm, 60);
}
function startPolling() { clearInterval(pollT); pollT = setInterval(poll, Number(process.env.DW_TOGETHER_POLL) || 90); }
function stopAll() {
  clearInterval(pollT); pollT = 0;
  if (curWc && !curWc.isDestroyed()) run(curWc, 'window.__dwT && __dwT.stop()');
  curWc = null;
}

/* ===== Seiten-API (Oberfläche) ===== */
async function api(op, arg) {
  const a = opts.account();
  const off = { status: 'off', code: '', members: [], configured: !!config(), signedIn: !!a.signedIn };
  if (op === 'state') return hub ? { ...hub.state(), configured: true, signedIn: !!a.signedIn } : off;
  if (op === 'create' || op === 'join') {
    if (!a.signedIn) return { ...off, error: 'Melde dich zuerst mit deinem Dulidan-Konto an' };
    const h = ensureHub();
    if (!h) return { ...off, error: 'Kein Server eingerichtet' };
    h.setMe(meNow());
    const ok = op === 'create' ? h.create() : h.join(String(arg || ''));
    if (ok) { await arm(); startPolling(); }
    return { ...h.state(), configured: true, signedIn: true };
  }
  if (!hub) return off;
  if (op === 'leave') { stopAll(); hub.leave(); }
  else if (op === 'follow') hub.setFollow(arg ? String(arg) : null);
  else if (op === 'react') {
    const e = String(arg || '').slice(0, 8);
    if (['🔥', '❤️', '😂', '😮', '👏', '💜'].includes(e)) hub.react(e);
  }
  return { ...hub.state(), configured: true, signedIn: !!a.signedIn };
}
function quit() { if (hub && hub.inRoom) hub.leave(true); stopAll(); }

/* Für die Freunde: offener Raum (Code ohne Bindestrich) oder '' */
const room = () => (hub && hub.inRoom ? hub.state().code || '' : '');
const game = g => (hub && hub.inRoom ? hub.game(g) : false);
const live = () => !!(hub && hub.inRoom && hub.state().status === 'live');
const me = () => { const m = meNow(); return { key: m.key, name: m.name, color: hub ? hub.state().members.find(x => x.me)?.color || R.colorOf(m.key) : R.colorOf(m.key) }; };

module.exports = { init, api, refresh, quit, room, game, live, me };
