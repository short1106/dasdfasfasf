/* Dulidan Maps · nature.js – Naturgewalten: Erdbeben (USGS, 24 h), Polarlicht (NOAA OVATION, 30-Minuten-Vorhersage),
   Wirbelstürme (NOAA NHC: Atlantik und Ostpazifik) und bekannte aktive Vulkane (feste Liste, nicht live).
   Blitze fehlen bewusst: es gibt keine freie Live-Quelle, die eine Weitergabe erlaubt.
   Aufbau: Abruf · Erdbeben · Polarlicht · Stürme · Vulkane · Modul */

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `vor ${m} Min.` : m < 1440 ? `vor ${Math.round(m / 60)} Std.` : `vor ${Math.round(m / 1440)} Tagen`; };

/* Bekannte aktive Vulkane: Name, Land, Länge, Breite, Höhe (m) */
const VOLCANOES = `Ätna|Italien|14.995|37.751|3357;Stromboli|Italien|15.213|38.789|924;Vesuv|Italien|14.426|40.821|1281;Fagradalsfjall (Reykjanes)|Island|-22.27|63.9|385;Hekla|Island|-19.67|63.98|1491
Kīlauea|USA (Hawaii)|-155.287|19.421|1222;Mauna Loa|USA (Hawaii)|-155.608|19.475|4169;Mount St. Helens|USA|-122.18|46.2|2549;Popocatépetl|Mexiko|-98.622|19.023|5426;Cotopaxi|Ecuador|-78.436|-0.677|5897
Villarrica|Chile|-71.93|-39.42|2847;Sakurajima|Japan|130.657|31.585|1117;Fuji|Japan|138.727|35.361|3776;Merapi|Indonesien|110.446|-7.54|2930;Krakatau (Anak)|Indonesien|105.423|-6.102|155
Taal|Philippinen|120.993|14.002|311;Mayon|Philippinen|123.685|13.257|2462;Nyiragongo|DR Kongo|29.25|-1.52|3470;Erta Ale|Äthiopien|40.67|13.6|613;Piton de la Fournaise|Réunion|55.708|-21.244|2632
Klyuchevskoy|Russland|160.642|56.056|4754;Erebus|Antarktis|167.17|-77.53|3794;Yasur|Vanuatu|169.447|-19.532|361;Santorini|Griechenland|25.396|36.404|367;Teide|Spanien|-16.642|28.271|3715`
  .split(/[;\n]/).map(s => { const [n, land, lng, lat, hm] = s.trim().split('|'); return { n, land, lng: +lng, lat: +lat, hm: +hm }; });
const STORM = { HU: 'Hurrikan', TS: 'Tropensturm', TD: 'Tropisches Tief', STS: 'Subtropischer Sturm', SD: 'Subtropisches Tief', PTC: 'Mögl. Wirbelsturm', PC: 'Nachsturm' };

