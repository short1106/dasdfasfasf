'use strict';
/* Dulidan Web · main/race.js – Wikipedia-Wettrennen (allein oder im Zusammen-Raum)
   Aufbau: Start (Zufallsartikel von de.wikipedia.org, Ziel, Countdown) · Spur im Renn-Tab (nur Link-Klicks zählen, eingetippte Adressen = geschummelt)
   · Ziel erkannt (Titel, auch nach Weiterleitung) · Nachrichten an den Raum (start/step/done/quit) · Zustand an die Oberfläche
   Die Herkunft der Navigation entscheidet Main (will-navigate = Klick in der Seite), nie die Seite selbst. */
const { net } = require('electron');

const TARGETS = ['Kasachstan', 'Formel 1', 'Japan', 'Pizza', 'Mond', 'Minecraft', 'Eiffelturm', 'Dinosaurier', 'Kaffee', 'Fußball-Weltmeisterschaft'];
const WIKI = process.env.DW_WIKI_BASE || 'https://de.wikipedia.org';
let opts = null, race = null, mine = null, last = null;

const norm = s => String(s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
/* Artikel-Titel aus einer Wikipedia-Adresse (nur Artikel, keine Spezial-/Diskussionsseiten) */
function titleOf(url) {
  try {
    const u = new URL(url), base = new URL(WIKI);
    if (u.host !== base.host && !/^(de\.)?(m\.)?wikipedia\.org$/.test(u.host.replace(/^de\.m\./, 'de.'))) return null;
    const m = /^\/wiki\/(.+)$/.exec(u.pathname);
    if (!m) return null;
    const t = decodeURIComponent(m[1]).replace(/_/g, ' ');
    if (/^(Spezial|Special|Datei|File|Diskussion|Hilfe|Wikipedia|Portal|Benutzer|Kategorie):/i.test(t)) return null;
    return t;
  } catch { return null; }
}
const players = () => race ? [...race.players.values()].sort((a, b) => (b.done - a.done) || (a.done && b.done ? (a.cheat - b.cheat) || a.ms - b.ms : b.clicks - a.clicks)) : [];
function state() {
  if (!race) return { on: false, last };
  return {
    on: true, id: race.id, from: race.from, to: race.to, at: race.at, host: race.host, solo: race.solo,
    me: mine ? { clicks: mine.clicks, path: mine.path, done: mine.done, ms: mine.ms, cheat: mine.cheat, gave: mine.gave } : null,
    players: players(), last
  };
}
const push = () => opts.ui('race', { d: state() });
const send = g => { if (race && !race.solo) opts.game({ race: g }); };

async function randomStart(avoid) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await net.fetch(WIKI + '/api/rest_v1/page/random/summary', { headers: { 'user-agent': 'DulidanWeb (Wettrennen)' } });
      const j = await r.json();
      if (j && j.title && norm(j.title) !== norm(avoid) && !/Begriffsklärung/.test(j.description || '')) return { title: String(j.title).slice(0, 200), url: WIKI + '/wiki/' + encodeURIComponent(String(j.title).replace(/ /g, '_')) };
    } catch {}
  }
  return null;
}
function begin(g, me, host) {
  race = { id: g.id, from: g.from, to: g.to, at: g.at, host, solo: !!g.solo, players: new Map() };
  mine = { tab: null, clicks: 0, path: [g.from.title], done: false, ms: 0, cheat: false, t0: 0, gave: false };
  race.players.set(me.key, { key: me.key, name: me.name, color: me.color, me: true, clicks: 0, title: g.from.title, done: false, ms: 0, cheat: false, path: [g.from.title] });
  push();
  /* Countdown läuft in der Oberfläche; zum Startzeitpunkt öffnet sie den Renn-Tab */
  setTimeout(() => { if (race && race.id === g.id) opts.ui('race-open', { url: g.from.url, id: g.id }); }, Math.max(0, g.at - Date.now()));
}
function finish() {
  if (!race) return;
  last = { id: race.id, from: race.from, to: race.to, players: players(), at: Date.now() };
  race = null; mine = null;
  push();
}
function mePlayer() { return race && [...race.players.values()].find(p => p.me); }

