/* Kleine Extras (Electron): QR-Code-Beamer, Klick-Combo, Lade-Fakten (Adressleiste + Downloads), Retro-Arcade per Konami-Code,
   Tastatur-Klavier & Beatmaker, Design-Pipette (Rechtsklick-Eintrag + Text-Datei), Such-Kanonen auf der Ergebnisseite.
   Eigener Server auf 8791: /slow (3 s Verzögerung), /dl (Download, der 5 s tröpfelt), /design (Seite mit festem Design) */
const { _electron } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const DESIGN = `<!doctype html><title>Designtest</title><style>:root{--brand:#12ab34;--rad:14px}body{margin:0;background:#101820;color:#f2f2f2;font:16px/1.5 Georgia,serif}
header{height:64px;background:#203040;display:flex;align-items:center;padding:0 24px}main{max-width:900px;margin:0 auto;padding:32px}
h1{font-size:44px;font-weight:800}button{background:#12ab34;color:#fff;border:0;border-radius:14px;padding:12px 22px;font-size:15px;box-shadow:0 4px 18px rgba(18,171,52,.5)}
.card{background:#1c2a38;border-radius:14px;padding:20px;margin:16px 0}</style>
<header>Kopf</header><main><h1>Überschrift</h1><div class="card">Karte mit Text darin</div><button>Los geht's</button><p>Absatz <a href="#">Link</a></p></main>`;
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/slow')) return setTimeout(() => { r.setHeader('content-type', 'text/html'); r.end('<title>Langsam</title><h1>Endlich da</h1>'); }, 3000);
  if (q.url.startsWith('/dl')) {
    r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="dw-test.bin"', 'content-length': 50000 });
    let n = 0; const t = setInterval(() => { r.write(Buffer.alloc(5000)); if (++n === 10) { clearInterval(t); r.end(); } }, 500); return;
  }
  if (q.url.startsWith('/design')) { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(DESIGN); }
  r.statusCode = 404; r.end();
}).listen(8791);

