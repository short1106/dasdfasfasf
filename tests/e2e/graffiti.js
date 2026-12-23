/* Graffiti-Gästebuch (Electron gegen den Supabase-Nachbau, „Max“ als zweites Konto in Node):
   Max sprüht Notiz + Easter Egg + Bewertung auf long.html → Lea (App) schaltet die Ebene an, sieht beides im Tab und im Panel,
   bewertet, sprüht selbst (Platz im Tab klicken, Text, Strg+Enter), Server bekommt nur den Hash, Easter Egg finden, löschen, Ebene aus = weg.
   Braucht: tests/fixtures/supabase-mock.js (8795), 8765 (site). */
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const R = require('../../shared/together/room.js');
const APP = path.resolve(__dirname, '..', '..');
const SUPA = 'http://127.0.0.1:8795', URL_ = 'http://127.0.0.1:8765/long.html';
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FEHLER ') + m); if (!c) fails++; };
const PAGE = crypto.createHash('sha256').update('dulidan-graffiti:' + R.urlKey(URL_)).digest('hex');
async function rest(method, p, body, token) {
  const r = await fetch(SUPA + p, { method, headers: { apikey: 'test', 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
}
const write = (T, kind, body, x, y, stars) => rest('POST', '/rest/v1/rpc/dulidan_graffiti_schreiben', { p_page: PAGE, p_kind: kind, p_body: body, p_x: x, p_y: y, p_stars: stars || null, p_vis: 'alle' }, T);

(async () => {
  const cfg = path.join(os.homedir(), '.config', 'dulidan-web');
  for (const f of ['account.json', 'friends.json']) try { fs.rmSync(path.join(cfg, f), { force: true }); } catch {}
  const max = await rest('POST', '/auth/v1/signup', { email: 'maxg' + Date.now() + '@dulidan.test', password: 'x', data: { name: 'Max' } });
  const MT = max.access_token;
  ok((await write(MT, 'note', 'Max war hier! Geiler Artikel.', 0.3, 0.04)).ok, 'Max sprüht Notiz');
  ok((await write(MT, 'egg', 'Du hast mein Ei gefunden', 0.6, 0.03)).ok, 'Max versteckt Easter Egg');
  ok((await write(MT, 'rate', '', 0, 0, 4)).ok, 'Max bewertet mit 4');

  const app = await _electron.launch({ executablePath: APP + '/node_modules/electron/dist/electron', args: [APP, '--no-sandbox', '--enable-unsafe-swiftshader'],
    env: { ...process.env, DW_SUPA_BASE: SUPA, DW_SYNC_EVERY: '60000', DW_GRAFFITI_POLL: '300' } });
  const page = await app.firstWindow();
  const errs = []; page.on('pageerror', e => errs.push('UI ' + e.message));
  await wait(1500); await page.keyboard.press('Escape'); await wait(2500);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('dw_settings') || '{}'); s.graffiti = false; localStorage.setItem('dw_settings', JSON.stringify(s)); });
  const view = fn => app.evaluate(({ BrowserWindow }, fn) => { const v = BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && (c.webContents.getURL().includes('long.html') || (c.getVisible() && !c.webContents.getURL().includes('dulidan:')) )) || BrowserWindow.getAllWindows().find(w => !w.getParentWindow()).contentView.children.find(c => c.webContents && c.getVisible()); return v ? new Function('wc', fn)(v.webContents) : 'NO VIEW'; }, fn);
  const gjs = code => view(`return wc.executeJavaScriptInIsolatedWorld(1342, [{ code: ${JSON.stringify(code)} }])`);
  const body = () => page.evaluate(() => document.getElementById('gfBody').textContent);

  /* Anmelden als Lea */
  await page.click('#btnAccount');
  const EM = 'leag' + Date.now() + '@dulidan.test';
  for (let k = 0; k < 20; k++) {
    await wait(500);
    const r = await view(`return wc.getURL().includes('account') ? wc.executeJavaScript("(()=>{const f=document.getElementById('fName'); if(!f) return 'warte'; document.querySelector('[data-mode=register]').click(); f.value='Lea'; document.getElementById('fEmail').value='${EM}'; document.getElementById('fPw').value='Graffiti-2026!'; document.getElementById('fPw2').value='Graffiti-2026!'; document.getElementById('authGo').click(); return 'ok'})()").catch(() => 'warte') : 'warte'`);
    if (r === 'ok') break;
  }
  for (let k = 0; k < 30; k++) { await wait(500); const st = await page.evaluate(() => window.dulidan.graffiti('state')); if (st.signedIn) break; if (k === 29) console.log('Anmeldung hängt:', await view(`return wc.getURL() + ' | ' + 1`)); }
  await page.keyboard.press('Control+L'); await page.keyboard.type(URL_); await page.keyboard.press('Enter'); await wait(3000);
  ok((await gjs("window.__dwG ? 'da' : 'weg'")) === 'weg', 'Ebene aus: nichts im Tab');
  await page.click('#btnGraffiti'); await wait(900);
  { const b0 = await body(); ok(/Ebene ist aus/.test(b0), 'Panel: Ebene aus' + (/Ebene ist aus/.test(b0) ? '' : ' → ' + b0.slice(0, 200))); }
  await page.click('#gfToggle'); await wait(2500);
  ok((await gjs('__dwG.count()')) === '1:1', 'Ebene an: 1 Notiz + 1 Easter Egg im Tab (' + await gjs('__dwG.count()') + ')');
  const b1 = await body();
  ok(/Max war hier/.test(b1) && /Ø 4,0 ★ von 1/.test(b1) && /1 VERSTECKTE EASTER EGG/.test(b1), 'Panel: Notiz, Bewertung, Easter-Egg-Hinweis');
  await page.click('#gfStars button:nth-child(5)'); await wait(1500);
  ok(/Ø 4,5 ★ von 2/.test(await body()) && /deine: 5/.test(await body()), 'Bewertet mit 5 → Ø 4,5 von 2');
  await page.screenshot({ path: 'graffiti-panel.png' });
  /* Selbst sprühen: Platz im Tab klicken, Text, Strg+Enter */
  await page.click('#gfSpray'); await wait(1200);
  await view(`wc.focus(); wc.sendInputEvent({ type: 'mouseMove', x: 500, y: 220 }); wc.sendInputEvent({ type: 'mouseDown', x: 500, y: 220, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: 500, y: 220, button: 'left', clickCount: 1 }); return 1`);
  await wait(700);
  await view(`wc.insertText('Lea sprüht Neon'); return 1`); await wait(300);
  const shot = await view(`return wc.capturePage().then(i => i.toPNG().toString('base64'))`);
  fs.writeFileSync('graffiti-editor.png', Buffer.from(shot, 'base64'));
  await view(`wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers: ['control'] }); return 1`);
  await wait(2500);
  const all = await (await fetch(SUPA + '/__graffiti')).json();
  const mine = all.find(g => g.body === 'Lea sprüht Neon');
  ok(!!mine && mine.page === PAGE && !JSON.stringify(all).includes('long.html') && mine.x > 0 && mine.y > 0, 'Server hat Leas Notiz, nur mit Hash (x ' + (mine && mine.x.toFixed(2)) + ', y ' + (mine && mine.y.toFixed(3)) + ')');
  ok((await gjs('__dwG.count()')) === '2:1', 'Tab zeigt jetzt 2 Notizen');
  const seen = await rest('POST', '/rest/v1/rpc/dulidan_graffiti_holen', { p_bucket: PAGE.slice(0, 4) }, MT);
  ok(Array.isArray(seen) && seen.some(g => g.body === 'Lea sprüht Neon' && g.name === 'Lea'), 'Max sieht Leas Notiz');
  /* Easter Egg finden: Maus nah ran, klicken */
  const [ex, ey] = JSON.parse(await view(`return wc.executeJavaScript('JSON.stringify([0.6 * Math.max(document.documentElement.scrollWidth, innerWidth) - scrollX, 0.03 * Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, innerHeight) - scrollY])')`));
  await view(`wc.sendInputEvent({ type: 'mouseMove', x: ${Math.round(ex)}, y: ${Math.round(ey)} }); wc.sendInputEvent({ type: 'mouseDown', x: ${Math.round(ex)}, y: ${Math.round(ey)}, button: 'left', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: ${Math.round(ex)}, y: ${Math.round(ey)}, button: 'left', clickCount: 1 }); return 1`);
  await wait(1200);
  ok(/Easter Egg gefunden/.test(await page.evaluate(() => document.body.innerText)), 'Easter Egg gefunden → Meldung');
  const shot2 = await view(`return wc.capturePage().then(i => i.toPNG().toString('base64'))`);
  fs.writeFileSync('graffiti-page.png', Buffer.from(shot2, 'base64'));
  /* Löschen eigener Notiz */
  const r = await page.evaluate(id => window.dulidan.graffiti('del', id), mine && mine.id); await wait(800);
  ok(r && r.notes.length === 1 && (await gjs('__dwG.count()')) === '1:1', 'Eigene Notiz gelöscht');
  /* Ebene aus → weg */
  await page.click('#btnGraffiti'); await wait(900);
  await page.click('#gfToggle'); await wait(1200);
  ok((await gjs("window.__dwG && __dwG.count()")) === '0:0' || (await gjs("document.querySelector('dulidan-graffiti') ? 'da' : 'weg'")) === 'weg', 'Ebene aus: Graffiti weg');
  ok(!(await view(`return wc.executeJavaScript("!!document.querySelector('dulidan-graffiti')")`)), 'Seite selbst sieht nur noch nichts');
  ok(!errs.length, 'Fehler UI: ' + (errs.join(' | ') || 'keine'));
  await app.close();
  console.log(fails ? `\n${fails} FEHLER` : '\nALLES OK');
  process.exit(fails ? 1 : 0);
})();