export function natureMods(ctx) {
  const { map, h, proxy, toast } = ctx;
  let T = 0, pulse = 0, stormMk = [], volMk = [], info = { q: null, aurora: null, storms: null };
  const fc = f => ({ type: 'FeatureCollection', features: f });

  async function quakes() {
    try {
      const d = await proxy('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');
      const f = (d.features || []).filter(x => x.geometry && x.properties && x.properties.mag != null).map(x => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: x.geometry.coordinates.slice(0, 2) },
        properties: { mag: +x.properties.mag, place: String(x.properties.place || ''), time: +x.properties.time, depth: +(x.geometry.coordinates[2] || 0), fresh: Date.now() - x.properties.time < 6 * 3600000 ? 1 : 0, tsu: x.properties.tsunami ? 1 : 0 }
      }));
      map.getSource('nq')?.setData(fc(f));
      const top = f.slice().sort((a, b) => b.properties.mag - a.properties.mag)[0];
      info.q = { n: f.length, top };
    } catch { info.q = { err: true }; }
  }
  async function aurora() {
    try {
      const d = await proxy('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json');
      const pts = []; let north = 0, south = 0;
      for (const [lon, lat, v] of d.coordinates || []) {
        if (v < 3) continue;
        if (lat > 0) north = Math.max(north, v); else south = Math.max(south, v);
        pts.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon > 180 ? lon - 360 : lon, lat] }, properties: { v } });
      }
      map.getSource('na')?.setData(fc(pts));
      info.aurora = { north, south, t: d['Forecast Time'] || '' };
    } catch { info.aurora = { err: true }; }
  }
  async function storms() {
    try {
      const d = await proxy('https://www.nhc.noaa.gov/CurrentStorms.json');
      stormMk.forEach(m => m.remove()); stormMk = [];
      const list = (d.activeStorms || []).filter(s => isFinite(s.latitudeNumeric));
      for (const s of list) {
        const kmh = Math.round((+s.intensity || 0) * 1.852);
        const e = h('div', { class: 'storm' + (s.classification === 'HU' ? ' hu' : '') }, h('i'), h('span', { class: 'mono' }, s.name));
        e.addEventListener('click', ev => { ev.stopPropagation(); toast(`${STORM[s.classification] || 'Sturm'} ${s.name} · ${kmh} km/h · ${s.pressure} hPa`); });
        stormMk.push(new maplibregl.Marker({ element: e }).setLngLat([+s.longitudeNumeric, +s.latitudeNumeric]).addTo(map));
      }
      info.storms = { n: list.length, names: list.map(s => s.name) };
    } catch { info.storms = { err: true }; }
  }
  const load = async () => { await Promise.all([quakes(), aurora(), storms()]); map.getContainer().dataset.nature = JSON.stringify({ q: info.q && info.q.n, a: info.aurora && info.aurora.north, s: info.storms && info.storms.n }); ctx.refresh(); };

  const mod = {
    key: 'nature', flat: true, name: 'Naturgewalten', ico: '⚡', sub: 'USGS · NOAA',
    async start() {
      for (const k of ['nq', 'na']) if (!map.getSource(k)) map.addSource(k, { type: 'geojson', data: fc([]) });
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      /* Polarlicht als leuchtender Schleier: grün → türkis → violett */
      map.addLayer({ id: 'na-heat', type: 'heatmap', source: 'na', maxzoom: 7, paint: {
        'heatmap-weight': ['interpolate', ['linear'], ['get', 'v'], 3, 0.05, 60, 1],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 7, 4, 28],
        'heatmap-intensity': 0.9, 'heatmap-opacity': 0.75,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, 'rgba(60,255,150,.35)', 0.5, 'rgba(90,255,200,.7)', 0.8, 'rgba(160,120,255,.85)', 1, 'rgba(255,122,230,.95)'] } }, before);
      const col = ['interpolate', ['linear'], ['get', 'depth'], 0, '#ff7a4d', 70, '#ff7ae6', 300, '#8122b5'];
      const rad = ['interpolate', ['exponential', 1.7], ['get', 'mag'], 2.5, 3, 5, 9, 7, 26, 9, 60];
      map.addLayer({ id: 'nq-pulse', type: 'circle', source: 'nq', filter: ['==', ['get', 'fresh'], 1], paint: { 'circle-radius': rad, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': col, 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.8 } }, before);
      map.addLayer({ id: 'nq', type: 'circle', source: 'nq', paint: { 'circle-radius': rad, 'circle-color': col, 'circle-opacity': 0.55, 'circle-blur': 0.35, 'circle-stroke-color': '#fff', 'circle-stroke-width': ['case', ['>=', ['get', 'mag'], 6], 1.2, 0] } }, before);
      map.on('click', 'nq', onQuake);
      map.on('mouseenter', 'nq', cursor); map.on('mouseleave', 'nq', uncursor);
      /* frische Beben pulsieren: Ring wächst und verblasst */
      const t0 = performance.now();
      const tick = () => {
        const k = ((performance.now() - t0) % 2200) / 2200;
        if (map.getLayer('nq-pulse')) { map.setPaintProperty('nq-pulse', 'circle-radius', ['*', 1 + k * 2.6, rad]); map.setPaintProperty('nq-pulse', 'circle-stroke-opacity', 0.9 * (1 - k)); }
        pulse = setTimeout(tick, 50);
      };
      tick();
      for (const v of VOLCANOES) {
        const e = h('div', { class: 'volc', title: v.n }, h('i'));
        e.addEventListener('click', ev => { ev.stopPropagation(); toast(`${v.n} · ${v.land} · ${nf.format(v.hm)} m · bekannt aktiv (Liste, nicht live)`); });
        volMk.push(new maplibregl.Marker({ element: e }).setLngLat([v.lng, v.lat]).addTo(map));
      }
      await load();
      T = setInterval(load, 5 * 60000);
      if (map.getZoom() > 4) map.flyTo({ zoom: 1.8, duration: ctx.reduced ? 0 : 1800 });
    },
    stop() {
      clearInterval(T); clearTimeout(pulse);
      map.off('click', 'nq', onQuake); map.off('mouseenter', 'nq', cursor); map.off('mouseleave', 'nq', uncursor);
      for (const id of ['nq', 'nq-pulse', 'na-heat']) if (map.getLayer(id)) map.removeLayer(id);
      stormMk.forEach(m => m.remove()); volMk.forEach(m => m.remove()); stormMk = []; volMk = [];
    },
    card(h) {
      const q = info.q, a = info.aurora, s = info.storms, rows = [];
      if (q && !q.err) {
        const t = q.top && q.top.properties;
        rows.push(h('p', { class: 'lab-p' }, `${q.n} Erdbeben in 24 h (ab M 2,5)` + (t ? ` · stärkstes M ${nf.format(t.mag)} ${t.place} (${ago(t.time)})` : '')));
        if (q.top) rows.push(h('div', { class: 'lab-btns' }, h('button', { class: 'btn ghost', onclick: () => map.flyTo({ center: q.top.geometry.coordinates, zoom: 5.5, duration: ctx.reduced ? 0 : 2400 }) }, 'Zum stärksten Beben')));
      } else if (q) rows.push(h('p', { class: 'lab-note' }, 'Erdbeben: USGS gerade nicht erreichbar'));
      if (a && !a.err) rows.push(h('p', { class: 'lab-p' }, `Polarlicht-Chance: Norden bis ${a.north} %, Süden bis ${a.south} %`));
      else if (a) rows.push(h('p', { class: 'lab-note' }, 'Polarlicht: NOAA gerade nicht erreichbar'));
      if (s && !s.err) rows.push(h('p', { class: 'lab-p' }, s.n ? `Wirbelstürme: ${s.names.join(', ')}` : 'Gerade keine Wirbelstürme im Atlantik/Ostpazifik'));
      rows.push(h('p', { class: 'lab-note' }, `${VOLCANOES.length} bekannte aktive Vulkane (feste Liste). Blitze: keine freie Live-Quelle. Alles alle 5 Min. neu.`));
      return h('div', {}, ...rows);
    }
  };
  function onQuake(e) {
    const f = e.features && e.features[0]; if (!f) return;
    const p = f.properties;
    toast(`M ${nf.format(p.mag)} · ${p.place} · ${Math.round(p.depth)} km tief · ${ago(p.time)}${p.tsu ? ' · Tsunami-Hinweis' : ''}`);
  }
  const cursor = () => { map.getCanvas().style.cursor = 'pointer'; }, uncursor = () => { map.getCanvas().style.cursor = ''; };
  return [mod];
}
