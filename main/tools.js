/* Dulidan Web · main/tools.js – Werkzeuge: Notfall-Kapsel (Seiten offline), Seiten-Archäologe (404 → Archiv), Temp-Mail
   Kapsel: savePage als MHTML (Bilder inklusive) + kleines Vorschaubild nach userData/capsule/, nie aus Inkognito-Tabs.
   Archäologe: nur Angebot, nie automatische Weiterleitung; Abfrage über das Internet Archive (CDX, letzter 200er-Stand).
   Temp-Mail: Wegwerf-Adresse bei mail.tm (frei, ohne Anmeldung). Wir legen nur Adresse + Postfach an; Bestätigungslinks
   klickt der Nutzer selbst, nichts wird automatisch irgendwo angemeldet.
   Aufbau: Kapsel · Archäologe · Temp-Mail · API */
const { net } = require('electron');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { pathToFileURL } = require('url');

let DIR = '', UD = '';
const UA = 'DulidanWeb (+https://github.com/short1106/dasdfasfasf)';
function init(userData) { UD = userData; DIR = path.join(userData, 'capsule'); fs.mkdirSync(DIR, { recursive: true }); }
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, o) => { try { fs.writeFileSync(f, JSON.stringify(o)); } catch {} };

/* ===================== Notfall-Kapsel ===================== */
const idxFile = () => path.join(DIR, 'index.json');
const caps = () => readJson(idxFile(), []);
async function capSave(wc, incognito) {
  if (!wc || wc.isDestroyed()) return { ok: false, error: 'Kein Tab' };
  if (incognito) return { ok: false, error: 'Inkognito-Seiten werden nicht gespeichert' };
  const url = wc.getURL();
  if (!/^https?:/i.test(url)) return { ok: false, error: 'Nur Webseiten lassen sich einkapseln' };
  const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const file = path.join(DIR, id + '.mhtml');
  try { await wc.savePage(file, 'MHTML'); } catch (e) { return { ok: false, error: 'Speichern ging nicht' }; }
  let thumb = '';
  try {
    const img = await Promise.race([wc.capturePage(), new Promise((_, r) => setTimeout(() => r(new Error('zeit')), 1500))]);
    fs.writeFileSync(path.join(DIR, id + '.jpg'), img.resize({ width: 360 }).toJPEG(70)); thumb = id + '.jpg';
  } catch {}
  const size = fs.statSync(file).size;
  const list = caps();
  /* gleiche Adresse: alte Kapsel ersetzen */
  for (const old of list.filter(c => c.url === url)) capDel(old.id, list);
  const entry = { id, url, title: (wc.getTitle() || url).slice(0, 200), t: Date.now(), size, thumb };
  const next = [entry, ...caps().filter(c => c.url !== url)].slice(0, 200);
  writeJson(idxFile(), next);
  return { ok: true, entry };
}
function capDel(id, list) {
  if (!/^[a-z0-9]+$/.test(String(id))) return;
  for (const ext of ['.mhtml', '.jpg']) try { fs.unlinkSync(path.join(DIR, id + ext)); } catch {}
  writeJson(idxFile(), (list || caps()).filter(c => c.id !== id));
}
function capList() {
  return caps().map(c => ({ ...c, file: pathToFileURL(path.join(DIR, c.id + '.mhtml')).href, img: c.thumb && fs.existsSync(path.join(DIR, c.thumb)) ? 'data:image/jpeg;base64,' + fs.readFileSync(path.join(DIR, c.thumb)).toString('base64') : '' }));
}
/* Kapsel-Dateien sind die einzigen file://-Adressen, die Tabs öffnen dürfen */
const isCapsule = url => { try { const p = require('url').fileURLToPath(url); return path.dirname(p) === DIR && /\.mhtml$/.test(p); } catch { return false; } };

