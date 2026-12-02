// „Fan von“: Vereinslogo hinter den Mitspielernamen (Daten aus settings/fans, öffentlich lesbar).
import { getFans } from './db.js';
import { cached } from './cache.js';
import { fanFor } from './fanindex.js';
import { esc } from './util.js';

let byName = {};

/** Lädt die Zuordnung (im Speicher gecacht). Ohne Daten oder bei Fehlern gibt es einfach keine Logos. */
export async function loadFans() {
  try { byName = (await cached('fans', getFans)) ?? {}; } catch { byName = {}; }
  return byName;
}

/** Logo des Vereins (klein, dekorativ mit Alternativtext) oder ''. */
export function fanLogo(name) {
  const f = fanFor(byName, name);
  if (!f?.icon) return '';
  const t = esc(`Fan von ${f.team}`);
  return `<img class="fan" src="${esc(f.icon)}" alt="${t}" title="${t}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`;
}

/** Name (maskiert) mit dem Vereinslogo dahinter, falls hinterlegt. */
export const nameHtml = (name) => `${esc(name)}${fanLogo(name)}`;
