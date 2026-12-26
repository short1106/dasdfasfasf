/* Dulidan Maps · sound.js – Weltradio (Radio-Browser, frei) und Klang-Weltkarte (alles live per Web Audio)
   Radio: zuerst 500 beliebte Sender weltweit, beim Hineinzoomen ALLE Sender der Länder im Bild (bis 1500 je Land, auch
   Nordkorea & Co.), dazu Suche nach Sender, Stadt oder Land. Sender ohne Ortsangabe kommen nicht als Punkt auf die Karte (sonst stünden sie im Meer),
   sondern als ein Bündel je Land in der Landesmitte mit der Anzahl; Klick darauf listet sie.
   http-Sender spielt die App über /api/radio (Main holt den Ton, nur für Sender aus Radio-Browser); wo es das nicht gibt
   (Handy), bleiben nur https-Sender.
   Klangkarte: was unter der Kartenmitte liegt (Wasser, Stadt, Wald, Eis, Wüste) wird zu einer Geräuschkulisse gemischt.
   Aufbau: Radio · Klang-Engine · Umgebung messen · Module */
import { COUNTRIES } from './news.js';

const RB = 'https://de1.api.radio-browser.info';
/* deutsche Städtenamen → so, wie Sender sie schreiben */
const ALIAS = { 'pjöngjang': 'pyongyang', 'pjoengjang': 'pyongyang', 'moskau': 'moscow', 'peking': 'beijing', 'kairo': 'cairo', 'warschau': 'warsaw', 'prag': 'praha', 'rom': 'roma', 'mailand': 'milano', 'neapel': 'napoli', 'lissabon': 'lisboa', 'kopenhagen': 'københavn', 'athen': 'athens', 'teheran': 'tehran', 'neu-delhi': 'delhi', 'tokio': 'tokyo', 'seoul': 'seoul', 'havanna': 'havana', 'mexiko-stadt': 'mexico', 'kiew': 'kyiv', 'belgrad': 'beograd', 'bukarest': 'bucuresti', 'wien': 'wien', 'brüssel': 'bruxelles', 'genf': 'geneve' };

