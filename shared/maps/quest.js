/* Dulidan Maps · quest.js – Spiel-Ebenen: ISS live, Dulidan-Kapseln zum Einsammeln, Schatzsuche
   ISS: api.wheretheiss.at über den App-Proxy (Position alle 5 s, Bahn für die nächsten 95 Minuten).
   Kapseln und Schätze sind rein lokal; Punkte gehen an ctx.xp (lab.js).
   Aufbau: Hilfen · ISS · Kapseln · Schatzsuche */

const D = Math.PI / 180;
const nf = new Intl.NumberFormat('de-DE');
export const km = (a, b) => {
  const s = Math.sin((b.lat - a.lat) * D / 2) ** 2 + Math.cos(a.lat * D) * Math.cos(b.lat * D) * Math.sin((b.lng - a.lng) * D / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
};
/* Längen entfalten, damit Linien über die Datumsgrenze nicht quer über die Welt springen */
const unwrap = pts => { const o = []; let off = 0; pts.forEach((p, i) => { if (i) { const d = p[0] + off - o[i - 1][0]; if (d > 180) off -= 360; else if (d < -180) off += 360; } o.push([p[0] + off, p[1]]); }); return o; };
/* Großkreis zwischen zwei Punkten, n Zwischenpunkte */
function slerp(a, b, n) {
  const v = p => [Math.cos(p[1] * D) * Math.cos(p[0] * D), Math.cos(p[1] * D) * Math.sin(p[0] * D), Math.sin(p[1] * D)];
  const A = v(a), B = v(b), w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]))), out = [];
  for (let i = 0; i < n; i++) {
    const t = i / n, s = Math.sin(w) || 1, k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
    const x = k1 * A[0] + k2 * B[0], y = k1 * A[1] + k2 * B[1], z = k1 * A[2] + k2 * B[2];
    out.push([Math.atan2(y, x) / D, Math.atan2(z, Math.hypot(x, y)) / D]);
  }
  return out;
}

