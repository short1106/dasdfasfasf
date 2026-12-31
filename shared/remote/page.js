/* Dulidan Web · remote/page.js – Handy-Fernbedienung (läuft in einer eigenen Ebene der Android-App)
   Aufbau: Brücke DwR (me/config/key/haptic/close/openAccount) · Leitung (link.js) · Ansichten: Anmelden → PC suchen → Fernbedienung
   Touchpad: ein Finger = Zeiger, Tippen = Klick, lange drücken = Rechtsklick, zwei Finger = Scrollen.
   Alles nur createElement/textContent – Tab-Titel vom PC sind fremder Text. */
(function () {
  'use strict';
  const B = window.DwR || null;
  const $ = s => document.querySelector(s);
  const qs = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--top', (+qs.get('top') || 0) + 'px');
  document.documentElement.style.setProperty('--bot', (+qs.get('bot') || 0) + 'px');
  if (qs.get('anim') === 'aus') document.body.classList.add('lite');
  const call = (f, ...a) => { try { return B && B[f] ? B[f](...a) : ''; } catch { return ''; } };
  const J = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
  const haptic = () => call('haptic');
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v != null) e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }

  let link = null, pcs = [], pc = null, st = { tabs: [], media: null }, view = '';
  const body = $('#body');
  $('#close').addEventListener('click', () => call('close'));

  function status(s) {
    const el = $('#st');
    el.className = 'status mono' + (s === 'live' && pc ? ' live' : '');
    el.lastChild.textContent = s === 'live' ? (pc ? 'VERBUNDEN' : 'SUCHE PC') : s === 'off' ? 'AUS' : 'VERBINDE';
    document.body.dataset.status = s;
  }

  /* ===== Ansichten ===== */
  function showLogin() {
    view = 'login';
    body.replaceChildren(
      h('div', { class: 'radar' }, h('b', {}, '📱')),
      h('p', { class: 'txt' }, 'Steuere Dulidan Web am PC mit deinem Handy: Maus, Tippen, Tabs, Musik.'),
      h('p', { class: 'txt dim' }, 'Melde dich dafür hier und am PC mit demselben Dulidan-Konto an. Nur deine eigenen Geräte finden sich, alles ist verschlüsselt.'),
      h('button', { class: 'btn', onclick: () => call('openAccount') }, 'Mit Dulidan-Konto anmelden'));
  }
  function showSearch() {
    view = 'search';
    const kids = [h('div', { class: 'radar' }, h('i'), h('i'), h('i'), h('b', {}, '⌁'))];
    if (pcs.length > 1) {
      kids.push(h('p', { class: 'txt' }, 'Welchen PC willst du steuern?'));
      kids.push(h('div', { class: 'pcs' }, pcs.map(p => h('button', { class: 'pc', onclick: () => pick(p) }, '🖥 ', p.name, h('em', {}, 'ONLINE')))));
    } else {
      kids.push(h('p', { class: 'txt' }, 'Suche deinen PC …'));
      kids.push(h('p', { class: 'txt dim' }, 'Öffne Dulidan Web am PC und melde dich dort mit demselben Konto an. Die Fernbedienung muss in den PC-Einstellungen an sein (Standard).'));
    }
    body.replaceChildren(...kids);
  }
  function pick(p) { pc = p; haptic(); link.send(pc.key, { c: 'hello' }); showRemote(); status('live'); }
  const send = (m) => { if (link && pc) link.send(pc.key, m); };

  function showRemote() {
    view = 'remote';
    const now = h('div', { class: 'now' },
      h('div', { class: 't', id: 'nowT' }, pc.name),
      h('div', { class: 'h', id: 'nowH' }, ''),
      h('div', { class: 'bar' }, h('i', { id: 'nowBar' })),
      h('div', { class: 'row' },
        h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'media', a: 'prev' }); } }, '⏮'),
        h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'media', a: 'seek', v: -10 }); } }, '−10'),
        h('button', { class: 'k big', id: 'play', onclick: () => { haptic(); send({ c: 'media', a: 'toggle' }); } }, '⏯'),
        h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'media', a: 'seek', v: 10 }); } }, '+10'),
        h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'media', a: 'next' }); } }, '⏭'),
        h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'media', a: 'full' }); } }, '⛶')),
      h('input', { class: 'vol', id: 'vol', type: 'range', min: '0', max: '100', value: '100', oninput: e => send({ c: 'media', a: 'vol', v: e.target.value / 100 }) }));
    const q = h('input', { id: 'q', placeholder: 'Suchen oder Adresse am PC öffnen', enterkeyhint: 'go', autocomplete: 'off', autocapitalize: 'off' });
    const goF = h('form', { class: 'go', onsubmit: e => { e.preventDefault(); if (q.value.trim()) { haptic(); send({ c: 'go', q: q.value.trim() }); q.value = ''; q.blur(); } } }, q, h('button', { class: 'k big' }, 'LOS'));
    /* Tippen: was ins Feld kommt, geht sofort als Zeichen an den PC (Feld bleibt leer) */
    const kb = h('input', { id: 'kb', placeholder: '⌨ Am PC tippen …', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'send' });
    kb.addEventListener('input', () => { const s = kb.value; kb.value = ''; if (s) send({ c: 'type', s }); });
    kb.addEventListener('keydown', e => {
      const k = { Enter: 'enter', Backspace: 'back', Tab: 'tab' }[e.key];
      if (k) { e.preventDefault(); send({ c: 'key', k }); }
    });
    const kbF = h('div', { class: 'go' }, kb, h('button', { class: 'k', onclick: () => send({ c: 'key', k: 'back' }) }, '⌫'), h('button', { class: 'k', onclick: () => send({ c: 'key', k: 'enter' }) }, '⏎'));
    const nav = h('div', { class: 'row' },
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'back' }); } }, '←'),
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'fwd' }); } }, '→'),
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'reload' }); } }, '⟳'),
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'home' }); } }, '⌂'),
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'key', k: 'esc' }); } }, 'Esc'),
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'orbit' }); } }, '◎'),
      h('button', { class: 'k', onclick: () => { haptic(); send({ c: 'disco' }); } }, '♫'));
    const pad = h('div', { class: 'pad', id: 'pad' }, h('span', {}, 'TOUCHPAD · TIPPEN = KLICK · LANG = RECHTS · 2 FINGER = SCROLLEN'));
    touchpad(pad);
    body.replaceChildren(now, h('div', { class: 'tabs', id: 'tabs' }), goF, nav, pad, kbF);
    paint();
  }

  /* ===== Touchpad ===== */
  function touchpad(pad) {
    let last = null, start = 0, moved = 0, two = false, lp = 0, acc = { dx: 0, dy: 0, sx: 0, sy: 0 }, flT = 0, sx0 = 0, sy0 = 0;
    const flush = () => {
      flT = 0;
      if (acc.dx || acc.dy) send({ c: 'move', dx: Math.round(acc.dx), dy: Math.round(acc.dy) });
      if (acc.sx || acc.sy) send({ c: 'scroll', dx: Math.round(acc.sx), dy: Math.round(acc.sy) });
      acc = { dx: 0, dy: 0, sx: 0, sy: 0 };
    };
    const later = () => { if (!flT) flT = setTimeout(flush, 50); };   /* höchstens 20 Nachrichten pro Sekunde */
    const ring = (x, y) => { const r = pad.getBoundingClientRect(); const t = h('i', { class: 'tp' }); t.style.left = (x - r.left) + 'px'; t.style.top = (y - r.top) + 'px'; pad.append(t); setTimeout(() => t.remove(), 500); };
    pad.addEventListener('touchstart', e => {
      e.preventDefault();
      two = e.touches.length >= 2;
      const t = e.touches[0];
      last = { x: t.clientX, y: t.clientY }; sx0 = t.clientX; sy0 = t.clientY;
      if (e.touches.length === 1) {
        start = Date.now(); moved = 0;
        clearTimeout(lp);
        lp = setTimeout(() => { if (moved < 8 && !two) { haptic(); ring(sx0, sy0); send({ c: 'click', b: 'right' }); start = 0; } }, 550);
      }
    }, { passive: false });
    pad.addEventListener('touchmove', e => {
      e.preventDefault();
      const t = e.touches[0];
      if (!last) return;
      const dx = t.clientX - last.x, dy = t.clientY - last.y;
      last = { x: t.clientX, y: t.clientY };
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 8) clearTimeout(lp);
      /* Beschleunigung: schnelle Wischer kommen weiter */
      const sp = Math.hypot(dx, dy), gain = 1.6 + Math.min(2.4, sp / 12);
      if (two || e.touches.length >= 2) { acc.sx += dx * 3; acc.sy += dy * 3; }
      else { acc.dx += dx * gain; acc.dy += dy * gain; }
      later();
    }, { passive: false });
    pad.addEventListener('touchend', e => {
      e.preventDefault();
      clearTimeout(lp);
      if (e.touches.length) return;
      if (start && !two && moved < 8 && Date.now() - start < 350) { haptic(); ring(sx0, sy0); flush(); send({ c: 'click', b: 'left' }); }
      last = null; two = false; start = 0;
    }, { passive: false });
  }

  /* ===== Zustand vom PC ===== */
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function paint() {
    if (view !== 'remote') return;
    const act = (st.tabs || []).find(t => t.active);
    $('#nowT').textContent = act ? act.title : pc.name;
    const m = st.media;
    $('#nowH').textContent = (act && act.host ? act.host + ' · ' : '') + (m ? (m.paused ? '❚❚ ' : '▶ ') + fmt(m.t) + (m.d ? ' / ' + fmt(m.d) : '') : 'kein Video oder Song') + ' · ' + pc.name;
    $('#nowBar').style.width = m && m.d ? Math.min(100, m.t / m.d * 100) + '%' : '0';
    $('#play').textContent = m && !m.paused ? '❚❚' : '▶';
    if (m && document.activeElement !== $('#vol')) $('#vol').value = Math.round((m.vol || 0) * 100);
    const tabs = $('#tabs');
    tabs.replaceChildren(...(st.tabs || []).map(t => h('div', { class: 'chip' + (t.active ? ' on' : '') + (t.inco ? ' inco' : ''), onclick: () => { haptic(); send({ c: 'tab', id: t.id }); } },
      h('span', {}, t.title || 'Tab'), h('i', { onclick: e => { e.stopPropagation(); haptic(); send({ c: 'close', id: t.id }); } }, '✕'))),
      h('div', { class: 'chip add', onclick: () => { haptic(); send({ c: 'new' }); } }, '+'));
    const on = tabs.querySelector('.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
    document.body.dataset.tabs = (st.tabs || []).length;
  }

  /* ===== Start ===== */
  async function start() {
    const me = J(call('me')), cfg = J(call('config')), rk = call('key');
    if (!me.signedIn || !rk) { status('off'); return showLogin(); }
    if (!cfg.url || !window.DwLink) { status('off'); body.replaceChildren(h('p', { class: 'txt' }, 'Kein Server eingerichtet.')); return; }
    showSearch();
    link = DwLink.createLink({
      url: cfg.url, key: cfg.key, WS: WebSocket, rk,
      me: { key: me.key, name: me.device || 'Handy', role: 'phone', platform: 'android' },
      onStatus: status,
      onPeers: list => {
        pcs = list.filter(p => p.role === 'pc');
        if (pc && !pcs.find(p => p.key === pc.key)) { pc = null; call('toast', 'PC ist offline'); }
        if (!pc && pcs.length === 1) return pick(pcs[0]);
        if (!pc) showSearch();
        status(link.status);
      },
      onMsg: (from, m) => { if (pc && from.key === pc.key && m.c === 'state' && m.s) { st = m.s; paint(); } }
    });
    await link.start();
  }
  window.dwShow = () => { if (!link) start(); else if (pc) send({ c: 'hello' }); };
  window.dwBack = () => { const f = document.activeElement; if (f && f.tagName === 'INPUT') { f.blur(); return 1; } call('close'); return 1; };
  window.dwStop = () => { if (link) link.stop(); link = null; pc = null; };
  start();
})();
