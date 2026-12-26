/* Dulidan Maps · countries.js – Länder-Spiele: echter Größenvergleich, Grenzen der Geschichte, Reisetagebuch (Fog of War)
   Länder heute: Natural Earth 1:110 Mio. (gemeinfrei), Grenzen früher: historical-basemaps von A. Ourednik (GPL-3.0,
   wird zur Laufzeit geladen, nicht mitgeliefert). Beides über den App-Proxy, bei GitHub nur genau diese Pfade.
   Aufbau: Daten · Geometrie · Größenvergleich · Geschichte · Reisetagebuch */

const D = Math.PI / 180;
const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
const HB = 'https://raw.githubusercontent.com/aourednik/historical-basemaps/master/geojson/world_';
const ERAS = [['bc500', '500 v. Chr.'], ['bc1', 'Zeitenwende'], ['400', '400'], ['800', '800'], ['1000', '1000'], ['1300', '1300'], ['1500', '1500'], ['1700', '1700'], ['1815', '1815'], ['1880', '1880'], ['1914', '1914'], ['1938', '1938'], ['1960', '1960'], ['1994', '1994']];
const fc = f => ({ type: 'FeatureCollection', features: f });

let countriesP = null;
function countries(proxy) {
  if (!countriesP) countriesP = proxy(NE).then(d => (d.features || []).map(f => {
    const p = f.properties || {};
    const iso = p.ISO_A2 && p.ISO_A2 !== '-99' ? p.ISO_A2 : p.ISO_A2_EH;
    return { type: 'Feature', geometry: f.geometry, properties: { name: p.NAME_DE || p.NAME || '?', iso: String(iso || ''), area: area(f.geometry) } };
  })).catch(e => { countriesP = null; throw e; });
  return countriesP;
}
const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
/* Fläche auf der Kugel in km² (Ring-Formel) */
function area(g) {
  const R = 6371, ring = r => { let s = 0; for (let i = 0; i < r.length - 1; i++) { const [l1, p1] = r[i], [l2, p2] = r[i + 1]; s += (l2 - l1) * D * (2 + Math.sin(p1 * D) + Math.sin(p2 * D)); } return Math.abs(s * R * R / 2); };
  return polys(g).reduce((a, p) => a + ring(p[0]) - p.slice(1).reduce((b, r) => b + ring(r), 0), 0);
}
/* Ankerpunkt: Mitte der Begrenzung des größten Teils */
function anchor(g) {
  let best = null, bA = -1;
  for (const p of polys(g)) { const a = area({ type: 'Polygon', coordinates: p }); if (a > bA) { bA = a; best = p; } }
  let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
  for (const [x, y] of best[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}
const hue = s => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) | 0; return Math.abs(x); };
const PAL = ['#ff7ae6', '#c020b8', '#8122b5', '#7af3ff', '#ffc27a', '#9d7aff', '#ff4d9d', '#5ce1c6'];

