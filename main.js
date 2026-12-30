'use strict';
/* Dulidan Web · Main-Prozess
   Aufbau: Protokoll · Fenster · Tabs (WebContentsView) · Enthüllung · Shortcuts · Downloads · Passwörter · IPC
   Module: main/passwords.js (Tresor) · main/adblock.js (Werbeblocker) · main/contextmenu.js (Rechtsklick) */

const electron = require('electron');
const { app, BrowserWindow, WebContentsView, ipcMain, protocol, net, session, shell, clipboard, nativeImage } = electron;
const path = require('node:path');
const fs = require('node:fs');
const vault = require('./main/passwords.js');
const wallet = require('./main/wallet.js');
const adblock = require('./main/adblock.js');
const updater = require('./main/updater.js');
const lyrics = require('./main/lyrics.js');
const translateModels = require('./main/translate-models.js');
const goals = require('./main/goals.js');
const watcher = require('./main/watcher.js');
const account = require('./main/account.js');
const timetravel = require('./main/timetravel.js');
const together = require('./main/together.js');
const remote = require('./main/remote.js');
const friends = require('./main/friends.js');
const pet = require('./main/pet.js');
const race = require('./main/race.js');
const graffiti = require('./main/graffiti.js');
const { pageMenu } = require('./main/contextmenu.js');
const { exportDesign } = require('./main/designexport.js');
const neon = require('./main/neondark.js');
const tools = require('./main/tools.js');
const kino = require('./main/kino.js');     /* Kino-Saal 3D im Zusammen-Raum */   /* Notfall-Kapsel, Seiten-Archäologe, Temp-Mail */
const DESTROY_AGENT = fs.readFileSync(path.join(__dirname, 'main', 'destroy-agent.js'), 'utf8');
/* Destruktor in die sichtbare Seite setzen (isolierte Welt 1345); Spuren bleiben bis zum Neuladen */
function destroyPage(wc) {
  if (!wc || wc.isDestroyed()) return;
  wc.focus();
  wc.executeJavaScriptInIsolatedWorld(1345, [{ code: DESTROY_AGENT }]).catch(e => { if (process.env.DW_DEBUG) console.log('[destroy]', e.message); });
  ui('destroy-on', {});
}

const ROOT = __dirname;
const UI_URL = 'dulidan://app/ui/index.html';
const ERROR_URL = 'dulidan://app/ui/error.html';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
};
/* Lokaler Übersetzer: die Bergamot-Engine wird unter /vendor/bergamot/ ausgeliefert */
const VENDOR = {
  '/vendor/bergamot/': path.join(ROOT, 'node_modules', '@browsermt', 'bergamot-translator') + path.sep,
  '/vendor/maplibre/': path.join(ROOT, 'node_modules', 'maplibre-gl', 'dist') + path.sep,   /* Dulidan Maps */
  '/vendor/hls/': path.join(ROOT, 'node_modules', 'hls.js', 'dist') + path.sep   /* Maps: Welt-TV (HLS-Streams) */
};
/* Dulidan Maps: Kartenkacheln + Schriften von OpenFreeMap (frei, ohne Schlüssel); DW_MAP_BASE nur für Tests */
const MAP_CONFIG = process.env.DW_MAP_BASE
  ? { tiles: process.env.DW_MAP_BASE + '/planet', glyphs: process.env.DW_MAP_BASE + '/fonts/{fontstack}/{range}.pbf' }
  : { tiles: 'https://tiles.openfreemap.org/planet', glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf' };

protocol.registerSchemesAsPrivileged([
  { scheme: 'dulidan', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }   /* stream: Audio/Video aus dulidan:// (Weltradio-Durchreicher) */ }
]);

/* ===== Protokoll: liefert nur /ui, /assets und /shared aus, dazu den Such-Proxy ===== */
/* Die eigene Ergebnisseite holt Treffer über den Main-Prozess, aber nur von diesen Quellen */
const PROXY_HOSTS = new Set(['html.duckduckgo.com', 'lite.duckduckgo.com', 'duckduckgo.com', 'de.wikipedia.org', 'api.mymemory.translated.net',
  'photon.komoot.io', 'routing.openstreetmap.de', 'get.geojs.io',   /* Maps: Ortssuche, Routen, ungefährer Standort */
  'api.open-meteo.com', 'geocoding-api.open-meteo.com', 'api.frankfurter.dev', 'api.openligadb.de', 'api.jolpi.ca',   /* Sofort-Antworten: Wetter, EZB-Kurse, Fußball, Formel 1 */
  'api.gdeltproject.org', 'news.google.com',
  'opensky-network.org',   /* Maps: echte Flugzeuge (OpenSky) */   /* Maps: News pro Land (GDELT, Ausweich Google-News-RSS) */
  'api.wheretheiss.at', 'earthquake.usgs.gov', 'services.swpc.noaa.gov', 'www.nhc.noaa.gov',   /* Maps: ISS, Erdbeben, Polarlicht, Stürme */
  'de1.api.radio-browser.info', 'api.panoramax.xyz',   /* Maps: Weltradio, Straßenbilder */
  'raw.githubusercontent.com']);   /* Maps: Ländergrenzen heute und historisch – nur die Pfade aus PROXY_PATHS */