(async () => {
  const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dwdesign-'));
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'], env: { ...process.env, DW_DESIGN_DIR: DIR } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const go = async url => { await page.click('#omniInput'); await page.fill('#omniInput', url); await page.keyboard.press('Enter'); };
  const tabWc = (re, js) => app.evaluate(({ BrowserWindow }, [re, js]) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && new RegExp(re).test(c.webContents.getURL())); return v ? v.webContents.executeJavaScript(js, true) : null; }, [re, js]);

  /* Retro-Arcade per Konami-Code auf der Startseite */
  await page.waitForSelector('#bigInput', { state: 'visible' }); await page.click('#bigInput'); await wait(1500);
  const crt0 = await page.evaluate(() => document.documentElement.classList.contains('crt'));
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) { await page.keyboard.press(k); await wait(40); }
  await wait(500);
  ok(await page.evaluate(() => document.documentElement.classList.contains('crt')) !== crt0, 'Konami-Code schaltet Retro-Arcade um (vorher ' + (crt0 ? 'an' : 'aus') + ')');
  await page.screenshot({ path: 'fun-crt.png' });
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) { await page.keyboard.press(k); await wait(40); }
  await wait(300);
  ok(await page.inputValue('#bigInput') === '', 'Suchfeld bleibt leer');
  ok(await page.evaluate(() => document.documentElement.classList.contains('crt')) === crt0, 'nochmal = wieder zurück');

  /* Lade-Fakten in der Adressleiste */
  await go('http://127.0.0.1:8791/slow'); await wait(2000);
  const f = await page.evaluate(() => { const e = document.getElementById('omniFact'); return { on: e.classList.contains('on'), t: e.textContent }; });
  ok(f.on && /WUSSTEST DU/.test(f.t), 'Fakt beim Laden: ' + f.t.slice(0, 90));
  await page.screenshot({ path: 'fun-fact.png' });
  await wait(2200);
  ok(!(await page.evaluate(() => document.getElementById('omniFact').classList.contains('on'))), 'Fakt weg, wenn die Seite da ist');

  /* QR-Code-Beamer */
  ok(await page.waitForSelector('#btnQR', { state: 'visible', timeout: 3000 }).then(() => true, () => false), 'QR-Knopf in der Adressleiste');
  await page.click('#btnQR'); await wait(1100);
  const qr = await page.evaluate(() => { const b = document.getElementById('qrBox'), c = document.getElementById('qrCanvas'); const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < g.length; i += 16) if (g[i] < 60 && g[i + 3] > 200) dark++; return { vis: !b.hidden, size: +b.dataset.size, dark, t: b.textContent }; });
  ok(qr.vis && qr.size >= 21 && qr.dark > 200 && /127\.0\.0\.1:8791\/slow/.test(qr.t), `QR-Code gezeichnet (${qr.size}×${qr.size} Module, ${qr.dark} dunkle Proben)`);
  await page.screenshot({ path: 'fun-qr.png' });
  await page.keyboard.press('Escape'); await wait(400);
  ok(!(await page.isVisible('#qrBox')), 'Esc schließt den QR-Code');

  /* Klick-Combo: schnelle Tab-Wechsel */
  await page.keyboard.press('Control+t'); await wait(700);
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Control+Tab'); await wait(180); }
  const cb = await page.evaluate(() => { const e = document.getElementById('combo'); return { on: e.classList.contains('on'), n: +e.dataset.n, t: e.textContent }; });
  ok(cb.on && cb.n >= 5, 'Combo: ' + cb.t);
  await page.screenshot({ path: 'fun-combo.png' });
  await wait(2200);
  ok(!(await page.evaluate(() => document.getElementById('combo').classList.contains('on'))), 'Combo verfällt nach Pause');

  /* Download mit Fakt */
  await go('http://127.0.0.1:8791/dl');
  ok(await page.waitForSelector('.comet', { state: 'attached', timeout: 4000 }).then(() => true, () => false), 'Download-Komet fliegt');
  await wait(300); await page.screenshot({ path: 'fun-comet.png' });
  await wait(1000);
  await page.keyboard.press('Control+j'); await wait(900);
  const dl = await page.evaluate(() => { const e = document.querySelector('#dlList .dl-fact'); return e ? e.textContent : ''; });
  ok(/WUSSTEST DU/.test(dl), 'Fakt im laufenden Download: ' + dl.slice(0, 80));
  await page.screenshot({ path: 'fun-dl.png' });
  await page.keyboard.press('Escape');
  ok(await page.waitForFunction(() => document.getElementById('btnDl').classList.contains('done-flash'), null, { timeout: 8000 }).then(() => true, () => false), 'Download fertig: Knopf glüht auf');
  await wait(1000);

  /* Tastatur-Klavier & Beatmaker */
  await page.keyboard.press('Control+Shift+K'); await wait(900);
  ok(await page.waitForSelector('#piano', { state: 'visible', timeout: 3000 }).then(() => true, () => false), 'Klavier offen');
  await page.keyboard.down('KeyA'); await wait(120); await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyD'); await wait(120); await page.keyboard.up('KeyD');
  let pn = await page.evaluate(() => ({ ...document.getElementById('piano').dataset }));
  ok(+pn.played === 2 && /:E$/.test(pn.last), 'Zwei Töne gespielt: ' + pn.last);
  await page.click('.pn-inst button[data-v="dombra"]'); await page.keyboard.press('KeyG');
  pn = await page.evaluate(() => ({ ...document.getElementById('piano').dataset }));
  ok(pn.last === 'dombra:G', 'Dombra: ' + pn.last);
  await page.click('.pn-ctl .btn.ghost:has-text("Vorlage")'); await wait(200);
  await page.keyboard.press('Space'); await wait(1500);
  pn = await page.evaluate(() => ({ ...document.getElementById('piano').dataset, now: document.querySelectorAll('.pn-step.now').length }));
  ok(+pn.drums >= 6 && pn.now >= 1, 'Beat läuft: ' + pn.drums + ' Drum-Schläge');
  await page.screenshot({ path: 'fun-piano.png' });
  await page.keyboard.press('Space'); await page.keyboard.press('Digit1'); await wait(100);
  await page.keyboard.press('Escape'); await wait(500);
  ok(!(await page.isVisible('#piano')), 'Esc schließt das Klavier');

  /* Design-Pipette */
  await go('http://127.0.0.1:8791/design'); await wait(2500);
  const menu = await app.evaluate(({}, A) => { const { pageMenu } = process.mainModule.require(A + '/main/contextmenu.js'); const m = pageMenu({ navigationHistory: { canGoBack: () => false, canGoForward: () => false } }, { dictionarySuggestions: [], selectionText: '', editFlags: {} }, { design: () => {} }); return m.items.map(i => i.label); }, APP);
  ok(menu.includes('Design dieser Seite exportieren (für Claude Code)'), 'Rechtsklick-Eintrag da');
  const file = await app.evaluate(({ BrowserWindow }, A) => { const { exportDesign } = process.mainModule.require(A + '/main/designexport.js'); const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && /8791\/design/.test(c.webContents.getURL())); return exportDesign(v.webContents, () => {}); }, APP);
  const txt = file ? fs.readFileSync(file, 'utf8') : '';
  ok(/#101820/.test(txt) && /#12ab34/.test(txt) && /Georgia/.test(txt) && /--brand: #12ab34/.test(txt) && /44px/.test(txt) && /14px/.test(txt) && /Auftrag an Claude Code/.test(txt), 'Design-Datei mit Farben, Schrift, Variablen, Radius: ' + (file ? path.basename(file) : '-'));
  fs.copyFileSync(file, 'fun-design.txt');
  await wait(300);

  /* Such-Kanonen */
  await go('dulidan://app/shared/search/index.html?q=Kasachstan'); await wait(2500);
  ok(await tabWc('search/index', "document.querySelectorAll('#cannons button').length") === 4, 'Vier Such-Kanonen');
  await tabWc('search/index', "document.querySelector('#cannons button[data-c=wiki]').click()"); await wait(1000);
  const nav = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.filter(c => c.webContents).map(c => c.webContents.getURL()));
  ok(nav.some(u => /wikipedia\.org\/w\/index\.php\?search=Kasachstan/.test(decodeURIComponent(u))), 'Wikipedia-Kanone feuert: ' + nav.find(u => /wikipedia/.test(u)));

  ok(!errs.length, 'Keine Fehler in der Oberfläche ' + errs.join(' | '));
  await app.close(); srv.close();
  console.log(fails ? `${fails} FEHLER` : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
