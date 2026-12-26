/* Dulidan Maps · street.js – Straßenbilder über Panoramax (freie, offene Straßenfotos, gemeinschaftlich wie OSM)
   Abdeckung als Vektorkacheln direkt von api.panoramax.xyz, Bildsuche über den App-Proxy (STAC /api/search).
   360°-Bilder laufen in einem kleinen WebGL-Betrachter (Kugel-Projektion); verweigert der Bildserver CORS, wird
   das Bild ohne WebGL zum Ziehen gezeigt.
   Aufbau: Betrachter · Suche · Modul */

const API = 'https://api.panoramax.xyz/api';

/* ===================== Betrachter ===================== */
const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `precision mediump float;uniform sampler2D T;uniform vec2 R;uniform float yaw,pitch,fov;
void main(){vec2 p=gl_FragCoord.xy/R*2.-1.;p.x*=R.x/R.y;float f=tan(fov*.5);vec3 d=normalize(vec3(p.x*f,p.y*f,-1.));
float cp=cos(pitch),sp=sin(pitch);d=vec3(d.x,d.y*cp-d.z*sp,d.y*sp+d.z*cp);float cy=cos(yaw),sy=sin(yaw);d=vec3(d.x*cy+d.z*sy,d.y,-d.x*sy+d.z*cy);
float lon=atan(d.x,-d.z),lat=asin(clamp(d.y,-1.,1.));gl_FragColor=texture2D(T,vec2(lon/6.2831853+.5,.5-lat/3.1415927));}`;

function viewer(h, onClose, onStep) {
  const cv = h('canvas', { class: 'sv-gl' });
  const flat = h('div', { class: 'sv-flat' });
  const meta = h('div', { class: 'sv-meta mono' });
  const prev = h('button', { class: 'sv-nav l', 'aria-label': 'Vorheriges Bild', onclick: () => onStep('prev') }, '‹');
  const next = h('button', { class: 'sv-nav r', 'aria-label': 'Nächstes Bild', onclick: () => onStep('next') }, '›');
  const root = h('div', { class: 'sv', id: 'sv', hidden: '' }, cv, flat, h('div', { class: 'sv-scan' }), prev, next,
    h('div', { class: 'sv-top' }, h('span', { class: 'tag mono' }, '// STRASSENBILD · PANORAMAX'), meta, h('button', { class: 'x sv-x', 'aria-label': 'Schließen', onclick: () => onClose() }, '×')));
  document.body.append(root);
  let gl = null, prog = null, tex = null, U = {}, yaw = 0, pitch = 0, fov = 1.5, raf = 0, drag = null, mode = 'gl';
  function initGL() {
    gl = cv.getContext('webgl', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) return false;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (const k of ['R', 'yaw', 'pitch', 'fov']) U[k] = gl.getUniformLocation(prog, k);
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return true;
  }
  const frame = () => {
    if (mode === 'gl' && gl) {
      const w = cv.clientWidth * devicePixelRatio, hh = cv.clientHeight * devicePixelRatio;
      if (cv.width !== w) { cv.width = w; cv.height = hh; }
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(U.R, cv.width, cv.height); gl.uniform1f(U.yaw, yaw); gl.uniform1f(U.pitch, pitch); gl.uniform1f(U.fov, fov);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else flat.style.backgroundPosition = `${(-yaw / (Math.PI * 2)) * 100}% ${50 + pitch * 40}%`;
    raf = requestAnimationFrame(frame);
  };
  root.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, yaw, pitch }; root.setPointerCapture(e.pointerId); });
  root.addEventListener('pointermove', e => { if (!drag) return; const k = fov / root.clientHeight * 1.2; yaw = drag.yaw - (e.clientX - drag.x) * k; pitch = Math.max(-1.3, Math.min(1.3, drag.pitch + (e.clientY - drag.y) * k)); });
  root.addEventListener('pointerup', () => { drag = null; });
  root.addEventListener('wheel', e => { e.preventDefault(); fov = Math.max(0.5, Math.min(2.2, fov * (1 + e.deltaY * 0.001))); }, { passive: false });
  return {
    root,
    /* Bild laden: zuerst mit CORS für WebGL, sonst ohne als flaches Bild */
    show(it) {
      root.hidden = false; cancelAnimationFrame(raf);
      meta.textContent = it.meta;
      prev.hidden = !it.prev; next.hidden = !it.next;
      yaw = 0; pitch = 0; fov = 2.2;
      const go = (img, cors) => {
        root.dataset.state = 'ok';
        if (cors && it.pano && (gl || initGL())) {
          try {
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            mode = 'gl'; cv.hidden = false; flat.hidden = true; root.dataset.mode = 'gl';
          } catch { cors = false; }
        }
        if (!(cors && it.pano)) { mode = 'flat'; cv.hidden = true; flat.hidden = false; flat.style.backgroundImage = `url("${img.src}")`; flat.classList.toggle('pano', !!it.pano); root.dataset.mode = 'flat'; }
        /* Einflug: weit → normal */
        const t0 = performance.now(), from = 2.2, to = it.pano ? 1.45 : 1.1;
        const warp = now => { const k = Math.min(1, (now - t0) / 900); fov = from + (to - from) * (1 - (1 - k) ** 3); if (k < 1) requestAnimationFrame(warp); };
        requestAnimationFrame(warp);
        frame();
      };
      root.dataset.state = 'lädt';
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => go(img, true);
      img.onerror = () => { const b = new Image(); b.onload = () => go(b, false); b.onerror = () => { root.dataset.state = 'fehler'; meta.textContent = 'Bild nicht erreichbar'; }; b.src = it.src; };
      img.src = it.src;
    },
    hide() { root.hidden = true; cancelAnimationFrame(raf); },
    get open() { return !root.hidden; }
  };
}