/* Bei GitHub nur diese zwei Datensätze, nicht beliebige Dateien */
const PROXY_PATHS = { 'raw.githubusercontent.com': ['/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson', '/aourednik/historical-basemaps/master/geojson/', '/iptv-org/iptv/master/streams/'] };
/* GDELT braucht für Länder-Abfragen oft länger als 9 s */
const SLOW_HOSTS = new Set(['api.gdeltproject.org', 'api.openligadb.de', 'raw.githubusercontent.com']);
const OSM_HOSTS = new Set(['photon.komoot.io', 'routing.openstreetmap.de', 'de1.api.radio-browser.info', 'api.panoramax.xyz']);
let proxySes = null;
/* Eigene Session im Speicher: kein Werbeblocker dazwischen, keine Cookies der Webseiten */
function proxySession() {
  if (!proxySes) {
    proxySes = session.fromPartition('dw-proxy');
    /* DuckDuckGo liefert Bilder/Videos/News nur mit eigenem Referer; als fetch-Header verbietet Chromium ihn */
    proxySes.webRequest.onBeforeSendHeaders((d, cb) => {
      const h = d.requestHeaders;
      if (/duckduckgo\.com/.test(d.url)) h.Referer = 'https://duckduckgo.com/';
      cb({ requestHeaders: h });
    });
  }
  return proxySes;
}
/* Sprachpakete für den Übersetzer: einmal laden, geprüft zwischenspeichern, danach offline */
async function modelRoute(req, u) {
  if (req.headers.get('x-dw') !== '1') return new Response('Forbidden', { status: 403 });
  if (u.searchParams.get('f') === '__installed') return Response.json(translateModels.installed());
  try {
    const buf = await translateModels.get(String(u.searchParams.get('f') || ''));
    return new Response(buf, { headers: { 'content-type': 'application/octet-stream' } });
  } catch (e) {
    if (process.env.DW_DEBUG) console.log('[modell]', u.searchParams.get('f'), e.message);
    return new Response(e.message, { status: 502 });
  }
}
async function searchProxy(req, u) {
  /* Eigener Header: fremde Seiten könnten ihn nur mit CORS-Vorabanfrage senden, und die beantworten wir nie */
  if (req.headers.get('x-dw') !== '1') return new Response('Forbidden', { status: 403 });
  let target;
  try { target = new URL(u.searchParams.get('u') || ''); } catch { return new Response('Bad request', { status: 400 }); }
  if (target.protocol !== 'https:' || !PROXY_HOSTS.has(target.hostname)) return new Response('Forbidden', { status: 403 });
  const only = PROXY_PATHS[target.hostname];
  if (only && (target.pathname.includes('..') || !only.some(p => target.pathname === p || (p.endsWith('/') && target.pathname.startsWith(p))))) return new Response('Forbidden', { status: 403 });
  const post = u.searchParams.get('post');
  /* Nur für Tests: Anfragen an einen lokalen Nachbau der Quellen umleiten */
  const href = process.env.DW_PROXY_BASE ? process.env.DW_PROXY_BASE + '/' + target.hostname + target.pathname + target.search : target.href;
  try {
    const r = await proxySession().fetch(href, {
      method: post != null ? 'POST' : 'GET',
      body: post != null ? post : undefined,
      headers: {
        /* Die freien OSM-Dienste wünschen eine erkennbare App-Kennung */
        'user-agent': OSM_HOSTS.has(target.hostname) ? 'DulidanWeb/' + app.getVersion() + ' (+https://github.com/short1106/dasdfasfasf)' : app.userAgentFallback,
        'accept-language': 'de-DE,de;q=0.9,en;q=0.6',
        ...(post != null ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
      },
      signal: AbortSignal.timeout(SLOW_HOSTS.has(target.hostname) ? 25000 : 9000)
    });
    const body = (await r.text()).slice(0, 4 * 1024 * 1024);
    return Response.json({ status: r.status, body });
  } catch (e) {
    if (process.env.DW_DEBUG) console.log('[proxy]', href, e.message);
    return Response.json({ status: 599, body: '' });
  }
}
/* Weltradio: viele Sender (z. B. in Nordkorea, Afrika, Lateinamerika) senden nur über http, das blockt die sichere Seite.
   Main reicht den Ton durch – aber nur für Sender, die Radio-Browser unter dieser ID führt (keine freie Weiterleitung). */
const RB_HOST = 'https://de1.api.radio-browser.info';
async function radioRelay(req, u) {
  if (u.searchParams.has('probe')) return new Response('ok');
  const id = String(u.searchParams.get('id') || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Bad request', { status: 400 });
  const base = process.env.DW_PROXY_BASE ? process.env.DW_PROXY_BASE + '/de1.api.radio-browser.info' : RB_HOST;
  try {
    const ua = 'DulidanWeb/' + app.getVersion() + ' (+https://github.com/short1106/dasdfasfasf)';
    const info = await (await proxySession().fetch(base + '/json/stations/byuuid/' + id, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(9000) })).json();
    const url = info && info[0] && (info[0].url_resolved || info[0].url);
    if (!url || !/^https?:\/\//i.test(url)) return new Response('Not found', { status: 404 });
    const r = await proxySession().fetch(url, { headers: { 'user-agent': ua, 'icy-metadata': '0' }, signal: req.signal });
    const type = r.headers.get('content-type') || 'audio/mpeg';
    /* nur Ton – keine Webseiten oder sonstigen Inhalte durchreichen */
    if (!r.ok || !/^(audio\/|application\/ogg|application\/octet-stream)/i.test(type)) return new Response('Kein Radio-Ton', { status: 502 });
    return new Response(r.body, { headers: { 'content-type': type, 'cache-control': 'no-store' } });
  } catch (e) {
    if (process.env.DW_DEBUG) console.log('[radio]', id, e.message);
    return new Response('Sender nicht erreichbar', { status: 502 });
  }
}
/* Seiten-Archäologe: Main fragt das Archiv, die Oberfläche zeigt nur ein Angebot (Inkognito: gar nicht) */
async function offerArchive(t, url, code) {
  if (t.incognito || !/^https?:/i.test(url)) return;
  const r = await tools.dig(url);
  if (!r || !t.view || t.view.webContents.isDestroyed()) return;
  ui('archaeo', { id: t.id, url, code, ts: r.ts, href: r.href });
}
function serveApp(ses) {
  const allowed = [path.join(ROOT, 'ui') + path.sep, path.join(ROOT, 'assets') + path.sep, path.join(ROOT, 'shared') + path.sep];
  ses.protocol.handle('dulidan', async req => {
    const u = new URL(req.url);
    if (u.host !== 'app') return new Response('Not found', { status: 404 });
    if (u.pathname === '/api/fetch') return searchProxy(req, u);
    if (u.pathname === '/api/model') return modelRoute(req, u);
    if (u.pathname === '/api/radio') return radioRelay(req, u);
    /* Torjubel: „Mein Verein“ setzen/lesen (nur eigene Seiten mit x-dw) */
    if (u.pathname === '/api/club') {
      if (req.headers.get('x-dw') !== '1') return new Response('Forbidden', { status: 403 });
      if (u.searchParams.has('off')) goals.set(null);
      else if (u.searchParams.get('set')) goals.set(u.searchParams.get('set'), u.searchParams.get('name'));
      return Response.json(goals.get());
    }
    if (u.pathname === '/api/mapconfig') return Response.json(MAP_CONFIG);
    /* Dulidan-Konto: Anmelden, Sync, Geräte (nur eigene Seiten mit x-dw; fremde Seiten scheitern an der CORS-Vorabanfrage) */
    if (u.pathname === '/api/account') {
      if (req.headers.get('x-dw') !== '1') return new Response('Forbidden', { status: 403 });
      let body = {};
      try { body = JSON.parse(u.searchParams.get('b') || '{}') || {}; } catch {}
      return Response.json(await account.api(String(u.searchParams.get('op') || 'state'), body));
    }
    const pre = Object.keys(VENDOR).find(p => u.pathname.startsWith(p));
    const file = pre
      ? path.normalize(path.join(VENDOR[pre], decodeURIComponent(u.pathname.slice(pre.length))))
      : path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
    if (pre ? !file.startsWith(VENDOR[pre]) : !allowed.some(a => file.startsWith(a))) return new Response('Forbidden', { status: 403 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/* ===== Zustand ===== */
let win = null, webSes = null, incoSes = null, lastSnip = null;
const tabs = new Map();
let kbOn = false;   /* Soundpacks auch in Webseiten */
/* Kennungen: normal Chrome (ohne „Electron“), auf Google-Anmeldeseiten Firefox (auf Wunsch des Nutzers, damit die Anmeldung geht) */
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';
const isGoogleLogin = u => /^https:\/\/accounts\.(google|youtube)\.com\//i.test(u || '');
let chromeUA = '';
let nextId = 1, activeId = null, viewVisible = false, htmlFull = false, discoId = null;
let bounds = { x: 0, y: 100, width: 800, height: 600 };

const ui = (type, data = {}) => { if (win && !win.isDestroyed()) win.webContents.send('evt', { type, ...data }); };

/* ===== Fenster ===== */
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 860, minHeight: 560,
    frame: false, show: false, backgroundColor: '#07060b', title: 'Dulidan Web',
    icon: path.join(ROOT, 'assets/img/icon-192.png'),
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  win.loadURL(UI_URL);
  win.once('ready-to-show', () => win.show());
  const state = () => ui('win', { maximized: win.isMaximized(), fullscreen: win.isFullScreen(), focused: win.isFocused() });
  ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur'].forEach(e => win.on(e, state));
  win.on('leave-full-screen', () => { if (discoId != null && !htmlFull) discoStop(); });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (e, i) => shortcut(e, i));
  win.webContents.on('context-menu', (_, p) => {
    if (!p.isEditable) return;
    const m = pageMenu(win.webContents, p, {});
    if (m) m.popup({ window: win });
  });
  win.on('closed', () => { win = null; tabs.clear(); });
}

/* ===== Tabs ===== */
function ensureView(t) {
  if (t.view) return t.view;
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(ROOT, 'tab-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true,
      backgroundThrottling: true, session: t.incognito ? incognitoSession() : webSes,
      nodeIntegrationInSubFrames: true /* nur damit das (sandboxed) Preload auch in Bezahl-iframes läuft */
    }
  });
  view.setBackgroundColor('#ffffff'); /* Seiten ohne eigenen Hintergrund erwarten Weiß */
  view.setBounds(bounds);
  view.setVisible(false);
  win.contentView.addChildView(view);
  t.view = view;
  wire(t, view.webContents);
  return view;
}

function tabState(t) {
  const wc = t.view.webContents;
  let url = wc.getURL();
  if (url.startsWith(ERROR_URL)) url = t.failedUrl || url;
  const origin = vault.originOf(url);
  return {
    id: t.id, url, title: wc.getTitle(), loading: wc.isLoading(), pw: origin ? vault.count(origin) : 0, zoom: wc.getZoomFactor(),
    canBack: wc.navigationHistory.canGoBack(), canFwd: wc.navigationHistory.canGoForward()
  };
}

function wire(t, wc) {
  const push = () => { if (!wc.isDestroyed()) ui('tab', tabState(t)); if (t.id === activeId) { together.refresh(); pet.loading(!wc.isDestroyed() && wc.isLoading()); } };
  wc.on('page-title-updated', push);
  wc.on('did-start-loading', push);
  wc.on('did-stop-loading', push);
  /* Zeitreise: Schnappschuss kurz nach dem Laden (Seite hat sich gesetzt), nie im Inkognito */
  const snap = () => {
    if (t.incognito) return;
    clearTimeout(t.ttT);
    t.ttT = setTimeout(() => { if (!wc.isDestroyed() && !wc.isLoading()) timetravel.record(wc, wc.getURL(), wc.getTitle()).catch(() => {}); }, Number(process.env.DW_TT_DELAY) || 2500);
  };
  wc.on('did-stop-loading', snap);
  wc.on('did-navigate-in-page', (_, url, isMain) => { if (isMain) snap(); });
  wc.on('did-navigate', push);
  /* Wettrennen: will-navigate = Klick/Skript in der Seite, tab:navigate = eingetippt, sonst Zurück/Vor */
  wc.on('will-navigate', () => { t.navHow = 'link'; if (t.id === activeId) ui('combo'); });
  /* Graffiti: nach jedem Laden des aktiven Tabs neu einzeichnen (Agent geht beim Laden verloren) */
  wc.on('did-stop-loading', () => { if (t.id === activeId) graffiti.later(); });
  wc.on('did-navigate-in-page', (_, __, isMain) => { if (isMain && t.id === activeId) graffiti.later(); });
  wc.on('did-navigate', (_, url) => { race.nav(t.id, url, t.navHow || 'hist'); t.navHow = null; });
  wc.on('did-navigate-in-page', (_, url, isMain) => { if (isMain) race.nav(t.id, url, 'inpage'); });
  wc.on('did-navigate-in-page', push);
  wc.on('page-favicon-updated', (_, icons) => ui('tab', { id: t.id, favicon: icons[0] || null }));
  wc.on('did-start-navigation', d => {
    /* Auch navigator.userAgent der Anmeldeseite muss zur Firefox-Kennung passen */
    if (d.isMainFrame && !d.isSameDocument && chromeUA) {
      const g = isGoogleLogin(d.url);
      if (g !== !!t.firefox) { t.firefox = g; wc.setUserAgent(g ? FIREFOX_UA : chromeUA); }
    }
    /* Zeitreise: Lesestelle der alten Seite merken, bevor sie geht */
    if (d.isMainFrame && !d.isSameDocument && !t.incognito && t.readUrl) { timetravel.leave(t.readUrl, t.readY, t.readH); t.readUrl = null; }
    if (d.isMainFrame && !d.isSameDocument && !d.url.startsWith(ERROR_URL)) {
      t.blocked = 0; ui('blocked', { id: t.id, n: 0 });
      ui('nav-start', { id: t.id, url: d.url });
    }
  });
  neon.wire(wc);
  wc.on('dom-ready', () => { ui('dom-ready', { id: t.id }); if (t.id === activeId) together.refresh(); if (kbOn) wc.send('kb:on', true); });
  /* Seiten-Archäologe: verschwundene Seite (404/410) → Archiv-Stand anbieten, nie automatisch umleiten */
  wc.on('did-navigate', (_, url, code) => { if (code === 404 || code === 410) offerArchive(t, url, code); });
  wc.on('did-fail-load', (_, code, desc, url, isMain) => {
    if (!isMain || code === -3) return;
    t.failedUrl = url;
    if (code === -105 || code === -102 || code === -109 || code === -118) offerArchive(t, url, code);
    wc.loadURL(ERROR_URL + '#' + encodeURIComponent(JSON.stringify({ code, desc, url })));
  });
  wc.on('render-process-gone', (_, d) => ui('crash', { id: t.id, reason: d.reason }));
  wc.on('before-input-event', (e, i) => shortcut(e, i));
  wc.on('enter-html-full-screen', () => { htmlFull = true; win.setFullScreen(true); ui('html-full', { on: true }); layout(); });
  wc.on('leave-html-full-screen', () => { htmlFull = false; win.setFullScreen(false); ui('html-full', { on: false }); layout(); });
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) ui('open-tab', { url });
    return { action: 'deny' };
  });
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.on('found-in-page', (_, r) => ui('found', { id: t.id, active: r.activeMatchOrdinal, matches: r.matches, final: r.finalUpdate }));
  wc.on('zoom-changed', (_, dir) => ui('zoom', { id: t.id, f: zoomStep(wc, dir === 'in' ? 1 : -1) }));
  wc.on('context-menu', (_, p) => {
    const m = pageMenu(wc, p, {
      openTab: url => { if (/^https?:/i.test(url)) ui('open-tab', { url, background: true }); },
      search: text => ui('search', { text: text.slice(0, 500) }),
      translate: text => ui('translate', { text: text.slice(0, 3000) }),
      passwords: () => { win.webContents.focus(); ui('shortcut', { name: 'passwords' }); },
      snip: () => { win.webContents.focus(); ui('shortcut', { name: 'snip' }); },
      pip: () => ui('shortcut', { name: 'pip' }),
      watch: () => ui('shortcut', { name: 'watch-pick' }),
      design: /^https?:/i.test(wc.getURL()) ? () => exportDesign(wc, ui) : null,
      destroy: /^https?:/i.test(wc.getURL()) ? () => destroyPage(wc) : null,
      card: p.selectionText && p.selectionText.trim() && !t.incognito ? () => ui('inv', { text: p.selectionText.trim().slice(0, 1200), title: wc.getTitle().slice(0, 200), url: wc.getURL(), card: true }) : null,
      nav: true, inspect: true
    });
    if (m) m.popup({ window: win });
  });
  wirePasswords(t, wc);
  wireAutofill(t, wc);
  wc.ipc.on('scroll', (e, p, y, hgt) => {
    /* Lesestelle für die Zeitreise (nur Hauptrahmen) */
    if (e.senderFrame === wc.mainFrame) { t.readY = Number(y) || 0; t.readH = Number(hgt) || 0; t.readUrl = wc.getURL(); }
    if (t.id === activeId) ui('scroll', { id: t.id, p: Number(p) || 0 });
  });
  /* Soundpacks: die Seite meldet nur die Art des Tastendrucks; höchstens 40 pro Sekunde, nur vom aktiven Tab */
  /* Inventar: kopierter Text aus dem Tab (nie Inkognito); Herkunft = echte Adresse des Rahmens, nicht Angaben der Seite */
  wc.ipc.on('inv', (e, text, title) => {
    if (t.incognito || typeof text !== 'string' || !text.trim()) return;
    let url = ''; try { url = e.senderFrame ? e.senderFrame.url : wc.getURL(); } catch {}
    ui('inv', { text: text.slice(0, 4000), title: typeof title === 'string' ? title.slice(0, 200) : '', url: /^https?:/i.test(url) ? url : '' });
  });
  wc.ipc.on('kb', (_, k) => {
    if (process.env.DW_DEBUG) console.log('kb', k, kbOn, t.id, activeId);
    if (!kbOn || t.id !== activeId || typeof k !== 'string' || !/^[ksebc]$/.test(k)) return;
    const now = Date.now(); if (now - (t.kbAt || 0) < 25) return; t.kbAt = now;
    ui('kb', { k });
  });
  wc.ipc.on('audio', (_, a) => {
    if (!Array.isArray(a) || a.length < 4 || a.length > 5) return;
    const [b, m, hi, l, k = 0] = a.map(v => Math.min(1, Math.max(0, Number(v) || 0)));
    ui('audio', { id: t.id, b, m, h: hi, l, k });
    if (t.id === activeId) pet.audio(b, k);
  });
  /* Disko-Modus: Lyrics holt der Main-Prozess (nur Titel/Künstler/Länge kommen aus der Seite) */
  wc.ipc.handle('lyrics', (e, info) => {
    if (e.senderFrame !== wc.mainFrame || discoId !== t.id || !info || typeof info !== 'object') return { lines: [] };
    const key = String(info.key || '').slice(0, 300);
    return lyrics.find({ title: String(info.title || '').slice(0, 300), artist: String(info.artist || '').slice(0, 200), duration: Number(info.duration) || 0 })
      .then(r => ({ ...r, offset: lyrics.getOffset(key) }));
  });
  /* Genre für die Wahl der Motion-Welt (bei YouTube-Untertiteln, die ohne LRCLIB auskommen) */
  wc.ipc.handle('lyrics:genre', (e, info) => {
    if (e.senderFrame !== wc.mainFrame || discoId !== t.id || !info || typeof info !== 'object') return '';
    return lyrics.genre({ title: String(info.title || '').slice(0, 300), artist: String(info.artist || '').slice(0, 200), duration: Number(info.duration) || 0 }).catch(() => '');
  });
  /* Sync-Taste: Versatz pro Video merken, damit er beim nächsten Mal sofort stimmt */
  wc.ipc.handle('lyrics:offset', (e, key) => (e.senderFrame === wc.mainFrame ? lyrics.getOffset(String(key || '').slice(0, 300)) : null));
  wc.ipc.on('lyrics:offset:set', (e, key, offset) => { if (e.senderFrame === wc.mainFrame && discoId === t.id && !t.incognito) lyrics.setOffset(String(key || '').slice(0, 300), Number(offset)); });
  wc.ipc.on('disco:exit', e => { if (e.senderFrame === wc.mainFrame && discoId === t.id) discoStop(); });
  wc.on('did-navigate', () => { if (discoId === t.id) discoStop(); });
}

