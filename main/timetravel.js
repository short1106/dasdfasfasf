'use strict';
/* Dulidan Web · main/timetravel.js – Zeitreise für Webseiten
   Bei jedem Besuch (nicht Inkognito) ein Schnappschuss: Foto (JPEG), Text, erster Preis, Lesestelle.
   Dazu fremde Stände aus dem Internet Archive (Wayback-CDX). Die Oberfläche (ui/js/timetravel.js) spult darüber.
   Ablage: userData/timetravel/index.json + <schlüssel>/<zeit>.jpg|.txt
   Grenzen: 40 Schnappschüsse pro Adresse, 1500 insgesamt, gleicher Text innerhalb von 6 h = kein neuer. */

const { net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PER_URL = 40, TOTAL = 1500, SAME_TEXT_GAP = 6 * 3600 * 1000;
let DIR = '', IDX = {}, saveT = 0;
const WAYBACK = () => (process.env.DW_WAYBACK_BASE || 'https://web.archive.org').replace(/\/$/, '');

function init(userData) {
  DIR = path.join(userData, 'timetravel');
  try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
  try { IDX = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')) || {}; } catch { IDX = {}; }
}
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(IDX)); } catch {} }, 500);
}
/* Adresse ohne #Anker, sonst wäre jeder Sprung eine neue Seite */
const normUrl = u => { try { const x = new URL(u); x.hash = ''; return x.href; } catch { return String(u || ''); } };
const keyOf = u => crypto.createHash('sha1').update(normUrl(u)).digest('hex').slice(0, 20);

/* Erster Preis im Text: 129,99 € · € 129,99 · $129.99 · 1.299,00 EUR */
function priceOf(text) {
  const m = String(text || '').match(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+)\s?(€|EUR)|€\s?(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)|(\$|USD)\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/);
  if (!m) return null;
  if (m[1]) return { v: Number(m[1].replace(/\./g, '').replace(',', '.')), c: '€', s: m[0].trim() };
  if (m[3]) return { v: Number(m[3].replace(/\./g, '').replace(',', '.')), c: '€', s: m[0].trim() };
  return { v: Number(m[5].replace(/,/g, '')), c: '$', s: m[0].trim() };
}

/* Was in der Seite steht (isolierte Welt, die Seite merkt nichts) */
const READ = `(() => ({ text: document.body ? document.body.innerText.slice(0, 200000) : '', y: Math.round(scrollY), h: document.documentElement.scrollHeight }))()`;

async function record(wc, url, title) {
  if (!DIR || !/^https?:/i.test(url) || /^https?:\/\/(web\.archive\.org)\//i.test(url) || url.startsWith(WAYBACK() + '/web/')) return null;
  let info;
  try { info = await wc.executeJavaScriptInIsolatedWorld(1340, [{ code: READ }]); } catch { return null; }
  if (!info || wc.isDestroyed() || normUrl(wc.getURL()) !== normUrl(url)) return null;
  const key = keyOf(url), e = IDX[key] || (IDX[key] = { url: normUrl(url), snaps: [] });
  const last = e.snaps[e.snaps.length - 1];
  const hash = crypto.createHash('sha1').update(info.text).digest('hex').slice(0, 16);
  const now = Date.now();
  /* Gleicher Inhalt kurz danach: nur Lesestelle und Zeit nachziehen */
  if (last && last.hash === hash && now - last.t < SAME_TEXT_GAP) { last.y = info.y; last.seen = now; save(); return last; }
  let img;
  try { img = await wc.capturePage(undefined, { stayHidden: true }); } catch { return null; }
  if (!img || img.isEmpty()) return null;
  const sz = img.getSize();
  if (sz.width > 1280) img = img.resize({ width: 1280 });
  const dir = path.join(DIR, key);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, now + '.jpg'), img.toJPEG(72));
    fs.writeFileSync(path.join(dir, now + '.txt'), info.text);
  } catch { return null; }
  const p = priceOf(info.text);
  const snap = { t: now, title: String(title || '').slice(0, 200), hash, y: info.y, h: info.h, price: p ? p.v : null, cur: p ? p.c : null, ps: p ? p.s : null };
  e.snaps.push(snap);
  while (e.snaps.length > PER_URL) drop(key, e.snaps.shift().t);
  prune();
  save();
  return snap;
}
function drop(key, t) {
  for (const ext of ['.jpg', '.txt']) try { fs.rmSync(path.join(DIR, key, t + ext), { force: true }); } catch {}
}
/* Insgesamt zu viele: die ältesten Schnappschüsse aller Seiten weg */
function prune() {
  const all = [];
  for (const [k, e] of Object.entries(IDX)) for (const s of e.snaps) all.push([s.t, k]);
  if (all.length <= TOTAL) return;
  all.sort((a, b) => a[0] - b[0]);
  for (const [t, k] of all.slice(0, all.length - TOTAL)) {
    const e = IDX[k]; e.snaps = e.snaps.filter(s => s.t !== t); drop(k, t);
    if (!e.snaps.length) { delete IDX[k]; try { fs.rmSync(path.join(DIR, k), { recursive: true, force: true }); } catch {} }
  }
}

