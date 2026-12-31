/* Dulidan Web · Test-Nachbau von Supabase Realtime (Phoenix vsn 1.0.0: phx_join, presence track, broadcast, heartbeat), Port 8793
   WebSocket von Hand (nur Textrahmen), damit kein Paket nötig ist. Verhalten wie gegen das echte Projekt gemessen:
   presence_state beim Beitritt, presence_diff an alle (auch an sich selbst), broadcast ohne self. GET /__log zeigt die Ereignisse. */
const http = require('http');
const crypto = require('crypto');
const PORT = Number(process.env.RT_PORT || 8793);
const topics = new Map();   /* topic → Set(client) */
const log = [];

function frame(str) {
  const b = Buffer.from(str);
  const head = b.length < 126 ? Buffer.from([0x81, b.length]) : b.length < 65536 ? Buffer.from([0x81, 126, b.length >> 8, b.length & 255]) : null;
  return Buffer.concat([head, b]);
}
function send(c, obj) { if (!c.dead) c.sock.write(frame(JSON.stringify(obj))); }
const presenceOf = t => { const o = {}; for (const c of topics.get(t) || []) if (c.meta[t]) o[c.key[t]] = { metas: [c.meta[t]] }; return o; };
function toAll(t, obj, except) { for (const c of topics.get(t) || []) if (c !== except) send(c, obj); }

function onMsg(c, m) {
  const t = m.topic;
  if (t === 'phoenix') return send(c, { topic: 'phoenix', event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref });
  if (m.event === 'phx_join') {
    if (!topics.has(t)) topics.set(t, new Set());
    topics.get(t).add(c);
    c.key[t] = (m.payload.config && m.payload.config.presence && m.payload.config.presence.key) || crypto.randomUUID();
    send(c, { topic: t, event: 'phx_reply', payload: { status: 'ok', response: { postgres_changes: [] } }, ref: m.ref });
    send(c, { topic: t, event: 'presence_state', payload: presenceOf(t), ref: null });
    log.push({ join: t, key: c.key[t] });
    return;
  }
  if (m.event === 'presence' && m.payload.type === 'presence' && m.payload.event === 'track') {
    const old = c.meta[t];
    c.meta[t] = { ...m.payload.payload, phx_ref: crypto.randomBytes(6).toString('hex') };
    send(c, { topic: t, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref });
    toAll(t, { topic: t, event: 'presence_diff', payload: { joins: { [c.key[t]]: { metas: [c.meta[t]] } }, leaves: old ? { [c.key[t]]: { metas: [old] } } : {} }, ref: null });
    return;
  }
  if (m.event === 'broadcast') {
    log.push({ bc: m.payload.event, from: m.payload.payload && m.payload.payload.f });
    toAll(t, { topic: t, event: 'broadcast', payload: { event: m.payload.event, payload: m.payload.payload, type: 'broadcast' }, ref: null }, c);
    return;
  }
  if (m.event === 'phx_leave') { drop(c, t); send(c, { topic: t, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref }); }
}
function drop(c, t) {
  const set = topics.get(t);
  if (!set || !set.has(c)) return;
  set.delete(c);
  const meta = c.meta[t]; delete c.meta[t];
  if (meta) toAll(t, { topic: t, event: 'presence_diff', payload: { joins: {}, leaves: { [c.key[t]]: { metas: [meta] } } }, ref: null });
}

const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/__log')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(log)); }
  res.writeHead(404); res.end();
});
srv.on('upgrade', (req, sock) => {
  if (!/^\/realtime\/v1\/websocket/.test(req.url) || !/apikey=/.test(req.url)) { sock.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  const c = { sock, key: {}, meta: {}, dead: false };
  let buf = Buffer.alloc(0);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15, masked = buf[1] & 128;
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const mk = masked ? buf.subarray(off, off + 4) : null; if (masked) off += 4;
      if (buf.length < off + len) return;
      const p = Buffer.from(buf.subarray(off, off + len));
      if (mk) for (let i = 0; i < p.length; i++) p[i] ^= mk[i & 3];
      buf = buf.subarray(off + len);
      if (op === 8) { sock.end(); return; }
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, p.length]), p])); continue; }
      if (op === 1) { try { onMsg(c, JSON.parse(p.toString())); } catch (e) { console.error(e); } }
    }
  });
  const bye = () => { if (c.dead) return; c.dead = true; for (const t of [...topics.keys()]) drop(c, t); };
  sock.on('close', bye); sock.on('error', bye);
});
srv.listen(PORT, () => console.log('realtime mock ' + PORT));
