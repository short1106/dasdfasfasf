/* Dulidan Web · accountsync.js – Brücke zum Dulidan-Konto (Sync läuft verschlüsselt im Main-Prozess, main/account.js)
   Aufbau: Stand melden (Lesezeichen, Verlauf, offene Tabs, Einstellungen) · Fremdes einspielen · Konto-Knopf · Palette */
import { history, bookmarks, onData, onHistory, mergeRemote } from './data.js';
import { settings, setSetting, onSettings } from './settings.js';
import { store } from './util.js';

export const ACCOUNT_PAGE = 'dulidan://app/shared/account/index.html';
/* Diese Einstellungen gelten auf allen Geräten gleich */
const SYNC_KEYS = ['engine', 'accent', 'custom', 'theme', 'center', 'anim'];
const api = window.dulidan;
let state = null, ctx = null, applying = false, tabsT = 0;

const pushBm = () => api.account.local('bm', bookmarks.map(b => ({ url: b.url, title: b.title, t: b.t || 0 }))).catch(() => {});
const pushHist = () => api.account.local('hist', history.slice(0, 500).map(h => ({ url: h.url, title: h.title, t: h.t, n: h.n }))).catch(() => {});
const pushSet = () => api.account.local('set', { t: store.get('dw_set_t', 0), v: Object.fromEntries(SYNC_KEYS.map(k => [k, settings[k]])) }).catch(() => {});

/* Offene Tabs: app.js ruft das beim Speichern der Sitzung (Inkognito bleibt außen vor) */
export function syncTabs(list) {
  clearTimeout(tabsT);
  tabsT = setTimeout(() => api.account.local('tabs', { list }).catch(() => {}), 1500);
}

function applyRemote(a) {
  if (!a) return;
  if ((a.bm && a.bm.length) || (a.hist && a.hist.length)) mergeRemote(a);
  if (a.set && a.set.v && (a.set.t || 0) > store.get('dw_set_t', 0)) {
    applying = true;
    store.set('dw_set_t', a.set.t);
    for (const k of SYNC_KEYS) if (k in a.set.v && a.set.v[k] !== settings[k] && a.set.v[k] != null) setSetting(k, a.set.v[k]);
    applying = false;
    if (ctx) ctx.toast('☁ Einstellungen vom Konto übernommen');
  }
}

/* Konto-Knopf oben rechts: Initiale im Verlaufsring, dreht beim Synchronisieren */
function paint() {
  const b = document.getElementById('btnAccount');
  if (!b || !state) return;
  const on = state.signedIn && state.user;
  b.classList.toggle('on', !!on);
  b.classList.toggle('syncing', !!state.syncing);
  b.classList.toggle('err', !!(on && state.error));
  b.dataset.role = on ? (state.user.role || '') : '';
  b.querySelector('.acc-i').textContent = on ? (state.user.name || state.user.email || '?').trim().charAt(0).toUpperCase() : '';
  b.dataset.cursor = on ? ('KONTO · ' + (state.user.name || state.user.email) + (state.user.role ? ' · ' + state.user.role : '')).toUpperCase() + (state.error ? ' · ' + state.error.toUpperCase() : '') : 'DULIDAN-KONTO · ANMELDEN';
}

export function initAccount(c) {
  ctx = c;
  api.on(e => {
    if (e.type === 'account') { const was = state && state.signedIn; state = e.d; paint(); if (!was && state.signedIn) { pushBm(); pushHist(); pushSet(); } }
    else if (e.type === 'account-apply') applyRemote(e.d);
  });
  onData(pushBm);
  onHistory(pushHist);
  onSettings(k => { if (!applying && SYNC_KEYS.includes(k)) { store.set('dw_set_t', Date.now()); pushSet(); } });
  const b = document.getElementById('btnAccount');
  if (b) b.addEventListener('click', () => ctx.open(ACCOUNT_PAGE));
  api.account.state().then(s => { state = s; paint(); }).catch(() => {});
  pushBm(); pushHist(); pushSet();
}

/* Palette: Konto öffnen, Jetzt synchronisieren, Tabs der anderen Geräte */
export function accountCommands() {
  const out = [{ icon: 'user', name: state && state.signedIn ? 'Dulidan-Konto (' + (state.user.name || state.user.email) + ')' : 'Dulidan-Konto: anmelden / registrieren', key: '', run: () => ctx.open(ACCOUNT_PAGE) }];
  out.push({ icon: 'star', name: state && state.premium && state.premium.on ? 'Dulidan Premium (aktiv)' : 'Dulidan Premium holen (6 € / Monat)', key: '', run: () => ctx.open(ACCOUNT_PAGE + '#premium') });
  if (state && state.signedIn) {
    out.push({ icon: 'reload', name: 'Konto jetzt synchronisieren', key: '', run: () => { api.account.sync(); ctx.toast('☁ Synchronisiere …'); } });
    for (const d of state.devices || []) for (const t of (d.tabs || []).slice(0, 20)) out.push({ icon: 'globe', name: `Tab von ${d.name}: ${t.title || t.url}`, key: '', run: () => ctx.newTab(t.url) });
  }
  return out;
}
export const accountState = () => state;
