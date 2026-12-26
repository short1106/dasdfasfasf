/* Dulidan Web · Test Freunde + Online-Status und Dulidan Wrapped
   PC-App gegen den Supabase-Nachbau, „Max“ als zweites Konto in Node (wie Dulidan Music oder das Handy es täten).
   Ablauf: ohne Konto → Hinweis · registrieren → eigener Code · Max schickt Anfrage → Knopf zeigt 1, Annehmen · Max online in Music
   (Titelleiste grün, Meldung) · Max im Zusammen-Raum → „Beitreten“ · Sichtbarkeit aus/alles kommt bei Max an · Code-Fehler · Entfernen
   · Wrapped: alle Folien, Teilen-Karte als PNG, Esc.
   Braucht: tests/fixtures/supabase-mock.js (8795), tests/fixtures/realtime-mock.js (8793), 8765 (site). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const APP = path.resolve(__dirname, '..', '..'), OUT = path.join(__dirname, '..', 'out', 'friends');
const SUPA = 'http://127.0.0.1:8795';
const wait = ms => new Promise(r => setTimeout(r, ms));
const EMAIL = 'freunde' + Date.now() + '@dulidan.test', PW = 'Sternbild-2026!';
let fails = 0;
const R = new Proxy({}, { set(o, k, v) { o[k] = v; console.log(String(k).padEnd(16), typeof v === 'string' ? v.slice(0, 160) : v); return true; } });
const check = (n, c) => { console.log((c ? 'OK   ' : 'FEHL ') + n); if (!c) fails++; };

/* Zweites Konto direkt gegen die Schnittstelle (so machen es andere Dulidan-Apps) */
async function rest(method, p, body, token) {
  const r = await fetch(SUPA + p, { method, headers: { apikey: 'test', 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), prefer: 'resolution=merge-duplicates' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const cfg = path.join(os.homedir(), '.config', 'dulidan-web');
  for (const f of ['account.json', 'friends.json']) try { fs.rmSync(path.join(cfg, f), { force: true }); } catch {}
  const max = await rest('POST', '/auth/v1/signup', { email: 'max' + Date.now() + '@dulidan.test', password: 'x', data: { name: 'Max' } });
  const MT = max.access_token;
  const maxCode = (await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT)).code;
  R.maxCode = maxCode;

  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron',
    args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'],
    env: { ...process.env, DW_SUPA_BASE: SUPA, DW_RT_BASE: 'http://127.0.0.1:8793', DW_SYNC_EVERY: '60000', DW_FRIENDS_EVERY: '1500', DW_BEAT_EVERY: '2000' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const js = code => app.evaluate(({ BrowserWindow }, code) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.find(c => c.getVisible()); return v ? v.webContents.executeJavaScript(code, true).catch(e => 'ERR ' + e.message) : 'NO VIEW'; }, code);
  const body = () => page.evaluate(() => document.getElementById('frBody').textContent);
  const openFr = async () => { if (!(await page.evaluate(() => !document.getElementById('friends').hidden))) await page.click('#btnFriends'); await wait(900); };

  /* Ohne Konto */
  await page.click('#btnFriends'); await wait(1000);
  check('Ohne Konto: Hinweis zum Anmelden', /anmelden/i.test(await body()));
  await page.screenshot({ path: path.join(OUT, '0-ohne-konto.png') });
  await page.keyboard.press('Escape'); await wait(600);

  /* Registrieren */
  await page.click('#btnAccount'); await wait(3000);
  await js(`document.querySelector('[data-mode=register]').click(); document.getElementById('fName').value='Lea'; document.getElementById('fEmail').value='${EMAIL}'; document.getElementById('fPw').value='${PW}'; document.getElementById('fPw2').value='${PW}'; 1`);
  await js(`document.getElementById('authGo').click(); 1`); await wait(5000);
  await openFr(); await wait(800);
  const myCode = await page.evaluate(() => document.getElementById('frCode') && document.getElementById('frCode').textContent);
  R.meinCode = myCode;
  check('Eigener Freundescode ABCD-2345', /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(myCode || ''));

  /* Fehler: falscher und eigener Code */
  await page.fill('#frCodeIn', 'ZZZZ-ZZZZ'); await page.click('#frAdd'); await wait(900);
  R.falsch = await page.evaluate(() => document.getElementById('frErr').textContent);
  check('Unbekannter Code → Meldung', /gibt es nicht/.test(R.falsch));
  await page.fill('#frCodeIn', myCode); await page.click('#frAdd'); await wait(900);
  check('Eigener Code → Meldung', /eigener Code/.test(await page.evaluate(() => document.getElementById('frErr').textContent)));

  /* Max schickt eine Anfrage → Knopf zeigt sie */
  await page.keyboard.press('Escape'); await wait(400);
  R.anfrage = JSON.stringify(await rest('POST', '/rest/v1/rpc/dulidan_freund_anfragen', { p_code: myCode.replace('-', '').toLowerCase() }, MT));
  await wait(2500);
  R.knopf = await page.evaluate(() => { const b = document.getElementById('btnFriends'); return b.className + ' n=' + b.querySelector('.fr-n').textContent; });
  check('Knopf zeigt 1 Anfrage', /req/.test(R.knopf) && /n=1/.test(R.knopf));
  R.toast1 = await page.evaluate(() => document.getElementById('toast').textContent);
  await openFr();
  check('Panel: Anfrage von Max', /ANFRAGEN.*Max.*möchte dein Freund sein/.test(await body()));
  await page.screenshot({ path: path.join(OUT, '1-anfrage.png') });
  await page.click('.fr-m .btn:has-text("Annehmen")'); await wait(1200);
  const maxSieht = await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT);
  check('Max sieht Lea als Freundin', maxSieht.friends.length === 1 && maxSieht.friends[0].status === 'accepted' && maxSieht.friends[0].name === 'Lea');

  /* Herzschlag des PCs kommt bei Max an (Sichtbarkeit „app“: kein Host) */
  await wait(2500);
  let web = (await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT)).friends[0].apps.find(a => a.app === 'web');
  R.leaWeb = JSON.stringify(web);
  check('Max sieht Lea online in Dulidan Web (ohne Seite)', web && web.state.what === 'surft' && !web.state.host);

  /* Max wird in Dulidan Music aktiv */
  await rest('POST', '/rest/v1/status', { app: 'music', state: { what: 'hört', detail: 'Neon Nights – Dulidan' } }, MT);
  await wait(2500);
  R.knopf2 = await page.evaluate(() => { const b = document.getElementById('btnFriends'); return b.className + ' n=' + b.querySelector('.fr-n').textContent; });
  check('Knopf: 1 online (grün)', /\bon\b/.test(R.knopf2) && /n=1/.test(R.knopf2) && !/req/.test(R.knopf2));
  R.zeile = await body();
  check('Liste: Max hört in Dulidan Music', /Max.*MUSIC.*Dulidan Music · hört Neon Nights/.test(R.zeile));
  await page.screenshot({ path: path.join(OUT, '2-online.png') });

  /* Max im Zusammen-Raum → Beitreten */
  await rest('POST', '/rest/v1/status', { app: 'web', state: { what: 'zusammen', room: 'ABCD234' } }, MT);
  await wait(2500);
  check('Raum wird angezeigt', /im Raum ABCD-234/.test(await body()));
  check('Knopf „Beitreten“', await page.evaluate(() => !!document.querySelector('.fr-join')));
  await page.click('.fr-join'); await wait(2500);
  R.raum = await page.evaluate(() => (document.getElementById('tgCode') || {}).textContent || document.getElementById('tgBody').textContent.slice(0, 80));
  check('Beitreten öffnet den Raum ABCD-234', R.raum === 'ABCD-234');
  await wait(4500);
  web = (await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT)).friends[0].apps.find(a => a.app === 'web');
  check('Max sieht: Lea ist im selben Raum', web && web.state.room === 'ABCD234');
  await page.evaluate(() => window.dulidan.together('leave')); await page.keyboard.press('Escape'); await wait(600);

  /* Sichtbarkeit „alles“ → Seite sichtbar, „aus“ → offline */
  await page.keyboard.press('Control+L'); await page.keyboard.type('http://127.0.0.1:8765/long.html'); await page.keyboard.press('Enter'); await wait(3000);
  await openFr();
  await page.click('#frShare [data-k=alles]'); await wait(5000);
  web = (await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT)).friends[0].apps.find(a => a.app === 'web');
  R.alles = JSON.stringify(web && web.state);
  check('„Auch die Seite“: Host kommt an', web && web.state.host === '127.0.0.1:8765');
  await page.click('#frShare [data-k=aus]'); await wait(1500);
  web = (await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT)).friends[0].apps.find(a => a.app === 'web');
  check('„Unsichtbar“: off gemeldet', web && web.state.off === true);
  await page.click('#frShare [data-k=app]'); await wait(1200);

  /* Max geht offline (Status alt) → Liste zeigt „zuletzt“ */
  await fetch(SUPA + '/__status?email=' + encodeURIComponent(max.user.email) + '&app=music&ago=900&state=' + encodeURIComponent('{"what":"hört"}'));
  await fetch(SUPA + '/__status?email=' + encodeURIComponent(max.user.email) + '&app=web&ago=900&state={}');
  await wait(2500);
  check('Max offline → „zuletzt vor 15 Min.“', /zuletzt vor 15 Min/.test(await body()));
  /* Entfernen braucht zwei Klicks */
  await page.click('.fr-x'); await wait(300);
  check('Erster Klick fragt „Sicher?“', await page.evaluate(() => document.querySelector('.fr-x').textContent === 'Sicher?'));
  await page.click('.fr-x'); await wait(1500);
  check('Entfernt – auch bei Max weg', (await rest('POST', '/rest/v1/rpc/dulidan_freunde', {}, MT)).friends.length === 0);
  await page.keyboard.press('Escape'); await wait(600);

  /* ===== Wrapped ===== */
  await page.evaluate(() => {
    /* Etwas Verlauf für dieses Jahr, damit die Folien etwas zeigen */
    const h = JSON.parse(localStorage.getItem('dw_history') || '[]'), now = Date.now();
    [['https://www.youtube.com/watch?v=1', 40], ['https://github.com/short1106', 22], ['https://de.wikipedia.org/wiki/Stern', 9], ['https://www.spiegel.de/', 6], ['https://maps.dulidan', 3]]
      .forEach(([url, n], i) => h.unshift({ url, title: url, t: now - i * 3600e3, n }));
    localStorage.setItem('dw_history', JSON.stringify(h));
  });
  await page.reload(); await wait(4000); await page.keyboard.press('Escape'); await wait(800);
  await page.keyboard.press('Control+K'); await wait(500); await page.keyboard.type('Wrapped'); await wait(600); await page.click('.pal-item:has-text("Dulidan Wrapped")');
  await wait(2200);
  const slides = [];
  for (let i = 0; i < 8; i++) {
    const s = await page.evaluate(() => document.getElementById('wrapped').dataset.slide);
    slides.push(s);
    await wait(1600);
    await page.screenshot({ path: path.join(OUT, `w${i}-${s}.png`) });
    if (s === 'top') R.top = await page.evaluate(() => [...document.querySelectorAll('.wr-top li span')].map(x => x.textContent).join(','));
    if (s === 'persona') R.typ = await page.evaluate(() => document.querySelector('.wr-title').textContent);
    if (s === 'outro') break;
    await page.mouse.click(1000, 400); await wait(400);
  }
  R.folien = slides.join(' → ');
  check('Alle Folien bis zum Abschluss', slides[0] === 'intro' && slides.at(-1) === 'outro' && slides.length === 8);
  check('Top 5 mit youtube.com vorne', /^youtube\.com,github\.com/.test(R.top || ''));
  check('Surf-Typ Kino-Kopf', R.typ === 'Kino-Kopf');
  await wait(1500);
  check('Teilen-Karte erzeugt', await page.evaluate(() => { const i = document.querySelector('.wr-card'); return !!(i && i.dataset.ready && i.naturalWidth === 1080 && i.naturalHeight === 1920); }));
  const png = await page.evaluate(() => document.querySelector('.wr-card').src);
  fs.writeFileSync(path.join(OUT, 'karte.png'), Buffer.from(png.split(',')[1], 'base64'));
  await page.mouse.click(200, 400); await wait(700);
  check('Klick links → zurück', await page.evaluate(() => document.getElementById('wrapped').dataset.slide) === 'persona');
  await page.keyboard.press('Escape'); await wait(900);
  check('Esc schließt Wrapped', await page.evaluate(() => document.getElementById('wrapped').hidden));
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('dw_stats_' + new Date().getFullYear()) || '{}'));
  R.stats = JSON.stringify({ tabs: st.tabs, rooms: st.rooms, searches: st.searches });
  check('Statistik zählt Raum', st.rooms >= 1);
  check('Chip auf der Startseite (Dezember)', new Date().getMonth() !== 11 || await page.evaluate(() => !!document.getElementById('wrChip')));

  R.fehler = errs.join(' | ') || 'keine';
  check('Keine UI-Fehler', !errs.length);
  await app.close();
  console.log(fails ? `\n${fails} FEHLER` : '\nALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
