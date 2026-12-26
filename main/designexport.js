/* Dulidan Web · designexport.js – Design-Pipette: liest das Design der aktuellen Seite aus und speichert es als Text-Anleitung für Claude Code
   Aufbau: Messskript (isolierte Welt 1343, nur lesen) · Farben/Schriften/Größen/Radien/Schatten/Abstände/CSS-Variablen nach Häufigkeit
   · Bausteine (Knöpfe, Links, Karten, Eingaben, Kopfzeile) · Text-Datei im Download-Ordner, Ordner wird gezeigt
   Nur über das Rechtsklick-Menü erreichbar (Wunsch: unauffällig). */
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

/* Läuft in der Seite (isolierte Welt: sieht den DOM, die Seite sieht das Skript nicht) */
const MEASURE = `(() => {
  const cnt = new Map(), add = (m, k, w = 1) => { if (!k) return; const x = m.get(k) || 0; m.set(k, x + w); };
  const M = { bg: new Map(), fg: new Map(), border: new Map(), font: new Map(), size: new Map(), weight: new Map(), radius: new Map(), shadow: new Map(), gap: new Map(), line: new Map() };
  const hex = c => { const m = /rgba?\\(([^)]+)\\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); if (p.length > 3 && p[3] === 0) return null; const h = '#' + p.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); return p.length > 3 && p[3] < 1 ? h + ' (' + Math.round(p[3] * 100) + ' % deckend)' : h; };
  const els = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2; }).slice(0, 4000);
  for (const e of els) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), area = Math.min(1, r.width * r.height / (innerWidth * innerHeight)) * 20 + 1;
    if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) continue;
    add(M.bg, hex(s.backgroundColor), area);
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (own) { add(M.fg, hex(s.color), 1); add(M.font, s.fontFamily.split(',')[0].replace(/["']/g, '').trim()); add(M.size, s.fontSize); add(M.weight, s.fontWeight); add(M.line, s.lineHeight); }
    if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') add(M.border, s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + hex(s.borderTopColor));
    if (parseFloat(s.borderTopLeftRadius) > 0) add(M.radius, s.borderTopLeftRadius);
    if (s.boxShadow && s.boxShadow !== 'none') add(M.shadow, s.boxShadow);
    for (const g of [s.gap, s.paddingTop, s.paddingLeft, s.marginBottom]) if (g && g !== 'normal' && parseFloat(g) > 0) add(M.gap, g);
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, Math.round(v)]);
  const vars = [];
  const rs = getComputedStyle(document.documentElement);
  for (let i = 0; i < rs.length && vars.length < 120; i++) { const p = rs[i]; if (p.startsWith('--')) { const v = rs.getPropertyValue(p).trim(); if (v && v.length < 140) vars.push([p, v]); } }
  const pick = (sel, n = 1) => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return r.width > 10 && r.height > 10; }).slice(0, n);
  const desc = e => { const s = getComputedStyle(e); return { tag: e.tagName.toLowerCase(), text: (e.innerText || e.value || '').trim().slice(0, 40), bg: hex(s.backgroundColor) || (s.backgroundImage !== 'none' ? s.backgroundImage.slice(0, 160) : 'durchsichtig'), color: hex(s.color), font: s.fontFamily.split(',')[0].replace(/["']/g, ''), size: s.fontSize, weight: s.fontWeight, padding: s.padding, radius: s.borderRadius, border: parseFloat(s.borderTopWidth) ? s.borderTop : 'keiner', shadow: s.boxShadow === 'none' ? 'keiner' : s.boxShadow, transform: s.textTransform, spacing: s.letterSpacing, transition: s.transition === 'all 0s ease 0s' ? 'keine' : s.transition.slice(0, 120) }; };
  const parts = {
    knopf: pick('button, [role=button], a.btn, a.button, input[type=submit]', 3).map(desc),
    link: pick('main a, article a, p a, a', 1).map(desc),
    eingabe: pick('input[type=text], input[type=search], input:not([type]), textarea', 1).map(desc),
    ueberschrift: pick('h1', 1).concat(pick('h2', 1)).map(desc),
    kopfzeile: pick('header, nav', 1).map(e => Object.assign(desc(e), { height: Math.round(e.getBoundingClientRect().height) + 'px', position: getComputedStyle(e).position })),
    karte: pick('[class*=card], article, li[class]', 1).map(desc)
  };
  const bs = getComputedStyle(document.body), main = pick('main, #main, .container, [class*=container], [class*=wrapper]', 1)[0];
  const anims = new Set(); try { for (const a of document.getAnimations().slice(0, 40)) { const n = a.animationName || (a.effect && a.effect.getKeyframes && Object.keys(a.effect.getKeyframes()[0] || {}).filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join('+')); if (n) anims.add(n); } } catch {}
  const fontsLoaded = []; try { document.fonts.forEach(f => { if (f.status === 'loaded') fontsLoaded.push(f.family.replace(/["']/g, '') + ' ' + f.weight); }); } catch {}
  return JSON.stringify({
    url: location.href, title: document.title, w: innerWidth, h: innerHeight, docH: document.documentElement.scrollHeight,
    page: { bg: hex(bs.backgroundColor) || hex(getComputedStyle(document.documentElement).backgroundColor) || 'weiß (Standard)', bgImage: bs.backgroundImage !== 'none' ? bs.backgroundImage.slice(0, 200) : '', color: hex(bs.color), font: bs.fontFamily, size: bs.fontSize, line: bs.lineHeight, maxWidth: main ? Math.round(main.getBoundingClientRect().width) + 'px (' + (main.className || main.tagName).toString().slice(0, 40) + ')' : '', scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dunkel' : 'hell' },
    bg: top(M.bg, 10), fg: top(M.fg, 8), border: top(M.border, 5), font: top(M.font, 5), size: top(M.size, 10), weight: top(M.weight, 5), line: top(M.line, 4), radius: top(M.radius, 6), shadow: top(M.shadow, 4), gap: top(M.gap, 10), vars, parts, anims: [...anims].slice(0, 15), fonts: [...new Set(fontsLoaded)].slice(0, 12),
    grid: [...document.querySelectorAll('body *')].slice(0, 3000).reduce((a, e) => { const d = getComputedStyle(e).display; if (d === 'grid' || d === 'flex') a[d]++; return a; }, { grid: 0, flex: 0 })
  });
})()`;