/* ===================== ISS ===================== */
function issMod(ctx) {
  const { map, h, proxy, toast, xp } = ctx;
  let T = 0, T2 = 0, mk = null, last = null, follow = false, anim = 0, cur = null;
  const API = 'https://api.wheretheiss.at/v1/satellites/25544';
  const el = () => {
    const e = h('div', { class: 'iss' }, h('i', { class: 'iss-ring' }), h('i', { class: 'iss-ring b' }), h('b', { class: 'iss-body' }, '✦'), h('span', { class: 'iss-tag mono' }, 'ISS'));
    e.addEventListener('click', ev => {
      ev.stopPropagation();
      const t = Date.now(), lastSeen = +localStorage.getItem('dw_maps_iss') || 0;
      /* einmal pro Umlauf (~92 Min.) gibt das Entdecken Punkte */
      if (t - lastSeen > 92 * 60000) { localStorage.setItem('dw_maps_iss', t); xp.add(50, 'iss', { x: ev.clientX, y: ev.clientY }); toast('ISS gesichtet! +50 XP'); }
      else toast(last ? `ISS · ${nf.format(Math.round(last.vel))} km/h · ${Math.round(last.alt)} km hoch` : 'ISS');
    });
    return e;
  };
  async function poll() {
    try {
      const d = await proxy(API);
      const p = { lng: +d.longitude, lat: +d.latitude, alt: +d.altitude, vel: +d.velocity, vis: d.visibility };
      if (!isFinite(p.lng)) return;
      const from = cur || p; last = p;
      if (!mk) { mk = new maplibregl.Marker({ element: el() }).setLngLat([p.lng, p.lat]).addTo(map); cur = p; }
      /* weich zum neuen Punkt gleiten (5 s), statt zu springen */
      cancelAnimationFrame(anim);
      const t0 = performance.now(), dl = ((p.lng - from.lng + 540) % 360) - 180;
      const step = now => {
        const k = Math.min(1, (now - t0) / 5000);
        cur = { lng: from.lng + dl * k, lat: from.lat + (p.lat - from.lat) * k };
        mk.setLngLat([cur.lng, cur.lat]);
        if (follow) map.setCenter([cur.lng, cur.lat]);
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
      map.getContainer().dataset.iss = p.lng.toFixed(2) + ',' + p.lat.toFixed(2);
      ctx.refresh();
    } catch { map.getContainer().dataset.iss = 'fehler'; }
  }
  async function track() {
    try {
      const now = Math.floor(Date.now() / 1000), pts = [];
      for (const part of [0, 1]) {
        const ts = Array.from({ length: 10 }, (_, i) => now + (part * 10 + i) * 300).join(',');
        const arr = await proxy(API + '/positions?' + new URLSearchParams({ timestamps: ts, units: 'kilometers' }));
        for (const x of arr || []) pts.push([+x.longitude, +x.latitude]);
      }
      if (pts.length < 2) return;
      const fine = [];
      for (let i = 0; i < pts.length - 1; i++) fine.push(...slerp(pts[i], pts[i + 1], 12));
      fine.push(pts[pts.length - 1]);
      map.getContainer().dataset.isstrack = fine.length;
      map.getSource('iss-track')?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: unwrap(fine) } });
    } catch {}
  }
  return {
    key: 'iss', flat: true, name: 'ISS live', ico: '✦', sub: 'WHERETHEISS.AT',
    async start() {
      if (!map.getSource('iss-track')) map.addSource('iss-track', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, lineMetrics: true });
      map.addLayer({ id: 'iss-track', type: 'line', source: 'iss-track', layout: { 'line-cap': 'round' },
        paint: { 'line-width': 2.4, 'line-dasharray': [1, 2], 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, '#7af3ff', 1, 'rgba(129,34,181,0)'] } });
      xp.show(true);
      await poll(); T = setInterval(poll, 5000);
      track(); T2 = setInterval(track, 10 * 60000);
      if (last) map.flyTo({ center: [last.lng, last.lat], zoom: Math.min(map.getZoom(), 2.6), duration: ctx.reduced ? 0 : 2400 });
    },
    stop() {
      clearInterval(T); clearInterval(T2); cancelAnimationFrame(anim);
      mk && mk.remove(); mk = null; cur = null; follow = false;
      if (map.getLayer('iss-track')) map.removeLayer('iss-track');
    },
    card(h) {
      return h('div', {},
        h('p', { class: 'lab-p' }, last ? `${nf.format(Math.round(last.vel))} km/h · ${Math.round(last.alt)} km hoch · ${last.vis === 'daylight' ? 'im Sonnenlicht' : 'im Erdschatten'}` : 'suche die ISS …'),
        h('div', { class: 'lab-btns' },
          h('button', { class: 'btn ghost' + (follow ? ' on' : ''), onclick: () => { follow = !follow; if (follow && cur) map.flyTo({ center: [cur.lng, cur.lat], zoom: 3.2 }); ctx.refresh(); } }, follow ? 'Folgen aus' : 'Kamera folgt der ISS')),
        h('p', { class: 'lab-note' }, 'Tippe auf die ISS: einmal pro Erdumrundung +50 XP.'));
    }
  };
}

