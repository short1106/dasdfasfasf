'use strict';
/* Dulidan Web · main/account.js – Dulidan-Konto und Sync (Ende-zu-Ende verschlüsselt) über Supabase
   Aufbau: Konfiguration · Krypto · Supabase (Auth + REST) · Zustand · Sync (hoch/runter) · Seiten-API
   Krypto-Format (gleich in android/…/Account.kt, sonst verstehen sich die Geräte nicht):
     authPw = hex(PBKDF2-SHA256(pw, "dulidan-auth:"+email, 100000, 32))   → geht als Passwort an Supabase
     master = PBKDF2-SHA256(pw, "dulidan-sync:"+email, 100000, 64)        → bleibt auf dem Gerät
     encKey = master[0..32], idKey = master[32..64]
     id     = hex(HMAC-SHA256(idKey, kind+":"+schlüssel))[0..32]
     data   = base64(iv(12) | AES-256-GCM(encKey, iv, JSON, aad=kind) | tag(16))
   E-Mail und Passwort werden vorher in Unicode-NFC gebracht (Umlaute sehen auf jedem Gerät gleich aus), die E-Mail zusätzlich trim + klein.
   Der Server sieht also nie das echte Passwort, keine Adressen, Titel oder Einstellungen.
   Dasselbe Konto gilt für alle Dulidan-Apps: Protokoll und Baustein in supabase/KONTO.md bzw. supabase/dulidan-konto.js. */

const { app, net, safeStorage } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'web';
const ITER = 100000;
const KINDS = ['bm', 'hist', 'tabs', 'set'];

/* ===== Konfiguration: Supabase-Projekt (URL + öffentlicher anon-Schlüssel, darf ins Repo) ===== */
function config() {
  if (process.env.DW_SUPA_BASE) return { url: process.env.DW_SUPA_BASE.replace(/\/$/, ''), key: process.env.DW_SUPA_KEY || 'test' };
  try {
    const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'account', 'config.json'), 'utf8'));
    if (c.url && c.key) return { url: String(c.url).replace(/\/$/, ''), key: String(c.key) };
  } catch {}
  return null;
}
/* Premium-Links aus config.json (Stripe Payment Link + Kundenportal; beides öffentliche Adressen, keine Geheimnisse) */
function premiumConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'account', 'config.json'), 'utf8')).premium || {}; } catch {}
  const link = process.env.DW_PREMIUM_LINK || c.link || '', portal = process.env.DW_PREMIUM_PORTAL || c.portal || '';
  return { link: /^https:\/\//.test(link) || process.env.DW_PREMIUM_LINK ? link : '', portal: /^https:\/\//.test(portal) || process.env.DW_PREMIUM_PORTAL ? portal : '', price: c.price || '6 € / Monat' };
}