/* ===== Disko-Modus: eigene Render-Ebene in einer isolierten Welt des Tabs, Fenster im Vollbild ===== */
const DISCO_WORLD = 1337;
let discoCode = null, discoWasFull = false;
async function discoStart(id) {
  const t = tabs.get(id);
  /* Premium-Funktion: ohne Abo zeigt die Oberfläche die Premium-Karte */
  if (t && !account.isPremium()) return 'premium';
  if (!t || !t.view || id !== activeId || discoId === id) return false;
  if (discoId != null) discoStop();
  /* Lyric-Motion-Engine zuerst, dann die Disko-Ebene – beide laufen in derselben isolierten Welt */
  discoCode = discoCode || (await fs.promises.readFile(path.join(ROOT, 'main/disco-motion.js'), 'utf8')) + '\n' + (await fs.promises.readFile(path.join(ROOT, 'main/disco-page.js'), 'utf8'));
  discoId = id;
  const wc = t.view.webContents;
  wc.send('disco', true);
  await wc.executeJavaScriptInIsolatedWorld(DISCO_WORLD, [{ code: discoCode }], true).catch(e => console.warn('[disco]', e.message));
  discoWasFull = win.isFullScreen();
  if (!discoWasFull) win.setFullScreen(true);
  ui('html-full', { on: true }); ui('disco', { on: true, id });
  layout();
  wc.focus();
  return true;
}
function discoStop() {
  const t = tabs.get(discoId);
  discoId = null;
  if (t && t.view && !t.view.webContents.isDestroyed()) t.view.webContents.send('disco', false);
  if (win && !win.isDestroyed()) {
    if (!discoWasFull && !htmlFull) win.setFullScreen(false);
    ui('html-full', { on: htmlFull }); ui('disco', { on: false });
    layout();
  }
}

