// Seite „Bundesliga“: reine Logik (aktuelle Halbserie, gespielte Spieltage, Form der letzten Spiele).
import { teamKey } from './teams.js';

const started = (m, now) => m.finished || (m.kickoff != null && m.kickoff <= now);

/** Aktuelle Halbserie: Rückrunde, sobald ein Spiel ab Spieltag 18 begonnen hat, sonst Hinrunde. */
export const currentHalf = (matches, now = Date.now()) => ((matches ?? []).some((m) => m.spieltag >= 18 && started(m, now)) ? 'rueck' : 'hin');

/** Spieltage der Halbserie, an denen mindestens ein Spiel begonnen hat (aufsteigend). */
export function playedDays(matches, half, now = Date.now()) {
  const inHalf = (d) => (half === 'rueck' ? d >= 18 : d <= 17);
  return [...new Set((matches ?? []).filter((m) => inHalf(m.spieltag) && started(m, now)).map((m) => m.spieltag))].sort((a, b) => a - b);
}

/** Form eines Vereins: Ergebnisse der letzten n beendeten Spiele, ältestes zuerst ('S', 'U', 'N'). */
export function formOf(matches, team, n = 5) {
  const k = teamKey(team);
  return (matches ?? [])
    .filter((m) => m.finished && (teamKey(m.home) === k || teamKey(m.away) === k))
    .sort((a, b) => (a.kickoff ?? 0) - (b.kickoff ?? 0))
    .slice(-n)
    .map((m) => { const own = teamKey(m.home) === k ? m.h - m.g : m.g - m.h; return own > 0 ? 'S' : own < 0 ? 'N' : 'U'; });
}
