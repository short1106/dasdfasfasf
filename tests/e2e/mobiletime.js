/* Zeitreise im Handy-Format (wie in der APK: shared/time/ unter https://dulidan.search/time/), /api/time nachgebaut:
   Jetzt → eigener Stand (Preis, Diff, Lesestelle) → Archiv-Stand öffnen, dazu Wischen und Zurück-Taste */
const { chromium, devices } = require('playwright');
const path = require('path'), fs = require('fs');
const SHARED = path.resolve(__dirname, '..', '..', 'shared'), OUT = path.join(__dirname, '..', 'out', 'timetravel');
const wait = ms => new Promise(r => setTimeout(r, ms));
const page = (price, extra, bg) => `<body style="margin:0;font:22px sans-serif;background:${bg};padding:30px"><h1>Neon-Kopfhörer X</h1><p style="color:#c00;font-size:40px">${price}</p><ul><li>Bluetooth 5.3</li>${extra}</ul><p>${'Lange Beschreibung … '.repeat(40)}</p></body>`;
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  /* Fotos „jetzt“ und „damals“ wie sie die App aufnimmt */
  const shotPage = await b.newPage({ viewport: { width: 412, height: 800 } });
  await shotPage.setContent(page('89,99 €', '<li>NEU: Geräuschunterdrückung</li>', '#fff')); const nowJpg = await shotPage.screenshot({ type: 'jpeg' });
  await shotPage.setContent(page('129,99 €', '<li>Farbe: Schwarz</li>', '#fffbe8')); const oldJpg = await shotPage.screenshot({ type: 'jpeg' });
  await shotPage.close();
  const T0 = Date.now() - 3 * 86400000;
  const calls = [];
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route('https://dulidan.search/**', async r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/api/time/now.jpg') return r.fulfill({ body: nowJpg, contentType: 'image/jpeg' });
    if (u.pathname === '/api/time/img') return r.fulfill({ body: oldJpg, contentType: 'image/jpeg' });
    if (u.pathname === '/api/time') {
      const op = u.searchParams.get('op');
      calls.push(op + (u.searchParams.get('y') ? ' y=' + u.searchParams.get('y') : '') + (u.searchParams.get('ts') ? ' ts=' + u.searchParams.get('ts') : '') + (r.request().headers()['x-dw'] === '1' ? '' : ' OHNE x-dw'));
      if (op === 'info') return r.fulfill({ json: { url: 'https://shop.example/kopfhoerer', title: 'Neon-Kopfhörer X', opened: Date.now(),
        snaps: [{ t: T0, title: 'Neon-Kopfhörer X', y: 700, h: 2100, price: 129.99, cur: '€' }],
        now: { text: 'Neon-Kopfhörer X\n89,99 €\nBluetooth 5.3\nNEU: Geräuschunterdrückung', price: { v: 89.99, c: '€' } } } });
      if (op === 'snap') return r.fulfill({ json: { t: +u.searchParams.get('t'), text: 'Neon-Kopfhörer X\n129,99 €\nBluetooth 5.3\nFarbe: Schwarz' } });
      if (op === 'wayback') { await wait(400); return r.fulfill({ json: [{ ts: '20190312120000', t: Date.UTC(2019, 2, 12, 12) }, { ts: '20221124080000', t: Date.UTC(2022, 10, 24, 8) }] }); }
      return r.fulfill({ json: { ok: true } });
    }
    const f = path.join(SHARED, u.pathname);
    if (!f.startsWith(SHARED) || !fs.existsSync(f)) return r.fulfill({ status: 404 });
    return r.fulfill({ path: f });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('https://dulidan.search/time/index.html?top=24&bot=16&anim=episch'); await wait(1800);
  console.log('jetzt     ', await p.evaluate(() => [document.getElementById('tt').dataset.kind, document.getElementById('count').textContent, document.querySelectorAll('.dot').length + ' Punkte', document.querySelector('.panel h3').textContent].join(' · ')));
  await p.screenshot({ path: path.join(OUT, 'handy-1-jetzt.png') });
  /* Wischen über das Foto nach rechts = ein Stand zurück */
  const st = await p.locator('#stage').boundingBox();
  await p.evaluate(({ x, y }) => {
    const el = document.getElementById('stage'), mk = cx => [new Touch({ identifier: 1, target: el, clientX: cx, clientY: y })];
    el.dispatchEvent(new TouchEvent('touchstart', { touches: mk(x), changedTouches: mk(x), bubbles: true }));
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: mk(x + 160), bubbles: true }));
  }, { x: st.x + 60, y: st.y + st.height / 2 });
  await wait(1300);
  console.log('eigener  ', await p.evaluate(() => [document.getElementById('tt').dataset.kind, document.getElementById('stamp').textContent, document.querySelector('.price') && document.querySelector('.price').innerText.replace(/\n/g, ' '),
    [...document.querySelectorAll('.diff.gone li')].map(l => l.textContent).join('|'), [...document.querySelectorAll('.diff.added li')].map(l => l.textContent).join('|'),
    document.querySelector('.read') ? document.querySelector('.read').textContent : 'keine Lesestelle'].join(' ¦ ')));
  await p.screenshot({ path: path.join(OUT, 'handy-2-damals.png') });
  /* Regler ganz nach links ziehen = ältester Archiv-Stand */
  const tr = await p.locator('#track').boundingBox();
  await p.mouse.move(tr.x + tr.width * 0.9, tr.y + 66); await p.mouse.down(); await p.mouse.move(tr.x + 2, tr.y + 66, { steps: 8 }); await p.mouse.up(); await wait(900);
  console.log('archiv   ', await p.evaluate(() => [document.getElementById('tt').dataset.kind, document.querySelector('.card b').textContent, document.querySelector('.label b').textContent].join(' · ')));
  await p.screenshot({ path: path.join(OUT, 'handy-3-archiv.png') });
  await p.click('.card .btn'); await wait(300);
  /* zurück zum eigenen Stand, Lesestelle antippen */
  await p.mouse.click(tr.x + tr.width * 0.67, tr.y + 66); await wait(1000);
  await p.click('.read'); await wait(300);
  await p.evaluate(() => window.dwBack()); await wait(500);
  console.log('aufrufe  ', calls.filter((c, i, a) => a.indexOf(c) === i).join(', '));
  console.log('Fehler:', errs.join(' | ') || 'keine');
  await b.close();
})();