function layout() {
  if (!win) return;
  const full = win.getContentBounds();
  for (const t of tabs.values()) {
    if (!t.view) continue;
    const show = t.id === activeId && viewVisible;
    t.view.setBounds(show && (htmlFull || discoId === t.id) ? { x: 0, y: 0, width: full.width, height: full.height } : bounds);
    t.view.setVisible(show);
  }
}

/* Tab-Schlaf: lange nicht benutzte Tabs geben ihren Speicher frei und laden beim Anklicken neu.
   Nie: aktiver Tab, Disko, Inkognito (Zustand wäre weg), Ton, Laden, angefangene Eingaben. */
async function sleepTab(id) {
  const t = tabs.get(id);
  if (!t || !t.view || id === activeId || discoId === id || t.incognito) return false;
  const wc = t.view.webContents;
  if (wc.isDestroyed() || wc.isCurrentlyAudible() || wc.isLoading() || !/^https?:/.test(wc.getURL())) return false;
  /* Getippter Text in Formularen ginge verloren → dann wach bleiben */
  const typed = await Promise.race([wc.executeJavaScript(`[...document.querySelectorAll('textarea,input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button])')].some(e => e.value && e.value !== e.defaultValue) || !!document.querySelector('[contenteditable=true]:focus')`, false).catch(() => true), new Promise(r => setTimeout(r, 1500, true))]);
  if (typed || tabs.get(id) !== t || !t.view || id === activeId) return false;
  win.contentView.removeChildView(t.view);
  t.view.webContents.close();
  t.view = null;
  return true;
}

function closeTab(id) {
  if (discoId === id) discoStop();
  const t = tabs.get(id);
  if (!t) return;
  tabs.delete(id);
  if (t.view) {
    win.contentView.removeChildView(t.view);
    t.view.webContents.close();
  }
  if (activeId === id) activeId = null;
  if (t.incognito && ![...tabs.values()].some(x => x.incognito)) wipeIncognito();
}

/* ===== Torjubel: Explosion vom Bildschirmrand über der gerade sichtbaren Seite (isolierte Welt) plus Windows-Meldung ===== */
function goalFx(d) {
  return `(() => { try {
    const d = ${JSON.stringify(d)};
    const cv = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', zIndex: '2147483647', pointerEvents: 'none' });
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'fixed', left: '50%', top: '14%', transform: 'translate(-50%,0) scale(.3)', zIndex: '2147483647', pointerEvents: 'none', textAlign: 'center',
      font: '900 ' + (d.own ? 92 : 46) + 'px system-ui,sans-serif', letterSpacing: '-.03em', color: '#fff', opacity: '0', transition: 'transform .55s cubic-bezier(.2,1.6,.3,1),opacity .3s',
      textShadow: d.own ? '0 0 30px #ff2fd0,0 0 70px #c020b8,0 6px 0 #8122b5' : '0 4px 20px rgba(0,0,0,.6)' });
    const big = document.createElement('div'); big.textContent = d.own ? 'TOOOR!' : 'Tor';
    const sm = document.createElement('div'); sm.textContent = d.home + '  ' + d.s1 + ':' + d.s2 + '  ' + d.away + (d.minute ? '  ·  ' + d.minute + '.' : '') + (d.scorer ? '  ·  ' + d.scorer : '');
    Object.assign(sm.style, { font: '700 20px system-ui,sans-serif', letterSpacing: '.04em', marginTop: '6px', padding: '8px 18px', borderRadius: '999px', background: 'rgba(13,10,21,.85)', display: 'inline-block', textShadow: 'none' });
    box.append(big, document.createElement('br'), sm);
    document.documentElement.append(cv, box);
    requestAnimationFrame(() => { box.style.opacity = '1'; box.style.transform = 'translate(-50%,0) scale(1)'; });
    const g = cv.getContext('2d'), P = [], C = ['#ff7ae6', '#c020b8', '#ffd24d', '#ffffff', '#7af3ff', '#ff3d71'];
    const shoot = (x, y, ang, n, sp) => { for (let i = 0; i < n; i++) { const a = ang + (Math.random() - .5) * 1.1, v = sp * (.5 + Math.random()); P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, c: C[i % C.length], s: (2 + Math.random() * 4) * dpr }); } };
    const W = cv.width, H = cv.height, n = d.own ? 150 : 0;
    if (n) { shoot(0, H * .75, -0.55, n, 22 * dpr); shoot(W, H * .75, Math.PI + 0.55, n, 22 * dpr); shoot(0, H, -1.0, n * .6, 26 * dpr); shoot(W, H, Math.PI + 1.0, n * .6, 26 * dpr); }
    let t0 = performance.now(), last = t0, wave = 1;
    const step = now => {
      const dt = Math.min(.05, (now - last) / 1000) * 60; last = now; g.clearRect(0, 0, W, H);
      if (d.own && now - t0 > 700 && wave) { wave = 0; shoot(W * .1, H, -1.3, 90, 24 * dpr); shoot(W * .9, H, Math.PI + 1.3, 90, 24 * dpr); }
      /* Rand-Blitz am Anfang */
      const f = Math.max(0, 1 - (now - t0) / 500); if (f && d.own) { const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, 'rgba(255,47,208,' + f * .6 + ')'); gr.addColorStop(.18, 'rgba(255,47,208,0)'); gr.addColorStop(.82, 'rgba(255,47,208,0)'); gr.addColorStop(1, 'rgba(255,47,208,' + f * .6 + ')'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
      for (const p of P) { p.vy += .32 * dpr * dt; p.vx *= .99; p.x += p.vx * dt; p.y += p.vy * dt; p.l -= .008 * dt; if (p.l > 0) { g.globalAlpha = Math.min(1, p.l * 1.5); g.fillStyle = p.c; g.fillRect(p.x, p.y, p.s, p.s * 1.6); } }
      g.globalAlpha = 1;
      if (now - t0 < 3600) requestAnimationFrame(step);
      else { box.style.opacity = '0'; setTimeout(() => { cv.remove(); box.remove(); }, 350); }
    };
    requestAnimationFrame(step);
  } catch (e) {} })()`;
}
function celebrateGoal(d) {
  try {
    const title = (d.own ? '⚽ TOOOR! ' : 'Tor · ') + d.club;
    const body = `${d.home} ${d.s1}:${d.s2} ${d.away}` + (d.minute ? ` · ${d.minute}. Min.` : '') + (d.scorer ? ` · ${d.scorer}` : '');
    if (electron.Notification && electron.Notification.isSupported()) new electron.Notification({ title, body, silent: !d.own }).show();
  } catch {}
  const t = activeId != null && tabs.get(activeId);
  const code = goalFx(d);
  if (t && t.view && viewVisible && !t.view.webContents.isDestroyed()) t.view.webContents.executeJavaScriptInIsolatedWorld(1338, [{ code }]).catch(() => {});
  else if (win) win.webContents.executeJavaScript(code).catch(() => {});
  ui('goal', d);
}

/* ===== Inkognito: eigene Session nur im Arbeitsspeicher (Partition ohne „persist:“) =====
   Kein Verlauf, keine gespeicherten Passwörter/Adressen; mit dem letzten Inkognito-Tab wird alles gelöscht. */
function incognitoSession() {
  if (!incoSes) { incoSes = session.fromPartition('dw-incognito'); prepareWebSession(incoSes); adblock.attach(incoSes); }
  return incoSes;
}
async function wipeIncognito() {
  if (!incoSes) return;
  try {
    await incoSes.clearStorageData();
    await incoSes.clearCache();
    await incoSes.clearAuthCache();
    await incoSes.clearHostResolverCache();
  } catch {}
  ui('incognito-wiped', {});
}

