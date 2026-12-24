/* Dulidan Web · Test Handy-Fernbedienung, Handy-Seite (shared/remote/) im Pixel-Format, Chromium
   Brücke DwR nachgebaut, der PC ist ein Node-Link gegen den Realtime-Nachbau (8793).
   Prüft: ohne Konto → Anmelden-Hinweis · mit Konto findet den PC von selbst · Tabs + Medien vom PC · Tab antippen · Touchpad
   (Wischen = Zeiger, Tippen = Klick, lange = Rechtsklick, zwei Finger = Scrollen) · Adresse · Tippen · Mediaknöpfe · PC weg → Suche. */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const L = require('../../shared/remote/link.js');
const SHARED = path.resolve(__dirname, '..', '..', 'shared'), OUT = path.join(__dirname, '..', 'out', 'mobileremote');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (n, c) => { console.log((c ? 'OK   ' : 'FEHL ') + n); if (!c) fails++; };
const MIME = { html: 'text/html', css: 'text/css', js: 'text/javascript', woff2: 'font/woff2' };
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const rk = crypto.randomBytes(32).toString('hex');
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests'] });
  const mkCtx = async (signed) => {
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.route('https://dulidan.search/**', r => {
      const f = new URL(r.request().url()).pathname.slice(1), file = path.join(SHARED, f);
      if (!/^(remote|search\/fonts)\//.test(f) || !fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
      r.fulfill({ contentType: MIME[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(file) });
    });
    await ctx.addInitScript(([signed, rk]) => {
      window.__calls = [];
      window.DwR = { me: () => JSON.stringify({ signedIn: signed, key: 'handyX', name: 'Lea', device: 'Pixel 9' }), config: () => JSON.stringify({ url: 'http://127.0.0.1:8793', key: 'test' }),
        key: () => (signed ? rk : ''), haptic: () => {}, toast: m => __calls.push('toast:' + m), close: () => __calls.push('close'), openAccount: () => __calls.push('account') };
    }, [signed, rk]);
    return ctx;
  };
  /* Ohne Konto */
  const c0 = await mkCtx(false), p0 = await c0.newPage();
  await p0.goto('https://dulidan.search/remote/index.html?top=24&bot=16'); await wait(800);
  check('Ohne Konto: Hinweis + Anmelden', /Dulidan-Konto/.test(await p0.textContent('#body')));
  await p0.tap('.btn'); check('Anmelden-Knopf öffnet das Konto', (await p0.evaluate(() => __calls)).includes('account'));
  await c0.close();

  /* PC als Node-Link */
  const cmds = [];
  let tabs = [{ id: 1, title: 'YouTube – Neon Nights', host: 'youtube.com', active: true }, { id: 2, title: 'Dulidan Maps', host: 'app', active: false }, { id: 3, title: 'Inkognito-Tab', host: '', inco: true }];
  const pc = L.createLink({ url: 'http://127.0.0.1:8793', key: 'test', WS: WebSocket, rk, me: { key: 'pcA', name: 'Lea-PC', role: 'pc', platform: 'windows' },
    onMsg: (f, m) => { cmds.push(m); if (m.c === 'hello' || m.c === 'tab') { if (m.c === 'tab') tabs = tabs.map(t => ({ ...t, active: t.id === m.id })); pc.send('', { c: 'state', s: { tabs, media: { paused: false, t: 75, d: 212, vol: 0.8 } } }); } },
    onPeers: () => {}, onStatus: () => {} });
  await pc.start(); await wait(400);

  const c1 = await mkCtx(true), p = await c1.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('https://dulidan.search/remote/index.html?top=24&bot=16');
  for (let i = 0; i < 40 && !(await p.$('#pad')); i++) await wait(150);
  check('Findet den PC von selbst und zeigt die Fernbedienung', !!(await p.$('#pad')));
  await wait(900);
  check('Status VERBUNDEN', /VERBUNDEN/.test(await p.textContent('#st')));
  check('Tabs vom PC als Chips: ' + await p.evaluate(() => document.body.dataset.tabs), (await p.evaluate(() => document.body.dataset.tabs)) === '3');
  check('Jetzt läuft: ' + await p.textContent('#nowT') + ' · ' + await p.textContent('#nowH'), /Neon Nights/.test(await p.textContent('#nowT')) && /1:15 \/ 3:32/.test(await p.textContent('#nowH')));
  await p.screenshot({ path: path.join(OUT, '1-fernbedienung.png') });
  await p.tap('.chip:nth-child(2)'); await wait(700);
  check('Tab antippen → Befehl tab 2', cmds.some(m => m.c === 'tab' && m.id === 2) && /Dulidan Maps/.test(await p.textContent('#nowT')));
  await p.tap('.chip:nth-child(1) i'); await wait(400);
  check('✕ am Chip → Tab schließen', cmds.some(m => m.c === 'close' && m.id === 1));

  /* Touchpad über CDP-Touch (echte Touch-Ereignisse) */
  const cdp = await c1.newCDPSession(p);
  const pad = await p.evaluate(() => { const r = document.getElementById('pad').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  cmds.length = 0;
  await touch('touchStart', [[pad.x, pad.y]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[pad.x + i * 10, pad.y + i * 5]]); await wait(20); }
  await touch('touchEnd', []); await wait(300);
  const mv = cmds.filter(m => m.c === 'move'), sx = mv.reduce((a, m) => a + m.dx, 0), sy = mv.reduce((a, m) => a + m.dy, 0);
  check(`Wischen → Zeiger bewegt (${mv.length} Nachrichten, Σ ${sx}/${sy})`, mv.length >= 1 && mv.length <= 6 && sx > 80 && sy > 40 && !cmds.some(m => m.c === 'click'));
  cmds.length = 0;
  await touch('touchStart', [[pad.x, pad.y]]); await wait(60); await touch('touchEnd', []); await wait(300);
  check('Tippen → Linksklick', cmds.some(m => m.c === 'click' && m.b === 'left'));
  cmds.length = 0;
  await touch('touchStart', [[pad.x, pad.y]]); await wait(750); await touch('touchEnd', []); await wait(300);
  check('Lange drücken → Rechtsklick', cmds.some(m => m.c === 'click' && m.b === 'right') && !cmds.some(m => m.b === 'left'));
  cmds.length = 0;
  await touch('touchStart', [[pad.x, pad.y], [pad.x + 60, pad.y]]);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [[pad.x, pad.y - i * 15], [pad.x + 60, pad.y - i * 15]]); await wait(20); }
  await touch('touchEnd', []); await wait(300);
  const sc = cmds.filter(m => m.c === 'scroll');
  check('Zwei Finger hoch → Scrollen (' + sc.reduce((a, m) => a + m.dy, 0) + ')', sc.length >= 1 && sc.reduce((a, m) => a + m.dy, 0) < -100 && !cmds.some(m => m.c === 'move'));

  /* Adresse, Tippen, Knöpfe */
  cmds.length = 0;
  await p.fill('#q', 'katzen videos'); await p.press('#q', 'Enter'); await wait(400);
  check('Suche am PC öffnen', cmds.some(m => m.c === 'go' && m.q === 'katzen videos'));
  await p.focus('#kb'); await p.keyboard.type('Hi!'); await p.keyboard.press('Enter'); await wait(400);
  check('Tippen geht als Zeichen raus: ' + cmds.filter(m => m.c === 'type').map(m => m.s).join(''), cmds.filter(m => m.c === 'type').map(m => m.s).join('') === 'Hi!' && cmds.some(m => m.c === 'key' && m.k === 'enter'));
  await p.tap('#play'); await wait(300);
  await p.tap('.now .row .k:nth-child(4)'); await wait(300);
  check('Play/Pause und +10', cmds.some(m => m.c === 'media' && m.a === 'toggle') && cmds.some(m => m.c === 'media' && m.a === 'seek' && m.v === 10));
  await p.tap('.body > .row .k:nth-child(1)'); await wait(300);
  check('Zurück-Knopf', cmds.some(m => m.c === 'back'));
  await p.screenshot({ path: path.join(OUT, '2-touchpad.png') });

  /* PC geht offline */
  pc.stop(); await wait(1500);
  check('PC weg → wieder Suche', !(await p.$('#pad')) && /Suche deinen PC/.test(await p.textContent('#body')));
  await p.screenshot({ path: path.join(OUT, '3-suche.png') });
  console.log('Fehler:', errs.join(' | ') || 'keine');
  await b.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e); process.exit(1); });
