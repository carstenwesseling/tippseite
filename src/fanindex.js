// „Fan von“: Zuordnung Mitspielername -> Verein (reine Funktionen, auch für Tests).
import { normName, samePerson } from './halbserie.js';

/** Schlüssel eines Namens (Schreibweise und bekannte Namensvarianten egal), wie beim Abgleich der Mitglieder. */
export const fanKey = (name) => normName(samePerson(name));

/**
 * Index aus den Mitgliedern: jeder Name und jeder Alias eines Mitglieds mit Verein -> { team, icon }.
 * @param {Array<{name:string, aliases?:string[], fan?:{team:string, icon?:string}}>} members
 */
export function buildFanIndex(members) {
  const byName = {};
  for (const m of members ?? []) {
    if (!m?.fan?.team) continue;
    const fan = { team: m.fan.team, ...(m.fan.icon ? { icon: m.fan.icon } : {}) };
    for (const n of [m.name, ...(m.aliases ?? [])]) if (n) byName[fanKey(n)] = fan;
  }
  return byName;
}

/** Verein eines Mitspielers oder null. */
export const fanFor = (byName, name) => (byName && name ? byName[fanKey(name)] ?? null : null);