/* ===================== Modul ===================== */
function streetMod(ctx) {
  const { map, h, proxy, toast } = ctx;
  let V = null, cur = null;
  const close = () => V && V.hide();
  function item(f) {
    const p = f.properties || {}, a = f.assets || {};
    const src = (a.sd && a.sd.href) || (a.hd && a.hd.href) || (a.thumb && a.thumb.href);
    if (!src) return null;
    const fovDeg = p['pers:interior_orientation'] && p['pers:interior_orientation'].field_of_view;
    const link = rel => (f.links || []).find(l => l.rel === rel && l.href);
    const when = p.datetime ? new Date(p.datetime).toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
    const who = (p['geovisio:producer'] || (f.providers && f.providers[0] && f.providers[0].name) || '').toString().slice(0, 40);
    return { src, pano: fovDeg === 360, prev: link('prev') && link('prev').href, next: link('next') && link('next').href, meta: [when, who && '© ' + who, p.license].filter(Boolean).join(' · '), c: f.geometry && f.geometry.coordinates };
  }
  async function open(lng, lat) {
    const d = 0.0018 / Math.max(0.2, Math.cos(lat * Math.PI / 180));
    let r;
    try { r = await proxy(API + '/search?' + new URLSearchParams({ bbox: [lng - d, lat - 0.0018, lng + d, lat + 0.0018].map(x => x.toFixed(6)).join(','), limit: '20' })); }
    catch { return toast('Panoramax gerade nicht erreichbar'); }
    const list = (r.features || []).filter(f => f.geometry);
    if (!list.length) return toast('Hier gibt es kein Straßenbild – such die leuchtenden Linien');
    list.sort((a, b) => ((a.geometry.coordinates[0] - lng) ** 2 + (a.geometry.coordinates[1] - lat) ** 2) - ((b.geometry.coordinates[0] - lng) ** 2 + (b.geometry.coordinates[1] - lat) ** 2));
    show(list[0]);
  }
  function show(f) {
    const it = item(f); if (!it) return toast('Bild ohne Datei');
    cur = it;
    if (!V) V = viewer(h, close, step);
    V.show(it);
    map.getContainer().dataset.street = it.src;
  }
  async function step(dir) {
    const href = cur && cur[dir]; if (!href || !/^https:\/\/api\.panoramax\.xyz\//.test(href)) return;
    try { show(await proxy(href)); } catch { toast('Nächstes Bild nicht erreichbar'); }
  }
  return {
    key: 'street', name: 'Straßenbilder', ico: '◈', sub: 'PANORAMAX',
    start() {
      ctx.claim(this);
      if (!map.getSource('pmx')) map.addSource('pmx', { type: 'vector', tiles: [API + '/map/{z}/{x}/{y}.mvt'], minzoom: 0, maxzoom: 15, attribution: '<a href="https://panoramax.fr">Panoramax</a>' });
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      map.addLayer({ id: 'pmx-glow', type: 'line', source: 'pmx', 'source-layer': 'sequences', paint: { 'line-color': '#7af3ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2, 16, 10], 'line-blur': 4, 'line-opacity': 0.35 } }, before);
      map.addLayer({ id: 'pmx-line', type: 'line', source: 'pmx', 'source-layer': 'sequences', paint: { 'line-color': '#c9fbff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 16, 2.6] } }, before);
      map.addLayer({ id: 'pmx-pic', type: 'circle', source: 'pmx', 'source-layer': 'pictures', minzoom: 15, paint: { 'circle-radius': 3.5, 'circle-color': '#7af3ff', 'circle-stroke-color': '#07060b', 'circle-stroke-width': 1 } }, before);
      toast('Leuchtende Linien = Straßenbilder. Zoom rein und tippe drauf.');
    },
    stop() { ctx.release(this); close(); for (const id of ['pmx-pic', 'pmx-line', 'pmx-glow']) if (map.getLayer(id)) map.removeLayer(id); },
    click(e) { open(e.lngLat.lng, e.lngLat.lat); },
    esc() { if (V && V.open) { close(); return true; } return false; },
    card(h) { return h('p', { class: 'lab-note' }, 'Freie Straßenfotos von Panoramax (Frankreich und Deutschland am besten abgedeckt). Ziehen = umsehen, Mausrad = zoomen, Esc = zurück.'); }
  };
}

export const streetMods = ctx => [streetMod(ctx)];