/* ===== Enthüllung: Logo-Wipe direkt in der Seite (isolierte Welt, CSP- und TrustedTypes-sicher) ===== */
function revealScript(mode, accent) {
  const a = JSON.stringify(accent || ['#8122b5', '#c020b8', '#ff7ae6']);
  return `(() => { try {
    const A = ${a}, M = ${JSON.stringify(mode)}, NS = 'http://www.w3.org/2000/svg';
    const root = document.documentElement; if (!root) return;
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:grid;place-items:center;background:#07060b';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 100');
    svg.style.cssText = 'width:88px;height:88px;filter:drop-shadow(0 0 24px ' + A[1] + ')';
    const defs = document.createElementNS(NS, 'defs'), g = document.createElementNS(NS, 'linearGradient');
    g.id = 'dwg'; g.setAttribute('x1', '0'); g.setAttribute('y1', '0'); g.setAttribute('x2', '1'); g.setAttribute('y2', '1');
    [[0, A[0]], [1, A[1]]].forEach(([o, c]) => { const s = document.createElementNS(NS, 'stop'); s.setAttribute('offset', o); s.setAttribute('stop-color', c); g.appendChild(s); });
    defs.appendChild(g); svg.appendChild(defs);
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M18 12h30c22 0 36 15 36 38S70 88 48 88H18zM34 28v44h13c12 0 20-9 20-22s-8-22-20-22z');
    p.setAttribute('fill', 'url(#dwg)'); p.setAttribute('fill-rule', 'evenodd'); svg.appendChild(p); d.appendChild(svg);
    const line = document.createElement('i');
    line.style.cssText = 'position:absolute;left:0;right:0;height:2px;bottom:0;background:linear-gradient(90deg,transparent,' + A[2] + ',transparent);box-shadow:0 0 18px ' + A[1];
    d.appendChild(line); root.appendChild(d);
    const E = 'cubic-bezier(.7,0,.2,1)';
    let an;
    if (M === 'switch') {
      svg.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.8) rotate(-8deg)', opacity: 0 }], { duration: 260, easing: E, fill: 'forwards' });
      an = d.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 50% 0 50%)' }], { duration: 380, delay: 40, easing: E, fill: 'forwards' });
    } else {
      svg.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.6) translateY(-30px)', opacity: 0 }], { duration: 380, delay: 80, easing: E, fill: 'forwards' });
      an = d.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], { duration: 520, delay: 120, easing: E, fill: 'forwards' });
    }
    an.onfinish = () => d.remove();
    setTimeout(() => d.remove(), 1500);
  } catch (e) {} })();`;
}

async function showView(id, mode, focus, accent) {
  if (discoId != null && id !== discoId) discoStop();
  const t = tabs.get(id);
  if (!t || !t.view) return false;
  activeId = id;
  if (mode) {
    const job = t.view.webContents.executeJavaScriptInIsolatedWorld(999, [{ code: revealScript(mode, accent) }]).catch(() => {});
    await Promise.race([job, new Promise(r => setTimeout(r, 120))]);
  }
  viewVisible = true;
  layout();
  together.refresh();
  graffiti.later();
  pet.loading(t.view.webContents.isLoading());
  if (focus) t.view.webContents.focus();
  return true;
}

/* ===== Zoom ===== */
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function zoomStep(wc, dir) {
  const f = wc.getZoomFactor();
  let n = 1;
  if (dir > 0) n = ZOOMS.find(z => z > f + 0.001) ?? ZOOMS[ZOOMS.length - 1];
  else if (dir < 0) n = [...ZOOMS].reverse().find(z => z < f - 0.001) ?? ZOOMS[0];
  wc.setZoomFactor(n);
  return n;
}

/* ===== Passwörter: Herkunft immer aus der echten Frame-URL, nur Hauptframe ===== */
function wirePasswords(t, wc) {
  const originOfEvent = e => (e.senderFrame && e.senderFrame === wc.mainFrame ? vault.originOf(e.senderFrame.url) : null);
  const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);
  t.autoAt = {};
  wc.ipc.handle('pw:get', e => {
    const origin = originOfEvent(e);
    if (!origin) return null;
    const creds = vault.find(origin).slice(0, 5);
    if (!creds.length) return null;
    const cfg = vault.config();
    const free = k => cfg.auto && Date.now() - (t.autoAt[k] || 0) > 60000;
    return { creds: creds.map(c => ({ username: c.username, password: c.password })), auto: free(origin), autoUser: free(origin + '#user') };
  });
  wc.ipc.on('pw:filled', (e, info = {}) => {
    const origin = originOfEvent(e);
    if (!origin) return;
    const c = vault.find(origin).find(x => x.username === info.username);
    if (c) vault.touch(c.id);
    if (info.auto) t.autoAt[info.stage === 'user' ? origin + '#user' : origin] = Date.now();
    ui('pw-filled', { id: t.id, origin, username: String(info.username || ''), auto: !!info.auto });
  });
  /* Zweistufige Logins: Benutzername aus Schritt 1 merken, weil Schritt 2 ihn oft nicht mehr als Feld zeigt */
  wc.ipc.on('pw:user', (e, u) => {
    const origin = originOfEvent(e), username = str(u, 300);
    if (origin && username && username.trim()) t.lastUser = { origin, username: username.trim(), at: Date.now() };
  });
  wc.ipc.on('pw:capture', (e, c = {}) => {
    const origin = originOfEvent(e);
    let username = str(c.username, 300) ?? '';
    const password = str(c.password, 1000);
    if (!username && t.lastUser && t.lastUser.origin === origin && Date.now() - t.lastUser.at < 15 * 60000) username = t.lastUser.username;
    if (t.incognito || !origin || !password || !vault.config().offer || vault.isNever(origin)) return;
    const kind = vault.compare(origin, username, password);
    if (kind === 'same') return;
    t.pendingPw = { origin, username, password, at: Date.now() };
    ui('pw-offer', { id: t.id, origin, username, update: kind === 'update' });
  });
}

/* ===== Adressen & Karten: nur Vorschläge, ausgefüllt wird erst nach Klick, abgeschickt wird nie =====
   Gilt für jeden Rahmen (auch Bezahl-iframes); Herkunft immer aus senderFrame. */
const AF_KINDS = new Set(['name', 'given', 'family', 'org', 'street', 'house', 'line2', 'zip', 'city', 'country', 'tel', 'email', 'ccName', 'ccNumber', 'ccExp', 'ccMonth', 'ccYear']);
function wireAutofill(t, wc) {
  const originOf = e => (e.senderFrame ? vault.originOf(e.senderFrame.url) : null);
  t.afFields = new Map();
  t.afOffers = new Map();
  wc.ipc.handle('af:suggest', (e, type) => {
    if (!originOf(e) || (type !== 'address' && type !== 'card')) return [];
    return wallet.list(type).slice(0, 6);
  });
  wc.ipc.handle('af:fill', (e, id) => {
    const from = e.senderFrame;
    if (!originOf(e) || typeof id !== 'string') return null;
    const item = wallet.get(id);
    if (!item) return null;
    /* Geteilte Kartenformulare (z. B. Nummer und Ablauf in getrennten Stripe-iframes): nur gleiche Herkunft */
    if (item.type === 'card') {
      for (const f of wc.mainFrame.framesInSubtree) if (f !== from && f.origin === from.origin) { try { f.send('af:fill', item); } catch {} }
    }
    return item;
  });
  /* Feld in einem iframe: Menü im obersten Rahmen zeigen, Auswahl per Einmal-Token zurück an genau diesen iframe */
  wc.ipc.on('af:remote-open', (e, type, rect) => {
    if (!originOf(e) || e.senderFrame === wc.mainFrame || (type !== 'address' && type !== 'card') || !rect) return;
    const items = wallet.list(type).slice(0, 6);
    if (!items.length) return;
    const token = require('node:crypto').randomUUID();
    t.afRemote = { token, frame: e.senderFrame, at: Date.now() };
    const num = v => (Number.isFinite(+v) ? +v : 0);
    wc.mainFrame.send('af:remote-show', { token, type, items, name: e.senderFrame.name, url: e.senderFrame.url,
      rect: { left: num(rect.left), top: num(rect.top), bottom: num(rect.bottom), width: num(rect.width) } });
  });
  wc.ipc.on('af:remote-key', (e, k) => {
    if (e.senderFrame === wc.mainFrame || !t.afRemote || t.afRemote.frame !== e.senderFrame) return;
    if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'close'].includes(k)) wc.mainFrame.send('af:remote-key', k === 'Escape' ? 'close' : k);
  });
  wc.ipc.on('af:remote-pick', (e, token, id) => {
    const r = t.afRemote;
    if (e.senderFrame !== wc.mainFrame || !r || r.token !== token || Date.now() - r.at > 5 * 60000 || typeof id !== 'string') return;
    t.afRemote = null;
    const item = wallet.get(id);
    if (!item || r.frame.isDestroyed()) return;
    const origin = r.frame.origin;
    for (const f of wc.mainFrame.framesInSubtree) if (f.origin === origin && f !== wc.mainFrame) { try { f.send('af:fill', item); } catch {} }
  });
  wc.ipc.on('af:field', (e, kind, value) => {
    const origin = originOf(e);
    if (!origin || !AF_KINDS.has(kind) || typeof value !== 'string') return;
    t.afFields.set(kind, { value: value.slice(0, 200), at: Date.now() });
  });
  wc.ipc.on('af:submit', e => {
    const origin = originOf(e);
    if (t.incognito || !origin || !wallet.config().offer || wallet.isNever(new URL(wc.getURL()).origin)) { t.afFields.clear(); return; }
    const f = {};
    for (const [k, v] of t.afFields) if (Date.now() - v.at < 10 * 60000) f[k] = v.value;
    t.afFields.clear();
    const site = vault.originOf(wc.getURL()) || origin;
    for (const [type, d] of [['address', wallet.toAddress(f)], ['card', wallet.toCard(f)]]) {
      if (!d) continue;
      const kind = wallet.compare(type, d);
      if (kind === 'same') continue;
      t.afOffers.set(type, { d, at: Date.now(), site });
      const p = wallet.preview(type, d);
      ui('af-offer', { id: t.id, kind: type, title: p.title, sub: p.sub, update: kind === 'update', origin: site });
    }
  });
}