function radioMod(ctx) {
  const { map, h, proxy, toast } = ctx;
  let st = [], byId = new Map(), audio = null, now = null, mk = null, vol = 0.8, relay = false, found = null, busy = '';
  const loaded = new Set(), loading = new Set();
  const fc = f => ({ type: 'FeatureCollection', features: f });
  const center = iso => COUNTRIES.find(x => x.iso === iso);
  function add(list, iso) {
    let n = 0;
    for (const s of Array.isArray(list) ? list : []) {
      const url = s.url_resolved || s.url || '';
      if (!s.stationuuid || byId.has(s.stationuuid) || !/^https?:\/\//i.test(url)) continue;
      if (!/^https:/i.test(url) && !relay) continue;
      let lng = +s.geo_long, lat = +s.geo_lat, nogeo = false;
      const cc = String(s.countrycode || iso || '').toUpperCase();
      if (!isFinite(lng) || !isFinite(lat) || (!lng && !lat)) { const c = center(cc); if (!c) continue; lng = c.lng; lat = c.lat; nogeo = true; }
      const o = { nogeo, id: s.stationuuid, name: String(s.name || '').trim().slice(0, 60) || 'Sender', url, http: !/^https:/i.test(url), land: s.country || '', iso: cc, tags: String(s.tags || '').split(',').slice(0, 3).join(' · '), lng, lat };
      byId.set(o.id, o); st.push(o); n++;
    }
    return n;
  }
  function paint() {
    map.getSource('rb')?.setData(fc(st.map((s, i) => s.nogeo ? null : { type: 'Feature', properties: { i, n: s.name, h: s.http ? 1 : 0 }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } }).filter(Boolean)));
    /* Bündel: Sender ohne Ort je Land */
    const by = {};
    for (const s of st) if (s.nogeo) by[s.iso] = (by[s.iso] || 0) + 1;
    map.getSource('rb-land')?.setData(fc(Object.entries(by).map(([iso, n]) => { const c = center(iso); return { type: 'Feature', properties: { iso, n, t: n + ' ohne Ort' }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } }; })));
    const el = map.getContainer();
    el.dataset.stations = st.length; el.dataset.rbmap = st.filter(s => !s.nogeo).length; el.dataset.rbbundle = JSON.stringify(by);
  }
  function onBundle(e) { const f = e.features && e.features[0]; if (!f) return; found = st.filter(s => s.nogeo && s.iso === f.properties.iso).slice(0, 120); ctx.refresh(); }
  /* alle Sender eines Landes (beliebteste zuerst) */
  async function country(iso) {
    if (loaded.has(iso) || loading.has(iso)) return 0;
    loading.add(iso); busy = iso; ctx.refresh();
    try {
      const q = new URLSearchParams({ hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '1500' });
      const n = add(await proxy(RB + '/json/stations/bycountrycodeexact/' + iso + '?' + q), iso);
      loaded.add(iso); paint();
      map.getContainer().dataset.radioland = [...loaded].join(',');
      return n;
    } catch { return 0; } finally { loading.delete(iso); busy = ''; ctx.refresh(); }
  }
  /* Länder im Bild: ab Zoom 3,5 die drei, deren Mitte der Kartenmitte am nächsten liegt */
  function inView() {
    if (map.getZoom() < 3.5) return;
    const b = map.getBounds(), c = map.getCenter();
    COUNTRIES.filter(x => b.contains([x.lng, x.lat])).sort((a, z) => ((a.lng - c.lng) ** 2 + (a.lat - c.lat) ** 2) - ((z.lng - c.lng) ** 2 + (z.lat - c.lat) ** 2)).slice(0, 3).forEach(x => country(x.iso));
  }
  async function search(q) {
    q = q.trim(); if (!q) { found = null; ctx.refresh(); return; }
    const low = q.toLowerCase(), land = COUNTRIES.find(x => x.de.toLowerCase() === low || x.iso.toLowerCase() === low);
    busy = q; ctx.refresh();
    try {
      if (land) { await country(land.iso); map.flyTo({ center: [land.lng, land.lat], zoom: 5, duration: ctx.reduced ? 0 : 2200, essential: true }); found = st.filter(s => s.iso === land.iso).slice(0, 40); return; }
      const term = ALIAS[low] || q;
      const base = { hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '60' };
      const [a, b, c] = await Promise.all([{ name: term }, { state: term }, { tag: term }].map(x => proxy(RB + '/json/stations/search?' + new URLSearchParams({ ...base, ...x })).catch(() => [])));
      add([...a, ...b, ...c]); paint();
      const ids = new Set([...a, ...b, ...c].map(s => s.stationuuid));
      found = st.filter(s => ids.has(s.id)).slice(0, 80);
    } finally { busy = ''; ctx.refresh(); }
  }
  async function play(s) {
    if (!s) return;
    if (!audio) { audio = new Audio(); audio.preload = 'none'; }
    audio.pause(); audio.src = s.http ? '/api/radio?id=' + encodeURIComponent(s.id) : s.url; audio.volume = vol;
    now = { ...s, state: 'lädt …' }; ctx.refresh();
    mk && mk.remove();
    mk = new maplibregl.Marker({ element: h('div', { class: 'radio-now' }, h('i'), h('i'), h('i')) }).setLngLat([s.lng, s.lat]).addTo(map);
    map.getContainer().dataset.radio = s.name;
    /* Radio-Browser bittet, Abrufe zu melden (zählt Beliebtheit); Fehler egal */
    proxy(RB + '/json/url/' + encodeURIComponent(s.id)).catch(() => {});
    try { await audio.play(); now.state = 'läuft'; }
    catch { now.state = 'spielt nicht'; toast('Der Sender spielt gerade nicht – nimm einen anderen'); }
    ctx.refresh();
  }
  const near = () => {
    const c = map.getCenter();
    return st.map(s => ({ s, d: (s.lng - c.lng) ** 2 * Math.cos(c.lat * Math.PI / 180) ** 2 + (s.lat - c.lat) ** 2 })).sort((a, b) => a.d - b.d).slice(0, 6).map(x => x.s);
  };
  function onPick(e) { const f = e.features && e.features[0]; if (f) play(st[f.properties.i]); }
  const cursor = () => { map.getCanvas().style.cursor = 'pointer'; }, uncursor = () => { map.getCanvas().style.cursor = ''; };
  const moved = () => { inView(); ctx.refresh(); };
  return {
    key: 'radio', name: 'Weltradio', ico: '◎', sub: 'RADIO-BROWSER',
    async start() {
      relay = await fetch('/api/radio?probe=1').then(r => r.ok && r.text()).then(t => t === 'ok').catch(() => false);
      const q = new URLSearchParams({ has_geo_info: 'true', hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '500' });
      if (!relay) q.set('is_https', 'true');
      add(await proxy(RB + '/json/stations/search?' + q));
      if (!st.length) throw new Error('keine Sender gefunden');
      if (!map.getSource('rb')) map.addSource('rb', { type: 'geojson', data: fc([]) });
      if (!map.getSource('rb-land')) map.addSource('rb-land', { type: 'geojson', data: fc([]) });
      paint();
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      map.addLayer({ id: 'rb-land', type: 'circle', source: 'rb-land', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 1, 9, 300, 18, 3000, 26], 'circle-color': 'rgba(122,243,255,.16)', 'circle-stroke-color': '#7af3ff', 'circle-stroke-width': 1.5 } }, before);
      map.addLayer({ id: 'rb-land-n', type: 'symbol', source: 'rb-land', layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true }, paint: { 'text-color': '#dffbff', 'text-halo-color': '#07060b', 'text-halo-width': 1.2 } });
      map.addLayer({ id: 'rb-glow', type: 'circle', source: 'rb', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5, 8, 14], 'circle-color': '#7af3ff', 'circle-blur': 1, 'circle-opacity': 0.35 } }, before);
      map.addLayer({ id: 'rb', type: 'circle', source: 'rb', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 2.2, 8, 5], 'circle-color': '#dffbff', 'circle-stroke-color': ['case', ['==', ['get', 'h'], 1], '#ffc27a', '#7af3ff'], 'circle-stroke-width': 1 } }, before);
      map.on('click', 'rb', onPick); map.on('mouseenter', 'rb', cursor); map.on('mouseleave', 'rb', uncursor); map.on('moveend', moved);
      map.on('click', 'rb-land', onBundle); map.on('mouseenter', 'rb-land', cursor); map.on('mouseleave', 'rb-land', uncursor);
      inView();
    },
    stop() {
      map.off('click', 'rb', onPick); map.off('mouseenter', 'rb', cursor); map.off('mouseleave', 'rb', uncursor); map.off('moveend', moved);
      map.off('click', 'rb-land', onBundle); map.off('mouseenter', 'rb-land', cursor); map.off('mouseleave', 'rb-land', uncursor);
      for (const id of ['rb-land-n', 'rb-land', 'rb', 'rb-glow']) if (map.getLayer(id)) map.removeLayer(id);
      audio && audio.pause(); audio = null; now = null; mk && mk.remove(); mk = null;
      st = []; byId = new Map(); loaded.clear(); found = null;
    },
    esc() { if (audio && !audio.paused) { audio.pause(); now && (now.state = 'pausiert'); ctx.refresh(); return true; } return false; },
    card(h) {
      const live = now ? h('div', { class: 'rb-now' }, h('div', { class: 'rb-eq' + (now.state === 'läuft' ? ' on' : '') }, h('i'), h('i'), h('i'), h('i')),
        h('div', {}, h('b', {}, now.name), h('span', { class: 'mono' }, [now.land, now.tags, now.state].filter(Boolean).join(' · '))),
        h('button', { class: 'btn ghost', onclick: () => { if (!audio) return; if (audio.paused) audio.play().then(() => { now.state = 'läuft'; ctx.refresh(); }).catch(() => {}); else { audio.pause(); now.state = 'pausiert'; ctx.refresh(); } } }, audio && !audio.paused ? 'Pause' : 'Weiter')) : null;
      const range = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(vol), class: 'lab-range', 'aria-label': 'Lautstärke' });
      range.addEventListener('input', () => { vol = +range.value; if (audio) audio.volume = vol; });
      const inp = h('input', { class: 'lab-in', id: 'rbSearch', placeholder: 'Sender, Stadt oder Land (z. B. Pjöngjang) …', spellcheck: 'false' });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); search(inp.value); } });
      const show = found || near();
      return h('div', {}, live,
        h('div', { class: 'lab-btns' }, h('button', { class: 'btn', onclick: () => { const s = st[Math.floor(Math.random() * st.length)]; map.flyTo({ center: [s.lng, s.lat], zoom: 6, duration: ctx.reduced ? 0 : 2600, essential: true }); play(s); } }, 'Zufallssender'), range),
        inp,
        found ? h('p', { class: 'lab-p' }, found.length ? found.length + ' Treffer' : 'Nichts gefunden', h('button', { class: 'btn sm ghost', onclick: () => { found = null; ctx.refresh(); } }, '×')) : null,
        h('ul', { class: 'lab-list', id: 'rbList' }, ...show.map(s => h('li', { onclick: () => { map.flyTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), 5), duration: ctx.reduced ? 0 : 1600, essential: true }); play(s); } }, h('b', {}, s.name), h('span', { class: 'mono' }, [s.land, s.http ? 'über App' : ''].filter(Boolean).join(' · '))))),
        h('p', { class: 'lab-note' }, `${st.length} Sender${busy ? ' · lade ' + busy + ' …' : ''} · reinzoomen lädt alle Sender der Länder im Bild · Kreis mit Zahl = Sender ohne Ort (antippen) · orange Rand = läuft über die App · Esc pausiert`));
    }
  };
}

