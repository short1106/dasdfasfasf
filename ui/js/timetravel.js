/* Dulidan Web · timetravel.js – Zeitreise: die Seite im Tab wie ein Video zurückspulen
   Punkte auf dem Zeitstrahl: eigene Schnappschüsse (pink, mit Foto, Text, Preis, Lesestelle) und Stände aus dem
   Internet Archive (cyan, öffnen im Tab). Rechts: was sich seitdem geändert hat, Preisverlauf.
   Aufbau: Hilfen · Öffnen/Schließen · Zeitstrahl · Anzeige eines Punkts · Änderungen · Tasten */
import { $, h, api, toast, anim } from './util.js';
import { sfx } from './sound.js';
import * as view from './view.js';

let S = null;
const DAY = 86400000;
const fmtDate = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtTime = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Minuten`;
  if (s < DAY / 1000) return `vor ${Math.round(s / 3600)} Stunden`;
  const d = Math.round(s / 86400);
  if (d < 45) return d === 1 ? 'gestern' : `vor ${d} Tagen`;
  if (d < 600) return `vor ${Math.round(d / 30)} Monaten`;
  return `vor ${Math.round(d / 365)} Jahren`;
}
const money = (v, c) => (c === '$' ? '$' + v.toFixed(2) : v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €');
/* replaceChildren schreibt null sonst als Text hin */
const fill = (el, ...kids) => el.replaceChildren(...kids.filter(k => k != null && k !== false));
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/* ===================== Öffnen / Schließen ===================== */
export async function openTime(tab) {
  if (S) return close();
  if (!tab || tab.home || !tab.hasView || !/^https?:/i.test(tab.url || '')) return toast('Zeitreise geht auf Webseiten – öffne erst eine Seite');
  S = { busy: true };
  const opened = Date.now();
  const [info, shot] = await Promise.all([api.time.list(tab.id), api.snip.capture(tab.id, false)]);
  if (!info || !shot) { S = null; return toast('Zeitreise ging gerade nicht'); }
  await view.hold('time');
  const vp = $('#viewport').getBoundingClientRect();
  const stage = h('div', { class: 'tt-stage', style: `left:${vp.left}px;top:${vp.top}px;width:${vp.width}px;height:${vp.height}px` },
    h('img', { class: 'tt-img', src: shot, alt: '', draggable: 'false' }),
    h('div', { class: 'tt-scan' }), h('div', { class: 'tt-card', hidden: true }));
  const panel = h('aside', { class: 'tt-panel', style: `top:${vp.top + 14}px;bottom:${innerHeight - vp.bottom + 104}px` });
  const bar = h('div', { class: 'tt-bar', style: `left:${vp.left}px;width:${vp.width}px` },
    h('div', { class: 'tt-head mono' },
      h('b', {}, '⏪ ZEITREISE'), h('span', { class: 'tt-host' }, host(info.url)),
      h('span', { class: 'tt-count' }), h('span', { class: 'tt-sp' }),
      h('button', { class: 'tt-x', onclick: () => close() }, 'Zurück ins Jetzt', h('kbd', {}, 'Esc'))),
    h('div', { class: 'tt-track' }, h('div', { class: 'tt-rail' }), h('div', { class: 'tt-fill' }), h('div', { class: 'tt-dots' }),
      h('div', { class: 'tt-knob' }, h('div', { class: 'tt-label' }, h('b', {}), h('small', {})))));
  const root = h('div', { class: 'tt', 'aria-label': 'Zeitreise' }, stage, panel, bar, h('div', { class: 'tt-flash' }));
  document.body.append(root);
  sfx('fire');
  /* Punkte: eigene Stände (ohne den gerade gemachten „Jetzt“-Stand), dann Jetzt */
  const own = info.snaps.filter(s => s.t < opened - 4000).map(s => ({ kind: 'own', t: s.t, snap: s }));
  Object.assign(S, { busy: false, root, stage, panel, bar, tab, info, shot, vp, own, wb: [], pts: [], i: 0, cache: new Map() });
  build();
  go(S.pts.length - 1, true);
  addEventListener('keydown', onKey, true);
  addEventListener('resize', close, { once: true });
  /* Archiv kommt später dazu (langsam) */
  bar.querySelector('.tt-count').textContent = `${own.length} eigene Stände · Archiv lädt …`;
  const wb = await api.time.wayback(info.url);
  if (!S || S.root !== root) return;
  if (Array.isArray(wb)) {
    /* Archiv-Stände, die zu nah an eigenen liegen, weglassen; höchstens 120 */
    S.wb = wb.filter(w => !own.some(o => Math.abs(o.t - w.t) < DAY)).slice(-120).map(w => ({ kind: 'wb', t: w.t, ts: w.ts }));
    const cur = S.pts[S.i];
    build();
    /* „Jetzt“ ist nach dem Neuaufbau ein neues Objekt: über Art und Zeit wiederfinden */
    go(cur.kind === 'now' ? S.pts.length - 1 : Math.max(0, S.pts.findIndex(p => p.kind === cur.kind && p.t === cur.t)), true);
  }
  bar.querySelector('.tt-count').textContent = `${own.length} eigene Stände · ` + (Array.isArray(wb) ? `${S.wb.length} im Internet Archive` : wb.error);
}

function close() {
  if (!S || S.busy) return;
  const s = S; S = null;
  removeEventListener('keydown', onKey, true);
  s.root.classList.add('out');
  setTimeout(() => s.root.remove(), anim() === 'aus' ? 0 : 320);
  view.release('time');
}

/* ===================== Zeitstrahl ===================== */
/* Gleichmäßige Abstände wie Kapitel eines Videos – Jahre liegen sonst zusammengedrückt am Rand */
function build() {
  S.pts = [...S.wb, ...S.own, { kind: 'now', t: Date.now() }].sort((a, b) => a.t - b.t);
  const dots = S.bar.querySelector('.tt-dots');
  dots.replaceChildren();
  const n = S.pts.length;
  let lastYear = null;
  S.pts.forEach((p, i) => {
    const x = n === 1 ? 100 : (i / (n - 1)) * 100;
    p.x = x;
    const d = h('i', { class: 'tt-dot ' + p.kind, style: `left:${x}%` });
    if (p.kind === 'own' && p.snap.price != null) d.classList.add('priced');
    dots.append(d);
    const y = new Date(p.t).getFullYear();
    if (y !== lastYear && p.kind !== 'now') { dots.append(h('span', { class: 'tt-year mono', style: `left:${x}%` }, String(y))); lastYear = y; }
  });
  const track = S.bar.querySelector('.tt-track');
  track.onpointerdown = e => {
    if (e.button !== 0) return;
    const r = track.getBoundingClientRect();
    const at = ev => go(Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * (S.pts.length - 1)));
    S.root.classList.add('scrub');
    at(e);
    const mv = ev => at(ev), up = () => { S && S.root.classList.remove('scrub'); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
}

/* ===================== Einen Punkt zeigen ===================== */
async function go(i, quiet) {
  if (!S) return;
  i = Math.max(0, Math.min(S.pts.length - 1, i));
  const back = i < S.i;
  const changed = i !== S.i;
  S.i = i;
  const p = S.pts[i], s = S;
  s.bar.querySelector('.tt-knob').style.left = p.x + '%';
  s.bar.querySelector('.tt-fill').style.width = p.x + '%';
  for (const [j, d] of [...s.bar.querySelectorAll('.tt-dot')].entries()) d.classList.toggle('on', j === i);
  const lab = s.bar.querySelector('.tt-label');
  lab.querySelector('b').textContent = p.kind === 'now' ? 'JETZT' : fmtDate(p.t) + (p.kind === 'own' ? ' · ' + fmtTime(p.t) : '');
  lab.querySelector('small').textContent = p.kind === 'now' ? 'live' : p.kind === 'wb' ? 'Internet Archive · ' + ago(p.t) : 'dein Besuch · ' + ago(p.t);
  lab.className = 'tt-label ' + p.kind + (p.x < 8 ? ' left' : p.x > 92 ? ' right' : '');
  if (changed && !quiet) { sfx('tab'); warp(back); }
  const img = s.stage.querySelector('.tt-img'), card = s.stage.querySelector('.tt-card');
  s.root.dataset.kind = p.kind;
  if (p.kind === 'now') { img.src = s.shot; card.hidden = true; panelNow(); return; }
  if (p.kind === 'wb') { img.src = s.shot; showWayback(p, card); panelWayback(p); return; }
  card.hidden = true;
  let d = s.cache.get(p.t);
  if (!d) { d = await api.time.get(s.info.url, p.t); if (d) s.cache.set(p.t, d); }
  if (S !== s || s.pts[s.i] !== p) return;
  if (!d) { card.hidden = false; card.replaceChildren(h('b', {}, 'Dieser Stand ist weg')); return; }
  img.src = d.img;
  panelOwn(p, d);
}
/* Kurzer Bandsalat: Farbversatz und Scanlinien in Spulrichtung */
function warp(back) {
  const st = S.stage;
  st.classList.remove('warp', 'back'); void st.offsetWidth;
  st.classList.add('warp'); if (back) st.classList.add('back');
}

function showWayback(p, card) {
  card.hidden = false;
  card.replaceChildren(
    h('div', { class: 'tt-card-k mono' }, '📜 INTERNET ARCHIVE'),
    h('b', {}, fmtDate(p.t)),
    h('p', {}, `So sah ${host(S.info.url)} ${ago(p.t)} aus – gespeichert von der Wayback Machine.`),
    h('div', { class: 'tt-card-act' },
      h('button', { class: 'btn pri', onclick: () => openArchive(p) }, 'In diesem Tab öffnen', h('kbd', {}, 'Enter'))));
}
async function openArchive(p) {
  const s = S;
  if (!s) return;
  await api.time.open(s.tab.id, p.ts, s.info.url);
  close();
  toast('⏪ ' + fmtDate(p.t) + ' · Internet Archive');
}

/* ===================== Seitenleiste: Änderungen, Preis ===================== */
const lines = t => [...new Set(String(t || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 2 && l.length < 220))];
function priceChart(sel) {
  const pts = S.own.filter(o => o.snap.price != null).map(o => ({ t: o.t, v: o.snap.price, c: o.snap.cur }));
  if (S.info.now.price) pts.push({ t: Date.now(), v: S.info.now.price.v, c: S.info.now.price.c, now: true });
  if (pts.length < 2) return null;
  const W = 260, H = 70, lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)), rg = hi - lo || 1;
  const xy = (p, i) => [8 + (i / (pts.length - 1)) * (W - 16), 10 + (1 - (p.v - lo) / rg) * (H - 22)];
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'tt-chart');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', pts.map((p, i) => (i ? 'L' : 'M') + xy(p, i).join(' ')).join(' '));
  svg.append(path);
  pts.forEach((p, i) => {
    const c = document.createElementNS(NS, 'circle'), [x, y] = xy(p, i);
    c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', p.t === sel || (p.now && sel === 'now') ? 5 : 3);
    if (p.t === sel || (p.now && sel === 'now')) c.setAttribute('class', 'sel');
    svg.append(c);
  });
  return h('div', { class: 'tt-sec' }, h('h4', { class: 'mono' }, 'PREISVERLAUF'), svg,
    h('div', { class: 'tt-range mono' }, h('span', {}, 'min ' + money(lo, pts[0].c)), h('span', {}, 'max ' + money(hi, pts[0].c))));
}
function panelNow() {
  const p = S.info.now.price;
  fill(S.panel, 
    h('h3', {}, 'Jetzt'),
    h('p', { class: 'tt-sub' }, S.own.length ? 'Zieh den Regler nach links – deine früheren Besuche und das Internet Archive.' : 'Ab jetzt merkt sich Dulidan jeden Besuch. Ältere Stände kommen aus dem Internet Archive.'),
    p ? h('div', { class: 'tt-price' }, h('small', { class: 'mono' }, 'PREIS AUF DER SEITE'), h('b', {}, money(p.v, p.c))) : null,
    priceChart('now'),
    S.own.length ? h('button', { class: 'tt-forget', onclick: async () => { await api.time.forget(S.info.url); toast('Zeitreise für diese Seite gelöscht'); close(); } }, 'Gespeicherte Stände dieser Seite löschen') : null);
}
function panelWayback(p) {
  fill(S.panel, h('h3', {}, fmtDate(p.t)), h('p', { class: 'tt-sub' }, 'Archiv-Stand – öffne ihn, um die Seite von damals zu sehen. Mit der Zeitreise kommst du von dort wieder ins Jetzt.'), priceChart(null));
}
function panelOwn(p, d) {
  const old = lines(d.text), now = lines(S.info.now.text);
  const oldSet = new Set(old), nowSet = new Set(now);
  const gone = old.filter(l => !nowSet.has(l)), added = now.filter(l => !oldSet.has(l));
  const op = p.snap.price, np = S.info.now.price;
  let priceBox = null;
  if (op != null && np) {
    const diff = np.v - op, pct = op ? Math.round(diff / op * 100) : 0;
    priceBox = h('div', { class: 'tt-price ' + (diff < 0 ? 'down' : diff > 0 ? 'up' : 'same') },
      h('small', { class: 'mono' }, 'PREIS DAMALS → JETZT'),
      h('b', {}, money(op, p.snap.cur), h('span', { class: 'tt-arrow' }, ' → '), money(np.v, np.c)),
      h('em', {}, diff === 0 ? 'unverändert' : (diff > 0 ? '▲ ' : '▼ ') + money(Math.abs(diff), np.c) + ` (${pct > 0 ? '+' : ''}${pct} %)`));
  }
  const list = (cls, title, arr) => arr.length ? h('div', { class: 'tt-sec' }, h('h4', { class: 'mono' }, title + ' · ' + arr.length),
    h('ul', { class: 'tt-diff ' + cls }, ...arr.slice(0, 12).map(l => h('li', {}, l.length > 140 ? l.slice(0, 140) + '…' : l)))) : null;
  const read = p.snap.y > 300;
  fill(S.panel, 
    h('h3', {}, fmtDate(p.t) + ' · ' + fmtTime(p.t)),
    h('p', { class: 'tt-sub' }, (p.snap.title || host(S.info.url)) + ' · ' + ago(p.t)),
    priceBox, priceChart(p.t),
    !gone.length && !added.length ? h('p', { class: 'tt-same' }, '✓ Text seitdem unverändert') : null,
    list('gone', 'DAMALS DA, JETZT WEG', gone),
    list('added', 'NEU SEITDEM', added),
    read ? h('button', { class: 'btn pri tt-read', onclick: () => { api.time.scroll(S.tab.id, p.snap.y); close(); toast('↧ Zurück an deine Lesestelle'); } },
      `Hier hattest du aufgehört (${Math.round(p.snap.y / Math.max(1, p.snap.h) * 100)} %) – hinspringen`) : null);
}

/* ===================== Tasten ===================== */
function onKey(e) {
  if (!S || S.busy) return;
  const k = e.key;
  if (k === 'Escape') close();
  else if (k === 'ArrowLeft') go(S.i - 1);
  else if (k === 'ArrowRight') go(S.i + 1);
  else if (k === 'Home') go(0);
  else if (k === 'End') go(S.pts.length - 1);
  else if (k === 'Enter') { const p = S.pts[S.i]; if (p.kind === 'wb') openArchive(p); else if (p.kind === 'own') S.panel.querySelector('.tt-read')?.click(); }
  else return;
  e.preventDefault(); e.stopPropagation();
}
export const timeOpen = () => !!S;