/* ===================== Größenvergleich ===================== */
function sizeMod(ctx) {
  const { map, h, proxy, toast } = ctx;
  let all = [], ghosts = [], held = null, hov = '';
  /* Jeder Punkt als Abstand zum Anker: Ost-West in km (hängt von der Breite ab), Nord-Süd in Grad (fast konstant) */
  function make(f) {
    const [cx, cy] = anchor(f.geometry);
    const rel = polys(f.geometry).map(p => p.map(r => r.map(([x, y]) => { let dx = x - cx; if (dx > 180) dx -= 360; if (dx < -180) dx += 360; return [dx * 111.32 * Math.cos(y * D), y - cy]; })));
    return { name: f.properties.name, area: f.properties.area, rel, at: [cx, cy], home: [cx, cy], col: PAL[ghosts.length % PAL.length] };
  }
  const place = (g, L, P) => g.rel.map(p => p.map(r => r.map(([dx, dy]) => { const lat = Math.max(-84, Math.min(84, P + dy)); return [L + dx / (111.32 * Math.max(0.03, Math.cos(lat * D))), lat]; })));
  const draw = () => {
    map.getSource('gh')?.setData(fc(ghosts.map((g, i) => ({ type: 'Feature', properties: { i, n: g.name + '\n' + nf.format(g.area / 1e6) + ' Mio. km²', c: g.col, held: g === held ? 1 : 0 }, geometry: { type: 'MultiPolygon', coordinates: place(g, g.at[0], g.at[1]) } }))));
    map.getContainer().dataset.ghosts = ghosts.map(g => g.name + '@' + g.at[1].toFixed(1)).join('|');
  };
  return {
    key: 'size', flat: true, name: 'Größenvergleich', ico: '⇔', sub: 'WAHRE GRÖSSE',
    async start() {
      all = await countries(proxy);
      ctx.claim(this);
      try { map.setProjection({ type: 'mercator' }); } catch {}
      if (!map.getSource('nc')) map.addSource('nc', { type: 'geojson', data: fc(all) });
      if (!map.getSource('gh')) map.addSource('gh', { type: 'geojson', data: fc([]) });
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      map.addLayer({ id: 'nc-pick', type: 'fill', source: 'nc', paint: { 'fill-color': '#fff', 'fill-opacity': 0.001 } }, before);
      map.addLayer({ id: 'nc-hover', type: 'line', source: 'nc', filter: ['==', ['get', 'name'], ''], paint: { 'line-color': '#ff7ae6', 'line-width': 2, 'line-blur': 1 } }, before);
      map.addLayer({ id: 'gh-fill', type: 'fill', source: 'gh', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['case', ['==', ['get', 'held'], 1], 0.5, 0.36] } });
      map.addLayer({ id: 'gh-line', type: 'line', source: 'gh', paint: { 'line-color': ['get', 'c'], 'line-width': 2.2, 'line-blur': 0.6 } });
      map.addLayer({ id: 'gh-name', type: 'symbol', source: 'gh', layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(7,6,11,.9)', 'text-halo-width': 1.6 } });
      toast('Tippe ein Land an – es hängt an der Maus. Nochmal tippen legt es ab.');
    },
    stop() {
      ctx.release(this); ghosts = []; held = null;
      for (const id of ['gh-name', 'gh-line', 'gh-fill', 'nc-hover', 'nc-pick']) if (map.getLayer(id)) map.removeLayer(id);
    },
    click(e) {
      if (held) { held.at = [e.lngLat.lng, e.lngLat.lat]; held = null; draw(); ctx.refresh(); return; }
      const g = map.queryRenderedFeatures(e.point, { layers: ['gh-fill'] })[0];
      if (g) { held = ghosts[g.properties.i]; draw(); return; }
      const f = map.queryRenderedFeatures(e.point, { layers: ['nc-pick'] })[0];
      if (!f) return;
      const src = all.find(x => x.properties.name === f.properties.name);
      if (!src) return;
      if (ghosts.length >= 8) ghosts.shift();
      const n = make(src); n.at = [e.lngLat.lng, e.lngLat.lat]; ghosts.push(n); held = n; draw(); ctx.refresh();
    },
    move(e) {
      if (held) { held.at = [e.lngLat.lng, e.lngLat.lat]; draw(); return; }
      if (!map.getLayer('nc-pick')) return;
      const f = map.queryRenderedFeatures(e.point, { layers: ['nc-pick'] })[0], n = f ? f.properties.name : '';
      if (n !== hov) { hov = n; map.setFilter('nc-hover', ['==', ['get', 'name'], n]); }
    },
    esc() { if (held) { ghosts = ghosts.filter(g => g !== held); held = null; draw(); ctx.refresh(); return true; } return false; },
    card(h) {
      return h('div', {},
        ghosts.length ? h('ul', { class: 'lab-list' }, ...ghosts.map(g => h('li', {}, h('i', { class: 'gh-dot', style: `background:${g.col}` }), h('b', {}, g.name), h('span', { class: 'mono' }, nf.format(g.area / 1e6) + ' Mio. km²'),
          h('button', { class: 'gh-x', 'aria-label': 'Entfernen', onclick: ev => { ev.stopPropagation(); ghosts = ghosts.filter(x => x !== g); if (held === g) held = null; draw(); ctx.refresh(); } }, '×')))) : null,
        h('div', { class: 'lab-btns' },
          h('button', { class: 'btn ghost', onclick: () => { for (const g of ghosts) g.at = g.home.slice(); held = null; draw(); } }, 'Alle zurück an ihren Platz'),
          ghosts.length ? h('button', { class: 'btn ghost', onclick: () => { ghosts = []; held = null; draw(); ctx.refresh(); } }, 'Leeren') : null),
        h('p', { class: 'lab-note' }, 'Die Mercator-Karte bläht alles zum Pol hin auf. Schieb Grönland an den Äquator und staune. Esc lässt ein gehaltenes Land fallen.'));
    }
  };
}

/* ===================== Grenzen der Geschichte ===================== */
function historyMod(ctx) {
  const { map, h, proxy, toast } = ctx;
  const cache = new Map();
  let era = ERAS.length - 3, seq = 0, status = '', hidden = [];
  async function load(i) {
    const s = ++seq, [file, label] = ERAS[i];
    status = 'lade ' + label + ' …'; ctx.refresh();
    try {
      let d = cache.get(file);
      if (!d) { d = await proxy(HB + file + '.geojson'); cache.set(file, d); }
      if (s !== seq) return;
      const f = (d.features || []).filter(x => x.geometry && x.properties && x.properties.NAME).map(x => ({ type: 'Feature', geometry: x.geometry, properties: { n: String(x.properties.NAME), c: PAL[hue(x.properties.SUBJECTO || x.properties.NAME) % PAL.length] } }));
      map.getSource('hb')?.setData(fc(f));
      status = f.length + ' Reiche und Gebiete';
      map.getContainer().dataset.history = label + ':' + f.length;
      /* kurzes Aufblitzen beim Epochenwechsel */
      map.getContainer().classList.remove('hb-flash'); void map.getContainer().offsetWidth; map.getContainer().classList.add('hb-flash');
    } catch { if (s === seq) { status = 'Karte für ' + label + ' gerade nicht erreichbar'; toast(status); } }
    ctx.refresh();
  }
  return {
    key: 'history', flat: true, name: 'Grenzen früher', ico: '⌛', sub: '500 V. CHR. – 1994',
    async start() {
      if (!map.getSource('hb')) map.addSource('hb', { type: 'geojson', data: fc([]) });
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      map.addLayer({ id: 'hb-fill', type: 'fill', source: 'hb', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.26 } }, before);
      map.addLayer({ id: 'hb-line', type: 'line', source: 'hb', paint: { 'line-color': ['get', 'c'], 'line-width': 1.4, 'line-opacity': 0.9 } }, before);
      map.addLayer({ id: 'hb-name', type: 'symbol', source: 'hb', layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9, 5, 14], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8 }, paint: { 'text-color': '#efeaf7', 'text-halo-color': 'rgba(7,6,11,.9)', 'text-halo-width': 1.4 } });
      /* heutige Grenzen und Ländernamen verwirren dabei nur */
      hidden = ['boundary', 'place-country'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
      hidden.forEach(id => map.setLayoutProperty(id, 'visibility', 'none'));
      if (map.getZoom() > 5) map.flyTo({ zoom: 3, duration: ctx.reduced ? 0 : 1600 });
      await load(era);
    },
    stop() {
      seq++;
      for (const id of ['hb-name', 'hb-line', 'hb-fill']) if (map.getLayer(id)) map.removeLayer(id);
      hidden.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'visible')); hidden = [];
    },
    card(h) {
      const r = h('input', { type: 'range', min: '0', max: String(ERAS.length - 1), step: '1', value: String(era), class: 'lab-range hb-range', 'aria-label': 'Epoche' });
      let t = 0;
      r.addEventListener('input', () => { era = +r.value; r.parentNode.querySelector('.hb-year').textContent = ERAS[era][1]; clearTimeout(t); t = setTimeout(() => load(era), 220); });
      return h('div', {}, h('div', { class: 'hb-year' }, ERAS[era][1]), r,
        h('div', { class: 'hb-ticks mono' }, h('span', {}, ERAS[0][1]), h('span', {}, ERAS[ERAS.length - 1][1])),
        h('p', { class: 'lab-p' }, status),
        h('p', { class: 'lab-note' }, 'Quelle: historical-basemaps (A. Ourednik, GPL-3.0). Grenzen früherer Zeiten sind Richtwerte.'));
    }
  };
}

