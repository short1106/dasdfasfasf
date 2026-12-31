/* Soundpacks + Dulidan-Haustier (Electron):
   Soundpack in den Einstellungen wählen → Tippen in der Adressleiste klingt, Tippen in einer Webseite klingt (nur Art, keine Taste), aus = still;
   Haustier an → eigenes durchsichtiges Fenster unten am Rand, Art/Name ändern, tanzt bei Musik, schläft beim Laden, Pausen-Erinnerung, Fenster folgt beim Verschieben */
const { _electron } = require('playwright');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
(async () => {
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'], env: { ...process.env, DW_PET_IDLE_EVERY: '1500', DW_DEBUG: '1' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  /* Sauberer Ausgangszustand (frühere Läufe könnten Design/Animation verstellt haben) */
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('dw_settings') || '{}'); Object.assign(s, { theme: 'dulidan', anim: 'episch', pet: false, soundpack: 'aus' }); localStorage.setItem('dw_settings', JSON.stringify(s)); });
  await page.reload(); await wait(3000); await page.keyboard.press('Escape'); await wait(800);
  const ks = () => page.evaluate(() => [+document.documentElement.dataset.ks || 0, document.documentElement.dataset.ksLast || '']);
  const settings = async () => { await page.keyboard.press('Control+,'); await wait(900); };
  const close = async () => { await page.keyboard.press('Escape'); await wait(700); };

  /* ===== Soundpacks ===== */
  ok((await ks())[0] === 0, 'Standard: Soundpack aus, kein Klang');
  await settings();
  await page.click('#segPack button[data-v=mechanisch]'); await wait(1200);
  ok((await ks())[0] >= 6, 'Vorschau beim Wählen spielt');
  await close();
  let [n0] = await ks();
  await page.keyboard.press('Control+L'); await page.keyboard.type('abc def', { delay: 60 }); await wait(300);
  let [n1, last] = await ks();
  ok(n1 - n0 >= 6 && last.startsWith('mechanisch:'), `Adressleiste klingt (${n1 - n0} Töne, ${last})`);
  await page.keyboard.press('Control+A'); await page.keyboard.type('127.0.0.1:8765/login.html'); await page.keyboard.press('Enter'); await wait(3500);
  const tab = (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.length));
  ok(tab >= 1, 'Webseite offen');
  /* In der Seite tippen: Tasten kommen über die Webseite, Main meldet nur die Art */
  [n0] = await ks();
  await app.evaluate(({ BrowserWindow }) => {
    const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && c.getVisible && c.getVisible());
    v.webContents.focus();
    return (async () => { for (const k of ['h', 'a', 'l', 'l', 'o', 'Return']) { v.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); v.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); await new Promise(r => setTimeout(r, 70)); } })();
  });
  await wait(800);
  [n1, last] = await ks();
  ok(n1 - n0 >= 5, `Tippen in der Webseite klingt (${n1 - n0} Töne, zuletzt ${last})`);
  await settings();
  await page.click('#segPack button[data-v=kasachstan]'); await wait(900);
  ok((await ks())[1].startsWith('kasachstan:'), 'Dombra-Pack');
  await page.click('#segPack button[data-v=auto]'); await wait(900);
  ok((await ks())[1].startsWith('raumschiff:'), '„Wie Design“ beim Dulidan-Design = Raumschiff');
  await page.click('#segPack button[data-v=aus]'); await wait(300);
  await close();
  [n0] = await ks();
  await page.keyboard.press('Control+L'); await page.keyboard.type('xyz', { delay: 60 }); await page.keyboard.press('Escape'); await wait(300);
  ok((await ks())[0] === n0, 'Aus = still');

  /* ===== Haustier ===== */
  const petWin = () => app.windows().find(w => w.url().includes('/ui/pet/'));
  ok(!petWin(), 'Haustier standardmäßig aus');
  await settings();
  await page.click('.toggle[aria-label=pet]'); await wait(2500);
  let pw = petWin();
  ok(!!pw, 'Haustier-Fenster da');
  const geo = await app.evaluate(({ BrowserWindow }) => {
    const all = BrowserWindow.getAllWindows(), main = all.find(w => !w.getParentWindow()), p = all.find(w => w.getParentWindow());
    return { main: main.getContentBounds(), pet: p.getBounds(), vis: p.isVisible(), focusable: p.isFocusable() };
  });
  ok(geo.vis && geo.pet.y + geo.pet.height === geo.main.y + geo.main.height && geo.pet.x >= geo.main.x, 'steht unten am Fensterrand ' + JSON.stringify(geo.pet));
  ok(!geo.focusable, 'klaut keinen Fokus');
  await page.click('#segPet button[data-v=drache]'); await wait(300);
  await page.fill('#petName', 'Bruno'); await page.press('#petName', 'Tab'); await wait(800);
  ok((await pw.evaluate(() => [__pet.cfg().kind, __pet.cfg().name].join(','))) === 'drache,Bruno', 'Art Drache + Name Bruno kommen an');
  await page.screenshot({ path: 'pet-settings.png' });
  await close();
  /* Musik → tanzen */
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/music.html'); await page.keyboard.press('Enter'); await wait(2500);
  await app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && c.webContents.getURL().includes('music.html')); return v.webContents.executeJavaScript("document.getElementById('a').play()", true); }); await wait(5000);
  const st1 = await pw.evaluate(() => [__pet.state(), __pet.kicks()]);
  ok(st1[0] === 'dance' && st1[1] > 2, 'tanzt zur Musik (' + st1.join(', ') + ' Kicks)');
  await pw.screenshot({ path: 'pet-dance.png' });
  /* Klick = Spruch */
  const box = await pw.evaluate(() => { const r = document.getElementById('spr').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.7 }; });
  await pw.mouse.move(box.x, box.y); await wait(200); await pw.mouse.click(box.x, box.y); await wait(500);
  ok(!(await pw.evaluate(() => document.getElementById('bubble').hidden)), 'Klick → Sprechblase: ' + await pw.evaluate(() => document.body.dataset.say));
  /* Pausen-Erinnerung: Zeit am Stück künstlich auf 51 Minuten */
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/welcome.html'); await page.keyboard.press('Enter'); await wait(3000);
  await pw.evaluate(() => __pet.setSession(Date.now() - 51 * 60000)); await wait(2500);
  const say = await pw.evaluate(() => document.body.dataset.say || '');
  ok(/51 Minuten/.test(say) && await pw.locator('#bubbleA button').count() === 2, 'Pausen-Erinnerung: ' + say);
  await pw.screenshot({ path: 'pet-break.png' });
  await pw.click('#bubbleA button:first-child'); await wait(1500);
  ok(/Ferne/.test(await pw.evaluate(() => document.body.dataset.say)) && await pw.evaluate(() => __pet.state()) === 'sleep', '20-s-Pause läuft, Haustier schläft');
  /* Fenster verschieben → Haustier folgt */
  await app.evaluate(({ BrowserWindow }) => { const m = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()); m.unmaximize(); m.setBounds({ x: 40, y: 30, width: 1100, height: 720 }); });
  await wait(800);
  const g2 = await app.evaluate(({ BrowserWindow }) => { const all = BrowserWindow.getAllWindows(); return { main: all.find(w => !w.getParentWindow()).getContentBounds(), pet: all.find(w => w.getParentWindow()).getBounds() }; });
  ok(g2.pet.y + g2.pet.height === g2.main.y + g2.main.height && g2.pet.x >= g2.main.x && g2.pet.x + g2.pet.width <= g2.main.x + g2.main.width, 'folgt dem Fenster');
  /* Aus */
  await settings(); await page.click('.toggle[aria-label=pet]'); await wait(800); await close();
  ok(!(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getParentWindow())?.isVisible())), 'aus = Fenster weg');
  ok(!errs.length, 'Fehler UI: ' + (errs.join(' | ') || 'keine'));
  /* Einstellung zurück, damit andere Tests sauber starten */
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('dw_settings') || '{}'); Object.assign(s, { pet: false, petKind: 'blob', petName: 'Duli', soundpack: 'aus' }); localStorage.setItem('dw_settings', JSON.stringify(s)); });
  await app.close();
  console.log(fails ? `\n${fails} FEHLER` : '\nALLES OK');
  process.exit(fails ? 1 : 0);
})();
