import { describe, it, expect } from 'vitest';
import { berlinMs, seasonOver, liveSpieltage, mergeSpieltag, isPostponed, dayComplete, isCancelled, mapMatches, matchState, currentSpieltag, needsPolling } from './openliga.js';

const H = 3600e3;
const NOW = Date.parse('2026-11-22T16:00:00Z');
const m = (spieltag, kickoffH, finished = false) => ({ spieltag, finished, kickoff: NOW + kickoffH * H, key: `${spieltag}-${kickoffH}` });

describe('Spieltag-Zustand', () => {
  it('Zustand je Spiel', () => {
    expect(matchState(m(1, -5, true), NOW)).toBe('done');
    expect(matchState(m(1, -1), NOW)).toBe('live');
    expect(matchState(m(1, 2), NOW)).toBe('pending');
  });
  it('länger als 2,5 Std. nach Anstoß ohne bestätigten Endstand: vorbei (over), nicht mehr live', () => {
    expect(matchState(m(1, -2.4), NOW)).toBe('live');
    expect(matchState(m(1, -2.6), NOW)).toBe('over');
    expect(matchState(m(1, -19), NOW)).toBe('over');
  });
  it('Spieltag läuft, bis das letzte Spiel beendet ist', () => {
    const day = [m(12, -30, true), m(12, -2, true), m(12, -1), m(12, 20)]; // ein Spiel läuft, eins steht noch aus
    expect(currentSpieltag(day, NOW)).toBe(12);
    const allDone = day.map((x) => ({ ...x, finished: true }));
    expect(currentSpieltag(allDone, NOW)).toBeNull();
  });
  it('zwischen den Anstößen eines Spieltags bleibt er markiert', () => {
    expect(currentSpieltag([m(5, -20, true), m(5, 4), m(5, 6)], NOW)).toBe(5);
  });
  it('noch nicht begonnener Spieltag und weit verschobene Nachholspiele zählen nicht', () => {
    expect(currentSpieltag([m(6, 30), m(6, 31)], NOW)).toBeNull();
    expect(currentSpieltag([m(7, -200, true), m(7, -199, true), m(7, 24 * 20)], NOW)).toBeNull();
  });
  it('höchster laufender Spieltag, wenn mehrere offen sind', () => {
    expect(currentSpieltag([m(3, -3), m(3, 1), m(4, -1), m(4, 5)], NOW)).toBe(4);
  });
  it('regelmäßige Aktualisierung nur bei laufendem Spieltag oder kurz vor Anstoß', () => {
    expect(needsPolling([m(1, -1), m(1, 2)], NOW)).toBe(true);
    expect(needsPolling([m(2, 0.5)], NOW)).toBe(true);
    expect(needsPolling([m(2, 10)], NOW)).toBe(false);
    expect(needsPolling([m(2, -3, true)], NOW)).toBe(false);
  });
});

describe('mapMatches', () => {
  const api = (over) => ({
    team1: { teamName: 'FC Bayern München' }, team2: { teamName: 'VfB Stuttgart' }, group: { groupOrderID: 3 },
    matchDateTimeUTC: '2026-11-22T14:30:00Z', matchIsFinished: false, matchResults: [], goals: [], ...over,
  });
  it('Zwischenstand aus dem letzten Tor, Anstoßzeit als Zahl', () => {
    const [x] = mapMatches([api({ goals: [{ goalID: 2, scoreTeam1: 2, scoreTeam2: 0 }, { goalID: 1, scoreTeam1: 1, scoreTeam2: 0 }] })]);
    expect(x).toMatchObject({ finished: false, lh: 2, lg: 0, kickoff: Date.parse('2026-11-22T14:30:00Z'), spieltag: 3 });
  });
  it('ohne Tor 0:0, beendet mit Endstand', () => {
    expect(mapMatches([api()])[0]).toMatchObject({ lh: 0, lg: 0, h: null });
    const done = mapMatches([api({ matchIsFinished: true, matchResults: [{ resultTypeID: 2, pointsTeam1: 3, pointsTeam2: 1 }] })])[0];
    expect(done).toMatchObject({ finished: true, h: 3, g: 1 });
  });
});

describe('berlinMs', () => {
  it('liest Berliner Ortszeit unabhängig von der Zeitzone des Browsers', () => {
    expect(berlinMs('2026-08-21T20:30:00')).toBe(Date.parse('2026-08-21T18:30:00Z')); // Sommerzeit
    expect(berlinMs('2026-12-05T15:30:00')).toBe(Date.parse('2026-12-05T14:30:00Z')); // Winterzeit
  });
  it('rund um die Zeitumstellung', () => {
    expect(berlinMs('2026-03-29T01:30:00')).toBe(Date.parse('2026-03-29T00:30:00Z'));
    expect(berlinMs('2026-03-29T03:30:00')).toBe(Date.parse('2026-03-29T01:30:00Z'));
    expect(berlinMs('2026-10-25T04:00:00')).toBe(Date.parse('2026-10-25T03:00:00Z'));
  });
  it('Angaben mit Zeitzone und ungültige Werte', () => {
    expect(berlinMs('2026-08-21T18:30:00Z')).toBe(Date.parse('2026-08-21T18:30:00Z'));
    expect(berlinMs('2026-08-21T20:30:00+02:00')).toBe(Date.parse('2026-08-21T18:30:00Z'));
    expect(berlinMs('')).toBeNull();
    expect(berlinMs(null)).toBeNull();
    expect(berlinMs('quatsch')).toBeNull();
  });
  it('mapMatches nimmt ohne UTC-Angabe die Berliner Ortszeit', () => {
    const [m] = mapMatches([{ team1: { teamName: 'A' }, team2: { teamName: 'B' }, group: { groupOrderID: 1 }, matchDateTime: '2026-08-21T20:30:00', matchResults: [], goals: [] }]);
    expect(m.kickoff).toBe(Date.parse('2026-08-21T18:30:00Z'));
  });
});

