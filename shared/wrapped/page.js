/* Dulidan Web · wrapped/page.js – „Dulidan Wrapped“ am Handy: dein Jahr als Story (klassisches Skript, Gegenstück zu ui/js/wrapped.js)
   Aufbau: Brücke DwW (data/save/share/close/haptic, nur in dieser Ebene von MainActivity) · Daten aufbereiten · Surf-Typ
   · Hintergrund (Warp-Sterne + Farbwolken) · Folien · Teilen-Karte 1080×1920 · Steuerung (Tippen rechts/links, Halten = Pause, Zurück-Taste)
   Gleiche Folien und Texte wie am PC, nur Handy-Wörter (Tippen statt Klicken) und ohne Disko (gibt es am Handy noch nicht). */
(function () {
  'use strict';
  const B = window.DwW || null;
  const q = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--top', (Number(q.get('top')) || 0) + 'px');
  document.documentElement.style.setProperty('--bot', (Number(q.get('bot')) || 0) + 'px');
  const still = q.get('anim') === 'aus';
  if (still) document.body.classList.add('lite');
  const DUR = 7000;
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(e.dataset, v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
    return e;
  };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const fmt = n => Math.round(n).toLocaleString('de-DE');
  const haptic = () => { try { B && B.haptic(); } catch {} };
  const root = document.getElementById('wrapped');
  let D = null, slides = [], idx = 0, t0 = 0, paused = false, pauseAt = 0, open = true;

  /* ===== Surf-Typ (wie am PC) ===== */
  const TYPES = [
    { k: 'musik', title: 'Beat-Jäger', line: 'Bei dir läuft immer irgendwas. Dein Browser ist eigentlich ein Lautsprecher.', re: /spotify|soundcloud|music\.youtube|deezer|genius|last\.fm|bandcamp|shazam|apple\.com\/music/ },
    { k: 'video', title: 'Kino-Kopf', line: 'Noch ein Video. Und noch eins. Und dann wirklich das letzte.', re: /youtube|youtu\.be|netflix|twitch|primevideo|disneyplus|crunchyroll|vimeo|joyn|zdf|ardmediathek/ },
    { k: 'code', title: 'Code-Magier', line: 'Andere surfen. Du baust das Internet.', re: /github|gitlab|stackoverflow|npmjs|developer\.mozilla|codepen|vercel|supabase|python\.org|claude\.ai|chatgpt|openai/ },
    { k: 'shop', title: 'Schnäppchen-Jäger', line: 'Kein Preis entkommt dir. Der Warenkorb zittert.', re: /amazon|ebay|zalando|otto\.de|aliexpress|idealo|kleinanzeigen|temu|shein|mediamarkt|saturn/ },
    { k: 'news', title: 'Info-Junkie', line: 'Du weißt Dinge, bevor sie passieren.', re: /spiegel|tagesschau|bild\.de|zeit\.de|faz\.net|sueddeutsche|n-tv|welt\.de|wikipedia|reddit|heise|golem|kicker/ },
    { k: 'social', title: 'Social-Star', line: 'Überall dabei, überall bekannt.', re: /instagram|tiktok|twitter|x\.com|facebook|discord|whatsapp|snapchat|threads|pinterest|telegram/ },
    { k: 'game', title: 'Level-Boss', line: 'Dein Handy hat mehr Spielstunden als manche Konsole.', re: /steam|epicgames|roblox|minecraft|ign\.com|chess\.com|itch\.io|riotgames|ea\.com|playstation|xbox/ }
  ];
  function persona(top, sites) {
    const sc = {};
    for (const x of top) for (const t of TYPES) if (t.re.test(x.host)) sc[t.k] = (sc[t.k] || 0) + x.n;
    const best = Object.entries(sc).sort((a, b) => b[1] - a[1])[0];
    if (best) return TYPES.find(t => t.k === best[0]);
    return sites > 25 ? { k: 'explorer', title: 'Entdecker', line: 'Kein Lieblingsort, dafür die ganze Welt. Du tippst einfach überall hin.' }
      : { k: 'new', title: 'Neuling mit Stil', line: 'Dein Dulidan-Jahr fängt gerade erst an. Und es sieht schon gut aus.' };
  }
  function timeType(hr) {
    if (hr >= 23 || hr < 5) return ['Nachteule', 'Wenn alle schlafen, geht dein Browser erst richtig los.'];
    if (hr < 10) return ['Frühaufsteher', 'Erster Kaffee, erster Tab.'];
    if (hr < 17) return ['Tagsurfer', 'Mitten am Tag, mitten im Netz.'];
    return ['Feierabend-Surfer', 'Arbeit aus, Dulidan an.'];
  }

  /* ===== Daten aus der App ===== */
  function collect() {
    let raw = {};
    try { raw = JSON.parse(B ? B.data() : '{}') || {}; } catch {}
    const Y = raw.year || new Date().getFullYear(), from = new Date(Y, 0, 1).getTime();
    const st = raw.stats || {};
    const hosts = new Map(); let visits = 0;
    const hours = Array(24).fill(0);
    for (const e of raw.history || []) {
      if (!e || e.t < from) continue;
      /* Nur echte Websites: keine eigenen Seiten, kein localhost, keine IP-Adressen */
      const hs = /^https?:/i.test(e.url) ? host(e.url) : '';
      if (!hs || !hs.includes('.') || /^[\d.:]+$/.test(hs) || hs === 'localhost' || hs === 'dulidan.search') continue;
      const n = e.n || 1;
      const x = hosts.get(hs) || { host: hs, n: 0 };
      x.n += n; hosts.set(hs, x); visits += n;
      hours[new Date(e.t).getHours()] += n;
    }
    const top = [...hosts.values()].sort((a, b) => b.n - a.n).slice(0, 5);
    const mx = Math.max(...hours);
    const acc = Array.isArray(raw.accent) && raw.accent.length === 3 ? raw.accent : ['#8122b5', '#c020b8', '#ff7ae6'];
    return {
      year: Y, visits, sites: hosts.size, top, hours, peak: mx > 0 ? hours.indexOf(mx) : -1,
      persona: persona(top, hosts.size), bookmarks: raw.bookmarks || 0,
      searches: st.searches || 0, tabs: st.tabs || 0, rooms: st.rooms || 0, since: st.since || Date.now(),
      accent: acc, snaps: raw.snaps || 0, ttPages: raw.pages || 0, friends: raw.friends || 0, name: raw.name || ''
    };
  }

  /* ===== Hintergrund: Warp-Sterne + zwei Farbwolken (weniger Sterne als am PC) ===== */
  const BG = { c: root.querySelector('.wr-bg'), g: null, stars: [], warp: 0, col: [[129, 34, 181], [192, 32, 184]], to: [[129, 34, 181], [192, 32, 184]] };
  BG.g = BG.c.getContext('2d');
  BG.stars = Array.from({ length: 220 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
  const rgb = hx => [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16));
  function bgFrame(dt) {
    const { c, g } = BG, dpr = Math.min(2, devicePixelRatio || 1);
    const W = innerWidth, H = innerHeight;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) BG.col[i][j] += (BG.to[i][j] - BG.col[i][j]) * Math.min(1, dt * 2.5);
    BG.warp *= Math.pow(0.08, dt);
    g.fillStyle = '#07060b'; g.fillRect(0, 0, W, H);
    const t = performance.now() / 1000;
    BG.col.forEach((cc, i) => {
      const x = W * (0.5 + Math.sin(t * 0.21 + i * 2.4) * 0.32), y = H * (0.5 + Math.cos(t * 0.17 + i * 1.7) * 0.3);
      const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.6);
      gr.addColorStop(0, `rgba(${cc.map(Math.round)},.55)`); gr.addColorStop(1, 'rgba(7,6,11,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    });
    const sp = still ? 0 : (0.06 + BG.warp * 2.2) * dt;
    g.lineCap = 'round';
    const f = Math.min(W, H) * 0.5;
    for (const s of BG.stars) {
      const pz = s.z; s.z -= sp;
      if (s.z <= 0.02) { s.x = Math.random() * 2 - 1; s.y = Math.random() * 2 - 1; s.z = 1; continue; }
      g.strokeStyle = `rgba(255,240,255,${Math.min(1, (1 - s.z) * 1.4)})`; g.lineWidth = (1 - s.z) * 2.6 + 0.3;
      g.beginPath(); g.moveTo(W / 2 + s.x / pz * f, H / 2 + s.y / pz * f); g.lineTo(W / 2 + s.x / s.z * f, H / 2 + s.y / s.z * f); g.stroke();
    }
  }

  /* ===== Bausteine ===== */
  function countUp(el, to, dur = 1600) {
    if (still) { el.textContent = fmt(to); return; }
    const s = performance.now();
    (function f(n) {
      const k = Math.min(1, (n - s) / dur), e = 1 - Math.pow(2, -10 * k);
      el.textContent = fmt(to * (k >= 1 ? 1 : e));
      if (k < 1 && open) requestAnimationFrame(f);
    })(s);
  }
  const big = (n, cls) => h('b', { class: 'wr-big ' + (cls || ''), dataset: { to: n } }, '0');
  const kicker = t => h('div', { class: 'wr-kick mono' }, t);
  const sinceTxt = () => new Date(D.since).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  const stop = fn => e => { e.stopPropagation(); fn(); };
  function card(label, value, deco, sub) {
    return h('div', { class: 'wr-c' }, h('small', { class: 'mono' }, label.toUpperCase()), h('b', {}, value), deco || null, sub ? h('span', {}, sub) : null);
  }

  /* ===== Folien ===== */
  const SLIDES = [
    { id: 'intro', col: ['#8122b5', '#ff7ae6'], build: () => h('div', { class: 'wr-intro' },
        kicker('DULIDAN WRAPPED'),
        h('div', { class: 'wr-year' }, ...String(D.year).split('').map((c, i) => h('span', { style: `--i:${i}` }, c))),
        h('p', { class: 'wr-lead' }, D.name ? `Hey ${D.name}. Das war dein Jahr im Netz.` : 'Das war dein Jahr im Netz.'),
        h('small', { class: 'wr-hint mono' }, 'TIPPEN = WEITER · HALTEN = PAUSE')) },
    { id: 'visits', col: ['#c020b8', '#2a3bff'], build: () => h('div', { class: 'wr-center' },
        kicker('DU WARST UNTERWEGS'), big(D.visits, 'grad'),
        h('p', { class: 'wr-lead' }, 'Seitenaufrufe'),
        h('p', { class: 'wr-sub' }, `auf ${fmt(D.sites)} verschiedenen Websites`),
        h('div', { class: 'wr-rain' }, ...D.top.concat(D.top).slice(0, 10).map((x, i) => h('span', { class: 'mono', style: `--i:${i};--x:${(i * 37) % 80 + 5}%` }, x.host)))) },
    { id: 'top', col: ['#ff5a1f', '#c020b8'], build: () => h('div', { class: 'wr-top' },
        kicker('DEINE TOP 5'),
        D.top.length ? h('ol', {}, ...D.top.map((x, i) => h('li', { style: `--i:${D.top.length - i};--w:${Math.max(8, x.n / D.top[0].n * 100)}%`, class: i === 0 ? 'one' : '' },
          h('em', { class: 'mono' }, '#' + (i + 1)), h('i', {}, x.host.charAt(0).toUpperCase()),
          h('span', {}, x.host), h('b', { class: 'mono' }, fmt(x.n)), h('u'))))
          : h('p', { class: 'wr-lead' }, 'Noch keine Lieblingsseiten. Das ändert sich schneller, als du denkst.')) },
    { id: 'time', col: ['#2a3bff', '#7af3ff'], build: () => {
        const tt = D.peak >= 0 ? timeType(D.peak) : ['Zeitlos', 'Du surfst, wann du willst.'];
        const max = Math.max(1, ...D.hours), ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '-110 -110 220 220'); svg.setAttribute('class', 'wr-clock');
        D.hours.forEach((v, i) => {
          const a = (i / 24) * Math.PI * 2 - Math.PI / 2, r1 = 46, r2 = 46 + 50 * (v / max) + 2;
          const l = document.createElementNS(ns, 'line');
          l.setAttribute('x1', Math.cos(a) * r1); l.setAttribute('y1', Math.sin(a) * r1); l.setAttribute('x2', Math.cos(a) * r2); l.setAttribute('y2', Math.sin(a) * r2);
          l.setAttribute('class', i === D.peak ? 'pk' : ''); l.setAttribute('pathLength', '1'); l.style.setProperty('--i', i);
          svg.appendChild(l);
        });
        return h('div', { class: 'wr-center' }, kicker('DEINE UHRZEIT'),
          h('div', { class: 'wr-clockw' }, svg, h('b', { class: 'wr-hr' }, D.peak >= 0 ? D.peak + ' Uhr' : '–')),
          h('h2', { class: 'wr-title' }, tt[0]), h('p', { class: 'wr-sub' }, tt[1]));
      } },
    { id: 'world', col: [null, null], build: () => h('div', { class: 'wr-world' }, kicker('DEINE DULIDAN-WELT'),
        h('div', { class: 'wr-cards' },
          card('Farbe', 'Dulidan', h('i', { class: 'wr-sw', style: `background:linear-gradient(120deg,${D.accent.join(',')})` })),
          card('Lesezeichen', fmt(D.bookmarks)),
          card('Zeitreise', fmt(D.snaps), null, D.ttPages ? `von ${fmt(D.ttPages)} Seiten` : 'Stände gespeichert'),
          card('Freunde', fmt(D.friends)),
          card('Tabs geöffnet', fmt(D.tabs), null, 'seit ' + sinceTxt()),
          card('Suchen', fmt(D.searches), null, 'seit ' + sinceTxt()))) },
    { id: 'persona', col: ['#ffc27a', '#c020b8'], build: () => h('div', { class: 'wr-center wr-persona' }, kicker('DEIN SURF-TYP'),
        h('div', { class: 'wr-ring' }, h('i'), h('i'), h('i')),
        h('h2', { class: 'wr-title huge', dataset: { t: D.persona.title } }, D.persona.title),
        h('p', { class: 'wr-sub' }, D.persona.line)) },
    { id: 'outro', col: ['#8122b5', '#c020b8'], build: () => {
        const img = h('img', { class: 'wr-card', alt: 'Dein Wrapped als Bild' });
        shareCard().then(u => { img.src = u; img.dataset.ready = '1'; });
        return h('div', { class: 'wr-outro' },
          h('div', { class: 'wr-outl' }, kicker('DAS WAR ' + D.year), h('h2', { class: 'wr-title' }, 'Danke, dass du mit Dulidan surfst.'),
            h('p', { class: 'wr-sub' }, 'Alles hier wurde nur auf deinem Handy berechnet.'),
            h('div', { class: 'wr-btns' },
              h('button', { class: 'btn', id: 'wrShare', onclick: stop(() => send('share')) }, 'Teilen'),
              h('button', { class: 'btn ghost', id: 'wrSave', onclick: stop(() => send('save')) }, 'Speichern'),
              h('button', { class: 'btn ghost', onclick: stop(() => go(0)) }, 'Nochmal'),
              h('button', { class: 'btn ghost', onclick: stop(close) }, 'Schließen'))),
          img);
      } }
  ];

  /* ===== Teilen-Karte (1080×1920, wie am PC) ===== */
  let cardUrl = null;
  async function shareCard() {
    if (cardUrl) return cardUrl;
    try { await document.fonts.load('700 100px "Space Grotesk"'); await document.fonts.load('600 30px "JetBrains Mono"'); } catch {}
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 1080, 1920);
    bg.addColorStop(0, '#1a0830'); bg.addColorStop(0.55, '#07060b'); bg.addColorStop(1, '#2a0626');
    g.fillStyle = bg; g.fillRect(0, 0, 1080, 1920);
    [[200, 300, D.accent[1]], [900, 1500, D.accent[0]]].forEach(([x, y, col]) => {
      const r = g.createRadialGradient(x, y, 0, x, y, 700); r.addColorStop(0, col + 'aa'); r.addColorStop(1, '#07060b00');
      g.fillStyle = r; g.fillRect(0, 0, 1080, 1920);
    });
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.7})`; g.beginPath(); g.arc(rnd() * 1080, rnd() * 1920, rnd() * 2.4, 0, 7); g.fill(); }
    const grad = g.createLinearGradient(80, 0, 1000, 0); grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, D.accent[2] || '#ff7ae6');
    const fit = (t, w) => { let s = t; while (g.measureText(s).width > w && s.length > 4) s = s.slice(0, -2); return s === t ? s : s + '…'; };
    g.fillStyle = '#ff7ae6'; g.font = '600 34px "JetBrains Mono", monospace'; g.fillText('DULIDAN WRAPPED', 80, 150);
    g.fillStyle = grad; g.font = '700 260px "Space Grotesk", sans-serif'; g.fillText(String(D.year), 64, 390);
    g.fillStyle = '#efeaf7'; g.font = '500 46px "Space Grotesk", sans-serif'; g.fillText(fit(D.name ? D.name + 's Jahr im Netz' : 'Mein Jahr im Netz', 920), 80, 470);
    g.fillStyle = '#a49cb6'; g.font = '600 30px "JetBrains Mono", monospace'; g.fillText('SURF-TYP', 80, 600);
    g.fillStyle = grad; g.font = '700 104px "Space Grotesk", sans-serif'; g.fillText(D.persona.title, 76, 710);
    g.fillStyle = '#a49cb6'; g.font = '600 30px "JetBrains Mono", monospace'; g.fillText('TOP 5', 80, 840);
    D.top.forEach((x, i) => {
      const y = 920 + i * 92;
      g.fillStyle = i === 0 ? '#ff7ae6' : '#8a83a0'; g.font = '700 44px "JetBrains Mono", monospace'; g.fillText(String(i + 1), 80, y);
      g.fillStyle = '#ffffff'; g.font = (i === 0 ? '700 58px' : '500 50px') + ' "Space Grotesk", sans-serif';
      g.fillText(fit(x.host, 760), 150, y);
    });
    if (!D.top.length) { g.fillStyle = '#efeaf7'; g.font = '500 46px "Space Grotesk", sans-serif'; g.fillText('Fängt gerade erst an …', 80, 920); }
    const box = [['SEITEN', fmt(D.visits)], ['WEBSITES', fmt(D.sites)], ['UHRZEIT', D.peak >= 0 ? D.peak + ' Uhr' : '–'], ['FREUNDE', fmt(D.friends)]];
    box.forEach(([l, v], i) => {
      const x = 80 + (i % 2) * 470, y = 1460 + Math.floor(i / 2) * 170;
      g.fillStyle = 'rgba(255,255,255,.06)'; g.strokeStyle = 'rgba(255,122,230,.35)'; g.lineWidth = 2;
      g.beginPath(); if (g.roundRect) g.roundRect(x, y, 440, 140, 28); else g.rect(x, y, 440, 140); g.fill(); g.stroke();
      g.fillStyle = '#a49cb6'; g.font = '600 24px "JetBrains Mono", monospace'; g.fillText(l, x + 30, y + 46);
      g.fillStyle = '#ffffff'; g.font = '700 54px "Space Grotesk", sans-serif'; g.fillText(v, x + 30, y + 112);
    });
    g.fillStyle = '#8a83a0'; g.font = '600 28px "JetBrains Mono", monospace'; g.fillText('DULIDAN WEB · DULIDAN-STUDIOS.COM', 80, 1850);
    cardUrl = c.toDataURL('image/png');
    return cardUrl;
  }
  async function send(what) {
    const u = await shareCard();
    haptic();
    try { if (B) what === 'share' ? B.share(u) : B.save(u); } catch {}
  }

  /* ===== Ablauf ===== */
  function paintBars() {
    root.querySelector('.wr-bars').replaceChildren(...slides.map((_, i) => h('i', { class: i < idx ? 'done' : i === idx ? 'now' : '' }, h('b'))));
  }
  function go(i) {
    if (i < 0) i = 0;
    if (i >= slides.length) return close();
    idx = i; t0 = performance.now(); paused = false;
    const s = slides[i];
    const el = s.build();
    el.classList.add('wr-slide', 's-' + s.id);
    root.querySelector('.wr-stage').replaceChildren(el);
    for (const b of el.querySelectorAll('.wr-big')) countUp(b, Number(b.dataset.to) || 0);
    BG.to = (s.col[0] ? s.col : [D.accent[0], D.accent[1]]).map(rgb); BG.warp = 1;
    root.dataset.slide = s.id;
    paintBars();
  }
  let last = 0;
  function tick(now) {
    if (!open) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!document.hidden) bgFrame(dt);
    if (paused) { t0 += now - (pauseAt || now); pauseAt = now; } else pauseAt = 0;
    const k = (now - t0) / DUR;
    const bar = root.querySelector('.wr-bars .now b');
    if (bar) bar.style.transform = `scaleX(${Math.min(1, k)})`;
    /* Letzte Folie bleibt stehen, bis man schließt */
    if (k >= 1 && idx < slides.length - 1 && !paused) go(idx + 1);
    requestAnimationFrame(tick);
  }
  function close() {
    if (!open) return;
    open = false;
    try { B && B.close(); } catch {}
  }

  /* Tippen: linkes Drittel zurück, sonst weiter; gedrückt halten pausiert */
  let downAt = 0;
  root.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; downAt = performance.now(); paused = true; });
  root.addEventListener('pointerup', e => {
    if (e.target.closest('button')) return;
    paused = false;
    if (performance.now() - downAt > 350) return;
    haptic();
    if (e.clientX < innerWidth / 3) go(idx - 1); else if (idx < slides.length - 1) go(idx + 1);
  });
  root.addEventListener('pointercancel', () => { paused = false; });
  root.querySelector('.wr-x').addEventListener('click', stop(close));
  addEventListener('keydown', e => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === ' ') go(idx + 1);
    else if (e.key === 'ArrowLeft') go(idx - 1);
  });
  /* Zurück-Taste von nativ: eine Folie zurück, auf der ersten schließen */
  window.dwBack = () => { if (idx > 0) go(idx - 1); else close(); };

  D = collect();
  slides = SLIDES;
  go(0);
  requestAnimationFrame(tick);
})();
