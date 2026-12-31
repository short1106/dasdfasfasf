/* Dulidan Maps · Welt-Labor: alle Ebenen an/aus, ISS, Kapseln + XP, Schatzsuche, Naturgewalten, Radio, Klangkarte,
   Größenvergleich, Grenzen früher, Reisetagebuch, Straßenbild. Braucht tileserver.py (8796) und search-server.js (8799). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs');
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'maplab');
/* Test-Radio als mp3 */
if (!fs.existsSync(path.join(__dirname, '..', 'out', 'radio.mp3'))) require('child_process').execSync('ffmpeg -loglevel error -y -f lavfi -i sine=f=523:duration=30 -c:a libmp3lame -b:a 64k ' + path.join(__dirname, '..', 'out', 'radio.mp3'));
/* Test-Sender als HLS (ffmpeg), liefert search-server.js unter /tv/ */
if (!fs.existsSync(path.join(__dirname, '..', 'out', 'tv-hls', 'index.m3u8'))) { fs.mkdirSync(path.join(__dirname, '..', 'out', 'tv-hls'), { recursive: true }); require('child_process').execSync('ffmpeg -loglevel error -y -f lavfi -i testsrc=size=640x360:rate=25 -f lavfi -i sine=f=440 -t 20 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -f hls -hls_time 2 -hls_list_size 0 -hls_playlist_type vod ' + path.join(__dirname, '..', 'out', 'tv-hls', 'index.m3u8')); }
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
    env: { ...process.env, DW_PREMIUM: '1', DW_MAP_BASE: 'http://127.0.0.1:8796', DW_PROXY_BASE: 'http://127.0.0.1:8799' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  await app.evaluate(({ app }) => { global.__errs = []; app.on('web-contents-created', (_, w) => w.on('console-message', e => { if ((e.level === 'error' || e.level === 3) && !/tiles\.maps\.eox|panoramax\.xyz\/api\/map|Failed to load resource|AJAXError/.test(e.message)) global.__errs.push(String(e.message).slice(0, 200)); })); });
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true) : 'NO VIEW'; }, code);
  const shot = async name => { const png = await app.evaluate(async ({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? (await v.webContents.capturePage()).toPNG().toString('base64') : null; }); if (png) fs.writeFileSync(path.join(OUT, name), Buffer.from(png, 'base64')); };
  const until = async (code, ms = 15000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await js(code); if (v) return v; await wait(300); } return v; };
  const ds = k => js(`__map.getContainer().dataset[${JSON.stringify(k)}] || ''`);
  /* Klick auf einen Kartenpunkt wie ein echter Mausklick (MapLibre wertet Maus-Ereignisse aus) */
  const clickAt = (lng, lat) => app.evaluate(async ({ BrowserWindow }, [lng, lat]) => {
    const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible());
    const p = await v.webContents.executeJavaScript(`(() => { const p = __map.project([${lng}, ${lat}]); const r = __map.getCanvas().getBoundingClientRect(); return [Math.round(p.x + r.left), Math.round(p.y + r.top)]; })()`);
    v.webContents.sendInputEvent({ type: 'mouseMove', x: p[0], y: p[1] });
    await new Promise(r => setTimeout(r, 60));
    v.webContents.sendInputEvent({ type: 'mouseDown', x: p[0], y: p[1], button: 'left', clickCount: 1 });
    await new Promise(r => setTimeout(r, 40));
    v.webContents.sendInputEvent({ type: 'mouseUp', x: p[0], y: p[1], button: 'left', clickCount: 1 });
    return p;
  }, [lng, lat]);
  const moveAt = (lng, lat) => app.evaluate(async ({ BrowserWindow }, [lng, lat]) => {
    const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible());
    const p = await v.webContents.executeJavaScript(`(() => { const p = __map.project([${lng}, ${lat}]); const r = __map.getCanvas().getBoundingClientRect(); return [Math.round(p.x + r.left), Math.round(p.y + r.top)]; })()`);
    v.webContents.sendInputEvent({ type: 'mouseMove', x: p[0], y: p[1] });
  }, [lng, lat]);
  const on = k => js(`__lab.start(${JSON.stringify(k)}).then(() => document.getElementById('lab').dataset.on)`);
  const off = k => js(`(__lab.off(${JSON.stringify(k)}), document.getElementById('lab').dataset.on)`);

  await page.keyboard.press('Control+T'); await wait(700);
  await page.keyboard.press('Control+L'); await page.keyboard.type('maps'); await page.keyboard.press('Space'); await page.keyboard.press('Enter');
  await wait(7000);
  await js("localStorage.removeItem('dw_maps_xp'); localStorage.removeItem('dw_maps_fog'); localStorage.removeItem('dw_maps_lab'); localStorage.removeItem('dw_maps_iss'); location.reload(); 1"); await wait(6000);
  await js("window.__merr = []; __map.on('error', e => __merr.push(String(e.error && e.error.message).slice(0, 160))); document.getElementById('labBtn').click(); 1"); await wait(900);
  ok(await js("!document.getElementById('lab').hidden && document.querySelectorAll('.lab-row').length === 13"), 'Welt-Labor öffnet mit 13 Ebenen');

  /* Satellit + Tag & Nacht */
  await on('sat'); await on('night'); await wait(1200);
  ok(await js("!!__map.getLayer('sat') && !!__map.getLayer('dn-night') && !!__map.getLayer('dn-core')"), 'Satellit und Tag-Nacht-Ebenen da ' + await js("[!!__map.getLayer('sat'), !!__map.getLayer('dn-night'), !!__map.getLayer('dn-core'), document.getElementById('lab').dataset.on, document.getElementById('toast').textContent].join()"));
  const lit = +(await ds('night'));
  ok(lit > 10 && lit < 150, 'Stadtlichter auf der Nachtseite: ' + lit);
  await js("__map.jumpTo({ center: [20, 20], zoom: 1.4 }); 1"); await wait(1500); await shot('l1-tagnacht.png');
  ok(await js("JSON.parse(localStorage.getItem('dw_maps_lab')).join(',')") === 'sat,night', 'Satellit/Tag & Nacht werden gemerkt');
  console.log('     Kartenfehler:', await js("JSON.stringify(__merr.filter(m => !/eox|Failed to fetch|AJAX/.test(m)))"));
  await off('sat'); await off('night');

  /* ISS */
  await on('iss'); await wait(1500);
  ok(/^-?\d/.test(await ds('iss')) && await js("!!document.querySelector('.iss')"), 'ISS auf der Karte: ' + await ds('iss'));
  ok(+(await until("__map.getContainer().dataset.isstrack || ''")) > 100, 'ISS-Bahn gezeichnet');
  await js("document.querySelector('.iss').click(); 1"); await wait(500);
  ok(await js("+document.getElementById('xp').dataset.xp") === 50, 'ISS angeklickt: +50 XP');
  await js("document.querySelector('.iss').click(); 1"); await wait(300);
  ok(await js("+document.getElementById('xp').dataset.xp") === 50, 'Zweiter Klick im selben Umlauf gibt nichts');
  await shot('l2-iss.png');
  await off('iss');

  /* Kapseln */
  await js("__map.jumpTo({ center: [10, 50], zoom: 5 }); 1"); await wait(800);
  await on('caps'); await wait(1300);
  const nc = await js("document.querySelectorAll('.cap').length");
  ok(nc === 7, 'Kapseln erscheinen: ' + nc);
  await shot('l3-kapseln.png');
  await js("document.querySelector('.cap').click(); 1"); await wait(900);
  const xp2 = await js("+document.getElementById('xp').dataset.xp");
  ok(xp2 > 50 && await js("document.querySelectorAll('.cap').length") === 6, 'Kapsel eingesammelt, XP jetzt ' + xp2);
  await js("__map.jumpTo({ center: [100, 30], zoom: 5 }); 1"); await wait(1200);
  ok(await js("document.querySelectorAll('.cap').length") >= 6, 'Neue Kapseln nach dem Verschieben');
  await off('caps');
  ok(await js("document.querySelectorAll('.cap').length") === 0, 'Kapseln weg beim Ausschalten');

  /* Schatzsuche */
  await on('treasure'); await wait(600);
  const goal = await ds('treasure');
  ok(goal.length > 2 && await js("!!document.querySelector('.lab-hint')"), 'Schatz versteckt, Hinweis da (' + goal + ')');
  await js("__map.jumpTo({ center: [0, 20], zoom: 1.5 }); 1"); await wait(900);
  await clickAt(-60, -20); await wait(700);
  ok(await js("document.querySelectorAll('.tr-mk').length") === 1 && await js("document.querySelectorAll('.tr-tries i.used').length") === 1, 'Erster Tipp gesetzt: ' + await js("(document.querySelector('.tr-mk span') || {}).textContent"));
  const xpBefore = await js("+document.getElementById('xp').dataset.xp");
  await shot('l4-schatz.png');
  /* Gewinnen: Ziel steht im Hinweis nicht, also über das versteckte Ziel im Modul (nur Test) */
  const tgt = await js("window.__lab.ctx.treasureGoal ? JSON.stringify(window.__lab.ctx.treasureGoal()) : ''");
  if (tgt) { const t = JSON.parse(tgt); await js(`__map.jumpTo({ center: [${t.lng}, ${t.lat}], zoom: 4 }); 1`); await wait(700); await clickAt(t.lng + 0.3, t.lat + 0.2); await wait(1500); }
  ok(await js("+document.getElementById('xp').dataset.xp") > xpBefore, 'Schatz gefunden → XP: ' + await js("document.getElementById('xp').dataset.xp"));
  await off('treasure');

  /* Naturgewalten */
  await js("__map.jumpTo({ center: [30, 30], zoom: 1.6 }); 1"); await wait(500);
  await on('nature'); await wait(1500);
  const nat = JSON.parse(await ds('nature') || '{}');
  ok(nat.q === 3 && nat.a === 40 && nat.s === 1, 'Erdbeben 3, Polarlicht 40 %, 1 Sturm: ' + JSON.stringify(nat));
  ok(await js("document.querySelectorAll('.volc').length") >= 20 && await js("!!document.querySelector('.storm.hu')"), 'Vulkane und Hurrikan als Marker');
  ok(/stärkstes M 6,4/.test(await js("document.querySelector('.lab-card[data-k=nature]').textContent")), 'Karte nennt das stärkste Beben');
  await wait(1200); await shot('l5-natur.png');
  await off('nature');
  ok(await js("!__map.getLayer('nq') && !document.querySelector('.volc')"), 'Naturgewalten sauber entfernt');

  /* Radio */
  await on('radio'); await wait(1000);
  ok(await ds('stations') === '4', 'Radio: 4 Sender (http läuft über die App): ' + await ds('stations'));
  await js("__map.jumpTo({ center: [6.76, 51.43], zoom: 6 }); 1"); await wait(1200);
  await clickAt(6.76, 51.43); await wait(1500);
  ok(await ds('radio') === 'Dulidan FM', 'Sender angetippt: ' + await ds('radio'));
  ok(await until("(document.querySelector('.rb-now span') || {}).textContent || ''").then(t => /spielt nicht|läuft|lädt/.test(t)), 'Abspielen versucht: ' + await js("(document.querySelector('.rb-now span') || {}).textContent"));
  const rlog = await (await fetch('http://127.0.0.1:8799/__log')).json();
  ok(rlog.some(l => /json\/url\/id0/.test(l) && /UA=DulidanWeb/.test(l)), 'Abruf an Radio-Browser gemeldet, mit App-Kennung');
  /* Alle Sender eines Landes: Nordkorea beim Hineinzoomen, auch ohne Ortsangabe */
  await js("__map.jumpTo({ center: [127.2, 40.2], zoom: 5 }); 1"); await wait(2000);
  ok(/KP/.test(await ds('radioland') || '') && await ds('stations') === '7', 'Nordkorea geladen, alle 3 Sender: ' + await ds('stations'));
  ok(await ds('rbmap') === '5' && JSON.parse(await ds('rbbundle')).KP === 2, 'Sender ohne Ort nicht als Punkte (kein Meer), sondern als Bündel: ' + await ds('rbmap') + ' ' + await ds('rbbundle'));
  await clickAt(127.2, 40.2); await wait(800);
  ok(/Voice of Korea/.test(await js("document.getElementById('rbList').textContent")) && /2 Treffer/.test(await js("document.querySelector('.lab-card[data-k=radio]').textContent")), 'Bündel antippen listet die Sender ohne Ort');
  await shot('l6a-radio-bundle.png');
  /* Suche „Pjöngjang“ findet den Sender aus Pjöngjang */
  await js("const i = document.getElementById('rbSearch'); i.value = 'Pjöngjang'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); 1"); await wait(1500);
  ok(/Pyongyang FM/.test(await js("document.getElementById('rbList').textContent")), 'Suche „Pjöngjang“ findet Pyongyang FM');
  await js("[...document.querySelectorAll('#rbList li')].find(l => /Pyongyang FM/.test(l.textContent)).click(); 1");
  const kp = await until("((document.querySelector('.rb-now span') || {}).textContent || '').includes('läuft') ? 1 : 0", 10000);
  ok(kp === 1, 'http-Sender aus Pjöngjang spielt über die App: ' + await js("(document.querySelector('.rb-now span') || {}).textContent"));
  /* Durchreicher reicht nur Ton und nur Radio-Browser-Sender durch */
  ok(await js("fetch('/api/radio?id=00000000-0000-4000-8000-000000000003').then(r => r.status)") === 502, 'Keine Webseiten durchreichen (nur Ton)');
  ok(await js("fetch('/api/radio?id=http://example.com').then(r => r.status)") === 400, 'Keine freie Adresse als Ziel');
  await shot('l6b-radio-kp.png');
  await off('radio');

  /* Welt-TV */
  await js("__map.jumpTo({ center: [10, 51], zoom: 4 }); 1"); await wait(600);
  await on('tv'); await wait(1500);
  ok(await ds('tvland') === 'DE:2', 'Welt-TV: Deutschland vorgeschlagen, 2 Sender (doppelte + http raus): ' + await ds('tvland'));
  await js("document.querySelector('.tv-list li').click(); 1");
  const tvs = await until("(__map.getContainer().dataset.tv || '').endsWith('|läuft') ? __map.getContainer().dataset.tv : ''", 20000);
  ok(tvs === 'Dulidan TV|läuft', 'Sender spielt über hls.js: ' + (tvs || await ds('tv')));
  ok(await js("(() => { const v = document.querySelector('.tv-video'); return v.currentTime > 0 && v.videoWidth === 640; })()"), 'Video läuft (640 px breit)');
  await wait(800); await shot('l10-tv.png');
  await js("document.querySelectorAll('.tv-list li')[1].click(); 1");
  ok(await until("(__map.getContainer().dataset.tv || '').endsWith('|spielt gerade nicht') ? 1 : 0", 20000) === 1, 'Kaputter Sender meldet „spielt gerade nicht“');
  ok(await js("document.getElementById('tvWin').classList.contains('noise')"), 'Bildrauschen bei Störung');
  /* Land ohne Liste */
  await clickAt(2.4, 46.6); await wait(1500);
  ok(/^FR:0/.test(await ds('tvland')) && /keine freien Sender/.test(await js("document.querySelector('.lab-card[data-k=tv]').textContent")), 'Land ohne Sender sagt das: ' + await ds('tvland'));
  await off('tv');
  ok(await js("!document.getElementById('tvWin') && !__map.getLayer('tv-c')"), 'Welt-TV sauber aus');

  /* Klangkarte */
  await on('sound'); await wait(1500);
  ok((await ds('sound')).length > 0, 'Klangkarte mischt: ' + await ds('sound'));
  await js("__map.jumpTo({ center: [-30, 30], zoom: 2 }); 1"); await wait(1500);
  ok(/ocean/.test(await ds('sound')), 'Mitten im Atlantik: Meer (' + await ds('sound') + ')');
  await js("__map.jumpTo({ center: [10, 80], zoom: 2 }); 1"); await wait(1500);
  ok(/ice/.test(await ds('sound')), 'Arktis: Eis (' + await ds('sound') + ')');
  await off('sound');

  /* Größenvergleich: Grönland zum Äquator */
  await js("__map.jumpTo({ center: [-20, 40], zoom: 1.6 }); 1"); await wait(600);
  await on('size'); await wait(1500);
  await clickAt(-40, 71); await wait(500);
  await moveAt(-20, 2); await wait(400);
  await clickAt(-20, 2); await wait(800);
  const gh = await ds('ghosts');
  ok(/^Grönland@/.test(gh), 'Grönland aufgehoben und abgelegt: ' + gh);
  /* Wahre Größe: am Äquator ist das Land viel schmaler als oben im Norden */
  const w = await js("(() => { const f = __map.querySourceFeatures('gh')[0]; let a = 180, b = -180; const walk = c => { if (typeof c[0] === 'number') { a = Math.min(a, c[0]); b = Math.max(b, c[0]); } else c.forEach(walk); }; walk(f.geometry.coordinates); return b - a; })()");
  ok(w > 8 && w < 18, 'Am Äquator schrumpft Grönland (Breite ' + w.toFixed(1) + '° statt 30°)');
  await wait(600); await shot('l6-groesse.png');
  await off('size');

  /* Grenzen früher */
  await on('history'); await wait(1500);
  ok(/^1938:2$/.test(await ds('history')), 'Grenzen 1938 geladen: ' + await ds('history'));
  await js("{ const r = document.querySelector('.hb-range'); r.value = '0'; r.dispatchEvent(new Event('input')); } 1"); await wait(1500);
  ok(/500 v\. Chr\.:2/.test(await ds('history')) && await js("document.querySelector('.hb-year').textContent") === '500 v. Chr.', 'Regler auf 500 v. Chr.');
  ok(await js("__map.getLayoutProperty('boundary', 'visibility')") === 'none', 'Heutige Grenzen ausgeblendet');
  await wait(800); await shot('l7-geschichte.png');
  await off('history');
  ok(await js("__map.getLayoutProperty('boundary', 'visibility')") === 'visible', 'Heutige Grenzen wieder da');

  /* Reisetagebuch */
  await on('fog'); await wait(1000);
  ok(await js("!!document.querySelector('canvas.fog')"), 'Nebel liegt über der Karte');
  await js("{ const i = document.querySelector('.lab-in'); i.value = 'Island'; i.form.requestSubmit(); } 1"); await wait(2600);
  await js("{ const i = document.querySelector('.lab-in'); i.value = 'Paris'; i.form.requestSubmit(); } 1"); await wait(2600);
  const fog = JSON.parse(await js("localStorage.getItem('dw_maps_fog')"));
  ok(fog.countries.includes('IS') && fog.places.some(p => p.n === 'Paris'), 'Island (Land) und Paris (Ort) eingetragen');
  ok(/LÄNDER/.test(await js("document.querySelector('.fog-stat').textContent")) && await js("parseFloat(document.querySelector('.fog-stat b').textContent.replace(',', '.'))") > 0, 'Anteil entdeckt: ' + await js("document.querySelector('.fog-stat').textContent"));
  /* in Paris ist der Nebel weg, daneben nicht */
  await js("__map.jumpTo({ center: [2.35, 48.86], zoom: 7 }); 1"); await wait(1200);
  const alpha = await js("(() => { const c = document.querySelector('canvas.fog'), g = c.getContext('2d'), d = devicePixelRatio; return [g.getImageData(c.width / 2, c.height / 2, 1, 1).data[3], g.getImageData(20 * d, 20 * d, 1, 1).data[3]]; })()");
  ok(alpha[0] < 60 && alpha[1] > 150, 'Nebel in Paris frei, am Rand dicht: ' + alpha);
  await shot('l8-tagebuch.png');
  await off('fog');
  ok(await js("!document.querySelector('canvas.fog')"), 'Nebel weg beim Ausschalten');

  /* Straßenbild */
  await js("__map.jumpTo({ center: [6.7623, 51.4344], zoom: 16 }); 1"); await wait(800);
  await on('street'); await wait(800);
  await clickAt(6.7623, 51.4344);
  ok(await until("document.getElementById('sv') && !document.getElementById('sv').hidden && document.getElementById('sv').dataset.state === 'ok' ? document.getElementById('sv').dataset.mode : ''") === 'gl', 'Straßenbild offen als 360°-WebGL');
  await wait(1200); await shot('l9-strasse.png');
  const px = await js("(() => { const c = document.querySelector('.sv-gl'), g = c.getContext('webgl'), p = new Uint8Array(4); g.readPixels(c.width / 2, c.height * 0.8, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return [...p]; })()");
  ok(px[3] === 255 && px[0] + px[1] + px[2] > 0, 'Bild ist gezeichnet: ' + px);
  await js("document.querySelector('.sv-nav.r').click(); 1"); await wait(1500);
  ok(/pano\.svg\?2/.test(await ds('street')), 'Weiter zum nächsten Bild der Strecke');
  await page.keyboard.press('Escape'); await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1"); await wait(500);
  ok(await js("document.getElementById('sv').hidden"), 'Esc schließt das Straßenbild');
  await off('street');

  ok(await js("document.getElementById('lab').dataset.on") === '', 'Alles wieder aus');
  const e2 = await app.evaluate(() => global.__errs);
  ok(!errs.length && !e2.length, 'Keine Fehler ' + errs.concat(e2).join(' | '));
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  await app.close(); process.exit(0);
})().catch(e => { console.log('ABBRUCH', e); process.exit(1); });
