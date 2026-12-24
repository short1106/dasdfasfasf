/* Werkzeuge (Electron): Notfall-Kapsel (Seite mit Bild einkapseln, Liste, offline öffnen, löschen), Seiten-Archäologe
   (404 → Angebot, Klick öffnet den Archiv-Stand, kein automatisches Umleiten, Inkognito ohne Angebot), Temp-Mail (Adresse,
   Mail kommt an, lesen, Link öffnet Tab, löschen), Notstrom-Modus (Test-Befehl, Drahtgitter-Look).
   Eigener Server auf 8789: Testseiten, mail.tm-Nachbau (/tm) und Wayback-Nachbau (/wb). */
const { _electron } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const APP = path.resolve(__dirname, '..', '..');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const B = 'http://127.0.0.1:8789';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#ff7ae6"/></svg>';

/* mail.tm-Nachbau: ein Konto, eine Mail mit Bestätigungslink kommt 1 s nach dem Anlegen */
const TM = { acc: null, msgs: [], deleted: 0 };
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, B);
  let body = ''; q.on('data', d => { body += d; });
  q.on('end', () => {
    const json = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    const p = u.pathname;
    if (p === '/page') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end('<!doctype html><title>Kapsel-Seite</title><h1 id="h">Wichtiger Text</h1><img id="pic" src="/pic.svg" width="200" height="100">'); }
    if (p === '/pic.svg') { r.setHeader('content-type', 'image/svg+xml'); return r.end(SVG); }
    if (p === '/gone') { r.writeHead(404, { 'content-type': 'text/html' }); return r.end('<!doctype html><title>404</title><h1>Nicht gefunden</h1>'); }
    if (p === '/link') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end('<!doctype html><title>Bestätigt</title><h1>Danke!</h1>'); }
    /* Wayback */
    if (p === '/wb/cdx/search/cdx') return json(/gone/.test(u.searchParams.get('url')) ? [['timestamp'], ['20210315093000']] : []);
    if (p.startsWith('/wb/web/')) { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end('<!doctype html><title>Archiv-Stand</title><h1>So sah es 2021 aus</h1>'); }
    /* mail.tm */
    const auth = q.headers.authorization === 'Bearer tok-1';
    if (p === '/tm/domains') return json({ 'hydra:member': [{ domain: 'wegwerf.test', isActive: true }] });
    if (p === '/tm/accounts' && q.method === 'POST') {
      const b = JSON.parse(body); TM.acc = { id: 'acc1', address: b.address, password: b.password }; TM.msgs = [];
      setTimeout(() => TM.msgs.push({ id: 'm1', from: { name: 'Shop', address: 'noreply@shop.test' }, subject: 'Bitte bestätigen', intro: 'Klick auf den Link', createdAt: new Date().toISOString(), seen: false,
        text: 'Hallo!\nBitte bestätige deine Adresse: ' + B + '/link?c=42\nDanke', html: ['<p>Hallo <a href="' + B + '/link?c=42">bestätigen</a></p>'] }), 1000);
      return json({ id: 'acc1', address: b.address }, 201);
    }
    if (p === '/tm/token' && q.method === 'POST') { const b = JSON.parse(body); return TM.acc && b.password === TM.acc.password ? json({ token: 'tok-1' }) : json({ message: 'nein' }, 401); }
    if (!auth && p.startsWith('/tm/')) return json({ message: 'unauth' }, 401);
    if (p === '/tm/messages') return json({ 'hydra:member': TM.msgs.map(({ text, html, ...m }) => m) });
    if (p === '/tm/messages/m1') { TM.msgs[0].seen = true; return json(TM.msgs[0]); }
    if (p === '/tm/accounts/acc1' && q.method === 'DELETE') { TM.deleted++; TM.acc = null; r.writeHead(204); return r.end(); }
    r.writeHead(404); r.end();
  });
}).listen(8789);

