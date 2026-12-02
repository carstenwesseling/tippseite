// Startseite: reine Logik (Countdown-Ziel, Spieltag, Tippverteilung, Tipper des Spieltags).
import { matchState, currentSpieltag } from './openliga.js';

/** Nächster Anstoß nach `now`: Zeitpunkt und alle Spiele, die dann beginnen; null, wenn keiner mehr ansteht. */
export function nextKickoff(matches, now = Date.now()) {
  const future = (matches ?? []).filter((m) => !m.finished && m.kickoff != null && m.kickoff > now);
  if (!future.length) return null;
  const at = Math.min(...future.map((m) => m.kickoff));
  return { at, matches: future.filter((m) => m.kickoff === at) };
}

/** Gerade laufende Spiele (angepfiffen, noch kein Endstand). */
export const liveMatches = (matches, now = Date.now()) => (matches ?? []).filter((m) => matchState(m, now) === 'live');

/** Spieltag für die Startseite: der laufende, sonst der nächste mit noch offenen Spielen; null außerhalb der Saison. */
export function focusSpieltag(matches, now = Date.now()) {
  const cur = currentSpieltag(matches ?? [], now);
  if (cur !== null) return cur;
  const next = nextKickoff(matches, now);
  return next ? Math.min(...next.matches.map((m) => m.spieltag)) : null;
}

/**
 * Verteilung der Tipps für ein Spiel: Heimsieg / Remis / Auswärtssieg und das häufigste Ergebnis (bei Gleichstand alle).
 * @param {Array<Record<string,{h:number,g:number}>>} tipsList Tipps je Mitspieler (Spiel-Schlüssel -> Tipp)
 */
export function tipDistribution(tipsList, key) {
  let h = 0, x = 0, a = 0;
  const count = new Map();
  for (const tips of tipsList ?? []) {
    const t = tips?.[key];
    if (!Number.isFinite(t?.h) || !Number.isFinite(t?.g)) continue;
    if (t.h > t.g) h++; else if (t.h === t.g) x++; else a++;
    const r = `${t.h}:${t.g}`;
    count.set(r, (count.get(r) ?? 0) + 1);
  }
  const topN = Math.max(0, ...count.values());
  const top = [...count].filter(([, n]) => n === topN && n > 0).map(([r]) => r).sort();
  return { h, x, a, total: h + x + a, top, topN };
}

/**
 * Beste(r) eines Spieltags aus einer Tabelle (`perDay`): Punkte, Namen, alleiniger Sieger?, Punkte des Zweitbesten.
 * null, wenn niemand Punkte hat.
 */
export function dayWinners(table, day) {
  const pts = (table ?? []).filter((r) => !r.totalOnly).map((r) => ({ name: r.name, p: r.perDay?.[day] ?? 0 }));
  const best = Math.max(0, ...pts.map((x) => x.p));
  if (!(best > 0)) return null;
  const names = pts.filter((x) => x.p === best).map((x) => x.name).sort((a, b) => a.localeCompare(b, 'de'));
  const second = Math.max(0, ...pts.filter((x) => x.p < best).map((x) => x.p));
  return { day, points: best, names, solo: names.length === 1, second };
}

/** Restzeit in Tagen, Stunden, Minuten, Sekunden. */
export function countdownParts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
}
