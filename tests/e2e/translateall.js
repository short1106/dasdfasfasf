/* Übersetzer für alle Sprachen (Chromium, Seite wie in der App unter https://dulidan.search/translate/):
   Liste „ALLE …“ mit Suche, Pfeile/Enter, Sprache außerhalb der Schnellknöpfe bekommt einen Knopf, Erkennung über die Schrift
   (Russisch, Koreanisch, Arabisch, Griechisch), Rechts-nach-links für Arabisch, Online-Weg mit richtigem Sprachpaar (MyMemory-Nachbau hier im Test). */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const SHARED = path.resolve(__dirname, '..', '..', 'shared');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml' };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
  const errs = [], pairs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.route('https://dulidan.search/**', route => {
    const u = new URL(route.request().url());
    if (u.pathname === '/api/model') return route.fulfill({ status: u.searchParams.get('f') === '__installed' ? 200 : 404, contentType: 'application/json', body: '[]' });
    if (u.pathname === '/api/fetch') {
      const t = new URL(u.searchParams.get('u'));
      const lp = t.searchParams.get('langpair'); pairs.push(lp);
      const to = lp.split('|')[1];
      const T = { ru: 'Привет, мир', ar: 'مرحبا بالعالم', ko: '안녕하세요 세계', 'zh-CN': '你好世界', sw: 'Habari dunia' };
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 200, body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: T[to] || '[' + to + '] ' + t.searchParams.get('q') } }) }) });
    }
    const f = path.join(SHARED, u.pathname.slice(1));
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ contentType: MIME[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  await p.goto('https://dulidan.search/translate/index.html?q=Hallo%20Welt&from=de&to=en'); await wait(1500);
  const more = p.locator('#toLangs button.more');
  ok(/ALLE 1\d\d/.test(await more.textContent()), 'Knopf „ALLE …“ mit über 100 Sprachen: ' + await more.textContent());
  await more.click(); await wait(400);
  ok(await p.locator('.lang-pick .lp-grid button').count() > 100, 'Liste zeigt alle Sprachen');
  await p.keyboard.type('suah'); await wait(200);
  ok(await p.locator('.lp-grid button').count() === 1 && /Suaheli/.test(await p.textContent('.lp-grid button')), 'Suche findet Suaheli');
  await p.keyboard.press('Enter'); await wait(2500);
  ok(await p.locator('#toLangs button.on').textContent() === 'SW', 'Suaheli hat einen eigenen Knopf und ist gewählt');
  ok(pairs.includes('de|sw'), 'Online mit Sprachpaar de|sw: ' + pairs.join(','));
  ok(/Habari dunia/.test(await p.textContent('#out')), 'Übersetzung erscheint: ' + (await p.textContent('#out')).trim());
  /* Russisch per Suche + Pfeiltaste */
  await more.click(); await wait(300);
  await p.keyboard.type('rus'); await p.keyboard.press('Enter'); await wait(2500);
  ok(/Привет/.test(await p.textContent('#out')), 'Russisch: ' + (await p.textContent('#out')).trim());
  /* Arabisch: rechts nach links */
  await more.click(); await wait(300); await p.keyboard.type('arab'); await p.keyboard.press('Enter'); await wait(2500);
  ok(await p.getAttribute('#out', 'dir') === 'rtl', 'Arabisch läuft von rechts nach links');
  await p.screenshot({ path: 'translate-all.png' });
  /* Chinesisch vereinfacht geht als zh-CN an MyMemory */
  await more.click(); await wait(300); await p.keyboard.type('vereinfacht'); await p.keyboard.press('Enter'); await wait(2500);
  ok(pairs.includes('de|zh-CN'), 'Chinesisch als zh-CN');
  /* Erkennung über die Schrift */
  await p.click('#fromLangs [data-code=auto]');
  for (const [txt, want] of [['Привет как дела', 'RU'], ['안녕하세요', 'KO'], ['مرحبا كيف حالك', 'AR'], ['Καλημέρα κόσμε', 'EL'], ['Сәлем қалайсың', 'KK']]) {
    await p.fill('#src', txt); await p.dispatchEvent('#src', 'input'); await wait(1300);
    const det = await p.textContent('#fromLangs [data-code=auto] .det').catch(() => '');
    ok(det.includes(want), 'Erkannt ' + txt + ' → ' + det);
  }
  /* Esc schließt die Liste */
  await more.click(); await wait(300); await p.keyboard.press('Escape'); await wait(200);
  ok(await p.locator('.lang-pick').count() === 0, 'Esc schließt die Liste');
  ok(!errs.length, 'Fehler: ' + (errs.join(' | ') || 'keine'));
  await b.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e); process.exit(1); });
