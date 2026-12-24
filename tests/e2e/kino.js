/* Kino-Saal 3D (Electron): Saal startet im Video-Tab (Vollbild, Video als Textur auf der Leinwand), Popcorn mit P fliegt und
   landet, Popcorn eines anderen (Spiel-Nachricht) kommt an, Silhouette + Name eines Mitglieds, Leertaste pausiert (Saallicht),
   Esc beendet und räumt auf. Eigener Server 8788 mit einem Testvideo (ffmpeg, Farbbalken). */
const { _electron } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const VID = path.join(__dirname, '..', 'out', 'kino.webm');
if (!fs.existsSync(VID)) require('child_process').execSync(`ffmpeg -loglevel error -y -f lavfi -i smptebars=size=640x360:rate=25 -f lavfi -i sine=f=330 -t 30 -c:v libvpx -b:v 600k -c:a libvorbis ${VID}`);
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/kino.webm')) { const b = fs.readFileSync(VID); r.writeHead(200, { 'content-type': 'video/webm', 'content-length': b.length }); return r.end(b); }
  r.setHeader('content-type', 'text/html; charset=utf-8');
  r.end('<!doctype html><title>Kinofilm</title><body style="margin:0;background:#222"><video id="v" src="/kino.webm" autoplay loop muted playsinline style="width:640px"></video></body>');
}).listen(8788);

(async () => {
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const go = async url => { await page.click('#omniInput'); await page.fill('#omniInput', url); await page.keyboard.press('Enter'); };
  const pal = async name => { await page.keyboard.press('Control+K'); await wait(450); await page.keyboard.type(name); await wait(400); await page.locator('.pal-item').filter({ hasText: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click(); await wait(600); };
  const W = (fn, arg) => app.evaluate(({ BrowserWindow }, [fn, arg]) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && /8788/.test(c.webContents.getURL())); if (!v) return 'KEIN TAB'; return new Function('wc', 'arg', 'require', fn)(v.webContents, arg, process.mainModule.require); }, [fn, arg]);
  const K = js => W('return wc.executeJavaScriptInIsolatedWorld(1346, [{ code: arg }])', js);
  const state = async () => JSON.parse(await W("return wc.executeJavaScript(\"document.querySelector('dulidan-kino') ? document.querySelector('dulidan-kino').dataset.state || '{}' : 'null'\")") || 'null');
  const shot = (f) => W("return wc.capturePage().then(i => { require('fs').writeFileSync(arg, i.toPNG()); const b = i.toBitmap(), s = i.getSize(); return [s.width, s.height]; })", f);

  await go('http://127.0.0.1:8788/'); await wait(3500);
  await pal('Kino-Saal 3D (Video zusammen schauen)'); await wait(3500);
  let s = await state();
  ok(s && s.tex === true, 'Saal offen, Video liegt als Textur auf der Leinwand: ' + JSON.stringify(s));
  ok(s && s.playing, 'Video läuft');
  ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).isFullScreen()), 'Vollbild');
  /* Leinwand zeigt die Farbbalken: in der Mitte oben bunte, kräftige Pixel */
  const colors = await W("return wc.capturePage().then(i => { const b = i.toBitmap(), s = i.getSize(); const set = new Set(); for (let x = s.width * .3; x < s.width * .7; x += 6) { const k = (Math.round(s.height * .3) * s.width + Math.round(x)) * 4; if (Math.max(b[k], b[k + 1], b[k + 2]) > 120) set.add([b[k] >> 6, b[k + 1] >> 6, b[k + 2] >> 6].join()); } return set.size; })");
  ok(colors >= 4, 'Leinwand zeigt das Video (verschiedene Balkenfarben: ' + colors + ')');
  /* Mitglied im Saal (wie aus dem Zusammen-Raum) */
  await K("__dwK.members([{ name: 'Ich', color: '#ff7ae6', me: true }, { name: 'Max', color: '#7af3ff', me: false }])");
  await wait(400);
  ok((await state()).seats === 1, 'Max sitzt als Silhouette im Saal');
  /* Popcorn */
  await W("wc.sendInputEvent({ type: 'keyDown', keyCode: 'P' }); wc.sendInputEvent({ type: 'char', keyCode: 'p' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'P' }); return 1");
  await wait(300);
  s = await state();
  ok(s.popped === 1 && s.corn >= 14, 'P wirft Popcorn: ' + s.corn);
  await wait(400);
  await shot('kino-popcorn.png');
  await wait(5000);
  ok((await state()).rest >= 11, 'Popcorn landet auf dem Boden: ' + (await state()).rest);
  /* Popcorn von Max über die Spiel-Nachricht */
  await app.evaluate(({}, A) => process.mainModule.require(A + '/main/kino.js').onGame({ n: 'Max', c: '#7af3ff' }, { pop: 20 }), APP);
  await wait(300);
  ok((await state()).corn >= 34, 'Popcorn von Max kommt an: ' + (await state()).corn);
  await wait(900); await shot('kino-saal.png');
  /* Leertaste pausiert */
  await W("wc.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); wc.sendInputEvent({ type: 'char', keyCode: ' ' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); return 1");
  await wait(500);
  ok((await state()).playing === false && await W("return wc.executeJavaScript('document.getElementById(\"v\").paused')"), 'Leertaste pausiert das echte Video');
  await shot('kino-pause.png');
  /* Esc */
  await W("wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); return 1");
  await wait(1500);
  ok(await state() === null, 'Esc schließt den Saal');
  ok(!(await app.evaluate(({}, A) => process.mainModule.require(A + '/main/kino.js').active(), APP)), 'Main hat aufgeräumt');
  await wait(800);
  ok(!(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).isFullScreen())), 'Vollbild wieder aus');
  /* Einladung: jemand anderes öffnet den Saal */
  await app.evaluate(({}, A) => process.mainModule.require(A + '/main/kino.js').onGame({ n: 'Max', c: '#7af3ff' }, { open: 1 }), APP);
  await wait(500);
  ok(/Max sitzt im Kino-Saal/.test(await page.textContent('body')), 'Einladung als Hinweis');
  ok(!errs.length, 'Fehler: ' + (errs.join(' | ') || 'keine'));
  await app.close(); srv.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e); process.exit(1); });