/* ===== Krypto ===== */
const norm = e => String(e || '').normalize('NFC').trim().toLowerCase();
const normPw = p => String(p || '').normalize('NFC');
function deriveKeys(email, pw) {
  const e = norm(email); pw = normPw(pw);
  const authPw = crypto.pbkdf2Sync(pw, 'dulidan-auth:' + e, ITER, 32, 'sha256').toString('hex');
  const m = crypto.pbkdf2Sync(pw, 'dulidan-sync:' + e, ITER, 64, 'sha256');
  return { authPw, enc: m.subarray(0, 32).toString('base64'), idk: m.subarray(32).toString('base64') };
}
function recId(keys, kind, natural) {
  return crypto.createHmac('sha256', Buffer.from(keys.idk, 'base64')).update(kind + ':' + natural).digest('hex').slice(0, 32);
}
function seal(keys, kind, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(keys.enc, 'base64'), iv);
  c.setAAD(Buffer.from(kind));
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64');
}
function open(keys, kind, b64) {
  const b = Buffer.from(b64, 'base64');
  if (b.length < 29) throw new Error('kurz');
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keys.enc, 'base64'), b.subarray(0, 12));
  d.setAAD(Buffer.from(kind));
  d.setAuthTag(b.subarray(b.length - 16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8'));
}

/* ===== Zustand (userData/account.json, Geheimes über safeStorage = unter Windows DPAPI) ===== */
let FILE = '', S = null, send = () => {};
const local = {};          /* letzte Schnappschüsse der Oberfläche je Art */
let busy = null, pushT = 0, pullT = 0, lastErr = '', dirty = false;

function protect(obj) {
  const s = JSON.stringify(obj);
  if (safeStorage.isEncryptionAvailable()) return 'S:' + safeStorage.encryptString(s).toString('base64');
  return 'P:' + Buffer.from(s).toString('base64');
}
function unprotect(v) {
  if (!v) return null;
  try {
    if (v.startsWith('S:')) return JSON.parse(safeStorage.decryptString(Buffer.from(v.slice(2), 'base64')));
    if (v.startsWith('P:')) return JSON.parse(Buffer.from(v.slice(2), 'base64').toString('utf8'));
  } catch {}
  return null;
}
function blank() {
  return { deviceId: crypto.randomBytes(8).toString('hex'), deviceName: defaultDevice(), user: null, secret: null, cursor: '', sent: {}, seen: {}, remoteTabs: {}, lastSync: 0 };
}
function defaultDevice() {
  const h = os.hostname() || '';
  return ('PC ' + (h && !/^localhost/i.test(h) ? h : '')).trim().slice(0, 40);
}
function load() {
  try { S = { ...blank(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { S = blank(); }
}
let saveT = 0;
function save(now) {
  clearTimeout(saveT);
  const w = () => { try { fs.writeFileSync(FILE, JSON.stringify(S)); } catch {} };
  if (now) w(); else saveT = setTimeout(w, 400);
}
let SEC = null;   /* entschlüsselt im Speicher: {access, refresh, exp, keys} */
const secret = () => (SEC || (SEC = unprotect(S.secret)));
function setSecret(v) { SEC = v; S.secret = v ? protect(v) : null; save(); }

/* ===== Supabase ===== */
async function http(method, p, { body, token, prefer } = {}) {
  const c = config();
  if (!c) throw new Error('Kein Server eingerichtet');
  /* Neue Schlüssel (sb_publishable_…) sind kein JWT und gehören nur in apikey; alte anon-Schlüssel (eyJ…) gehen auch als Bearer */
  const headers = { apikey: c.key, 'content-type': 'application/json' };
  const bearer = token || (c.key.startsWith('eyJ') ? c.key : '');
  if (bearer) headers.authorization = 'Bearer ' + bearer;
  if (prefer) headers.prefer = prefer;
  let r;
  try {
    r = await net.fetch(c.url + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  } catch { throw Object.assign(new Error('Server nicht erreichbar'), { net: true }); }
  const txt = await r.text();
  let j = null; try { j = txt ? JSON.parse(txt) : null; } catch {}
  if (!r.ok) {
    const msg = (j && (j.msg || j.error_description || j.message || j.error)) || ('Fehler ' + r.status);
    throw Object.assign(new Error(String(msg)), { status: r.status, code: j && (j.error_code || j.code) });
  }
  return j;
}
function keepSession(j) {
  const sec = secret() || {};
  setSecret({ ...sec, access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
}
async function token(force) {
  const sec = secret();
  if (!sec || !sec.refresh) throw Object.assign(new Error('Nicht angemeldet'), { auth: true });
  if (!force && sec.access && sec.exp - Date.now() > 60000) return sec.access;
  try {
    keepSession(await http('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: sec.refresh } }));
  } catch (e) {
    if (e.status === 400 || e.status === 401) { signOutLocal('Sitzung abgelaufen – bitte neu anmelden'); throw Object.assign(e, { auth: true }); }
    throw e;
  }
  return secret().access;
}
async function authed(method, p, opts = {}) {
  try { return await http(method, p, { ...opts, token: await token() }); } catch (e) {
    if (e.status !== 401) throw e;
    return http(method, p, { ...opts, token: await token(true) });
  }
}

/* ===== Anmelden / Registrieren / Abmelden ===== */
function friendly(e) {
  const m = String(e.message || '');
  if (/invalid login|invalid_credentials|invalid grant/i.test(m + ' ' + (e.code || ''))) return 'E-Mail oder Passwort falsch';
  if (/already registered|user_already_exists|already been registered/i.test(m + ' ' + (e.code || ''))) return 'Für diese E-Mail gibt es schon ein Konto – melde dich an';
  if (/not confirmed|email_not_confirmed/i.test(m + ' ' + (e.code || ''))) return 'Bitte bestätige zuerst deine E-Mail (Link im Postfach)';
  if (/rate limit|over_email_send_rate_limit|429/i.test(m + ' ' + (e.code || '') + ' ' + (e.status || ''))) return 'Zu viele Versuche – kurz warten';
  if (/valid email|email_address_invalid/i.test(m)) return 'Diese E-Mail-Adresse geht nicht';
  return m || 'Unbekannter Fehler';
}
async function signIn({ email, pw, name, register }) {
  email = norm(email); pw = String(pw || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Bitte eine gültige E-Mail eingeben' };
  if (pw.length < 8) return { ok: false, error: 'Das Passwort braucht mindestens 8 Zeichen' };
  if (!config()) return { ok: false, error: 'Der Konto-Server ist noch nicht eingerichtet' };
  /* PBKDF2 blockiert kurz: in einem Rutsch, danach ist alles im Speicher */
  const keys = deriveKeys(email, pw);
  let j;
  try {
    if (register) {
      j = await http('POST', '/auth/v1/signup', { body: { email, password: keys.authPw, data: { name: String(name || '').slice(0, 60) } } });
      if (!j || !j.access_token) {
        /* Bestätigung per E-Mail eingeschaltet: Schlüssel schon merken, Anmeldung nach dem Klick */
        return { ok: false, confirm: true, error: 'Fast geschafft! Wir haben dir eine E-Mail geschickt. Bestätige den Link und melde dich dann hier an.' };
      }
    } else {
      j = await http('POST', '/auth/v1/token?grant_type=password', { body: { email, password: keys.authPw } });
    }
  } catch (e) { return { ok: false, error: friendly(e) }; }
  const u = j.user || {};
  const meta = u.user_metadata || {};
  S.user = { id: u.id, email, name: String(meta.name || name || email.split('@')[0]).slice(0, 60) };
  S.cursor = ''; S.sent = {}; S.seen = {}; S.remoteTabs = {}; S.lastSync = 0;
  setSecret({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000, keys });
  save(true);
  lastErr = '';
  authed('POST', '/rest/v1/profiles', { body: { id: u.id, name: S.user.name, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' }).catch(() => {});
  send('account', publicState());
  await syncNow();
  return { ok: true };
}
function signOutLocal(reason) {
  S = { ...blank(), deviceId: S.deviceId, deviceName: S.deviceName };
  SEC = null; save(true);
  lastErr = reason || '';
  send('account', publicState());
}
let beforeOut = async () => {};
async function signOut() {
  const sec = secret();
  await beforeOut().catch(() => {});
  /* Eigene Tabs vom Konto nehmen, damit andere Geräte keine Leiche sehen */
  try {
    if (sec && sec.keys) await authed('POST', '/rest/v1/vault', { body: [{ app: APP, kind: 'tabs', id: recId(sec.keys, 'tabs', S.deviceId), data: seal(sec.keys, 'tabs', { t: Date.now(), del: true }), deleted: true }], prefer: 'resolution=merge-duplicates,return=minimal' });
    if (sec) await http('POST', '/auth/v1/logout', { token: sec.access }).catch(() => {});
  } catch {}
  signOutLocal('');
  return { ok: true };
}

/* ===== Sync ===== */
const keyOf = (kind, natural) => kind + ':' + natural;
/* Was die Oberfläche gerade hat → Datensätze {kind, natural, obj} */
function localRecords() {
  const out = [];
  for (const b of local.bm || []) out.push({ kind: 'bm', natural: b.url, obj: { url: b.url, title: b.title || '', t: b.t || 0 } });
  /* Gelöschte Lesezeichen: früher von der Oberfläche gemeldet, jetzt nicht mehr da */
  if (local.bm) {
    const now = new Set(local.bm.map(b => b.url));
    for (const url of Object.keys(S.seen)) if (!now.has(url)) out.push({ kind: 'bm', natural: url, obj: { url, t: Math.max(Date.now(), (S.sent[keyOf('bm', url)] || 0) + 1), del: true }, drop: true });
  }
  for (const h of (local.hist || []).slice(0, 500)) out.push({ kind: 'hist', natural: h.url, obj: { url: h.url, title: h.title || '', t: h.t || 0, n: h.n || 1 } });
  if (local.tabs) out.push({ kind: 'tabs', natural: S.deviceId, obj: { name: S.deviceName, platform: 'windows', t: local.tabs.t || Date.now(), tabs: local.tabs.list.slice(0, 60) } });
  if (local.set && local.set.t) out.push({ kind: 'set', natural: 'main', obj: { t: local.set.t, v: local.set.v } });
  return out;
}
async function push() {
  const sec = secret();
  if (!sec || !sec.keys || !S.user) return 0;
  const rows = [], marks = [];
  for (const r of localRecords()) {
    const k = keyOf(r.kind, r.natural);
    if ((S.sent[k] || 0) >= r.obj.t) { if (r.drop) delete S.seen[r.natural]; continue; }
    rows.push({ app: APP, kind: r.kind, id: recId(sec.keys, r.kind, r.natural), data: seal(sec.keys, r.kind, r.obj), deleted: !!r.obj.del });
    marks.push([k, r.obj.t, r]);
  }
  for (let i = 0; i < rows.length; i += 200) {
    await authed('POST', '/rest/v1/vault?on_conflict=user_id,app,kind,id', { body: rows.slice(i, i + 200), prefer: 'resolution=merge-duplicates,return=minimal' });
    for (const [k, t, r] of marks.slice(i, i + 200)) { S.sent[k] = t; if (r.drop) delete S.seen[r.natural]; }
  }
  save();
  return rows.length;
}
async function pull() {
  const sec = secret();
  if (!sec || !sec.keys || !S.user) return 0;
  let n = 0;
  const apply = { bm: [], hist: [], set: null };
  for (let guard = 0; guard < 50; guard++) {
    const q = '/rest/v1/vault?select=kind,id,data,srv&app=eq.' + APP + (S.cursor ? '&srv=gt.' + encodeURIComponent(S.cursor) : '') + '&order=srv.asc&limit=500';
    const rows = await authed('GET', q);
    if (!Array.isArray(rows) || !rows.length) break;
    for (const row of rows) {
      S.cursor = row.srv;
      if (!KINDS.includes(row.kind)) continue;
      let o;
      try { o = open(sec.keys, row.kind, row.data); } catch { continue; }   /* fremder Schlüssel oder kaputt: überspringen */
      if (row.kind === 'tabs') {
        const devId = Object.keys(S.remoteTabs).find(d => S.remoteTabs[d].rid === row.id) || row.id;
        if (row.id === recId(sec.keys, 'tabs', S.deviceId)) continue;
        if (o.del) delete S.remoteTabs[devId]; else S.remoteTabs[devId] = { ...o, rid: row.id };
        n++; continue;
      }
      const natural = row.kind === 'set' ? 'main' : o.url;
      if (!natural) continue;
      const k = keyOf(row.kind, natural);
      if ((S.sent[k] || 0) >= (o.t || 0)) continue;   /* eigenes Echo oder älter */
      S.sent[k] = o.t || 0;
      n++;
      if (row.kind === 'bm') { apply.bm.push(o); if (o.del) delete S.seen[o.url]; }
      else if (row.kind === 'hist') apply.hist.push(o);
      else if (row.kind === 'set') apply.set = o;
    }
    if (rows.length < 500) break;
  }
  save();
  if (apply.bm.length || apply.hist.length || apply.set) send('account-apply', apply);
  return n;
}
/* Rolle (dev/admin/tester) aus public.roles; setzen geht nur im SQL-Editor, die App liest nur */
async function loadRole() {
  try {
    const r = await authed('GET', '/rest/v1/roles?select=role&limit=1');
    const role = (Array.isArray(r) && r[0] && r[0].role) || '';
    if (role !== (S.user.role || '')) { S.user.role = role; save(); }
  } catch {}   /* Tabelle fehlt noch (altes Schema): einfach ohne Rolle */
}
/* Premium aus public.premium (schreibt nur der Stripe-Webhook); dev bekommt es immer */
async function loadPremium() {
  try {
    const r = await authed('GET', '/rest/v1/premium?select=until,status&limit=1');
    const until = Array.isArray(r) && r[0] ? Date.parse(r[0].until) || 0 : 0;
    if (until !== (S.user.premUntil || 0)) { S.user.premUntil = until; save(); }
  } catch {}
}
/* Test-Haken DW_PREMIUM nur in der Entwicklung, nie in der installierten App */
const TEST_PREMIUM = process.env.DW_PREMIUM === '1' && !(require('electron').app || {}).isPackaged;
const isPremium = () => TEST_PREMIUM || !!(S && S.user && (S.user.role === 'dev' || (S.user.premUntil || 0) > Date.now()));
async function syncNow() {
  if (busy) return busy;
  if (!S.user || !config()) return publicState();
  busy = (async () => {
    send('account', { ...publicState(), syncing: true });
    try {
      await pull();
      await push();
      await loadRole();
      await loadPremium();
      S.lastSync = Date.now(); lastErr = ''; dirty = false;
    } catch (e) {
      lastErr = e.auth ? lastErr : friendly(e);
    } finally {
      busy = null; save();
      send('account', publicState());
    }
    return publicState();
  })();
  return busy;
}
/* Oberfläche meldet ihren Stand; kurz entprellt hochladen */
function setLocal(kind, payload) {
  if (!KINDS.includes(kind)) return;
  if (kind === 'bm' && Array.isArray(payload)) {
    local.bm = payload.filter(b => b && typeof b.url === 'string').slice(0, 5000);
    for (const b of local.bm) S.seen[b.url] = 1;
  } else if (kind === 'hist' && Array.isArray(payload)) local.hist = payload.filter(h => h && typeof h.url === 'string');
  else if (kind === 'tabs' && payload && Array.isArray(payload.list)) local.tabs = { t: Date.now(), list: payload.list.filter(x => x && /^https?:/i.test(x.url)).map(x => ({ url: String(x.url).slice(0, 2000), title: String(x.title || '').slice(0, 200) })) };
  else if (kind === 'set' && payload && typeof payload === 'object') local.set = { t: Number(payload.t) || 0, v: payload.v || {} };
  else return;
  dirty = true;
  clearTimeout(pushT);
  pushT = setTimeout(() => { if (S.user) syncNow(); }, kind === 'hist' ? 8000 : 2500);
}

/* ===== Seiten-API (dulidan://app/api/account, nur eigene Seiten mit x-dw) ===== */
function publicState() {
  const c = config();
  return {
    configured: !!c,
    signedIn: !!S.user,
    user: S.user ? { email: S.user.email, name: S.user.name, role: S.user.role || '' } : null,
    premium: { on: isPremium(), until: S.user ? S.user.premUntil || 0 : 0, ...premiumConfig() },
    device: { id: S.deviceId, name: S.deviceName, platform: 'windows' },
    lastSync: S.lastSync, syncing: !!busy, error: lastErr,
    counts: { bm: (local.bm || []).length, hist: (local.hist || []).length },
    devices: Object.entries(S.remoteTabs).map(([id, d]) => ({ id, name: d.name, platform: d.platform, t: d.t, tabs: d.tabs || [] })).sort((a, b) => b.t - a.t),
    bookmarks: (local.bm || []).slice(0, 300).map(b => ({ url: b.url, title: b.title }))
  };
}
async function api(op, body = {}) {
  switch (op) {
    case 'state': return publicState();
    case 'login': return signIn({ ...body, register: false });
    case 'register': return signIn({ ...body, register: true });
    case 'logout': return signOut();
    case 'sync': return syncNow();
    /* Premium kaufen: Payment Link mit Konto-ID (der Webhook ordnet die Zahlung darüber zu) im Tab öffnen */
    case 'premium': {
      const c = premiumConfig();
      if (!S.user) return { error: 'Erst anmelden' };
      const url = body.portal ? c.portal : c.link && (c.link + (c.link.includes('?') ? '&' : '?') + 'client_reference_id=' + encodeURIComponent(S.user.id) + '&prefilled_email=' + encodeURIComponent(S.user.email));
      if (!url) return { error: 'Premium ist noch nicht eingerichtet' };
      send('open-tab', { url });
      return { ok: true };
    }
    case 'device': {
      const n = String(body.name || '').trim().slice(0, 40);
      if (n) { S.deviceName = n; save(); if (local.tabs) local.tabs.t = Date.now(); syncNow(); }
      return publicState();
    }
    case 'open': {
      const u = String(body.url || '');
      if (/^https?:\/\//i.test(u)) send('open-tab', { url: u });
      return { ok: true };
    }
    default: return { error: 'unbekannt' };
  }
}

function init({ userData, emit }) {
  FILE = path.join(userData, 'account.json');
  send = emit;
  load();
  /* Regelmäßig holen: alle 60 s, solange angemeldet */
  pullT = setInterval(() => { if (S.user) syncNow(); }, Number(process.env.DW_SYNC_EVERY) || 60000);
  setTimeout(() => { if (S.user) syncNow(); }, 3000);
}
function flush() { if (S && S.user && dirty) return syncNow(); }

/* Für andere Teile (Freunde): angemeldete REST-Aufrufe und ein Haken vor dem Abmelden */
const rest = (method, p, opts) => authed(method, p, opts);
const onBeforeSignOut = f => { beforeOut = f; };
/* Handy-Fernbedienung: eigener Schlüssel aus idKey (verlässt das Gerät nie, nur die eigenen Geräte können ihn bilden) */
function remoteKey() {
  const sec = S && S.user ? secret() : null;
  if (!sec || !sec.keys) return '';
  return crypto.createHmac('sha256', Buffer.from(sec.keys.idk, 'base64')).update('dulidan-remote:v1').digest('hex');
}

module.exports = { init, api, setLocal, syncNow, flush, rest, onBeforeSignOut, remoteKey, isPremium, state: publicState, _crypto: { deriveKeys, recId, seal, open } };