function lum(hex) { const m = /^#([0-9a-f]{6})/i.exec(hex || ''); if (!m) return 1; const n = parseInt(m[1], 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; }

function toText(d) {
  const L = [], ln = (...a) => L.push(a.join('')), list = (arr, fmt = ([k, v]) => `  - ${k}  (${v}×)`) => arr.length ? arr.forEach(x => L.push(fmt(x))) : L.push('  - (nichts gefunden)');
  const host = (() => { try { return new URL(d.url).hostname.replace(/^www\./, ''); } catch { return d.url; } })();
  const dark = lum((d.page.bg || '').slice(0, 7)) < 0.4;
  ln('# Design-Vorlage: ', d.title || host);
  ln('Quelle: ', d.url);
  ln('Ausgelesen mit Dulidan Web am ', new Date().toLocaleString('de-DE'), ' · Fenster ', d.w, '×', d.h, ' px, Seite ', d.docH, ' px hoch');
  ln('');
  ln('## Auftrag an Claude Code');
  ln('Baue eine Oberfläche im Stil dieser Seite nach. Übernimm Farben, Schriften, Größen, Abstände, Radien und Schatten aus dieser Datei.');
  ln('Kopiere keine Texte, Logos, Bilder oder Markennamen der Quelle, nur das visuelle System. Lege die Werte als CSS-Variablen an (siehe Vorschlag unten).');
  ln('');
  ln('## Gesamteindruck');
  ln('- Grundton: ', dark ? 'dunkles Design' : 'helles Design', ', Seitenhintergrund ', d.page.bg, d.page.bgImage ? ' mit Hintergrundbild/-verlauf: ' + d.page.bgImage : '');
  ln('- Textfarbe: ', d.page.color, ', Grundschrift ', d.page.font, ', ', d.page.size, ', Zeilenhöhe ', d.page.line);
  if (d.page.maxWidth) ln('- Inhaltsbreite: ', d.page.maxWidth);
  ln('- Layout: ', d.grid.flex, ' Flex- und ', d.grid.grid, ' Grid-Container');
  ln('');
  ln('## Farben');
  ln('Hintergründe (nach Fläche gewichtet):'); list(d.bg);
  ln('Textfarben:'); list(d.fg);
  ln('Rahmen:'); list(d.border);
  ln('');
  ln('## Typografie');
  ln('Schriftfamilien:'); list(d.font);
  if (d.fonts.length) { ln('Geladene Webfonts:'); d.fonts.forEach(f => ln('  - ', f)); }
  ln('Schriftgrößen:'); list(d.size);
  ln('Schriftstärken:'); list(d.weight);
  ln('Zeilenhöhen:'); list(d.line);
  ln('');
  ln('## Form');
  ln('Eckenradien:'); list(d.radius);
  ln('Schatten:'); list(d.shadow);
  ln('Häufige Abstände (padding/margin/gap):'); list(d.gap);
  ln('');
  ln('## Bausteine');
  const part = (name, arr) => { if (!arr.length) return; ln('### ', name); arr.forEach((p, i) => { if (arr.length > 1) ln('Variante ', i + 1, p.text ? ' („' + p.text + '“)' : ''); for (const [k, v] of Object.entries(p)) if (!['tag', 'text'].includes(k) && v) ln('- ', k, ': ', v); }); ln(''); };
  part('Knöpfe', d.parts.knopf); part('Links', d.parts.link); part('Eingabefelder', d.parts.eingabe); part('Überschriften (h1, h2)', d.parts.ueberschrift); part('Kopfzeile / Navigation', d.parts.kopfzeile); part('Karten / Listeneinträge', d.parts.karte);
  if (d.anims.length) { ln('## Animationen auf der Seite'); d.anims.forEach(a => ln('- ', a)); ln(''); }
  if (d.vars.length) { ln('## CSS-Variablen der Seite (:root)'); d.vars.forEach(([k, v]) => ln(k, ': ', v, ';')); ln(''); }
  ln('## Vorschlag für eigene CSS-Variablen');
  ln(':root {');
  const c = (arr, i, f) => (arr[i] && arr[i][0] || f).split(' ')[0];
  ln('  --bg: ', (d.page.bg || '#ffffff').split(' ')[0], ';');
  ln('  --surface: ', c(d.bg, 1, d.page.bg || '#ffffff'), ';');
  ln('  --text: ', c(d.fg, 0, d.page.color || '#000'), ';');
  ln('  --muted: ', c(d.fg, 1, d.page.color || '#666'), ';');
  ln('  --accent: ', (d.parts.knopf[0] && /^#/.test(d.parts.knopf[0].bg) ? d.parts.knopf[0].bg : c(d.fg, 2, '#0066ff')).split(' ')[0], ';');
  ln('  --font: ', (d.font[0] && d.font[0][0]) || 'system-ui', ', system-ui, sans-serif;');
  ln('  --radius: ', (d.radius[0] && d.radius[0][0]) || '8px', ';');
  ln('  --shadow: ', (d.shadow[0] && d.shadow[0][0]) || 'none', ';');
  ln('  --space: ', (d.gap[0] && d.gap[0][0]) || '16px', ';');
  ln('}');
  return L.join('\n') + '\n';
}

async function exportDesign(wc, ui) {
  try {
    const raw = await wc.executeJavaScriptInIsolatedWorld(1343, [{ code: MEASURE }]);
    const d = JSON.parse(raw);
    const host = (() => { try { return new URL(d.url).hostname.replace(/^www\./, ''); } catch { return 'seite'; } })().replace(/[^a-z0-9.-]/gi, '_');
    const dir = process.env.DW_DESIGN_DIR || app.getPath('downloads');
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date(), stamp = now.toISOString().slice(0, 10) + ' ' + String(now.getHours()).padStart(2, '0') + '-' + String(now.getMinutes()).padStart(2, '0');
    const file = path.join(dir, `Design ${host} ${stamp}.txt`);
    fs.writeFileSync(file, toText(d), 'utf8');
    if (!process.env.DW_DESIGN_DIR) shell.showItemInFolder(file);
    ui('design-saved', { file, host });
    return file;
  } catch (e) {
    ui('design-saved', { error: 'Design ließ sich nicht auslesen' });
    if (process.env.DW_DEBUG) console.log('[design]', e.message);
    return null;
  }
}
module.exports = { exportDesign, toText };
