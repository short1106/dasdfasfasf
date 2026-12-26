/* Dulidan Web · main/kino-page.js – Kino-Saal 3D im Tab (isolierte Welt 1346, geschlossenes Shadow DOM, nur createElement)
   Das echte Video der Seite läuft als Textur auf einer gebogenen Leinwand in einem dunklen Saal: Vorhänge, ansteigende
   Sitzreihen, Deckenlichter, Leinwand-Licht färbt den Raum. Wer im Zusammen-Raum ist, sitzt als Silhouette mit Namen
   in den Reihen vor dir. Popcorn (P/Eimer) fliegt im Bogen Richtung Leinwand und landet auf dem Boden – bei allen.
   Ton und Gleichtakt bleiben beim Video der Seite (Zusammen-Agent). Aufbau: Ebene · Szene (Mathe, Netze, Shader) · Popcorn
   · Leiste · Schleife · __dwK (members, pop, drain, stop) */
(function () {
  if (window.__dwK) window.__dwK.stop();
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const queue = [];
  let alive = true, members = [], raf = 0;

  /* ---------- Video der Seite: das größte, das Bild hat ---------- */
  const pickVideo = () => [...document.querySelectorAll('video')].filter(v => v.readyState >= 1 && v.videoWidth).sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0] || document.querySelector('video');
  let video = pickVideo();

  /* ---------- Ebene ---------- */
  const host = el('dulidan-kino');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:block';
  const root = host.attachShadow({ mode: 'closed' });
  const css = el('style');
  css.textContent = `
  :host{all:initial}
  .k{position:fixed;inset:0;background:#000;overflow:hidden;font:13px/1.3 "Space Grotesk","Segoe UI",system-ui,sans-serif;color:#efeaf7;animation:open 1.4s cubic-bezier(.2,.9,.2,1) both}
  @keyframes open{0%{clip-path:inset(49.5% 0 49.5% 0);filter:brightness(3)}45%{clip-path:inset(49.5% 0 49.5% 0)}100%{clip-path:inset(0);filter:none}}
  canvas{position:absolute;inset:0;width:100%;height:100%}
  .bar{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:999px;background:rgba(10,6,16,.72);border:1px solid rgba(255,122,230,.3);backdrop-filter:blur(8px);transition:opacity .5s}
  .k.idle .bar,.k.idle .top{opacity:0}
  .bar button{all:unset;cursor:pointer;height:34px;padding:0 14px;border-radius:999px;font:700 11px "JetBrains Mono",monospace;letter-spacing:.12em;background:rgba(255,255,255,.07);display:flex;align-items:center;gap:7px}
  .bar button:hover{background:rgba(255,122,230,.25)}
  .bar .pop{background:linear-gradient(135deg,#ffcf5a,#ff7ae6);color:#1a0d12}
  .bar .pop:active{transform:scale(.94)}
  .time{font:600 11px "JetBrains Mono",monospace;color:#a49cb6;min-width:92px;text-align:center}
  .seek{width:260px;height:5px;border-radius:5px;background:rgba(255,255,255,.12);cursor:pointer;position:relative}
  .seek i{position:absolute;left:0;top:0;bottom:0;border-radius:5px;background:linear-gradient(90deg,#8122b5,#ff7ae6)}
  .top{position:absolute;left:24px;top:20px;display:flex;flex-direction:column;gap:4px;transition:opacity .5s}
  .top b{font-size:11px;letter-spacing:.32em;color:#ff7ae6;font-family:"JetBrains Mono",monospace}
  .top span{font-size:15px;max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .seats{font:600 10.5px "JetBrains Mono",monospace;color:#a49cb6;letter-spacing:.1em}
  .note{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);font:700 13px "JetBrains Mono",monospace;letter-spacing:.2em;color:#ffcf5a;text-align:center;opacity:0;transition:opacity .4s}
  .note.on{opacity:1}`;
  const wrap = el('div', 'k');
  const cv = el('canvas'), lab = el('canvas');
  const top = el('div', 'top'); const ttl = el('span'); const seats = el('div', 'seats');
  top.append(el('b', '', 'DULIDAN KINO'), ttl, seats);
  const bar = el('div', 'bar');
  const playB = el('button', '', '❚❚'), seek = el('div', 'seek'), fillS = el('i'), time = el('div', 'time', '0:00'), popB = el('button', 'pop', 'POPCORN · P'), exitB = el('button', '', 'ESC');
  seek.append(fillS); bar.append(playB, seek, time, popB, exitB);
  const note = el('div', 'note');
  wrap.append(cv, lab, top, bar, note); root.append(css, wrap);
  document.documentElement.append(host);
  const say = (t, ms = 2600) => { note.textContent = t; note.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => note.classList.remove('on'), ms); };

  /* ---------- Mathe ---------- */
  const persp = (f, a, n, fa) => { const t = 1 / Math.tan(f / 2); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const look = (e, c) => { const z = norm(sub(e, c)), x = norm(cross([0, 1, 0], z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]; };
  const mul = (a, b) => { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; };
  const proj = (m, p) => { const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return w > 0.1 ? [x / w, y / w, w] : null; };

  /* ---------- WebGL ---------- */
  const gl = cv.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) { say('KEIN WEBGL'); }
  const sh = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); } gl.linkProgram(p); return p; };
  /* Raum: Position, Farbe, Art (0 Wand/Boden, 1 Vorhang, 2 Sitz, 3 Deckenlicht) */
  const P_ROOM = sh(`attribute vec3 p;attribute vec3 c;attribute float k;uniform mat4 M;varying vec3 vc;varying vec3 vp;varying float vk;
    void main(){vc=c;vp=p;vk=k;gl_Position=M*vec4(p,1.);}`,
    `precision mediump float;varying vec3 vc;varying vec3 vp;varying float vk;uniform vec3 L;uniform float T;uniform float D;
    void main(){vec3 col=vc;
      if(vk>.5&&vk<1.5){float f=.55+.45*sin(vp.z*5.5+sin(vp.y*1.3)*.6);col*=f;}
      if(vk>2.5){gl_FragColor=vec4(vc*(.7+.3*sin(T*2.+vp.x)),1.);return;}
      float toScreen=clamp(1.-(vp.z+12.)/26.,0.,1.);
      float lit=.05+toScreen*.9;
      col=col*(lit*L*1.6+.04)+vc*D*.35;
      gl_FragColor=vec4(col,1.);}`);
  /* Leinwand: gebogen, Video als Textur, weicher Rand, Glühen */
  const P_SCR = sh(`attribute vec3 p;attribute vec2 u;uniform mat4 M;varying vec2 vu;void main(){vu=u;gl_Position=M*vec4(p,1.);}`,
    `precision mediump float;varying vec2 vu;uniform sampler2D V;uniform float H;uniform float T;
    void main(){vec3 c=H>.5?texture2D(V,vec2(vu.x,1.-vu.y)).rgb:vec3(.05,.03,.08)+.04*sin(vu.y*300.+T*30.);
      vec2 e=min(vu,1.-vu);float edge=smoothstep(0.,.012,min(e.x,e.y*1.6));
      gl_FragColor=vec4(c*edge,1.);}`);
  /* Silhouetten und Popcorn als Punkte */
  const P_PT = sh(`attribute vec3 p;attribute vec3 c;attribute float s;uniform mat4 M;uniform float S;varying vec3 vc;varying float vs;
    void main(){vc=c;vs=s;vec4 q=M*vec4(p,1.);gl_Position=q;gl_PointSize=abs(s)*S/q.w;}`,
    `precision mediump float;varying vec3 vc;varying float vs;uniform vec3 L;
    void main(){vec2 q=gl_PointCoord*2.-1.;
      if(vs<0.){ /* Silhouette: Kopf + Schultern, Rand in Mitgliedsfarbe */
        float head=length(vec2(q.x,q.y+.35))-.32;float sh=max(abs(q.x)-.85,q.y<.15?1.:-(q.y-.15)) ;sh=length(max(vec2(abs(q.x)-.62,.22-q.y),0.))-.28;
        float d=min(head,sh);if(d>0.)discard;float rim=smoothstep(-.12,0.,d);
        gl_FragColor=vec4(mix(vec3(.02,.015,.03)+L*.05,vc,rim*.9),1.);return;}
      float r=length(q);if(r>1.)discard;float bump=.75+.25*sin(q.x*7.)*sin(q.y*6.);
      gl_FragColor=vec4(vc*bump*(1.-r*.35),1.);}`);

  const buf = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; };
  /* Raum bauen: Quader und Flächen in ein Netz (7 Werte je Ecke) */
  const R = [];
  const quad = (a, b, c, d, col, k) => { for (const v of [a, b, c, a, c, d]) R.push(v[0], v[1], v[2], col[0], col[1], col[2], k); };
  const box = (x, y, z, w, h, dd, col, k = 2) => {
    const X = [x - w / 2, x + w / 2], Y = [y, y + h], Z = [z - dd / 2, z + dd / 2];
    const s = (i, j, l) => [X[i], Y[j], Z[l]], sh2 = (c, f) => c.map(v => v * f);
    quad(s(0, 0, 1), s(1, 0, 1), s(1, 1, 1), s(0, 1, 1), sh2(col, 1), k);
    quad(s(1, 0, 0), s(0, 0, 0), s(0, 1, 0), s(1, 1, 0), sh2(col, .7), k);
    quad(s(0, 1, 1), s(1, 1, 1), s(1, 1, 0), s(0, 1, 0), sh2(col, 1.25), k);
    quad(s(0, 0, 0), s(0, 0, 1), s(0, 1, 1), s(0, 1, 0), sh2(col, .8), k);
    quad(s(1, 0, 1), s(1, 0, 0), s(1, 1, 0), s(1, 1, 1), sh2(col, .8), k);
  };
  /* Boden: Stufen, je Reihe 0,45 höher */
  const ROWS = 7, SEATS = 12, rowZ = r => -1 + r * 1.9, rowY = r => -3.2 + Math.max(0, r) * 0.45;
  quad([-14, -3.2, -12], [14, -3.2, -12], [14, -3.2, -1.95], [-14, -3.2, -1.95], [.16, .05, .09], 0);
  for (let r = 0; r < ROWS; r++) {
    const z0 = rowZ(r) - .95, z1 = rowZ(r) + .95, y = rowY(r);
    quad([-14, y, z1], [14, y, z1], [14, y, z0], [-14, y, z0], [.14, .045, .08], 0);
    if (r) quad([-14, rowY(r - 1), z0], [14, rowY(r - 1), z0], [14, y, z0], [-14, y, z0], [.1, .03, .06], 0);
    /* Leuchtstreifen an jeder Stufe */
    quad([-14, y + .01, z0 + .04], [14, y + .01, z0 + .04], [14, y + .01, z0], [-14, y + .01, z0], [.9, .25, .75], 3);
    for (let s = 0; s < SEATS; s++) {
      const x = (s - (SEATS - 1) / 2) * 1.15 + (s >= SEATS / 2 ? .9 : -.9);
      box(x, y, rowZ(r) + .1, .95, .55, .8, [.38, .06, .14]);
      box(x, y + .55, rowZ(r) + .5, .95, .85, .2, [.42, .07, .16]);
    }
  }
  /* Wände mit Vorhängen, Decke, Rückwand um die Leinwand */
  quad([-14, -3.2, -12], [-14, -3.2, 14], [-14, 9, 14], [-14, 9, -12], [.45, .05, .12], 1);
  quad([14, -3.2, 14], [14, -3.2, -12], [14, 9, -12], [14, 9, 14], [.45, .05, .12], 1);
  quad([-14, 9, -12], [-14, 9, 14], [14, 9, 14], [14, 9, -12], [.05, .02, .05], 0);
  quad([-14, -3.2, -12.2], [14, -3.2, -12.2], [14, 9, -12.2], [-14, 9, -12.2], [.08, .02, .05], 0);
  for (let i = 0; i < 9; i++) for (const sx of [-1, 1]) box(sx * 13.9, 7.6, -9 + i * 2.6, .1, .08, .4, [1, .8, .55], 3);
  const roomN = R.length / 7, roomB = buf(R);
  /* Leinwand: 40 Spalten, leicht gebogen */
  const SW = 19, SH0 = 0.4;
  let SH = SW * 9 / 16, scrB = null, scrN = 0;
  const buildScreen = () => {
    const S = [], cols = 40;
    for (let i = 0; i < cols; i++) for (const [a, b] of [[i, 0], [i + 1, 0], [i + 1, 1], [i, 0], [i + 1, 1], [i, 1]]) {
      const u = a / cols, x = (u - .5) * SW;
      S.push(x, SH0 + (b - .5) * SH, -11.6 + x * x * .012, u, b);
    }
    scrN = S.length / 5; scrB = buf(S);
  };
  buildScreen();
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  let hasTex = false, texErr = false;
  /* Raumlicht = mittlere Farbe der Leinwand (kleines Abbild, 4× pro Sekunde) */
  const tiny = document.createElement('canvas'); tiny.width = 8; tiny.height = 5;
  const tctx = tiny.getContext('2d', { willReadFrequently: true });
  let light = [.3, .25, .35], lightT = 0;

  /* ---------- Plätze ---------- */
  const ME = { r: 3, s: 5 };
  const seatPos = (r, s) => [(s - (SEATS - 1) / 2) * 1.15 + (s >= SEATS / 2 ? .9 : -.9), rowY(r) + 1.05, rowZ(r) + .3];
  /* andere Mitglieder: Reihen vor mir, nahe der Mitte, fester Platz je Name */
  const SPOTS = [[2, 6], [2, 4], [1, 5], [1, 7], [2, 3], [0, 6], [1, 4], [2, 8], [0, 4], [1, 2]];
  const placeOf = m => { const i = members.filter(x => !x.me).indexOf(m); return SPOTS[i % SPOTS.length]; };
  const cam = () => { const p = seatPos(ME.r, ME.s); return [p[0], p[1] + .55, p[2] + .25]; };

  /* ---------- Popcorn ---------- */
  const corns = [];
  function throwCorn(from, color, n) {
    for (let i = 0; i < n; i++) {
      const a = (Math.random() - .5) * .9;
      corns.push({ p: [from[0] + (Math.random() - .5) * .4, from[1], from[2]], v: [Math.sin(a) * 3 + (Math.random() - .5), 4 + Math.random() * 3.5, -5 - Math.random() * 5],
        c: Math.random() < .2 ? color : [1, .93 + Math.random() * .07, .7 + Math.random() * .2], s: .12 + Math.random() * .06, rest: 0, born: performance.now() });
    }
    if (corns.length > 900) corns.splice(0, corns.length - 900);
  }
  const floorAt = z => { if (z < -1.95) return -3.2; const r = Math.max(0, Math.min(ROWS - 1, Math.round((z + 1) / 1.9))); return rowY(r); };
  function stepCorn(dt) {
    for (const c of corns) {
      if (c.rest) continue;
      c.v[1] -= 9.8 * dt;
      for (let k = 0; k < 3; k++) c.p[k] += c.v[k] * dt;
      const f = floorAt(c.p[2]);
      if (c.p[1] < f + .06) { c.p[1] = f + .06; if (Math.abs(c.v[1]) > 2) { c.v[1] *= -.35; c.v[0] *= .6; c.v[2] *= .6; } else c.rest = performance.now(); }
      if (c.p[2] < -11.4) { c.p[2] = -11.4; c.v[2] *= -.3; }
    }
    const now = performance.now();
    for (let i = corns.length - 1; i >= 0; i--) if (corns[i].rest && now - corns[i].rest > 25000) corns.splice(i, 1);
  }
  let popped = 0;
  function myPop() {
    const p = cam(); throwCorn([p[0] + .3, p[1] - .4, p[2] - .3], [1, .48, .9], 14); popped++;
    queue.push({ pop: 14 }); popB.animate([{ transform: 'scale(.85)' }, { transform: 'scale(1.08)' }, { transform: 'none' }], { duration: 380 });
  }

  /* ---------- Leiste ---------- */
  const fmt = s => (s = Math.max(0, Math.floor(s || 0)), Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'));
  playB.onclick = () => { if (!video) return; video.paused ? video.play().catch(() => {}) : video.pause(); };
  seek.onclick = e => { if (!video || !isFinite(video.duration)) return; const r = seek.getBoundingClientRect(); video.currentTime = (e.clientX - r.left) / r.width * video.duration; };
  popB.onclick = myPop;
  exitB.onclick = () => { queue.push({ exit: 1 }); api.stop(); };
  let idleT = 0; const wake = () => { wrap.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => wrap.classList.add('idle'), 2600); };
  let mx = 0, my = 0;
  const onMove = e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; wake(); };
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); queue.push({ exit: 1 }); api.stop(); }
    else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); e.stopPropagation(); myPop(); }
    else if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); playB.onclick(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); if (video) video.currentTime += e.key === 'ArrowRight' ? 5 : -5; }
    wake();
  };
  addEventListener('pointermove', onMove, true); addEventListener('keydown', onKey, true);
  /* Esc im Vollbild schluckt Chromium selbst (beendet nur das Vollbild): dann auch den Saal schließen */
  let wasFull = false;
  const onFs = () => { if (document.fullscreenElement) wasFull = true; else if (wasFull) { queue.push({ exit: 1 }); api.stop(); } };
  document.addEventListener('fullscreenchange', onFs);
  wake();

  /* ---------- Schleife ---------- */
  let last = performance.now(), t0 = last;
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr)) { cv.width = lab.width = Math.round(W * dpr); cv.height = lab.height = Math.round(H * dpr); }
    if (!video || !video.isConnected) video = pickVideo();
    /* Video → Textur (fremde Videos ohne Freigabe: Rauschen statt Bild) */
    if (video && video.readyState >= 2 && !texErr) {
      try {
        gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video); hasTex = true;
        const a = video.videoWidth / video.videoHeight;
        if (a && Math.abs(SW / a - SH) > .05) { SH = Math.min(11, SW / a); buildScreen(); }
        if (now - lightT > 250) { lightT = now; tctx.drawImage(video, 0, 0, 8, 5); const d = tctx.getImageData(0, 0, 8, 5).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4 * 255; light = light.map((v, i) => v + ([r, g, b][i] / n - v) * .5); }
      } catch { texErr = true; hasTex = false; say('DIESES VIDEO DARF NICHT AUF DIE LEINWAND – TON LÄUFT WEITER', 5000); }
    }
    const lum = (light[0] + light[1] + light[2]) / 3;
    stepCorn(dt);
    const e = cam(), tgt = [mx * 6, SH0 + my * -2.5, -11.6];
    e[0] += mx * .5; e[1] -= my * .25;
    const V = look(e, tgt), Pm = persp(.92, W / H, .05, 80), M = mul(Pm, V);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const T = (now - t0) / 1000;
    /* Raum */
    gl.useProgram(P_ROOM); gl.bindBuffer(gl.ARRAY_BUFFER, roomB);
    const at = (p, n, size, off, stride) => { const l = gl.getAttribLocation(p, n); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, off * 4); };
    at(P_ROOM, 'p', 3, 0, 7); at(P_ROOM, 'c', 3, 3, 7); at(P_ROOM, 'k', 1, 6, 7);
    gl.uniformMatrix4fv(gl.getUniformLocation(P_ROOM, 'M'), false, M);
    gl.uniform3fv(gl.getUniformLocation(P_ROOM, 'L'), light.map(v => .25 + v * .9));
    gl.uniform1f(gl.getUniformLocation(P_ROOM, 'T'), T);
    gl.uniform1f(gl.getUniformLocation(P_ROOM, 'D'), video && !video.paused ? .15 : .9);   /* Pause = Saallicht an */
    gl.drawArrays(gl.TRIANGLES, 0, roomN);
    /* Leinwand */
    gl.useProgram(P_SCR); gl.bindBuffer(gl.ARRAY_BUFFER, scrB);
    at(P_SCR, 'p', 3, 0, 5); at(P_SCR, 'u', 2, 3, 5);
    gl.uniformMatrix4fv(gl.getUniformLocation(P_SCR, 'M'), false, M);
    gl.uniform1f(gl.getUniformLocation(P_SCR, 'H'), hasTex ? 1 : 0); gl.uniform1f(gl.getUniformLocation(P_SCR, 'T'), T);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(gl.getUniformLocation(P_SCR, 'V'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, scrN);
    /* Silhouetten + Popcorn */
    const pts = [];
    const others = members.filter(m => !m.me);
    for (const m of others) { const [r, s] = placeOf(m); const p = seatPos(r, s); const c = hex(m.color); pts.push(p[0], p[1] + .15, p[2], c[0], c[1], c[2], -1.9); }
    for (const c of corns) pts.push(c.p[0], c.p[1], c.p[2], c.c[0] * (.4 + lum), c.c[1] * (.4 + lum), c.c[2] * (.4 + lum), c.s);
    if (pts.length) {
      const pb = buf(pts);
      gl.useProgram(P_PT); at(P_PT, 'p', 3, 0, 7); at(P_PT, 'c', 3, 3, 7); at(P_PT, 's', 1, 6, 7);
      gl.uniformMatrix4fv(gl.getUniformLocation(P_PT, 'M'), false, M);
      gl.uniform1f(gl.getUniformLocation(P_PT, 'S'), cv.height * .9);
      gl.uniform3fv(gl.getUniformLocation(P_PT, 'L'), light);
      gl.drawArrays(gl.POINTS, 0, pts.length / 7);
      gl.deleteBuffer(pb);
    }
    /* Namen über den Silhouetten */
    const c2 = lab.getContext('2d'); c2.setTransform(dpr, 0, 0, dpr, 0, 0); c2.clearRect(0, 0, W, H);
    c2.font = '700 11px "JetBrains Mono",monospace'; c2.textAlign = 'center';
    for (const m of others) { const [r, s] = placeOf(m); const p = seatPos(r, s); const q = proj(M, [p[0], p[1] + 1.15, p[2]]); if (!q) continue; const x = (q[0] + 1) / 2 * W, y = (1 - q[1]) / 2 * H; c2.fillStyle = m.color || '#ff7ae6'; c2.globalAlpha = .9; c2.fillText(m.name.toUpperCase(), x, y); }
    c2.globalAlpha = 1;
    /* Leiste */
    if (video) { playB.textContent = video.paused ? '▶' : '❚❚'; time.textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration); fillS.style.width = (isFinite(video.duration) && video.duration ? video.currentTime / video.duration * 100 : 0) + '%'; }
    host.dataset.state = JSON.stringify({ tex: hasTex, seats: others.length, corn: corns.length, rest: corns.filter(c => c.rest).length, popped, playing: !!(video && !video.paused) });
  }
  const hex = s => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(s || ''); return m ? [1, 2, 3].map(i => parseInt(m[i], 16) / 255) : [1, .48, .9]; };
  raf = requestAnimationFrame(frame);

  const api = window.__dwK = {
    members(list) {
      members = Array.isArray(list) ? list.slice(0, 12) : [];
      ttl.textContent = document.title.replace(/ - YouTube$/, '');
      const n = members.length;
      seats.textContent = n > 1 ? n + ' IM SAAL · ' + members.filter(m => !m.me).map(m => m.name).join(', ') : 'ALLEIN IM SAAL';
    },
    pop(o) {
      const m = members.find(x => x.name === o.name && !x.me);
      const from = m ? (([r, s]) => seatPos(r, s))(placeOf(m)) : [0, 2, 4];
      throwCorn([from[0], from[1] + .4, from[2]], hex(o.color), Math.min(30, o.n || 12));
    },
    drain() { const q = queue.splice(0); return q.length ? JSON.stringify(q) : ''; },
    stop() {
      if (!alive) return; alive = false; cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove, true); removeEventListener('keydown', onKey, true); document.removeEventListener('fullscreenchange', onFs);
      host.remove();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      setTimeout(() => { if (window.__dwK === api) window.__dwK = { drain: () => JSON.stringify([{ exit: 1 }]), stop() {}, members() {}, pop() {} }; }, 0);
    }
  };
  api.members([]);
  say(video ? 'WILLKOMMEN IM KINO · P = POPCORN · ESC = RAUS' : 'KEIN VIDEO AUF DIESER SEITE', 3200);
  /* Vollbild für den Saal (geht dank Nutzer-Geste vom Main aus) */
  document.documentElement.requestFullscreen?.().catch(() => {});
})();
