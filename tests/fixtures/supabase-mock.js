/* Dulidan Web · Test-Nachbau von Supabase (GoTrue-Auth + PostgREST für profiles/vault), Port 8795
   Nur was main/account.js und Account.kt brauchen. GET /__dump zeigt den Speicher (Test: nur Datensalat?). */
const http = require('http');
const crypto = require('crypto');
const users = new Map();      /* email → {id, pw, meta} */
const tokens = new Map();     /* access/refresh → userId */
const vault = new Map();      /* userId|app|kind|id → row */
const profiles = new Map();
const roles = new Map();      /* userId → dev/admin/tester (in echt nur per SQL-Editor) */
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
    if (u.pathname === '/__role') { const x = users.get(u.searchParams.get('email')); if (x) roles.set(x.id, u.searchParams.get('role')); return send(res, 200, { ok: !!x }); }
    if (u.pathname === '/__dump') return send(res, 200, { users: [...users.values()].map(x => ({ email: x.email, pw: x.pw })), vault: [...vault.values()], profiles: [...profiles.values()] });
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