/* Beim Verlassen der Seite: wo du gerade liest, am letzten Stand dieser Adresse merken */
function leave(url, y, h) {
  const e = IDX[keyOf(url)], last = e && e.snaps[e.snaps.length - 1];
  if (!last || !(y >= 0)) return;
  last.y = y; if (h) last.h = h; save();
}

function list(url) {
  const e = IDX[keyOf(url)];
  return { url: normUrl(url), snaps: e ? e.snaps.map(s => ({ t: s.t, title: s.title, y: s.y, h: s.h, price: s.price, cur: s.cur, ps: s.ps })) : [] };
}
function get(url, t) {
  const key = keyOf(url), e = IDX[key], s = e && e.snaps.find(x => x.t === Number(t));
  if (!s) return null;
  try {
    const img = fs.readFileSync(path.join(DIR, key, s.t + '.jpg')).toString('base64');
    const text = fs.readFileSync(path.join(DIR, key, s.t + '.txt'), 'utf8');
    return { t: s.t, img: 'data:image/jpeg;base64,' + img, text, y: s.y };
  } catch { return null; }
}
function forget(url) {
  const key = keyOf(url);
  delete IDX[key];
  try { fs.rmSync(path.join(DIR, key), { recursive: true, force: true }); } catch {}
  save();
  return true;
}

/* Internet Archive: höchstens ein Stand pro Tag, die letzten 200 */
const wbCache = new Map();
async function wayback(url) {
  const u = normUrl(url);
  const c = wbCache.get(u);
  if (c && Date.now() - c.at < 30 * 60000) return c.list;
  const q = WAYBACK() + '/cdx/search/cdx?url=' + encodeURIComponent(u) + '&output=json&fl=timestamp,statuscode&filter=statuscode:200&collapse=timestamp:8&limit=-200';
  try {
    const r = await net.fetch(q, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'DulidanWeb (+https://github.com/short1106/dasdfasfasf)' } });
    if (!r.ok) return { error: r.status === 429 ? 'Archiv bremst gerade' : 'Archiv antwortet nicht (' + r.status + ')' };
    const rows = await r.json();
    const list = (Array.isArray(rows) ? rows.slice(1) : []).map(([ts]) => ({
      ts: String(ts),
      t: Date.UTC(+ts.slice(0, 4), +ts.slice(4, 6) - 1, +ts.slice(6, 8), +ts.slice(8, 10) || 0, +ts.slice(10, 12) || 0, +ts.slice(12, 14) || 0)
    })).filter(x => /^\d{14}$/.test(x.ts));
    wbCache.set(u, { at: Date.now(), list });
    return list;
  } catch { return { error: 'Archiv nicht erreichbar' }; }
}
const waybackUrl = (ts, url) => /^\d{14}$/.test(String(ts)) && /^https?:/i.test(url) ? WAYBACK() + '/web/' + ts + '/' + normUrl(url) : null;
/* Läuft der Tab gerade auf einer Archiv-Seite: die echte Adresse dahinter */
function realUrl(url) {
  const m = String(url || '').match(/\/web\/\d{14}[a-z_]*\/(https?:\/\/.+)$/i);
  return m && (url.startsWith(WAYBACK() + '/web/') || /^https:\/\/web\.archive\.org\//.test(url)) ? m[1] : url;
}

/* Für Wrapped: wie viele Stände dieses Jahr, von wie vielen Seiten */
function stats() {
  const from = new Date(new Date().getFullYear(), 0, 1).getTime();
  let snaps = 0, pages = 0;
  for (const e of Object.values(IDX)) { const n = e.snaps.filter(s => s.t >= from).length; snaps += n; if (n) pages++; }
  return { snaps, pages };
}

module.exports = { init, record, leave, list, stats, get, forget, wayback, waybackUrl, realUrl, priceOf };
