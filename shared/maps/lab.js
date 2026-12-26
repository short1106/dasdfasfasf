/* Dulidan Maps · lab.js – „Welt-Labor“: alle Zusatz-Ebenen in einem Panel
   Satellit (EOX Sentinel-2 cloudless), Tag-Nacht-Grenze mit Stadtlichtern (lokal gerechnet), dazu die Module aus
   quest.js, nature.js, sound.js, tv.js, countries.js und street.js. Verwaltet Klicks (nur ein Modul „besitzt“ den Kartenklick)
   und das XP-System (Kapseln, ISS, Schatzsuche).
   Aufbau: XP · Satellit · Tag & Nacht · Panel · Klick-Verteilung · API */
import { questMods } from './quest.js';
import { natureMods } from './nature.js';
import { soundMods } from './sound.js';
import { countryMods } from './countries.js';
import { streetMods } from './street.js';
import { tvMods } from './tv.js';

const D = Math.PI / 180;
const nf = new Intl.NumberFormat('de-DE');

/* ===================== XP: Kapseln, ISS und Schätze geben Punkte ===================== */
function createXP(h) {
  const KEY = 'dw_maps_xp';
  let S = { xp: 0, caps: 0, iss: 0, gold: 0 };
  try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
  const lvl = xp => 1 + Math.floor(Math.sqrt(xp / 60));
  const hud = h('div', { class: 'xp-hud', id: 'xp', hidden: '' }, h('b', { class: 'xp-l mono' }), h('div', { class: 'xp-bar' }, h('i')), h('span', { class: 'xp-n mono' }));
  document.body.append(hud);
  const draw = () => {
    const L = lvl(S.xp), a = 60 * (L - 1) ** 2, b = 60 * L ** 2;
    hud.querySelector('.xp-l').textContent = 'LVL ' + L;
    hud.querySelector('.xp-bar i').style.width = Math.round(((S.xp - a) / (b - a)) * 100) + '%';
    hud.querySelector('.xp-n').textContent = nf.format(S.xp) + ' XP';
    hud.dataset.xp = S.xp;
  };
  draw();
  return {
    get: () => ({ ...S, lvl: lvl(S.xp) }),
    show(on) { hud.hidden = !on; },
    /* Punkte gutschreiben; mit Bildschirm-Punkt fliegt „+n XP“ von dort zur Anzeige */
    add(n, kind, pt) {
      const before = lvl(S.xp);
      S.xp += n; if (kind) S[kind] = (S[kind] || 0) + 1;
      try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
      draw(); hud.hidden = false;
      hud.classList.remove('bump'); void hud.offsetWidth; hud.classList.add('bump');
      if (pt) {
        const f = h('div', { class: 'xp-fly mono', style: `left:${pt.x}px;top:${pt.y}px` }, '+' + n + ' XP');
        document.body.append(f); setTimeout(() => f.remove(), 1300);
      }
      if (lvl(S.xp) > before) {
        const up = h('div', { class: 'xp-up' }, h('b', {}, 'LEVEL ' + lvl(S.xp)), h('span', { class: 'mono' }, 'WELTENBUMMLER STEIGT AUF'));
        document.body.append(up); setTimeout(() => up.remove(), 2600);
      }
    }
  };
}