/* ===================== Klang-Engine: Rauschen, Wellen, Wind, Vögel, Stadt, Eis ===================== */
function engine() {
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const out = ac.createGain(); out.gain.value = 0; out.connect(ac.destination);
  const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
  const lfo = (f, depth, target, base) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.value = depth; o.connect(g); g.connect(target); o.start(); if (base != null) target.value = base; return o; };
  const bed = {};
  /* Meer: tiefes Rauschen, das in Wellen an- und abschwillt */
  { const n = noise(), f = ac.createBiquadFilter(), g = ac.createGain(), w = ac.createGain(); f.type = 'lowpass'; f.frequency.value = 520; w.gain.value = 0.5; lfo(0.11, 0.45, w.gain); n.connect(f); f.connect(w); w.connect(g); g.gain.value = 0; g.connect(out); bed.ocean = g; }
  /* Wind: Bandpass, dessen Frequenz langsam wandert */
  { const n = noise(), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'bandpass'; f.Q.value = 1.4; lfo(0.07, 380, f.frequency, 700); n.connect(f); f.connect(g); g.gain.value = 0; g.connect(out); bed.wind = g; }
  /* Stadt: dumpfes Brummen */
  { const n = noise(), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'lowpass'; f.frequency.value = 160; n.connect(f); f.connect(g); g.gain.value = 0; g.connect(out); bed.city = g; }
  /* Wald: leises Blätterrauschen */
  { const n = noise(), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'highpass'; f.frequency.value = 3200; n.connect(f); f.connect(g); g.gain.value = 0; g.connect(out); bed.forest = g; }
  /* Eis: hohes Pfeifen */
  { const n = noise(), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'bandpass'; f.Q.value = 9; lfo(0.05, 500, f.frequency, 1900); n.connect(f); f.connect(g); g.gain.value = 0; g.connect(out); bed.ice = g; }
  /* Wüste: tiefer Ton unter dem Wind */
  { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 55; o.type = 'sine'; o.start(); o.connect(g); g.gain.value = 0; g.connect(out); bed.desert = g; }
  const LEVEL = { ocean: 0.55, wind: 0.32, city: 0.6, forest: 0.05, ice: 0.12, desert: 0.06 };
  let mix = {}, timer = 0;
  /* Einzelne Ereignisse: Vogel, Hupe, Eis-Knacken, Möwe */
  const env = (g, t, a, peak, r) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + r); };
  function bird() { const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); const f0 = 2200 + Math.random() * 1800; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.5), t + 0.07); o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.14); env(g, t, 0.01, 0.06, 0.16); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.25); }
  function horn() { const t = ac.currentTime, g = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; for (const fr of [392, 494]) { const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = fr * (0.95 + Math.random() * 0.1); o.connect(f); o.start(t); o.stop(t + 0.45); } env(g, t, 0.02, 0.025, 0.4); f.connect(g); g.connect(out); }
  function crack() { const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = buf; f.type = 'highpass'; f.frequency.value = 2500; env(g, t, 0.002, 0.35, 0.12); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + 0.2); }
  function gull() { const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1300, t); o.frequency.linearRampToValueAtTime(900, t + 0.3); const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; env(g, t, 0.03, 0.03, 0.3); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4); }
  const tick = () => {
    if (Math.random() < (mix.forest || 0) * 0.5) bird();
    if (Math.random() < (mix.city || 0) * 0.06) horn();
    if (Math.random() < (mix.ice || 0) * 0.08) crack();
    if (Math.random() < (mix.ocean || 0) * 0.03) gull();
  };
  return {
    ac,
    set(m, vol = 0.9) {
      mix = m; const t = ac.currentTime;
      for (const k in bed) bed[k].gain.setTargetAtTime((m[k] || 0) * LEVEL[k], t, 0.8);
      out.gain.setTargetAtTime(vol, t, 0.4);
      if (!timer) timer = setInterval(tick, 160);
    },
    stop() { clearInterval(timer); timer = 0; out.gain.setTargetAtTime(0, ac.currentTime, 0.2); setTimeout(() => ac.close().catch(() => {}), 600); }
  };
}

