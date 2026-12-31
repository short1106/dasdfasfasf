/* Wikipedia-Wettrennen (Electron, eigener Wikipedia-Nachbau auf 8792):
   Start allein → Countdown → Renn-Tab auf dem Zufallsartikel → zwei Link-Klicks (zweiter über eine Weiterleitung) → Ziel erkannt, Pfad, Ergebnis;
   Mitspieler aus dem Raum (Nachrichten wie aus room.js) erscheinen in der Leiste und im Ergebnis; eingetippte Adresse = geschummelt */
const { _electron } = require('playwright');
const http = require('http');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const PAGES = { Startseite_Zufall: ['Motorsport', 'Brot'], Motorsport: ['Formel1', 'Rallye'], Formel_1: ['Kasachstan'], Brot: ['Mehl'], Rallye: [], Kasachstan: [], Mehl: [] };
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/api/rest_v1/page/random/summary') { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ title: 'Startseite Zufall', description: 'Testartikel' })); }
  const m = /^\/wiki\/(.+)$/.exec(u.pathname);
  if (!m) { r.statusCode = 404; return r.end(); }
  let t = decodeURIComponent(m[1]);
  /* Weiterleitung wie bei Wikipedia: Seite kommt sofort, Adresse wird per replaceState auf den echten Titel gesetzt */
  let fix = '';
  if (t === 'Formel1') { t = 'Formel_1'; fix = "<script>history.replaceState(null,'','/wiki/Formel_1')</script>"; }
  const links = (PAGES[t] || []).map(l => `<p><a id="l-${l}" href="/wiki/${l}">${l.replace(/_/g, ' ')}</a></p>`).join('');
  r.setHeader('content-type', 'text/html; charset=utf-8');
  r.end(`<!doctype html><title>${t.replace(/_/g, ' ')} – Wikipedia</title><body style="font:20px sans-serif;background:#fff"><h1>${t.replace(/_/g, ' ')}</h1>${links}${fix}</body>`);
}).listen(8792);

(async () => {
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'], env: { ...process.env, DW_WIKI_BASE: 'http://127.0.0.1:8792' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const tabJs = js => app.evaluate(({ BrowserWindow }, js) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && /8792/.test(c.webContents.getURL())); return v ? v.webContents.executeJavaScript(js, true) : null; }, js);
  const raceMod = (fn, arg) => app.evaluate(({}, [fn, arg, A]) => { const r = process.mainModule.require(A + '/main/race.js'); return new Function('r', 'a', fn)(r, arg); }, [fn, arg, APP]);

  /* Palette → Wettrennen */
  await page.keyboard.press('Control+K'); await wait(500); await page.keyboard.type('Wettrennen'); await wait(400);
  await page.click('.pal-item:has-text("Wikipedia-Wettrennen")'); await wait(1200);
  ok(await page.isVisible('#race #raceStart'), 'Panel offen: ' + await page.textContent('#raceStart'));
  await page.click('#raceTargets button:has-text("Formel 1")');
  await page.click('#raceStart'); await wait(1200);
  ok(await page.isVisible('#raceCount') && /Startseite Zufall/.test(await page.textContent('#raceCount')), 'Countdown: ' + (await page.textContent('#raceCount')).slice(0, 60));
  await page.screenshot({ path: 'race-count.png' });
  await wait(4500);
  ok(await page.evaluate(() => document.body.classList.contains('racing')), 'Renn-Leiste da: ' + (await page.textContent('#raceBar')).replace(/\s+/g, ' ').slice(0, 90));
  ok(/Startseite Zufall/.test(await tabJs('document.title') || ''), 'Renn-Tab auf dem Startartikel');
  /* Mitspieler aus dem Raum */
  const id = await raceMod("return r.api('state').then(s => s.id)");
  await raceMod("r.onGame({ f: 'max', n: 'Max', c: '#7af3ff' }, { t: 'step', id: a, clicks: 1, title: 'Brot' })", id); await wait(400);
  ok(/Max · Brot \(1\)/.test(await page.textContent('#raceBar')), 'Mitspieler Max in der Leiste');
  await tabJs("document.getElementById('l-Motorsport').click()"); await wait(1500);
  ok(/1 KLICKS/.test(await page.textContent('#raceClicks')), 'Klick 1 gezählt');
  await page.screenshot({ path: 'race-bar.png' });
  await tabJs("document.getElementById('l-Formel1').click()"); await wait(2500);
  const s = await raceMod("return r.api('state')");
  ok(s.me && s.me.done && s.me.clicks === 2 && !s.me.cheat && s.me.path.join(' > ') === 'Startseite Zufall > Motorsport > Formel 1', 'Ziel über Weiterleitung erkannt: ' + (s.me && s.me.path.join(' > ')) + ' · ' + (s.me && s.me.ms) + ' ms');
  ok(await page.isVisible('#raceRes'), 'Ergebnis im Vollbild');
  await raceMod("r.onGame({ f: 'max', n: 'Max', c: '#7af3ff' }, { t: 'done', id: a, ms: 99000, clicks: 4, path: ['Startseite Zufall', 'Brot', 'Mehl', 'Motorsport', 'Formel 1'] })", id); await wait(600);
  await page.click('#raceResClose'); await wait(300);
  await page.click('#raceBar .btn:has-text("Ergebnis")'); await wait(900);
  const res = (await page.textContent('#raceRes')).replace(/\s+/g, ' ');
  const nP = await page.locator('.rr-path').count(), nG = await page.locator('.rr-chain a.goal').count();
  ok(/gewinns?t/.test(res) && /Max/.test(res) && nP === 2 && nG === 2, `Ergebnis mit 2 Pfaden (${nP} Pfade, ${nG} Ziele): ` + res.slice(0, 120));
  await page.screenshot({ path: 'race-result.png' });
  await page.click('#raceResClose'); await wait(300);
  await page.click('#raceQuit'); await wait(600);
  ok(!(await page.evaluate(() => document.body.classList.contains('racing'))), 'Beenden: Leiste weg');
  /* Schummeln: Ziel eintippen */
  await page.keyboard.press('Control+K'); await wait(400); await page.keyboard.type('Wettrennen'); await wait(300); await page.click('.pal-item:has-text("Wikipedia-Wettrennen")'); await wait(900);
  await page.fill('#raceOwn', 'Kasachstan'); await page.click('#raceStart'); await wait(6500);
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8792/wiki/Kasachstan'); await page.keyboard.press('Enter'); await wait(2500);
  const s2 = await raceMod("return r.api('state')");
  ok(s2.me && s2.me.done && s2.me.cheat, 'Eingetippt = geschummelt (' + JSON.stringify(s2.me && { done: s2.me.done, cheat: s2.me.cheat, clicks: s2.me.clicks }) + ')');
  ok(/GESCHUMMELT/.test(await page.textContent('#raceRes')), 'Ergebnis zeigt „geschummelt“');
  await page.keyboard.press('Escape'); await wait(300);
  await raceMod("return r.api('quit')"); await wait(300);
  ok(!errs.length, 'Fehler UI: ' + (errs.join(' | ') || 'keine'));
  await app.close(); srv.close();
  console.log(fails ? `\n${fails} FEHLER` : '\nALLES OK');
  process.exit(fails ? 1 : 0);
})();