(async () => {
  const ud = path.join(require('os').homedir(), '.config', 'dulidan-web');
  try { fs.unlinkSync(path.join(ud, 'tempmail.json')); } catch {}
  try { fs.rmSync(path.join(ud, 'capsule'), { recursive: true }); } catch {}
  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'],
    env: { ...process.env, DW_TMAIL_BASE: B + '/tm', DW_WAYBACK_BASE: B + '/wb' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  const go = async url => { await page.click('#omniInput'); await page.fill('#omniInput', url); await page.keyboard.press('Enter'); };
  const pal = async name => { await page.keyboard.press('Control+K'); await wait(450); await page.keyboard.type(name); await wait(400); await page.locator('.pal-item').filter({ hasText: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click(); await wait(600); };
  const W = (re, fn, arg) => app.evaluate(({ BrowserWindow }, [re, fn, arg]) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && new RegExp(re).test(c.webContents.getURL())); if (!v) return 'KEIN TAB'; return new Function('wc', 'arg', 'require', fn)(v.webContents, arg, process.mainModule.require); }, [re, fn, arg]);
  const urls = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.filter(c => c.webContents).map(c => c.webContents.getURL()));

  /* ---- Notfall-Kapsel ---- */
  await go(B + '/page'); await wait(2500);
  await page.click('#btnCapsule'); await wait(700);
  await page.click('#capSaveBtn'); await wait(2500);
  ok(await page.locator('.cap-item').count() === 1, 'Kapsel in der Liste');
  ok(await page.locator('.cap-item img').count() === 1, 'Kapsel hat ein Vorschaubild');
  const files = fs.readdirSync(path.join(ud, 'capsule'));
  const mh = files.find(f => f.endsWith('.mhtml'));
  ok(mh && fs.readFileSync(path.join(ud, 'capsule', mh), 'utf8').includes('image/svg+xml'), 'MHTML enthält das Bild');
  await page.screenshot({ path: 'tools-capsule.png' });
  srv.close();   /* „offline“: der Server ist weg, die Kapsel muss trotzdem gehen */
  await page.locator('.cap-item .btn', { hasText: 'Offline öffnen' }).click(); await wait(3000);
  const capUrl = (await urls()).find(u => u.endsWith('.mhtml'));
  ok(!!capUrl, 'Kapsel als Tab geöffnet: ' + capUrl);
  /* MHTML-Seiten laufen ohne Skripte: Titel und Pixel prüfen (rosa Bild) */
  const st = capUrl ? await W('\\.mhtml$', "return wc.capturePage().then(i => { const b = i.toBitmap(), w = i.getSize().width; let pink = 0; for (let y = 60; y < 260; y += 4) for (let x = 0; x < 260; x += 4) { const k = (y * w + x) * 4; if (b[k + 2] > 240 && b[k + 1] < 150 && b[k] > 200) pink++; } return [wc.getTitle(), pink]; })") : [];
  ok(st[0] === 'Kapsel-Seite' && st[1] > 100, 'Offline lesbar, Bild da: ' + JSON.stringify(st));
  srv.listen(8789); await wait(300);
  await page.click('#btnCapsule'); await wait(700);
  await page.locator('.cap-item .btn', { hasText: 'Löschen' }).click(); await wait(800);
  ok(await page.locator('.cap-item').count() === 0 && !fs.readdirSync(path.join(ud, 'capsule')).some(f => f.endsWith('.mhtml')), 'Kapsel gelöscht (auch die Datei)');
  await page.keyboard.press('Escape'); await wait(500);

  /* ---- Seiten-Archäologe ---- */
  await go(B + '/gone'); await wait(3000);
  ok(await page.isVisible('#btnArch'), 'Bei 404 erscheint das Archiv-Angebot');
  ok(/15\.03\.2021/.test(await page.textContent('#btnArch')), 'Mit Datum des Archiv-Stands: ' + await page.textContent('#btnArch'));
  ok((await urls()).some(u => u.endsWith('/gone')), 'Kein automatisches Umleiten');
  await page.screenshot({ path: 'tools-arch.png' });
  await page.click('#btnArch'); await wait(3000);
  ok((await urls()).some(u => u.includes('/wb/web/20210315093000/')), 'Klick öffnet den Archiv-Stand');
  await go(B + '/page'); await wait(2500);
  ok(!(await page.isVisible('#btnArch')), 'Auf einer normalen Seite kein Angebot');

  /* ---- Temp-Mail ---- */
  await page.click('#btnMail'); await wait(700);
  await page.click('#mailNew'); await wait(1500);
  const addr = await page.textContent('#mailAddr');
  ok(/^dw[0-9a-f]{10}@wegwerf\.test$/.test(addr), 'Wegwerf-Adresse erzeugt: ' + addr);
  await page.waitForSelector('#mailList li', { timeout: 15000 }).catch(() => {});
  ok(await page.locator('#mailList li.new').count() === 1, 'Mail kommt an (ungelesen)');
  await page.screenshot({ path: 'tools-mail.png' });
  await page.click('#mailList li'); await wait(1000);
  ok(/bestätige deine Adresse/.test(await page.textContent('#mailText')), 'Mail lesbar');
  ok(await page.locator('.tm-link').count() === 1, 'Link aus der Mail als Knopf (kein automatisches Öffnen)');
  ok(!(await urls()).some(u => u.includes('/link')), 'Link wurde nicht von selbst geöffnet');
  await page.click('.tm-link'); await wait(2500);
  ok((await urls()).some(u => u.includes('/link?c=42')), 'Klick öffnet den Link in einem Tab');
  ok(fs.existsSync(path.join(ud, 'tempmail.json')), 'Adresse bleibt nach Neustart (gespeichert)');
  await page.click('#btnMail'); await wait(700);
  await page.locator('#mailBody .btn', { hasText: 'Löschen' }).click(); await wait(1000);
  ok(TM.deleted === 1 && !fs.existsSync(path.join(ud, 'tempmail.json')) && await page.isVisible('#mailNew'), 'Adresse gelöscht (auch bei mail.tm)');
  await page.keyboard.press('Escape'); await wait(400);

  /* ---- Notstrom ---- */
  await pal('Notstrom-Modus testen (20 s)'); await wait(800);
  ok(await page.evaluate(() => document.documentElement.classList.contains('overdrive') && document.documentElement.dataset.anim === 'aus'), 'Notstrom an: Effekte aus');
  ok(await page.isVisible('#odTag'), 'Notstrom-Schild sichtbar: ' + await page.textContent('#odTag'));
  await page.screenshot({ path: 'tools-overdrive.png' });

  ok(!errs.length, 'Fehler: ' + (errs.join(' | ') || 'keine'));
  await app.close(); srv.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e); process.exit(1); });
