/* Konto-Seite im Handy-Format (wie in der APK unter https://dulidan.search/account/), /api/account nachgebaut: abgemeldet → angemeldet mit Geräten */
const { chromium, devices } = require('playwright');
const path = require('path'), fs = require('fs');
const SHARED = path.resolve(__dirname, '..', '..', 'shared'), OUT = path.join(__dirname, '..', 'out', 'account');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  let signed = false; const calls = [];
  await ctx.route('https://dulidan.search/**', async r => {
    const u = new URL(r.request().url());
    if (u.pathname === '/api/account') {
      const op = u.searchParams.get('op'); calls.push(op + (u.searchParams.get('b') ? ' +b' : '') + (r.request().headers()['x-dw'] === '1' ? '' : ' OHNE x-dw'));
      if (op === 'register' || op === 'login') signed = true;
      if (op === 'logout') signed = false;
      return r.fulfill({ json: op === 'state' || op === 'sync' || op === 'device' ? {
        configured: true, signedIn: signed, user: signed ? { email: 'max@dulidan.de', name: 'Max' } : null, device: { id: 'x', name: 'Handy Pixel 7', platform: 'android' },
        lastSync: Date.now() - 20000, syncing: false, error: '', counts: { bm: 3, hist: 120 },
        devices: signed ? [{ id: 'p', name: 'PC Gaming', platform: 'windows', t: Date.now() - 60000, tabs: [{ url: 'https://www.youtube.com/watch?v=1', title: 'Musikvideo' }, { url: 'https://github.com/short1106', title: 'GitHub' }] }] : [],
        bookmarks: signed ? [{ url: 'https://dulidan-studios.com', title: 'Dulidan Studios' }, { url: 'https://de.wikipedia.org', title: 'Wikipedia' }] : [] } : { ok: true } });
    }
    const f = path.join(SHARED, u.pathname);
    if (!f.startsWith(SHARED) || !fs.existsSync(f)) return r.fulfill({ status: 404 });
    return r.fulfill({ path: f });
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('https://dulidan.search/account/index.html'); await wait(1500);
  await p.screenshot({ path: path.join(OUT, 'handy-1-anmelden.png') });
  await p.click('[data-mode=register]'); await p.fill('#fName', 'Max'); await p.fill('#fEmail', 'max@dulidan.de'); await p.fill('#fPw', 'Sternbild-2026!'); await p.fill('#fPw2', 'Sternbild-2026!');
  await p.click('#authGo'); await wait(2500);
  await p.screenshot({ path: path.join(OUT, 'handy-2-konto.png'), fullPage: true });
  console.log('angemeldet:', await p.isVisible('#vMe'), '· Aufrufe:', calls.filter((c, i, a) => a.indexOf(c) === i).join(', '));
  console.log('Fehler:', errs.join(' | ') || 'keine');
  await b.close();
})();