/* ===================== Reisetagebuch: alles, wo du warst, ist frei – der Rest liegt im Nebel ===================== */
function fogMod(ctx) {
  const { map, h, proxy, toast } = ctx;
  const KEY = 'dw_maps_fog';
  let S = { places: [], countries: [] }, all = [], cv = null, g2 = null, grain = null;
  try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
  const R_KM = 30;
  function draw() {
    if (!cv) return;
    const el = map.getCanvas(), w = el.clientWidth, hh = el.clientHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
    const c = g2; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, hh);
    c.fillStyle = 'rgba(8,6,15,.88)'; c.fillRect(0, 0, w, hh);
    if (grain) { c.globalAlpha = 0.35; c.fillStyle = c.createPattern(grain, 'repeat'); c.fillRect(0, 0, w, hh); c.globalAlpha = 1; }
    /* Freie Flächen herausschneiden, weich am Rand */
    c.globalCompositeOperation = 'destination-out';
    c.shadowColor = '#000'; c.shadowBlur = 18; c.fillStyle = '#000';
    for (const f of all) {
      if (!S.countries.includes(f.properties.iso)) continue;
      c.beginPath();
      for (const p of polys(f.geometry)) for (const r of p) r.forEach(([x, y], i) => { const q = map.project([x, y]); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); });
      c.fill('evenodd');
    }
    c.shadowBlur = 0;
    for (const p of S.places) {
      const q = map.project([p.lng, p.lat]), e = map.project([p.lng, p.lat + R_KM / 111]), r = Math.max(8, Math.abs(q.y - e.y));
      if (q.x < -r || q.y < -r || q.x > w + r || q.y > hh + r) continue;
      const gr = c.createRadialGradient(q.x, q.y, r * 0.3, q.x, q.y, r);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(q.x, q.y, r, 0, 7); c.fill();
    }
    /* leuchtender Rand der entdeckten Länder */
    c.globalCompositeOperation = 'source-over'; c.strokeStyle = 'rgba(255,122,230,.55)'; c.lineWidth = 1.4; c.shadowColor = '#ff7ae6'; c.shadowBlur = 10;
    for (const f of all) {
      if (!S.countries.includes(f.properties.iso)) continue;
      c.beginPath();
      for (const p of polys(f.geometry)) for (const r of p) r.forEach(([x, y], i) => { const q = map.project([x, y]); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); });
      c.stroke();
    }
    c.shadowBlur = 0;
  }
  const stats = () => {
    const land = 148.9e6;
    const a = all.filter(f => S.countries.includes(f.properties.iso)).reduce((s, f) => s + f.properties.area, 0) + S.places.length * Math.PI * R_KM * R_KM;
    return { pct: Math.min(100, (a / land) * 100), c: S.countries.length, p: S.places.length };
  };
  async function add(q) {
    q = q.trim(); if (!q) return;
    const d = await proxy('https://photon.komoot.io/api/?' + new URLSearchParams({ q, limit: '1', lang: 'de' })).catch(() => null);
    const f = d && d.features && d.features[0];
    if (!f) return toast('Nichts gefunden: ' + q);
    const p = f.properties || {}, [lng, lat] = f.geometry.coordinates;
    const isCountry = p.osm_value === 'country' || p.type === 'country';
    if (isCountry && p.countrycode) {
      const iso = String(p.countrycode).toUpperCase();
      if (!S.countries.includes(iso)) S.countries.push(iso);
      toast('Land entdeckt: ' + (p.name || iso));
      const c = all.find(x => x.properties.iso === iso);
      if (c) { const [x, y] = anchor(c.geometry); map.flyTo({ center: [x, y], zoom: 3.4, duration: ctx.reduced ? 0 : 2000 }); }
    } else {
      S.places.push({ n: p.name || q, lng, lat });
      toast('Ort entdeckt: ' + (p.name || q));
      map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 6.5), duration: ctx.reduced ? 0 : 2000 });
    }
    save(); draw(); ctx.refresh();
  }
  return {
    key: 'fog', flat: true, name: 'Reisetagebuch', ico: '◍', sub: 'FOG OF WAR',
    async start() {
      all = await countries(proxy);
      try { map.setProjection({ type: 'mercator' }); } catch {}
      grain = document.createElement('canvas'); grain.width = grain.height = 96;
      { const g = grain.getContext('2d'), im = g.createImageData(96, 96); for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 60; im.data[i] = v * 0.8; im.data[i + 1] = v * 0.5; im.data[i + 2] = v; im.data[i + 3] = Math.random() * 90; } g.putImageData(im, 0, 0); }
      cv = h('canvas', { class: 'fog' }); g2 = cv.getContext('2d');
      map.getContainer().after(cv);
      map.on('render', draw); draw();
      ctx.claim(this);
    },
    stop() { ctx.release(this); map.off('render', draw); cv && cv.remove(); cv = null; },
    /* Tippen auf die Karte trägt den Ort ein (Name über die Rückwärtssuche) */
    async click(e) {
      const { lng, lat } = e.lngLat;
      let n = lat.toFixed(2) + ', ' + lng.toFixed(2);
      try { const d = await proxy('https://photon.komoot.io/reverse?' + new URLSearchParams({ lat: lat.toFixed(5), lon: lng.toFixed(5), lang: 'de' })); const p = d.features && d.features[0] && d.features[0].properties; if (p) n = p.city || p.name || n; } catch {}
      S.places.push({ n, lng, lat }); save(); draw(); ctx.refresh();
    },
    card(h) {
      const s = stats();
      const inp = h('input', { class: 'lab-in', placeholder: 'Ort oder Land eintragen …', spellcheck: 'false' });
      const form = h('form', { class: 'lab-form', onsubmit: ev => { ev.preventDefault(); add(inp.value); inp.value = ''; } }, inp, h('button', { class: 'btn', type: 'submit' }, '+'));
      const items = [...S.countries.map(iso => ({ k: 'c', iso, n: (all.find(f => f.properties.iso === iso) || { properties: { name: iso } }).properties.name })), ...S.places.map((p, i) => ({ k: 'p', i, n: p.n }))].reverse().slice(0, 12);
      return h('div', {},
        h('div', { class: 'fog-stat' }, h('b', {}, nf.format(s.pct) + ' %'), h('span', { class: 'mono' }, `DER WELT ENTDECKT · ${s.c} LÄNDER · ${s.p} ORTE`)),
        form,
        items.length ? h('ul', { class: 'lab-list' }, ...items.map(it => h('li', {}, h('b', {}, it.n), h('span', { class: 'mono' }, it.k === 'c' ? 'LAND' : 'ORT'),
          h('button', { class: 'gh-x', 'aria-label': 'Entfernen', onclick: ev => { ev.stopPropagation(); if (it.k === 'c') S.countries = S.countries.filter(x => x !== it.iso); else S.places.splice(it.i, 1); save(); draw(); ctx.refresh(); } }, '×')))) : null,
        h('p', { class: 'lab-note' }, 'Tippe auf die Karte oder trag Städte und Länder ein. Wird nur auf diesem Gerät gespeichert.'));
    }
  };
}

export const countryMods = ctx => [sizeMod(ctx), historyMod(ctx), fogMod(ctx)];
