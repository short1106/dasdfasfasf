/* Dulidan Web · neondark.js – Neon-Darkmode für alle Webseiten
   Aufbau: helle Seite erkennen (Hintergrund-Helligkeit, isolierte Welt 1344) · Stylesheet per insertCSS (umgeht CSP) ·
   Bilder/Videos zurückdrehen · Links/Knöpfe/Felder mit Neon-Kanten · Ausnahmen je Host · live an/aus für alle Tabs
   Farben im Stylesheet sind „vor“ der Umkehrung gewählt: dunkles Magenta wird nach invert + hue-rotate zu hellem Neon-Pink. */
const CSS = `
html{filter:invert(1) hue-rotate(180deg) contrast(.9) brightness(1.04)!important;background:#fff!important}
img,video,picture,canvas,iframe,embed,object,[style*="background-image"],[role="img"],svg image{filter:invert(1) hue-rotate(180deg)!important}
[style*="background-image"] img,[style*="background-image"] video,picture img,picture video{filter:none!important}
a{text-shadow:0 0 7px rgba(140,0,120,.55)!important}
a:hover{text-shadow:0 0 10px rgba(120,0,110,.9)!important}
button,[role="button"],input[type="submit"],input[type="button"]{box-shadow:0 0 0 1px rgba(110,0,100,.45),0 0 14px -2px rgba(110,0,100,.6)!important}
input:not([type="checkbox"]):not([type="radio"]),textarea,select{box-shadow:0 0 0 1px rgba(0,110,120,.45),0 0 12px -3px rgba(0,110,120,.6)!important}
input:focus,textarea:focus,select:focus{box-shadow:0 0 0 2px rgba(110,0,100,.8),0 0 18px -2px rgba(110,0,100,.8)!important;outline:none!important}
h1,h2,h3{text-shadow:0 0 18px rgba(80,0,90,.35)!important}
hr{border-color:rgba(110,0,100,.5)!important}
::selection{background:#3fdd19!important;color:#000!important}
`;
/* Helligkeit des Seitenhintergrunds (0 dunkel … 1 hell); durchsichtig zählt als weiß */
const PROBE = `(() => { const pick = e => { if (!e) return null; const c = getComputedStyle(e).backgroundColor; const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).map(Number); if (p.length > 3 && p[3] < .5) return null; return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255; };
  const main = document.querySelector('main, #main, [role=main], #content, .content');
  const v = [pick(document.body), pick(document.documentElement), pick(main)].filter(x => x !== null);
  return v.length ? v[0] : 1; })()`;

let S = { on: false, off: [] };
const keys = new WeakMap(), busy = new WeakSet();
let tabsOf = () => [];

const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const want = url => S.on && /^https?:/i.test(url) && !S.off.includes(hostOf(url));

async function apply(wc) {
  if (!wc || wc.isDestroyed()) return;
  const url = wc.getURL(), had = keys.get(wc);
  if (!want(url)) { if (had) { keys.delete(wc); wc.removeInsertedCSS(had).catch(() => {}); } return; }
  if (had || busy.has(wc)) return;
  /* nur ein Einsetzen gleichzeitig, sonst läge das Stylesheet doppelt drin und ginge beim Ausschalten nicht weg */
  busy.add(wc);
  try {
    let lum = 1;
    try { lum = await wc.executeJavaScriptInIsolatedWorld(1344, [{ code: PROBE }]); } catch {}
    if (lum < 0.55 || wc.isDestroyed() || keys.get(wc)) return;   /* schon dunkel: nichts tun */
    const k = await wc.insertCSS(CSS).catch(() => null);
    if (k && !wc.isDestroyed()) { if (want(wc.getURL())) keys.set(wc, k); else wc.removeInsertedCSS(k).catch(() => {}); }
  } finally { busy.delete(wc); }
}
/* Neues Dokument = eingefügtes CSS ist weg; Schlüssel vergessen und neu prüfen */
function wire(wc) {
  wc.on('did-start-navigation', (_, url, inPage, main) => { if (main && !inPage) keys.delete(wc); });
  wc.on('dom-ready', () => apply(wc));
}
function config(cfg) {
  S = { on: !!(cfg && cfg.on), off: Array.isArray(cfg && cfg.off) ? cfg.off.filter(h => typeof h === 'string').slice(0, 500) : [] };
  for (const wc of tabsOf()) apply(wc);
  return S;
}
const active = wc => !!(wc && keys.get(wc));
function init(o) { tabsOf = o.tabs; }
module.exports = { init, wire, config, apply, active, hostOf };