/* ===== Hooks aus main.js ===== */
function init(o) { opts = o; /* {ui(type,data), game(g), me() → {key,name,color}, inRoom()} */ }
/* how: link (Klick in der Seite) · typed (Adressleiste/Lesezeichen) · hist (Zurück/Vor) · inpage (Weiterleitung/Anker) */
function nav(tabId, url, how) {
  if (!race || !mine || mine.done || mine.tab !== tabId) return;
  const t = titleOf(url);
  if (!t) { if (how === 'typed') mine.cheat = true; return; }
  const p = mePlayer();
  if (how === 'typed' && norm(t) !== norm(mine.path[mine.path.length - 1])) mine.cheat = true;
  if (norm(t) === norm(mine.path[mine.path.length - 1])) return;
  if (how === 'inpage') mine.path[mine.path.length - 1] = t;       /* Weiterleitung: gleicher Schritt, echter Titel */
  else { mine.path.push(t); if (how === 'link') mine.clicks++; }
  if (mine.path.length > 200) mine.path.splice(1, mine.path.length - 200);
  Object.assign(p, { clicks: mine.clicks, title: t, cheat: mine.cheat, path: mine.path.slice() });
  if (norm(t) === norm(race.to.title)) {
    mine.done = true; mine.ms = Date.now() - mine.t0;
    Object.assign(p, { done: true, ms: mine.ms });
    send({ t: 'done', id: race.id, ms: mine.ms, clicks: mine.clicks, path: mine.path.slice(0, 60), cheat: mine.cheat });
  } else send({ t: 'step', id: race.id, clicks: mine.clicks, title: t, cheat: mine.cheat });
  push();
}
/* Nachricht aus dem Raum */
function onGame(from, g) {
  if (!g || typeof g !== 'object') return;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  if (g.t === 'start' && g.from && g.to && g.id) {
    if (race && race.id === g.id) return;
    const at = Math.min(Date.now() + 15000, Math.max(Date.now(), Number(g.at) || Date.now()));
    const fromUrl = WIKI + '/wiki/' + encodeURIComponent(s(g.from.title, 200).replace(/ /g, '_'));
    begin({ id: s(g.id, 20), from: { title: s(g.from.title, 200), url: fromUrl }, to: { title: s(g.to.title, 200) }, at }, opts.me(), from.n);
    return;
  }
  if (!race || g.id !== race.id) return;
  const p = race.players.get(from.f) || { key: from.f, name: from.n, color: from.c, clicks: 0, done: false, ms: 0, cheat: false, path: [race.from.title], title: race.from.title };
  race.players.set(from.f, p);
  p.name = from.n; p.color = from.c;
  if (g.t === 'step') Object.assign(p, { clicks: Math.max(0, Number(g.clicks) || 0), title: s(g.title, 200), cheat: !!g.cheat, path: p.path.concat(s(g.title, 200)).slice(-60) });
  if (g.t === 'done') Object.assign(p, { done: true, ms: Math.max(0, Number(g.ms) || 0), clicks: Math.max(0, Number(g.clicks) || 0), cheat: !!g.cheat, path: Array.isArray(g.path) ? g.path.slice(0, 60).map(x => s(x, 200)) : p.path, title: race.to.title });
  if (g.t === 'quit') p.gave = true;
  push();
}
/* ===== Befehle der Oberfläche ===== */
async function api(op, arg) {
  if (op === 'state') return state();
  if (op === 'targets') return TARGETS;
  if (op === 'start') {
    let to = String((arg && arg.to) || '').slice(0, 120).trim();
    if (!to || to === '*') to = TARGETS[Math.floor(Math.random() * TARGETS.length)];
    const from = await randomStart(to);
    if (!from) return { ...state(), error: 'Wikipedia ist gerade nicht erreichbar' };
    const solo = !opts.inRoom();
    const g = { t: 'start', id: Math.random().toString(36).slice(2, 10), from, to: { title: to }, at: Date.now() + 4000, solo };
    begin(g, opts.me(), opts.me().name);
    send({ t: 'start', id: g.id, from: { title: from.title }, to: g.to, at: g.at });
    return state();
  }
  if (op === 'tab' && race && mine) { mine.tab = Number(arg); mine.t0 = Date.now(); return state(); }
  if (op === 'quit' && race) { if (mine && !mine.done) { mine.gave = true; send({ t: 'quit', id: race.id }); } finish(); return state(); }
  if (op === 'clear') { last = null; return state(); }
  return state();
}
module.exports = { init, nav, onGame, api, titleOf, raceTab: () => (mine && race ? mine.tab : null) };
