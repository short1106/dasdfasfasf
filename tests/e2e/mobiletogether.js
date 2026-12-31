/* „Zusammen surfen“ am Handy (wie in der APK: shared/together/ unter https://dulidan.search/together/, Brücke DwT nachgebaut)
   gegen den Realtime-Nachbau (8793) mit einem PC als Node-Hub. Prüft: Anmelde-Hinweis, Beitreten per Code, Liste,
   Ereignisse aus dem Tab → PC, PC-Zeiger/Video → toTab, Folgen → nav, Verlassen. Dazu agent.js in einer Handy-Seite (Touch). */
const { chromium, devices } = require('playwright');
const path = require('path'), fs = require('fs');
const R0 = require('../../shared/together/room.js');
const SHARED = path.resolve(__dirname, '..', '..', 'shared'), OUT = path.join(__dirname, '..', 'out', 'together');
const RT = 'http://127.0.0.1:8793';
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (n, c, x = '') => { console.log((c ? 'OK   ' : 'FEHL ') + n + (x ? '  ' + x : '')); if (!c) fails++; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  /* Lokaler Nachbau: Chromium sperrt sonst den Weg von einer öffentlichen Seite ins lokale Netz */
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests'] });
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route('https://dulidan.search/**', r => {
    const f = path.join(SHARED, new URL(r.request().url()).pathname);
    if (!f.startsWith(SHARED) || !fs.existsSync(f)) return r.fulfill({ status: 404 });
    return r.fulfill({ path: f });
  });
  /* Brücke wie MainActivity.TgBridge */
  let signed = false;
  const calls = { toTab: [], nav: [], state: [], hide: 0, toast: [] };
  await ctx.exposeBinding('__bridge', (s, op, a) => {
    if (op === 'toTab') calls.toTab.push(...JSON.parse(a));
    else if (op === 'nav') calls.nav.push(a);
    else if (op === 'state') calls.state.push(JSON.parse(a));
    else if (op === 'hide') calls.hide++;
    else if (op === 'toast') calls.toast.push(a);
  });
  await ctx.addInitScript(([rt, signedIn]) => {
    window.DwT = {
      me: () => JSON.stringify({ signedIn: window.__signed !== undefined ? window.__signed : signedIn, key: 'handy-1', name: 'Max', role: '' }),
      config: () => JSON.stringify({ url: rt, key: 'test' }),
      toTab: j => __bridge('toTab', j), nav: u => __bridge('nav', u), state: j => __bridge('state', j),
      hide: () => __bridge('hide'), haptic: () => {}, toast: t => __bridge('toast', t), openAccount: () => __bridge('acc')
    };
  }, [RT, false]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('https://dulidan.search/together/index.html?top=24&bot=16&anim=episch'); await wait(800);
  check('Ohne Konto: Anmelden', await p.evaluate(() => !!document.getElementById('acc')));
  await p.screenshot({ path: path.join(OUT, 'handy-0-anmelden.png') });
  await p.evaluate(() => { window.__signed = true; dwShow(); });
  await wait(300);
  await p.screenshot({ path: path.join(OUT, 'handy-1-lobby.png') });

  /* PC erstellt den Raum */
  const pc = { got: [], st: null };
  pc.hub = R0.createHub({ url: RT, key: 'test', WS: WebSocket, me: { key: 'pc-1', uid: '', name: 'Lea', role: 'dev', platform: 'pc' },
    inject: x => pc.got.push(...x), navigate: () => {}, emit: s => { pc.st = s; } });
  pc.hub.setTab({ url: 'https://www.youtube.com/watch?v=abc', title: 'Song' });
  const code = pc.hub.create();

  /* Falscher Code → Meldung, dann richtiger Code */
  await p.fill('#codeIn', 'abc'); await p.click('#join'); await wait(200);
  check('Kurzer Code → Hinweis', (await p.textContent('#err')).includes('7 Zeichen'));
  await p.evaluate(() => dwTab({ url: 'https://m.youtube.com/watch?v=abc', title: 'Song' }));
  await p.fill('#codeIn', code.toLowerCase()); await p.click('#join');
  await wait(2000);
  const list = await p.evaluate(() => [...document.querySelectorAll('.m')].map(m => m.textContent).join(' | '));
  check('Handy sieht PC auf gleicher Seite', /Lea.*PC.*DEV.*HIER/.test(list), list);
  check('Code angezeigt', (await p.textContent('#code')) === R0.fmtCode(code));
  check('App weiß: im Raum', calls.state.some(s => s.live));
  check('PC sieht Handy', pc.st.members.some(m => m.name === 'Max' && m.platform === 'android' && m.same));
  await p.screenshot({ path: path.join(OUT, 'handy-2-raum.png') });

  /* Tab-Ereignisse (wie aus __dwT.drain()) → PC */
  await p.evaluate(() => dwFromTab(JSON.stringify([{ k: 'cur', x: 0.2, y: 0.3, tap: 1 }, { k: 'vid', a: 'pause', t: 12 }])));
  await wait(900);
  check('Tipp + Pause kommen am PC an', pc.got.some(m => m.k === 'cur' && m.tap && m.n === 'Max') && pc.got.some(m => m.k === 'vid' && m.a === 'pause'));
  /* PC → toTab */
  pc.hub.fromTab([{ k: 'vid', a: 'play', t: 20 }]); pc.hub.react('💜');
  await wait(900);
  check('PC-Video + Reaktion gehen an den Tab', calls.toTab.some(m => m.k === 'vid' && m.a === 'play') && calls.toTab.some(m => m.k === 'react' && m.e === '💜'));
  /* Folgen */
  await p.click('.m:not(.fol) .follow'); await wait(300);
  check('Folgen schließt die Ebene', calls.hide > 0);
  pc.hub.setTab({ url: 'https://de.wikipedia.org/wiki/Neon', title: 'Neon' });
  await wait(1200);
  check('Folgen öffnet PC-Seite', calls.nav.includes('https://de.wikipedia.org/wiki/Neon'), calls.nav.join(','));
  check('Meldung „Lea ist da“ o. Ä. kam als Toast', calls.toast.length > 0, calls.toast.join(' / '));
  await p.evaluate(() => dwShow()); await wait(200);
  await p.screenshot({ path: path.join(OUT, 'handy-3-folgen.png') });
  /* Verlassen */
  await p.click('#leave'); await wait(1200);
  check('Verlassen: PC merkt es', pc.st.members.length === 1);
  check('Verlassen: App weiß es', calls.state[calls.state.length - 1].live === false);
  pc.hub.leave();

  /* agent.js auf einer Handy-Seite: Tipp und Scroll werden gemeldet, fremder Zeiger erscheint */
  const t = await ctx.newPage();
  await t.setContent('<body style="margin:0;font:20px sans-serif"><h1>Seite</h1>' + '<p>Text Text Text</p>'.repeat(120) + '</body>');
  await t.addScriptTag({ path: path.join(SHARED, 'together', 'agent.js') });
  await t.evaluate(() => __dwT.start());
  await t.tap('h1'); await t.evaluate(() => scrollTo(0, 900)); await wait(400);
  const q = JSON.parse(await t.evaluate(() => __dwT.drain()) || '[]');
  check('Agent: Tipp + Scroll am Handy', q.some(m => m.k === 'cur' && m.tap) && q.some(m => m.k === 'scr'), JSON.stringify(q));
  await t.evaluate(() => __dwT.apply([{ k: 'cur', f: 'pc-1', n: 'Lea', c: '#7af3ff', x: 0.5, y: 0.35 }, { k: 'react', f: 'pc-1', n: 'Lea', c: '#7af3ff', e: '🔥', x: 0.5, y: 0.35, same: true }]));
  await wait(400);
  check('Agent: PC-Zeiger am Handy', await t.evaluate(() => document.querySelector('dulidan-together').dataset.cur === '1'));
  await t.screenshot({ path: path.join(OUT, 'handy-4-seite.png') });
  console.log('Fehler Seite:', errs.join(' | ') || 'keine');
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  await b.close();
  process.exit(fails ? 1 : 0);
})();