/* Was liegt unter der Mitte? Gezeichnete Kartenflächen um die Mitte zählen, dazu die Breite */
export function sample(map) {
  const c = map.project(map.getCenter()), r = 60;
  const box = [[c.x - r, c.y - r], [c.x + r, c.y + r]];
  const want = ['water', 'landcover', 'landuse', 'park', 'buildings'].filter(id => map.getLayer(id));
  let f = [];
  try { f = map.queryRenderedFeatures(box, { layers: want }); } catch {}
  const n = { water: 0, wood: 0, ice: 0, sand: 0, city: 0, grass: 0 };
  for (const x of f) {
    const id = x.layer.id, cls = x.properties && x.properties.class;
    if (id === 'water') n.water++;
    else if (id === 'buildings') n.city += 0.3;
    else if (id === 'landuse' && /residential|commercial|industrial|retail/.test(cls)) n.city++;
    else if (id === 'park' || cls === 'wood' || cls === 'forest') n.wood++;
    else if (cls === 'ice' || cls === 'glacier') n.ice++;
    else if (cls === 'sand' || cls === 'bare_rock') n.sand++;
    else if (cls === 'grass' || cls === 'farmland' || cls === 'scrub') n.grass++;
  }
  const lat = Math.abs(map.getCenter().lat), z = map.getZoom();
  const m = { ocean: 0, wind: 0.35, city: 0, forest: 0, ice: 0, desert: 0 };
  const tot = n.water + n.wood + n.ice + n.sand + n.city + n.grass;
  if (!tot) {
    /* nichts gezeichnet (weit draußen oder offenes Meer): Breite entscheidet */
    if (lat > 64) m.ice = 1; else m.ocean = z < 4 ? 0.6 : 1;
  } else {
    m.ocean = n.water / tot; m.forest = (n.wood + n.grass * 0.4) / tot; m.city = n.city / tot; m.ice = n.ice / tot; m.desert = n.sand / tot;
  }
  if (lat > 66) m.ice = Math.max(m.ice, 0.7);
  if (lat < 35 && lat > 15 && !m.city && !m.forest && m.ocean < 0.4) m.desert = Math.max(m.desert, 0.6);
  m.wind = Math.min(1, 0.25 + m.desert * 0.6 + m.ice * 0.5 + (z < 5 ? 0.3 : 0));
  return m;
}
const NAMES = { ocean: 'Meer', city: 'Stadt', forest: 'Natur', ice: 'Eis', desert: 'Wüste', wind: 'Wind' };