/* ===== Shortcuts (aus UI und allen Tabs) ===== */
const FOCUS_UI = new Set(['friends', 'new-tab', 'incognito', 'snip', 'timetravel', 'group', 'focus-omnibox', 'palette', 'settings', 'downloads', 'overview', 'find', 'passwords', 'calc', 'piano']);  /* 'disco' bleibt im Tab */
function keyName(i) {
  const c = i.control || i.meta, k = (i.key || '').toLowerCase();
  if (c && !i.alt) {
    if (k === 't') return 'new-tab';
    if (k === 'n' && i.shift) return 'incognito';
    if (k === 'w') return 'close-tab';
    if (k === 'l') return 'focus-omnibox';
    if (k === 'k' && i.shift) return 'piano';
    if (k === 'x' && i.shift) return 'destroy';
    if (k === 'o' && i.shift) return 'capsule';
    if (k === 'k') return 'palette';
    if (k === 'tab') return i.shift ? 'prev-tab' : 'next-tab';
    if (k === 'r' && i.shift) return 'calc';
    if (k === 'm' && i.shift) return 'disco';
    if (k === 's' && i.shift) return 'snip';
    if (k === 'h' && i.shift) return 'timetravel';
    if (k === 'p' && i.shift) return 'pip';
    if (k === 'g' && i.shift) return 'group';
    if (k === 'f' && i.shift) return 'friends';
    if (k === 'r') return 'reload';
    if (k === ',') return 'settings';
    if (k === 'j') return 'downloads';
    if (k === 'd') return 'bookmark';
    if (k === 'e') return 'overview';
    if (k === 'f') return 'find';
    if (k === '+' || k === '=') return 'zoom-in';
    if (k === '-') return 'zoom-out';
    if (k === '0') return 'zoom-reset';
  }
  if (k === 'f3') return i.shift ? 'find-prev' : 'find-next';
  if (k === 'f5') return 'reload';
  if (k === 'f11') return 'fullscreen';
  if (i.alt && !c) {
    if (k === 'arrowleft') return 'back';
    if (k === 'arrowright') return 'forward';
    if (k === 'home') return 'home';
  }
  return null;
}
function shortcut(e, i) {
  if (i.type !== 'keyDown') return;
  const name = keyName(i);
  if (!name) return;
  e.preventDefault();
  if (FOCUS_UI.has(name) && win) win.webContents.focus();
  ui('shortcut', { name });
}