describe('seasonOver', () => {
  it('nur wenn alle Spiele beendet sind', () => {
    expect(seasonOver([{ finished: true }, { finished: true }])).toBe(true);
    expect(seasonOver([{ finished: true }, { finished: false }])).toBe(false);
    expect(seasonOver([])).toBe(false);
    expect(seasonOver(null)).toBe(false);
  });
});

describe('Live-Abfrage je Spieltag', () => {
  const now = Date.parse('2026-12-05T15:00:00Z');
  const m = (spieltag, kickoff, finished = false) => ({ key: `${spieltag}-${kickoff}`, spieltag, kickoff: Date.parse(kickoff), finished });
  it('liveSpieltage: laufende und bald beginnende, nicht beendete Spiele', () => {
    const ms = [m(13, '2026-12-05T14:30:00Z'), m(13, '2026-12-05T14:30:00Z', true), m(14, '2026-12-05T15:45:00Z'), m(15, '2026-12-12T14:30:00Z'), m(12, '2026-11-28T14:30:00Z', true)];
    expect(liveSpieltage(ms, now)).toEqual([13, 14]);
    expect(liveSpieltage([m(13, '2026-12-05T14:30:00Z', true)], now)).toEqual([]);
  });
  it('mergeSpieltag ersetzt nur den Spieltag', () => {
    const ms = [{ key: 'a', spieltag: 13, h: null }, { key: 'b', spieltag: 14, h: null }];
    const r = mergeSpieltag(ms, 13, [{ key: 'a', spieltag: 13, h: 2 }]);
    expect(r).toHaveLength(2);
    expect(r.find((x) => x.key === 'a').h).toBe(2);
    expect(r.find((x) => x.key === 'b')).toBe(ms[1]);
    expect(mergeSpieltag(ms, 13, [])).toBe(ms); // leere Antwort: nichts verwerfen
  });
});

describe('Nachholspiele', () => {
  const T = (s) => Date.parse(s);
  const now = T('2026-12-10T12:00:00Z');
  const fin = (k) => ({ key: k, spieltag: 13, finished: true, kickoff: T('2026-12-05T14:30:00Z') });
  it('weit verlegtes Spiel ist ein Nachholspiel, der Sonntag nicht', () => {
    const sonntag = { key: 's', spieltag: 13, finished: false, kickoff: T('2026-12-07T16:30:00Z') };
    const verlegt = { key: 'v', spieltag: 13, finished: false, kickoff: T('2027-02-10T19:30:00Z') };
    const day = [fin('a'), fin('b'), sonntag, verlegt];
    expect(isPostponed(verlegt, day, T('2026-12-06T12:00:00Z'))).toBe(true);
    expect(isPostponed(sonntag, day, T('2026-12-06T12:00:00Z'))).toBe(false);
    expect(dayComplete(day, T('2026-12-06T12:00:00Z'))).toBe(false); // Sonntag fehlt noch
    expect(dayComplete([fin('a'), fin('b'), verlegt], now)).toBe(true);
  });
  it('ohne Anstoßzeit oder lange ohne Ergebnis: Nachholspiel; nichts beendet: nicht abgeschlossen', () => {
    expect(isPostponed({ finished: false, kickoff: null }, [], now)).toBe(true);
    expect(isPostponed({ finished: false, kickoff: T('2026-12-01T14:30:00Z') }, [], now)).toBe(true);
    expect(isPostponed(fin('a'), [], now)).toBe(false);
    expect(dayComplete([{ finished: false, kickoff: T('2026-12-12T14:30:00Z') }], now)).toBe(false);
    expect(dayComplete([], now)).toBe(false);
  });
  it('entfallen nach 60 Tagen ohne Ergebnis', () => {
    expect(isCancelled({ finished: false, kickoff: T('2026-09-01T14:30:00Z') }, now)).toBe(true);
    expect(isCancelled({ finished: false, kickoff: T('2026-11-01T14:30:00Z') }, now)).toBe(false);
    expect(isCancelled({ finished: false, kickoff: null }, now)).toBe(false);
    expect(isCancelled({ finished: true, kickoff: T('2026-01-01T14:30:00Z') }, now)).toBe(false);
  });
});