function soundMod(ctx) {
  const { map } = ctx;
  let E = null, mix = {}, vol = 0.9;
  const upd = () => { if (!E) return; mix = sample(map); E.set(mix, vol); map.getContainer().dataset.sound = Object.entries(mix).filter(([, v]) => v > 0.15).map(([k]) => k).join(','); ctx.refresh(); };
  return {
    key: 'sound', name: 'Klangkarte', ico: '♫', sub: 'WEB AUDIO',
    start() { E = engine(); E.ac.resume().catch(() => {}); map.on('moveend', upd); upd(); },
    stop() { map.off('moveend', upd); E && E.stop(); E = null; delete map.getContainer().dataset.sound; },
    card(h) {
      const parts = Object.entries(mix).filter(([, v]) => v > 0.08).sort((a, b) => b[1] - a[1]);
      const range = h('input', { type: 'range', min: '0', max: '1.5', step: '0.05', value: String(vol), class: 'lab-range', 'aria-label': 'Lautstärke' });
      range.addEventListener('input', () => { vol = +range.value; E && E.set(mix, vol); });
      return h('div', {}, h('div', { class: 'snd-bars' }, ...parts.map(([k, v]) => h('div', { class: 'snd-bar', style: `--v:${Math.min(1, v)}` }, h('i'), h('span', { class: 'mono' }, NAMES[k] + ' ' + Math.round(Math.min(1, v) * 100) + ' %')))),
        range, h('p', { class: 'lab-note' }, 'Flieg übers Meer, durch Städte, Wälder oder in die Arktis – der Klang folgt der Kartenmitte.'));
    }
  };
}

export const soundMods = ctx => [radioMod(ctx), soundMod(ctx)];
