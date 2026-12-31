/* Dulidan Web · remote/link.js – Handy-Fernbedienung: verschlüsselte Leitung PC ↔ Handy über Supabase Realtime
   Klassisches Skript UND Node-Modul: am PC im Main-Prozess (require), am Handy in der Fernbedienungs-Ebene (WebView).
   Aufbau: Schlüssel · Hub (Verbindung, Presence = welche Geräte sind da, Broadcast = verschlüsselte Befehle)
   Sicherheit: Kanal und Schlüssel kommen aus dem Dulidan-Konto (rk = HMAC(idKey, "dulidan-remote:v1"), nur auf den eigenen Geräten).
   Kanalname = hex(HMAC(rk,"chan"))[0..32], Nachrichten = AES-256-GCM(HMAC(rk,"enc")) mit Zeitstempel + Zähler gegen Wiederholung.
   Wer das Konto-Passwort nicht kennt, findet den Kanal nicht und kann nichts lesen oder schicken. */
(function (G) {
  'use strict';
  const subtle = () => (G.crypto || require('node:crypto').webcrypto).subtle;
  const rnd = n => (G.crypto || require('node:crypto').webcrypto).getRandomValues(new Uint8Array(n));
  const te = new TextEncoder(), td = new TextDecoder();
  const hexTo = h => new Uint8Array((String(h).match(/../g) || []).map(x => parseInt(x, 16)));
  const toHex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const b64 = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return (G.btoa ? G.btoa(s) : Buffer.from(s, 'binary').toString('base64')); };
  const unb64 = s => { const r = G.atob ? G.atob(s) : Buffer.from(s, 'base64').toString('binary'); const o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; };

  async function hmac(keyBytes, text) {
    const k = await subtle().importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await subtle().sign('HMAC', k, te.encode(text)));
  }
  /* rk (hex, 32 Byte) → Kanal + AES-Schlüssel */
  async function derive(rkHex) {
    const rk = hexTo(rkHex);
    if (rk.length !== 32) throw new Error('Schlüssel fehlt');
    const chan = toHex(await hmac(rk, 'chan')).slice(0, 32);
    const aes = await subtle().importKey('raw', await hmac(rk, 'enc'), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    return { chan, aes };
  }
  async function seal(K, obj) {
    const iv = rnd(12);
    const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('remote') }, K.aes, te.encode(JSON.stringify(obj)));
    const out = new Uint8Array(12 + ct.byteLength); out.set(iv); out.set(new Uint8Array(ct), 12);
    return b64(out);
  }
  async function open(K, s) {
    const b = unb64(String(s || ''));
    if (b.length < 29) throw new Error('kurz');
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: te.encode('remote') }, K.aes, b.subarray(12));
    return JSON.parse(td.decode(pt));
  }

  /* ===== Hub =====
     o = { url, key, WS, rk (hex), me: {key, name, role:'pc'|'phone', platform},
           onMsg(from {key,name,role}, msg), onPeers(list), onStatus(status) } */
  function createLink(o) {
    let K = null, ws = null, ref = 0, joinRef = '', tries = 0, stopped = true, hbT = 0, rcT = 0, lastBeat = 0, status = 'off', n = 0;
    const peers = new Map();          /* Presence-Schlüssel → {name, role, platform} (entschlüsselt) */
    const lastN = new Map();          /* Absender → letzter Zähler (gegen Wiederholung) */
    const now = () => Date.now();
    const topic = () => 'realtime:dw-remote:' + K.chan;
    const setStatus = s => { if (s !== status) { status = s; try { o.onStatus && o.onStatus(s); } catch {} } };
    const list = () => [...peers].map(([k, p]) => ({ key: k, name: p.name || 'Gerät', role: p.role || '', platform: p.platform || '' }));
    const emitPeers = () => { try { o.onPeers && o.onPeers(list()); } catch {} };
    function raw(event, payload, r, t) {
      if (!ws || ws.readyState !== 1) return false;
      ws.send(JSON.stringify({ topic: t || topic(), event, payload, ref: r || String(++ref), join_ref: joinRef }));
      return true;
    }
    function connect() {
      clearTimeout(rcT);
      if (stopped) return;
      setStatus(tries ? 'reconnect' : 'connecting');
      const base = String(o.url).replace(/\/$/, '').replace(/^http/, 'ws');
      try { ws = new o.WS(base + '/realtime/v1/websocket?apikey=' + encodeURIComponent(o.key) + '&vsn=1.0.0'); } catch { return retry(); }
      const sock = ws;
      sock.onopen = () => {
        if (sock !== ws) return;
        joinRef = String(++ref);
        raw('phx_join', { config: { broadcast: { self: false, ack: false }, presence: { key: o.me.key, enabled: true }, postgres_changes: [], private: false } }, joinRef);
        lastBeat = now();
        clearInterval(hbT);
        hbT = setInterval(() => { if (now() - lastBeat > 65000) { try { sock.close(); } catch {} return; } raw('heartbeat', {}, null, 'phoenix'); }, 25000);
      };
      sock.onmessage = e => { if (sock === ws) { let m; try { m = JSON.parse(e.data); } catch { return; } handle(m); } };
      sock.onerror = () => {};
      sock.onclose = () => { if (sock !== ws) return; clearInterval(hbT); ws = null; peers.clear(); emitPeers(); if (!stopped) retry(); };
    }
    function retry() { tries++; setStatus('reconnect'); rcT = setTimeout(connect, Math.min(15000, 800 * 2 ** Math.min(tries, 5))); }
    async function track() {
      raw('presence', { type: 'presence', event: 'track', payload: { x: await seal(K, { name: String(o.me.name || '').slice(0, 40), role: o.me.role, platform: o.me.platform || '' }) } });
    }
    async function setPeer(k, v) {
      if (k === o.me.key) return;
      const metas = (v && v.metas) || [], meta = metas[metas.length - 1];
      if (!meta) return;
      try { peers.set(k, await open(K, meta.x)); } catch { /* fremder Schlüssel: ignorieren */ }
    }
    async function handle(m) {
      if (m.topic === 'phoenix') { lastBeat = now(); return; }
      if (!K || m.topic !== topic()) return;
      lastBeat = now();
      const p = m.payload || {};
      if (m.event === 'phx_reply' && m.ref === joinRef) {
        if (p.status === 'ok') { tries = 0; setStatus('live'); track(); }
        else { setStatus('error'); try { ws.close(); } catch {} }
      } else if (m.event === 'presence_state') {
        for (const k of [...peers.keys()]) if (!(k in p)) peers.delete(k);
        for (const [k, v] of Object.entries(p)) await setPeer(k, v);
        emitPeers();
      } else if (m.event === 'presence_diff') {
        for (const k of Object.keys(p.leaves || {})) if (!(p.joins && k in p.joins)) peers.delete(k);
        for (const [k, v] of Object.entries(p.joins || {})) await setPeer(k, v);
        emitPeers();
      } else if (m.event === 'broadcast' && p.event === 'm') {
        const q = p.payload || {};
        const f = String(q.f || '');
        if (!f || f === o.me.key || (q.to && q.to !== o.me.key)) return;
        let msg; try { msg = await open(K, q.x); } catch { return; }
        /* Wiederholungs-Sperre: zu alt oder Zähler nicht neuer → weg */
        if (!msg || Math.abs(now() - Number(msg.t)) > 60000) return;
        const ln = lastN.get(f + ':' + msg.s) || 0;
        if (!(Number(msg.n) > ln)) return;
        lastN.set(f + ':' + msg.s, Number(msg.n));
        const from = { key: f, ...(peers.get(f) || { name: 'Gerät', role: '' }) };
        try { o.onMsg && o.onMsg(from, msg.m || {}); } catch {}
      } else if (m.event === 'phx_error' || m.event === 'phx_close') { try { ws.close(); } catch {} }
    }
    const sess = toHex(rnd(4));   /* je Start neu: Zähler beginnt wieder bei 1 */
    return {
      async start() {
        if (!stopped) return;
        K = await derive(o.rk);
        stopped = false; tries = 0; connect();
      },
      stop() {
        stopped = true;
        clearInterval(hbT); clearTimeout(rcT);
        if (ws) { try { raw('phx_leave', {}); ws.close(); } catch {} }
        ws = null; peers.clear(); setStatus('off'); emitPeers();
      },
      async send(to, m) {
        if (status !== 'live' || !K) return false;
        const x = await seal(K, { t: now(), n: ++n, s: sess, m });
        return raw('broadcast', { type: 'broadcast', event: 'm', payload: { f: o.me.key, to: to || '', x } });
      },
      async setMe(p) { Object.assign(o.me, p || {}); if (status === 'live') track(); },
      peers: list,
      get status() { return status; }
    };
  }

  const api = { createLink, derive, seal, open };
  if (typeof module === 'object' && module.exports) module.exports = api; else G.DwLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
