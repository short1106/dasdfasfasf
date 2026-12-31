/* Dulidan Web · pet/pet.js – das Gehirn des Dulidan-Haustiers (klassisches Skript im eigenen Fenster)
   Aufbau: Pixel-Figur aus Code (18×18, Umriss automatisch, 6 Arten) · Zustände (sitzen, laufen, tanzen, schlafen, hüpfen)
   · Musik (Kicks lassen es hüpfen und wackeln) · Laden (schläft ein, wacht auf) · Pausen-Erinnerung (Ruhezeit des Systems)
   · Maus (nur Figur und Blase fangen Klicks, Rest klickt durch) · Ziehen, Klick = Spruch, Doppelklick = Einstellungen */
(function () {
  'use strict';
  const H = window.petHost || { x() {}, mouse() {}, open() {}, width: async () => 1200, on() {} };
  const $ = id => document.getElementById(id);
  const spr = $('spr'), g = spr.getContext('2d'), petEl = $('pet'), bubble = $('bubble');
  const N = 18, S = 4;
  let cfg = { on: true, kind: 'blob', name: 'Duli', brk: 50, col: ['#8122b5', '#c020b8', '#ff7ae6'], anim: 'episch' };
  let hostW = 1200, fx = 0.82, target = 0.82, face = 1, state = 'sit', stateT = 0, nextWalk = 4000;
  let bass = 0, kickAt = -9999, kicks = 0, bounce = 0, lean = 0, loading = false, loadAt = 0, sleepy = false;
  let blinkAt = 2000, hopT = -9999, drag = null, over = false, lastNote = 0, lastZ = 0;
  let idle = 0, sessionStart = Date.now(), snoozeUntil = 0, breakOpen = false, awayNoted = false, bubbleTimer = 0, cool = 0;
  const now = () => performance.now();

  /* ===== Pixel-Figur ===== */
  const hex = s => { const m = /^#?([0-9a-f]{6})$/i.exec(s || ''); const n = m ? parseInt(m[1], 16) : 0xc020b8; return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const css = c => `rgb(${c.join(',')})`;
  function palette() {
    const [v, m, p] = (cfg.col.length === 3 ? cfg.col : ['#8122b5', '#c020b8', '#ff7ae6']).map(hex);
    let body = m, light = p, extra = [255, 209, 102], dark = mix(v, [0, 0, 0], 0.35);
    if (cfg.kind === 'fuchs') { body = [255, 138, 61]; light = [255, 241, 224]; dark = [178, 74, 24]; }
    if (cfg.kind === 'geist') { body = [233, 224, 255]; light = [255, 255, 255]; dark = mix(v, [255, 255, 255], 0.3); }
    if (cfg.kind === 'roboter') { body = [154, 163, 184]; light = [214, 220, 235]; dark = [92, 99, 120]; extra = p; }
    return [null, css(body), css(light), '#ffffff', '#1a0f24', css(mix(p, [255, 120, 170], 0.5)), css(extra), '#1a0f24', css(dark)];
  }
  /* Farben: 1 Körper, 2 hell, 3 Augenweiß, 4 Pupille, 5 Wange, 6 Extra (Horn/Antenne), 7 Umriss, 8 dunkel (Flügel/Schwanz) */
  function draw(t) {
    const G = new Uint8Array(N * N);
    const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < N && y < N) G[y * N + x] = c; };
    const ell = (cx, cy, rx, ry, c) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) G[y * N + x] = c; } };
    const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };
    const k = cfg.kind;
    const sleeping = state === 'sleep', dancing = state === 'dance', walking = state === 'walk';
    /* Atmen/Quetschen: beim Schlafen langsam, beim Kick flach und breit */
    const kickK = Math.max(0, 1 - (t - kickAt) / 220);
    const squash = 1 - (sleeping ? 0.06 * (0.5 + 0.5 * Math.sin(t / 700)) : 0) - kickK * 0.14 + (now() - hopT < 300 ? 0.1 : 0);
    const rx = 6.2 / Math.sqrt(squash), ry = 5.2 * squash, cx = 9, foot = 16, cy = foot - ry;
    const step = walking ? Math.floor(t / 140) % 2 : 0;
    /* Anbauten hinter dem Körper */
    if (k === 'katze') { for (let i = 0; i < 4; i++) set(14 + (i > 1 ? 1 : 0), foot - 2 - i - (step ? 0 : 1), 1); set(15, foot - 7 - step, 1); }
    if (k === 'fuchs') { ell(15.2, foot - 3.5, 2.4, 3.4, 1); ell(15.6, foot - 6, 1.4, 1.4, 2); }
    if (k === 'drache') {
      const flap = (dancing || walking) ? Math.floor(t / 110) % 2 : 0;
      for (let i = 0; i < 3; i++) { set(2 - i * 0 - (flap ? 1 : 0), cy - 2 + i, 8); set(1 - (flap ? 1 : 0), cy - 1 + i, 8); set(16 + (flap ? 1 : 0), cy - 2 + i, 8); set(17 + (flap ? 1 : 0) - 1, cy - 1 + i, 8); }
      set(15, foot - 1, 1); set(16, foot - 2, 1); set(17, foot - 3, 6);
    }
    /* Körper */
    if (k === 'roboter') { rect(Math.round(cx - 5), Math.round(cy - 4), 10, Math.round(ry * 2) - 1, 1); rect(Math.round(cx - 4), Math.round(cy - 2), 8, 4, 8); }
    else if (k === 'geist') {
      ell(cx, cy, rx, ry, 1); rect(Math.round(cx - rx + 0.5), Math.round(cy), Math.round(rx * 2), Math.ceil(ry) + 1, 1);
      const w = Math.floor(t / 180) % 2;
      for (let x = Math.round(cx - rx + 0.5); x < cx + rx; x++) if ((x + w) % 2) set(x, foot, 0); else set(x, foot, 1);
    } else ell(cx, cy, rx, ry, 1);
    if (k !== 'roboter') { ell(cx, cy + ry * 0.45, rx * 0.55, ry * 0.45, 2); set(cx - 3, cy - ry + 1.5, 2); set(cx - 4, cy - ry + 2.5, 2); }
    /* Ohren, Hörner, Antenne */
    if (k === 'katze' || k === 'fuchs') {
      const top = Math.round(cy - ry);
      for (let i = 0; i < 3; i++) { for (let j = 0; j <= i; j++) { set(cx - 4 + j, top - 2 + i, 1); set(cx + 3 - j, top - 2 + i, 1); } }
      set(cx - 4, top - 1, k === 'fuchs' ? 8 : 5); set(cx + 3, top - 1, k === 'fuchs' ? 8 : 5);
    }
    if (k === 'drache') { const top = Math.round(cy - ry); set(cx - 3, top - 1, 6); set(cx - 3, top - 2, 6); set(cx + 2, top - 1, 6); set(cx + 2, top - 2, 6); }
    if (k === 'roboter') { const top = Math.round(cy - 4); set(cx, top - 1, 8); set(cx, top - 2, 8); set(cx, top - 3, Math.floor(t / 500) % 2 ? 6 : 2); }
    if (k === 'blob') { const top = Math.round(cy - ry); set(cx + 1, top, 1); set(cx + 2, top - 1, 1); }
    /* Füße */
    if (k !== 'geist') { rect(cx - 4, foot - (step ? 1 : 0), 2, 1, 8); rect(cx + 2, foot - (step ? 0 : walking ? 1 : 0), 2, 1, 8); }
    /* Gesicht */
    const ey = Math.round(cy - 1), lx = cx - 3, rxE = cx + 1, look = drag ? 0 : face > 0 ? 1 : 0;
    const blink = t > blinkAt && t < blinkAt + 140;
    if (sleeping || blink) { rect(lx, ey + 1, 2, 1, 4); rect(rxE, ey + 1, 2, 1, 4); }
    else if (k === 'roboter') { rect(lx, ey, 2, 2, 6); rect(rxE, ey, 2, 2, 6); }
    else { rect(lx, ey, 2, 2, 3); rect(rxE, ey, 2, 2, 3); set(lx + look, ey + 1, 4); set(rxE + look, ey + 1, 4); }
    if (k !== 'roboter') { set(lx - 1, ey + 2, 5); set(rxE + 2, ey + 2, 5); }
    if (dancing || now() - hopT < 600) { set(cx - 1, ey + 3, 4); set(cx, ey + 3, 4); }
    else if (!sleeping) set(cx - 0.5, ey + 3, 4);
    /* Umriss automatisch: leere Pixel neben Körper */
    const O = G.slice();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (G[y * N + x]) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const X = x + a, Y = y + b; return X >= 0 && Y >= 0 && X < N && Y < N && G[Y * N + X] && G[Y * N + X] !== 7; });
      if (nb) O[y * N + x] = 7;
    }
    /* Tanzen: obere Hälfte kippt mit dem Beat */
    const P = palette();
    g.clearRect(0, 0, N * S, N * S);
    const sh = Math.round(lean);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const c = O[y * N + x]; if (!c) continue;
      const off = y < cy ? sh : y < cy + 2 ? Math.sign(sh) * (Math.abs(sh) > 1 ? 1 : 0) : 0;
      g.fillStyle = P[c]; g.fillRect((x + off) * S, y * S, S, S);
    }
    return G;
  }

  /* ===== Sprechblase ===== */
  function say(text, ms = 3200, acts) {
    clearTimeout(bubbleTimer);
    $('bubbleT').replaceChildren(...[].concat(text).map(p => typeof p === 'string' ? document.createTextNode(p) : p));
    const a = $('bubbleA'); a.replaceChildren();
    for (const [label, fn, ghost] of acts || []) { const b = document.createElement('button'); b.textContent = label; if (ghost) b.className = 'ghost'; b.onclick = e => { e.stopPropagation(); fn(); }; a.appendChild(b); }
    bubble.hidden = false; bubble.style.animation = 'none'; void bubble.offsetWidth; bubble.style.animation = '';
    if (ms) bubbleTimer = setTimeout(() => { bubble.hidden = true; breakOpen = false; }, ms);
    document.body.dataset.say = typeof text === 'string' ? text : [].concat(text).map(x => x.textContent || x).join('');
  }
  const bold = t => { const b = document.createElement('b'); b.textContent = t; return b; };
  function fxText(t, cls, dx) {
    if (cfg.anim === 'aus') return;
    const e = document.createElement('i'); e.className = 'fx ' + (cls || ''); e.textContent = t;
    const r = petEl.getBoundingClientRect();
    e.style.left = (r.left + r.width / 2 + (Math.random() * 30 - 15)) + 'px'; e.style.top = (r.top + 8) + 'px';
    e.style.setProperty('--dx', (dx ?? (Math.random() * 40 - 20)) + 'px'); e.style.setProperty('--r', (Math.random() * 40 - 20) + 'deg');
    document.body.appendChild(e); setTimeout(() => e.remove(), 2600);
  }
  const LINES = () => [['Hey!'], ['Ich bin ', bold(cfg.name), '!'], ['Kitzelt!'], ['Noch ein Tab? Ich zähl mit.'], ['Dream. Design. Develop. ', bold('Dominate.')], ['Lass mich nicht allein mit den Cookies.'], ['Wenn du Musik anmachst, tanz ich.']];

  /* ===== Pausen-Erinnerung ===== */
  function checkBreak() {
    if (!cfg.brk || breakOpen || Date.now() < snoozeUntil) return;
    const min = Math.floor((Date.now() - sessionStart) / 60000);
    if (min < cfg.brk) return;
    breakOpen = true; hopT = now();
    say(['Du bist seit ', bold(min + ' Minuten'), ' am Stück dran. Kurz die Augen ausruhen?'], 0, [
      ['20 S PAUSE', () => restBreak()],
      ['SPÄTER', () => { snoozeUntil = Date.now() + 15 * 60000; breakOpen = false; bubble.hidden = true; say('Okay, in 15 Minuten frag ich nochmal.', 2600); }, true]
    ]);
  }
  function restBreak() {
    let n = 20;
    state = 'sleep'; stateT = now();
    const tick = () => {
      if (n <= 0) { breakOpen = false; sessionStart = Date.now(); snoozeUntil = 0; state = 'sit'; hopT = now(); say('Gut gemacht! Weiter geht’s.', 3000); return; }
      say(['Schau in die Ferne, ich pass auf. ', bold(String(n))], 0); n--; setTimeout(tick, 1000);
    };
    tick();
  }

  /* ===== Ereignisse vom Browser ===== */
  H.on('pet:cfg', c => {
    const kindChanged = c.kind !== cfg.kind;
    cfg = { ...cfg, ...c };
    document.body.classList.toggle('still', cfg.anim === 'aus');
    const p = hex(cfg.col[1]); document.documentElement.style.setProperty('--g', p.join(','));
    if (kindChanged) { hopT = now(); }
    document.body.dataset.kind = cfg.kind;
  });
  H.on('pet:audio', ([b, k]) => {
    bass = bass * 0.6 + b * 0.4;
    if (k) { kickAt = now(); kicks++; bounce = Math.min(10, bounce + 6 + b * 4); lean = lean >= 0 ? -2 : 2; }
  });
  H.on('pet:load', on => { loading = on; loadAt = now(); if (!on && sleepy) { sleepy = false; hopT = now(); if (Math.random() < 0.3) say('Fertig geladen!', 1800); } });
  H.on('pet:idle', s => {
    idle = Number(s) || 0;
    /* 5 Minuten nichts gedrückt = Pause gemacht, die Zeit am Stück fängt neu an */
    if (idle >= 300) { sessionStart = Date.now(); awayNoted = true; if (breakOpen && !bubble.querySelector('button')) { /* läuft gerade die 20-s-Pause */ } }
    else if (awayNoted && idle < 30) { awayNoted = false; hopT = now(); say(['Da bist du ja wieder!'], 2600); }
    checkBreak();
  });
  H.on('pet:say', t => say(String(t), 3000));

  /* ===== Maus: nur Figur und Blase fangen Klicks, der Rest klickt durch ===== */
  function hit(x, y) {
    if (!bubble.hidden) { const r = bubble.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true; }
    const r = spr.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
    const px = Math.floor((x - r.left) / S), py = Math.floor((y - r.top) / S);
    try { return g.getImageData(px * S + 1, py * S + 1, 1, 1).data[3] > 0; } catch { return true; }
  }
  addEventListener('mousemove', e => {
    const h = !!drag || hit(e.clientX, e.clientY);
    if (h !== over) { over = h; H.mouse(h); }
    if (drag) {
      const d = (e.screenX - drag.x) / Math.max(300, hostW - 250);
      fx = Math.min(1, Math.max(0, drag.fx + d)); target = fx; H.x(fx);
      if (Math.abs(e.screenX - drag.x) > 4) drag.moved = true;
    }
  });
  addEventListener('mouseleave', () => { if (!drag && over) { over = false; H.mouse(false); } });
  petEl.addEventListener('pointerdown', e => { if (e.button !== 0) return; drag = { x: e.screenX, fx, moved: false }; petEl.classList.add('drag'); petEl.setPointerCapture(e.pointerId); });
  petEl.addEventListener('pointerup', () => {
    if (!drag) return;
    const moved = drag.moved; drag = null; petEl.classList.remove('drag');
    if (moved) { say('Wiii!', 1400); hopT = now(); return; }
    hopT = now(); bounce = 9;
    if (state === 'sleep' && !breakOpen) { state = 'sit'; sleepy = false; say('Huch, ich bin wach!', 1800); return; }
    if (!breakOpen) { const l = LINES(); say(l[Math.floor(Math.random() * l.length)], 2600); }
  });
  petEl.addEventListener('dblclick', () => H.open());

  /* ===== Takt ===== */
  let last = now();
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const music = t - kickAt < 1600 || bass > 0.32;
    /* Zustand wählen: Tanzen > Schlafen (Laden lange oder weg) > Laufen/Sitzen */
    if (!breakOpen && !drag) {
      if (music) { if (state !== 'dance') { state = 'dance'; stateT = t; if (t - cool > 20000) { cool = t; say(Math.random() < 0.5 ? 'Bass!' : 'Mein Lied!', 1400); } } }
      else if ((loading && t - loadAt > 600) || idle >= 120) { if (state !== 'sleep') { state = 'sleep'; stateT = t; sleepy = true; } }
      else if (state === 'dance' || (state === 'sleep' && !loading && idle < 120)) { state = 'sit'; stateT = t; }
      if (state === 'sit' && t > nextWalk) { target = 0.15 + Math.random() * 0.8; state = 'walk'; stateT = t; }
      if (state === 'walk') {
        const sp = 70 / Math.max(300, hostW - 250) * dt;
        const d = target - fx;
        if (Math.abs(d) <= sp) { fx = target; state = 'sit'; nextWalk = t + 6000 + Math.random() * 10000; }
        else { fx += Math.sign(d) * sp; face = Math.sign(d); }
        H.x(fx);
      }
    }
    if (t > blinkAt + 160) blinkAt = t + 1800 + Math.random() * 3200;
    bounce *= Math.pow(0.002, dt); lean *= Math.pow(state === 'dance' ? 0.4 : 0.01, dt);
    const hop = Math.max(0, 1 - (t - hopT) / 450);
    const y = -(bounce + Math.sin(hop * Math.PI) * 14 + (cfg.kind === 'geist' ? 3 + Math.sin(t / 500) * 3 : 0));
    petEl.style.transform = `translateY(${y.toFixed(1)}px) scaleX(${face < 0 ? -1 : 1})`;
    petEl.querySelector('.shadow').style.transform = `scale(${(1 - Math.min(0.5, -y / 40)).toFixed(2)})`;
    if (state === 'dance' && t - lastNote > 520 && t - kickAt < 300) { lastNote = t; fxText(Math.random() < 0.5 ? '♪' : '♫'); }
    if (state === 'sleep' && t - lastZ > 1100) { lastZ = t; fxText('z', 'z', 18); }
    draw(t);
    document.body.dataset.state = state;
    requestAnimationFrame(frame);
  }
  H.width().then(w => { if (w) hostW = w; });
  setInterval(() => H.width().then(w => { if (w) hostW = w; }), 5000);
  H.x(fx);
  requestAnimationFrame(frame);
  setTimeout(() => say(['Hi! Ich bin ', bold(cfg.name), '.'], 2800), 900);
  window.__pet = { state: () => state, kicks: () => kicks, fx: () => fx, cfg: () => cfg, session: () => sessionStart, setSession: t => { sessionStart = t; } };
})();
