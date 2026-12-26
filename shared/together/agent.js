/* Dulidan Web · together/agent.js – „Zusammen surfen“ in der Webseite: Zeiger der anderen, Video im Gleichtakt, Scroll, Reaktionen
   PC: per executeJavaScriptInIsolatedWorld (Welt 1341, die Seite sieht nichts davon). Handy: per evaluateJavascript.
   Aufbau: Hilfen · Ebene (geschlossener Shadow-DOM) · Zeiger · Video · Reaktionen · Eigene Ereignisse · API window.__dwT
   Nur createElement/textContent (YouTube & Co. erzwingen Trusted Types). Ereignisse holt die App per __dwT.drain() ab. */
(function () {
  'use strict';
  if (window.__dwT) return;

  /* ===== Hilfen ===== */
  const Q = [];
  let on = false, host = null, root = null, sup = 0, supS = 0, lastMove = 0, lastScroll = 0, syncT = 0, scrollT = 0;
  const now = () => Date.now();
  const urlKey = u => {
    try {
      const x = new URL(u);
      let k = x.host.replace(/^(www|m|mobile)\./, '') + x.pathname.replace(/\/+$/, '');
      if (/youtube\.com$/.test(x.host) && x.searchParams.get('v')) k += '?v=' + x.searchParams.get('v');
      if (x.host === 'youtu.be') k = 'youtube.com/watch?v=' + x.pathname.slice(1);
      return k.toLowerCase();
    } catch { return ''; }
  };
  const docH = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0, innerHeight);
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  const fmtT = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  /* ===== Ebene über der Seite ===== */
  const CSS = `
    :host{all:initial}
    .lay{position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden;font:600 12px/1.2 system-ui,'Segoe UI',Roboto,sans-serif}
    .cur{position:absolute;left:0;top:0;transition:transform .12s linear,opacity .5s;will-change:transform}
    .cur svg{width:22px;height:22px;filter:drop-shadow(0 0 6px var(--c)) drop-shadow(0 2px 3px rgba(0,0,0,.5))}
    .cur b{position:absolute;left:16px;top:18px;white-space:nowrap;padding:3px 8px;border-radius:9px;color:#07060b;background:var(--c);box-shadow:0 0 14px var(--c);font-weight:700}
    .cur.idle{opacity:.0}
    .tap{position:absolute;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid var(--c);box-shadow:0 0 16px var(--c);animation:tap .7s ease-out forwards}
    @keyframes tap{to{transform:scale(4.5);opacity:0}}
    .pill{position:absolute;left:50%;top:18px;transform:translate(-50%,-30px);opacity:0;padding:9px 16px;border-radius:999px;background:rgba(7,6,11,.82);color:#efeaf7;
      border:1px solid var(--c);box-shadow:0 0 22px var(--c);transition:transform .45s cubic-bezier(.2,1.6,.4,1),opacity .3s;display:flex;gap:8px;align-items:center;font-size:13px}
    .pill.on{transform:translate(-50%,0);opacity:1}
    .pill i{width:9px;height:9px;border-radius:50%;background:var(--c);box-shadow:0 0 10px var(--c)}
    .rx{position:absolute;font-size:46px;line-height:1;animation:rx 2.1s cubic-bezier(.2,.8,.3,1) forwards;filter:drop-shadow(0 0 14px var(--c))}
    .rx small{display:block;margin-top:2px;font:700 11px/1 system-ui,sans-serif;color:#07060b;background:var(--c);padding:3px 7px;border-radius:8px;text-align:center}
    @keyframes rx{0%{transform:translate(-50%,0) scale(.2) rotate(-20deg);opacity:0}15%{transform:translate(-50%,-30px) scale(1.25) rotate(6deg);opacity:1}
      70%{opacity:1}100%{transform:translate(calc(-50% + var(--dx)),-260px) scale(.9) rotate(0);opacity:0}}`;
  function ensure() {
    if (host && host.isConnected) return;
    host = document.createElement('dulidan-together');
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646';
    root = host.attachShadow({ mode: 'closed' });
    const st = document.createElement('style'); st.textContent = CSS;
    root.append(st, el('div', '', null));
    root.lastChild.className = 'lay';
    (document.documentElement || document).appendChild(host);
    cursors.clear();
  }
  const layer = () => { ensure(); return root.lastChild; };

  /* ===== Zeiger der anderen ===== */
  const cursors = new Map();  /* f → {el, x, y, t} */
  function arrow(c) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 24 24');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M3 2l7.5 19 2.6-7.4L21 11z'); p.setAttribute('fill', c); p.setAttribute('stroke', '#07060b'); p.setAttribute('stroke-width', '1.4'); p.setAttribute('stroke-linejoin', 'round');
    s.appendChild(p); return s;
  }
  function place(cu) {
    const x = cu.x * innerWidth, y = cu.y * docH() - scrollY;
    cu.el.style.transform = `translate(${x}px,${y}px)`;
  }
  function cursor(m) {
    let cu = cursors.get(m.f);
    if (!cu) {
      const e = el('div', '--c:' + m.c);
      e.className = 'cur';
      e.append(arrow(m.c), el('b', '', m.n));
      layer().appendChild(e);
      cu = { el: e, x: m.x, y: m.y, t: 0 };
      cursors.set(m.f, cu);
    }
    cu.x = m.x; cu.y = m.y; cu.t = now();
    host.dataset.cur = cursors.size;   /* nur Zähler (für Tests), keine Namen oder Positionen */
    cu.el.classList.remove('idle');
    place(cu);
    if (m.tap) {
      const r = el('div', `--c:${m.c};left:${m.x * innerWidth}px;top:${m.y * docH() - scrollY}px`);
      r.className = 'tap'; layer().appendChild(r); setTimeout(() => r.remove(), 800);
    }
  }
  const dropCursor = f => { const cu = cursors.get(f); if (cu) { cu.el.remove(); cursors.delete(f); if (host) host.dataset.cur = cursors.size; } };

  /* ===== Hinweis-Pille (wer hat was gemacht) ===== */
  let pillT = 0;
  function pill(c, text) {
    const L = layer();
    let p = L.querySelector('.pill');
    if (!p) { p = el('div'); p.className = 'pill'; L.appendChild(p); }
    p.style.setProperty('--c', c);
    p.replaceChildren(el('i'), el('span', '', text));
    requestAnimationFrame(() => p.classList.add('on'));
    clearTimeout(pillT); pillT = setTimeout(() => p.classList.remove('on'), 2200);
  }

  /* ===== Video ===== */
  function mainVideo() {
    let best = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect(), a = r.width * r.height;
      if (a > area && (v.duration > 0 || v.readyState > 0)) { best = v; area = a; }
    }
    return best;
  }
  function video(m) {
    const v = mainVideo();
    if (!v) return;
    sup = now() + 1000;
    const want = m.t + (m.a === 'play' || m.a === 'sync' ? 0.25 : 0);
    const off = Math.abs(v.currentTime - want);
    if (m.a === 'pause') { if (!v.paused) v.pause(); if (off > 0.4) v.currentTime = m.t; pill(m.c, '❚❚ ' + m.n + ' hat pausiert · ' + fmtT(m.t)); }
    else if (m.a === 'play') { if (off > 0.6) v.currentTime = want; if (v.paused) v.play().catch(() => {}); pill(m.c, '▶ ' + m.n + ' spielt ab · ' + fmtT(m.t)); }
    else if (m.a === 'seek') { if (off > 0.4) v.currentTime = m.t; pill(m.c, '⇥ ' + m.n + ' springt zu ' + fmtT(m.t)); }
    else if (m.a === 'sync') { if (!v.paused && off > 1.4) v.currentTime = want; else sup = 0; }
  }

  /* ===== Reaktionen ===== */
  function react(m) {
    const x = m.same && m.x != null ? m.x * innerWidth : innerWidth * (0.3 + Math.random() * 0.4);
    const y = m.same && m.y != null ? m.y * docH() - scrollY : innerHeight - 120;
    const r = el('div', `--c:${m.c};--dx:${Math.round((Math.random() - 0.5) * 120)}px;left:${x}px;top:${y}px`, m.e);
    r.className = 'rx';
    r.appendChild(el('small', '', m.n));
    layer().appendChild(r);
    setTimeout(() => r.remove(), 2200);
  }

  /* ===== Eigene Ereignisse → Warteschlange ===== */
  const push = m => { if (Q.length < 200) Q.push(m); };
  const pos = e => ({ x: Math.max(0, Math.min(1, e.clientX / innerWidth)), y: Math.max(0, Math.min(1, (e.clientY + scrollY) / docH())) });
  function onMove(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const t = now(); if (t - lastMove < 66) return; lastMove = t;
    push({ k: 'cur', ...pos(e) });
  }
  function onResize() { for (const cu of cursors.values()) place(cu); }
  function onDown(e) { push({ k: 'cur', tap: 1, ...pos(e) }); }
  function onScroll() {
    for (const cu of cursors.values()) place(cu);
    if (now() < supS) return;
    clearTimeout(scrollT);
    const fire = () => { lastScroll = now(); push({ k: 'scr', y: Math.max(0, Math.min(1, scrollY / Math.max(1, docH() - innerHeight))) }); };
    if (now() - lastScroll > 150) fire(); else scrollT = setTimeout(fire, 150);
  }
  function onMedia(e) {
    if (now() < sup || e.target !== mainVideo()) return;
    const v = e.target;
    if (e.type === 'seeked' && v.seeking) return;
    push({ k: 'vid', a: e.type === 'seeked' ? 'seek' : e.type, t: v.currentTime });
  }
  function tick() {
    const v = mainVideo();
    if (v && !v.paused && now() > sup) push({ k: 'vid', a: 'sync', t: v.currentTime });
    const t = now();
    for (const cu of cursors.values()) if (t - cu.t > 8000) cu.el.classList.add('idle');
  }

  /* ===== API für die App ===== */
  window.__dwT = {
    key: () => urlKey(location.href),
    start() {
      if (on) return;
      on = true;
      addEventListener('pointermove', onMove, { passive: true, capture: true });
      addEventListener('pointerdown', onDown, { passive: true, capture: true });
      addEventListener('scroll', onScroll, { passive: true, capture: true });
      addEventListener('resize', onResize, { passive: true });
      for (const ev of ['play', 'pause', 'seeked']) document.addEventListener(ev, onMedia, true);
      syncT = setInterval(tick, 3000);
      ensure();
    },
    stop() {
      on = false;
      removeEventListener('pointermove', onMove, true); removeEventListener('pointerdown', onDown, true); removeEventListener('scroll', onScroll, true); removeEventListener('resize', onResize);
      for (const ev of ['play', 'pause', 'seeked']) document.removeEventListener(ev, onMedia, true);
      clearInterval(syncT); Q.length = 0;
      if (host) host.remove(); host = null; cursors.clear();
    },
    drain() { if (!Q.length) return ''; const s = JSON.stringify(Q); Q.length = 0; return s; },
    apply(list) {
      if (!on) return;
      for (const m of Array.isArray(list) ? list : []) {
        try {
          if (m.k === 'cur') cursor(m);
          else if (m.k === 'gone') dropCursor(m.f);
          else if (m.k === 'vid') video(m);
          else if (m.k === 'scr') { supS = now() + 700; scrollTo({ top: m.y * Math.max(0, docH() - innerHeight), behavior: 'smooth' }); }
          else if (m.k === 'react') react(m);
          else if (m.k === 'reset') { for (const f of [...cursors.keys()]) dropCursor(f); }
        } catch {}
      }
    }
  };
})();
