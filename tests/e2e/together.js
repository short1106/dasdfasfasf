/* Dulidan Web · Test „Zusammen surfen“ (Crossplay): echte App am PC + ein Handy als Node-Hub (gleicher Kern wie die APK-Seite).
   Konto registrieren → Raum erstellen → Handy tritt per Code bei → Zeiger, Video-Gleichtakt (beide Richtungen), Reaktion,
   Folgen (PC folgt Handy auf eine andere Seite), Inkognito bleibt geheim, Verlassen.
   Braucht: 8765 (site), 8798 (disco/server.js, Testvideo), tests/fixtures/supabase-mock.js (8795), tests/fixtures/realtime-mock.js (8793). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const R0 = require('../../shared/together/room.js');
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'together');
const wait = ms => new Promise(r => setTimeout(r, ms));
const EMAIL = 'zusammen' + Date.now() + '@dulidan.test', PW = 'Sternbild-2026!';
const VIDEO = 'http://127.0.0.1:8798/video.html', OTHER = 'http://127.0.0.1:8765/long.html';
let fails = 0;
const R = new Proxy({}, { set(o, k, v) { o[k] = v; console.log(String(k).padEnd(16), v); return true; } });
const check = (n, c) => { console.log((c ? 'OK   ' : 'FEHL ') + n); if (!c) fails++; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  try { fs.rmSync(path.join(os.homedir(), '.config', 'dulidan-web', 'account.json'), { force: true }); } catch {}
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron',
    args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    env: { ...process.env, DW_SUPA_BASE: 'http://127.0.0.1:8795', DW_RT_BASE: 'http://127.0.0.1:8793', DW_SYNC_EVERY: '60000' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true).catch(e => 'ERR ' + e.message) : 'NO VIEW'; }, code);
  const shotTab = async name => { const b = await app.evaluate(async ({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? (await v.webContents.capturePage()).toPNG().toString('base64') : null; }); if (b) fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(b, 'base64')); };
  const tabUrl = () => app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.getURL() : ''; });
  const input = (type, x, y) => app.evaluate(({ BrowserWindow }, a) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); v.webContents.sendInputEvent({ type: a.type, x: a.x, y: a.y, button: 'left', clickCount: 1 }); }, { type, x, y });
  const go = async url => { await page.keyboard.press('Control+L'); await page.keyboard.type(url); await page.keyboard.press('Enter'); await wait(3000); };

  /* Ohne Konto: Panel bittet um Anmeldung */
  await page.click('#btnTogether'); await wait(1200);
  R.ohneKonto = await page.evaluate(() => document.getElementById('tgBody').textContent.includes('anmelden'));
  await page.screenshot({ path: path.join(OUT, '0-ohne-konto.png') });
  await page.keyboard.press('Escape'); await wait(600);

  /* Konto registrieren (Nachbau) */
  await page.click('#btnAccount'); await wait(3000);
  await js(`document.querySelector('[data-mode=register]').click(); document.getElementById('fName').value='Lea'; document.getElementById('fEmail').value='${EMAIL}'; document.getElementById('fPw').value='${PW}'; document.getElementById('fPw2').value='${PW}'; 1`);
  await js(`document.getElementById('authGo').click(); 1`); await wait(5000);
  R.konto = await js('document.getElementById("meName").textContent');

  /* Video-Seite öffnen, Raum erstellen */
  await go(VIDEO);
  await page.click('#btnTogether'); await wait(1200);
  await page.click('#tgCreate'); await wait(2500);
  const code = await page.evaluate(() => (document.getElementById('tgCode') || { textContent: 'KEIN CODE: ' + document.getElementById('tgBody').textContent }).textContent);
  R.code = code;
  check('Code im Format ABCD-123', /^[A-Z2-9]{4}-[A-Z2-9]{3}$/.test(code));

  /* Handy tritt bei */
  const phone = { got: [], nav: [], st: null };
  phone.hub = R0.createHub({ url: 'http://127.0.0.1:8793', key: 'test', WS: WebSocket, me: { key: 'handy-max', uid: '', name: 'Max', platform: 'android' },
    inject: b => phone.got.push(...b), navigate: u => phone.nav.push(u), emit: s => { phone.st = s; } });
  phone.hub.setTab({ url: VIDEO, title: 'Testvideo' });
  phone.hub.join(code);
  await wait(2500);
  R.pcSieht = await page.evaluate(() => [...document.querySelectorAll('#tgList .tg-m')].map(m => m.textContent).join(' | '));
  check('PC sieht das Handy auf derselben Seite', /Max.*HANDY.*HIER/.test(R.pcSieht));
  check('Handy sieht den PC', phone.st && phone.st.members.some(m => m.name === 'Lea' && m.platform === 'pc' && m.same));
  check('Titelleiste: Avatar + LIVE', await page.evaluate(() => { const b = document.getElementById('btnTogether'); return b.classList.contains('live') && b.querySelector('.tg-av i').textContent === 'M'; }));
  await page.screenshot({ path: path.join(OUT, '1-raum.png') });
  await page.keyboard.press('Escape'); await wait(1200);

  /* Handy-Zeiger erscheint auf der PC-Seite */
  phone.hub.fromTab([{ k: 'cur', x: 0.4, y: 0.3, tap: 1 }]);
  await wait(1200);
  R.zeiger = await js('document.querySelector("dulidan-together") ? document.querySelector("dulidan-together").dataset.cur : "keine Ebene"');
  check('Zeiger vom Handy auf der PC-Seite', R.zeiger === '1');
  await shotTab('2-zeiger');

  /* Handy drückt Play bei 3,0 s → PC-Video läuft dort */
  await js('document.getElementById("v").pause(); document.getElementById("v").currentTime = 0; 1');
  await wait(1500); phone.got.length = 0;
  phone.hub.fromTab([{ k: 'vid', a: 'play', t: 3 }]);
  await wait(1500);
  R.videoPc = await js('(v => (v.paused ? "pause" : "läuft") + " @ " + v.currentTime.toFixed(1))(document.getElementById("v"))');
  check('Video PC folgt dem Handy', /^läuft @ (3|4)\./.test(R.videoPc));
  await shotTab('3-video');
  /* PC pausiert selbst → Handy bekommt es (Echo vom Fernsteuern darf nicht zurückkommen) */
  await wait(1500);
  await js('document.getElementById("v").pause(); 1');
  await wait(1200);
  const vids = phone.got.filter(m => m.k === 'vid');
  R.videoHandy = vids.map(m => m.a + '@' + m.t.toFixed(1)).join(', ');
  check('Pause vom PC kommt am Handy an', vids.some(m => m.a === 'pause'));
  check('Kein Echo der ferngesteuerten Wiedergabe', !vids.some(m => m.a === 'play'));

  /* PC-Maus bewegt sich → Handy bekommt den Zeiger */
  phone.got.length = 0;
  for (let i = 0; i < 6; i++) { await input('mouseMove', 200 + i * 30, 220); await wait(90); }
  await wait(800);
  R.pcZeiger = phone.got.filter(m => m.k === 'cur').length;
  check('PC-Zeiger kommt am Handy an', R.pcZeiger > 0);

  /* Reaktion vom PC-Panel */
  await page.click('#btnTogether'); await wait(1200);
  phone.got.length = 0;
  await page.click('.tg-rx button:first-child'); await wait(900);
  check('Reaktion 🔥 am Handy', phone.got.some(m => m.k === 'react' && m.e === '🔥' && m.n === 'Lea'));

  /* PC folgt dem Handy: Handy wechselt die Seite → PC-Tab geht mit */
  await page.click('#tgList .tg-m:not(.me) .btn:last-child'); await wait(800);
  await page.keyboard.press('Escape'); await wait(800);
  phone.hub.setTab({ url: OTHER, title: 'Lang' });
  await wait(3500);
  R.pcUrl = await tabUrl();
  check('PC folgt dem Handy auf die neue Seite', R.pcUrl === OTHER);
  await page.screenshot({ path: path.join(OUT, '4-folgen.png') });
  /* Handy scrollt → PC scrollt mit (nur beim Folgen) */
  phone.hub.fromTab([{ k: 'scr', y: 0.5 }]);
  await wait(1800);
  R.pcScroll = await js('Math.round(scrollY / (document.documentElement.scrollHeight - innerHeight) * 100) + " %"');
  check('Scroll folgt', /^(4[5-9]|5[0-5]) %$/.test(R.pcScroll));

  /* Inkognito-Tab: Handy sieht keine Adresse */
  await page.keyboard.press('Control+Shift+N'); await wait(900);
  await go('http://127.0.0.1:8765/b.html');
  await wait(1500);
  const lea = phone.st.members.find(m => m.name === 'Lea');
  R.inkognito = JSON.stringify({ url: lea.url, title: lea.title });
  check('Inkognito: Adresse bleibt geheim', lea.url === '' && lea.title === '');

  /* Verlassen */
  await page.click('#btnTogether'); await wait(1200);
  await page.click('#tgLeave'); await wait(2000);
  check('Handy merkt das Verlassen', phone.st.members.length === 1);
  check('Knopf wieder normal', await page.evaluate(() => !document.getElementById('btnTogether').classList.contains('on')));
  phone.hub.leave();
  console.log('Fehler UI:', errs.join(' | ') || 'keine');
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  await app.close();
  process.exit(fails ? 1 : 0);
})();
