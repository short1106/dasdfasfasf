/* Dulidan Maps · tv.js – Welt-TV: frei empfangbare Sender je Land, direkt in der Karte
   Senderlisten: iptv-org (gemeinfrei, github.com/iptv-org/iptv, Ordner streams/<land>.m3u) über den App-Proxy.
   Abspielen: HLS über hls.js (am PC nötig, Android-WebView kann HLS selbst). Nur https-Streams; was nicht läuft,
   meldet „spielt gerade nicht“ und springt auf Wunsch weiter. Wir speichern und verbreiten nichts, die Liste zeigt nur
   öffentlich angebotene Streams der Sender.
   Aufbau: Liste lesen · Player-Fenster · Modul */
import { COUNTRIES } from './news.js';

const M3U = 'https://raw.githubusercontent.com/iptv-org/iptv/master/streams/';
const fc = f => ({ type: 'FeatureCollection', features: f });

/* #EXTINF:-1 tvg-id="…" tvg-logo="…",Name (720p) [Geo-blocked]  →  { name, url, res, geo, part } */
export function parseM3U(text) {
  const out = [], seen = new Set();
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const l = raw.trim();
    if (l.startsWith('#EXTINF')) {
      const name = l.slice(l.lastIndexOf(',') + 1).trim();
      cur = {
        name: name.replace(/\s*\(\d{3,4}[pi]\)/, '').replace(/\s*\[[^\]]*\]/g, '').trim(),
        res: (/\((\d{3,4})[pi]\)/.exec(name) || [])[1] || '',
        geo: /\[Geo-blocked\]/i.test(name), part: /\[Not 24\/7\]/i.test(name),
        logo: (/tvg-logo="([^"]*)"/.exec(l) || [])[1] || ''
      };
    /* nur https (sonst blockt der Browser); 127.0.0.1 nur für den lokalen Test-Sender */
    } else if (cur && /^(https:\/\/|http:\/\/127\.0\.0\.1:)/i.test(l)) {
      /* gleicher Sender mehrfach (verschiedene Auflösungen): den ersten nehmen */
      if (cur.name && !seen.has(cur.name.toLowerCase())) { seen.add(cur.name.toLowerCase()); out.push({ ...cur, url: l }); }
      cur = null;
    } else if (l && !l.startsWith('#')) cur = null;
  }
  return out;
}

let hlsP = null;
const loadHls = () => hlsP || (hlsP = new Promise(res => {
  if (window.Hls) return res(window.Hls);
  const s = document.createElement('script'); s.src = '/vendor/hls/hls.light.min.js';
  s.onload = () => res(window.Hls || null); s.onerror = () => res(null);
  document.head.append(s);
}));

