'use strict';
/* Dulidan Web · pet-preload.js – schmale Brücke für das Haustier-Fenster (ui/pet/) */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('petHost', {
  x: v => ipcRenderer.send('pet:x', Number(v)),
  mouse: over => ipcRenderer.send('pet:mouse', !!over),
  open: () => ipcRenderer.send('pet:open'),
  width: () => ipcRenderer.invoke('pet:width'),
  on: (ch, f) => { if (/^pet:(cfg|audio|load|idle|say)$/.test(ch)) ipcRenderer.on(ch, (_, d) => f(d)); }
});
