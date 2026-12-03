// Verwaltung: Vereinslogos der 1.–3. Liga (aktuelle Saison, Links von OpenLigaDB) holen, auf 64 px verkleinern und speichern.
// Läuft im Browser des Admins: automatisch beim Öffnen der Verwaltung (nur fehlende/geänderte) oder per Knopf (alle).
import { fetchTeamList } from './openliga.js';
import { getTeamLogoIndex, saveTeamLogo, saveTeamLogoIndex } from './db.js';
import { logoId, forgetLogos } from './logos.js';
import { currentSeasonYear } from './util.js';

const SIZE = 64;
const PAUSE_MS = 800; // Abstand zwischen Downloads (Wikipedia bremst viele Anfragen kurz hintereinander)
const RETRY_MS = 4000;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/**
 * Welche Vereine brauchen ein (neues) Logo? Fehlende, beim letzten Mal fehlgeschlagene und solche mit geändertem Link;
 * mit `force` alle. Vereine ohne Link werden übersprungen.
 * @param {Array<{name:string, icon:string}>} teams  @param {object} index settings/teamLogoIndex.teams
 */
export function planLogoUpdates(teams, index, { force = false } = {}) {
  const seen = new Set();
  return (teams ?? []).filter((t) => {
    const id = logoId(t.name);
    if (!t.icon || seen.has(id)) return false;
    seen.add(id);
    const e = index?.[id];
    return force || !e || !e.ok || e.source !== t.icon;
  });
}

/** Bild laden (CORS) und auf 64×64 (Seitenverhältnis bleibt, transparent aufgefüllt) als PNG-data-URL verkleinern. */
async function shrinkImage(url) {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const obj = URL.createObjectURL(await res.blob());
  try {
    const img = new Image();
    img.src = obj;
    await img.decode();
    const w = img.naturalWidth || SIZE, h = img.naturalHeight || SIZE, s = SIZE / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = SIZE; c.height = SIZE;
    c.getContext('2d').drawImage(img, (SIZE - w * s) / 2, (SIZE - h * s) / 2, w * s, h * s);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(obj); }
}

/**
 * Holt die Logos und speichert sie (teamLogos/{id}) samt Übersicht (settings/teamLogoIndex).
 * @returns {Promise<{teams:number, updated:number, failed:string[]}>}
 */
export async function syncTeamLogos({ force = false, onProgress = () => {} } = {}) {
  const jahr = currentSeasonYear();
  const lists = await Promise.all(['bl1', 'bl2', 'bl3'].map((l) => fetchTeamList(jahr, l)));
  const teams = lists.flat();
  const index = await getTeamLogoIndex();
  const todo = planLogoUpdates(teams, index, { force });
  const failed = [];
  let updated = 0;
  for (const [i, t] of todo.entries()) {
    onProgress({ done: i, total: todo.length, name: t.name });
    const id = logoId(t.name);
    let data = null, error = '';
    for (const wait of [0, RETRY_MS]) { // ein zweiter Versuch nach kurzer Pause
      if (wait) await sleep(wait);
      try { data = await shrinkImage(t.icon); break; } catch (e) { error = e.message; }
    }
    if (data) {
      await saveTeamLogo(id, { name: t.name, data, source: t.icon, updatedAt: Date.now() });
      index[id] = { name: t.name, source: t.icon, ok: true, updatedAt: Date.now() };
      updated++;
    } else {
      index[id] = { ...(index[id] ?? {}), name: t.name, source: t.icon, ok: false, error, updatedAt: Date.now() };
      failed.push(t.name);
    }
    if (i < todo.length - 1) await sleep(PAUSE_MS);
  }
  if (todo.length) await saveTeamLogoIndex(index);
  if (updated) forgetLogos();
  onProgress({ done: todo.length, total: todo.length });
  return { teams: teams.length, updated, failed };
}
