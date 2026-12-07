import { describe, it, expect } from 'vitest';
import { leagueTable, tippedGames, realTable } from './ligatabelle.js';

const by = (t) => Object.fromEntries(t.map((r) => [r.team, r]));

describe('leagueTable', () => {
  it('Punkte, Tore, S/U/N', () => {
    const t = by(leagueTable([{ home: 'A', away: 'B', h: 2, g: 1 }, { home: 'B', away: 'C', h: 1, g: 1 }, { home: 'C', away: 'A', h: 3, g: 0 }]));
    expect(t.A).toMatchObject({ sp: 2, s: 1, u: 0, n: 1, tore: 2, gegen: 4, diff: -2, pkt: 3 });
    expect(t.B).toMatchObject({ sp: 2, s: 0, u: 1, n: 1, tore: 2, gegen: 3, diff: -1, pkt: 1 });
    expect(t.C).toMatchObject({ sp: 2, s: 1, u: 1, n: 0, tore: 4, gegen: 1, diff: 3, pkt: 4 });
  });
  it('Sortierung: Punkte, Tordifferenz, Tore; völliger Gleichstand = gleicher Platz', () => {
    const t = leagueTable([
      { home: 'A', away: 'X', h: 3, g: 1 }, // A: 3 Pkt, +2, 3 Tore
      { home: 'B', away: 'Y', h: 2, g: 0 }, // B: 3 Pkt, +2, 2 Tore
      { home: 'C', away: 'Z', h: 5, g: 0 }, // C: 3 Pkt, +5
      { home: 'D', away: 'W', h: 2, g: 0 }, // D: wie B
    ]);
    expect(t.slice(0, 4).map((r) => `${r.rank}.${r.team}`)).toEqual(['1.C', '2.A', '3.B', '3.D']);
  });
  it('Vereinsnamen in verschiedenen Schreibweisen zusammengefasst; ungültige Spiele ignoriert', () => {
    const t = leagueTable([{ home: 'FC Bayern München', away: 'Dortmund', h: 1, g: 0 }, { home: 'Borussia Dortmund', away: 'Bayern', h: 2, g: 2 }, { home: 'Bayern', away: 'Köln', h: null, g: 1 }]);
    expect(t).toHaveLength(2);
    expect(t.find((r) => r.key === 'bayern')).toMatchObject({ sp: 2, pkt: 4, tore: 3, gegen: 2 });
  });
});

describe('tippedGames / realTable', () => {
  const season = [
    { key: 'a|b', spieltag: 1, home: 'A', away: 'B', finished: true, h: 1, g: 0 },
    { key: 'c|d', spieltag: 17, home: 'C', away: 'D', finished: true, h: 0, g: 0 },
    { key: 'a|c', spieltag: 9, home: 'A', away: 'C', finished: false, h: null, g: null }, // Nachholspiel offen
    { key: 'b|a', spieltag: 18, home: 'B', away: 'A', finished: true, h: 3, g: 0 },
    { key: 'd|c', spieltag: 18, home: 'D', away: 'C', finished: false, h: null, g: null },
  ];
  const rueck = { typ: 'rueck', order: [{ key: 'b|a' }, { key: 'd|c' }] };
  it('Rückrunde: echte Hinrunde (nur beendete Spiele) + getippte Rückrunde', () => {
    const r = tippedGames(rueck, season, { 'b|a': { h: 0, g: 2 }, 'd|c': { h: 1, g: 1 } });
    expect([r.base, r.tipped, r.missing]).toEqual([2, 2, 0]);
    const t = by(leagueTable(r.games));
    expect(t.A).toMatchObject({ sp: 2, pkt: 6, tore: 3, gegen: 0 }); // 1:0 echt + 2:0 getippt (auswärts)
    expect(t.C).toMatchObject({ sp: 2, pkt: 2 });
  });
  it('Hinrunde: nur Tipps; fehlende und ungültige Tipps werden gezählt', () => {
    const hin = { typ: 'hin', order: [{ key: 'a|b' }, { key: 'c|d' }, { key: 'x|y', home: 'X', away: 'Y' }] };
    const r = tippedGames(hin, season, { 'a|b': { h: 2, g: 2 }, 'c|d': { h: 1, g: null }, 'x|y': { h: 1, g: 0 } });
    expect([r.base, r.tipped, r.missing]).toEqual([0, 2, 1]);
    expect(r.games.map((g) => `${g.home}-${g.away} ${g.h}:${g.g}`)).toEqual(['A-B 2:2', 'X-Y 1:0']);
  });
  it('echte Tabelle: Hinrunde nur Spieltag 1–17, Rückrunde alles Beendete', () => {
    expect(by(realTable(season, 'hin')).A).toMatchObject({ sp: 1, pkt: 3 });
    expect(by(realTable(season, 'rueck')).A).toMatchObject({ sp: 2, pkt: 3 });
  });
  it('Live-Tabelle: laufende Spiele zählen mit dem Zwischenstand', () => {
    const now = 1000;
    const ms = [
      { home: 'A', away: 'B', spieltag: 1, finished: true, h: 1, g: 0, kickoff: 0 },
      { home: 'B', away: 'C', spieltag: 2, finished: false, lh: 2, lg: 0, kickoff: 500 },
      { home: 'A', away: 'C', spieltag: 3, finished: false, kickoff: 5000 },
    ];
    expect(by(realTable(ms, 'rueck', { now })).B).toMatchObject({ sp: 1, pkt: 0 });
    expect(by(realTable(ms, 'rueck', { live: true, now })).B).toMatchObject({ sp: 2, pkt: 3, tore: 2 });
    expect(by(realTable(ms, 'rueck', { live: true, now })).A).toMatchObject({ sp: 1 });
  });
});
