/* Dulidan Web · together/room.js – „Zusammen surfen“: Raum über Supabase Realtime (Crossplay PC ↔ Handy)
   Klassisches Skript UND Node-Modul: läuft am PC im Main-Prozess (require) und am Handy in der Zusammen-Ebene (WebView).
   Aufbau: Codes & Adressen · Farben · Hub (Verbindung, Presence = wer ist wo, Broadcast = Zeiger/Video/Scroll/Reaktionen, Folgen)
   Protokoll: Phoenix-Kanäle von Supabase Realtime (vsn 1.0.0, JSON), öffentlicher Kanal „dw-together:<CODE>“.
   Gespeichert wird nichts: Nachrichten gehen nur live an die anderen im Raum. */
(function (G) {
  'use strict';

  /* ===== Codes & Adressen ===== */
  const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';    /* ohne I/L/O/0/1: am Handy vorgelesen eindeutig */
  function newCode() {
    const b = new Uint8Array(7);
    (G.crypto || require('node:crypto').webcrypto).getRandomValues(b);
    return [...b].map(x => ALPHA[x % ALPHA.length]).join('');
  }
  const normCode = s => { const c = String(s || '').toUpperCase().split('').filter(ch => ALPHA.includes(ch)).join(''); return c.length === 7 ? c : ''; };
  const fmtCode = c => (c ? c.slice(0, 4) + '-' + c.slice(4) : '');
  /* Gleiche Seite auf PC und Handy: www./m. weg, Pfad ohne Schluss-/, bei YouTube die Video-ID */
  function urlKey(u) {
    try {
      const x = new URL(u);
      if (!/^https?:$/.test(x.protocol)) return '';
      let k = x.host.replace(/^(www|m|mobile)\./, '') + x.pathname.replace(/\/+$/, '');
      if (/youtube\.com$/.test(x.host) && x.searchParams.get('v')) k += '?v=' + x.searchParams.get('v');
      if (x.host === 'youtu.be') k = 'youtube.com/watch?v=' + x.pathname.slice(1);
      return k.toLowerCase();
    } catch { return ''; }
  }

  /* ===== Farben: jedes Gerät eine feste Neonfarbe ===== */
  const COLORS = ['#ff7ae6', '#7af3ff', '#ffe27a', '#8cff7a', '#ff9d5c', '#b88cff', '#ff5c8a', '#5cffc8'];
  function colorOf(key) { let h = 7; for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; }

  const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);

  /* ===== Hub =====
     o = { url, key, me: {key, uid, name, role, platform}, WS (WebSocket-Klasse),
           inject(batch)  → Nachrichten an die Seite im aktiven Tab (Zeiger, Video …),
           navigate(url)  → aktiven Tab öffnen (Folgen),
           emit(state)    → Oberfläche neu zeichnen } */
  function createHub(o) {
    let ws = null, code = '', status = 'off', error = '', ref = 0, joinRef = '', tries = 0, leaving = false;
    let hbT = 0, rcT = 0, trT = 0, flT = 0, lastBeat = 0, follow = null;
    let tab = { url: '', title: '', priv: false };
    const members = new Map();     /* Presence-Schlüssel → letzte Meta */
    let outBox = [];               /* gesammelt an die Seite (alle 40 ms) */
    const me = o.me;
    me.color = me.color || colorOf(me.key);
    const now = () => Date.now();
    const topic = () => 'realtime:dw-together:' + code;

    function state() {
      const mine = urlKey(tab.url);
      return {
        status, error, code, codeFmt: fmtCode(code), follow, me: me.key,
        tab: { url: tab.priv ? '' : tab.url, title: tab.priv ? '' : tab.title, priv: tab.priv },
        members: [...members].map(([k, m]) => ({
          key: k, name: m.name || 'Gast', color: m.color || colorOf(k), role: m.role || '', platform: m.platform || '',
          url: m.url || '', title: m.title || '', me: k === me.key, same: !!mine && urlKey(m.url) === mine
        })).sort((a, b) => (b.me - a.me) || a.name.localeCompare(b.name))
      };
    }
    const emit = () => { try { o.emit(state()); } catch {} };
    function raw(t, event, payload, r) {
      if (!ws || ws.readyState !== 1) return false;
      ws.send(JSON.stringify({ topic: t, event, payload, ref: r || String(++ref), join_ref: joinRef }));
      return true;
    }
    function toPage(m) { outBox.push(m); if (!flT) flT = setTimeout(() => { flT = 0; const b = outBox; outBox = []; if (b.length) try { o.inject(b); } catch {} }, 40); }

    /* ---- Verbindung ---- */
    function connect() {
      clearTimeout(rcT);
      status = tries ? 'reconnect' : 'connecting'; emit();
      const base = String(o.url).replace(/\/$/, '').replace(/^http/, 'ws');
      try { ws = new o.WS(base + '/realtime/v1/websocket?apikey=' + encodeURIComponent(o.key) + '&vsn=1.0.0'); }
      catch { return retry(); }
      const sock = ws;
      sock.onopen = () => {
        if (sock !== ws) return;
        joinRef = String(++ref);
        raw(topic(), 'phx_join', { config: { broadcast: { self: false, ack: false }, presence: { key: me.key, enabled: true }, postgres_changes: [], private: false } }, joinRef);
        lastBeat = now();
        clearInterval(hbT);
        hbT = setInterval(() => {
          if (now() - lastBeat > 65000) { try { sock.close(); } catch {} return; }   /* Server antwortet nicht mehr */
          raw('phoenix', 'heartbeat', {});
        }, 25000);
      };
      sock.onmessage = e => { if (sock === ws) { let m; try { m = JSON.parse(e.data); } catch { return; } handle(m); } };
      sock.onerror = () => {};
      sock.onclose = () => { if (sock !== ws) return; clearInterval(hbT); ws = null; if (code && !leaving) retry(); };
    }
    function retry() {
      tries++;
      status = 'reconnect'; emit();
      rcT = setTimeout(connect, Math.min(15000, 800 * 2 ** Math.min(tries, 5)));
    }
    function handle(m) {
      if (m.topic === 'phoenix') { lastBeat = now(); return; }
      if (m.topic !== topic()) return;
      lastBeat = now();
      const p = m.payload || {};
      switch (m.event) {
        case 'phx_reply':
          if (m.ref === joinRef) {
            if (p.status === 'ok') { tries = 0; status = 'live'; error = ''; track(true); emit(); }
            else { error = (p.response && (p.response.reason || p.response.message)) || 'Raum nicht erreichbar'; status = 'error'; emit(); try { ws.close(); } catch {} }
          }
          return;
        case 'presence_state':
          for (const k of [...members.keys()]) if (k !== me.key && !(k in p)) gone(k);
          for (const [k, v] of Object.entries(p)) setMember(k, v);
          emit(); return;
        case 'presence_diff':
          for (const k of Object.keys(p.leaves || {})) if (!(p.joins && k in p.joins)) gone(k);
          for (const [k, v] of Object.entries(p.joins || {})) setMember(k, v);
          emit(); return;
        case 'broadcast': return incoming(p.event, p.payload || {});
        case 'phx_error': case 'phx_close': try { ws.close(); } catch {} return;
      }
    }
    function setMember(k, v) {
      const metas = (v && v.metas) || [];
      const meta = metas[metas.length - 1];
      if (!meta) return;
      const old = members.get(k);
      members.set(k, meta);
      /* Folgen: wohin die gefolgte Person geht, gehe ich mit */
      if (follow === k && meta.url && (!old || urlKey(old.url) !== urlKey(meta.url))) go(meta.url);
    }
    function gone(k) {
      if (!members.has(k)) return;
      members.delete(k);
      toPage({ k: 'gone', f: k });
      if (follow === k) follow = null;
    }
    function go(url) { if (/^https?:\/\//i.test(url) && urlKey(url) !== urlKey(tab.url)) try { o.navigate(url); } catch {} }

    /* ---- Wer bin ich, wo bin ich (Presence) ---- */
    function track(nowNow) {
      clearTimeout(trT);
      const send = () => raw(topic(), 'presence', { type: 'presence', event: 'track', payload: {
        uid: str(me.uid, 64), name: str(me.name, 40), role: str(me.role, 12), platform: str(me.platform, 12), color: me.color,
        url: tab.priv ? '' : str(tab.url, 2000), title: tab.priv ? '' : str(tab.title, 200), at: now()
      } });
      if (nowNow) send(); else trT = setTimeout(send, 250);
    }

    /* ---- Nachrichten der anderen → Seite ---- */
    function incoming(ev, p) {
      const f = str(p.f, 64);
      if (!f || f === me.key) return;
      const mem = members.get(f) || {};
      const n = str(mem.name || p.n || 'Gast', 40), c = mem.color || colorOf(f);
      const mine = urlKey(tab.url);
      /* Spiele (Wettrennen, Kino …): unabhängig von der Seite, klein gehalten */
      if (ev === 'game') { if (p.g && typeof p.g === 'object' && JSON.stringify(p.g).length < 8000) try { o.onGame && o.onGame({ f, n, c }, p.g); } catch {} return; }
      if (tab.priv) return;                                     /* privater Tab: nichts zeigen, nichts steuern */
      if (ev === 'react') return toPage({ k: 'react', f, n, c, e: str(p.e, 8), x: p.x == null ? null : clamp01(p.x), y: p.y == null ? null : clamp01(p.y), same: p.u === mine });
      if (!mine || p.u !== mine) { if (ev === 'cur') toPage({ k: 'gone', f }); return; }
      if (ev === 'cur') return toPage({ k: 'cur', f, n, c, x: clamp01(p.x), y: clamp01(p.y), tap: !!p.tap });
      if (ev === 'vid' && /^(play|pause|seek|sync)$/.test(p.a)) return toPage({ k: 'vid', f, n, c, a: p.a, t: Math.max(0, Number(p.t) || 0) });
      if (ev === 'scr' && follow === f) return toPage({ k: 'scr', f, y: clamp01(p.y) });
    }

    /* ---- öffentlich ---- */
    const hub = {
      state,
      create() { return hub.join(newCode()); },
      join(c) {
        const cc = normCode(c);
        if (!cc) { error = 'Der Code hat 7 Zeichen, z. B. ABCD-123'; status = 'error'; emit(); return false; }
        if (code) hub.leave(true);
        code = cc; leaving = false; tries = 0; error = ''; members.clear(); follow = null;
        connect();
        return cc;
      },
      leave(quiet) {
        if (!code) return;
        leaving = true;
        raw(topic(), 'phx_leave', {});
        clearInterval(hbT); clearTimeout(rcT); clearTimeout(trT);
        try { ws && ws.close(); } catch {}
        ws = null; code = ''; status = 'off'; error = ''; members.clear(); follow = null;
        toPage({ k: 'reset' });
        if (!quiet) emit();
      },
      /* Aktiver Tab hat gewechselt oder navigiert (priv = Inkognito: Adresse bleibt geheim) */
      setTab(t) {
        const n = { url: str(t && t.url, 2000), title: str(t && t.title, 200), priv: !!(t && t.priv) };
        if (n.url === tab.url && n.title === tab.title && n.priv === tab.priv) return;
        tab = n;
        if (status === 'live') track();
        emit();
      },
      /* Ereignisse aus der eigenen Seite (Zeiger, Scroll, Video) → an alle */
      fromTab(list) {
        if (status !== 'live' || tab.priv || !Array.isArray(list)) return;
        const u = urlKey(tab.url);
        if (!u) return;
        for (const m of list.slice(0, 40)) {
          if (!m || typeof m !== 'object') continue;
          if (m.k === 'cur') raw(topic(), 'broadcast', { type: 'broadcast', event: 'cur', payload: { f: me.key, u, x: clamp01(m.x), y: clamp01(m.y), tap: m.tap ? 1 : 0 } });
          else if (m.k === 'scr') raw(topic(), 'broadcast', { type: 'broadcast', event: 'scr', payload: { f: me.key, u, y: clamp01(m.y) } });
          else if (m.k === 'vid' && /^(play|pause|seek|sync)$/.test(m.a)) raw(topic(), 'broadcast', { type: 'broadcast', event: 'vid', payload: { f: me.key, u, a: m.a, t: Math.max(0, Number(m.t) || 0) } });
        }
      },
      react(e, x, y) {
        if (status !== 'live') return;
        const u = tab.priv ? '' : urlKey(tab.url);
        raw(topic(), 'broadcast', { type: 'broadcast', event: 'react', payload: { f: me.key, n: me.name, u, e: str(e, 8), x: x == null ? null : clamp01(x), y: y == null ? null : clamp01(y) } });
        if (!tab.priv) toPage({ k: 'react', f: me.key, n: me.name, c: me.color, e: str(e, 8), x, y, same: true, self: true });
      },
      setFollow(k) {
        follow = k && k !== me.key && members.has(k) ? k : null;
        if (follow) go(members.get(follow).url);
        emit();
      },
      game(g) {
        if (status !== 'live' || !g || typeof g !== 'object') return false;
        const s = JSON.stringify(g); if (s.length >= 8000) return false;
        return raw(topic(), 'broadcast', { type: 'broadcast', event: 'game', payload: { f: me.key, n: me.name, g } });
      },
      setMe(p) { Object.assign(me, p || {}); if (status === 'live') track(); emit(); },
      get inRoom() { return !!code; }
    };
    return hub;
  }

  const api = { createHub, newCode, normCode, fmtCode, urlKey, colorOf, COLORS };
  if (typeof module === 'object' && module.exports) module.exports = api; else G.DwRoom = api;
})(typeof window !== 'undefined' ? window : globalThis);
