'use strict';
/* Dulidan Web · main/friends.js – Freunde + Online-Status (für alle Dulidan-Apps gleich, siehe supabase/KONTO.md)
   Aufbau: Einstellung (Sichtbarkeit) · Herzschlag (eigener Status, Zeile app=web) · Abruf der Freunde (rpc dulidan_freunde) · Seiten-API
   Online = Status jünger als 3 Minuten und nicht „off“. Gezählt wird gegen die Serverzeit (now), damit falsche PC-Uhren nicht stören.
   Sichtbarkeit: 'aus' = unsichtbar (kein Herzschlag), 'app' = online + Zusammen-Raum, 'alles' = dazu Seite/Titel (nie Inkognito). */
const fs = require('node:fs');
const path = require('node:path');
const account = require('./account.js');

const ONLINE_MS = 3 * 60 * 1000;
const APPS = { web: 'Dulidan Web', 'web-android': 'Dulidan Web · Handy', music: 'Dulidan Music', works: 'Dulidan Works' };
let opts = null, FILE = '', cfg = { share: 'app' };
let data = null, err = '', lastAct = '', busy = null, first = true;
let beatT = 0, pollT = 0, actT = 0;
const prev = new Map();   /* id → {online, status, dir} für Meldungen */

function load() { try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {} }
function save() { try { fs.writeFileSync(FILE, JSON.stringify(cfg)); } catch {} }
const signedIn = () => !!account.state().signedIn;
const fmtCode = c => (c && c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c || '');

/* ===== Eigener Status ===== */
function activity() {
  const room = opts.room() || '';
  const st = { what: room ? 'zusammen' : 'surft' };
  if (room) st.room = room;
  if (cfg.share === 'alles') {
    const t = opts.active();
    const wc = t && t.view && !t.view.webContents.isDestroyed() ? t.view.webContents : null;
    const url = wc ? wc.getURL() : '';
    if (wc && !t.incognito && /^https?:/i.test(url)) {
      try { st.host = new URL(url).host.replace(/^www\./, ''); } catch {}
      st.title = wc.getTitle().slice(0, 80);
    }
  }
  return st;
}
async function beat(off) {
  if (!signedIn() || (cfg.share === 'aus' && !off)) return;
  const st = off ? { off: true } : activity();
  lastAct = JSON.stringify(st);
  try {
    await account.rest('POST', '/rest/v1/status', { body: { app: 'web', state: st }, prefer: 'resolution=merge-duplicates,return=minimal' });
  } catch (e) { if (!e.auth) err = 'Status: ' + e.message; }
}
/* Alle 4 s günstig vergleichen: Raum betreten/verlassen oder Seite gewechselt → sofort melden */
function watchActivity() {
  if (!signedIn() || cfg.share === 'aus') return;
  if (JSON.stringify(activity()) !== lastAct) beat();
}

/* ===== Freunde holen ===== */
function shape(r) {
  const now = Date.parse(r.now) || Date.now();
  const friends = (r.friends || []).map(f => {
    const apps = (f.apps || []).map(a => {
      const at = Date.parse(a.at) || 0, s = a.state || {};
      return { app: a.app, label: APPS[a.app] || 'Dulidan ' + a.app.charAt(0).toUpperCase() + a.app.slice(1), online: !s.off && now - at < ONLINE_MS, ago: Math.max(0, now - at),
        what: String(s.what || ''), detail: String(s.detail || s.title || '').slice(0, 100), host: String(s.host || '').slice(0, 80),
        room: /^[A-Z2-9]{7}$/.test(String(s.room || '')) ? s.room : '' };
    });
    const on = apps.filter(a => a.online);
    return { id: f.id, name: f.name || 'Ohne Namen', color: f.color || '', role: f.role || '', status: f.status, dir: f.dir,
      online: on.length > 0, apps: on.length ? on : apps.slice(0, 1), lastSeen: apps.length ? Math.min(...apps.map(a => a.ago)) : null };
  });
  friends.sort((a, b) => (b.status === 'accepted') - (a.status === 'accepted') || b.online - a.online || (a.lastSeen ?? 1e15) - (b.lastSeen ?? 1e15) || a.name.localeCompare(b.name));
  return { code: r.code || '', friends };
}
function notices(d) {
  if (first) { first = false; for (const f of d.friends) prev.set(f.id, f); return; }
  for (const f of d.friends) {
    const p = prev.get(f.id);
    if (f.status === 'pending' && f.dir === 'in' && !p) opts.notify({ kind: 'request', name: f.name });
    else if (f.status === 'accepted' && p && p.status === 'pending' && f.dir === 'out') opts.notify({ kind: 'accepted', name: f.name });
    else if (f.status === 'accepted' && f.online && p && !p.online) opts.notify({ kind: 'online', name: f.name, app: f.apps[0] && f.apps[0].label });
    if (f.status === 'accepted' && f.online && p && f.apps[0] && f.apps[0].room && !(p.apps[0] && p.apps[0].room === f.apps[0].room)) opts.notify({ kind: 'room', name: f.name, room: f.apps[0].room });
  }
  prev.clear(); for (const f of d.friends) prev.set(f.id, f);
}
async function poll() {
  if (!signedIn()) { if (data) { data = null; first = true; prev.clear(); opts.emit(state()); } return state(); }
  if (busy) return busy;
  busy = (async () => {
    try {
      const r = await account.rest('POST', '/rest/v1/rpc/dulidan_freunde', { body: {} });
      data = shape(r || {}); err = '';
      notices(data);
    } catch (e) {
      /* Funktion fehlt = schema.sql im Supabase-Projekt noch nicht neu ausgeführt */
      err = e.status === 404 || /function/i.test(e.message) ? 'Server braucht ein Update (schema.sql neu ausführen)' : e.auth ? '' : e.message;
    } finally { busy = null; }
    opts.emit(state());
    return state();
  })();
  return busy;
}

