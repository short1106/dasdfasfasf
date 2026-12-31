/* Dulidan-Konto + Sync: registrieren auf der Konto-Seite → Lesezeichen/Verlauf/Tabs/Einstellungen landen verschlüsselt im Nachbau,
   ein zweites Gerät (Node, gleiche Krypto) schreibt Lesezeichen, Tabs und Design → kommt im Browser an; Löschen in beide Richtungen;
   Abmelden, falsches Passwort, wieder anmelden. Braucht 8765 (Testseiten) und tests/fixtures/supabase-mock.js (8795). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'account');
const C = require(path.join(APP, 'main', 'account.js'))._crypto;
const BASE = 'http://127.0.0.1:8795';
const wait = ms => new Promise(r => setTimeout(r, ms));
const EMAIL = 'test' + Date.now() + '@dulidan.test', PW = 'Sternbild-2026!';

/* Gerät B: spricht direkt mit dem Nachbau, gleiche Schlüssel wie der Browser */
async function deviceB() {
  const k = C.deriveKeys(EMAIL, PW);
  const H = tok => ({ apikey: 'test', 'content-type': 'application/json', authorization: 'Bearer ' + (tok || 'test') });
  const s = await (await fetch(BASE + '/auth/v1/token?grant_type=password', { method: 'POST', headers: H(), body: JSON.stringify({ email: EMAIL, password: k.authPw }) })).json();
  const put = rows => fetch(BASE + '/rest/v1/vault', { method: 'POST', headers: H(s.access_token), body: JSON.stringify(rows.map(([kind, nat, obj]) => ({ app: 'web', kind, id: C.recId(k, kind, nat), data: C.seal(k, kind, obj), deleted: !!obj.del }))) });
  const all = async () => (await (await fetch(BASE + '/rest/v1/vault?app=eq.web&order=srv.asc', { headers: H(s.access_token) })).json()).map(r => { try { return { kind: r.kind, ...C.open(k, r.kind, r.data) }; } catch { return { kind: r.kind, bad: true }; } });
  return { put, all, ok: !!s.access_token };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  try { fs.rmSync(path.join(os.homedir(), '.config', 'dulidan-web', 'account.json'), { force: true }); } catch {}
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'], env: { ...process.env, DW_SUPA_BASE: BASE, DW_SYNC_EVERY: '2500' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true).catch(e => 'ERR ' + e.message + ' @ ' + v.webContents.getURL()) : 'NO VIEW'; }, code);
  const shot = async name => { const b = await app.evaluate(async ({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? (await v.webContents.capturePage()).toPNG().toString('base64') : null; }); if (b) fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(b, 'base64')); };
  const ls = k => page.evaluate(k => localStorage.getItem(k), k);
  const R = new Proxy({}, { set(o, k, v) { o[k] = v; console.log(String(k).padEnd(14), v); return true; } });

  /* Lesezeichen + Verlauf vorab, ohne Konto */
  await page.keyboard.press('Control+T'); await wait(700);
  await page.keyboard.press('Control+L'); await page.keyboard.type('127.0.0.1:8765/welcome.html'); await page.keyboard.press('Enter'); await wait(3500);
  if (!JSON.parse(await ls('dw_bookmarks') || '[]').some(b => b.url.includes('welcome.html'))) { await page.keyboard.press('Control+D'); await wait(600); }
  R.verlaufLokal = JSON.parse(await ls('dw_history') || '[]').length;
  R.knopf = await page.evaluate(() => document.getElementById('btnAccount').dataset.cursor);

  /* Konto-Seite öffnen und registrieren */
  await page.click('#btnAccount'); await wait(3000);
  R.seite = await js('[!document.getElementById("vAuth").hidden, document.title].join(" · ")');
  await shot('1-anmelden');
  await js(`document.querySelector('[data-mode=register]').click(); document.getElementById('fName').value='Testi'; document.getElementById('fEmail').value='${EMAIL}'; document.getElementById('fPw').value='${PW}'; document.getElementById('fPw2').value='${PW}'; document.getElementById('fPw').dispatchEvent(new Event('input')); 1`);
  await wait(900); await shot('2-registrieren');
  await js(`document.getElementById('authGo').click(); 1`); await wait(5000);
  R.angemeldet = await js('[document.getElementById("vMe").hidden ? "NEIN" : "ja", document.getElementById("meName").textContent, document.getElementById("syncTxt").textContent].join(" · ")');
  R.knopfAn = await page.evaluate(() => document.getElementById('btnAccount').className + ' ' + document.querySelector('#btnAccount .acc-i').textContent);
  await wait(4000);

  /* Was liegt auf dem Server? Nur Datensalat */
  const dump = await (await fetch(BASE + '/__dump')).json();
  const raw = JSON.stringify(dump.vault);
  R.server = `${dump.vault.length} Zeilen · Arten ${[...new Set(dump.vault.map(r => r.kind))].join(',')} · Klartext-URL drin: ${/welcome|127\.0\.0\.1/.test(raw)} · Passwort im Klartext: ${dump.users.some(u => u.pw === PW)}`;

  /* Gerät B liest und schreibt */
  const B = await deviceB();
  const seen = await B.all();
  R.geraetB_liest = `${B.ok ? 'angemeldet' : 'FEHLER'} · Lesezeichen welcome: ${seen.some(r => r.kind === 'bm' && /welcome/.test(r.url))} · Verlauf: ${seen.filter(r => r.kind === 'hist').length} · Tabs-Datensatz: ${seen.some(r => r.kind === 'tabs')} · kaputt: ${seen.filter(r => r.bad).length}`;
  const T = Date.now() + 1000;
  await B.put([
    ['bm', 'https://example.org/vom-handy', { url: 'https://example.org/vom-handy', title: 'Vom Handy', t: T }],
    ['tabs', 'handy1', { name: 'Handy Test', platform: 'android', t: T, tabs: [{ url: 'https://example.org/offen', title: 'Offen am Handy' }] }],
    ['set', 'main', { t: T, v: { theme: 'japan', engine: 'dulidan', accent: 'cyber', custom: '#c020b8', center: 'd', anim: 'episch' } }]
  ]);
  await wait(6000);
  R.kamAn = `Lesezeichen: ${JSON.parse(await ls('dw_bookmarks')).some(b => b.url === 'https://example.org/vom-handy')} · Design: ${await page.evaluate(() => document.documentElement.dataset.theme)} · Gerät auf der Seite: ${await js('document.getElementById("devs").textContent.includes("Handy Test")')}`;
  await shot('3-konto');
  /* Palette zeigt den Tab vom Handy */
  await page.keyboard.press('Control+K'); await wait(400); await page.keyboard.type('Tab von Handy'); await wait(500);
  R.palette = await page.evaluate(() => [...document.querySelectorAll('.pal-item')].map(e => e.textContent).filter(t => /Handy Test/.test(t)).join(' | ') || 'nichts');
  await page.keyboard.press('Escape'); await wait(300);

  /* Löschen: B löscht sein Lesezeichen → weg im Browser; Browser löscht welcome → B sieht del */
  await B.put([['bm', 'https://example.org/vom-handy', { url: 'https://example.org/vom-handy', t: T + 5000, del: true }]]);
  await page.evaluate(() => window.__dwTest = 1);
  await wait(6000);
  R.loeschenB = 'Handy-Lesezeichen noch da: ' + JSON.parse(await ls('dw_bookmarks')).some(b => b.url === 'https://example.org/vom-handy');
  /* Stern weg (gleiches Modul wie die Oberfläche) */
  await page.evaluate(async () => { const m = await import('./js/data.js'); const b = m.bookmarks.find(x => x.url.includes('welcome.html')); if (b) m.toggleBookmark(b.url); });
  await wait(6000);
  const after = await B.all();
  R.loeschenA = 'B sieht welcome gelöscht: ' + after.some(r => r.kind === 'bm' && /welcome/.test(r.url) && r.del) + ' · lokal noch da: ' + JSON.parse(await ls('dw_bookmarks')).some(b => b.url.includes('welcome.html'));
  /* Design zurück */
  await page.evaluate(async () => { const m = await import('./js/settings.js'); m.setSetting('theme', 'dulidan'); m.setSetting('accent', 'dulidan'); });

  /* Abmelden (zweimal tippen) → falsches Passwort → richtig */
  await page.keyboard.press('Control+K'); await wait(300); await page.keyboard.type('Dulidan-Konto'); await wait(500); await page.click('.pal-item:has-text("Dulidan-Konto (")'); await wait(2500);
  await js(`document.getElementById('btnOut').click(); document.getElementById('btnOut').click(); 1`); await wait(2500);
  R.abgemeldet = await js('!document.getElementById("vAuth").hidden');
  await js(`document.getElementById('fEmail').value='${EMAIL}'; document.getElementById('fPw').value='falsch-falsch'; document.getElementById('authGo').click(); 1`); await wait(3500);
  R.falsch = await js('document.getElementById("authMsg").textContent');
  await js(`document.getElementById('fPw').value='${PW}'; document.getElementById('authGo').click(); 1`); await wait(4500);
  R.wieder = await js('[!document.getElementById("vMe").hidden, document.getElementById("meName").textContent].join(" · ")');

  /* Rolle: im echten Supabase nur per SQL-Editor; hier über den Nachbau gesetzt → nach Sync Abzeichen + Knopf */
  await fetch(BASE + '/__role?email=' + encodeURIComponent(EMAIL) + '&role=dev');
  await js(`document.getElementById('btnSync').click(); 1`); await wait(3500);
  R.rolle = await js('[document.getElementById("meRole").hidden ? "versteckt" : document.getElementById("meRole").textContent, document.body.dataset.role].join(" · ")');
  R.rolleKnopf = await page.evaluate(() => document.getElementById('btnAccount').dataset.role + ' · ' + document.getElementById('btnAccount').dataset.cursor);
  await page.screenshot({ path: 'acc-dev-ui.png', clip: { x: 900, y: 0, width: 380, height: 60 } }).catch(() => {});
  const png = await app.evaluate(async ({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? (await v.webContents.capturePage()).toPNG().toString('base64') : ''; });
  if (png) require('fs').writeFileSync('acc-dev-page.png', Buffer.from(png, 'base64'));


  console.log('Fehler UI:', errs.join(' | ') || 'keine');
  await app.close();
})();
