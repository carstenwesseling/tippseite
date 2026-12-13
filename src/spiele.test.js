import { describe, it, expect } from 'vitest';
import { gamesByDay } from './spiele.js';

const round = { order: [
  { key: 'bayern|leipzig', home: 'FC Bayern München', away: 'RB Leipzig', block: 1 },
  { key: 'bremen|mainz', home: 'SV Werder Bremen', away: '1. FSV Mainz 05', block: 1 },
  { key: 'koeln|union', home: '1. FC Köln', away: '1. FC Union Berlin', block: 1 },
  { key: 'stuttgart|hamburg', home: 'VfB Stuttgart', away: 'Hamburger SV', block: 2 },
] };
const results = [
  { key: 'bayern|leipzig', spieltag: 1, h: 2, g: 1 },
  { key: 'bremen|mainz', spieltag: 1, h: 0, g: 0 },
];
const tips = { 'bayern|leipzig': { h: 2, g: 1 }, 'bremen|mainz': { h: 1, g: 1 }, 'koeln|union': { h: 1, g: 0 } };

describe('gamesByDay', () => {
  const days = gamesByDay(round, [], results, tips);
  it('liefert nur Spieltage mit Ergebnissen', () => expect(days.map((d) => d.day)).toEqual([1]));
  it('zählt Punkte und Treffer', () => {
    expect(days[0]).toMatchObject({ sum: 3, z: 1, e: 1, n: 0, open: 1, live: false });
    expect(days[0].rows.map((r) => r.pts)).toEqual([2, 1, null]);
  });
  it('liefert Kurz- und Vollnamen', () => expect(days[0].rows[0]).toMatchObject({ home: 'Bayern', away: 'Leipzig', homeFull: 'FC Bayern München', awayFull: 'RB Leipzig' }));
  it('fehlender Tipp gibt 0 Punkte', () => {
    const d = gamesByDay(round, [], results, {});
    expect(d[0]).toMatchObject({ sum: 0, n: 2 });
    expect(d[0].rows[0].tip).toBeNull();
  });
});

describe('gamesByDay mit aus der Wertung genommenem Spiel', () => {
  it('markiert es, zählt es nicht als offen und gibt keine Punkte', () => {
    const d = gamesByDay({ ...round, skipped: ['koeln|union'] }, [], results, tips);
    const row = d[0].rows.find((r) => r.key === 'koeln|union');
    expect(row).toMatchObject({ skipped: true, pts: null });
    expect(d[0]).toMatchObject({ sum: 3, open: 0 });
  });
});

describe('gamesByDay mit allen getippten Spieltagen', () => {
  it('liefert auch noch nicht gespielte Spieltage, markiert als nicht gespielt', () => {
    const d = gamesByDay(round, [], results, tips, { all: true });
    expect(d.map((g) => [g.day, g.played])).toEqual([[1, true], [2, false]]);
    expect(d[1]).toMatchObject({ sum: 0, open: 1 });
  });
});
