/* Dulidan Web · account.js – Konto-Seite (PC und Android gleich)
   Spricht nur mit /api/account (PC: main/account.js, Android: Account.kt) – Krypto und Server liegen dort.
   Aufbau: API · Himmel (Geräte-Sternbild) · Anmelden · Profil · Geräte · Lesezeichen */
const $ = s => document.querySelector(s);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function api(op, body) {
  /* Daten als Parameter statt POST-Inhalt: die Android-WebView reicht POST-Inhalte nicht an die App weiter.
     Die Anfrage verlässt nie das Gerät (PC: eigenes Protokoll, Android: abgefangen). */
  const r = await fetch('/api/account?op=' + op + (body ? '&b=' + encodeURIComponent(JSON.stringify(body)) : ''), { headers: { 'x-dw': '1' }, cache: 'no-store' });
  return r.json();
}
let toastT = 0;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2400); }

/* ===== Himmel: Sternenfeld, dazu ein Sternbild aus deinen Geräten; beim Sync laufen Lichtpulse über die Linien ===== */
const cv = $('#sky'), g = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, stars = [], nodes = [], pulses = [], burst = 0;
function size() { DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; g.setTransform(DPR, 0, 0, DPR, 0, 0); }
size(); addEventListener('resize', size);
for (let i = 0; i < 160; i++) stars.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + .2, p: Math.random() * 6.3 });
function setNodes(n) {
  /* Mitte = Konto, außen = Geräte */
  if (!n) { nodes = []; return; }
  const out = [{ k: 'core' }];
  for (let i = 0; i < n; i++) out.push({ k: i === 0 ? 'self' : 'dev', a: i / Math.max(1, n) * Math.PI * 2 - Math.PI / 2 });
  nodes = out;
}
function pulse() { for (let i = 1; i < nodes.length; i++) pulses.push({ i, t: 0, back: Math.random() < .5 }); burst = 1; }
let t0 = performance.now();
function frame(now) {
  const t = (now - t0) / 1000;
  g.clearRect(0, 0, W, H);
  const bg = g.createRadialGradient(W * .75, H * .2, 0, W * .75, H * .2, Math.max(W, H) * .8);
  bg.addColorStop(0, 'rgba(129,34,181,.28)'); bg.addColorStop(.5, 'rgba(192,32,184,.06)'); bg.addColorStop(1, 'rgba(7,6,11,0)');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (const s of stars) { g.globalAlpha = .35 + .35 * Math.sin(t * 1.3 + s.p); g.fillStyle = '#efeaf7'; g.beginPath(); g.arc(s.x * W, (s.y * H + t * 4 * s.r) % H, s.r, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  if (nodes.length) {
    /* PC: rechts neben den Geräten (dort ist Luft), Handy: oben hinter dem Profil */
    const cx = W * (W > 820 ? .76 : .5), cy = W > 820 ? H * .7 : H * .16, R = Math.min(W, H) * (W > 820 ? .17 : .13);
    const pos = nodes.map((n, i) => i === 0 ? [cx, cy] : [cx + Math.cos(n.a + t * .08) * R, cy + Math.sin(n.a + t * .08) * R * .62]);
    for (let i = 1; i < pos.length; i++) {
      const lg = g.createLinearGradient(pos[0][0], pos[0][1], pos[i][0], pos[i][1]);
      lg.addColorStop(0, 'rgba(255,122,230,.55)'); lg.addColorStop(1, 'rgba(129,34,181,.15)');
      g.strokeStyle = lg; g.lineWidth = 1.2; g.beginPath(); g.moveTo(...pos[0]); g.lineTo(...pos[i]); g.stroke();
    }
    pulses = pulses.filter(p => (p.t += .018) < 1);
    for (const p of pulses) {
      const [a, b] = p.back ? [pos[p.i], pos[0]] : [pos[0], pos[p.i]], k = p.t;
      const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k;
      g.fillStyle = '#fff'; g.shadowColor = '#ff7ae6'; g.shadowBlur = 18; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); g.shadowBlur = 0;
    }
    pos.forEach(([x, y], i) => {
      const n = nodes[i], core = i === 0, r = core ? 9 + burst * 10 : n.k === 'self' ? 6 : 5;
      const gl = g.createRadialGradient(x, y, 0, x, y, r * 4);
      gl.addColorStop(0, core ? 'rgba(255,122,230,.9)' : 'rgba(192,32,184,.7)'); gl.addColorStop(1, 'rgba(192,32,184,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(x, y, r * 4, 0, 7); g.fill();
      g.fillStyle = n.k === 'self' ? '#8dffb1' : '#fff'; g.beginPath(); g.arc(x, y, r * .55, 0, 7); g.fill();
    });
    burst *= .93;
  }
  if (!reduced) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ===== Ansicht wählen ===== */
let S = null, mode = 'login';
function show(id) { for (const v of ['vNoServer', 'vAuth', 'vMe']) $('#' + v).hidden = v !== id; }
const ICON = {
  windows: 'M3 5.5l7-1v7H3zM11 4.3l10-1.4v8.6H11zM3 12.5h7v7l-7-1zM11 12.5h10v8.6l-10-1.4z',
  android: 'M7 4h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 18h4'
};
function devIcon(p) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', ICON[p] || ICON.windows); s.appendChild(path); return s;
}
function ago(ms) {
  if (!ms) return 'noch nie';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 10) return 'gerade eben';
  if (s < 60) return `vor ${s} s`;
  if (s < 3600) return `vor ${Math.round(s / 60)} min`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} h`;
  return `vor ${Math.round(s / 86400)} Tagen`;
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
function linkRow(t) {
  const b = el('button', 'tabl');
  /* Statt Favicons von fremden Servern: Anfangsbuchstabe in einer Farbe aus dem Hostnamen */
  const h = host(t.url), f = el('i', 'fav', (h.replace(/^(m|mobile)\./, '').charAt(0) || '?').toUpperCase());
  f.style.setProperty('--h', [...h].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7));
  b.append(f, el('span', '', t.title || h), el('small', '', h));
  b.title = t.url;
  b.onclick = () => { api('open', { url: t.url }); toast('Geöffnet: ' + host(t.url)); };
  return b;
}

function render(s) {
  const prev = S; S = s;
  if (!s.configured) { show('vNoServer'); setNodes(0); return; }
  if (!s.signedIn) {
    show('vAuth');
    $('#premNeed').hidden = location.hash !== '#premium';
    setNodes(0);
    if (s.error && !$('#authMsg').textContent) $('#authMsg').textContent = s.error;
    return;
  }
  show('vMe');
  const u = s.user;
  $('#avaI').textContent = (u.name || u.email || '?').trim().charAt(0).toUpperCase();
  $('#meName').textContent = u.name || u.email;
  $('#meMail').textContent = u.email;
  /* Rolle vom Server (nur im SQL-Editor vergebbar) → Abzeichen und eigener Avatar-Look */
  const role = u.role || '', rb = $('#meRole');
  rb.hidden = !role; rb.textContent = { dev: 'DEV', admin: 'ADMIN', tester: 'TESTER' }[role] || '';
  rb.dataset.r = role;
  document.body.dataset.role = role;
  document.body.classList.toggle('syncing', !!s.syncing);
  $('#syncDot').className = 'dot' + (s.syncing ? ' busy' : s.error ? ' err' : '');
  $('#syncTxt').textContent = s.syncing ? 'Synchronisiere …' : s.error ? s.error : 'Synchron · ' + ago(s.lastSync);
  const nTabs = s.devices.reduce((a, d) => a + (d.tabs || []).length, 0);
  for (const [id, v, k] of [['#cBm', s.counts.bm, 'bm'], ['#cHist', s.counts.hist, 'hist'], ['#cTabs', nTabs, 'tabs']]) {
    const e = $(id);
    if (e.textContent !== String(v)) { e.textContent = v; if (prev) { const c = document.querySelector(`.chip-k[data-k="${k}"]`); c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); } }
  }
  const nm = $('#selfName');
  if (document.activeElement !== nm) nm.value = s.device.name;
  $('#selfIco').replaceChildren(devIcon(s.device.platform));
  /* Andere Geräte mit ihren offenen Tabs */
  const sig = JSON.stringify(s.devices);
  if (!prev || JSON.stringify(prev.devices) !== sig) {
    const box = $('#devs'); box.replaceChildren();
    for (const d of s.devices) {
      const c = el('div', 'rdev card glass');
      const head = el('div', 'dev-head');
      const ic = el('span', 'dev-ico'); ic.append(devIcon(d.platform));
      const m = el('div', 'dev-main'); m.append(el('h3', '', d.name || 'Gerät'), el('small', 'muted', `${(d.tabs || []).length} Tabs · ${ago(d.t)}`));
      head.append(ic, m);
      const list = el('div', 'tabs');
      for (const t of d.tabs || []) list.append(linkRow(t));
      if (!(d.tabs || []).length) list.append(el('p', 'muted empty', 'Keine offenen Tabs'));
      c.append(head, list);
      box.append(c);
    }
    $('#devEmpty').hidden = s.devices.length > 0;
    setNodes(1 + s.devices.length);
  }
  if (!prev || JSON.stringify(prev.bookmarks) !== JSON.stringify(s.bookmarks)) {
    const box = $('#bms'); box.replaceChildren();
    for (const b of s.bookmarks.slice(0, 60)) box.append(linkRow(b));
    $('#bmHint').textContent = s.bookmarks.length ? '· auf allen Geräten gleich' : '· noch keine – Stern in der Adressleiste';
  }
  paintPremium(s, prev);
  if (prev && prev.syncing && !s.syncing && !s.error) pulse();
}

/* ===== Premium: nur wenn die Plattform es kennt (Feld fehlt auf Android noch) ===== */
let premJump = location.hash === '#premium';
function paintPremium(s, prev) {
  const box = $('#premium'), p = s.premium;
  box.hidden = !p;
  if (!p) return;
  const dev = s.user && s.user.role === 'dev';
  box.classList.toggle('on', !!p.on);
  document.body.classList.toggle('premium', !!p.on);
  const until = p.until ? new Date(p.until).toLocaleDateString('de-DE') : '';
  $('#premTxt').textContent = p.on ? (dev && !(p.until > Date.now()) ? 'Aktiv · als DEV immer frei' : 'Aktiv · bezahlt bis ' + until) : p.link ? 'Schalte Disko, Lyric Motion und das Welt-Labor frei.' : 'Kommt bald – Bezahlen ist noch nicht eingerichtet.';
  $('#premPrice').textContent = p.on ? 'AKTIV' : p.price || '6 € / Monat';
  $('#premBuy').hidden = !!p.on;
  $('#premBuy').disabled = !p.link;
  $('#premPortal').hidden = !(p.on && p.portal && p.until > Date.now());
  if (prev && prev.premium && !prev.premium.on && p.on) { toast('✦ Premium ist aktiv – viel Spaß!'); box.classList.remove('wow'); void box.offsetWidth; box.classList.add('wow'); }
  if (premJump) { premJump = false; setTimeout(() => box.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }), 200); }
}
$('#premBuy').onclick = async () => {
  const r = await api('premium', {});
  if (r.error) return toast(r.error);
  toast('Stripe-Kasse geöffnet · nach dem Bezahlen hierher zurück');
};
$('#premPortal').onclick = async () => { const r = await api('premium', { portal: true }); if (r.error) toast(r.error); };
$('#premCheck').onclick = async () => { document.body.classList.add('syncing'); const s = await api('sync'); render(s); toast(s.premium && s.premium.on ? '✦ Premium ist aktiv' : 'Noch kein Premium gefunden – kann nach dem Bezahlen eine Minute dauern'); };

/* ===== Anmelden / Registrieren ===== */
const form = $('#authForm');
function setMode(m) {
  mode = m;
  form.classList.toggle('reg', m === 'register');
  for (const b of form.querySelectorAll('.seg button')) b.classList.toggle('on', b.dataset.mode === m);
  $('.go-t').textContent = m === 'register' ? 'Konto erstellen' : 'Anmelden';
  $('#fPw').autocomplete = m === 'register' ? 'new-password' : 'current-password';
  $('#authMsg').textContent = ''; $('#authMsg').className = 'msg';
}
for (const b of form.querySelectorAll('.seg button')) b.onclick = () => setMode(b.dataset.mode);
$('#fPw').addEventListener('input', e => {
  const v = e.target.value; let sc = 0;
  if (v.length >= 8) sc++; if (v.length >= 12) sc++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) sc++; if (/\d/.test(v)) sc++; if (/[^A-Za-z0-9]/.test(v)) sc++;
  $('#meter').style.width = (sc / 5 * 100) + '%';
});
function fail(msg) {
  const m = $('#authMsg'); m.textContent = msg; m.className = 'msg';
  form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
}
form.addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#fEmail').value.trim(), pw = $('#fPw').value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Bitte eine gültige E-Mail eingeben');
  if (pw.length < 8) return fail('Das Passwort braucht mindestens 8 Zeichen');
  if (mode === 'register' && pw !== $('#fPw2').value) return fail('Die Passwörter sind nicht gleich');
  $('#forge').hidden = false;
  const started = Date.now();
  let r;
  try { r = await api(mode, { email, pw, name: $('#fName').value.trim() }); } catch { r = { ok: false, error: 'Keine Verbindung zur App' }; }
  /* Die Schmiede soll man kurz sehen – sie ist der Moment, in dem der Schlüssel entsteht */
  await new Promise(res => setTimeout(res, Math.max(0, 900 - (Date.now() - started))));
  $('#forge').hidden = true;
  if (!r.ok) {
    if (r.confirm) { setMode('login'); const m = $('#authMsg'); m.textContent = r.error; m.className = 'msg ok'; return; }
    return fail(r.error || 'Hat nicht geklappt');
  }
  $('#fPw').value = ''; $('#fPw2').value = '';
  toast(mode === 'register' ? 'Willkommen bei Dulidan!' : 'Willkommen zurück!');
  render(await api('state'));
  pulse();
});

/* ===== Profil-Aktionen ===== */
$('#btnSync').onclick = async () => { document.body.classList.add('syncing'); render(await api('sync')); };
/* Zweimal tippen statt confirm(): die Android-WebView zeigt ohne eigenen Dialog-Code gar keinen */
let outArm = 0;
$('#btnOut').onclick = async () => {
  const b = $('#btnOut');
  if (Date.now() - outArm > 3000) { outArm = Date.now(); b.textContent = 'Wirklich abmelden?'; setTimeout(() => { b.textContent = 'Abmelden'; }, 3000); return; }
  b.textContent = 'Abmelden';
  document.body.classList.add('out-fx');
  await api('logout', {});
  await new Promise(r => setTimeout(r, 500));
  document.body.classList.remove('out-fx');
  setMode('login');
  render(await api('state'));
};
const nm = $('#selfName');
const saveName = async () => { const v = nm.value.trim(); if (v && S && v !== S.device.name) { render(await api('device', { name: v })); toast('Gerät heißt jetzt „' + v + '“'); } };
nm.addEventListener('change', saveName);
nm.addEventListener('keydown', e => { if (e.key === 'Enter') nm.blur(); });

/* Stand laufend nachziehen (Sync im Hintergrund, andere Geräte) */
async function refresh() { try { render(await api('state')); } catch {} }
refresh().then(() => document.body.classList.remove('boot'));
setInterval(() => { if (!document.hidden) refresh(); }, 3000);
