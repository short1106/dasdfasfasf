/* Dulidan Web · time.js – Zeitreise am Handy: die Seite im Tab wie ein Video zurückspulen
   Punkte: eigene Stände (pink, Foto/Text/Preis/Lesestelle) und Stände aus dem Internet Archive (cyan, öffnen im Tab).
   Spricht nur mit /api/time (in der App abgefangen, nur in dieser Ebene erreichbar).
   Aufbau: Hilfen · Start · Zeitstrahl · Punkt zeigen · Änderungen · Gesten */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const DAY = 86400000;
  const Q = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--top', (+Q.get('top') || 0) + 'px');
  document.documentElement.style.setProperty('--bot', (+Q.get('bot') || 0) + 'px');
  if (Q.get('anim') === 'aus') document.body.classList.add('lite');

  /* ===================== Hilfen ===================== */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    for (const c of kids) if (c != null && c !== false) e.append(c);
    return e;
  }
  const fill = (el, ...kids) => el.replaceChildren(...kids.filter(k => k != null && k !== false));
  const fmtDate = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric' });
  const fmtTime = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  function ago(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 90) return 'gerade eben';
    if (s < 3600) return `vor ${Math.round(s / 60)} Minuten`;
    if (s < 86400) return `vor ${Math.round(s / 3600)} Stunden`;
    const d = Math.round(s / 86400);
    if (d < 45) return d === 1 ? 'gestern' : `vor ${d} Tagen`;
    if (d < 600) return `vor ${Math.round(d / 30)} Monaten`;
    return `vor ${Math.round(d / 365)} Jahren`;
  }
  const money = (v, c) => (c === '$' ? '$' + v.toFixed(2) : v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €');
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  async function api(op, args) {
    const p = new URLSearchParams({ op, ...(args || {}) });
    try { const r = await fetch('/api/time?' + p, { headers: { 'x-dw': '1' }, cache: 'no-store' }); return r.ok ? r.json() : null; } catch { return null; }
  }
  const buzz = () => api('haptic');

  /* ===================== Start ===================== */
  const S = { info: null, own: [], wb: [], pts: [], i: 0, cache: new Map(), opened: Date.now() };
  const tt = $('tt'), img = $('img'), card = $('card'), panel = $('panel'), stage = $('stage');
  let closing = false;
  function close() {
    if (closing) return;
    closing = true; tt.classList.add('out');
    setTimeout(() => api('close'), document.body.classList.contains('lite') ? 0 : 240);
  }
  $('close').onclick = close;
  window.dwBack = close;          /* Zurück-Taste von der App */

  (async () => {
    const info = await api('info');
    if (!info || !info.url) { fill(panel, h('h3', {}, 'Zeitreise ging gerade nicht'), h('p', { class: 'sub' }, 'Öffne die Seite neu und versuch es nochmal.')); return; }
    S.info = info;
    $('host').textContent = host(info.url);
    img.src = '/api/time/now.jpg?r=' + Date.now();
    S.own = info.snaps.filter(s => s.t < (info.opened || S.opened) - 4000).map(s => ({ kind: 'own', t: s.t, snap: s }));
    build(); go(S.pts.length - 1, true);
    $('count').textContent = `${S.own.length} eigene Stände · Archiv lädt …`;
    const wb = await api('wayback');
    if (Array.isArray(wb)) {
      S.wb = wb.filter(w => !S.own.some(o => Math.abs(o.t - w.t) < DAY)).slice(-120).map(w => ({ kind: 'wb', t: w.t, ts: w.ts }));
      const cur = S.pts[S.i];
      build();
      go(cur.kind === 'now' ? S.pts.length - 1 : Math.max(0, S.pts.findIndex(p => p.kind === cur.kind && p.t === cur.t)), true);
    }
    $('count').textContent = `${S.own.length} eigene Stände · ` + (Array.isArray(wb) ? `${S.wb.length} im Internet Archive` : (wb && wb.error) || 'Archiv nicht erreichbar');
  })();

  /* ===================== Zeitstrahl ===================== */
  /* Gleiche Abstände wie Kapitel eines Videos, sonst kleben die Jahre am Rand */
  function build() {
    S.pts = [...S.wb, ...S.own, { kind: 'now', t: Date.now() }].sort((a, b) => a.t - b.t);
    const dots = $('dots'), n = S.pts.length;
    dots.replaceChildren();
    let lastYear = null, lastX = -99;
    S.pts.forEach((p, i) => {
      p.x = n === 1 ? 100 : (i / (n - 1)) * 100;
      const d = h('i', { class: 'dot ' + p.kind + (p.kind === 'own' && p.snap.price != null ? ' priced' : ''), style: `left:${p.x}%` });
      dots.append(d);
      const y = new Date(p.t).getFullYear();
      /* Jahreszahlen nicht übereinander drucken */
      if (y !== lastYear && p.kind !== 'now' && p.x - lastX > 13) { dots.append(h('span', { class: 'year', style: `left:${p.x}%` }, String(y))); lastYear = y; lastX = p.x; }
    });
  }
  const track = $('track');
  track.addEventListener('pointerdown', e => {
    const r = track.getBoundingClientRect();
    const at = ev => go(Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * (S.pts.length - 1)));
    tt.classList.add('scrub'); track.setPointerCapture(e.pointerId); at(e);
    const mv = ev => at(ev);
    const up = () => { tt.classList.remove('scrub'); track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up); };
    track.addEventListener('pointermove', mv); track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
  });
  /* Wischen über das Foto: ein Stand zurück/vor */
  let sx = null;
  stage.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) > 50) go(S.i + (dx > 0 ? -1 : 1));
  });

  /* ===================== Punkt zeigen ===================== */
  async function go(i, quiet) {
    if (!S.pts.length) return;
    i = Math.max(0, Math.min(S.pts.length - 1, i));
    const back = i < S.i, changed = i !== S.i;
    S.i = i;
    const p = S.pts[i];
    $('knob').style.left = p.x + '%'; $('fill').style.width = p.x + '%';
    document.querySelectorAll('.dot').forEach((d, j) => d.classList.toggle('on', j === i));
    const lab = $('label');
    lab.querySelector('b').textContent = p.kind === 'now' ? 'JETZT' : fmtDate(p.t) + (p.kind === 'own' ? ' · ' + fmtTime(p.t) : '');
    lab.querySelector('small').textContent = p.kind === 'now' ? 'live' : p.kind === 'wb' ? 'Internet Archive · ' + ago(p.t) : 'dein Besuch · ' + ago(p.t);
    lab.className = 'label ' + p.kind + (p.x < 18 ? ' left' : p.x > 82 ? ' right' : '');
    if (changed && !quiet) { buzz(); stage.classList.remove('warp', 'back'); void stage.offsetWidth; stage.classList.add('warp'); if (back) stage.classList.add('back'); }
    tt.dataset.kind = p.kind;
    $('stamp').textContent = p.kind === 'own' ? fmtDate(p.t).toUpperCase() + ' ' + fmtTime(p.t) : '';
    if (p.kind === 'now') { img.src = '/api/time/now.jpg'; card.hidden = true; panelNow(); return; }
    if (p.kind === 'wb') { img.src = '/api/time/now.jpg'; showWayback(p); panelWayback(p); return; }
    card.hidden = true;
    img.src = '/api/time/img?t=' + p.t;
    let d = S.cache.get(p.t);
    if (!d) { d = await api('snap', { t: p.t }); if (d && d.t) S.cache.set(p.t, d); }
    if (S.pts[S.i] !== p) return;
    if (!d || !d.t) { card.hidden = false; fill(card, h('b', {}, 'Dieser Stand ist weg')); return; }
    panelOwn(p, d);
  }

  function showWayback(p) {
    card.hidden = false;
    fill(card,
      h('div', { class: 'k mono' }, '📜 INTERNET ARCHIVE'),
      h('b', {}, fmtDate(p.t)),
      h('p', {}, `So sah ${host(S.info.url)} ${ago(p.t)} aus – gespeichert von der Wayback Machine.`),
      h('button', { class: 'btn', onclick: () => { buzz(); tt.classList.add('out'); api('open', { ts: p.ts }); } }, 'In diesem Tab öffnen'));
  }

  /* ===================== Änderungen, Preis ===================== */
  const lines = t => [...new Set(String(t || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 2 && l.length < 220))];
  function priceChart(sel) {
    const pts = S.own.filter(o => o.snap.price != null).map(o => ({ t: o.t, v: o.snap.price, c: o.snap.cur }));
    const np = S.info.now.price;
    if (np) pts.push({ t: Date.now(), v: np.v, c: np.c, now: true });
    if (pts.length < 2) return null;
    const W = 300, H = 70, lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)), rg = hi - lo || 1;
    const xy = (p, i) => [8 + (i / (pts.length - 1)) * (W - 16), 10 + (1 - (p.v - lo) / rg) * (H - 22)];
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart'); svg.setAttribute('preserveAspectRatio', 'none');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', pts.map((p, i) => (i ? 'L' : 'M') + xy(p, i).join(' ')).join(' '));
    svg.append(path);
    pts.forEach((p, i) => {
      const c = document.createElementNS(NS, 'circle'), [x, y] = xy(p, i), on = p.t === sel || (p.now && sel === 'now');
      c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', on ? 5 : 3);
      if (on) c.setAttribute('class', 'sel');
      svg.append(c);
    });
    return h('div', { class: 'sec' }, h('h4', {}, 'PREISVERLAUF'), svg,
      h('div', { class: 'range' }, h('span', {}, 'min ' + money(lo, pts[0].c)), h('span', {}, 'max ' + money(hi, pts[0].c))));
  }
  function panelNow() {
    const p = S.info.now.price;
    fill(panel,
      h('h3', {}, 'Jetzt'),
      h('p', { class: 'sub' }, S.own.length ? 'Wisch über das Foto oder zieh unten am Regler – deine früheren Besuche und das Internet Archive.' : 'Ab jetzt merkt sich Dulidan jeden Besuch. Ältere Stände kommen aus dem Internet Archive.'),
      p ? h('div', { class: 'price' }, h('small', {}, 'PREIS AUF DER SEITE'), h('b', {}, money(p.v, p.c))) : null,
      priceChart('now'),
      S.own.length ? h('button', { class: 'forget', onclick: async () => { await api('forget'); close(); } }, 'Gespeicherte Stände dieser Seite löschen') : null);
  }
  function panelWayback(p) {
    fill(panel, h('h3', {}, fmtDate(p.t)), h('p', { class: 'sub' }, 'Archiv-Stand – öffne ihn, um die Seite von damals zu sehen. Mit der Zeitreise kommst du von dort wieder ins Jetzt.'), priceChart(null));
  }
  function panelOwn(p, d) {
    const old = lines(d.text), now = lines(S.info.now.text);
    const oldSet = new Set(old), nowSet = new Set(now);
    const gone = old.filter(l => !nowSet.has(l)), added = now.filter(l => !oldSet.has(l));
    const op = p.snap.price, np = S.info.now.price;
    let priceBox = null;
    if (op != null && np) {
      const diff = np.v - op, pct = op ? Math.round(diff / op * 100) : 0;
      priceBox = h('div', { class: 'price ' + (diff < 0 ? 'down' : diff > 0 ? 'up' : 'same') },
        h('small', {}, 'PREIS DAMALS → JETZT'),
        h('b', {}, money(op, p.snap.cur), h('span', { class: 'arrow' }, ' → '), money(np.v, np.c)),
        h('em', {}, diff === 0 ? 'unverändert' : (diff > 0 ? '▲ ' : '▼ ') + money(Math.abs(diff), np.c) + ` (${pct > 0 ? '+' : ''}${pct} %)`));
    }
    const list = (cls, title, arr) => arr.length ? h('div', { class: 'sec' }, h('h4', {}, title + ' · ' + arr.length),
      h('ul', { class: 'diff ' + cls }, ...arr.slice(0, 12).map(l => h('li', {}, l.length > 140 ? l.slice(0, 140) + '…' : l)))) : null;
    const y = p.snap.y || 0;
    fill(panel,
      h('h3', {}, fmtDate(p.t) + ' · ' + fmtTime(p.t)),
      h('p', { class: 'sub' }, (p.snap.title || host(S.info.url)) + ' · ' + ago(p.t)),
      y > 300 ? h('button', { class: 'btn read', onclick: () => { buzz(); tt.classList.add('out'); api('scroll', { y }); } },
        `↧ Hier hattest du aufgehört (${Math.round(y / Math.max(1, p.snap.h || 1) * 100)} %)`) : null,
      priceBox, priceChart(p.t),
      !gone.length && !added.length ? h('p', { class: 'same' }, '✓ Text seitdem unverändert') : null,
      list('gone', 'DAMALS DA, JETZT WEG', gone),
      list('added', 'NEU SEITDEM', added));
  }
})();
