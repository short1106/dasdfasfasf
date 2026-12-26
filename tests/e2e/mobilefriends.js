/* Freunde + Wrapped im Handy-Format (wie in der APK):
   1) shared/friends/ unter https://dulidan.search/friends/ mit nachgebautem /api/friends (Form wie Friends.kt):
      ohne Konto → Anmelden-Knopf, Code, Hinzufügen (falscher/richtiger Code), Anfrage annehmen, Online + Raum → Beitreten, Entfernen mit zwei Tipps, Sichtbarkeit
   2) shared/wrapped/ mit nachgebauter Brücke DwW: Folien durchtippen, Top 5, Uhrzeit, Karte speichern/teilen (PNG 1080×1920), Zurück-Taste, Schließen */
const { chromium, devices } = require('playwright');
const path = require('path'), fs = require('fs');
const SHARED = path.resolve(__dirname, '..', '..', 'shared'), OUT = path.join(__dirname, '..', 'out', 'mobilefriends');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const files = r => {
  const u = new URL(r.request().url());
  const f = path.join(SHARED, u.pathname);
  if (!f.startsWith(SHARED) || !fs.existsSync(f)) return r.fulfill({ status: 404 });
  return r.fulfill({ path: f });
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();

  /* ===== 1) Freunde ===== */
  const S = {
    signedIn: false, share: 'app', calls: [],
    friends: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Lena', color: '', role: '', status: 'pending', dir: 'in', online: false, apps: [], lastSeen: null },
      { id: '22222222-2222-2222-2222-222222222222', name: 'Max', color: '#7af3ff', role: 'dev', status: 'accepted', dir: 'out', online: true, lastSeen: 0,
        apps: [{ app: 'web', label: 'Dulidan Web', online: true, ago: 0, what: 'zusammen', detail: '', host: '', room: 'ABCD234' }] }]
  };
  const state = extra => ({ configured: true, signedIn: S.signedIn, loaded: S.signedIn, error: '', share: S.share, me: { name: 'Shaq', role: '' },
    code: 'QWER5678', codeFmt: 'QWER-5678', friends: S.signedIn ? S.friends : [], online: S.friends.filter(f => f.status === 'accepted' && f.online).length,
    requests: S.friends.filter(f => f.status === 'pending' && f.dir === 'in').length, ...extra });
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route('https://dulidan.search/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname !== '/api/friends') return files(r);
    const op = u.searchParams.get('op'), body = JSON.parse(u.searchParams.get('b') || '{}');
    S.calls.push(op + (r.request().headers()['x-dw'] === '1' ? '' : ' OHNE x-dw'));
    if (op === 'add') {
      if (body.code !== 'MAXI-2345') return r.fulfill({ json: state({ result: { ok: false, error: 'Kein Konto mit diesem Code' } }) });
      S.friends.push({ id: '33333333-3333-3333-3333-333333333333', name: 'Tom', color: '', role: '', status: 'pending', dir: 'out', online: false, apps: [], lastSeen: null });
      return r.fulfill({ json: state({ result: { ok: true, status: 'pending', name: 'Tom' } }) });
    }
    if (op === 'accept') S.friends.find(f => f.id === body.id).status = 'accepted';
    if (op === 'remove') S.friends = S.friends.filter(f => f.id !== body.id);
    if (op === 'share') S.share = body.v;
    if (op === 'join') S.joined = body.room;
    return r.fulfill({ json: state() });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('https://dulidan.search/friends/index.html'); await wait(900);
  ok(await p.locator('#login').isVisible(), 'ohne Konto: Anmelden-Knopf');
  ok((await p.getAttribute('#login', 'href')) === '../account/index.html', 'Anmelden führt zur Konto-Seite');
  await p.screenshot({ path: path.join(OUT, '1-ohne-konto.png') });
  S.signedIn = true;
  await p.reload(); await wait(1200);
  ok((await p.textContent('#code')).startsWith('QWER-5678'), 'eigener Code sichtbar');
  ok((await p.textContent('#cnt')) === '1 ONLINE', 'Zähler „1 ONLINE“');
  ok(await p.locator('#inc .m').count() === 1, 'Anfrage von Lena steht oben');
  const max = p.locator('#list .m[data-id^="2222"]');
  ok((await max.textContent()).includes('im Raum ABCD-234'), 'Max: online im Raum');
  ok((await max.locator('em').allTextContents()).join(' ') === 'DEV WEB', 'Abzeichen DEV + WEB');
  await p.screenshot({ path: path.join(OUT, '2-liste.png') });
  /* Falscher Code */
  await p.fill('#codeIn', 'nope1234'); await p.click('#add'); await wait(400);
  ok((await p.textContent('#err')) === 'Kein Konto mit diesem Code', 'falscher Code → Meldung bleibt stehen');
  await wait(4300);
  ok((await p.textContent('#err')) === 'Kein Konto mit diesem Code', 'Meldung übersteht den 4-s-Takt');
  /* Richtiger Code, Eingabe formatiert sich */
  await p.fill('#codeIn', ''); await p.type('#codeIn', 'maxi2345');
  ok((await p.inputValue('#codeIn')) === 'MAXI-2345', 'Code wird beim Tippen formatiert');
  await p.click('#add'); await wait(500);
  ok((await p.textContent('#body')).includes('GESENDET') && (await p.textContent('#toast')).includes('Anfrage an Tom'), 'Anfrage an Tom gesendet');
  /* Annehmen */
  await p.click('#inc .m button:has-text("Annehmen")'); await wait(500);
  ok(await p.locator('#inc').count() === 0 && await p.locator('#list .m').count() === 2, 'Lena angenommen → in der Freundesliste');
  /* Beitreten */
  await max.locator('button.join').click(); await wait(400);
  ok(S.joined === 'ABCD234', 'Beitreten schickt den Raum an die App');
  /* Entfernen braucht zwei Tipps */
  const lena = p.locator('#list .m[data-id^="1111"]');
  await lena.locator('button.x').click(); await wait(200);
  ok((await lena.locator('button.x').textContent()) === 'Sicher?', 'erster Tipp: „Sicher?“');
  await lena.locator('button.x').click(); await wait(500);
  ok(await p.locator('#list .m[data-id^="1111"]').count() === 0, 'zweiter Tipp: entfernt');
  /* Sichtbarkeit */
  await p.click('#share button[data-k=aus]'); await wait(400);
  ok(S.share === 'aus' && await p.locator('#share button.on').getAttribute('data-k') === 'aus', 'Sichtbarkeit „Unsichtbar“');
  await p.screenshot({ path: path.join(OUT, '3-nachher.png') });
  ok(S.calls.every(c => !c.includes('OHNE')), 'alle Anfragen mit x-dw');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'kein seitliches Scrollen');
  ok(!errs.length, 'keine Skriptfehler ' + errs.join(' | '));
  await ctx.close();

  /* ===== 2) Wrapped ===== */
  const ctx2 = await b.newContext({ ...devices['Pixel 7'] });
  await ctx2.route('https://dulidan.search/**', files);
  const Y = new Date().getFullYear();
  const at = (m, hr) => new Date(Y, m, 3, hr, 10).getTime();
  const data = { year: Y, name: 'Shaq', bookmarks: 7, friends: 3, snaps: 12, pages: 4, platform: 'android', accent: ['#8122b5', '#c020b8', '#ff7ae6'],
    stats: { since: new Date(Y, 2, 1).getTime(), tabs: 88, searches: 41, rooms: 2 },
    history: [{ url: 'https://www.youtube.com/watch?v=1', t: at(1, 23), n: 120 }, { url: 'https://github.com/x', t: at(2, 22), n: 60 },
      { url: 'https://de.wikipedia.org/wiki/A', t: at(3, 23), n: 30 }, { url: 'https://www.amazon.de/', t: at(4, 14), n: 12 },
      { url: 'https://instagram.com/', t: at(5, 23), n: 9 }, { url: 'https://reddit.com/', t: at(5, 0), n: 4 },
      { url: 'http://127.0.0.1:8765/test.html', t: at(5, 1), n: 99 }, { url: 'https://dulidan.search/search/index.html?q=x', t: at(5, 1), n: 50 },
      { url: 'https://alt.example/', t: new Date(Y - 1, 5, 1).getTime(), n: 500 }] };
  await ctx2.addInitScript(d => {
    window.__w = { saved: 0, shared: 0, closed: 0, haptic: 0, len: 0 };
    window.DwW = { data: () => JSON.stringify(d), save: u => { __w.saved++; __w.len = u.length; __w.url = u; return 'ok'; }, share: u => { __w.shared++; __w.url = u; },
      close: () => { __w.closed++; }, haptic: () => { __w.haptic++; } };
  }, data);
  const w = await ctx2.newPage(); const errs2 = []; w.on('pageerror', e => errs2.push(e.message));
  await w.goto('https://dulidan.search/wrapped/index.html?top=24&bot=16&anim=episch'); await wait(1500);
  const slide = () => w.evaluate(() => document.getElementById('wrapped').dataset.slide);
  ok(await slide() === 'intro' && (await w.textContent('.wr-year')) === String(Y), 'Intro mit Jahreszahl');
  ok((await w.textContent('.wr-lead')).includes('Hey Shaq'), 'Name im Intro');
  await w.screenshot({ path: path.join(OUT, 'w1-intro.png') });
  const tapRight = () => w.mouse.click(330, 450);
  await tapRight(); await wait(2200);
  ok(await slide() === 'visits' && (await w.textContent('.wr-big')) === '235', 'Seitenaufrufe 235 (ohne IP, eigene Seiten, Vorjahr)');
  await w.screenshot({ path: path.join(OUT, 'w2-besuche.png') });
  await tapRight(); await wait(2200);
  const hosts = await w.locator('.wr-top li span').allTextContents();
  ok(hosts.join(',') === 'youtube.com,github.com,de.wikipedia.org,amazon.de,instagram.com', 'Top 5 richtig: ' + hosts.join(','));
  await w.screenshot({ path: path.join(OUT, 'w3-top.png') });
  await w.mouse.click(40, 450); await wait(400);
  ok(await slide() === 'visits', 'links tippen = zurück');
  await tapRight(); await wait(300); await tapRight(); await wait(2200);
  ok(await slide() === 'time' && (await w.textContent('.wr-hr')) === '23 Uhr' && (await w.textContent('.wr-title')) === 'Nachteule', 'Uhrzeit: 23 Uhr, Nachteule');
  await w.screenshot({ path: path.join(OUT, 'w4-uhrzeit.png') });
  await tapRight(); await wait(1800);
  const cards = await w.locator('.wr-c b').allTextContents();
  ok(await slide() === 'world' && cards.join(',') === 'Dulidan,7,12,3,88,41', 'Deine Welt: ' + cards.join(','));
  await w.screenshot({ path: path.join(OUT, 'w5-welt.png') });
  /* Halten pausiert */
  await w.mouse.move(330, 450); await w.mouse.down(); await wait(8000);
  ok(await slide() === 'world', 'Halten = Pause (8 s ohne Weiterspringen)');
  await w.mouse.up(); await wait(300);
  await tapRight(); await wait(2200);
  ok(await slide() === 'persona' && (await w.textContent('.wr-title')) === 'Kino-Kopf', 'Surf-Typ Kino-Kopf');
  await w.screenshot({ path: path.join(OUT, 'w6-typ.png') });
  await tapRight(); await wait(2500);
  ok(await slide() === 'outro' && await w.locator('.wr-card[data-ready]').count() === 1, 'Abschluss mit Karte');
  await w.screenshot({ path: path.join(OUT, 'w7-ende.png') });
  await w.click('#wrSave'); await wait(600);
  await w.click('#wrShare'); await wait(600);
  const r = await w.evaluate(() => ({ saved: __w.saved, shared: __w.shared, png: __w.url.startsWith('data:image/png;base64,') }));
  ok(r.saved === 1 && r.shared === 1 && r.png, 'Speichern + Teilen geben ein PNG an die App');
  const dim = await w.evaluate(() => new Promise(res => { const i = new Image(); i.onload = () => res(i.width + 'x' + i.height); i.src = __w.url; }));
  ok(dim === '1080x1920', 'Karte 1080×1920');
  fs.writeFileSync(path.join(OUT, 'karte.png'), Buffer.from((await w.evaluate(() => __w.url)).split(',')[1], 'base64'));
  ok(await w.evaluate(() => __w.haptic) > 3, 'Haptik beim Tippen');
  await w.evaluate(() => dwBack()); await wait(300);
  ok(await slide() === 'persona', 'Zurück-Taste: eine Folie zurück');
  await w.click('.wr-x'); await wait(200);
  ok(await w.evaluate(() => __w.closed) === 1, '✕ schließt über die Brücke');
  ok(!errs2.length, 'keine Skriptfehler ' + errs2.join(' | '));
  await b.close();
  console.log(fails ? `\n${fails} FEHLER` : '\nALLES OK');
  process.exit(fails ? 1 : 0);
})();
