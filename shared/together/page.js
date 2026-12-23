/* Dulidan Web · together/page.js – Handy-Ebene „Zusammen surfen“: hält den Raum (room.js) und zeigt Lobby/Raum
   Brücke DwT (nur in dieser Ebene, von MainActivity): me() · config() · toTab(json) · state(json) · nav(url) · hide() · haptic() · openAccount()
   Von nativ: dwFromTab(json) (Ereignisse aus dem aktiven Tab), dwTab({url,title,priv}), dwShow(), dwBack(), dwJoin(code) bzw. ?join= */
(function () {
  'use strict';
  const B = window.DwT || null;
  const R = window.DwRoom;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ini = n => String(n || '?').trim().charAt(0).toUpperCase();
  const host = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
  const PLAT = { pc: 'PC', android: 'HANDY' };
  const REACTS = ['🔥', '❤️', '😂', '😮', '👏', '💜'];
  const q = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--top', (Number(q.get('top')) || 0) + 'px');
  document.documentElement.style.setProperty('--bot', (Number(q.get('bot')) || 0) + 'px');
  if (q.get('anim') === 'aus') document.body.classList.add('lite');

  const parse = s => { try { return JSON.parse(s); } catch { return null; } };
  const me = () => parse(B && B.me()) || { signedIn: false };
  const cfg = parse(B && B.config()) || {};
  let hub = null, st = { status: 'off', members: [] }, err = '', lastTab = { url: '', title: '' }, known = new Set();
  const inRoom = () => !!(hub && hub.inRoom);
  const haptic = () => { try { B && B.haptic(); } catch {} };

  function ensureHub() {
    if (hub) return hub;
    if (!cfg.url || !cfg.key) { err = 'Kein Server eingerichtet'; return null; }
    const m = me();
    hub = R.createHub({
      url: cfg.url, key: cfg.key, WS: window.WebSocket,
      me: { key: m.key, uid: '', name: m.name || 'Handy', role: m.role || '', platform: 'android' },
      inject: b => { try { B && B.toTab(JSON.stringify(b)); } catch {} },
      navigate: u => { try { B && B.nav(u); } catch {} },
      emit: s => { greet(s); st = s; try { B && B.state(JSON.stringify({ live: s.status === 'live', code: s.codeFmt, n: s.members.length })); } catch {} render(); }
    });
    hub.setTab(lastTab);
    return hub;
  }
  /* Wer kommt, wer geht: kurze Meldung über die App */
  function greet(s) {
    const now = new Set(s.members.filter(m => !m.me).map(m => m.key));
    if (s.status === 'live' && st.status === 'live') {
      for (const m of s.members) if (!m.me && !known.has(m.key)) toast(m.name + ' ist da · ' + (PLAT[m.platform] || ''));
      for (const k of known) if (!now.has(k)) { const m = st.members.find(x => x.key === k); if (m) toast(m.name + ' ist gegangen'); }
    }
    known = now;
  }
  const toast = t => { try { B && B.toast && B.toast(t); } catch {} };

  /* ===== Anzeige ===== */
  function render() {
    const body = $('body');
    const m = me();
    if (!m.signedIn) {
      const b = el('button', 'btn', 'Mit Dulidan-Konto anmelden'); b.id = 'acc';
      b.onclick = () => { try { B && B.openAccount(); } catch {} };
      return body.replaceChildren(orbit(), el('p', 'txt', 'Surft gemeinsam, Handy und PC gemischt: Ihr seht die Zeiger der anderen, Videos laufen bei allen gleich, und wer will, folgt einem anderen auf jede Seite.'), b);
    }
    if (!inRoom()) return body.replaceChildren(...lobby());
    body.replaceChildren(...room());
  }
  function orbit() {
    const o = el('div', 'orbit'); o.appendChild(el('b', 'core', 'D'));
    ['#ff7ae6', '#7af3ff', '#ffe27a'].forEach((c, i) => { const d = el('i'); d.style.setProperty('--c', c); d.style.setProperty('--i', i); o.appendChild(d); });
    return o;
  }
  function lobby() {
    const create = el('button', 'btn', '+ Raum erstellen'); create.id = 'create';
    create.onclick = () => { const h = ensureHub(); if (!h) return render(); h.setMe(meKey()); h.create(); haptic(); render(); };
    const inp = el('input', 'code-in'); inp.id = 'codeIn'; inp.placeholder = 'ABCD-123'; inp.maxLength = 8; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('autocapitalize', 'characters');
    inp.oninput = () => { const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7); inp.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v; };
    const go = el('button', 'btn ghost', 'Beitreten'); go.id = 'join';
    const join = () => {
      if (!R.normCode(inp.value)) { err = 'Der Code hat 7 Zeichen, z. B. ABCD-123'; return render(); }
      const h = ensureHub(); if (!h) return render();
      h.setMe(meKey()); h.join(inp.value); err = ''; haptic(); render();
    };
    go.onclick = join; inp.onkeydown = e => { if (e.key === 'Enter') join(); };
    const j = el('div', 'join'); j.append(inp, go);
    const e = el('p', 'err', err || st.error || ''); e.id = 'err';
    return [orbit(), el('p', 'txt', 'Erstelle einen Raum und gib den Code weiter. Am PC: Knopf „Zusammen surfen“ oben rechts.'), create, el('div', 'or', 'ODER CODE EINGEBEN'), j, e];
  }
  function meKey() { const m = me(); return { key: m.key, uid: '', name: m.name || 'Handy', role: m.role || '', platform: 'android' }; }
  function room() {
    const s = el('div', 'status ' + st.status); s.append(el('i'), document.createTextNode(st.status === 'live' ? 'LIVE · ' + st.members.length + ' IM RAUM' : st.status === 'error' ? (st.error || 'FEHLER').toUpperCase() : 'VERBINDE …'));
    const code = el('div', 'code mono', st.codeFmt); code.id = 'code';
    const share = el('button', 'btn ghost', 'Code teilen');
    share.onclick = () => { if (navigator.share) navigator.share({ text: 'Komm in meinen Dulidan-Raum: ' + st.codeFmt }).catch(() => {}); else navigator.clipboard && navigator.clipboard.writeText(st.codeFmt); };
    const leave = el('button', 'btn ghost', 'Verlassen'); leave.id = 'leave';
    leave.onclick = () => { hub.leave(); known = new Set(); st = { status: 'off', members: [] }; try { B && B.state(JSON.stringify({ live: false })); } catch {} haptic(); render(); };
    const acts = el('div', 'acts'); acts.append(share, leave);
    const list = el('div', 'list'); list.id = 'list';
    for (const m of st.members) list.appendChild(member(m));
    const rx = el('div', 'rx');
    for (const e of REACTS) { const b = el('button', '', e); b.onclick = () => { hub.react(e); haptic(); }; rx.appendChild(b); }
    const out = [s, code, acts, el('div', 'sub', 'IM RAUM'), list];
    if (st.members.length < 2) out.push(el('p', 'txt dim', 'Noch allein. Schick den Code an Freunde: Am PC Knopf „Zusammen surfen“, am Handy Menü → „Zusammen“.'));
    out.push(el('div', 'sub', 'REAKTION'), rx);
    if (st.tab && st.tab.priv) out.push(el('p', 'txt dim', 'Dein Tab ist privat: Die anderen sehen nicht, wo du bist.'));
    return out;
  }
  function member(m) {
    const d = el('div', 'm' + (st.follow === m.key ? ' fol' : '')); d.style.setProperty('--c', m.color); d.dataset.key = m.key;
    const n = el('div', 'n'); n.append(el('span', '', m.name + (m.me ? ' (du)' : '')), el('em', '', PLAT[m.platform] || String(m.platform).toUpperCase()));
    if (m.role) n.appendChild(el('em', 'role', m.role.toUpperCase()));
    if (!m.me && m.same) n.appendChild(el('em', 'same', 'HIER'));
    const who = el('div', 'who'); who.append(n, el('small', '', m.url ? (m.title || host(m.url)) + ' · ' + host(m.url) : 'Startseite oder privat'));
    d.append(el('b', 'ava', ini(m.name)), who);
    if (!m.me) {
      const mb = el('div', 'mb');
      if (m.url && !m.same) { const h = el('button', 'btn ghost sm', 'Hin'); h.onclick = () => { try { B && B.nav(m.url); B && B.hide(); } catch {} }; mb.appendChild(h); }
      const f = el('button', 'btn sm' + (st.follow === m.key ? ' on' : ''), st.follow === m.key ? 'Folge ich' : 'Folgen');
      f.className += ' follow';
      f.onclick = () => { const on = st.follow !== m.key; hub.setFollow(on ? m.key : null); haptic(); if (on) { toast('Du folgst ' + m.name); try { B && B.hide(); } catch {} } };
      mb.appendChild(f); d.appendChild(mb);
    }
    return d;
  }

  /* ===== Von nativ ===== */
  window.dwFromTab = s => { if (!hub || !hub.inRoom) return; const l = typeof s === 'string' ? parse(s) : s; if (Array.isArray(l) && l.length) hub.fromTab(l); };
  window.dwTab = t => { lastTab = t || { url: '', title: '' }; if (hub) hub.setTab(lastTab); };
  window.dwShow = () => render();
  window.dwBack = () => { try { B && B.hide(); } catch {} };
  /* „Beitreten“ aus der Freunde-Liste: direkt in den Raum (verlässt einen anderen offenen Raum vorher) */
  window.dwJoin = code => {
    const c = R.normCode(String(code || '')); if (!c) return;
    const h = ensureHub(); if (!h) return render();
    if (h.inRoom && h.state().code === c) return render();
    if (h.inRoom) h.leave(true);
    h.setMe(meKey()); h.join(c); err = ''; render();
  };
  $('close').onclick = () => { try { B && B.hide(); } catch {} };
  render();
  if (q.get('join')) window.dwJoin(q.get('join'));
})();