/* ===================== Seiten-Archäologe ===================== */
const WAYBACK = () => (process.env.DW_WAYBACK_BASE || 'https://web.archive.org').replace(/\/$/, '');
const digCache = new Map();
async function dig(url) {
  if (!/^https?:/i.test(url) || url.startsWith(WAYBACK() + '/')) return null;
  const hit = digCache.get(url);
  if (hit && Date.now() - hit.at < 20 * 60000) return hit.r;
  let r = null;
  try {
    const q = WAYBACK() + '/cdx/search/cdx?url=' + encodeURIComponent(url.replace(/#.*$/, '')) + '&output=json&fl=timestamp&filter=statuscode:200&limit=-1';
    const res = await net.fetch(q, { signal: AbortSignal.timeout(12000), headers: { 'user-agent': UA } });
    if (res.ok) {
      const rows = await res.json();
      const ts = Array.isArray(rows) && rows[1] && String(rows[1][0]);
      if (ts && /^\d{14}$/.test(ts)) r = { ts, href: WAYBACK() + '/web/' + ts + '/' + url };
    }
  } catch {}
  digCache.set(url, { at: Date.now(), r });
  return r;
}

/* ===================== Temp-Mail (mail.tm) ===================== */
const TM = () => (process.env.DW_TMAIL_BASE || 'https://api.mail.tm').replace(/\/$/, '');
const tmFile = () => path.join(UD, 'tempmail.json');
let TMS = null;
const tmState = () => (TMS || (TMS = readJson(tmFile(), null)));
async function tm(p, opt = {}) {
  const s = tmState();
  const r = await net.fetch(TM() + p, { method: opt.method || 'GET', body: opt.body ? JSON.stringify(opt.body) : undefined, signal: AbortSignal.timeout(12000),
    headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': UA, ...(opt.auth !== false && s && s.token ? { authorization: 'Bearer ' + s.token } : {}) } });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j['hydra:description'] || j.message || 'mail.tm-Fehler ' + r.status), { status: r.status });
  return j;
}
const pick = j => j['hydra:member'] || j.member || (Array.isArray(j) ? j : []);
async function tmCreate() {
  await tmForget();
  const doms = pick(await tm('/domains', { auth: false })).filter(d => d.isActive !== false);
  if (!doms.length) throw new Error('Gerade keine Wegwerf-Domain frei');
  const name = 'dw' + crypto.randomBytes(5).toString('hex');
  const address = name + '@' + doms[0].domain, password = crypto.randomBytes(12).toString('base64url');
  const acc = await tm('/accounts', { method: 'POST', body: { address, password }, auth: false });
  const tok = await tm('/token', { method: 'POST', body: { address, password }, auth: false });
  TMS = { address, password, id: acc.id, token: tok.token, t: Date.now() };
  writeJson(tmFile(), TMS);
  return TMS;
}
async function tmForget() {
  const s = tmState();
  if (s && s.id) { try { await tm('/accounts/' + s.id, { method: 'DELETE' }); } catch {} }
  TMS = null; try { fs.unlinkSync(tmFile()); } catch {}
}
/* Token läuft ab → einmal neu holen */
async function tmAuthed(p) {
  try { return await tm(p); }
  catch (e) {
    const s = tmState();
    if (e.status !== 401 || !s) throw e;
    s.token = (await tm('/token', { method: 'POST', body: { address: s.address, password: s.password }, auth: false })).token;
    writeJson(tmFile(), s);
    return tm(p);
  }
}
async function tmInbox() {
  const s = tmState(); if (!s) return { address: null, list: [] };
  const list = pick(await tmAuthed('/messages')).map(m => ({ id: String(m.id), from: (m.from && (m.from.name || m.from.address)) || '?', addr: (m.from && m.from.address) || '', subject: m.subject || '(ohne Betreff)', intro: m.intro || '', t: Date.parse(m.createdAt) || 0, seen: !!m.seen }));
  return { address: s.address, list };
}
async function tmRead(id) {
  if (!/^[\w-]+$/.test(String(id))) throw new Error('Ungültig');
  const m = await tmAuthed('/messages/' + id);
  /* nur Text: HTML wird zu Text, Links landen als eigene Liste (Klick öffnet sie in einem Tab, nie automatisch) */
  let text = m.text || '';
  const html = Array.isArray(m.html) ? m.html.join('\n') : String(m.html || '');
  if (!text && html) text = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ');
  const links = [...new Set([...(text + ' ' + html).matchAll(/https?:\/\/[^\s"'<>)\]]+/g)].map(x => x[0].replace(/[.,;]+$/, '')))].filter(u => u.length < 2000).slice(0, 30);
  return { id, from: (m.from && (m.from.name ? m.from.name + ' <' + m.from.address + '>' : m.from.address)) || '?', subject: m.subject || '', t: Date.parse(m.createdAt) || 0, text: text.trim().slice(0, 20000), links };
}

async function api(op, arg, ctx) {
  try {
    switch (op) {
      case 'cap-save': return await capSave(ctx.wc, ctx.incognito);
      case 'cap-list': return { ok: true, list: capList() };
      case 'cap-del': capDel(String(arg)); return { ok: true, list: capList() };
      case 'cap-open': { const c = caps().find(x => x.id === String(arg)); if (!c) return { ok: false }; return { ok: true, url: pathToFileURL(path.join(DIR, c.id + '.mhtml')).href }; }
      case 'mail-state': { const s = tmState(); return { ok: true, address: s ? s.address : null }; }
      case 'mail-new': { const s = await tmCreate(); return { ok: true, address: s.address }; }
      case 'mail-inbox': return { ok: true, ...(await tmInbox()) };
      case 'mail-read': return { ok: true, msg: await tmRead(arg) };
      case 'mail-forget': await tmForget(); return { ok: true, address: null };
    }
    return { ok: false, error: 'Unbekannt' };
  } catch (e) { return { ok: false, error: e.message || 'Fehler' }; }
}

module.exports = { init, api, dig, isCapsule };
