import { cached } from './cache.js';
import { getSeasonMatches, getRound, listRounds, memberNames, saveRoundSummary } from './db.js';
import { resolveResults } from './pages/table.js';
import { buildTable } from './scoring.js';
import { normName, samePerson } from './halbserie.js';

/** Halbserie samt Spielern; die Meta-Daten (Spielerzahl, Erstellzeit) sind Teil des Schlüssels. */
export const getRoundCached = (meta) => cached(`round:${meta.id}:${meta.playerCount ?? ''}:${meta.createdAt ?? ''}`, () => getRound(meta.id));
/** Spiele einer Saison (null, wenn nicht ladbar; Fehler werden nicht gecacht, der nächste Aufruf versucht es erneut). */
export const getSeasonCached = (jahr, opts = {}) =>
  cached(`season:${jahr}:${opts.canWrite ? 'w' : 'r'}`, () => getSeasonMatches(jahr, opts)).catch(() => null);

/**
 * Berechnet für alle Halbserien die Tabellen (Ergebnisse aus dem Firestore-Cache bzw. OpenLigaDB).
 * @returns {Promise<Array<{round:object, spieltage:number[], table:object[], played:number}>>}
 */
export async function computeOverview(rounds, { canWrite = false } = {}) {
  const matchesOf = (jahr) => getSeasonCached(jahr, { canWrite }).then((r) => r?.matches ?? null);
  return Promise.all(rounds.map(async (meta) => {
    const [round, matches] = await Promise.all([getRoundCached(meta), matchesOf(meta.jahr)]);
    const { spieltage, results, complete } = resolveResults(round, matches, { completeDaysOnly: true });
    return { round, spieltage, table: buildTable(round.players, results, spieltage), played: results.length, complete };
  }));
}

/** Zeile eines Mitglieds in einer berechneten Tabelle (über Name oder Aliase) oder null. */
export function rowOfMember(member, table) {
  const names = new Set(memberNames(member).map((n) => normName(samePerson(n))));
  return table.find((r) => names.has(normName(r.name))) ?? null;
}

/**
 * Berechnet die Tabelle einer Halbserie; `null`, solange sie nicht abgeschlossen ist (nicht alle Spieltage gespielt).
 * Nachholspiele halten nicht auf: Sie stehen in `openKeys` und zählen, sobald sie beendet sind.
 * @returns {Promise<{rows:Array<{name:string,total:number,rank:number}>, openKeys:string[]}|null>}
 */
export async function computeSummary(meta, { canWrite = false } = {}) {
  const [round, api] = await Promise.all([getRoundCached(meta), getSeasonCached(meta.jahr, { canWrite })]);
  if (!round) return null;
  const { spieltage, results, complete, openKeys } = resolveResults(round, api?.matches, { completeDaysOnly: true });
  if (!complete) return null;
  return { rows: withBestDay(buildTable(round.players, results, spieltage)), openKeys };
}

/**
 * Ergänzt je Spieler den besten Spieltag (`bp` Punkte, `bd` Spieltag; bei mehreren gleichen der erste)
 * die Punkte aller Spieltage (`pd`) und die Zahl der Tageshöchstwerte (`dm`: Spieltage, an denen er die meisten Punkte aller hatte; Gleichstand zählt für alle, 0 Punkte nie).
 * Ohne Tagesdaten (Chronik nur mit Summe) überall 0.
 */
export const withBestDay = (rows) => {
  const dayMax = {};
  for (const r of rows) if (!r.totalOnly) for (const [d, v] of Object.entries(r.perDay ?? {})) dayMax[d] = Math.max(dayMax[d] ?? 0, v);
  return rows.map((r) => {
    let bp = 0, bd = 0, dm = 0;
    const pd = {}; // alle Spieltage mit Punkten (Spieltag -> Punkte)
    if (!r.totalOnly) for (const [d, v] of Object.entries(r.perDay ?? {})) { if (v > 0) pd[d] = v; if (v > bp) { bp = v; bd = Number(d); } if (v > 0 && v === dayMax[d]) dm++; }
    return { ...r, bp, bd, dm, pd };
  });
};

/**
 * Muss die gespeicherte Tabelle neu berechnet werden? Ja, wenn sie fehlt, die Bestwerte je Spieltag fehlen (ältere Version)
 * oder beim Speichern noch Nachholspiele offen waren (`summaryOpen`).
 */
export const summaryStale = (summary, open = []) => !summary || summary.some((x) => x.pd == null || x.dm == null) || open.length > 0;

/** Neu berechnete Tabelle speichern? Nur wenn die gespeicherte veraltet ist oder sich die offenen Nachholspiele geändert haben. */
export const summaryChanged = (meta, computed) => summaryStale(meta.summary)
  || JSON.stringify(computed.openKeys) !== JSON.stringify(meta.summaryOpen ?? []);

/**
 * Berechnet und speichert die Tabellen aller abgeschlossenen Halbserien, die noch keine haben (einmalige Nachberechnung).
 * @returns {Promise<{saved:number, open:number, existing:number}>}
 */
export async function backfillSummaries(onProgress = () => {}) {
  const rounds = await listRounds();
  const todo = rounds.filter((r) => summaryStale(r.summary, r.summaryOpen));
  let saved = 0;
  let open = 0;
  for (const meta of todo) {
    const s = await computeSummary(meta, { canWrite: true });
    if (s) { if (summaryChanged(meta, s)) await saveRoundSummary(meta.id, s.rows, s.openKeys); saved++; } else open++;
    onProgress({ done: saved + open, total: todo.length });
  }
  return { saved, open, existing: rounds.length - todo.length };
}
