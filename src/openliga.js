// Echte Ergebnisse von OpenLigaDB (https://www.openligadb.de), Liga "bl1" = 1. Bundesliga.
// Saison-Parameter = Startjahr, z. B. 2025 für 2025/26.
import { matchKey } from './teams.js';

const BASE = 'https://api.openligadb.de/getmatchdata';

/** Wandelt die API-Antwort in schlanke Spielobjekte um. Nur beendete Spiele haben h/g. */
export function mapMatches(apiMatches) {
  return apiMatches.map((m) => {
    const end = (m.matchResults ?? []).find((r) => r.resultTypeID === 2); // 2 = Endergebnis
    const finished = Boolean(m.matchIsFinished && end);
    return {
      key: matchKey(m.team1.teamName, m.team2.teamName),
      spieltag: m.group?.groupOrderID ?? 0,
      home: m.team1.teamName,
      away: m.team2.teamName,
      finished,
      h: finished ? end.pointsTeam1 : null,
      g: finished ? end.pointsTeam2 : null,
      date: m.matchDateTime ?? null,
      kickoff: kickoffMs(m),
      // Zwischenstand laufender Spiele: Stand nach dem letzten Tor (ohne Tor 0:0)
      ...liveScore(m),
    };
  });
}

function kickoffMs(m) {
  const t = Date.parse(m.matchDateTimeUTC ?? '');
  return Number.isFinite(t) ? t : berlinMs(m.matchDateTime);
}

const berlinFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});
/** Versatz von Berlin gegenüber UTC (ms) zum Zeitpunkt `t`. */
function berlinOffset(t) {
  const p = Object.fromEntries(berlinFmt.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/**
 * Zeitpunkt (ms) einer Ortszeit in Berlin, z. B. OpenLigaDB `matchDateTime` ohne Zeitzone ('2026-08-21T20:30:00').
 * Unabhängig von der Zeitzone des Browsers; Angaben mit Zeitzone (Z oder +hh:mm) werden direkt gelesen. null, wenn ungültig.
 */
export function berlinMs(s) {
  if (typeof s !== 'string' || !s) return null;
  if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) { const t = Date.parse(s); return Number.isFinite(t) ? t : null; }
  const guess = Date.parse(`${s}Z`);
  if (!Number.isFinite(guess)) return null;
  const t = guess - berlinOffset(guess);
  return guess - berlinOffset(t); // zweiter Schritt für die Umstellung Sommer-/Winterzeit
}

function liveScore(m) {
  const goals = [...(m.goals ?? [])].sort((a, b) => (a.goalID ?? 0) - (b.goalID ?? 0));
  const last = goals[goals.length - 1];
  return { lh: last?.scoreTeam1 ?? 0, lg: last?.scoreTeam2 ?? 0 };
}

/** Längstens so lange nach dem Anstoß gilt ein Spiel als laufend (90 Min. + Pause + Nachspielzeit + Puffer). */
export const LIVE_MAX_MS = 150 * 60 * 1000;

/**
 * Zustand eines Spiels zum Zeitpunkt `now`: 'done' (Endstand steht), 'live' (Anstoß war, höchstens 2,5 Std. her),
 * 'over' (Anstoß länger her, OpenLigaDB hat den Endstand aber noch nicht bestätigt – das kommt teils Stunden später),
 * sonst 'pending'. Ein 'over'-Spiel ist praktisch vorbei: Es wird nicht mehr als live gezeigt, zählt aber vorläufig
 * mit dem letzten Stand, bis der Endstand da ist.
 */
export function matchState(m, now = Date.now()) {
  if (m.finished) return 'done';
  if (m.kickoff == null || m.kickoff > now) return 'pending';
  return now - m.kickoff <= LIVE_MAX_MS ? 'live' : 'over';
}

/** Angezeigter Stand: Endstand, bei laufenden bzw. noch nicht bestätigten Spielen der letzte Stand, sonst null. */
export function shownScore(m, now = Date.now()) {
  const st = matchState(m, now);
  if (st === 'done') return { h: m.h, g: m.g };
  return st === 'pending' ? null : { h: m.lh ?? 0, g: m.lg ?? 0 };
}

const NACHHOL_MS = 4 * 24 * 3600 * 1000;
const ENTFALLEN_MS = 60 * 24 * 3600 * 1000;

/**
 * Nachholspiel: nicht beendet und ohne Anstoßzeit, weit (mehr als 4 Tage) nach den übrigen Spielen seines Spieltags
 * angesetzt oder seit mehr als 4 Tagen ohne Ergebnis (verlegt/abgesagt). Es hält seinen Spieltag dann nicht auf.
 * @param {object} m Spiel
 * @param {Array} dayMatches alle Spiele desselben Spieltags
 */
export function isPostponed(m, dayMatches, now = Date.now()) {
  if (m.finished) return false;
  if (m.kickoff == null) return true;
  if (now - m.kickoff > NACHHOL_MS) return true;
  const others = dayMatches.filter((x) => x !== m && x.kickoff != null).map((x) => x.kickoff);
  return others.length > 0 && m.kickoff - Math.max(...others) > NACHHOL_MS;
}

/** Spieltag abgeschlossen: mindestens ein Spiel beendet, alle übrigen beendet oder Nachholspiele. */
export const dayComplete = (dayMatches, now = Date.now()) =>
  dayMatches.some((m) => m.finished) && dayMatches.every((m) => m.finished || isPostponed(m, dayMatches, now));

/** Entfallen: nicht beendet, Anstoß mehr als 60 Tage her – wird nicht mehr erwartet. */
export const isCancelled = (m, now = Date.now()) => !m.finished && m.kickoff != null && now - m.kickoff > ENTFALLEN_MS;

/**
 * Der Spieltag, der gerade läuft: mindestens ein Spiel hat begonnen oder ist beendet und mindestens ein Spiel steht noch aus
 * (läuft oder beginnt innerhalb von 4 Tagen – weit verschobene Nachholspiele zählen nicht). Bei mehreren der höchste.
 * @param {Array} matches Spiele der Halbserie (mit spieltag, finished, kickoff)
 * @returns {number|null}
 */
export function currentSpieltag(matches, now = Date.now()) {
  const byDay = new Map();
  for (const m of matches) byDay.set(m.spieltag, [...(byDay.get(m.spieltag) ?? []), m]);
  let cur = null;
  for (const [day, ms] of byDay) {
    const st = ms.map((m) => matchState(m, now));
    const unfinished = ms.filter((_, i) => st[i] !== 'done');
    if (!unfinished.length || st.every((s) => s === 'pending')) continue;
    const lastStart = Math.max(...ms.filter((_, i) => st[i] !== 'pending').map((m) => m.kickoff ?? 0));
    const open = unfinished.some((m, i) => matchState(m, now) === 'live' || (m.kickoff ?? Infinity) - lastStart <= NACHHOL_MS);
    if (open && (cur === null || day > cur)) cur = day;
  }
  return cur;
}

/** Saison beendet: alle Spiele haben einen Endstand (dann ändern sich die Ergebnisse nicht mehr). */
export const seasonOver = (matches) => Array.isArray(matches) && matches.length > 0 && matches.every((m) => m.finished);

/**
 * Spieltage, die gerade live abgefragt werden sollen: Spiele, die nicht beendet sind und schon laufen oder
 * innerhalb der nächsten Stunde beginnen.
 */
export function liveSpieltage(matches, now = Date.now()) {
  return [...new Set(matches.filter((m) => !m.finished && m.kickoff != null && m.kickoff - now <= 3600e3).map((m) => m.spieltag))].sort((a, b) => a - b);
}

/** Ersetzt in den Spielen der Saison die Spiele eines Spieltags durch aktuelle Daten. */
export function mergeSpieltag(matches, spieltag, fresh) {
  if (!fresh?.length) return matches;
  return [...matches.filter((m) => m.spieltag !== spieltag), ...fresh];
}

/** Soll die Seite regelmäßig aktualisieren? Bei laufendem Spieltag oder wenn in der nächsten Stunde ein Spiel beginnt. */
export function needsPolling(matches, now = Date.now()) {
  if (currentSpieltag(matches, now) !== null) return true;
  return matches.some((m) => !m.finished && m.kickoff != null && m.kickoff > now && m.kickoff - now <= 3600e3);
}

export async function fetchSeason(jahr, liga = 'bl1') {
  const res = await fetch(`${BASE}/${liga}/${jahr}`);
  if (!res.ok) throw new Error(`OpenLigaDB: HTTP ${res.status}`);
  return mapMatches(await res.json());
}

/** Spiele eines Spieltags (klein, ~8 KB statt ~380 KB für die Saison). */
export async function fetchSpieltag(jahr, spieltag, liga = 'bl1') {
  const res = await fetch(`${BASE}/${liga}/${jahr}/${spieltag}`);
  if (!res.ok) throw new Error(`OpenLigaDB: HTTP ${res.status}`);
  return mapMatches(await res.json());
}

/** Zeitpunkt der letzten Änderung eines Spieltags bei OpenLigaDB (Text, ~25 Bytes): billige Prüfung vor dem Laden. */
export async function fetchLastChange(jahr, spieltag, liga = 'bl1') {
  const res = await fetch(`${BASE.replace('getmatchdata', 'getlastchangedate')}/${liga}/${jahr}/${spieltag}`);
  if (!res.ok) throw new Error(`OpenLigaDB: HTTP ${res.status}`);
  return String(await res.json());
}

/** Vereine einer Liga und Saison mit Logo-Link: [{ name, icon }] (bl1, bl2, bl3). Wirft bei Fehler. */
export async function fetchTeamList(jahr, liga) {
  const res = await fetch(`${BASE.replace('getmatchdata', 'getavailableteams')}/${liga}/${jahr}`);
  if (!res.ok) throw new Error(`OpenLigaDB: HTTP ${res.status}`);
  return (await res.json()).filter((t) => t.teamName).map((t) => ({ name: t.teamName, icon: t.teamIconUrl || '' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Aktuelle Bundesliga-Vereine der Saison (offizielle Namen). Wirft bei Fehler. */
export async function fetchTeams(jahr, liga = 'bl1') {
  const res = await fetch(`${BASE.replace('getmatchdata', 'getavailableteams')}/${liga}/${jahr}`);
  if (!res.ok) throw new Error(`OpenLigaDB: HTTP ${res.status}`);
  const names = (await res.json()).map((t) => t.teamName).filter(Boolean);
  if (!names.length) throw new Error('OpenLigaDB: keine Vereine');
  return names;
}
