'use strict';
/* Dulidan Web · main/graffiti.js – Graffiti-Gästebuch: unsichtbare Notizen, Bewertungen und Easter Eggs auf beliebigen Webseiten
   Aufbau: Seitenschlüssel (urlKey → SHA-256, nur der Hash geht an den Server) · Laden je Eimer (erste 4 Zeichen, 60 s Zwischenspeicher)
   · Agent im aktiven Tab (isolierte Welt 1342, Seite sieht nichts) · Sprühen (Platz + Text im Tab wählen) · Bewerten, Löschen, Melden
   Nur angemeldet, nie im Inkognito, Ebene standardmäßig aus. Server-Funktionen: supabase/schema.sql „Graffiti“. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const R = require('../shared/together/room.js');

const WORLD = 1342;
let opts = null, on = false, agent = '', cache = new Map(), cur = { wc: null, page: '', url: '', posts: [] }, pollT = 0, busy = false, lastErr = '';

const pageOf = url => { const k = R.urlKey(url); return k ? crypto.createHash('sha256').update('dulidan-graffiti:' + k).digest('hex') : ''; };
const run = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]).catch(() => null);
const usable = t => t && !t.incognito && t.view && !t.view.webContents.isDestroyed() && /^https?:/i.test(t.view.webContents.getURL());

async function bucket(b, fresh) {
  const c = cache.get(b);
  if (c && !fresh && Date.now() - c.t < 60000) return c.list;
  const r = await opts.account.rest('POST', '/rest/v1/rpc/dulidan_graffiti_holen', { body: { p_bucket: b } });
  const list = Array.isArray(r) ? r : [];
  cache.set(b, { t: Date.now(), list });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return list;
}
function summary() {
  const rates = cur.posts.filter(p => p.kind === 'rate');
  const mine = rates.find(p => p.mine);
  return {
    on, signedIn: !!opts.account.state().signedIn, page: !!cur.page, url: cur.url, error: lastErr,
    notes: cur.posts.filter(p => p.kind === 'note').map(p => ({ id: p.id, body: p.body, name: p.name, role: p.role, mine: p.mine, friend: p.friend, vis: p.vis, at: p.at })),
    eggs: cur.posts.filter(p => p.kind === 'egg').length,
    rating: rates.length ? { avg: rates.reduce((a, p) => a + p.stars, 0) / rates.length, n: rates.length, mine: mine ? mine.stars : 0 } : { avg: 0, n: 0, mine: 0 }
  };
}
const push = () => opts.ui('graffiti', { d: summary() });

/* Aktiver Tab geladen/gewechselt: Graffiti holen und einzeichnen */
async function refresh(fresh) {
  const t = opts.active();
  const wc = on && usable(t) && opts.account.state().signedIn ? t.view.webContents : null;
  if (cur.wc && cur.wc !== wc && !cur.wc.isDestroyed()) run(cur.wc, 'window.__dwG && __dwG.stop()');
  if (!wc) { cur = { wc: null, page: '', url: '', posts: [] }; clearInterval(pollT); pollT = 0; push(); return; }
  if (busy && wc === cur.wc) return;      /* Sprühen läuft: nicht neu einsetzen */
  const url = wc.getURL(), page = pageOf(url);
  cur.wc = wc; cur.url = url; cur.page = page;
  try { cur.posts = (await bucket(page.slice(0, 4), fresh)).filter(p => p.page === page); lastErr = ''; }
  catch (e) { cur.posts = []; lastErr = 'Graffiti-Server nicht erreichbar'; }
  if (wc !== cur.wc || wc.isDestroyed()) return;
  await run(wc, agent + `\n;window.__dwG.show(${JSON.stringify(cur.posts.filter(p => p.kind !== 'rate'))}); 1`);
  clearInterval(pollT);
  pollT = setInterval(poll, Number(process.env.DW_GRAFFITI_POLL) || 700);
  push();
}
/* Klicks auf Melden/Löschen im Tab abholen */
async function poll() {
  const wc = cur.wc;
  if (!wc || wc.isDestroyed() || busy) return;
  const s = await run(wc, "window.__dwG ? __dwG.drain() : ''");
  if (typeof s !== 'string' || !s) return;
  let list = [];
  try { list = JSON.parse(s); } catch {}
  for (const a of list.slice(0, 10)) {
    if (a.k === 'del') await api('del', a.id);
    else if (a.k === 'report') await api('report', a.id);
    else if (a.k === 'egg') opts.ui('graffiti-egg', { name: String(a.name || '').slice(0, 40) });
  }
}
let timer = 0;
function later() { clearTimeout(timer); timer = setTimeout(() => refresh(false), 350); }

async function api(op, arg) {
  const signed = !!opts.account.state().signedIn;
  if (op === 'state') return summary();
  if (op === 'cfg') { on = !!(arg && arg.on); later(); return summary(); }
  if (!signed) return { ...summary(), error: 'Melde dich zuerst mit deinem Dulidan-Konto an' };
  if (!cur.wc || !cur.page) return { ...summary(), error: 'Öffne zuerst eine Webseite (nicht inkognito)' };
  const wc = cur.wc, page = cur.page;
  try {
    if (op === 'spray') {
      busy = true;
      const r = await run(wc, `window.__dwG ? __dwG.pick(${JSON.stringify(String((arg && arg.kind) || 'note'))}) : null`);
      busy = false;
      if (!r || !String(r.body || '').trim()) return summary();
      const out = await opts.account.rest('POST', '/rest/v1/rpc/dulidan_graffiti_schreiben', { body: { p_page: page, p_kind: r.kind === 'egg' ? 'egg' : 'note', p_body: String(r.body).slice(0, 280), p_x: +r.x || 0, p_y: +r.y || 0, p_stars: null, p_vis: r.vis === 'freunde' ? 'freunde' : 'alle' } });
      if (out && out.ok === false) return { ...summary(), error: out.error };
    } else if (op === 'rate') {
      const n = Math.round(Number(arg));
      if (!(n >= 1 && n <= 5)) return summary();
      const out = await opts.account.rest('POST', '/rest/v1/rpc/dulidan_graffiti_schreiben', { body: { p_page: page, p_kind: 'rate', p_body: '', p_x: 0, p_y: 0, p_stars: n, p_vis: 'alle' } });
      if (out && out.ok === false) return { ...summary(), error: out.error };
    } else if (op === 'del') await opts.account.rest('POST', '/rest/v1/rpc/dulidan_graffiti_loeschen', { body: { p_id: Number(arg) } });
    else if (op === 'report') { await opts.account.rest('POST', '/rest/v1/rpc/dulidan_graffiti_melden', { body: { p_id: Number(arg) } }); opts.ui('graffiti-note', { text: 'Gemeldet. Ab 3 Meldungen ist es für alle weg.' }); }
    else if (op === 'focus') { await run(wc, `window.__dwG && __dwG.focus(${Number(arg)})`); return summary(); }
    else return summary();
  } catch (e) { busy = false; return { ...summary(), error: 'Graffiti-Server nicht erreichbar' }; }
  await refresh(true);
  return summary();
}
function init(o) {
  opts = o;  /* {ui, account (Modul), active() → Tab} */
  try { agent = fs.readFileSync(path.join(__dirname, 'graffiti-agent.js'), 'utf8'); } catch {}
}
module.exports = { init, api, later, pageOf };
