/* Dulidan Web · destroy-agent.js – Webseiten-Destruktor, läuft in der isolierten Welt 1345 der Seite (die Seite sieht nichts)
   Aufbau: geschlossenes Shadow DOM <dulidan-destroy> (nur createElement, wegen Trusted Types) · Canvas über der Seite für Spuren
   (Risse, Brandflecken, Einschusslöcher) · Partikel-Canvas (Funken, Feuer, Splitter, Hülsen) · Waffen Hammer / Flammenwerfer / MG / Laser
   · getroffene Elemente bekommen Schaden: wackeln, verkohlen, fallen mit Physik herunter · Ton per Web Audio · Neu laden stellt alles her
   API window.__dwD: start(), stop(), state() */
(() => {
  if (window.__dwD) { window.__dwD.start(); return; }
  const HOST = document.createElement('dulidan-destroy');
  HOST.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = HOST.attachShadow({ mode: 'closed' });
  const el = (t, css, txt) => { const e = document.createElement(t); if (css) e.style.cssText = css; if (txt != null) e.textContent = txt; return e; };
  const marks = el('canvas', 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none');
  const fx = el('canvas', 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none');
  const aim = el('div', 'position:fixed;inset:0;cursor:crosshair;pointer-events:auto');
  const bar = el('div', 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:flex;gap:6px;align-items:center;padding:7px;border-radius:16px;background:rgba(10,7,16,.9);border:1px solid rgba(255,122,230,.4);box-shadow:0 10px 40px rgba(0,0,0,.6),0 0 30px -8px #c020b8;font:700 11px/1 ui-monospace,Consolas,monospace;letter-spacing:.08em;color:#efeaf7;pointer-events:auto;user-select:none');
  const hud = el('div', 'position:fixed;right:18px;top:16px;padding:9px 14px;border-radius:12px;background:rgba(10,7,16,.85);border:1px solid rgba(255,122,230,.35);font:800 13px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.1em;color:#ff7ae6;text-align:right;pointer-events:none');
  root.append(marks, fx, aim, bar, hud);
  const W = [['hammer', 'HAMMER', '1'], ['fire', 'FLAMMENWERFER', '2'], ['mg', 'MG', '3'], ['laser', 'LASER', '4']];
  let weapon = 'hammer', on = false, down = false, mx = 0, my = 0, raf = 0, last = 0, shots = 0, lastShot = 0;
  const btns = {};
  for (const [k, n, key] of W) {
    const b = el('button', 'all:unset;cursor:pointer;padding:9px 12px;border-radius:11px;color:#a49cb6;transition:background .15s,color .15s', key + ' · ' + n);
    b.addEventListener('pointerdown', e => { e.stopPropagation(); setWeapon(k); });
    btns[k] = b; bar.append(b);
  }
  const quit = el('button', 'all:unset;cursor:pointer;padding:9px 12px;border-radius:11px;color:#efeaf7;background:rgba(255,255,255,.08)', 'ESC · FERTIG');
  quit.addEventListener('pointerdown', e => { e.stopPropagation(); stop(); });
  bar.append(quit);
  function setWeapon(k) { weapon = k; for (const [w, b] of Object.entries(btns)) { b.style.background = w === k ? 'linear-gradient(100deg,#8122b5,#c020b8)' : ''; b.style.color = w === k ? '#fff' : '#a49cb6'; } HOST.dataset.weapon = k; }

  /* ---------- Ton ---------- */
  let ac = null, noise = null;
  const audio = () => { if (!ac) { try { ac = new AudioContext(); const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noise = b; } catch {} } return ac; };
  function boom(kind) {
    const a = audio(); if (!a) return;
    const t = a.currentTime, g = a.createGain(); g.connect(a.destination);
    const n = a.createBufferSource(); n.buffer = noise; const f = a.createBiquadFilter(); n.connect(f); f.connect(g);
    if (kind === 'hammer') { f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(120, t + 0.25); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); const o = a.createOscillator(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2); const og = a.createGain(); og.gain.setValueAtTime(0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.connect(og); og.connect(a.destination); o.start(t); o.stop(t + 0.3); }
    else if (kind === 'mg') { f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 400; f.Q.value = 0.7; g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08); }
    else if (kind === 'laser') { const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1800, t); o.frequency.exponentialRampToValueAtTime(200, t + 0.18); const og = a.createGain(); og.gain.setValueAtTime(0.12, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(og); og.connect(a.destination); o.start(t); o.stop(t + 0.22); g.gain.value = 0; }
    else if (kind === 'fall') { f.type = 'lowpass'; f.frequency.value = 500; g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); }
    n.start(t); n.stop(t + 0.6);
  }
  let flame = null;
  function flameSound(onOff) {
    const a = audio(); if (!a) return;
    if (onOff && !flame) { const n = a.createBufferSource(); n.buffer = noise; n.loop = true; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; const g = a.createGain(); g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.35, a.currentTime + 0.1); n.connect(f); f.connect(g); g.connect(a.destination); n.start(); flame = { n, g }; }
    if (!onOff && flame) { const { n, g } = flame; flame = null; g.gain.setTargetAtTime(0.0001, a.currentTime, 0.08); n.stop(a.currentTime + 0.4); }
  }

  /* ---------- Spuren ---------- */
  let mg2 = null, fg = null, dpr = 1;
  function size() { dpr = Math.min(2, devicePixelRatio || 1); for (const c of [marks, fx]) { c.width = innerWidth * dpr; c.height = innerHeight * dpr; } mg2 = marks.getContext('2d'); fg = fx.getContext('2d'); mg2.setTransform(dpr, 0, 0, dpr, 0, 0); fg.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function crack(x, y) {
    const g = mg2, n = 7 + (Math.random() * 5 | 0);
    g.save(); g.strokeStyle = 'rgba(20,10,25,.85)'; g.lineWidth = 1.6; g.shadowColor = 'rgba(255,255,255,.5)'; g.shadowBlur = 1;
    for (let i = 0; i < n; i++) {
      let a = (i / n) * Math.PI * 2 + Math.random() * 0.5, px = x, py = y, len = 30 + Math.random() * 90;
      g.beginPath(); g.moveTo(px, py);
      for (let s = 0; s < 6; s++) { a += (Math.random() - 0.5) * 0.7; px += Math.cos(a) * len / 6; py += Math.sin(a) * len / 6; g.lineTo(px, py); if (Math.random() < 0.25) { g.moveTo(px, py); g.lineTo(px + Math.cos(a + 1) * 14, py + Math.sin(a + 1) * 14); g.moveTo(px, py); } }
      g.stroke();
    }
    g.fillStyle = 'rgba(15,8,20,.6)'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
    g.restore();
  }
  function hole(x, y) {
    const g = mg2, r = 3.2 + Math.random() * 1.6;
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 3.2); gr.addColorStop(0, 'rgba(0,0,0,.95)'); gr.addColorStop(0.32, 'rgba(10,6,12,.9)'); gr.addColorStop(0.36, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(60,40,50,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 3.2, 0, 7); g.fill();
  }
  function scorch(x, y) {
    const g = mg2, r = 26 + Math.random() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(15,6,2,.42)'); gr.addColorStop(0.5, 'rgba(50,20,5,.18)'); gr.addColorStop(1, 'rgba(60,25,5,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  function beamMark(x0, y0, x1, y1) { const g = mg2; g.save(); g.strokeStyle = 'rgba(30,8,25,.7)'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = 'rgba(255,140,60,.5)'; g.lineWidth = 1; g.stroke(); g.restore(); }

  /* ---------- Partikel ---------- */
  const P = [];
  const add = (x, y, vx, vy, life, kind, color, s = 3) => { if (P.length < 1400) P.push({ x, y, vx, vy, life, max: life, kind, color, s }); };
  function burst(x, y, n, kind) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (kind === 'chip' ? 3 : 5) * (0.4 + Math.random());
      add(x, y, Math.cos(a) * v, Math.sin(a) * v - 2, 30 + Math.random() * 30, kind, kind === 'spark' ? (Math.random() < 0.5 ? '#ffe27a' : '#ff7ae6') : ['#d8d0e6', '#8a83a0', '#efeaf7'][i % 3], kind === 'chip' ? 2 + Math.random() * 4 : 2);
    }
  }
  let shake = 0;
  function step(t) {
    raf = requestAnimationFrame(step);
    const dt = Math.min(3, (t - (last || t)) / 16.7); last = t;
    if (down && weapon === 'fire') {
      const a0 = Math.atan2(my - innerHeight, mx - innerWidth / 2);
      for (let i = 0; i < 7; i++) { const a = a0 + Math.PI + (Math.random() - 0.5) * 0.35, v = 6 + Math.random() * 5; add(mx, my, Math.cos(a) * v * 0.25 + (Math.random() - .5) * 2, Math.sin(a) * v * 0.25 - 1.5 - Math.random() * 2, 22 + Math.random() * 18, 'fire', '', 10 + Math.random() * 12); }
      if (Math.random() < 0.35) { scorch(mx + (Math.random() - 0.5) * 30, my + (Math.random() - 0.5) * 30); damage(mx, my, 0.06, 'burn'); }
    }
    /* Feuerrate nach Zeit, nicht nach Bildern: auch bei ruckelnder Seite ~14 Schuss pro Sekunde */
    if (down && weapon === 'mg') { if (!lastShot) lastShot = t - 70; let n = 0; while (t - lastShot >= 70 && n++ < 4) { lastShot += 70; fire(mx + (Math.random() - 0.5) * 22, my + (Math.random() - 0.5) * 22); } if (t - lastShot > 300) lastShot = t; }
    fg.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.life -= dt;
      if (p.life <= 0) { P.splice(i, 1); continue; }
      const k = p.life / p.max;
      if (p.kind === 'fire') { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 0.08 * dt; p.s *= 1 + 0.02 * dt; const c = k > 0.6 ? `rgba(255,${200 + 55 * k | 0},120,${k})` : k > 0.3 ? `rgba(255,${90 + 150 * k | 0},20,${k})` : `rgba(80,40,40,${k * 0.6})`; fg.globalCompositeOperation = k > 0.3 ? 'lighter' : 'source-over'; fg.fillStyle = c; fg.beginPath(); fg.arc(p.x, p.y, p.s, 0, 7); fg.fill(); continue; }
      p.vy += 0.25 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      fg.globalCompositeOperation = p.kind === 'spark' ? 'lighter' : 'source-over';
      fg.globalAlpha = Math.min(1, k * 1.5); fg.fillStyle = p.color;
      if (p.kind === 'shell') { fg.save(); fg.translate(p.x, p.y); fg.rotate(p.life * 0.4); fg.fillStyle = '#e2b04a'; fg.fillRect(-1.5, -4, 3, 8); fg.restore(); }
      else fg.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      fg.globalAlpha = 1;
    }
    fg.globalCompositeOperation = 'source-over';
    if (laser) { const k = (laser.until - t) / 140; if (k <= 0) laser = null; else { fg.save(); fg.globalCompositeOperation = 'lighter'; fg.strokeStyle = `rgba(255,80,210,${k})`; fg.lineWidth = 9 * k; fg.shadowColor = '#ff7ae6'; fg.shadowBlur = 24; fg.beginPath(); fg.moveTo(laser.x0, laser.y0); fg.lineTo(laser.x1, laser.y1); fg.stroke(); fg.strokeStyle = `rgba(255,255,255,${k})`; fg.lineWidth = 2; fg.stroke(); fg.restore(); } }
    /* nur den Inhalt (body) wackeln lassen; die Ebene hängt an <html>, sonst würde sie mitverschoben und verlöre die Maus */
    const sb = document.body;
    if (sb && shake > 0.2) { shake *= 0.82; sb.style.translate = `${(Math.random() - 0.5) * shake}px ${(Math.random() - 0.5) * shake}px`; }
    else if (shake) { shake = 0; if (sb) sb.style.translate = ''; }
    hud.replaceChildren(el('div', '', 'ZERSTÖRUNG ' + Math.min(100, Math.round(score())) + ' %'), el('div', 'font-size:10px;color:#a49cb6;margin-top:3px', fallen + ' ELEMENTE GEFALLEN · ' + shots + ' TREFFER'));
    HOST.dataset.state = JSON.stringify({ weapon, shots, fallen, damaged: hurt.size });
  }
  let laser = null;
  function fire(x, y) { shots++; hole(x, y); burst(x, y, 5, 'spark'); add(innerWidth - 60, innerHeight - 30, -2 - Math.random() * 3, -5 - Math.random() * 3, 50, 'shell', '#e2b04a'); boom('mg'); shake = Math.max(shake, 3); damage(x, y, 0.13, 'hit'); }

  /* ---------- Schaden an echten Elementen ---------- */
  const hurt = new Map(); let fallen = 0;
  const score = () => shots * 0.15 + fallen * 4 + hurt.size * 0.6;
  function target(x, y) {
    /* nicht kurz ausblenden: das würde einen gehaltenen Mausklick abbrechen (pointerleave) */
    let e = document.elementsFromPoint(x, y).find(n => n !== HOST && !HOST.contains(n));
    while (e && e !== document.body && e !== document.documentElement) {
      const r = e.getBoundingClientRect();
      if (r.width * r.height < innerWidth * innerHeight * 0.45 && r.width > 8 && r.height > 8) return e;
      e = e.parentElement;
    }
    return null;
  }
  function damage(x, y, amount, how) {
    const e = target(x, y); if (!e) return;
    const d = (hurt.get(e) || 0) + amount; hurt.set(e, d);
    if (how === 'burn') e.style.filter = `sepia(${Math.min(1, d)}) brightness(${Math.max(0.25, 1 - d * 0.7)}) contrast(1.2)`;
    else if (d < 1) e.animate([{ transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${(Math.random() - 0.5) * 8}px,${(Math.random() - 0.5) * 6}px) rotate(${(Math.random() - 0.5) * 4 * d}deg)` }, { transform: `rotate(${(Math.random() - 0.5) * 3 * d}deg)` }], { duration: 220, fill: 'forwards' });
    if (d >= 1 && !e.dataset.dwFallen) drop(e);
  }
  function drop(e) {
    e.dataset.dwFallen = '1'; fallen++;
    const r = e.getBoundingClientRect(), rot = (Math.random() - 0.5) * 70, dx = (Math.random() - 0.5) * 240;
    burst(r.left + r.width / 2, r.top + r.height / 2, 24, 'chip'); boom('fall');
    e.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${dx * 0.3}px,-24px) rotate(${rot * 0.2}deg)`, opacity: 1, offset: 0.15 }, { transform: `translate(${dx}px,${innerHeight - r.top + 200}px) rotate(${rot}deg)`, opacity: 1 }], { duration: 1100 + Math.random() * 400, easing: 'cubic-bezier(.45,0,.9,.6)', fill: 'forwards' });
  }

  /* ---------- Eingabe ---------- */
  aim.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    down = true; mx = e.clientX; my = e.clientY; audio();
    try { aim.setPointerCapture(e.pointerId); } catch {}
    if (ac && ac.state === 'suspended') ac.resume();
    if (weapon === 'hammer') { crack(mx, my); burst(mx, my, 18, 'chip'); boom('hammer'); shake = 14; shots++; damage(mx, my, 0.5, 'hit'); }
    else if (weapon === 'mg') { lastShot = 0; }
    else if (weapon === 'fire') flameSound(true);
    else if (weapon === 'laser') { const x0 = innerWidth / 2, y0 = innerHeight + 10; laser = { x0, y0, x1: mx, y1: my, until: performance.now() + 140 }; beamMark(mx - 40, my + 6, mx + 40, my - 6); burst(mx, my, 14, 'spark'); boom('laser'); shots++; shake = 5; for (let i = -2; i <= 2; i++) damage(mx + i * 18, my, 0.35, 'hit'); }
  });
  aim.addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; });
  const up = () => { down = false; flameSound(false); };
  aim.addEventListener('pointerup', up); aim.addEventListener('lostpointercapture', up);
  aim.addEventListener('wheel', e => { scrollBy(0, e.deltaY); }, { passive: true });
  const keys = e => {
    if (!on) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
    const w = W.find(x => x[2] === e.key); if (w) { e.preventDefault(); setWeapon(w[0]); }
  };

  function start() {
    if (on) return; on = true;
    document.documentElement.appendChild(HOST);
    size(); setWeapon(weapon);
    addEventListener('resize', size); addEventListener('keydown', keys, true);
    last = 0; raf = requestAnimationFrame(step);
  }
  /* Spuren und Schäden bleiben bis zum Neuladen, nur das Werkzeug geht weg */
  function stop() {
    if (!on) return; on = false; up();
    aim.style.display = 'none'; bar.style.display = 'none'; hud.style.opacity = '.55';
    removeEventListener('keydown', keys, true);
    setTimeout(() => { if (!on) { cancelAnimationFrame(raf); fg.clearRect(0, 0, innerWidth, innerHeight); } }, 1500);
    HOST.dataset.stopped = '1';
  }
  const _start = start;
  window.__dwD = { start: () => { aim.style.display = ''; bar.style.display = 'flex'; hud.style.opacity = '1'; delete HOST.dataset.stopped; _start(); }, stop, state: () => ({ on, weapon, shots, fallen, damaged: hurt.size }) };
  start();
})();
