/* Dulidan Web · Test Fernbedienungs-Leitung (shared/remote/link.js) gegen den Realtime-Nachbau (8793)
   Prüft: PC + Handy finden sich (Namen verschlüsselt), Befehl kommt an, Antwort zurück, fremder Schlüssel sieht nichts,
   Wiederholung (gleiche verschlüsselte Nachricht nochmal) wird verworfen, Server sieht nur Datensalat. */
const L = require('../../shared/remote/link.js');
const crypto = require('node:crypto');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (n, c) => { console.log((c ? 'OK   ' : 'FEHL ') + n); if (!c) fails++; };
const RT = process.env.RT_BASE || 'http://127.0.0.1:8793';
(async () => {
  const rk = crypto.randomBytes(32).toString('hex'), other = crypto.randomBytes(32).toString('hex');
  const got = { pc: [], phone: [], spy: [] };
  let wire = [];
  /* Mithörer auf dem Draht: WebSocket-Klasse, die alles Gesendete mitschreibt */
  class SpyWS extends WebSocket { send(d) { wire.push(String(d)); super.send(d); } }
  const mk = (key, name, role, k, box) => L.createLink({ url: RT, key: 'test', WS: SpyWS, rk: k, me: { key, name, role, platform: role === 'pc' ? 'windows' : 'android' }, onMsg: (f, m) => got[box].push({ f, m }), onPeers: () => {}, onStatus: () => {} });
  const pc = mk('pc1', 'Lea-PC', 'pc', rk, 'pc'), phone = mk('ph1', 'Pixel 9', 'phone', rk, 'phone'), spy = mk('sp1', 'Fremd', 'phone', other, 'spy');
  await pc.start(); await phone.start(); await spy.start();
  for (let i = 0; i < 40 && !(pc.peers().length && phone.peers().length); i++) await wait(100);
  check('PC sieht das Handy mit Namen: ' + JSON.stringify(pc.peers()), pc.peers().some(p => p.name === 'Pixel 9' && p.role === 'phone'));
  check('Handy sieht den PC', phone.peers().some(p => p.name === 'Lea-PC' && p.role === 'pc'));
  check('Fremder Schlüssel sieht niemanden', spy.peers().length === 0);
  await phone.send('pc1', { c: 'go', q: 'dulidan geheim' });
  await wait(400);
  check('Befehl kommt beim PC an', got.pc.length === 1 && got.pc[0].m.q === 'dulidan geheim' && got.pc[0].f.name === 'Pixel 9');
  await pc.send('', { c: 'state', s: { tabs: [{ id: 1, title: 'YouTube' }] } }); await wait(400);
  check('Zustand kommt beim Handy an', got.phone.length === 1 && got.phone[0].m.s.tabs[0].title === 'YouTube');
  check('Fremder bekommt nichts', got.spy.length === 0);
  const all = wire.join('\n');
  check('Auf dem Draht kein Klartext (Befehl, Namen)', !/dulidan geheim|Pixel 9|Lea-PC|YouTube/.test(all));
  /* Wiederholung: letzte Befehls-Nachricht des Handys nochmal schicken */
  const last = wire.filter(w => /"event":"broadcast"/.test(w) && /"f":"ph1"/.test(w)).pop();
  const ws = new WebSocket(RT.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=test&vsn=1.0.0');
  await new Promise(r => ws.onopen = r);
  const topic = JSON.parse(last).topic;
  ws.send(JSON.stringify({ topic, event: 'phx_join', payload: { config: { broadcast: { self: false }, presence: { key: 'evil' } } }, ref: '1', join_ref: '1' }));
  await wait(300);
  const again = JSON.parse(last); again.join_ref = '1'; ws.send(JSON.stringify(again));
  await wait(500);
  check('Wiederholte Nachricht wird verworfen', got.pc.length === 1);
  ws.close(); pc.stop(); phone.stop(); spy.stop();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK');
  process.exit(fails ? 1 : 0);
})();
