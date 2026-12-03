// Vereinslogos anzeigen: gespeicherte kleine Bilder aus Firestore (teamLogos), je Verein einmal geladen und gemerkt.
import { getTeamLogo } from './db.js';
import { teamKey } from './teams.js';
import { esc } from './util.js';

/** Dokument-ID eines Vereins (Schreibweise egal, wie beim Abgleich der Spiele). */
export const logoId = (name) => encodeURIComponent(teamKey(name));

const loading = new Map(); // id -> Promise
const srcOf = new Map(); // id -> Bildquelle (data-URL) oder null

/** Lädt die Logos der genannten Vereine (bereits geladene werden nicht erneut gelesen). */
export async function loadLogos(names) {
  const ids = [...new Set((names ?? []).filter(Boolean).map(logoId))];
  await Promise.all(ids.map((id) => {
    if (!loading.has(id)) {
      loading.set(id, getTeamLogo(id).then((d) => { srcOf.set(id, d?.data || null); }).catch(() => { srcOf.set(id, null); loading.delete(id); }));
    }
    return loading.get(id);
  }));
}

/** Nach dem Aktualisieren in der Verwaltung: alles neu lesen. */
export const forgetLogos = () => { loading.clear(); srcOf.clear(); };

/** Bildquelle des Logos oder null (nur nach loadLogos). */
export const logoSrc = (name) => srcOf.get(logoId(name)) ?? null;

/** Logo als kleines Bild (dekorativ, Vereinsname steht daneben) oder ''. */
export function teamLogo(name, cls = 'tl') {
  const src = logoSrc(name);
  return src ? `<img class="${cls}" src="${esc(src)}" alt="" title="${esc(name)}" decoding="async">` : '';
}
