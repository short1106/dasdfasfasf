/* Dulidan Studios · dulidan-konto.js – Dulidan-Konto für JEDE Dulidan-App (Works, Music, Web …)
   Ein ES-Modul ohne Abhängigkeiten. Läuft im Browser und in Node ab 18 (WebCrypto + fetch).
   Genau dasselbe Protokoll wie Dulidan Web (main/account.js, Account.kt) – sonst passt das Passwort nicht. Details: KONTO.md
   Aufbau: Normalisieren · Schlüssel · Verschlüsseln · Supabase-Client (Anmelden, Profil, Tresor)

   Benutzung:
     import { createKonto } from './dulidan-konto.js';
     const konto = createKonto({ url: 'https://xyz.supabase.co', key: 'sb_publishable_…', app: 'music' });
     const r = await konto.signIn('max@mail.de', 'passwort');          // oder konto.signUp(email, pw, 'Max')
     localStorage.setItem('konto', JSON.stringify(konto.export()));      // Sitzung + Schlüssel merken (App entscheidet, wo)
     await konto.put('playlist', 'lieblinge', { songs: [...] });         // verschlüsselt in den Tresor
     const alles = await konto.pull();                                   // [{kind, id, obj, deleted, srv}]  */

const ITER = 100000;
const te = new TextEncoder(), td = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

/* ===================== Normalisieren ===================== */
/* NFC: ein „ä“ ist auf jedem Gerät dasselbe Zeichen. E-Mail zusätzlich ohne Leerzeichen am Rand und klein. */
export const normEmail = e => String(e || '').normalize('NFC').trim().toLowerCase();
export const normPw = p => String(p || '').normalize('NFC');

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64 = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/* ===================== Schlüssel ===================== */
async function pbkdf2(pw, salt, bytes) {
  const k = await subtle().importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: ITER }, k, bytes * 8));
}
/* authPw geht als Passwort an Supabase (der Server sieht nie das echte Passwort),
   enc/idk bleiben auf dem Gerät und schließen den Tresor auf. Dauert je nach Gerät 0,1–1 s. */
export async function deriveKeys(email, pw) {
  const e = normEmail(email), p = normPw(pw);
  const authPw = hex(await pbkdf2(p, 'dulidan-auth:' + e, 32));
  const m = await pbkdf2(p, 'dulidan-sync:' + e, 64);
  return { authPw, enc: b64(m.subarray(0, 32)), idk: b64(m.subarray(32)) };
}

/* ===================== Verschlüsseln ===================== */
/* Zeilen-ID: HMAC statt Klartext, damit der Server keine Adressen/Namen sieht */
export async function recId(keys, kind, natural) {
  const k = await subtle().importKey('raw', unb64(keys.idk), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await subtle().sign('HMAC', k, te.encode(kind + ':' + natural))).slice(0, 32);
}
const aesKey = keys => subtle().importKey('raw', unb64(keys.enc), 'AES-GCM', false, ['encrypt', 'decrypt']);
/* base64(iv(12) | Geheimtext | tag(16)), Art als Zusatzdaten (aad) */
export async function seal(keys, kind, obj) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(kind) }, await aesKey(keys), te.encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64(out);
}
export async function open(keys, kind, data) {
  const b = unb64(data);
  if (b.length < 29) throw new Error('kaputt');
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: te.encode(kind) }, await aesKey(keys), b.subarray(12));
  return JSON.parse(td.decode(pt));
}

