/* Dulidan Web · data.js – Verlauf und Lesezeichen (localStorage) */
import { store } from './util.js';

const MAX_HISTORY = 500;
export const history = store.get('dw_history', []);
export const bookmarks = store.get('dw_bookmarks', []);
const subs = new Set();
export const onData = f => subs.add(f);
const emit = () => subs.forEach(f => f());
/* Verlauf ändert sich ständig: eigene Abonnenten (Konto-Sync), damit onData nicht bei jedem Besuch feuert */
const hsubs = new Set();
export const onHistory = f => hsubs.add(f);
const hemit = () => hsubs.forEach(f => f());

export function addHistory(url, title = '', fav = null) {
  if (!/^https?:/i.test(url)) return;
  const i = history.findIndex(h => h.url === url);
  const prev = i >= 0 ? history.splice(i, 1)[0] : null;
  history.unshift({ url, title: title || (prev && prev.title) || '', fav: fav || (prev && prev.fav) || null, t: Date.now(), n: (prev ? prev.n : 0) + 1 });
  history.length = Math.min(history.length, MAX_HISTORY);
  store.set('dw_history', history);
  hemit();
}
export function updateHistory(url, patch) {
  const e = history.find(h => h.url === url);
  if (e) { Object.assign(e, patch); store.set('dw_history', history); }
}
export function clearHistory() { history.length = 0; store.set('dw_history', history); emit(); hemit(); }

export const isBookmarked = url => bookmarks.some(b => b.url === url);
export function toggleBookmark(url, title, fav) {
  const i = bookmarks.findIndex(b => b.url === url);
  if (i >= 0) bookmarks.splice(i, 1); else bookmarks.unshift({ url, title: title || url, fav: fav || null, t: Date.now() });
  store.set('dw_bookmarks', bookmarks);
  emit();
  return i < 0;
}

/* Lokale Treffer für Vorschläge und Palette */
export function searchLocal(q, n = 4) {
  q = q.toLowerCase();
  if (!q) return [];
  const hit = e => (e.title || '').toLowerCase().includes(q) || e.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').includes(q);
  const out = [], seen = new Set();
  for (const b of bookmarks) if (hit(b) && !seen.has(b.url)) { seen.add(b.url); out.push({ ...b, src: 'bookmark' }); }
  const hs = history.filter(hit).sort((a, b) => b.n - a.n || b.t - a.t);
  for (const e of hs) if (!seen.has(e.url)) { seen.add(e.url); out.push({ ...e, src: 'history' }); }
  return out.slice(0, n);
}

/* Änderungen von anderen Geräten (Dulidan-Konto) einspielen: Lesezeichen dazu/weg, Verlauf zusammenführen */
export function mergeRemote({ bm = [], hist = [] }) {
  let b = false, h = false;
  for (const r of bm) {
    if (!r || typeof r.url !== 'string') continue;
    const i = bookmarks.findIndex(x => x.url === r.url);
    if (r.del) { if (i >= 0) { bookmarks.splice(i, 1); b = true; } }
    else if (i < 0) { bookmarks.push({ url: r.url, title: r.title || r.url, fav: null, t: r.t || Date.now() }); b = true; }
    else if (r.title && bookmarks[i].title !== r.title) { bookmarks[i].title = r.title; b = true; }
  }
  for (const r of hist) {
    if (!r || typeof r.url !== 'string' || !/^https?:/i.test(r.url)) continue;
    const e = history.find(x => x.url === r.url);
    if (!e) { history.push({ url: r.url, title: r.title || '', fav: null, t: r.t || 0, n: r.n || 1 }); h = true; }
    else if ((r.t || 0) > e.t) { e.t = r.t; if (r.title) e.title = r.title; e.n = Math.max(e.n || 1, r.n || 1); h = true; }
  }
  if (b) { bookmarks.sort((x, y) => (y.t || 0) - (x.t || 0)); store.set('dw_bookmarks', bookmarks); }
  if (h) { history.sort((x, y) => y.t - x.t); history.length = Math.min(history.length, MAX_HISTORY); store.set('dw_history', history); }
  if (b || h) emit();
}