/* ===== Seiten-API ===== */
function state() {
  const a = account.state();
  const fr = data ? data.friends : [];
  return {
    configured: !!a.configured, signedIn: !!a.signedIn, loaded: !!data, error: err, share: cfg.share,
    me: a.user ? { name: a.user.name, role: a.user.role || '' } : null,
    code: data ? data.code : '', codeFmt: fmtCode(data && data.code),
    friends: fr, online: fr.filter(f => f.status === 'accepted' && f.online).length,
    requests: fr.filter(f => f.status === 'pending' && f.dir === 'in').length
  };
}
const ID = /^[0-9a-f-]{36}$/i;
async function api(op, arg) {
  if (op === 'state') { if (!data && signedIn()) return poll(); return state(); }
  if (op === 'refresh') return poll();
  if (!signedIn()) return { ...state(), error: 'Melde dich zuerst mit deinem Dulidan-Konto an' };
  try {
    if (op === 'add') {
      const code = String(arg || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 8) return { ...state(), result: { ok: false, error: 'Ein Freundescode hat 8 Zeichen, z. B. ABCD-2345' } };
      const r = await account.rest('POST', '/rest/v1/rpc/dulidan_freund_anfragen', { body: { p_code: code } });
      await poll();
      return { ...state(), result: r };
    }
    if ((op === 'accept' || op === 'remove') && ID.test(String(arg))) {
      await account.rest('POST', '/rest/v1/rpc/' + (op === 'accept' ? 'dulidan_freund_annehmen' : 'dulidan_freund_entfernen'), { body: { p_id: String(arg) } });
      return poll();
    }
    if (op === 'share' && ['aus', 'app', 'alles'].includes(arg)) {
      cfg.share = arg; save();
      await beat(arg === 'aus');   /* unsichtbar: sofort „off“ melden */
      return state();
    }
  } catch (e) { return { ...state(), error: e.message }; }
  return state();
}

function init(o) {
  opts = o;   /* {userData, emit(state), notify({kind,…}), room() → Code, active() → Tab} */
  FILE = path.join(o.userData, 'friends.json');
  load();
  /* Abmelden: vorher „off“ setzen, sonst stehen wir noch 3 Minuten als online da */
  account.onBeforeSignOut(() => beat(true));
  const every = Number(process.env.DW_FRIENDS_EVERY) || 30000;
  pollT = setInterval(poll, every);
  beatT = setInterval(() => beat(), Number(process.env.DW_BEAT_EVERY) || 60000);
  actT = setInterval(watchActivity, 4000);
  setTimeout(() => { beat(); poll(); }, 4000);
}
/* Nach dem Anmelden sofort loslegen statt auf den nächsten Takt zu warten */
function kick() { first = true; prev.clear(); beat(); poll(); }
function quit() { clearInterval(pollT); clearInterval(beatT); clearInterval(actT); return beat(true); }

module.exports = { init, api, kick, quit };
