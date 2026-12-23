/* Dulidan Web · Test „Zusammen surfen“: zwei Hubs (PC + Handy) über Realtime. Ziel: RT_BASE (Standard Nachbau 8793). */
const R = require('../../shared/together/room.js');
const BASE = process.env.RT_BASE || 'http://127.0.0.1:8793', KEY = process.env.RT_KEY || 'test';
const wait = ms => new Promise(r => setTimeout(r, ms));
const ok = (n, c, extra = '') => { console.log((c ? 'OK   ' : 'FEHL ') + n + (extra ? '  ' + extra : '')); if (!c) process.exitCode = 1; };
function dev(name, platform) {
  const d = { got: [], nav: [], st: null };
  d.hub = R.createHub({ url: BASE, key: KEY, WS: WebSocket, me: { key: name + '-' + Math.random().toString(36).slice(2, 8), uid: 'u', name, platform },
    inject: b => d.got.push(...b), navigate: u => d.nav.push(u), emit: s => { d.st = s; }, onGame: (f, g) => d.games = (d.games || []).concat({ f, g }) });
  return d;
}
(async () => {
  ok('Code-Format', R.normCode('abcd-234') === 'ABCD234' && R.fmtCode('ABCD234') === 'ABCD-234' && R.normCode('xx') === '');
  ok('Gleiche Seite PC/Handy', R.urlKey('https://www.youtube.com/watch?v=abc&t=3') === R.urlKey('https://m.youtube.com/watch?v=abc') && R.urlKey('https://youtu.be/abc') === R.urlKey('https://youtube.com/watch?v=abc'));
  const pc = dev('Lea', 'pc'), phone = dev('Max', 'android');
  pc.hub.setTab({ url: 'https://www.youtube.com/watch?v=abc', title: 'Song' });
  phone.hub.setTab({ url: 'https://m.youtube.com/watch?v=abc', title: 'Song' });
  const code = pc.hub.create();
  phone.hub.join(R.fmtCode(code).toLowerCase());
  for (let i = 0; i < 40 && !(pc.st && pc.st.members.length === 2 && phone.st && phone.st.members.length === 2); i++) await wait(250);
  ok('Beide sehen sich', pc.st.members.length === 2 && phone.st.members.length === 2, pc.st.members.map(m => m.name + '/' + m.platform + (m.same ? '/gleich' : '')).join(', '));
  ok('Gleiche Seite erkannt', pc.st.members.every(m => m.same));
  pc.hub.fromTab([{ k: 'cur', x: 0.5, y: 0.25 }, { k: 'vid', a: 'play', t: 42.5 }]);
  await wait(1200);
  const cur = phone.got.find(m => m.k === 'cur'), vid = phone.got.find(m => m.k === 'vid');
  ok('Zeiger kommt an', cur && cur.x === 0.5 && cur.n === 'Lea', JSON.stringify(cur));
  ok('Video kommt an', vid && vid.a === 'play' && vid.t === 42.5);
  /* Andere Seite → kein Zeiger, sondern „gone“ */
  phone.got.length = 0; phone.hub.setTab({ url: 'https://example.org/x', title: 'X' });
  pc.hub.fromTab([{ k: 'cur', x: 0.1, y: 0.1 }]);
  await wait(900);
  ok('Andere Seite: Zeiger weg', phone.got.some(m => m.k === 'gone') && !phone.got.some(m => m.k === 'cur'));
  /* Folgen: Handy folgt PC, PC navigiert */
  phone.hub.setFollow(pc.st.me);
  ok('Folgen springt sofort zur Seite', phone.nav[0] === 'https://www.youtube.com/watch?v=abc', phone.nav[0]);
  phone.hub.setTab({ url: phone.nav[0], title: 'Song' });
  pc.hub.setTab({ url: 'https://de.wikipedia.org/wiki/Dulidan', title: 'Wiki' });
  await wait(1500);
  ok('Folgen geht mit', phone.nav.includes('https://de.wikipedia.org/wiki/Dulidan'));
  phone.hub.setTab({ url: 'https://de.wikipedia.org/wiki/Dulidan', title: 'Wiki' });
  await wait(700);
  phone.got.length = 0;
  pc.hub.fromTab([{ k: 'scr', y: 0.6 }]);
  pc.hub.react('🔥', 0.3, 0.4);
  await wait(900);
  ok('Scroll nur beim Folgen', phone.got.some(m => m.k === 'scr' && m.y === 0.6));
  ok('Reaktion', phone.got.some(m => m.k === 'react' && m.e === '🔥'));
  /* Spiele (Wettrennen): kommen unabhängig von der Seite an, mit Name des Absenders */
  pc.hub.game({ race: { t: 'step', id: 'x1', clicks: 2, title: 'Motorsport' } });
  await wait(800);
  ok('Spiel-Nachricht', (phone.games || []).some(x => x.g.race && x.g.race.title === 'Motorsport' && x.f.n === 'Lea'), JSON.stringify((phone.games || [])[0] || null).slice(0, 80));
  /* Privat: Inkognito-Tab verrät keine Adresse */
  pc.hub.setTab({ url: 'https://geheim.example/', title: 'Geheim', priv: true });
  await wait(1200);
  const pcSeen = phone.st.members.find(m => m.name === 'Lea');
  ok('Inkognito bleibt geheim', pcSeen && pcSeen.url === '' && pcSeen.title === '');
  pc.hub.leave();
  for (let i = 0; i < 40 && phone.st.members.length !== 1; i++) await wait(250);
  
  ok('Verlassen', phone.st.members.length === 1 && phone.got.some(m => m.k === 'gone'));
  phone.hub.leave();
  setTimeout(() => process.exit(), 300);
})();
