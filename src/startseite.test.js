import { describe, it, expect } from 'vitest';
import { nextKickoff, liveMatches, focusSpieltag, tipDistribution, dayWinners, countdownParts } from './startseite.js';

const T = (s) => Date.parse(s);
// Spieltag 14: Fr 20:30, Sa 15:30 ×2, Sa 18:30, So 15:30
const m = (key, at, extra = {}) => ({ key, spieltag: 14, kickoff: T(at), finished: false, ...extra });
const day = [m('f', '2026-12-11T19:30:00Z'), m('s1', '2026-12-12T14:30:00Z'), m('s2', '2026-12-12T14:30:00Z'), m('a', '2026-12-12T17:30:00Z'), m('so', '2026-12-13T14:30:00Z')];

describe('Countdown-Ziel', () => {
  it('erst Freitagabend, dann Samstag 15:30 (zwei Spiele), dann 18:30, dann Sonntag', () => {
    expect(nextKickoff(day, T('2026-12-11T12:00:00Z'))).toMatchObject({ at: T('2026-12-11T19:30:00Z') });
    const sa = nextKickoff(day, T('2026-12-11T20:00:00Z'));
    expect(sa.at).toBe(T('2026-12-12T14:30:00Z'));
    expect(sa.matches.map((x) => x.key)).toEqual(['s1', 's2']);
    expect(nextKickoff(day, T('2026-12-12T15:00:00Z')).at).toBe(T('2026-12-12T17:30:00Z')); // während der 15:30-Spiele
    expect(nextKickoff(day, T('2026-12-12T18:00:00Z')).at).toBe(T('2026-12-13T14:30:00Z'));
    expect(nextKickoff(day, T('2026-12-14T00:00:00Z'))).toBeNull();
  });
  it('laufende Spiele und Restzeit', () => {
    // Freitagsspiel ohne bestätigten Endstand ist am Samstag vorbei, nicht mehr live (OpenLigaDB bestätigt teils Stunden später)
    expect(liveMatches(day, T('2026-12-12T15:00:00Z')).map((x) => x.key)).toEqual(['s1', 's2']);
    expect(liveMatches(day, T('2026-12-11T21:00:00Z')).map((x) => x.key)).toEqual(['f']);
    expect(liveMatches([{ ...day[0], finished: true }], T('2026-12-12T15:00:00Z'))).toEqual([]);
    expect(countdownParts(((26 * 60 + 3) * 60 + 7) * 1000)).toEqual({ d: 1, h: 2, m: 3, s: 7 });
    expect(countdownParts(-5)).toEqual({ d: 0, h: 0, m: 0, s: 0 });
  });
});

describe('Spieltag der Startseite', () => {
  it('laufender Spieltag, sonst der nächste', () => {
    const prev = [{ key: 'p', spieltag: 13, kickoff: T('2026-12-05T14:30:00Z'), finished: true }];
    expect(focusSpieltag([...prev, ...day], T('2026-12-09T12:00:00Z'))).toBe(14); // Mittwoch: nächster Spieltag
    expect(focusSpieltag([...prev, ...day], T('2026-12-12T15:00:00Z'))).toBe(14); // läuft
    expect(focusSpieltag(prev, T('2026-12-09T12:00:00Z'))).toBeNull(); // nichts mehr offen
  });
});

describe('Tippverteilung', () => {
  it('zählt Heim/Remis/Auswärts und das häufigste Ergebnis, ungültige Tipps nicht', () => {
    const tips = [{ k: { h: 2, g: 1 } }, { k: { h: 2, g: 1 } }, { k: { h: 1, g: 1 } }, { k: { h: 0, g: 2 } }, { k: { h: null, g: 1 } }, {}];
    expect(tipDistribution(tips, 'k')).toEqual({ h: 2, x: 1, a: 1, total: 4, top: ['2:1'], topN: 2 });
  });
  it('bei Gleichstand mehrere häufigste Ergebnisse', () => {
    expect(tipDistribution([{ k: { h: 1, g: 0 } }, { k: { h: 2, g: 2 } }], 'k').top).toEqual(['1:0', '2:2']);
    expect(tipDistribution([], 'k')).toEqual({ h: 0, x: 0, a: 0, total: 0, top: [], topN: 0 });
  });
});

describe('Tipper des Spieltags', () => {
  const table = [{ name: 'Markus', perDay: { 13: 13 } }, { name: 'Anna', perDay: { 13: 10 } }, { name: 'Bernd', perDay: { 13: 10 } }];
  it('alleiniger Sieger mit Abstand zum Zweiten', () => {
    expect(dayWinners(table, 13)).toEqual({ day: 13, points: 13, names: ['Markus'], solo: true, second: 10 });
  });
  it('mehrere mit dem besten Ergebnis; ohne Punkte keiner', () => {
    expect(dayWinners(table.slice(1), 13)).toMatchObject({ points: 10, names: ['Anna', 'Bernd'], solo: false });
    expect(dayWinners([{ name: 'X', perDay: {} }], 13)).toBeNull();
  });
});