/* ===================== Dulidan-Kapseln ===================== */
function capsMod(ctx) {
  const { map, h, xp, toast } = ctx;
  let caps = [];
  const RAR = [[0.03, 'gold', 150, 'LEGENDÄR'], [0.2, 'rare', 40, 'SELTEN'], [1, 'norm', 15, '']];
  function spawn(n) {
    const b = map.getBounds(), w = b.getEast() - b.getWest(), hh = b.getNorth() - b.getSouth();
    for (let i = 0; i < n; i++) {
      const r = Math.random(), [, cls, pts, label] = RAR.find(x => r < x[0]);
      const lng = b.getWest() + w * (0.1 + Math.random() * 0.8), lat = Math.max(-75, Math.min(78, b.getSouth() + hh * (0.15 + Math.random() * 0.7)));
      const e = h('div', { class: 'cap ' + cls, title: 'Dulidan-Kapsel' + (label ? ' · ' + label : '') }, h('i'), h('b', {}, 'D'));
      const c = { e, pts, label };
      e.addEventListener('click', ev => {
        ev.stopPropagation(); if (e.classList.contains('pop')) return;
        e.classList.add('pop');
        xp.add(pts, cls === 'gold' ? 'gold' : 'caps', { x: ev.clientX, y: ev.clientY });
        if (label) toast(`${label}E KAPSEL! +${pts} XP`);
        setTimeout(() => { c.m.remove(); caps = caps.filter(x => x !== c); ctx.refresh(); }, 650);
      });
      c.m = new maplibregl.Marker({ element: e }).setLngLat([lng, lat]).addTo(map);
      e.style.setProperty('--d', (Math.random() * 1.2).toFixed(2) + 's');
      caps.push(c);
    }
    ctx.refresh();
  }
  const inView = () => { const b = map.getBounds(); return caps.filter(c => b.contains(c.m.getLngLat())).length; };
  /* nach dem Verschieben neue Kapseln, damit es überall etwas zu finden gibt */
  const moved = () => { const b = map.getBounds(), vis = caps.filter(c => b.contains(c.m.getLngLat())); if (vis.length >= 3) return; caps.filter(c => !vis.includes(c)).forEach(c => c.m.remove()); caps = vis; spawn(6 - vis.length); };
  return {
    key: 'caps', name: 'Kapseln', ico: '⬢', sub: 'XP SAMMELN',
    start() { xp.show(true); spawn(7); map.on('moveend', moved); },
    stop() { map.off('moveend', moved); caps.forEach(c => c.m.remove()); caps = []; },
    card(h) {
      const s = xp.get();
      return h('div', {}, h('p', { class: 'lab-p' }, `${inView()} Kapseln in Sicht · ${s.caps + s.gold} gesammelt${s.gold ? ` · ${s.gold}× legendär` : ''}`),
        h('p', { class: 'lab-note' }, 'Verschieb die Karte – überall tauchen neue auf. Gold = legendär (+150).'));
    }
  };
}