/* ===================== Supabase-Client ===================== */
export function createKonto({ url, key, app, state }) {
  if (!url || !key) throw new Error('url und key aus dem Supabase-Projekt fehlen');
  if (!/^[a-z0-9-]{1,32}$/.test(app || '')) throw new Error('app: fester Name der App, z. B. "music" (nur a–z, 0–9, -)');
  const base = String(url).replace(/\/$/, '');
  /* S = {access, refresh, exp, user:{id,email,name}, keys} – mit export() sichern, mit state wieder laden */
  let S = state || null;

  async function http(method, path, { body, token, prefer } = {}) {
    /* Neue Schlüssel (sb_publishable_…) sind kein JWT und gehören nur in apikey */
    const headers = { apikey: key, 'content-type': 'application/json' };
    const bearer = token || (key.startsWith('eyJ') ? key : '');
    if (bearer) headers.authorization = 'Bearer ' + bearer;
    if (prefer) headers.prefer = prefer;
    const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const txt = await r.text();
    let j = null; try { j = txt ? JSON.parse(txt) : null; } catch {}
    if (!r.ok) {
      const msg = (j && (j.msg || j.error_description || j.message || j.error)) || 'Fehler ' + r.status;
      throw Object.assign(new Error(friendly(String(msg))), { status: r.status, code: j && (j.error_code || j.code), raw: msg });
    }
    return j;
  }
  function friendly(m) {
    if (/invalid login credentials|invalid_credentials/i.test(m)) return 'E-Mail oder Passwort falsch';
    if (/already registered|user_already_exists/i.test(m)) return 'Für diese E-Mail gibt es schon ein Dulidan-Konto';
    if (/email not confirmed/i.test(m)) return 'Bitte erst den Link in der Bestätigungs-Mail antippen';
    if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche – kurz warten';
    return m;
  }
  function keep(j, keys) {
    const u = j.user || {};
    S = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000,
      user: { id: u.id, email: u.email, name: (u.user_metadata && u.user_metadata.name) || '' }, keys: keys || (S && S.keys) };
  }
  async function token() {
    if (!S || !S.refresh) throw Object.assign(new Error('Nicht angemeldet'), { auth: true });
    if (S.access && S.exp - Date.now() > 60000) return S.access;
    try { keep(await http('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: S.refresh } })); }
    catch (e) { if (e.status === 400 || e.status === 401) S = null; throw e; }
    return S.access;
  }
  const authed = async (method, path, o = {}) => http(method, path, { ...o, token: await token() });

  return {
    get user() { return S && S.user; },
    get signedIn() { return !!(S && S.refresh); },
    /* Alles, was die App sichern muss, um angemeldet zu bleiben (enthält Schlüssel: sicher ablegen!) */
    export: () => (S ? JSON.parse(JSON.stringify(S)) : null),

    /* Registrieren. Mit eingeschalteter E-Mail-Bestätigung kommt {confirm: true}: Nutzer tippt den Link, dann signIn. */
    async signUp(email, pw, name) {
      if (normPw(pw).length < 8) throw new Error('Das Passwort braucht mindestens 8 Zeichen');
      const keys = await deriveKeys(email, pw);
      const j = await http('POST', '/auth/v1/signup', { body: { email: normEmail(email), password: keys.authPw, data: { name: String(name || '').slice(0, 60) } } });
      if (!j || !j.access_token) return { confirm: true };
      keep(j, keys);
      return { user: S.user };
    },
    async signIn(email, pw) {
      const keys = await deriveKeys(email, pw);
      keep(await http('POST', '/auth/v1/token?grant_type=password', { body: { email: normEmail(email), password: keys.authPw } }), keys);
      return { user: S.user };
    },
    async signOut() {
      try { if (S && S.access) await http('POST', '/auth/v1/logout', { token: S.access }); } catch {}
      S = null;
    },

    /* Öffentliches Profil (Name, Farbe) – für alle Apps gleich */
    async profile() { return ((await authed('GET', '/rest/v1/profiles?select=name,color&id=eq.' + S.user.id)) || [])[0] || null; },
    async setProfile(p) {
      const row = { id: S.user.id, updated_at: new Date().toISOString() };
      if (p.name != null) row.name = String(p.name).slice(0, 60);
      if (p.color != null) row.color = String(p.color).slice(0, 16);
      await authed('POST', '/rest/v1/profiles', { body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
    },

    /* Tresor dieser App: Einträge nach Art (kind) und eigenem Schlüssel (natural, z. B. Adresse oder Name) */
    async put(kind, natural, obj, deleted = false) { return this.putMany([{ kind, natural, obj, deleted }]); },
    async putMany(items) {
      if (!items.length) return;
      const rows = await Promise.all(items.map(async it => ({ app, kind: it.kind, id: await recId(S.keys, it.kind, it.natural),
        data: await seal(S.keys, it.kind, it.obj), deleted: !!it.deleted })));
      for (let i = 0; i < rows.length; i += 200)
        await authed('POST', '/rest/v1/vault?on_conflict=user_id,app,kind,id', { body: rows.slice(i, i + 200), prefer: 'resolution=merge-duplicates,return=minimal' });
    },
    /* Alles seit since (srv-Zeit des letzten Abrufs; leer = alles). Nicht lesbare Zeilen werden übersprungen. */
    async pull(since = '') {
      const out = [];
      for (let cur = since; ;) {
        const rows = await authed('GET', '/rest/v1/vault?select=kind,id,data,deleted,srv&app=eq.' + app + (cur ? '&srv=gt.' + encodeURIComponent(cur) : '') + '&order=srv.asc&limit=500') || [];
        for (const r of rows) { try { out.push({ kind: r.kind, id: r.id, obj: await open(S.keys, r.kind, r.data), deleted: !!r.deleted, srv: r.srv }); } catch {} }
        if (rows.length < 500) break;
        cur = rows[rows.length - 1].srv;
      }
      return out;
    },
    /* ===== Freunde + Online-Status (für alle Apps gleich, siehe KONTO.md) ===== */
    /* {code, now, friends:[{id, name, color, role, status: pending|accepted, dir: in|out, apps:[{app, state, at}]}]}
       online = at jünger als 3 Minuten (gegen now rechnen) und state.off nicht gesetzt */
    friends: () => authed('POST', '/rest/v1/rpc/dulidan_freunde', { body: {} }),
    /* → {ok, status, name} oder {ok:false, error}. Code mit oder ohne Bindestrich */
    addFriend: code => authed('POST', '/rest/v1/rpc/dulidan_freund_anfragen', { body: { p_code: String(code) } }),
    acceptFriend: id => authed('POST', '/rest/v1/rpc/dulidan_freund_annehmen', { body: { p_id: id } }),
    removeFriend: id => authed('POST', '/rest/v1/rpc/dulidan_freund_entfernen', { body: { p_id: id } }),
    /* Herzschlag dieser App, etwa alle 60 s: {what:'hört', detail:'Titel – Künstler', room?} (max. 2000 Zeichen) */
    setStatus: state => authed('POST', '/rest/v1/status', { body: { app, state: state || {} }, prefer: 'resolution=merge-duplicates,return=minimal' }),
    /* Beim Beenden/Abmelden: sofort offline statt erst nach 3 Minuten */
    clearStatus: () => authed('POST', '/rest/v1/status', { body: { app, state: { off: true } }, prefer: 'resolution=merge-duplicates,return=minimal' }),
    /* Für eigene Tabellen der App (mit RLS, siehe schema.sql): fertiger Zugang mit Anmelde-Token */
    rest: (method, path, o) => authed(method, '/rest/v1/' + String(path).replace(/^\//, ''), o)
  };
}