/* ===== Downloads ===== */
let dlId = 1;
const downloads = new Map();
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), n = 1;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}
function wireDownloads(ses) {
  ses.on('will-download', (_, item) => {
    const id = dlId++;
    const file = uniquePath(app.getPath('downloads'), item.getFilename() || 'download');
    item.setSavePath(file);
    downloads.set(id, item);
    const send = state => ui('download', {
      id, name: path.basename(file), path: file, url: item.getURL(),
      received: item.getReceivedBytes(), total: item.getTotalBytes(), state
    });
    send('progressing');
    item.on('updated', (_, s) => send(s === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'));
    item.once('done', (_, s) => { send(s); downloads.delete(id); });
  });
}

/* ===== IPC ===== */
function ipc() {
  const h = (ch, fn) => ipcMain.handle(ch, (e, ...a) => (win && e.sender === win.webContents ? fn(...a) : null));
  const tab = id => tabs.get(Number(id));
  const wcOf = id => { const t = tab(id); return t && t.view ? t.view.webContents : null; };

  h('kino', op => (op === 'stop' ? (kino.stop(), { ok: true }) : kino.start(tabs.get(activeId))));
  h('tools', (op, arg) => { const t = tabs.get(op === 'cap-save' && arg ? Number(arg) : activeId);   /* die Oberfläche weiß den aktiven Tab schon vor showView */ return tools.api(String(op || ''), arg, { wc: t && t.view && !t.view.webContents.isDestroyed() ? t.view.webContents : null, incognito: !!(t && t.incognito) }); });
  h('tab:create', opts => { const id = nextId++; tabs.set(id, { id, view: null, incognito: !!(opts && opts.incognito) }); return id; });
  h('tab:close', id => closeTab(Number(id)));
  h('tab:sleep', id => sleepTab(Number(id)));
  h('tab:navigate', (id, url) => {
    const t = tab(id);
    if (!t || typeof url !== 'string' || !/^(https?|file|dulidan):/i.test(url)) return false;
    t.failedUrl = null;
    t.navHow = 'typed';
    ensureView(t).webContents.loadURL(url).catch(() => {});
    return true;
  });
  h('tab:back', id => { const w = wcOf(id); if (w && w.navigationHistory.canGoBack()) w.navigationHistory.goBack(); });
  h('tab:forward', id => { const w = wcOf(id); if (w && w.navigationHistory.canGoForward()) w.navigationHistory.goForward(); });
  h('tab:reload', id => {
    const t = tab(id), w = wcOf(id); if (!w) return;
    if (t.failedUrl && w.getURL().startsWith(ERROR_URL)) w.loadURL(t.failedUrl).catch(() => {}); else w.reload();
  });
  h('tab:stop', id => { const w = wcOf(id); if (w) w.stop(); });
  h('tab:find', (id, text, opts = {}) => {
    const w = wcOf(id);
    if (!w || typeof text !== 'string' || !text) return;
    w.findInPage(text.slice(0, 300), { forward: opts.forward !== false, findNext: !!opts.next });
  });
  h('tab:stopFind', id => { const w = wcOf(id); if (w) w.stopFindInPage('clearSelection'); });
  h('tab:zoom', (id, dir) => { const w = wcOf(id); return w ? zoomStep(w, Math.sign(Number(dir) || 0)) : 1; });

  /* Passwörter: die Oberfläche sieht Klartext nur auf ausdrücklichen Wunsch (Anzeigen) */
  h('pw:list', () => vault.list());
  h('pw:reveal', id => vault.reveal(String(id)));
  h('pw:copy', id => {
    const p = vault.reveal(String(id));
    if (p === null) return false;
    clipboard.writeText(p);
    setTimeout(() => { if (clipboard.readText() === p) clipboard.clear(); }, 30000);
    return true;
  });
  h('pw:remove', id => vault.remove(String(id)));
  h('pw:config', c => (c ? vault.setConfig(c) : vault.config()));
  h('pw:never', () => vault.neverList());
  h('pw:unnever', o => vault.unNever(String(o)));
  h('pw:backend', () => vault.backend());
  h('pw:respond', (id, action) => {
    const t = tab(id);
    if (!t || !t.pendingPw) return null;
    const p = t.pendingPw; t.pendingPw = null;
    if (Date.now() - p.at > 10 * 60000) return null;
    if (action === 'save') { vault.save(p.origin, p.username, p.password); return true; }
    if (action === 'never') vault.never(p.origin);
    return false;
  });
  h('adblock:set', on => adblock.setEnabled(!!on));
  /* Dulidan-Konto: die Oberfläche meldet Lesezeichen, Verlauf, Tabs und Einstellungen */
  /* Zeitreise: Schnappschüsse der Seite im Tab, Internet Archive, Sprung zur Lesestelle */
  h('time:list', async id => {
    const w = wcOf(id); if (!w) return null;
    const t = tab(id);
    const url = timetravel.realUrl(w.getURL());
    if (!/^https?:/i.test(url)) return null;
    /* Erst den jetzigen Stand sichern, damit „Jetzt“ mit dem Text vergleichbar ist */
    if (!t.incognito && url === w.getURL()) await timetravel.record(w, url, w.getTitle()).catch(() => {});
    let text = '';
    try { text = (await w.executeJavaScriptInIsolatedWorld(1340, [{ code: 'document.body ? document.body.innerText.slice(0, 200000) : ""' }])) || ''; } catch {}
    return { ...timetravel.list(url), now: { text, price: timetravel.priceOf(text) }, archived: url !== w.getURL(), incognito: !!t.incognito };
  });
  h('time:get', (url, t) => timetravel.get(String(url), Number(t)));
  h('time:wayback', url => timetravel.wayback(String(url)));
  h('time:forget', url => timetravel.forget(String(url)));
  h('time:open', (id, ts, url) => {
    const target = ts === 'now' ? String(url) : timetravel.waybackUrl(String(ts), String(url));
    const w = wcOf(id);
    if (!w || !target || !/^https?:/i.test(target)) return false;
    w.loadURL(target).catch(() => {});
    return true;
  });
  h('time:scroll', (id, y) => { const w = wcOf(id); if (w) w.executeJavaScriptInIsolatedWorld(1340, [{ code: `scrollTo({ top: ${Math.max(0, Number(y) || 0)}, behavior: 'smooth' })` }]).catch(() => {}); });
  h('account:local', (kind, payload) => account.setLocal(String(kind), payload));
  h('account:state', () => account.state());
  h('account:sync', () => account.syncNow());
  h('together', (op, arg) => together.api(String(op), arg));
  h('remote', (op, arg) => remote.api(String(op), arg));
  h('friends', (op, arg) => friends.api(String(op), arg));
  /* Wrapped: Zahlen, die nur der Main kennt (Zeitreise-Stände, Freunde) */
  h('pet', c => pet.config(c));
  h('race', (op, arg) => race.api(String(op || 'state'), arg));
  h('graffiti', (op, arg) => graffiti.api(String(op || 'state'), arg));
  h('neon', cfg => neon.config(cfg));
  h('destroy', () => { const t = tab(activeId); if (t && t.view && /^https?:/i.test(t.view.webContents.getURL())) { destroyPage(t.view.webContents); return true; } return false; });
  h('keysound', on => { kbOn = !!on; for (const t of tabs.values()) if (t.view && !t.view.webContents.isDestroyed()) t.view.webContents.send('kb:on', kbOn); return kbOn; });
  h('wrapped', async () => ({ ...timetravel.stats(), friends: (await friends.api('state')).friends.filter(f => f.status === 'accepted').length }));
  h('update:state', () => ({ ...updater.current(), current: app.getVersion() }));
  h('update:install', () => updater.install());
  h('disco:start', id => discoStart(Number(id)));
  /* Autostart: beim Windows-Login mitstarten (nur in der installierten App sinnvoll) */
  h('autostart:get', () => app.isPackaged && app.getLoginItemSettings().openAtLogin);
  h('autostart:set', on => {
    if (!app.isPackaged) return { ok: false, msg: 'Autostart geht nur in der installierten App' };
    app.setLoginItemSettings({ openAtLogin: !!on, args: ['--autostart'] });
    return { ok: true };
  });
  h('disco:stop', () => discoStop());
  h('wallet:list', () => wallet.list());
  h('wallet:remove', id => wallet.remove(String(id)));
  h('wallet:config', c => (c ? wallet.setConfig(c) : wallet.config()));
  h('wallet:respond', (id, type, action) => {
    const t = tab(id);
    const o = t && t.afOffers && t.afOffers.get(type);
    if (!o) return null;
    t.afOffers.delete(type);
    if (Date.now() - o.at > 10 * 60000) return null;
    if (action === 'save') return wallet.save(type, o.d);
    if (action === 'never') wallet.never(o.site);
    return false;
  });

  h('view:bounds', r => {
    if (!r) return;
    bounds = { x: Math.round(r.x), y: Math.round(r.y), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) };
    layout();
  });
  h('view:show', (id, mode, focus, accent) => showView(Number(id), mode, !!focus, accent));
  h('view:hide', () => { viewVisible = false; layout(); if (win) win.webContents.focus(); });
  /* Foto einer Seite; hidden: auch wenn die View gerade versteckt ist (rendert dafür kurz unsichtbar) */
  const snapshot = async (w, width, q = 84) => {
    /* Zeitgrenze: eine View ohne gezeichnete Seite (z. B. nach einem Download-Link in einem neuen Tab) antwortet nie,
       und dahinter würde sich jeder weitere Seitenwechsel der Oberfläche stauen */
    /* Hintergrund-Tabs sind gedrosselt (spart CPU); fürs Foto kurz frei, sonst kommt ein altes oder leeres Bild */
    try { w.setBackgroundThrottling(false); } catch {}
    let img;
    try { img = await Promise.race([w.capturePage(undefined, { stayHidden: true }), new Promise(r => setTimeout(r, 1500, null))]); }
    finally { try { if (!w.isDestroyed()) w.setBackgroundThrottling(true); } catch {} }
    if (!img || img.isEmpty()) return null;
    if (width && img.getSize().width > width) img = img.resize({ width, quality: 'good' });
    return 'data:image/jpeg;base64,' + img.toJPEG(q).toString('base64');
  };
  h('view:capture', async (id, opts = {}) => {
    const w = wcOf(id);
    if (!w || (!viewVisible && !opts.hidden)) return null;
    try { return await snapshot(w, opts.width); } catch { return null; }
  });
  h('tabs:thumbs', async (ids, width = 720) => {
    const out = {};
    if (!Array.isArray(ids)) return out;
    await Promise.all(ids.slice(0, 40).map(async id => {
      const w = wcOf(id);
      if (w && w.getURL()) { try { out[id] = await snapshot(w, Math.min(1280, Number(width) || 720), 78); } catch {} }
    }));
    return out;
  });

  /* ===== Snipping-Tool: Foto der Seite (sichtbar oder ganze Seite), kopieren, speichern ===== */
  h('snip:capture', async (id, full) => {
    const w = wcOf(id);
    try {
      if (!w) { const img = await win.webContents.capturePage(); return img.isEmpty() ? null : img.toDataURL(); }
      if (full) {
        /* Ganze Seite über das DevTools-Protokoll (capturePage kann nur den sichtbaren Teil) */
        const dbg = w.debugger, mine = !dbg.isAttached();
        try {
          if (mine) dbg.attach('1.3');
          const m = await dbg.sendCommand('Page.getLayoutMetrics');
          const c = m.cssContentSize || m.contentSize, width = Math.ceil(c.width), height = Math.min(16000, Math.ceil(c.height));
          const r = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
          return { data: 'data:image/png;base64,' + r.data, width, height, cut: Math.ceil(c.height) > height };
        } finally { if (mine && dbg.isAttached()) try { dbg.detach(); } catch {} }
      }
      const img = await w.capturePage(undefined, { stayHidden: true });
      return img.isEmpty() ? null : img.toDataURL();
    } catch (e) { if (process.env.DW_DEBUG) console.log('[snip]', e.message); return null; }
  });
  const pngOf = d => (typeof d === 'string' && d.startsWith('data:image/png;base64,') && d.length < 80e6 ? nativeImage.createFromDataURL(d) : null);
  /* ===== Bild-in-Bild für jede Seite: größtes (laufendes) Video ins schwebende Chromium-Fenster, das über allen Programmen bleibt ===== */
  /* Seiten-Wächter: Bereich im Tab markieren, Liste, Gesehen, Löschen, sofort prüfen */
  h('watch:pick', async id => { const w = wcOf(id); if (!w) return null; w.focus(); try { const r = await watcher.pick(w); return r && { title: r.title, text: r.text.slice(0, 80) }; } catch { return null; } });
  h('watch:list', () => watcher.view());
  h('watch:seen', id => { watcher.seen(String(id)); return watcher.view(); });
  h('watch:remove', id => { watcher.remove(String(id)); return watcher.view(); });
  h('watch:check', id => watcher.checkNow(String(id)));
  /* Torjubel vorführen (Palette „Torjubel testen“) */
  h('goal:test', () => { const c = goals.get(); celebrateGoal({ club: c ? c.name : 'Dein Verein', home: c ? c.name : 'Dulidan FC', away: 'Gegner', s1: 1, s2: 0, minute: 90, scorer: 'Test', own: true }); return true; });
  h('pip:toggle', async id => {
    const w = wcOf(id); if (!w) return 'kein-tab';
    const code = `(async () => {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'aus'; }
      const vs = [...document.querySelectorAll('video')].filter(v => v.readyState > 0 && v.offsetWidth * v.offsetHeight > 0);
      if (!vs.length) return 'kein-video';
      vs.sort((a, b) => (!b.paused - !a.paused) || b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight);
      const v = vs[0]; v.disablePictureInPicture = false; v.removeAttribute('disablepictureinpicture');
      await v.requestPictureInPicture(); if (v.paused) v.play().catch(() => {});
      return 'an';
    })().catch(e => 'fehler:' + e.message)`;
    /* Erst die Seite selbst, dann eingebettete Rahmen (z. B. YouTube-Player auf fremden Seiten) */
    try { const r = await w.executeJavaScript(code, true); if (r !== 'kein-video') return r; } catch {}
    for (const f of w.mainFrame.framesInSubtree) { if (f === w.mainFrame) continue; try { const r = await f.executeJavaScript(code, true); if (r !== 'kein-video') return r; } catch {} }
    return 'kein-video';
  });
  h('snip:copy', async d => {
    const img = pngOf(d); if (!img || img.isEmpty()) return false;
    /* Electron 45: Zwischenablage wie im Web (ClipboardItem mit Blob); ältere Versionen: writeImage() */
    if (typeof clipboard.writeImage === 'function') clipboard.writeImage(img);
    else await clipboard.write([new electron.ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })]);
    return true;
  });
  h('snip:save', async d => {
    const img = pngOf(d); if (!img || img.isEmpty()) return null;
    const dir = path.join(app.getPath('pictures'), 'Dulidan Screenshots');
    const p2 = n => String(n).padStart(2, '0'), t = new Date();
    const name = `Screenshot ${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())} ${p2(t.getHours())}-${p2(t.getMinutes())}-${p2(t.getSeconds())}.png`;
    await fs.promises.mkdir(dir, { recursive: true });
    const file = uniquePath(dir, name);
    await fs.promises.writeFile(file, img.toPNG());
    lastSnip = file;
    return file;
  });
  h('snip:show', () => { if (lastSnip) shell.showItemInFolder(lastSnip); });

  h('win:min', () => win.minimize());
  h('win:max', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  h('win:close', () => win.close());
  h('win:fullscreen', () => win.setFullScreen(!win.isFullScreen()));
  h('win:state', () => ({ maximized: win.isMaximized(), fullscreen: win.isFullScreen(), focused: win.isFocused(), platform: process.platform }));

  h('suggest', async q => {
    if (typeof q !== 'string' || !q.trim() || q.length > 200) return [];
    try {
      const r = await net.fetch('https://duckduckgo.com/ac/?type=list&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      return Array.isArray(j[1]) ? j[1].filter(s => typeof s === 'string').slice(0, 6) : [];
    } catch { return []; }
  });

  h('weather', async () => {
    let lat = 51.43, lon = 6.76, city = 'Duisburg';
    try {
      const g = await (await net.fetch('https://get.geojs.io/v1/ip/geo.json', { signal: AbortSignal.timeout(2500) })).json();
      if (g && g.latitude && g.longitude) { lat = +g.latitude; lon = +g.longitude; city = g.city || city; }
    } catch {}
    try {
      const w = await (await net.fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m,is_day`, { signal: AbortSignal.timeout(3500) })).json();
      const c = w.current || {};
      return { city, temp: c.temperature_2m, code: c.weather_code, wind: c.wind_speed_10m, day: c.is_day };
    } catch { return null; }
  });

  h('dl:open', p => { if (typeof p === 'string') shell.openPath(p); });
  h('dl:show', p => { if (typeof p === 'string') shell.showItemInFolder(p); });
  h('dl:cancel', id => { const it = downloads.get(Number(id)); if (it) it.cancel(); });
}

/* ===== Start ===== */
app.on('web-contents-created', (_, wc) => {
  wc.on('will-attach-webview', e => e.preventDefault());
});

/* Standort am PC: Chromium fragt sonst Googles Ortungsdienst (bräuchte einen Schlüssel) und scheitert.
   So nimmt es den Windows-Standortdienst (WLAN-Ortung, oft auf wenige Meter genau). */
if (process.platform === 'win32') app.commandLine.appendSwitch('enable-features', 'WinrtGeolocationImplementation');
/* Standort nur für die eigene Maps-Seite, nie für fremde Webseiten (Herkunft von Chromium, nicht von der Seite) */
const geoOk = u => /^dulidan:\/\/app\/shared\/maps\//.test(String(u || ''));
const permReq = (wc, perm, cb, d) => cb(PERMS.includes(perm) || (perm === 'geolocation' && geoOk((d && d.requestingUrl) || (wc && wc.getURL()))));
const permCheck = (wc, perm, origin, d) => perm !== 'geolocation' || geoOk((d && d.requestingUrl) || (wc && wc.getURL()));

app.whenReady().then(() => {
  serveApp(session.defaultSession);
  lyrics.initSync(app.getPath('userData'));
  timetravel.init(app.getPath('userData'));
  /* Anmelden erkannt → Freunde sofort holen (sonst erst beim nächsten Takt) */
  let wasIn = false;
  account.init({ userData: app.getPath('userData'), emit: (type, d) => {
    if (type === 'account') { if (d.signedIn && !wasIn) setTimeout(() => friends.kick(), 300); if (!!d.signedIn !== wasIn) graffiti.later(); wasIn = !!d.signedIn; }
    ui(type, type === 'open-tab' ? d : { d });
  } });
  friends.init({ userData: app.getPath('userData'), emit: d => ui('friends', { d }), notify: d => ui('friend-note', { d }), room: () => together.room(), active: () => tabs.get(activeId) });
  remote.init({ account: () => account.state(), remoteKey: () => account.remoteKey(), ui, active: () => tabs.get(activeId), viewVisible: () => viewVisible });
  together.init({ emit: d => ui('together', { d }), account: () => account.state(), active: () => tabs.get(activeId), go: url => ui('together-go', { url }), onGame: (f, g) => { if (g.race) race.onGame(f, g.race); else if (g.kino) kino.onGame(f, g.kino); } });
  kino.init({ together: op => together.api(op), me: () => together.me(), game: g => together.game(g), active: () => tabs.get(activeId), ui });
  graffiti.init({ ui, account, active: () => tabs.get(activeId) });
  tools.init(app.getPath('userData'));
  neon.init({ tabs: () => [...tabs.values()].filter(t => t.view && !t.view.webContents.isDestroyed()).map(t => t.view.webContents) });
  race.init({ ui, game: g => together.game(g), me: () => together.me(), inRoom: () => together.live() });
  goals.init(app.getPath('userData'), url => net.fetch(process.env.DW_PROXY_BASE ? process.env.DW_PROXY_BASE + '/' + url.replace(/^https:\/\//, '') : url, { signal: AbortSignal.timeout(10000) }), celebrateGoal);
  translateModels.init(app.getPath('userData'), url => proxySession().fetch(url, { signal: AbortSignal.timeout(180000) }));
  ipc();
  /* Webseiten bekommen eine eigene, dauerhafte Session – getrennt von der Oberfläche */
  webSes = session.fromPartition('persist:web');
  /* Als normales Chrome auftreten: Google & Co. blockieren Anmeldungen, sobald "Electron" in der Kennung steht */
  chromeUA = webSes.getUserAgent().replace(/ dulidan-web\/\S+/i, '').replace(/ Electron\/\S+/i, '');
  app.userAgentFallback = chromeUA;
  prepareWebSession(webSes);
  watcher.init(app.getPath('userData'), BrowserWindow, () => webSes, w => {
    try { if (electron.Notification && electron.Notification.isSupported()) new electron.Notification({ title: '👁 Geändert: ' + (w.title || 'Seite'), body: (w.text || '').slice(0, 140) }).show(); } catch {}
    ui('watch-changed', { title: w.title, n: watcher.count() });
  });
  session.defaultSession.setPermissionRequestHandler(permReq);
  session.defaultSession.setPermissionCheckHandler(permCheck);
  adblock.init(webSes, {
    blocked: wcId => {
      for (const t of tabs.values()) if (t.view && t.view.webContents.id === wcId) { t.blocked = (t.blocked || 0) + 1; ui('blocked', { id: t.id, n: t.blocked }); }
    },
    changed: state => ui('adblock', { state })
  });
  createWindow();
  pet.init({ win, root: ROOT, openSettings: () => { if (win) { win.focus(); ui('shortcut', { name: 'pet' }); } } });
  updater.init(app, s => ui('update', s));
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

/* Gemeinsame Einrichtung für Webseiten-Sessions (normal und Inkognito) */
const PERMS = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'];
function prepareWebSession(ses) {
  serveApp(ses);   /* Fehlerseite und eigene Seiten laufen in Tabs */
  ses.setUserAgent(chromeUA);
  /* Google-Anmeldung: Google lehnt eingebettete Chromium-Browser ab („Dieser Browser ist möglicherweise nicht sicher“).
     Nur auf den Anmeldeseiten treten wir deshalb als Firefox auf, ohne Chromium-Client-Hints. */
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'] }, (d, cb) => {
    const h = d.requestHeaders;
    h['User-Agent'] = FIREFOX_UA;
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    cb({ requestHeaders: h });
  });
  ses.setPermissionRequestHandler(permReq);
  ses.setPermissionCheckHandler(permCheck);
  wireDownloads(ses);
}

app.on('before-quit', () => { together.quit(); friends.quit(); remote.quit(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
