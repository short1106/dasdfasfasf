/* Dulidan Web · Test Handy-Fernbedienung am PC
   PC-App gegen Supabase-Nachbau (8795) + Realtime-Nachbau (8793); das Handy ist ein Node-Link mit demselben Konto-Schlüssel.
   Prüft: Pille mit Handy-Name · Zustand (Tabs) · Adresse öffnen · Zeiger + Klick (sichtbarer Punkt) · Tippen + Enter · Scrollen ·
   Video Pause/Play/Spulen/Lautstärke · neuer Tab + Tab wechseln · Inkognito ohne Titel · fremder Schlüssel findet den PC nicht · Schalter aus.
   Eigener Server 8786 mit Testseite (Knopf, Eingabe, lange Seite, Video per ffmpeg). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), crypto = require('crypto');
const { execSync } = require('child_process');
const L = require('../../shared/remote/link.js');
const ACC = require('../../main/account.js')._crypto;
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'remote');
const wait = ms => new Promise(r => setTimeout(r, ms));
const EMAIL = 'fern' + Date.now() + '@dulidan.test', PW = 'Fernbedienung-2026!';
let fails = 0;
const check = (n, c) => { console.log((c ? 'OK   ' : 'FEHL ') + n); if (!c) fails++; };

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Fern-Testseite</title>
<style>body{margin:0;font:20px sans-serif;background:#111;color:#eee}#b{position:absolute;left:100px;top:80px;width:240px;height:90px;font-size:22px}
#i{position:absolute;left:100px;top:220px;width:320px;height:40px;font-size:20px}video{position:absolute;left:480px;top:60px;width:400px}#tall{height:5000px}</style></head>
<body><button id="b" onclick="this.textContent='geklickt '+(++window.n)">drück mich</button><input id="i" onkeydown="if(event.key==='Enter')document.title='Enter:'+this.value">
<video id="v" src="/v.webm" loop muted playsinline></video><div id="tall"></div><script>window.n=0</script></body></html>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const vid = path.join(OUT, 'v.webm');
  if (!fs.existsSync(vid)) execSync(`ffmpeg -y -loglevel error -f lavfi -i testsrc=size=320x180:rate=15 -t 30 -c:v libvpx -b:v 200k "${vid}"`);
  const srv = http.createServer((q, s) => {
    if (q.url.startsWith('/v.webm')) {   /* mit Range, sonst kann das Video nicht spulen */
      const size = fs.statSync(vid).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
      if (!m) { s.writeHead(200, { 'content-type': 'video/webm', 'content-length': size, 'accept-ranges': 'bytes' }); return fs.createReadStream(vid).pipe(s); }
      const a = +m[1], e = m[2] ? +m[2] : size - 1;
      s.writeHead(206, { 'content-type': 'video/webm', 'content-range': `bytes ${a}-${e}/${size}`, 'content-length': e - a + 1, 'accept-ranges': 'bytes' });
      return fs.createReadStream(vid, { start: a, end: e }).pipe(s);
    }
    s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); s.end(PAGE);
  }).listen(8786);
  const cfg = path.join(os.homedir(), '.config', 'dulidan-web');
  for (const f of ['account.json', 'friends.json']) try { fs.rmSync(path.join(cfg, f), { force: true }); } catch {}

  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron',
    args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    env: { ...process.env, DW_SUPA_BASE: 'http://127.0.0.1:8795', DW_RT_BASE: 'http://127.0.0.1:8793', DW_SYNC_EVERY: '60000', DW_REMOTE_CHECK: '500' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true).catch(e => 'ERR ' + e.message) : 'NO VIEW'; }, code);
  const shot = async name => { await page.screenshot({ path: path.join(OUT, name) }); };
  const tabShot = async name => { const png = await app.evaluate(async ({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? (await v.webContents.capturePage()).toPNG().toString('base64') : null; }); if (png) fs.writeFileSync(path.join(OUT, name), Buffer.from(png, 'base64')); };

  /* Konto anlegen (wie ein Nutzer auf der Konto-Seite) */
  await page.click('#btnAccount'); await wait(3000);
  await js(`document.querySelector('[data-mode=register]').click(); document.getElementById('fName').value='Lea'; document.getElementById('fEmail').value='${EMAIL}'; document.getElementById('fPw').value='${PW}'; document.getElementById('fPw2').value='${PW}'; 1`);
  await js(`document.getElementById('authGo').click(); 1`); await wait(5000);

  /* Handy: gleicher Schlüssel aus demselben Konto (so rechnet es Account.kt) */
  const keys = ACC.deriveKeys(EMAIL, PW);
  const rk = crypto.createHmac('sha256', Buffer.from(keys.idk, 'base64')).update('dulidan-remote:v1').digest('hex');
  const inbox = [];
  const phone = L.createLink({ url: 'http://127.0.0.1:8793', key: 'test', WS: WebSocket, rk, me: { key: 'handy1', name: 'Pixel 9', role: 'phone', platform: 'android' }, onMsg: (f, m) => inbox.push({ f, m }), onPeers: () => {}, onStatus: () => {} });
  await phone.start();
  let pcPeer = null;
  for (let i = 0; i < 60 && !pcPeer; i++) { await wait(200); pcPeer = phone.peers().find(p => p.role === 'pc'); }
  check('Handy findet den PC: ' + (pcPeer && pcPeer.name), !!pcPeer);
  if (!pcPeer) { await app.close(); srv.close(); process.exit(1); }
  const send = async (m, ms = 500) => { await phone.send(pcPeer.key, m); await wait(ms); };
  const lastState = () => { for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].m.c === 'state') return inbox[i].m.s; return null; };
  await wait(1500);
  const pill = await page.evaluate(() => { const p = document.getElementById('remotePill'); return !p.hidden && p.textContent; });
  check('PC zeigt die Pille mit dem Handy: ' + pill, /PIXEL 9/.test(pill || ''));
  await send({ c: 'hello' }, 1800);
  check('Zustand mit Tabs kommt am Handy an: ' + JSON.stringify(lastState()), (lastState() || { tabs: [] }).tabs.length >= 1);
  await shot('1-pille.png');

  /* Adresse öffnen */
  await send({ c: 'go', q: 'http://127.0.0.1:8786/pad.html' }, 3500);
  check('Handy öffnet eine Adresse am PC', (await js('location.href')).includes('8786/pad.html'));
  await wait(1500);
  check('Tab-Titel kommt am Handy an', ((lastState() || { tabs: [] }).tabs.find(t => t.active) || {}).title === 'Fern-Testseite');

  /* Zeiger zum Knopf: von der Mitte aus relativ bewegen, dann klicken */
  const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()).getBounds());
  const cx = Math.round(b.width / 2), cy = Math.round(b.height / 2);
  await send({ c: 'move', dx: 220 - cx, dy: 125 - cy }, 400);
  const dot = await js("(() => { const h = document.querySelector('dulidan-remote'); return h ? h.dataset.x + ',' + h.dataset.y : 'kein Zeiger'; })()");
  check('Sichtbarer Zeiger in der Seite bei ' + dot, /^2[12]\d,12\d$/.test(dot));
  await send({ c: 'click', b: 'left' }, 500);
  check('Klick vom Handy trifft den Knopf', (await js("document.getElementById('b').textContent")) === 'geklickt 1');
  await tabShot('2-klick.png');

  /* Ins Eingabefeld klicken und tippen */
  await send({ c: 'move', dx: 0, dy: 115 }, 200);
  await send({ c: 'click', b: 'left' }, 300);
  await send({ c: 'type', s: 'Hallo Dulidan äöü' }, 500);
  check('Tippen kommt an (Umlaute)', (await js("document.getElementById('i').value")) === 'Hallo Dulidan äöü');
  await send({ c: 'key', k: 'back' }, 200);
  await send({ c: 'key', k: 'enter' }, 500);
  check('Löschen + Enter: ' + await js('document.title'), (await js('document.title')) === 'Enter:Hallo Dulidan äö');

  /* Scrollen */
  await send({ c: 'scroll', dx: 0, dy: -900 }, 800);
  const sy = await js('scrollY');
  check('Scrollen vom Handy: scrollY ' + sy, sy > 300);
  await js('scrollTo(0,0); 1');

  /* Video */
  await js("document.getElementById('v').play(); 1"); await wait(1500);
  await send({ c: 'media', a: 'toggle' }, 700);
  check('Video pausiert per Handy', await js("document.getElementById('v').paused") === true);
  const t0 = await js("document.getElementById('v').currentTime");
  await send({ c: 'media', a: 'seek', v: 10 }, 500);
  const t1 = await js("document.getElementById('v').currentTime");
  check(`Spulen +10 s (${t0.toFixed(1)} → ${t1.toFixed(1)})`, t1 - t0 > 9);
  await send({ c: 'media', a: 'vol', v: 0.3 }, 400);
  check('Lautstärke 30 %', Math.abs(await js("document.getElementById('v').volume") - 0.3) < 0.01);
  await send({ c: 'media', a: 'toggle' }, 1800);
  const ms = lastState() && lastState().media;
  check('Medien-Zustand am Handy: ' + JSON.stringify(ms), ms && ms.paused === false && ms.d > 20 && Math.abs(ms.vol - 0.3) < 0.01);

  /* Neuer Tab, dann zurück zum ersten Tab */
  await send({ c: 'new' }, 2500);
  const st2 = lastState();
  check('Neuer Tab vom Handy: ' + st2.tabs.length + ' Tabs', st2.tabs.length >= 2 && st2.tabs.find(t => t.active).home);
  const first = st2.tabs.find(t => t.host === '127.0.0.1');
  if (!first) console.log('Tabs:', JSON.stringify(st2.tabs));
  await send({ c: 'tab', id: first.id }, 2500);
  check('Tab wechseln vom Handy', (lastState().tabs.find(t => t.active) || {}).id === first.id);

  /* Inkognito: Titel und Adresse bleiben geheim */
  await page.keyboard.press('Control+Shift+N'); await wait(1500);
  await send({ c: 'go', q: 'http://127.0.0.1:8786/geheim.html' }, 3500);
  const inco = lastState().tabs.find(t => t.inco);
  check('Inkognito-Tab ohne Titel/Adresse am Handy: ' + JSON.stringify(inco), inco && inco.title === 'Inkognito-Tab' && !inco.host && !JSON.stringify(lastState()).includes('geheim'));

  /* Fremdes Konto findet den PC nicht */
  const spy = L.createLink({ url: 'http://127.0.0.1:8793', key: 'test', WS: WebSocket, rk: crypto.randomBytes(32).toString('hex'), me: { key: 'x', name: 'Fremd', role: 'phone' }, onMsg: () => {}, onPeers: () => {}, onStatus: () => {} });
  await spy.start(); await wait(1500);
  check('Fremder Schlüssel sieht keinen PC', spy.peers().length === 0);
  spy.stop();

  /* Schalter aus → PC verschwindet */
  await page.evaluate(() => import('./js/settings.js').then(m => m.setSetting('remote', false)));
  await wait(2000);
  check('Fernbedienung aus: Handy sieht den PC nicht mehr', !phone.peers().some(p => p.role === 'pc'));
  check('Pille weg', await page.evaluate(() => document.getElementById('remotePill').hidden));
  await page.evaluate(() => import('./js/settings.js').then(m => m.setSetting('remote', true)));

  phone.stop();
  console.log('Fehler:', errs.join(' | ') || 'keine');
  await app.close(); srv.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e); process.exit(1); });
