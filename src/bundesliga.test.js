import { describe, it, expect } from 'vitest';
import { currentHalf, playedDays, formOf } from './bundesliga.js';

const T = (s) => Date.parse(s);
const m = (spieltag, home, away, at, res) => ({ spieltag, home, away, kickoff: T(at), finished: !!res, h: res?.[0] ?? null, g: res?.[1] ?? null });
const ms = [
  m(1, 'Bayern', 'Dortmund', '2026-08-21T18:30:00Z', [2, 1]),
  m(2, 'Dortmund', 'Leipzig', '2026-08-28T18:30:00Z', [0, 0]),
  m(3, 'Leipzig', 'Bayern', '2026-09-04T18:30:00Z', [3, 1]),
  m(4, 'Dortmund', 'Bayern', '2026-09-11T18:30:00Z', [1, 0]),
  m(5, 'Bayern', 'Leipzig', '2026-09-18T18:30:00Z', null),
  m(18, 'Dortmund', 'Bayern', '2027-01-15T19:30:00Z', null),
];

describe('Bundesliga-Seite', () => {
  it('aktuelle Halbserie', () => {
    expect(currentHalf(ms, T('2026-09-20T12:00:00Z'))).toBe('hin');
    expect(currentHalf(ms, T('2027-01-15T20:00:00Z'))).toBe('rueck'); // Rückrundenspiel hat begonnen
  });
  it('gespielte Spieltage: begonnen zählt, künftige nicht, nur die Halbserie', () => {
    expect(playedDays(ms, 'hin', T('2026-09-12T12:00:00Z'))).toEqual([1, 2, 3, 4]);
    expect(playedDays(ms, 'hin', T('2026-09-18T19:00:00Z'))).toEqual([1, 2, 3, 4, 5]); // Spieltag 5 läuft
    expect(playedDays(ms, 'rueck', T('2027-01-15T20:00:00Z'))).toEqual([18]);
  });
  it('Form: letzte beendete Spiele, ältestes zuerst, Schreibweise egal', () => {
    expect(formOf(ms, 'FC Bayern München')).toEqual(['S', 'N', 'N']);
    expect(formOf(ms, 'Borussia Dortmund', 2)).toEqual(['U', 'S']);
    expect(formOf(ms, 'Niemand')).toEqual([]);
  });
});