/* ===================== Satellit: echtes Bild unter den leuchtenden Straßen ===================== */
const SAT_SRC = {
  type: 'raster', tileSize: 256, maxzoom: 14,
  tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
  attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless – s2maps.eu</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)'
};
function satMod(ctx) {
  const { map } = ctx;
  return {
    key: 'sat', name: 'Satellit', ico: '◉', sub: 'SENTINEL-2', keep: true,
    start() {
      if (!map.getSource('sat')) map.addSource('sat', SAT_SRC);
      /* unter Wasserkanten, Straßen und Namen: die Neon-Linien leuchten über dem echten Bild */
      if (!map.getLayer('sat')) map.addLayer({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-brightness-max': 0.78, 'raster-contrast': 0.12, 'raster-saturation': -0.1, 'raster-fade-duration': 400 } }, map.getLayer('water-edge') ? 'water-edge' : undefined);
    },
    stop() { if (map.getLayer('sat')) map.removeLayer('sat'); }
  };
}

/* ===================== Tag & Nacht: Sonnenstand, Dämmerung, Stadtlichter ===================== */
/* Unterpunkt der Sonne (Breite = Deklination) nach der NOAA-Näherung, auf etwa 0,5° genau */
export function sunPos(t) {
  const n = t / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * D;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D, eps = (23.439 - 0.0000004 * n) * D;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  let lng = ra / D - gmst * 15; lng = ((lng % 360) + 540) % 360 - 180;
  return { lat: dec / D, lng };
}
/* Sonnenhöhe in Grad an einem Ort */
export function sunAlt(s, lng, lat) {
  return Math.asin(Math.sin(lat * D) * Math.sin(s.lat * D) + Math.cos(lat * D) * Math.cos(s.lat * D) * Math.cos((lng - s.lng) * D)) / D;
}
/* Fläche, in der die Sonne tiefer als `a` Grad steht: vom dunklen Pol aus bis zur ersten helleren Breite */
function band(s, a) {
  const dark = s.lat > 0 ? -85 : 85, step = s.lat > 0 ? 1 : -1, pts = [];
  for (let lng = -180; lng <= 180; lng += 2) {
    let lat = dark;
    for (let k = 0; k <= 170; k++) { const p = dark + step * k; if (sunAlt(s, lng, p) >= a) { lat = p - step * 0.5; break; } lat = p; }
    pts.push([lng, lat]);
  }
  return { poly: [[...pts, [180, dark], [-180, dark], pts[0]]], line: pts };
}
/* Großstädte als Lichter: Name, Länge, Breite, Einwohner (Mio., Ballungsraum, gerundet) */
const CITIES = `Tokio 139.69 35.69 37|Delhi 77.21 28.61 32|Shanghai 121.47 31.23 29|Dhaka 90.41 23.81 23|São Paulo -46.63 -23.55 22|Mexiko-Stadt -99.13 19.43 22|Kairo 31.24 30.04 22|Peking 116.41 39.9 21|Mumbai 72.88 19.08 21|Osaka 135.5 34.69 19
Chongqing 106.55 29.56 17|Karachi 67.01 24.86 17|Kinshasa 15.27 -4.44 17|Lagos 3.38 6.52 16|Istanbul 28.98 41.01 16|Buenos Aires -58.38 -34.6 15|Kalkutta 88.36 22.57 15|Manila 120.98 14.6 15|Lahore 74.36 31.55 14|Guangzhou 113.26 23.13 14
Tianjin 117.2 39.08 14|Shenzhen 114.06 22.54 13|Rio de Janeiro -43.17 -22.91 13|Bangalore 77.59 12.97 13|Moskau 37.62 55.76 12.6|Chennai 80.27 13.08 12|Bogotá -74.07 4.71 11|Paris 2.35 48.86 11|Jakarta 106.85 -6.21 11|Lima -77.04 -12.05 11
Bangkok 100.5 13.76 11|Hyderabad 78.49 17.39 10|Seoul 126.98 37.57 10|Nagoya 136.91 35.18 9.5|London -0.13 51.51 9.5|Chengdu 104.07 30.67 9.4|Teheran 51.39 35.69 9.4|Nanjing 118.8 32.06 9.4|Ho-Chi-Minh-Stadt 106.63 10.82 9|Luanda 13.23 -8.84 9
Wuhan 114.31 30.59 8.6|Xi'an 108.94 34.34 8.5|Ahmedabad 72.57 23.02 8.5|Kuala Lumpur 101.69 3.14 8.4|New York -74.01 40.71 8.8|Hongkong 114.17 22.32 7.6|Riad 46.72 24.71 7.5|Bagdad 44.36 33.31 7.5|Santiago -70.67 -33.45 6.9|Surat 72.83 21.17 7.5
Madrid -3.7 40.42 6.7|Pune 73.86 18.52 7|Daressalam 39.21 -6.79 7.4|Toronto -79.38 43.65 6.4|Belo Horizonte -43.94 -19.92 6.2|Khartum 32.53 15.5 6.2|Singapur 103.82 1.35 6|Johannesburg 28.05 -26.2 6|Barcelona 2.17 41.39 5.6|Sankt Petersburg 30.32 59.93 5.5
Philadelphia -75.17 39.95 5.7|Atlanta -84.39 33.75 5.1|Los Angeles -118.24 34.05 12.5|Chicago -87.63 41.88 8.9|Houston -95.37 29.76 6.4|Dallas -96.8 32.78 6.3|Miami -80.19 25.76 6.1|Washington -77.04 38.91 5.3|San Francisco -122.42 37.77 4.7|Seattle -122.33 47.61 4
Phoenix -112.07 33.45 4.8|Boston -71.06 42.36 4.9|Montreal -73.57 45.5 4.3|Vancouver -123.12 49.28 2.6|Sydney 151.21 -33.87 5.3|Melbourne 144.96 -37.81 5.1|Brisbane 153.03 -27.47 2.6|Perth 115.86 -31.95 2.1|Auckland 174.76 -36.85 1.7|Berlin 13.4 52.52 4.6
Ruhrgebiet 7.1 51.45 5.1|Hamburg 9.99 53.55 3.4|München 11.58 48.14 2.9|Frankfurt 8.68 50.11 2.7|Köln 6.96 50.94 2.2|Rom 12.5 41.9 4.3|Mailand 9.19 45.46 4.3|Neapel 14.27 40.85 3.1|Athen 23.73 37.98 3.2|Lissabon -9.14 38.72 2.9
Warschau 21.01 52.23 3.1|Wien 16.37 48.21 2.9|Budapest 19.04 47.5 2.5|Bukarest 26.1 44.43 2.2|Kiew 30.52 50.45 3.5|Amsterdam 4.9 52.37 2.5|Brüssel 4.35 50.85 2.1|Stockholm 18.07 59.33 1.7|Kopenhagen 12.57 55.68 1.4|Oslo 10.75 59.91 1.1
Helsinki 24.94 60.17 1.3|Dublin -6.26 53.35 1.5|Zürich 8.54 47.38 1.4|Prag 14.42 50.08 1.4|Manchester -2.24 53.48 2.8|Ankara 32.85 39.93 5.3|Algier 3.06 36.75 3.1|Casablanca -7.59 33.57 3.8|Nairobi 36.82 -1.29 5|Addis Abeba 38.75 9.03 5.2
Abidjan -4.01 5.36 5.6|Accra -0.19 5.6 2.6|Kapstadt 18.42 -33.92 4.8|Dubai 55.27 25.2 3.5|Taschkent 69.24 41.3 2.9|Almaty 76.89 43.24 2.2|Astana 71.45 51.17 1.4|Kabul 69.18 34.53 4.5|Yangon 96.16 16.87 5.6|Hanoi 105.85 21.03 5.1
Taipeh 121.57 25.03 7|Busan 129.08 35.18 3.4|Pjöngjang 125.75 39.02 3.1|Ulaanbaatar 106.92 47.89 1.6|Novosibirsk 82.93 55.03 1.6|Jekaterinburg 60.6 56.84 1.5|Wladiwostok 131.89 43.12 0.6|Havanna -82.37 23.11 2.1|Caracas -66.9 10.48 2.9|Quito -78.47 -0.18 2
Montevideo -56.16 -34.9 1.8|Brasília -47.88 -15.79 4.8|Recife -34.88 -8.05 4.1|Manaus -60.02 -3.12 2.2|Anchorage -149.9 61.22 0.3|Reykjavík -21.94 64.15 0.2|Honolulu -157.86 21.31 1|Denver -104.99 39.74 3|Minneapolis -93.27 44.98 3.7|Detroit -83.05 42.33 4.3`
  .split(/[|\n]/).map(s => { const m = /^(.+) (-?[\d.]+) (-?[\d.]+) ([\d.]+)$/.exec(s.trim()); return m && { n: m[1], lng: +m[2], lat: +m[3], pop: +m[4] }; }).filter(Boolean);

function nightMod(ctx) {
  const { map } = ctx;
  let T = 0;
  const data = () => {
    const now = Date.now(), s = sunPos(now);
    const fc = f => ({ type: 'FeatureCollection', features: f });
    const night = [0, -6, -12].map((a, i) => { const b = band(s, a); return { b, f: { type: 'Feature', properties: { i }, geometry: { type: 'Polygon', coordinates: b.poly } } }; });
    return {
      s,
      night: fc(night.map(x => x.f)),
      edge: fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: night[0].b.line } }]),
      sun: fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } }]),
      cities: fc(CITIES.map(c => ({ type: 'Feature', properties: { n: c.n, pop: c.pop, alt: sunAlt(s, c.lng, c.lat) }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } })))
    };
  };
  const set = () => {
    const d = data();
    for (const k of ['night', 'edge', 'sun', 'cities']) map.getSource('dn-' + k) && map.getSource('dn-' + k).setData(d[k]);
    const lit = d.cities.features.filter(f => f.properties.alt < -6).length;
    map.getContainer().dataset.night = lit;   /* für Tests: so viele Städte leuchten gerade */
  };
  return {
    key: 'night', name: 'Tag & Nacht', ico: '☾', sub: 'LIVE GERECHNET', keep: true,
    start() {
      const d = data();
      for (const k of ['night', 'edge', 'sun', 'cities']) if (!map.getSource('dn-' + k)) map.addSource('dn-' + k, { type: 'geojson', data: d[k] });
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      map.addLayer({ id: 'dn-night', type: 'fill', source: 'dn-night', paint: { 'fill-color': '#04020c', 'fill-opacity': 0.26, 'fill-antialias': false } }, before);
      map.addLayer({ id: 'dn-edge', type: 'line', source: 'dn-edge', paint: { 'line-color': '#ff7ae6', 'line-width': 6, 'line-blur': 8, 'line-opacity': 0.35 } }, before);
      map.addLayer({ id: 'dn-sun', type: 'circle', source: 'dn-sun', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 26, 6, 60], 'circle-color': '#ffd27a', 'circle-blur': 1, 'circle-opacity': 0.55 } }, before);
      /* Lichter erst ab bürgerlicher Dämmerung (Sonne unter −6°) voll an */
      const op = ['interpolate', ['linear'], ['get', 'alt'], -10, 1, -2, 0];
      map.addLayer({ id: 'dn-glow', type: 'circle', source: 'dn-cities', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['+', 5, ['*', 2.2, ['sqrt', ['get', 'pop']]]], 6, ['*', 3.2, ['+', 5, ['*', 2.2, ['sqrt', ['get', 'pop']]]]]],
        'circle-color': '#ffb36b', 'circle-blur': 1, 'circle-opacity': ['*', 0.55, op] } }, before);
      map.addLayer({ id: 'dn-core', type: 'circle', source: 'dn-cities', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['+', 1.2, ['*', 0.5, ['sqrt', ['get', 'pop']]]], 6, ['*', 2.4, ['+', 1.2, ['*', 0.5, ['sqrt', ['get', 'pop']]]]]],
        'circle-color': '#fff1c9', 'circle-blur': 0.4, 'circle-opacity': op } }, before);
      set(); T = setInterval(set, 60000);
    },
    stop() {
      clearInterval(T);
      for (const id of ['dn-core', 'dn-glow', 'dn-sun', 'dn-edge', 'dn-night']) if (map.getLayer(id)) map.removeLayer(id);
    },
    card(h) {
      const s = sunPos(Date.now());
      const c = map.getCenter(), a = sunAlt(s, c.lng, c.lat);
      return h('div', {}, h('p', { class: 'lab-p' }, a > 0 ? `Kartenmitte: Tag, Sonne ${Math.round(a)}° hoch` : a > -6 ? 'Kartenmitte: Dämmerung' : 'Kartenmitte: Nacht · Stadtlichter an'),
        h('p', { class: 'lab-note' }, 'Sonnenstand jede Minute neu berechnet, Dämmerung in drei Stufen. Lichter: ' + CITIES.length + ' Großstädte.'));
    }
  };
}

