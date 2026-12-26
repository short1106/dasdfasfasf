/* Dulidan Web · Test-Nachbau von Supabase (GoTrue-Auth + PostgREST für profiles/vault/status + Freunde-rpc), Port 8795
   Nur was main/account.js und Account.kt brauchen. GET /__dump zeigt den Speicher (Test: nur Datensalat?). */
const http = require('http');
const crypto = require('crypto');
const users = new Map();      /* email → {id, pw, meta} */
const tokens = new Map();     /* access/refresh → userId */
const vault = new Map();      /* userId|app|kind|id → row */
const profiles = new Map();
const roles = new Map();
const premium = new Map();    /* userId → bis (ms); in echt schreibt nur der Stripe-Webhook */      /* userId → dev/admin/tester (in echt nur per SQL-Editor) */
/* Freunde wie supabase/schema.sql: Code je Profil, Anfragen a→b, Status je Konto+App, nur über die rpc-Funktionen */
const codes = new Map();      /* userId → Freundescode */
const friends = new Map();    /* a|b → {a, b, status, created_at} */
const status = new Map();     /* userId|app → {app, state, at} */
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => { let c; do { c = ''; for (let i = 0; i < 8; i++) c += ALPHA[crypto.randomInt(31)]; } while ([...codes.values()].includes(c)); return c; };
const nameOf = id => { const p = profiles.get(id); if (p && p.name) return p.name; const u = [...users.values()].find(x => x.id === id); return (u && u.meta && u.meta.name) || ''; };
const graffiti = [];         /* {id, user_id, page, bucket, kind, body, x, y, stars, vis, hidden, at} */
const reports = new Map();    /* gid → Set(uid) */
let gid = 0;
const isFriend = (a, b) => [...friends.values()].some(f => f.status === 'accepted' && ((f.a === a && f.b === b) || (f.a === b && f.b === a)));
function rpc(fn, uid, j) {
  /* Graffiti wie supabase/schema.sql: Lesen je Eimer, Sichtbarkeit alle/freunde, Bremse 30/h, ab 3 Meldungen ausgeblendet */
  if (fn === 'dulidan_graffiti_holen') {
    if (!/^[0-9a-f]{4}$/.test(j.p_bucket || '')) return { __err: 'Eimer ungültig' };
    return graffiti.filter(g => g.bucket === j.p_bucket && (!g.hidden || g.user_id === uid) && (g.vis === 'alle' || g.user_id === uid || isFriend(uid, g.user_id)))
      .sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, 600)
      .map(g => ({ id: g.id, page: g.page, kind: g.kind, body: g.body, x: g.x, y: g.y, stars: g.stars, vis: g.vis, at: g.at, name: nameOf(g.user_id), color: null, role: roles.get(g.user_id) || null, mine: g.user_id === uid, friend: isFriend(uid, g.user_id) }));
  }
  if (fn === 'dulidan_graffiti_schreiben') {
    if (!/^[0-9a-f]{64}$/.test(j.p_page || '')) return { ok: false, error: 'Seite ungültig' };
    if (!['note', 'egg', 'rate'].includes(j.p_kind)) return { ok: false, error: 'Art ungültig' };
    if (j.p_kind !== 'rate' && !String(j.p_body || '').trim()) return { ok: false, error: 'Text fehlt' };
    if (graffiti.filter(g => g.user_id === uid && Date.now() - Date.parse(g.at) < 3600e3).length >= 30) return { ok: false, error: 'Höchstens 30 Graffiti pro Stunde' };
    if (j.p_kind === 'rate') {
      if (!(j.p_stars >= 1 && j.p_stars <= 5)) return { ok: false, error: '1 bis 5 Sterne' };
      for (let i = graffiti.length - 1; i >= 0; i--) if (graffiti[i].user_id === uid && graffiti[i].page === j.p_page && graffiti[i].kind === 'rate') graffiti.splice(i, 1);
    }
    const c = v => Math.min(1, Math.max(0, Number(v) || 0));
    graffiti.push({ id: ++gid, user_id: uid, page: j.p_page, bucket: j.p_page.slice(0, 4), kind: j.p_kind, body: String(j.p_body || '').slice(0, 280), x: c(j.p_x ?? 0.5), y: c(j.p_y), stars: j.p_kind === 'rate' ? j.p_stars : null, vis: j.p_vis === 'freunde' ? 'freunde' : 'alle', hidden: false, at: new Date().toISOString() });
    return { ok: true, id: gid };
  }
  if (fn === 'dulidan_graffiti_loeschen') { const i = graffiti.findIndex(g => g.id === Number(j.p_id) && g.user_id === uid); if (i >= 0) graffiti.splice(i, 1); return null; }
  if (fn === 'dulidan_graffiti_melden') {
    const g = graffiti.find(x => x.id === Number(j.p_id));
    if (g && g.user_id !== uid) { const r = reports.get(g.id) || new Set(); r.add(uid); reports.set(g.id, r); if (r.size >= 3) g.hidden = true; }
    return null;
  }
  const pair = (x, y) => friends.get(x + '|' + y);
  if (fn === 'dulidan_freund_anfragen') {
    const code = String(j.p_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const other = [...codes.entries()].find(([, c]) => c === code);
    if (!other) return { ok: false, error: 'Diesen Code gibt es nicht' };
    const o = other[0];
    if (o === uid) return { ok: false, error: 'Das ist dein eigener Code' };
    if (pair(o, uid)) { pair(o, uid).status = 'accepted'; return { ok: true, status: 'accepted', name: nameOf(o) }; }
    if (pair(uid, o)) return { ok: true, status: pair(uid, o).status, name: nameOf(o) };
    friends.set(uid + '|' + o, { a: uid, b: o, status: 'pending', created_at: new Date().toISOString() });
    return { ok: true, status: 'pending', name: nameOf(o) };
  }
  if (fn === 'dulidan_freund_annehmen') { const f = pair(j.p_id, uid); if (f) f.status = 'accepted'; return null; }
  if (fn === 'dulidan_freund_entfernen') { friends.delete(uid + '|' + j.p_id); friends.delete(j.p_id + '|' + uid); return null; }
  if (fn === 'dulidan_freunde') {
    const list = [...friends.values()].filter(f => f.a === uid || f.b === uid).map(f => {
      const id = f.a === uid ? f.b : f.a;
      const apps = f.status === 'accepted' ? [...status.entries()].filter(([k]) => k.startsWith(id + '|')).map(([, v]) => v).sort((x, y) => (x.at < y.at ? 1 : -1)) : [];
      return { id, name: nameOf(id), color: null, role: roles.get(id) || null, status: f.status, dir: f.a === uid ? 'out' : 'in', since: f.created_at, apps };
    });
    return { code: codes.get(uid), now: new Date().toISOString(), friends: list };
  }
  return undefined;
}
let tick = 0;
const srvNow = () => { tick++; const d = new Date(Date.now()); return d.toISOString().replace('Z', String(tick % 1000).padStart(3, '0') + '+00:00'); };
const cmpSrv = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function session(u) {
  const access = 'a' + crypto.randomBytes(12).toString('hex'), refresh = 'r' + crypto.randomBytes(12).toString('hex');
  tokens.set(access, u.id); tokens.set(refresh, u.id);
  return { access_token: access, refresh_token: refresh, expires_in: Number(process.env.MOCK_EXPIRES || 3600), token_type: 'bearer', user: { id: u.id, email: u.email, user_metadata: u.meta } };
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };

http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/__premium') { const x = users.get(u.searchParams.get('email')); if (x) { const d = Number(u.searchParams.get('days') || 30); if (d > 0) premium.set(x.id, Date.now() + d * 864e5); else premium.delete(x.id); } return send(res, 200, { ok: !!x }); }
    if (u.pathname === '/__role') { const x = users.get(u.searchParams.get('email')); if (x) roles.set(x.id, u.searchParams.get('role')); return send(res, 200, { ok: !!x }); }
    /* Test-Haken: Status eines Kontos von außen setzen (z. B. „Max hört in Dulidan Music“) */
    if (u.pathname === '/__status') { const x = users.get(u.searchParams.get('email')); if (x) status.set(x.id + '|' + u.searchParams.get('app'), { app: u.searchParams.get('app'), state: JSON.parse(u.searchParams.get('state') || '{}'), at: new Date(Date.now() - Number(u.searchParams.get('ago') || 0) * 1000).toISOString() }); return send(res, 200, { ok: !!x }); }
    if (u.pathname === '/__graffiti') return send(res, 200, graffiti);
    if (u.pathname === '/__dump') return send(res, 200, { users: [...users.values()].map(x => ({ id: x.id, email: x.email, pw: x.pw })), vault: [...vault.values()], profiles: [...profiles.values()] });
    if (!req.headers.apikey) return send(res, 401, { message: 'No API key found in request' });
    let j = null; try { j = body ? JSON.parse(body) : null; } catch {}
    const bearer = String(req.headers.authorization || '').replace(/^Bearer /, '');
    /* Wie Supabase mit neuen Schlüsseln: sb_publishable_… ist kein JWT und darf nicht als Bearer kommen */
    if (/^sb_/.test(bearer)) return send(res, 401, { message: 'Invalid JWT: unable to parse or verify signature' });
    const uid = tokens.get(bearer);

    if (u.pathname === '/auth/v1/signup' && req.method === 'POST') {
      const email = String(j.email || '').toLowerCase();
      if (users.has(email)) return send(res, 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
      const user = { id: crypto.randomUUID(), email, pw: j.password, meta: (j.data) || {} };
      users.set(email, user);
      codes.set(user.id, newCode());
      if (process.env.MOCK_CONFIRM) return send(res, 200, { id: user.id, email, user_metadata: user.meta });
      return send(res, 200, session(user));
    }
    if (u.pathname === '/auth/v1/token' && req.method === 'POST') {
      if (u.searchParams.get('grant_type') === 'password') {
        const user = users.get(String(j.email || '').toLowerCase());
        if (!user || user.pw !== j.password) return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        return send(res, 200, session(user));
      }
      const id = tokens.get(j && j.refresh_token);
      const user = [...users.values()].find(x => x.id === id);
      if (!user) return send(res, 400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
      tokens.delete(j.refresh_token);
      return send(res, 200, session(user));
    }
    if (u.pathname === '/auth/v1/logout') { tokens.delete(bearer); return send(res, 204); }

    if (!uid) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
    if (u.pathname === '/rest/v1/profiles' && req.method === 'POST') { profiles.set(uid, { ...j, id: uid }); return send(res, 201); }
    if (u.pathname === '/rest/v1/vault' && req.method === 'POST') {
      for (const r of Array.isArray(j) ? j : [j]) {
        if (!r.kind || !r.id || typeof r.data !== 'string') return send(res, 400, { message: 'bad row' });
        vault.set([uid, r.app || 'web', r.kind, r.id].join('|'), { user_id: uid, app: r.app || 'web', kind: r.kind, id: r.id, data: r.data, deleted: !!r.deleted, srv: srvNow() });
      }
      return send(res, 201);
    }
    if (u.pathname.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
      const out = rpc(u.pathname.slice(13), uid, j || {});
      if (out === undefined) return send(res, 404, { message: 'Could not find the function' });
      if (out && out.__err) return send(res, 400, { message: out.__err });
      return out === null ? send(res, 204) : send(res, 200, out);
    }
    if (u.pathname === '/rest/v1/status' && req.method === 'POST') {
      if (!/merge-duplicates/.test(req.headers.prefer || '')) return send(res, 409, { message: 'duplicate key value violates unique constraint "status_pkey"' });
      const app = String(j.app || '');
      if (!/^[a-z0-9-]{1,32}$/.test(app) || JSON.stringify(j.state || {}).length > 2000) return send(res, 400, { message: 'check constraint' });
      status.set(uid + '|' + app, { app, state: j.state || {}, at: new Date().toISOString() });
      return send(res, 201);
    }
    if (u.pathname === '/rest/v1/friends' || u.pathname === '/rest/v1/status') return send(res, 403, { code: '42501', message: 'new row violates row-level security policy' });
    if (u.pathname === '/rest/v1/premium' && req.method === 'GET') return send(res, 200, premium.has(uid) ? [{ until: new Date(premium.get(uid)).toISOString(), status: 'active' }] : []);
    if (u.pathname === '/rest/v1/premium') return send(res, 403, { code: '42501', message: 'new row violates row-level security policy' });
    if (u.pathname === '/rest/v1/roles' && req.method === 'GET') return send(res, 200, roles.has(uid) ? [{ role: roles.get(uid) }] : []);
    if (u.pathname === '/rest/v1/roles') return send(res, 403, { code: '42501', message: 'new row violates row-level security policy' });
    if (u.pathname === '/rest/v1/vault' && req.method === 'GET') {
      const app = (u.searchParams.get('app') || 'eq.web').slice(3);
      const gt = u.searchParams.get('srv'), lim = Number(u.searchParams.get('limit') || 1000);
      const rows = [...vault.values()].filter(r => r.user_id === uid && r.app === app && (!gt || cmpSrv(r.srv, gt.slice(3)) > 0)).sort((a, b) => cmpSrv(a.srv, b.srv)).slice(0, lim);
      return send(res, 200, rows.map(r => ({ kind: r.kind, id: r.id, data: r.data, srv: r.srv })));
    }
    send(res, 404, { message: 'not found' });
  });
}).listen(Number(process.env.MOCK_PORT || 8795), () => console.log('supabase mock 8795'));
