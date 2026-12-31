/* Dulidan Web · main/graffiti-agent.js – Graffiti-Ebene im Tab (isolierte Welt 1342, geschlossenes Shadow DOM, nur createElement)
   Aufbau: Ebene über dem Dokument · Notizen als Neon-Tags (Klick = aufklappen, Löschen/Melden) · Easter Eggs (erst sichtbar, wenn die Maus nah ist)
   · pick(): Platz wählen + Text schreiben (Promise an Main) · drain(): Klicks für Main · focus(id) · stop()
   Main setzt dieses Skript bei jedem Laden neu ein; es ersetzt dann nur die alte Ebene. */
(function () {
  /* Läuft gerade „Sprühen“, bleibt die alte Ebene (sonst bricht ein erneutes Einsetzen die Eingabe ab) */
  if (window.__dwG && window.__dwG.busy && window.__dwG.busy()) return;
  if (window.__dwG) { window.__dwG.stop(); }
  let host = null, root = null, posts = [], queue = [], eggs = [], moveH = null, picking = null;
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const CSS = `
  :host{all:initial}
  .lay{position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none;font:13px/1.35 "Space Grotesk","Segoe UI",system-ui,sans-serif}
  .tag{position:absolute;pointer-events:auto;transform:translate(-50%,-50%) rotate(var(--r));max-width:220px;padding:6px 11px 7px;border-radius:12px;cursor:pointer;
    background:rgba(14,9,22,.88);border:1.5px solid var(--c);color:#fff;box-shadow:0 0 14px -2px var(--c),inset 0 0 12px -6px var(--c);
    font:700 13px/1.25 "Space Grotesk","Segoe UI",sans-serif;text-shadow:0 0 8px var(--c);animation:in .55s cubic-bezier(.2,1.6,.4,1) both;transition:max-width .3s}
  .tag::after{content:"";position:absolute;left:22%;bottom:-9px;width:3px;height:9px;border-radius:0 0 3px 3px;background:var(--c);opacity:.8}
  .tag .who{display:block;font:600 9.5px/1 "JetBrains Mono",monospace;letter-spacing:.12em;opacity:.75;margin-bottom:3px;text-shadow:none}
  .tag .txt{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tag.open{max-width:320px;z-index:2;transform:translate(-50%,-50%) rotate(0deg) scale(1.04)}
  .tag.open .txt{white-space:normal}
  .tag .acts{display:none;gap:6px;margin-top:7px}
  .tag.open .acts{display:flex}
  .tag button{all:unset;cursor:pointer;padding:3px 8px;border-radius:7px;background:rgba(255,255,255,.1);font:600 10px/1.2 "JetBrains Mono",monospace;letter-spacing:.06em;color:#fff;text-shadow:none}
  .tag button:hover{background:var(--c);color:#07060b}
  .tag.flash{animation:flash 1.2s}
  @keyframes in{from{opacity:0;transform:translate(-50%,-50%) scale(.3) rotate(-30deg);filter:blur(6px)}}
  @keyframes flash{0%,100%{box-shadow:0 0 14px -2px var(--c)}30%{box-shadow:0 0 50px 10px var(--c)}}
  .egg{position:absolute;pointer-events:auto;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;cursor:pointer;opacity:0;transition:opacity .25s,transform .25s;
    background:radial-gradient(circle,#fff 0 18%,#ffe27a 30%,rgba(255,122,230,.55) 55%,transparent 72%);filter:drop-shadow(0 0 6px #ffe27a)}
  .egg:hover{transform:scale(1.4)}
  .egg.found{opacity:1!important;width:auto;height:auto;margin:0;border-radius:12px;padding:8px 12px;transform:translate(-50%,-50%);background:rgba(14,9,22,.92);border:1.5px solid #ffe27a;color:#ffe27a;font:700 13px/1.3 "Space Grotesk",sans-serif;width:max-content;max-width:260px;filter:none;box-shadow:0 0 30px -4px #ffe27a}
  .bit{position:absolute;width:6px;height:6px;border-radius:2px;pointer-events:none}
  .pick{position:fixed;inset:0;pointer-events:auto;cursor:crosshair;background:radial-gradient(circle at var(--mx,50%) var(--my,50%),transparent 0 60px,rgba(7,6,11,.35) 160px)}
  .hint{position:fixed;left:50%;top:18px;transform:translateX(-50%);padding:9px 16px;border-radius:12px;background:rgba(14,9,22,.94);border:1px solid #ff7ae6;color:#fff;font:600 13px/1 "Space Grotesk",sans-serif;box-shadow:0 0 24px -6px #ff7ae6;pointer-events:none}
  .ed{position:fixed;width:280px;padding:12px;border-radius:16px;background:rgba(14,9,22,.97);border:1.5px solid #ff7ae6;box-shadow:0 18px 50px -12px #000,0 0 30px -8px #ff7ae6;pointer-events:auto;cursor:auto;animation:in .45s cubic-bezier(.2,1.6,.4,1) both}
  .ed textarea{all:unset;box-sizing:border-box;display:block;width:100%;height:76px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.06);color:#fff;font:500 13.5px/1.4 "Space Grotesk",sans-serif;white-space:pre-wrap}
  .ed .row{display:flex;gap:6px;margin-top:8px}
  .ed .row button{all:unset;flex:1;text-align:center;cursor:pointer;padding:7px 0;border-radius:9px;background:rgba(255,255,255,.07);color:#cfc6e0;font:700 10px/1 "JetBrains Mono",monospace;letter-spacing:.08em}
  .ed .row button.on{background:linear-gradient(100deg,#8122b5,#c020b8);color:#fff}
  .ed .go{all:unset;display:block;margin-top:10px;text-align:center;cursor:pointer;padding:10px 0;border-radius:11px;background:linear-gradient(100deg,#8122b5,#c020b8,#ff7ae6);color:#fff;font:800 12px/1 "JetBrains Mono",monospace;letter-spacing:.14em}
  .ed .n{float:right;font:600 10px/1 "JetBrains Mono",monospace;color:#8a83a0;margin-top:6px}`;
  const COLORS = ['#ff7ae6', '#7af3ff', '#ffe27a', '#8cff7a', '#ff9d5c', '#b88cff'];
  const colOf = p => p.color || COLORS[Math.abs([...String(p.name || '?')].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)) % COLORS.length];
  const docW = () => Math.max(document.documentElement.scrollWidth, innerWidth), docH = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0, innerHeight);
  function ensure() {
    if (host && host.isConnected) return;
    host = document.createElement('dulidan-graffiti');
    host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;display:block';
    root = host.attachShadow({ mode: 'closed' });
    const st = el('style'); st.textContent = CSS;
    root.append(st, el('div', 'lay'));
    document.documentElement.appendChild(host);
  }
  const lay = () => root.querySelector('.lay');
  function burst(x, y, col, n = 26) {
    for (let i = 0; i < n; i++) {
      const b = el('i', 'bit'); b.style.left = x + 'px'; b.style.top = y + 'px'; b.style.background = col || COLORS[i % COLORS.length];
      lay().appendChild(b);
      const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 110;
      b.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(${Math.random() * 600}deg) scale(.3)`, opacity: 0 }], { duration: 700 + Math.random() * 500, easing: 'cubic-bezier(.1,.8,.3,1)' }).onfinish = () => b.remove();
    }
  }
  function draw() {
    ensure();
    const L = lay(); L.replaceChildren();
    eggs = [];
    const W = docW(), H = docH();
    for (const p of posts) {
      const x = p.x * W, y = p.y * H;
      if (p.kind === 'egg') {
        const e = el('i', 'egg'); e.style.left = x + 'px'; e.style.top = y + 'px'; e.title = 'Ein Easter Egg!';
        e.onclick = ev => { ev.stopPropagation(); if (e.classList.contains('found')) return; e.classList.add('found'); e.textContent = '✦ ' + p.body + '  · ' + (p.name || 'Jemand'); burst(x, y, null, 40); queue.push({ k: 'egg', id: p.id, name: p.name }); };
        L.appendChild(e); eggs.push({ e, x, y });
        continue;
      }
      const t = el('div', 'tag'); t.dataset.id = p.id;
      t.style.left = x + 'px'; t.style.top = y + 'px';
      t.style.setProperty('--c', colOf(p)); t.style.setProperty('--r', (((p.id * 37) % 13) - 6) + 'deg');
      const who = el('span', 'who', (p.mine ? 'DU' : String(p.name || 'JEMAND').toUpperCase()) + (p.role ? ' · ' + String(p.role).toUpperCase() : '') + (p.vis === 'freunde' ? ' · FREUNDE' : '') + ' · ' + new Date(p.at).toLocaleDateString('de-DE'));
      const acts = el('span', 'acts');
      const b = el('button', '', p.mine ? 'LÖSCHEN' : 'MELDEN');
      b.onclick = ev => { ev.stopPropagation(); if (b.dataset.sure) { queue.push({ k: p.mine ? 'del' : 'report', id: p.id }); t.remove(); } else { b.dataset.sure = 1; b.textContent = 'SICHER?'; } };
      acts.appendChild(b);
      t.append(who, el('span', 'txt', p.body), acts);
      t.onclick = ev => { ev.stopPropagation(); t.classList.toggle('open'); };
      L.appendChild(t);
    }
    if (!moveH && eggs.length) {
      moveH = ev => { const mx = ev.clientX + scrollX, my = ev.clientY + scrollY; for (const g of eggs) if (!g.e.classList.contains('found')) { const d = Math.hypot(g.x - mx, g.y - my); g.e.style.opacity = d < 160 ? String(1 - d / 160) : '0'; } };
      addEventListener('mousemove', moveH, { passive: true });
    }
  }
  function pick(kind) {
    ensure();
    if (picking) picking(null);
    return new Promise(done => {
      const L = lay();
      const ov = el('div', 'pick'), hint = el('div', 'hint', 'Klick dahin, wo dein Graffiti hin soll · Esc bricht ab');
      L.append(ov, hint);
      let finished = false;
      const end = v => { if (finished) return; finished = true; picking = null; ov.remove(); hint.remove(); removeEventListener('keydown', key, true); done(v); };
      picking = end;
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(null); } };
      addEventListener('keydown', key, true);
      ov.onmousemove = e => { ov.style.setProperty('--mx', e.clientX + 'px'); ov.style.setProperty('--my', e.clientY + 'px'); };
      ov.onclick = e => {
        if (ov.querySelector('.ed')) return;
        const px = e.clientX, py = e.clientY, x = (px + scrollX) / docW(), y = (py + scrollY) / docH();
        hint.textContent = 'Schreib was Nettes (oder Freches, aber fair)';
        const ed = el('div', 'ed');
        ed.style.left = Math.min(innerWidth - 296, Math.max(8, px - 140)) + 'px'; ed.style.top = Math.min(innerHeight - 220, py + 16) + 'px';
        const ta = el('textarea'); ta.maxLength = 280; ta.placeholder = kind === 'egg' ? 'Geheime Nachricht für Finder …' : 'Dein Graffiti …';
        const n = el('span', 'n', '0/280');
        ta.oninput = () => { n.textContent = ta.value.length + '/280'; };
        ta.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) send(); if (ev.key === 'Escape') end(null); };
        ta.onkeyup = ta.onkeypress = ev => ev.stopPropagation();
        let k = kind === 'egg' ? 'egg' : 'note', vis = 'alle';
        const seg = (opts, get, set) => { const r = el('div', 'row'); for (const [v, t] of opts) { const b = el('button', get() === v ? 'on' : '', t); b.onclick = ev => { ev.stopPropagation(); set(v); [...r.children].forEach(c => c.classList.toggle('on', c === b)); }; r.appendChild(b); } return r; };
        const go = el('button', 'go', 'SPRÜHEN');
        const send = () => { const body = ta.value.trim(); if (!body) { ta.focus(); return; } burst(px + scrollX, py + scrollY, '#ff7ae6', 34); end({ x, y, body, kind: k, vis }); };
        go.onclick = ev => { ev.stopPropagation(); send(); };
        ed.onclick = ev => ev.stopPropagation();
        ed.append(ta, n, seg([['note', 'NOTIZ'], ['egg', 'EASTER EGG']], () => k, v => { k = v; }), seg([['alle', 'FÜR ALLE'], ['freunde', 'NUR FREUNDE']], () => vis, v => { vis = v; }), go);
        ov.appendChild(ed);
        setTimeout(() => ta.focus(), 30);
      };
    });
  }
  window.__dwG = {
    show(list) { posts = Array.isArray(list) ? list : []; draw(); host.dataset.n = String(posts.length); },
    pick,
    busy: () => !!picking,
    drain() { const q = queue; queue = []; return q.length ? JSON.stringify(q) : ''; },
    focus(id) { const t = root && root.querySelector(`.tag[data-id="${Number(id)}"]`); if (!t) return false; scrollTo({ top: parseFloat(t.style.top) - innerHeight / 2, behavior: 'smooth' }); t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash', 'open'); return true; },
    count: () => (root ? root.querySelectorAll('.tag').length + ':' + root.querySelectorAll('.egg').length : '0:0'),
    stop() { if (picking) picking(null); if (moveH) removeEventListener('mousemove', moveH); moveH = null; if (host) host.remove(); host = null; root = null; posts = []; }
  };
  /* Seite wächst (Nachladen): Plätze neu rechnen */
  let rz = 0;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => window.__dwG && posts.length && draw(), 200); });
})();
