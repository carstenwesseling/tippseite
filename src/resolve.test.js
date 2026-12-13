import { describe, it, expect } from 'vitest';
import { resolveResults } from './pages/table.js';

// Halbserie mit zwei Spieltagen à zwei Spielen; Spiel "c|d" (Spieltag 2) wird verlegt bzw. abgesagt.
const T = (s) => Date.parse(s);
const round = { order: ['a|b', 'c|d', 'e|f', 'g|h'].map((key) => ({ key })) };
const m = (key, spieltag, kickoff, res) => ({ key, spieltag, kickoff: T(kickoff), finished: Boolean(res), h: res?.[0] ?? null, g: res?.[1] ?? null });
const base = (cd) => [m('a|b', 1, '2026-11-28T14:30:00Z', [1, 0]), m('e|f', 1, '2026-11-28T14:30:00Z', [2, 2]), m('g|h', 2, '2026-12-05T14:30:00Z', [0, 1]), cd];

describe('resolveResults mit Nachholspielen (Bestenliste)', () => {
  it('verlegtes Spiel: Spieltag zählt, Halbserie abgeschlossen, Spiel offen', () => {
    const r = resolveResults(round, base(m('c|d', 2, '2027-02-10T19:30:00Z', null)), { completeDaysOnly: true, now: T('2026-12-08T12:00:00Z') });
    expect(r.complete).toBe(true);
    expect(r.openKeys).toEqual(['c|d']);
    expect(r.results.map((x) => x.key).sort()).toEqual(['a|b', 'e|f', 'g|h']);
  });
  it('Nachholspiel gespielt: zählt mit, nichts mehr offen', () => {
    const r = resolveResults(round, base(m('c|d', 2, '2027-02-10T19:30:00Z', [3, 1])), { completeDaysOnly: true, now: T('2027-02-11T12:00:00Z') });
    expect(r.complete).toBe(true);
    expect(r.openKeys).toEqual([]);
    expect(r.results).toHaveLength(4);
  });
  it('Spieltag läuft noch (Sonntagsspiel): nicht abgeschlossen, Spieltag zählt noch nicht', () => {
    const r = resolveResults(round, base(m('c|d', 2, '2026-12-06T16:30:00Z', null)), { completeDaysOnly: true, now: T('2026-12-05T18:00:00Z') });
    expect(r.complete).toBe(false);
    expect(r.results.map((x) => x.key).sort()).toEqual(['a|b', 'e|f']);
  });
  it('abgesagtes Spiel (über 60 Tage ohne Ergebnis) blockiert nichts und ist nicht mehr offen', () => {
    const r = resolveResults(round, base(m('c|d', 2, '2026-12-05T14:30:00Z', null)), { completeDaysOnly: true, now: T('2027-03-01T12:00:00Z') });
    expect(r.complete).toBe(true);
    expect(r.openKeys).toEqual([]);
  });
  it('Chronik und Excel-Fallback gelten als abgeschlossen', () => {
    expect(resolveResults({ kind: 'chronik', spieltage: [1] }, null)).toMatchObject({ complete: true, openKeys: [] });
    expect(resolveResults({ order: [{ key: 'x', block: 1 }], excelResults: [] }, null)).toMatchObject({ complete: true, openKeys: [] });
  });
});

describe('resolveResults mit endgültig beendeter Halbserie (endDay)', () => {
  const now = T('2026-12-06T18:00:00Z');
  // Spieltag 2: g|h am Samstag beendet, c|d am Sonntag noch offen
  const ms = base(m('c|d', 2, '2026-12-07T16:30:00Z', null));
  it('ohne endDay: Spieltag 2 offen, Halbserie nicht abgeschlossen', () => {
    const r = resolveResults(round, ms, { completeDaysOnly: true, now });
    expect(r.complete).toBe(false);
    expect(r.doneDays).toEqual([1]);
  });
  it('nach Spieltag 2 beendet: Samstagsspiel zählt, Sonntagsspiel nie – auch nicht, wenn es später gespielt wird', () => {
    const ended = { ...round, endDay: 2, endExcluded: ['c|d'] };
    const r = resolveResults(ended, ms, { completeDaysOnly: true, now });
    expect(r.complete).toBe(true);
    expect(r.openKeys).toEqual([]);
    expect(r.results.map((x) => x.key).sort()).toEqual(['a|b', 'e|f', 'g|h']);
    const later = resolveResults(ended, base(m('c|d', 2, '2026-12-07T16:30:00Z', [2, 1])), { completeDaysOnly: true, now: T('2026-12-08T12:00:00Z') });
    expect(later.results.map((x) => x.key).sort()).toEqual(['a|b', 'e|f', 'g|h']);
    const live = resolveResults(ended, base(m('c|d', 2, '2026-12-06T17:30:00Z', null)), { live: true, now });
    expect(live.matches.map((x) => x.key)).not.toContain('c|d'); // auch die Live-Tabelle wartet nicht mehr darauf
    expect(live.results.map((x) => x.key)).not.toContain('c|d');
  });
  it('endDay 1: Spieltag 2 fällt überall weg', () => {
    const r = resolveResults({ ...round, endDay: 1 }, ms, { completeDaysOnly: true, now });
    expect(r.spieltage).toEqual([1]);
    expect(r.results.map((x) => x.key).sort()).toEqual(['a|b', 'e|f']);
    expect(r.openKeys).toEqual([]);
    const live = resolveResults({ ...round, endDay: 1 }, ms, { live: true, now });
    expect(live.matches.every((x) => x.spieltag === 1)).toBe(true);
  });
  it('Chronik: endDay begrenzt die Spieltage', () => {
    expect(resolveResults({ kind: 'chronik', spieltage: [1, 2, 3], endDay: 2 }, null).spieltage).toEqual([1, 2]);
  });
});

describe('resolveResults mit aus der Wertung genommenen Spielen', () => {
  it('abgewähltes Spiel zählt nicht und hält die Halbserie nicht auf', () => {
    const r = resolveResults({ ...round, skipped: ['c|d'] }, base(m('c|d', 2, '2027-02-10T19:30:00Z', null)), { now: T('2026-12-08T12:00:00Z') });
    expect(r.complete).toBe(true);
    expect(r.openKeys).toEqual([]);
    expect(r.matches.map((x) => x.key)).not.toContain('c|d');
  });
  it('abgewähltes, später gespieltes Spiel bringt keine Punkte', () => {
    const r = resolveResults({ ...round, skipped: ['c|d'] }, base(m('c|d', 2, '2027-02-10T19:30:00Z', [3, 1])), { now: T('2027-02-11T12:00:00Z') });
    expect(r.results.map((x) => x.key).sort()).toEqual(['a|b', 'e|f', 'g|h']);
  });
});
