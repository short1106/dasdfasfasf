/* Zeitreise: Seite besuchen (Preis 129,99 €) → Seite ändert sich (89,99 €, neue Zeile, Zeile weg) → Zeitstrahl öffnen →
   eigener Stand zeigt altes Foto, Preis damals → jetzt, Änderungen, Lesestelle; Internet-Archive-Nachbau liefert Stände →
   Archiv-Stand im Tab öffnen. Braucht 8765 (Testseiten). Archiv-Nachbau startet der Test selbst auf 8794. */
const { _electron } = require('playwright');
const http = require('http'), path = require('path'), fs = require('fs');
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'timetravel');
const PAGE = path.join(__dirname, '..', 'fixtures', 'site', 'zeit.html');
const wait = ms => new Promise(r => setTimeout(r, ms));
const html = (price, extra) => `<!doctype html><meta charset="utf-8"><title>Neon-Kopfhörer X</title>
<style>body{font:18px sans-serif;margin:40px;background:#fff}h1{font-size:40px}.p{font-size:34px;color:#c00}p{margin:0 0 900px}</style>
<h1>Neon-Kopfhörer X</h1><div class="p">${price}</div><ul><li>Bluetooth 5.3</li><li>40 h Akku</li>${extra}</ul><p>Lange Beschreibung …</p><p>Ende</p>`;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  /* Wayback-Nachbau: CDX-Liste + Archiv-Seite */
  const wb = http.createServer((req, res) => {
    if (req.url.startsWith('/cdx/search/cdx')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify([['timestamp', 'statuscode'], ['20190312101500', '200'], ['20221124080000', '200'], ['20241129090000', '200']])); }
    if (req.url.startsWith('/web/')) { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end('<title>Archiv 2022</title><h1>ARCHIV-STAND ' + req.url.split('/')[2] + '</h1>'); }
    res.statusCode = 404; res.end();
  }).listen(8794);
  fs.writeFileSync(PAGE, html('129,99 €', '<li>Farbe: Schwarz</li>'));
  const ud = path.join(require('os').homedir(), '.config', 'dulidan-web');
  try { fs.rmSync(path.join(ud, 'timetravel'), { recursive: true, force: true }); } catch {}
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'], env: { ...process.env, DW_WAYBACK_BASE: 'http://127.0.0.1:8794', DW_TT_DELAY: '700' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true).catch(e => 'ERR ' + e.message) : 'NO VIEW'; }, code);
  const R = new Proxy({}, { set(o, k, v) { console.log(String(k).padEnd(13), v); return true; } });
  await page.keyboard.press('Control+T'); await wait(700);
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/zeit.html'); await page.keyboard.press('Enter'); await wait(3000);
  await js('scrollTo(0, 700); 1'); await wait(300);
  await js('location.reload(); 1'); await wait(2500);   /* zweiter Besuch, gleicher Text → Lesestelle */
  await js('scrollTo(0, 700); 1');
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/welcome.html'); await page.keyboard.press('Enter'); await wait(2500);
  const idx = JSON.parse(fs.readFileSync(path.join(ud, 'timetravel', 'index.json'), 'utf8'));
  R.gespeichert = Object.values(idx).map(e => e.url.replace('http://127.0.0.1:8765/', '') + ':' + e.snaps.length + (e.snaps[0].price ? ' Preis ' + e.snaps[0].price : '')).join(' · ');
  await wait(4500);
  /* Seite ändert sich */
  fs.writeFileSync(PAGE, html('89,99 €', '<li>NEU: Geräuschunterdrückung</li>'));
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/zeit.html'); await page.keyboard.press('Enter'); await wait(3000);
  await page.keyboard.press('Control+Shift+H'); await wait(3500);
  R.offen = await page.evaluate(() => !!document.querySelector('.tt') + ' · ' + document.querySelector('.tt-count').textContent + ' · Punkte ' + document.querySelectorAll('.tt-dot').length);
  await page.screenshot({ path: path.join(OUT, '1-jetzt.png') });
  await page.keyboard.press('ArrowLeft'); await wait(1400);
  R.eigener = await page.evaluate(() => [document.querySelector('.tt').dataset.kind, document.querySelector('.tt-label b').textContent, document.querySelector('.tt-price') && document.querySelector('.tt-price').innerText.replace(/\n/g, ' '), [...document.querySelectorAll('.tt-diff.gone li')].map(l => l.textContent).join('|'), [...document.querySelectorAll('.tt-diff.added li')].map(l => l.textContent).join('|'), document.querySelector('.tt-read') ? document.querySelector('.tt-read').textContent : 'keine Lesestelle'].join(' ¦ '));
  R.foto = await page.evaluate(() => document.querySelector('.tt-img').src.slice(0, 23));
  await page.screenshot({ path: path.join(OUT, '2-damals.png') });
  await page.keyboard.press('Home'); await wait(900);
  R.archiv = await page.evaluate(() => [document.querySelector('.tt').dataset.kind, document.querySelector('.tt-label b').textContent, document.querySelector('.tt-card b').textContent].join(' · '));
  await page.screenshot({ path: path.join(OUT, '3-archiv.png') });
  await page.keyboard.press('ArrowRight'); await wait(400);
  await page.keyboard.press('Enter'); await wait(2500);
  R.archivTab = (await js('document.title + " · " + location.href')) + ' · Overlay zu: ' + (await page.evaluate(() => !document.querySelector('.tt')));
  /* Aus dem Archiv wieder Zeitreise → echte Seite */
  await page.keyboard.press('Control+Shift+H'); await wait(3000);
  R.vomArchiv = await page.evaluate(() => document.querySelector('.tt-host').textContent + ' · ' + document.querySelector('.tt-count').textContent);
  await page.keyboard.press('Escape'); await wait(600);
  /* Lesestelle */
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/zeit.html'); await page.keyboard.press('Enter'); await wait(2500);
  await page.keyboard.press('Control+Shift+H'); await wait(3000);
  /* zurück bis zum Stand mit Lesestelle (neuere Besuche haben keine) */
  for (let k = 0; k < 6 && !(await page.evaluate(() => !!document.querySelector('.tt-read'))); k++) { await page.keyboard.press('ArrowLeft'); await wait(1000); }
  await page.evaluate(() => document.querySelector('.tt-read') && document.querySelector('.tt-read').click()); await wait(1500);
  R.lesestelle = await js('Math.round(scrollY)');
  fs.writeFileSync(PAGE, html('129,99 €', '<li>Farbe: Schwarz</li>'));
  console.log('Fehler UI:', errs.join(' | ') || 'keine');
  await app.close(); wb.close();
})();