/* ===================== Panel ===================== */
export function createLab(map, base) {
  const { h, toast } = base;
  const xp = createXP(h);
  let owner = null;
  const ctx = {
    ...base, map, xp,
    /* Nur ein Modul bekommt Kartenklicks (Schatzsuche, Größenvergleich, Straßenbilder, Tagebuch) */
    claim(m) { if (owner && owner !== m) off(owner.key); owner = m; },
    release(m) { if (owner === m) owner = null; },
    refresh: () => cards()
  };
  const mods = [satMod(ctx), nightMod(ctx), ...questMods(ctx), ...natureMods(ctx), ...soundMods(ctx), ...tvMods(ctx), ...countryMods(ctx), ...streetMods(ctx)];
  const on = new Set();
  const KEY = 'dw_maps_lab';

  const rows = h('div', { class: 'lab-rows' });
  const cardBox = h('div', { class: 'lab-cards' });
  const panel = h('section', { class: 'panel lab', id: 'lab', hidden: '' },
    h('div', { class: 'route-head' }, h('span', { class: 'tag mono' }, '// WELT-LABOR'), h('button', { class: 'x', 'aria-label': 'Welt-Labor schließen', onclick: () => close() }, svgX())),
    rows, cardBox);
  document.body.append(panel);
  for (const m of mods) {
    rows.append(h('button', { class: 'lab-row', 'data-k': m.key, title: m.name, onclick: () => (on.has(m.key) ? off(m.key) : start(m.key)) },
      h('i', { class: 'lab-ico' }, m.ico), h('b', {}, m.name), h('span', { class: 'mono' }, m.sub)));
  }
  function svgX() { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M6 6l12 12M18 6L6 18'); s.append(p); return s; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mods.filter(m => m.keep && on.has(m.key)).map(m => m.key))); } catch {} };
  function mark() {
    for (const b of rows.children) b.classList.toggle('on', on.has(b.dataset.k));
    panel.dataset.on = [...on].join(',');
    document.getElementById('labBtn')?.classList.toggle('on', !panel.hidden || on.size > 0);
  }
  function cards() {
    cardBox.replaceChildren(...mods.filter(m => on.has(m.key) && m.card).map(m => {
      let body = null; try { body = m.card(h); } catch (e) { body = h('p', { class: 'lab-note' }, String(e.message)); }
      return h('div', { class: 'lab-card', 'data-k': m.key }, h('div', { class: 'lab-ch mono' }, m.ico + ' ' + m.name.toUpperCase()), body);
    }));
  }
  async function start(key) {
    const m = mods.find(x => x.key === key); if (!m || on.has(key)) return;
    if (!(prem ?? await premium())) { open(); return; }
    on.add(key); mark();
    /* Welt-Ansichten wirken nur von oben: Neigung raus */
    if (m.flat && map.getPitch() > 5) map.easeTo({ pitch: 0, bearing: 0, duration: base.reduced ? 0 : 900 });
    try { await m.start(); } catch (e) { on.delete(key); toast(m.name + ': ' + (e.message || 'nicht erreichbar')); }
    mark(); cards(); save();
  }
  function off(key) {
    const m = mods.find(x => x.key === key); if (!m || !on.has(key)) return;
    on.delete(key); if (owner === m) owner = null;
    try { m.stop(); } catch {}
    mark(); cards(); save();
  }
  /* Premium: das Welt-Labor gehört zu Dulidan Premium. Kennt die Plattform noch kein Premium (Feld fehlt), bleibt es offen. */
  let prem = null;
  async function premium() {
    try {
      const st = await (await fetch('/api/account?op=state', { headers: { 'x-dw': '1' } })).json();
      prem = !st || !st.premium ? true : !!st.premium.on;
    } catch { prem = prem ?? true; }   /* ohne Antwort (Testseite ohne Main) nicht sperren */
    panel.dataset.premium = prem ? '1' : '0';
    return prem;
  }
  const lock = h('div', { class: 'lab-lock' },
    h('div', { class: 'lab-crown' }, '✦'),
    h('b', {}, 'Welt-Labor ist Premium'),
    h('p', {}, 'Welt-TV, Weltradio, Satellit, ISS, Schatzsuche, Erdbeben, Polarlicht, Größenvergleich, Grenzen früher und mehr – mit Dulidan Premium für 6 € im Monat.'),
    h('button', { class: 'lab-buy', id: 'labBuy', onclick: () => { location.href = '../account/index.html#premium'; } }, 'Premium holen'));
  panel.insertBefore(lock, rows);
  function paintLock() { lock.hidden = !!prem; rows.hidden = !prem; cardBox.hidden = !prem; }
  async function open() { panel.hidden = false; await premium(); paintLock(); mark(); cards(); }
  function close() { panel.hidden = true; mark(); }

  map.on('click', e => { if (owner && owner.click) owner.click(e); });
  map.on('mousemove', e => { if (owner && owner.move) owner.move(e); });
  addEventListener('keydown', e => {
    if (e.key === 'Escape') for (const m of mods) if (on.has(m.key) && m.esc && m.esc()) { e.stopImmediatePropagation(); return; }
  }, true);
  /* gemerkte Ebenen (Satellit, Tag & Nacht) gleich wieder an */
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch {}
  const resume = async () => { if (saved.length && !(await premium())) return; for (const k of saved) start(k); };

  return { open, close, toggle: () => (panel.hidden ? open() : close()), start, off, on, ctx, resume, claimed: () => !!owner, get open_() { return !panel.hidden; } };
}
