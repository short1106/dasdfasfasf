'use strict';
/* Schmale IPC-Brücke für die Browser-Oberfläche. Kein Node, nur benannte Aufrufe. */
const { contextBridge, ipcRenderer } = require('electron');

const call = ch => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('dulidan', {
  tab: {
    create: call('tab:create'), close: call('tab:close'), sleep: call('tab:sleep'),
    navigate: call('tab:navigate'), back: call('tab:back'), forward: call('tab:forward'),
    reload: call('tab:reload'), stop: call('tab:stop'),
    find: call('tab:find'), stopFind: call('tab:stopFind'), zoom: call('tab:zoom')
  },
  view: { bounds: call('view:bounds'), show: call('view:show'), hide: call('view:hide'), capture: call('view:capture') },
  win: { min: call('win:min'), max: call('win:max'), close: call('win:close'), fullscreen: call('win:fullscreen'), state: call('win:state') },
  thumbs: call('tabs:thumbs'),
  pw: {
    list: call('pw:list'), reveal: call('pw:reveal'), copy: call('pw:copy'), remove: call('pw:remove'),
    config: call('pw:config'), never: call('pw:never'), unnever: call('pw:unnever'), respond: call('pw:respond'), backend: call('pw:backend')
  },
  adblock: call('adblock:set'),
  time: { list: call('time:list'), get: call('time:get'), wayback: call('time:wayback'), forget: call('time:forget'), open: call('time:open'), scroll: call('time:scroll') },
  account: { local: call('account:local'), state: call('account:state'), sync: call('account:sync') },
  together: (op, arg) => ipcRenderer.invoke('together', op, arg),
  remote: (op, arg) => ipcRenderer.invoke('remote', op, arg),
  friends: (op, arg) => ipcRenderer.invoke('friends', op, arg),
  wrapped: () => ipcRenderer.invoke('wrapped'),
  graffiti: (op, arg) => ipcRenderer.invoke('graffiti', op, arg),
  tools: (op, arg) => ipcRenderer.invoke('tools', op, arg),
  kino: op => ipcRenderer.invoke('kino', op),
  race: (op, arg) => ipcRenderer.invoke('race', op, arg),
  pet: cfg => ipcRenderer.invoke('pet', cfg),
  keysound: on => ipcRenderer.invoke('keysound', !!on),
  neon: cfg => ipcRenderer.invoke('neon', cfg),
  destroy: () => ipcRenderer.invoke('destroy'),
  update: { state: call('update:state'), install: call('update:install') },
  disco: { start: call('disco:start'), stop: call('disco:stop') },
  autostart: { get: call('autostart:get'), set: call('autostart:set') },
  wallet: { list: call('wallet:list'), remove: call('wallet:remove'), config: call('wallet:config'), respond: call('wallet:respond') },
  pip: call('pip:toggle'),
  watch: { pick: call('watch:pick'), list: call('watch:list'), seen: call('watch:seen'), remove: call('watch:remove'), check: call('watch:check') },
  goalTest: call('goal:test'),
  snip: { capture: call('snip:capture'), copy: call('snip:copy'), save: call('snip:save'), show: call('snip:show') },
  suggest: call('suggest'),
  weather: call('weather'),
  downloads: { open: call('dl:open'), show: call('dl:show'), cancel: call('dl:cancel') },
  on(fn) {
    const h = (_, e) => fn(e);
    ipcRenderer.on('evt', h);
    return () => ipcRenderer.removeListener('evt', h);
  }
});
