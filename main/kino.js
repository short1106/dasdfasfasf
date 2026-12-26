/* Dulidan Web · main/kino.js – Kino-Saal 3D: setzt main/kino-page.js in den aktiven Tab (isolierte Welt 1346), hält die
   Mitglieder des Zusammen-Raums aktuell und verteilt Popcorn als Spiel-Nachricht (g.kino) an alle im Raum.
   Gleichtakt des Videos macht weiter der Zusammen-Agent. Aufbau: start · Abfrage (drain, Mitglieder, Tab gewechselt?) · onGame */
const fs = require('fs'), path = require('path');
const WORLD = 1346;
let O = null, wc = null, pollT = 0, memT = 0, code = '';
const run = (w, c, gesture) => w.executeJavaScriptInIsolatedWorld(WORLD, [{ code: c }], !!gesture).catch(() => null);

function init(o) { O = o; }
async function members() {
  const s = await O.together('state');
  const list = s && s.status === 'live' ? s.members.map(m => ({ name: m.name, color: m.color, me: m.me })) : [{ name: O.me().name, color: O.me().color, me: true }];
  if (wc && !wc.isDestroyed()) run(wc, 'window.__dwK && __dwK.members(' + JSON.stringify(list) + ')');
}
async function start(t) {
  if (!t || !t.view || t.view.webContents.isDestroyed() || !/^https?:/i.test(t.view.webContents.getURL())) return { ok: false, error: 'Öffne zuerst eine Seite mit einem Video' };
  stop();
  wc = t.view.webContents;
  code = code || fs.readFileSync(path.join(__dirname, 'kino-page.js'), 'utf8');
  /* Nutzer-Geste: sonst verweigert die Seite das Vollbild */
  await run(wc, code, true);
  const has = await run(wc, "!!document.querySelector('video')");
  await members();
  O.game({ kino: { open: 1 } });
  const myWc = wc;
  pollT = setInterval(async () => {
    if (myWc !== wc) return;
    const act = O.active();
    if (!act || !act.view || act.view.webContents !== wc || wc.isDestroyed()) return stop();
    const s = await run(wc, "window.__dwK ? __dwK.drain() : '[{\"exit\":1}]'");
    if (s == null) return stop();   /* Seite neu geladen: Ebene weg */
    for (const e of s ? JSON.parse(s) : []) {
      if (e.exit) return stop(true);
      if (e.pop) O.game({ kino: { pop: Math.min(30, e.pop | 0) } });
    }
  }, Number(process.env.DW_KINO_POLL) || 150);
  memT = setInterval(members, 2500);
  O.ui('kino-state', { on: true });
  return { ok: true, video: !!has };
}
function stop(already) {
  clearInterval(pollT); clearInterval(memT); pollT = memT = 0;
  if (wc && !wc.isDestroyed() && !already) run(wc, 'window.__dwK && __dwK.stop()');
  if (wc) O.ui('kino-state', { on: false });
  wc = null;
}
/* Nachricht eines anderen im Raum */
function onGame(f, g) {
  if (g.pop && wc && !wc.isDestroyed()) run(wc, 'window.__dwK && __dwK.pop(' + JSON.stringify({ name: String(f.n || ''), color: String(f.c || ''), n: Math.min(30, g.pop | 0) }) + ')');
  else if (g.open && !wc) O.ui('kino-invite', { name: String(f.n || 'Jemand') });
}
const active = () => !!wc;
module.exports = { init, start, stop, onGame, active };
