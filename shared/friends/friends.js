/* Dulidan Web · friends/friends.js – Freunde-Seite am Handy (klassisches Skript)
   Aufbau: API (/api/friends?op=…&b=<json>, nur mit x-dw, beantwortet von Friends.kt) · Sternenhimmel · Anzeige (ohne Konto / Code / Liste)
   · Befehle · Takt (alle 4 s den Stand aus der App holen; der Server wird dort alle 30 s gefragt)
   Alles mit createElement/textContent, nie fremdes HTML. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ini = n => String(n || '?').trim().charAt(0).toUpperCase();
  const HUES = ['#ff7ae6', '#7af3ff', '#ffe27a', '#9d7aff', '#7aff9d', '#ff9d5c', '#5cb8ff', '#ff5c8a'];
  const colorOf = f => f.color || HUES[[...String(f.id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
  const fmtRoom = r => r.slice(0, 4) + '-' + r.slice(4);
  let st = { friends: [] }, msg = '', sure = '', typing = false;

  async function api(op, b) {
    try {
      const r = await fetch('/api/friends?op=' + op + (b ? '&b=' + encodeURIComponent(JSON.stringify(b)) : ''), { headers: { 'x-dw': '1' }, cache: 'no-store' });
      return await r.json();
    } catch { return { ...st, error: 'App antwortet nicht' }; }
  }
  let toastT = 0;
  function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2400); }

  /* ===== Sternenhimmel: ruhig, wenige Punkte, pausiert im Hintergrund ===== */
  (function sky() {
    const c = $('sky'), g = c.getContext('2d');
    const P = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.6 + .3, s: Math.random() * 2 + .5 }));
    function f(t) {
      if (document.hidden) return requestAnimationFrame(f);
      const W = c.width = innerWidth, H = c.height = innerHeight;
      const gr = g.createRadialGradient(W / 2, -H * .1, 0, W / 2, -H * .1, H);
      gr.addColorStop(0, 'rgba(129,34,181,.45)'); gr.addColorStop(1, 'rgba(7,6,11,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (const p of P) { g.globalAlpha = .35 + .35 * Math.sin(t / 900 * p.s + p.x * 9); g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x * W, p.y * H, p.r, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      requestAnimationFrame(f);
    }
    if (new URLSearchParams(location.search).get('anim') === 'aus') document.body.classList.add('lite'); else requestAnimationFrame(f);
  })();

  /* ===== Anzeige ===== */
  function ago(ms) {
    if (ms == null) return 'noch nie online';
    const m = Math.round(ms / 60000);
    if (m < 60) return 'zuletzt vor ' + Math.max(1, m) + ' Min.';
    const h = Math.round(m / 60);
    return h < 48 ? 'zuletzt vor ' + h + ' Std.' : 'zuletzt vor ' + Math.round(h / 24) + ' Tagen';
  }
  function line(f) {
    if (f.status === 'pending') return f.dir === 'in' ? 'möchte dein Freund sein' : 'Anfrage gesendet · wartet …';
    const a = f.apps && f.apps[0];
    if (!f.online || !a) return ago(f.lastSeen);
    const bits = [a.label];
    if (a.room) bits.push('im Raum ' + fmtRoom(a.room));
    else if (a.what === 'hört' || a.app === 'music') bits.push(a.detail ? 'hört ' + a.detail : 'hört Musik');
    else if (a.detail || a.host) bits.push(a.detail || a.host);
    else if (a.what) bits.push(a.what);
    return bits.join(' · ');
  }
  function render() {
    const body = $('body');
    const cnt = $('cnt');
    cnt.textContent = st.online ? st.online + ' ONLINE' : ''; cnt.classList.toggle('on', !!st.online);
    if (st.configured === false) return body.replaceChildren(el('p', 'txt', 'Kein Konto-Server eingerichtet.'));
    if (!st.signedIn) {
      const net = el('div', 'net'); net.appendChild(el('b', '', 'D'));
      ['#7aff9d', '#7af3ff', '#ff7ae6'].forEach((c, i) => { const d = el('i'); d.style.setProperty('--c', c); d.style.setProperty('--i', i); net.appendChild(d); });
      const h1 = el('h1'); h1.append('Ein Freundeskreis für ', el('em', '', 'alle Dulidan-Apps'));
      const hero = el('div', 'hero'); hero.append(net, h1, el('p', 'txt', 'Sieh, wer gerade online ist, in welcher App und wo, und spring mit einem Tipp in ihren Zusammen-Raum.'));
      const b = el('a', 'btn'); b.textContent = 'Mit Dulidan-Konto anmelden'; b.href = '../account/index.html'; b.id = 'login';
      b.style.cssText = 'display:grid;place-items:center;text-decoration:none';
      return body.replaceChildren(hero, b);
    }
    const acc = st.friends.filter(f => f.status === 'accepted');
    const inc = st.friends.filter(f => f.status === 'pending' && f.dir === 'in');
    const out = st.friends.filter(f => f.status === 'pending' && f.dir === 'out');
    const code = el('div', 'code', st.codeFmt || '…'); code.id = 'code';
    code.appendChild(el('small', '', 'Dein Freundescode · tippen zum Teilen'));
    code.onclick = shareCode;
    const inp = el('input'); inp.id = 'codeIn'; inp.placeholder = 'ABCD-2345'; inp.maxLength = 9; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('autocapitalize', 'characters');
    inp.oninput = () => { typing = true; if (msg) { msg = ''; $('err').textContent = st.error || ''; } const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); inp.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v; };
    inp.onblur = () => { typing = false; };
    inp.onkeydown = e => { if (e.key === 'Enter') add(); };
    const go = el('button', 'btn', '+'); go.id = 'add'; go.onclick = add;
    const addRow = el('div', 'add'); addRow.append(inp, go);
    const err = el('p', 'err', msg || st.error || ''); err.id = 'err';
    const share = el('div', 'share'); share.id = 'share';
    [['aus', 'Unsichtbar'], ['app', 'Online + Raum'], ['alles', 'Auch die Seite']].forEach(([k, l]) => {
      const b = el('button', st.share === k ? 'on' : '', l); b.dataset.k = k;
      b.onclick = async () => { set(await api('share', { v: k })); toast(k === 'aus' ? 'Du bist jetzt unsichtbar' : 'Freunde sehen: ' + l); };
      share.appendChild(b);
    });
    const list = (arr, id) => { const d = el('div', 'list'); if (id) d.id = id; arr.forEach((f, i) => d.appendChild(row(f, i))); return d; };
    body.replaceChildren(...[
      code, addRow, err,
      inc.length ? el('div', 'sub', 'ANFRAGEN') : null, inc.length ? list(inc, 'inc') : null,
      el('div', 'sub', acc.length ? 'FREUNDE · ' + (st.online || 0) + ' ONLINE' : 'FREUNDE'),
      acc.length ? list(acc, 'list') : el('p', 'txt dim', 'Noch keine Freunde. Tauscht eure Codes aus, dann seht ihr euch hier, egal ob am PC, am Handy oder in Dulidan Music.'),
      out.length ? el('div', 'sub', 'GESENDET') : null, out.length ? list(out) : null,
      el('div', 'sub', 'WAS FREUNDE VON DIR SEHEN'), share,
      el('p', 'txt dim', st.share === 'alles' ? 'Freunde sehen die Seite, die du gerade offen hast.' : st.share === 'aus' ? 'Du erscheinst offline, siehst deine Freunde aber weiter.' : 'Freunde sehen, dass du online bist und in welchem Zusammen-Raum, aber keine Seiten.')
    ].filter(Boolean));
  }
  function row(f, i) {
    const a = f.apps && f.apps[0];
    const d = el('div', 'm' + (f.online ? ' live' : '')); d.style.setProperty('--c', colorOf(f)); d.style.setProperty('--n', i); d.dataset.id = f.id;
    const av = el('b', 'ava', ini(f.name)); av.appendChild(el('i', 'dot'));
    const n = el('div', 'n'); n.appendChild(el('span', '', f.name));
    if (f.role) n.appendChild(el('em', 'role', f.role.toUpperCase()));
    if (f.online && a) n.appendChild(el('em', 'app-' + a.app, a.app === 'web-android' ? 'HANDY' : a.app.toUpperCase()));
    const who = el('div', 'who'); who.append(n, el('small', '', line(f)));
    const mb = el('div', 'mb');
    const btn = (t, cls, fn) => { const b = el('button', 'btn sm ' + cls, t); b.onclick = fn; mb.appendChild(b); return b; };
    if (f.status === 'pending' && f.dir === 'in') {
      btn('Annehmen', 'acc', async () => { set(await api('accept', { id: f.id })); toast('Du bist jetzt mit ' + f.name + ' befreundet'); });
      btn('✕', 'ghost', async () => set(await api('remove', { id: f.id })));
    } else if (f.status === 'pending') btn('Zurück', 'ghost', async () => set(await api('remove', { id: f.id })));
    else {
      if (f.online && a && a.room) btn('Beitreten', 'join', async () => { await api('join', { room: a.room }); toast('Du gehst zu ' + f.name + ' in den Raum'); });
      /* Entfernen braucht zwei Tipps */
      btn(sure === f.id ? 'Sicher?' : '✕', 'ghost x' + (sure === f.id ? ' sure' : ''), async () => {
        if (sure !== f.id) { sure = f.id; render(); setTimeout(() => { if (sure === f.id) { sure = ''; render(); } }, 3000); return; }
        sure = ''; set(await api('remove', { id: f.id })); toast(f.name + ' entfernt');
      });
    }
    d.append(av, who, mb);
    return d;
  }

  /* ===== Befehle ===== */
  async function add() {
    const v = ($('codeIn') || {}).value || '';
    const r = await api('add', { code: v });
    const res = r.result || {};
    msg = res.ok ? '' : res.error || r.error || 'Ging nicht';
    typing = false; set(r);
    if (res.ok) toast(res.status === 'accepted' ? '★ Du bist jetzt mit ' + res.name + ' befreundet' : 'Anfrage an ' + res.name + ' gesendet');
  }
  function shareCode() {
    if (!st.codeFmt) return;
    const t = 'Füg mich bei Dulidan hinzu: ' + st.codeFmt;
    if (navigator.share) navigator.share({ text: t }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(st.codeFmt).then(() => toast('Code kopiert')).catch(() => {});
  }
  function set(s) {
    if (!s) return;
    st = s;
    /* Beim Tippen nicht neu zeichnen, sonst verschwindet die Eingabe */
    if (!typing) render();
  }

  api('state').then(set);
  setInterval(() => { if (!document.hidden) api('state').then(set); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) api('refresh').then(set); });
})();
