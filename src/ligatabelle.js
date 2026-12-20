// Bundesliga-Tabelle aus Spielen (echte Ergebnisse oder Tipps): „Getippte Tabelle“ eines Mitspielers.
import { teamKey } from './teams.js';
import { matchState } from './openliga.js';

const ok = (v) => Number.isInteger(v) && v >= 0;

/**
 * Tabelle aus Spielen [{ home, away, h, g }]: je Verein Spiele, S/U/N, Tore, Gegentore, Differenz, Punkte (3/1/0).
 * Sortierung wie in der Bundesliga: Punkte, Tordifferenz, erzielte Tore (direkter Vergleich wird nicht berücksichtigt);
 * bei völligem Gleichstand derselbe Platz.
 */
export function leagueTable(games) {
  const rows = new Map();
  const row = (name) => {
    const k = teamKey(name);
    if (!rows.has(k)) rows.set(k, { key: k, team: name, sp: 0, s: 0, u: 0, n: 0, tore: 0, gegen: 0, diff: 0, pkt: 0 });
    return rows.get(k);
  };
  for (const g of games ?? []) {
    if (!g?.home || !g?.away || !ok(g.h) || !ok(g.g)) continue;
    const a = row(g.home), b = row(g.away);
    a.sp++; b.sp++;
    a.tore += g.h; a.gegen += g.g; b.tore += g.g; b.gegen += g.h;
    if (g.h > g.g) { a.s++; b.n++; a.pkt += 3; } else if (g.h < g.g) { b.s++; a.n++; b.pkt += 3; } else { a.u++; b.u++; a.pkt++; b.pkt++; }
  }
  const list = [...rows.values()].map((r) => ({ ...r, diff: r.tore - r.gegen }));
  list.sort((x, y) => y.pkt - x.pkt || y.diff - x.diff || y.tore - x.tore || x.team.localeCompare(y.team, 'de'));
  list.forEach((r, i) => {
    const p = list[i - 1];
    r.rank = p && p.pkt === r.pkt && p.diff === r.diff && p.tore === r.tore ? p.rank : i + 1;
  });
  return list;
}

/**
 * Spiele für die getippte Tabelle: alle Spiele der Halbserie mit dem Tipp als Ergebnis. Bei einer Rückrunde kommen die
 * echten, beendeten Spiele der Hinrunde (Spieltag 1–17) derselben Saison als Basis davor.
 * @returns {{ games: Array, base: number, tipped: number, missing: number }}
 */
export function tippedGames(round, seasonMatches, tips) {
  const byKey = new Map((seasonMatches ?? []).map((m) => [m.key, m]));
  const games = [];
  let base = 0, tipped = 0, missing = 0;
  if (round.typ === 'rueck') {
    for (const m of seasonMatches ?? []) {
      if (m.spieltag >= 1 && m.spieltag <= 17 && m.finished) { games.push({ home: m.home, away: m.away, h: m.h, g: m.g }); base++; }
    }
  }
  for (const o of round.order ?? []) {
    const m = byKey.get(o.key), t = tips?.[o.key];
    const home = m?.home ?? o.home, away = m?.away ?? o.away;
    if (!home || !away || !ok(t?.h) || !ok(t?.g)) { missing++; continue; }
    games.push({ home, away, h: t.h, g: t.g });
    tipped++;
  }
  return { games, base, tipped, missing };
}

/**
 * Echte Tabelle zum aktuellen Stand: Hinrunde = beendete Spiele der Spieltage 1–17, Rückrunde = alle beendeten Spiele.
 * Mit live: true zählen laufende Spiele mit dem Zwischenstand mit (Live-Tabelle).
 */
export const realTable = (seasonMatches, typ, { live = false, now = Date.now() } = {}) => leagueTable((seasonMatches ?? [])
  .filter((m) => (m.finished || (live && ['live', 'over'].includes(matchState(m, now)))) && (typ === 'rueck' || m.spieltag <= 17))
  .map((m) => (m.finished ? { home: m.home, away: m.away, h: m.h, g: m.g } : { home: m.home, away: m.away, h: m.lh ?? 0, g: m.lg ?? 0 })));
