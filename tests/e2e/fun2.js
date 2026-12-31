/* Seiten-Spaß (Electron): Neon-Darkmode (helle Seite dunkel, dunkle bleibt, Ausnahme je Host), Webseiten-Destruktor (Hammer lässt
   Elemente fallen, MG, Esc, Neu laden repariert), Inventar (Kopieren → Gegenstand, Sammelkarte mit Enthüllung), Tab-Pinball, Lade-Minispiel.
   Eigener Server auf 8790: /white, /dark, /slow?ms= */
const { _electron } = require('playwright');
const http = require('http');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const WHITE = `<!doctype html><title>Weiße Seite</title><body style="margin:0;background:#fff;color:#111;font:18px sans-serif">
<div id="box" style="position:absolute;left:100px;top:150px;width:260px;height:120px;background:#3366ff;color:#fff">Kasten zum Zerstören</div>
<p id="txt" style="position:absolute;left:100px;top:400px">Ein Satz, der ins Inventar soll.</p><a href="#" style="position:absolute;left:100px;top:460px">Ein Link</a></body>`;
const DARK = `<!doctype html><title>Dunkle Seite</title><body style="margin:0;background:#101010;color:#eee">Schon dunkel</body>`;
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  r.setHeader('content-type', 'text/html; charset=utf-8');
  if (u.pathname === '/white') return r.end(WHITE);
  if (u.pathname === '/dark') return r.end(DARK);
  if (u.pathname === '/slow') return setTimeout(() => r.end('<title>Spät</title><h1>Endlich</h1>'), Number(u.searchParams.get('ms')) || 3000);
  r.statusCode = 404; r.end();
}).listen(8790);

