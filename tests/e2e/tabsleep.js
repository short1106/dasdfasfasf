/* Tab-Schlaf: alte Hintergrund-Tabs schlafen ein (View weg, gedimmt), aktiver Tab und Tab mit Eingabe bleiben wach,
   Anklicken weckt und lädt die Seite neu. Braucht die Testseiten auf 8765. */
const { _electron } = require('playwright');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'] });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2000);
  const ok = []; const check = (k, v, good) => { ok.push(good); console.log((good ? 'OK  ' : 'FEHL') + ' ' + k.padEnd(14), v); };
  const open = async u => { await page.keyboard.press('Control+T'); await wait(700); await page.keyboard.press('Control+L'); await page.keyboard.type(u); await page.keyboard.press('Enter'); await wait(3000); };
  const views = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length);
  await open('127.0.0.1:8765/welcome.html');
  await open('127.0.0.1:8765/long.html');
  await open('127.0.0.1:8765/index.html');
  /* Im long-Tab ein Feld mit angefangenem Text anlegen: der Tab muss wach bleiben */
  await page.click('.tab:nth-child(3)'); await wait(2500);
  await app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v.webContents.executeJavaScript("const i=document.createElement('input');document.body.append(i);i.value='angefangen';1"); });
  await page.click('.tab:nth-child(4)'); await wait(2500);
  const before = await views();
  await page.evaluate(() => window.__dwSleep(31 * 60000)); await wait(800);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.tab')].map(t => (t.classList.contains('active') ? '*' : '') + (t.classList.contains('asleep') ? 'z' : '') + t.textContent.trim().slice(0, 12)));
  const after = await views();
  check('schlaf', tabs.join(' | ') + ` · Views ${before} → ${after}`, tabs.filter(t => t.includes('z')).length === 1 && after === before - 1);
  check('aktivWach', tabs.find(t => t.startsWith('*')), !tabs.find(t => t.startsWith('*')).includes('z'));
  check('eingabeWach', tabs[2], !tabs[2].startsWith('z'));
  /* Wecken */
  const zi = tabs.findIndex(t => t.includes('z'));
  await page.click(`.tab:nth-child(${zi + 1})`); await wait(3500);
  const url = await app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.getURL() : ''; });
  const cls = await page.evaluate(i => document.querySelectorAll('.tab')[i].className, zi);
  check('geweckt', url + ' · ' + cls, /welcome\.html/.test(url) && !/asleep/.test(cls) && (await views()) === before);
  check('fehler', errs.join(' | ') || 'keine', !errs.length);
  await app.close();
  console.log(ok.every(Boolean) ? 'ALLES OK' : 'FEHLER');
})().catch(e => { console.error(e); process.exit(1); });