function tvMod(ctx) {
  const { map, h, proxy, toast } = ctx;
  let land = null, list = [], idx = -1, win = null, video = null, hls = null, state = '', filter = '';
  const cache = new Map();

  function player() {
    if (win) return;
    video = h('video', { class: 'tv-video', playsinline: '', autoplay: '' });
    const title = h('b', { class: 'tv-title' }), sub = h('span', { class: 'tv-sub mono' });
    const bar = h('div', { class: 'tv-bar' }, h('i', { class: 'tv-live mono' }, 'LIVE'), h('div', { class: 'tv-meta' }, title, sub),
      h('button', { class: 'tv-b', title: 'Voriger Sender', onclick: () => step(-1) }, '‹'),
      h('button', { class: 'tv-b', title: 'Nächster Sender', onclick: () => step(1) }, '›'),
      h('button', { class: 'tv-b', title: 'Vollbild', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : win.requestFullscreen()).catch(() => {}) }, '⛶'),
      h('button', { class: 'tv-b', title: 'Schließen', onclick: () => stopPlay(true) }, '×'));
    win = h('div', { class: 'tv-win', id: 'tvWin' }, h('div', { class: 'tv-screen' }, video, h('div', { class: 'tv-static' }), h('div', { class: 'tv-msg mono' })), bar);
    document.body.append(win);
    /* Fenster an der Leiste verschieben */
    let drag = null;
    bar.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const r = win.getBoundingClientRect(); drag = { x: e.clientX - r.left, y: e.clientY - r.top }; bar.setPointerCapture(e.pointerId); });
    bar.addEventListener('pointermove', e => { if (!drag) return; win.style.left = Math.max(0, Math.min(innerWidth - 120, e.clientX - drag.x)) + 'px'; win.style.top = Math.max(0, Math.min(innerHeight - 60, e.clientY - drag.y)) + 'px'; win.style.right = 'auto'; win.style.bottom = 'auto'; });
    bar.addEventListener('pointerup', () => { drag = null; });
    video.addEventListener('playing', () => setState('läuft'));
    video.addEventListener('waiting', () => setState('puffert …'));
  }
  function setState(s) {
    state = s;
    if (win) { win.dataset.state = s; win.querySelector('.tv-msg').textContent = s === 'läuft' ? '' : s.toUpperCase(); win.classList.toggle('noise', s !== 'läuft'); }
    map.getContainer().dataset.tv = (list[idx] ? list[idx].name : '') + '|' + s;
    ctx.refresh();
  }
  async function play(i) {
    const ch = list[i]; if (!ch) return;
    idx = i; player();
    win.querySelector('.tv-title').textContent = ch.name;
    win.querySelector('.tv-sub').textContent = [land && land.de, ch.res && ch.res + 'p', ch.geo && 'nur im Land', ch.part && 'nicht rund um die Uhr'].filter(Boolean).join(' · ');
    if (hls) { hls.destroy(); hls = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    setState('verbinde …');
    const fail = () => { if (list[idx] === ch) setState('spielt gerade nicht'); };
    const tm = setTimeout(() => { if (list[idx] === ch && state !== 'läuft') fail(); }, 15000);
    video.onplaying = () => clearTimeout(tm);
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      /* Android-WebView: HLS eingebaut */
      video.src = ch.url; video.onerror = fail;
      video.play().catch(() => {});
      return;
    }
    const Hls = await loadHls();
    if (list[idx] !== ch) return;
    if (!Hls || !Hls.isSupported()) { setState('Player fehlt'); return; }
    hls = new Hls({ enableWorker: true, lowLatencyMode: false, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 1 });
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) { fail(); hls && hls.destroy(); hls = null; } });
    hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
    hls.loadSource(ch.url); hls.attachMedia(video);
  }
  const step = d => { if (list.length) play((idx + d + list.length) % list.length); };
  function stopPlay(closeWin) {
    if (hls) { hls.destroy(); hls = null; }
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    if (closeWin && win) { win.remove(); win = null; video = null; }
    idx = -1; state = ''; ctx.refresh();
  }
  async function pick(c) {
    /* neues Land: laufenden Sender anhalten, das Fenster bleibt für den nächsten */
    if (idx >= 0) stopPlay(false);
    land = c; list = []; filter = ''; state = 'lade Sender …'; ctx.refresh();
    try {
      let l = cache.get(c.iso);
      if (!l) {
        const r = await fetch('/api/fetch?' + new URLSearchParams({ u: M3U + c.iso.toLowerCase() + '.m3u' }), { headers: { 'x-dw': '1' } }).then(x => x.json());
        if (r.status === 404) l = [];
        else if (r.status >= 400 || !r.body) throw new Error('nicht erreichbar');
        else l = parseM3U(r.body);
        cache.set(c.iso, l);
      }
      if (land !== c) return;
      list = l; state = l.length ? '' : 'keine freien Sender';
      map.getContainer().dataset.tvland = c.iso + ':' + l.length;
    } catch { state = 'Senderliste gerade nicht erreichbar'; }
    map.getSource('tv-c')?.setData(fc(COUNTRIES.map(x => ({ type: 'Feature', properties: { iso: x.iso, n: x.de, sel: x === land ? 1 : 0 }, geometry: { type: 'Point', coordinates: [x.lng, x.lat] } }))));
    ctx.refresh();
  }
  function onPick(e) { const f = e.features && e.features[0]; if (f) pick(COUNTRIES.find(c => c.iso === f.properties.iso)); }
  const cursor = () => { map.getCanvas().style.cursor = 'pointer'; }, uncursor = () => { map.getCanvas().style.cursor = ''; };
  return {
    key: 'tv', name: 'Welt-TV', ico: '▣', sub: 'IPTV-ORG · LIVE', flat: true,
    start() {
      if (!map.getSource('tv-c')) map.addSource('tv-c', { type: 'geojson', data: fc([]) });
      map.getSource('tv-c').setData(fc(COUNTRIES.map(x => ({ type: 'Feature', properties: { iso: x.iso, n: x.de, sel: 0 }, geometry: { type: 'Point', coordinates: [x.lng, x.lat] } }))));
      const before = map.getLayer('place-small') ? 'place-small' : undefined;
      map.addLayer({ id: 'tv-glow', type: 'circle', source: 'tv-c', paint: { 'circle-radius': ['case', ['==', ['get', 'sel'], 1], 22, 11], 'circle-color': '#ffc27a', 'circle-blur': 1, 'circle-opacity': 0.45 } }, before);
      map.addLayer({ id: 'tv-c', type: 'circle', source: 'tv-c', paint: { 'circle-radius': ['case', ['==', ['get', 'sel'], 1], 7, 4], 'circle-color': '#fff1c9', 'circle-stroke-color': '#ffc27a', 'circle-stroke-width': 1.5 } }, before);
      map.addLayer({ id: 'tv-name', type: 'symbol', source: 'tv-c', minzoom: 2.6, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top' }, paint: { 'text-color': '#ffe2b8', 'text-halo-color': '#07060b', 'text-halo-width': 1.4 } });
      map.on('click', 'tv-c', onPick); map.on('mouseenter', 'tv-c', cursor); map.on('mouseleave', 'tv-c', uncursor);
      toast('Welt-TV: Tippe auf ein Land');
      /* Land unter der Kartenmitte gleich vorschlagen */
      const c = map.getCenter();
      const near = COUNTRIES.slice().sort((a, b) => ((a.lng - c.lng) ** 2 + (a.lat - c.lat) ** 2) - ((b.lng - c.lng) ** 2 + (b.lat - c.lat) ** 2))[0];
      if (near) pick(near);
    },
    stop() {
      stopPlay(true);
      map.off('click', 'tv-c', onPick); map.off('mouseenter', 'tv-c', cursor); map.off('mouseleave', 'tv-c', uncursor);
      for (const id of ['tv-name', 'tv-c', 'tv-glow']) if (map.getLayer(id)) map.removeLayer(id);
      land = null; list = [];
    },
    esc() { if (win) { stopPlay(true); return true; } return false; },
    card(h) {
      const inp = h('input', { class: 'lab-in', placeholder: 'Sender suchen …', value: filter, spellcheck: 'false' });
      const shown = list.map((c, i) => ({ c, i })).filter(x => !filter || x.c.name.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);
      const ul = h('ul', { class: 'lab-list tv-list' }, ...shown.map(({ c, i }) => h('li', { class: i === idx ? 'on' : '', onclick: () => play(i) },
        h('b', {}, c.name), h('span', { class: 'mono' }, [c.res && c.res + 'p', c.geo && 'NUR IM LAND'].filter(Boolean).join(' · ')))));
      inp.addEventListener('input', () => { filter = inp.value; const pos = inp.selectionStart; ctx.refresh(); const n = document.querySelector('.lab-card[data-k=tv] .lab-in'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
      return h('div', {},
        h('p', { class: 'lab-p' }, land ? `${land.de}: ${list.length} Sender` + (state && idx < 0 ? ' · ' + state : '') : 'Tippe auf ein Land'),
        idx >= 0 ? h('p', { class: 'lab-p tv-now' }, '▶ ' + list[idx].name + ' · ' + state) : null,
        list.length > 8 ? inp : null, list.length ? ul : null,
        idx >= 0 && state === 'spielt gerade nicht' ? h('div', { class: 'lab-btns' }, h('button', { class: 'btn', onclick: () => step(1) }, 'Nächster Sender')) : null,
        h('p', { class: 'lab-note' }, 'Öffentlich angebotene Streams aus der freien Liste von iptv-org. Manche laufen nur im eigenen Land oder nicht rund um die Uhr.'));
    }
  };
}

export const tvMods = ctx => [tvMod(ctx)];
