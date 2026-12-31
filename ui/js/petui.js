/* Dulidan Web · petui.js – Einstellungen des Dulidan-Haustiers an das Haustier-Fenster (main/pet.js) weiterreichen
   Aufbau: Arten · push() bei Start und jeder passenden Einstellung · Palette-Befehle */
import { api, toast } from './util.js';
import { settings, setSetting, onSettings, accentColors } from './settings.js';

export const PET_KINDS = [['blob', 'BLOB'], ['katze', 'KATZE'], ['drache', 'DRACHE'], ['roboter', 'ROBOTER'], ['geist', 'GEIST'], ['fuchs', 'FUCHS']];
export const PET_BREAKS = [['0', 'AUS'], ['30', '30 MIN'], ['50', '50 MIN'], ['90', '90 MIN']];
const KEYS = ['pet', 'petKind', 'petName', 'petBreak', 'theme', 'accent', 'custom', 'anim'];
const push = () => api.pet && api.pet({ on: !!settings.pet, kind: settings.petKind, name: settings.petName || 'Duli', brk: Number(settings.petBreak) || 0, col: accentColors(), anim: settings.anim }).catch(() => {});

export function initPet() {
  push();
  onSettings(k => { if (KEYS.includes(k)) push(); });
}
export const petCommands = () => [
  { icon: 'd', name: 'Dulidan-Haustier an/aus', key: '', run: () => { setSetting('pet', !settings.pet); toast(settings.pet ? (settings.petName || 'Duli') + ' ist da!' : 'Haustier schläft jetzt woanders'); } },
  ...PET_KINDS.map(([k, n]) => ({ icon: 'd', name: 'Haustier: ' + n.charAt(0) + n.slice(1).toLowerCase(), key: '', run: () => { setSetting('petKind', k); setSetting('pet', true); } }))
];