(async () => {
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'] });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  await page.evaluate(() => localStorage.removeItem('dw_inv')); await page.reload(); await wait(3500);
  const go = async url => { await page.click('#omniInput'); await page.fill('#omniInput', url); await page.keyboard.press('Enter'); };
  const pal = async name => { await page.keyboard.press('Control+K'); await wait(450); await page.keyboard.type(name); await wait(400); await page.locator('.pal-item').filter({ hasText: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click(); await wait(600); };
  const W = (re, fn, arg) => app.evaluate(({ BrowserWindow }, [re, fn, arg, A]) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && new RegExp(re).test(c.webContents.getURL())); if (!v) return 'KEIN TAB'; return new Function('wc', 'arg', 'A', 'require', fn)(v.webContents, arg, A, process.mainModule.require); }, [re, fn, arg, APP]);
  const pixel = (re, x, y) => W(re, 'return wc.capturePage().then(i => { const b = i.toBitmap(), s = i.getSize(), sx = i.getSize().width / wc.getOwnerBrowserWindow ? 1 : 1; const k = (Math.round(arg[1]) * s.width + Math.round(arg[0])) * 4; return [b[k + 2], b[k + 1], b[k]]; })', [x, y]);
  const inIso = (re, world, js) => W(re, 'return wc.executeJavaScriptInIsolatedWorld(arg[0], [{ code: arg[1] }])', [world, js]);

  /* ---- Neon-Darkmode ---- */
  await go('http://127.0.0.1:8790/white'); await wait(2500);
  let px = await pixel('8790/white', 600, 600);
  ok(px[0] > 240 && px[1] > 240, 'Vorher weiß: ' + px);
  await pal('Neon-Darkmode für alle Seiten an'); await wait(1500);
  px = await pixel('8790/white', 600, 600);
  ok(px[0] < 60 && px[1] < 60 && px[2] < 60, 'Neon-Darkmode macht die weiße Seite dunkel: ' + px);
  const box = await pixel('8790/white', 230, 210);
  ok(box[2] > box[0], 'Farben bleiben erkennbar (Blau bleibt blau-ish): ' + box);
  await page.screenshot({ path: 'fun2-neon-ui.png' });
  await W('8790/white', "return wc.capturePage().then(i => require('fs').writeFileSync('fun2-neon.png', i.toPNG()))");
  await pal('Neon-Darkmode für 127.0.0.1 aus'); await wait(1200);
  px = await pixel('8790/white', 600, 600);
  ok(px[0] > 240, 'Ausnahme für diesen Host: wieder weiß');
  await pal('Neon-Darkmode für 127.0.0.1 wieder an'); await wait(1200);
  ok((await pixel('8790/white', 600, 600))[0] < 60, 'Ausnahme zurückgenommen: wieder dunkel');
  await go('http://127.0.0.1:8790/dark'); await wait(2200);
  ok(await W('8790/dark', "return require(A + '/main/neondark.js').active(wc)") === false, 'Dunkle Seite bleibt unangetastet');
  await pal('Neon-Darkmode für alle Seiten aus'); await wait(500);

  /* ---- Inventar ---- */
  await go('http://127.0.0.1:8790/white'); await wait(2200);
  await W('8790/white', "return wc.executeJavaScript(\"getSelection().selectAllChildren(document.getElementById('txt'))\").then(() => wc.copy())"); await wait(700);
  ok(await page.textContent('#invBadge') === '1', 'Kopierter Satz liegt im Inventar');
  await W('8790/white', "return wc.executeJavaScript(\"getSelection().selectAllChildren(document.getElementById('txt'))\").then(() => wc.copy())"); await wait(500);
  ok(await page.textContent('#invBadge') === '1', 'Gleicher Text stapelt sich statt doppelt');
  await page.click('#btnInv'); await wait(900);
  const slots = await page.evaluate(() => ({ full: document.querySelectorAll('#invGrid .iv-s:not(.empty)').length, all: document.querySelectorAll('#invGrid .iv-s').length, n: (document.querySelector('#invGrid .iv-s em') || {}).textContent }));
  ok(slots.full === 1 && slots.all === 48 && slots.n === '×2', `Raster 48 Plätze, 1 belegt ${slots.n}`);
  await page.screenshot({ path: 'fun2-inv.png' });
  await page.keyboard.press('Escape'); await wait(500);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).webContents.send('evt', { type: 'inv', text: 'Dream. Design. Develop. Dominate.', title: 'Dulidan Studios', url: 'https://dulidan-studios.com/', card: true }));
  await wait(900);
  ok(await page.isVisible('#cardReveal .qc'), 'Sammelkarte wird enthüllt: ' + (await page.textContent('#cardReveal')).slice(0, 70));
  await page.screenshot({ path: 'fun2-card.png' });
  await wait(2500);
  ok(!(await page.isVisible('#cardReveal')), 'Enthüllung geht von selbst weg');
  await page.click('#btnInv'); await wait(700); await page.click('#invCardsTab'); await wait(400);
  ok(await page.locator('#invCards .qc').count() >= 1, 'Karte in der Sammlung');
  await page.keyboard.press('Escape'); await wait(500);

  /* ---- Destruktor ---- */
  await page.keyboard.press('Control+Shift+X'); await wait(900);
  const send = (type, x, y) => W('8790/white', 'wc.sendInputEvent({ type: arg[0], x: arg[1], y: arg[2], button: "left", clickCount: 1 }); return true', [type, x, y]);
  for (let i = 0; i < 2; i++) { await send('mouseMove', 230 + i, 210); await wait(80); await send('mouseDown', 230 + i, 210); await wait(60); await send('mouseUp', 230 + i, 210); await wait(450); }
  await wait(600);
  let d = JSON.parse(await inIso('8790/white', 1345, 'JSON.stringify(window.__dwD.state())'));
  ok(d.on && d.shots === 2 && d.fallen >= 1, 'Hammer: zwei Schläge, Kasten fällt: ' + JSON.stringify(d));
  ok(await W('8790/white', "return wc.executeJavaScript(\"!!document.querySelector('[data-dw-fallen]')\")"), 'Echtes Element markiert als gefallen');
  await W('8790/white', 'wc.sendInputEvent({ type: "keyDown", keyCode: "3" }); wc.sendInputEvent({ type: "char", keyCode: "3" }); wc.sendInputEvent({ type: "keyUp", keyCode: "3" }); return true'); await wait(200);
  await send('mouseMove', 600, 500); await wait(80); await send('mouseDown', 600, 500); for (let i = 0; i < 8; i++) { await wait(100); await W('8790/white', 'wc.sendInputEvent({ type: "mouseMove", x: arg, y: 500, modifiers: ["leftButtonDown"] }); return true', 600 + i * 3); } await send('mouseUp', 600, 500); await wait(300);
  d = JSON.parse(await inIso('8790/white', 1345, 'JSON.stringify(window.__dwD.state())'));
  ok(d.weapon === 'mg' && d.shots >= 6, 'MG feuert Dauerfeuer: ' + d.shots + ' Schüsse');
  await W('8790/white', "return wc.capturePage().then(i => require('fs').writeFileSync('fun2-destroy.png', i.toPNG()))");
  await W('8790/white', 'wc.sendInputEvent({ type: "keyDown", keyCode: "Escape" }); wc.sendInputEvent({ type: "keyUp", keyCode: "Escape" }); return true'); await wait(300);
  d = JSON.parse(await inIso('8790/white', 1345, 'JSON.stringify(window.__dwD.state())'));
  ok(!d.on, 'Esc beendet den Destruktor');
  await W('8790/white', 'wc.reload(); return true'); await wait(2000);
  ok(await W('8790/white', "return wc.executeJavaScript(\"!document.querySelector('[data-dw-fallen]') && !document.querySelector('dulidan-destroy')\")"), 'Neu laden repariert die Seite');

  /* ---- Tab-Pinball ---- */
  await pal('Tab-Pinball'); await wait(1200);
  ok(await page.isVisible('#pinball'), 'Pinball offen');
  await page.keyboard.down('Space'); await wait(900); await page.keyboard.up('Space'); await wait(500);
  let pb = await page.evaluate(() => ({ ...document.getElementById('pinball').dataset }));
  ok(pb.lane === '0' && +pb.by < 700, 'Kugel abgeschossen (y ' + pb.by + ')');
  for (let i = 0; i < 6; i++) { await page.keyboard.down('ArrowLeft'); await page.keyboard.down('ArrowRight'); await wait(150); await page.keyboard.up('ArrowLeft'); await page.keyboard.up('ArrowRight'); await wait(500); }
  pb = await page.evaluate(() => ({ ...document.getElementById('pinball').dataset }));
  await page.screenshot({ path: 'fun2-pinball.png' });
  ok(+pb.score >= 0 && +pb.balls >= 1, `Spiel läuft: Punkte ${pb.score}, Kugeln ${pb.balls}, Treffer ${pb.hits}`);
  await page.keyboard.press('Escape'); await wait(500);
  ok(!(await page.isVisible('#pinball')), 'Esc beendet Pinball');

  /* ---- Lade-Minispiel ---- */
  await page.keyboard.press('Control+t'); await wait(1200);
  await page.click('#bigInput'); await page.fill('#bigInput', 'http://127.0.0.1:8790/slow?ms=7000'); await page.keyboard.press('Enter');
  await wait(2600);
  ok(await page.isVisible('#miniGame'), 'Mini-Spiel erscheint beim langen Laden: ' + await page.getAttribute('#miniGame', 'data-kind'));
  await page.screenshot({ path: 'fun2-mini.png' });
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Space'); await wait(400); }
  await wait(2800);
  ok(await page.isVisible('#miniGame'), 'Wer spielt, wartet weiter auf die Seite (nach ~5,8 s noch da)');
  await wait(3500);
  ok(!(await page.isVisible('#miniGame')), 'Seite da → Mini-Spiel weg');

  ok(!errs.length, 'Keine Fehler in der Oberfläche ' + errs.join(' | '));
  await app.close(); srv.close();
  console.log(fails ? `${fails} FEHLER` : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