/* ===================== Schatzsuche ===================== */
const SPOTS = [
  ['Eiffelturm', 'Ein eiserner Turm, 330 m hoch, zur Weltausstellung 1889 gebaut.', 2.2945, 48.8584],
  ['Kolosseum', 'Hier kämpften Gladiatoren vor 50.000 Zuschauern.', 12.4922, 41.8902],
  ['Freiheitsstatue', 'Eine grüne Dame mit Fackel, ein Geschenk aus Frankreich.', -74.0445, 40.6892],
  ['Machu Picchu', 'Eine Inka-Stadt hoch in den Anden, lange von der Welt vergessen.', -72.545, -13.1631],
  ['Taj Mahal', 'Ein Grabmal aus weißem Marmor, aus Liebe gebaut.', 78.0421, 27.1751],
  ['Chinesische Mauer (Badaling)', 'Ein Bauwerk über tausende Kilometer, gegen Reiter aus dem Norden.', 116.0169, 40.3597],
  ['Pyramiden von Gizeh', 'Das einzige erhaltene der sieben antiken Weltwunder.', 31.1342, 29.9792],
  ['Opernhaus Sydney', 'Dächer wie Segel an einem Hafen am anderen Ende der Welt.', 151.2153, -33.8568],
  ['Christus-Statue', 'Breitet die Arme über einer Stadt am Zuckerhut aus.', -43.2105, -22.9519],
  ['Petra', 'Eine Stadt, direkt in rosa Felsen gemeißelt.', 35.4444, 30.3285],
  ['Angkor Wat', 'Der größte Tempel der Welt, mitten im Dschungel.', 103.867, 13.4125],
  ['Stonehenge', 'Ein Kreis aus riesigen Steinen, 5.000 Jahre alt, auf einer Ebene.', -1.8262, 51.1789],
  ['Neuschwanstein', 'Das Märchenschloss eines Königs, Vorbild für einen Film-Konzern.', 10.7498, 47.5576],
  ['Kölner Dom', 'Über 600 Jahre Bauzeit, zwei Türme am Rhein.', 6.9583, 50.9413],
  ['Brandenburger Tor', 'Ein Tor mit Pferdewagen oben drauf, einst an einer Mauer.', 13.3777, 52.5163],
  ['Akropolis', 'Ein Tempel für eine Göttin der Weisheit auf einem Felsen.', 23.7257, 37.9715],
  ['Burj Khalifa', 'Das höchste Gebäude der Welt, mitten in der Wüste.', 55.2744, 25.1972],
  ['Golden Gate Bridge', 'Eine rote Brücke im Nebel an einer Meerenge.', -122.4783, 37.8199],
  ['Mount Everest', 'Hier ist die Welt am höchsten.', 86.925, 27.9881],
  ['Uluru', 'Ein roter Riesenfelsen mitten im leeren Herzen eines Kontinents.', 131.0369, -25.3444],
  ['Niagarafälle', 'Gewaltige Wasserfälle an einer Grenze zweier Länder.', -79.0742, 43.0799],
  ['Fuji', 'Ein perfekter Vulkankegel, oft mit Schnee bedeckt.', 138.7274, 35.3606],
  ['Kreml', 'Rote Mauern und Zwiebeltürme in einer Hauptstadt im Osten.', 37.6176, 55.752],
  ['Sagrada Família', 'Eine Kirche, an der seit 1882 gebaut wird.', 2.1744, 41.4036],
  ['Chichén Itzá', 'Eine Stufenpyramide der Maya; zur Tagundnachtgleiche kriecht eine Schattenschlange herab.', -88.5686, 20.6843],
  ['Iguazú-Fälle', 'Hunderte Wasserfälle im Regenwald an einer Dreiländergrenze.', -54.4367, -25.6953],
  ['Kilimandscharo', 'Ein Berg mit Schnee, fast am Äquator.', 37.3556, -3.0674],
  ['Victoriafälle', 'Der „Rauch, der donnert“ an einem großen Fluss im Süden.', 25.8572, -17.9243],
  ['Matterhorn', 'Ein Berg so spitz wie auf einer Schokoladen-Packung.', 7.6586, 45.9763],
  ['Big Ben', 'Eine berühmte Glocke in einem Uhrturm an einem Parlament.', -0.1246, 51.5007],
  ['Atomium', 'Ein riesiges Eisen-Molekül aus neun Kugeln.', 4.3417, 50.8949],
  ['Schiefer Turm von Pisa', 'Ein Glockenturm, der sich seit Jahrhunderten neigt.', 10.3966, 43.723],
  ['Hagia Sophia', 'Eine Kuppel zwischen zwei Kontinenten, fast 1.500 Jahre alt.', 28.98, 41.0086],
  ['Galápagos', 'Inseln, die einen Forscher auf die Idee der Evolution brachten.', -90.9656, -0.9538],
  ['Nordkap', 'Fast der nördlichste Punkt Europas, Mitternachtssonne inklusive.', 25.7836, 71.1685],
  ['Grand Canyon', 'Ein Fluss hat hier 1,8 km tief in den Fels geschnitten.', -112.1129, 36.1069],
  ['Halong-Bucht', 'Tausende Kalksteininseln ragen aus grünem Meer.', 107.1839, 20.9101],
  ['Moai der Osterinsel', 'Steinköpfe auf der einsamsten bewohnten Insel.', -109.3497, -27.1127],
  ['Santorini', 'Weiße Häuser mit blauen Kuppeln am Rand eines Vulkankraters.', 25.4615, 36.3932],
  ['Mont-Saint-Michel', 'Ein Kloster auf einem Felsen, den die Flut zur Insel macht.', -1.5115, 48.636]
].map(([n, hint, lng, lat]) => ({ n, hint, lng, lat }));
const DIR = ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'];
const bearing = (a, b) => { const y = Math.sin((b.lng - a.lng) * D) * Math.cos(b.lat * D), x = Math.cos(a.lat * D) * Math.sin(b.lat * D) - Math.sin(a.lat * D) * Math.cos(b.lat * D) * Math.cos((b.lng - a.lng) * D); return (Math.atan2(y, x) / D + 360) % 360; };
const heat = d => d < 120 ? ['GEFUNDEN', '#ffd27a'] : d < 400 ? ['kochend heiß', '#ff4d6d'] : d < 900 ? ['heiß', '#ff7a4d'] : d < 1800 ? ['warm', '#ffb36b'] : d < 3500 ? ['lauwarm', '#ff7ae6'] : d < 7000 ? ['kalt', '#8a7aff'] : ['eiskalt', '#7af3ff'];

