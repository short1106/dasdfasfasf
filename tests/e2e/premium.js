/* Dulidan Premium: ohne Abo zeigt Disko die Premium-Karte, Konto-Seite zeigt Premium (6 €), „Premium holen“ öffnet den
   Payment Link mit Konto-ID, nach Freischaltung im Nachbau (/__premium) ist es aktiv und die Karte kommt nicht mehr.
   Braucht 8765 (Testseiten) und tests/fixtures/supabase-mock.js (8795). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'premium');
const BASE = 'http://127.0.0.1:8795';
const wait = ms => new Promise(r => setTimeout(r, ms));
const EMAIL = 'prem' + Date.now() + '@dulidan.test', PW = 'Krone-2026!!';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  try { fs.rmSync(path.join(os.homedir(), '.config', 'dulidan-web', 'account.json'), { force: true }); } catch {}
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'],
    env: { ...process.env, DW_SUPA_BASE: BASE, DW_SYNC_EVERY: '2500', DW_PREMIUM_LINK: 'http://127.0.0.1:8765/welcome.html', DW_PREMIUM_PORTAL: 'http://127.0.0.1:8765/long.html', DW_MAP_BASE: 'http://127.0.0.1:8796', DW_PROXY_BASE: 'http://127.0.0.1:8799' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true).catch(e => 'ERR ' + e.message) : 'NO VIEW'; }, code);
  const url = () => app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.getURL() : ''; });
  const shot = async name => { await page.screenshot({ path: path.join(OUT, name + '.png') }); };
  const tabShot = async name => { const b = await app.evaluate(async ({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? (await v.webContents.capturePage()).toPNG().toString('base64') : null; }); if (b) fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(b, 'base64')); };
  const R = {}, ok = [];
  const check = (k, v, good) => { R[k] = v; ok.push([k, good]); console.log((good ? 'OK  ' : 'FEHL') + ' ' + k.padEnd(16), v); };

  /* 1) Ohne Konto: Disko auf einer Webseite → Premium-Karte */
  await page.keyboard.press('Control+T'); await wait(700);
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/welcome.html'); await page.keyboard.press('Enter'); await wait(3500);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true, bubbles: true })));
  await wait(1500);
  const box = await page.evaluate(() => { const b = document.getElementById('premBox'); return b.hidden ? 'zu' : b.dataset.kind + ' · ' + b.querySelector('.pm-t').textContent + ' · ' + b.querySelector('#pmBuy').textContent; });
  check('karteOhneAbo', box, /disco · Disko-Modus ist Premium · .*6 €/.test(box));
  await shot('1-karte');
  /* „Premium holen“ → Konto-Seite #premium (nicht angemeldet: Hinweis) */
  await page.click('#pmBuy'); await wait(3000);
  check('kontoSeite', (await url()).replace(/^.*\/shared\//, ''), /account\/index\.html#premium$/.test(await url()));
  const hin = await js('document.getElementById("premNeed").hidden ? "versteckt" : "sichtbar"'); check('hinweis', hin, hin === 'sichtbar');

  /* 2) Registrieren → Premium-Abschnitt, Preis, Kaufen-Knopf */
  await js(`document.querySelector('[data-mode=register]').click(); document.getElementById('fName').value='Kroni'; document.getElementById('fEmail').value='${EMAIL}'; document.getElementById('fPw').value='${PW}'; document.getElementById('fPw2').value='${PW}'; 1`);
  await js(`document.getElementById('authGo').click(); 1`); await wait(5000);
  const sec = await js('[document.getElementById("premium").hidden ? "versteckt" : "sichtbar", document.getElementById("premPrice").textContent, document.getElementById("premBuy").hidden ? "kein Knopf" : (document.getElementById("premBuy").disabled ? "aus" : "Knopf"), document.getElementById("premTxt").textContent].join(" · ")');
  check('abschnitt', sec, /^sichtbar · 6 € \/ Monat · Knopf/.test(sec));
  await tabShot('2-konto');
  await js('document.getElementById("premBuy").click(); 1'); await wait(3000);
  const buy = await url();
  check('paymentLink', buy.replace(/prefilled_email=[^&]+/, 'prefilled_email=…'), /welcome\.html\?client_reference_id=[0-9a-f-]{36}&prefilled_email=/.test(buy));
  /* Konto-ID im Link ist die echte des Nachbaus */
  const dump = await (await fetch(BASE + '/__dump')).json();
  const me = dump.users.find(u => u.email === EMAIL);
  check('kontoId', me && buy.includes(me.id) ? 'passt' : 'falsch', !!(me && buy.includes(me.id)));
  /* Direkt in die Tabelle schreiben geht nicht (nur Webhook) */

  /* 3) Noch kein Premium: Disko → Karte */
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true, bubbles: true })));
  await wait(1200);
  { const v = await page.evaluate(() => document.getElementById('premBox').hidden ? 'zu' : 'offen'); check('karteMitKonto', v, v === 'offen'); }
  await page.keyboard.press('Escape'); await wait(600);
  { const v = await page.evaluate(() => document.getElementById('premBox').hidden ? 'zu' : 'offen'); check('escZu', v, v === 'zu'); }

  /* 4) Stripe zahlt (Nachbau) → Status prüfen → aktiv */
  await fetch(BASE + '/__premium?email=' + encodeURIComponent(EMAIL) + '&days=31');
  await page.click('#btnAccount'); await wait(3000);
  await js('document.getElementById("premCheck").click(); 1'); await wait(3500);
  const act = await js('[document.getElementById("premium").classList.contains("on") ? "aktiv" : "nicht aktiv", document.getElementById("premPrice").textContent, document.getElementById("premTxt").textContent, document.getElementById("premPortal").hidden ? "ohne Portal" : "Portal"].join(" · ")');
  check('aktiv', act, /^aktiv · AKTIV · Aktiv · bezahlt bis .* · Portal$/.test(act));
  await tabShot('3-aktiv');
  await js('document.getElementById("premPortal").click(); 1'); await wait(4500);
  check('portal', (await url()).replace(/^.*\//, ''), /long\.html$/.test(await url()));
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/welcome.html'); await page.keyboard.press('Enter'); await wait(3000);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true, bubbles: true })));
  await wait(1500);
  { const v = await page.evaluate(() => document.getElementById('premBox').hidden ? 'zu' : 'offen'); check('keineKarte', v, v === 'zu'); }
  await page.evaluate(() => window.dulidan.disco.stop()); await wait(1500);

  /* 5) Abo abgelaufen → wieder gesperrt */
  await fetch(BASE + '/__premium?email=' + encodeURIComponent(EMAIL) + '&days=0');
  await page.keyboard.press('Escape'); await wait(800);
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/welcome.html'); await page.keyboard.press('Enter'); await wait(6000);   /* Sync alle 2,5 s */
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true, bubbles: true })));
  await wait(1500);
  console.log('  stand', JSON.stringify((await page.evaluate(() => window.dulidan.account.state())).premium), await page.evaluate(() => document.querySelector('.toast, #toast')?.textContent));
  { const v = await page.evaluate(() => document.getElementById('premBox').hidden ? 'zu' : 'offen'); check('abgelaufen', v, v === 'offen'); }

  /* 6) Welt-Labor in Maps ohne Premium: Sperrkarte statt Ebenen */
  await page.keyboard.press('Escape'); await wait(1500);
  await shot('4a-vorMaps');
  await page.keyboard.press('Control+L'); await wait(300); await page.keyboard.type('maps berlin'); await wait(300); await page.keyboard.press('Enter'); await wait(9000);
  await js('document.getElementById("labBtn").click(); 1'); await wait(2500);
  const lab = await js('[document.getElementById("lab").hidden ? "zu" : "offen", document.getElementById("lab").dataset.premium, document.querySelector(".lab-lock").hidden ? "ohne Sperre" : "Sperre", document.querySelector(".lab-rows").hidden ? "Ebenen weg" : "Ebenen da"].join(" · ")');
  check('laborGesperrt', lab, lab === 'offen · 0 · Sperre · Ebenen weg');
  await tabShot('4-labor');
  await js('document.getElementById("labBuy").click(); 1'); await wait(3000);
  check('laborKauf', (await url()).replace(/^.*\/shared\//, ''), /account\/index\.html#premium$/.test(await url()));
  /* Wieder Premium → Labor offen */
  await fetch(BASE + '/__premium?email=' + encodeURIComponent(EMAIL) + '&days=31');
  await js('document.getElementById("premCheck").click(); 1'); await wait(3000);
  await page.keyboard.press('Control+L'); await page.keyboard.type('maps berlin'); await page.keyboard.press('Enter'); await wait(9000);
  await js('document.getElementById("labBtn").click(); 1'); await wait(2500);
  const lab2 = await js('[document.getElementById("lab").dataset.premium, document.querySelector(".lab-rows").hidden ? "Ebenen weg" : "Ebenen da"].join(" · ")');
  check('laborOffen', lab2, lab2 === '1 · Ebenen da');

  check('fehler', errs.join(' | ') || 'keine', !errs.length);
  await app.close();
  console.log(ok.every(x => x[1]) ? 'ALLES OK' : 'FEHLER: ' + ok.filter(x => !x[1]).map(x => x[0]).join(', '));
})().catch(e => { console.error(e); process.exit(1); });