function treasureMod(ctx) {
  const { map, h, xp, toast } = ctx;
  let goal = null, tries = [], marks = [], done = false;
  const MAX = 8;
  const pick = () => {
    const recent = JSON.parse(localStorage.getItem('dw_maps_tr') || '[]');
    const pool = SPOTS.filter(s => !recent.includes(s.n));
    goal = pool[Math.floor(Math.random() * pool.length)] || SPOTS[0];
    localStorage.setItem('dw_maps_tr', JSON.stringify([...recent, goal.n].slice(-15)));
    tries = []; done = false; marks.forEach(m => m.remove()); marks = [];
    map.getContainer().dataset.treasure = goal.n;   /* für Tests */
    ctx.refresh();
  };
  const mark = (lng, lat, txt, col, big) => {
    const e = h('div', { class: 'tr-mk' + (big ? ' big' : ''), style: `--c:${col}` }, h('i'), h('span', { class: 'mono' }, txt));
    marks.push(new maplibregl.Marker({ element: e }).setLngLat([lng, lat]).addTo(map));
  };
  function finish(won, pt) {
    done = true;
    if (won) {
      const pts = Math.max(40, 260 - 30 * (tries.length - 1));
      xp.add(pts, 'treasure', pt);
      toast(`Schatz gefunden: ${goal.n}! +${pts} XP`);
      const b = document.createElement('div'); b.className = 'tr-boom'; document.body.append(b); setTimeout(() => b.remove(), 1600);
    } else toast('Keine Versuche mehr – der Schatz lag bei: ' + goal.n);
    mark(goal.lng, goal.lat, '✕ ' + goal.n, '#ffd27a', true);
    map.flyTo({ center: [goal.lng, goal.lat], zoom: 11, pitch: 50, duration: ctx.reduced ? 0 : 3200, essential: true });
    ctx.refresh();
  }
  return {
    key: 'treasure', flat: true, name: 'Schatzsuche', ico: '✕', sub: 'RATEN · XP',
    start() { ctx.treasureGoal = () => goal;   /* für Tests */
      ctx.claim(this); xp.show(true); pick(); toast('Schatzsuche: Tippe auf die Karte, wo du den Schatz vermutest'); },
    stop() { ctx.release(this); marks.forEach(m => m.remove()); marks = []; goal = null; },
    click(e) {
      if (!goal || done) return;
      const p = { lng: e.lngLat.lng, lat: e.lngLat.lat }, d = km(p, goal), [word, col] = heat(d);
      tries.push({ d, word });
      mark(p.lng, p.lat, word === 'GEFUNDEN' ? '★' : nf.format(Math.round(d)) + ' km', col);
      if (d < 120) return finish(true, e.point);
      if (tries.length >= MAX) return finish(false);
      toast(`${word[0].toUpperCase() + word.slice(1)}! ${nf.format(Math.round(d))} km` + (tries.length >= 3 ? ' · Richtung ' + DIR[Math.round(bearing(p, goal) / 45) % 8] : ''));
      ctx.refresh();
    },
    card(h) {
      if (!goal) return h('p', { class: 'lab-p' }, '…');
      const last = tries[tries.length - 1];
      return h('div', {},
        h('p', { class: 'lab-hint' }, '„' + goal.hint + '“'),
        h('div', { class: 'tr-tries' }, ...Array.from({ length: MAX }, (_, i) => h('i', { class: i < tries.length ? 'used' : '', style: tries[i] ? `--c:${heat(tries[i].d)[1]}` : '' }))),
        h('p', { class: 'lab-p' }, done ? (last && last.d < 120 ? 'Gefunden: ' + goal.n : 'Aufgelöst: ' + goal.n) : last ? `Zuletzt: ${last.word} (${nf.format(Math.round(last.d))} km) · ${MAX - tries.length} Versuche übrig` : MAX + ' Versuche · tippe auf die Karte'),
        h('div', { class: 'lab-btns' },
          done ? null : h('button', { class: 'btn ghost', onclick: () => finish(false) }, 'Auflösen'),
          h('button', { class: 'btn', onclick: () => { pick(); map.flyTo({ center: [10, 30], zoom: 1.6, pitch: 0, duration: ctx.reduced ? 0 : 1800 }); } }, 'Neuer Schatz')));
    }
  };
}

export const questMods = ctx => [issMod(ctx), capsMod(ctx), treasureMod(ctx)];
