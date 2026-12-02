import { describe, it, expect } from 'vitest';
import { buildIcs, icsText, icsFold } from './ics.js';

const now = Date.parse('2026-12-02T12:00:00Z');
const lines = (s) => s.split('\r\n');

describe('Tippfete als .ics', () => {
  it('Winterzeit: 19:00 Berlin = 18:00 UTC, Dauer 4 Stunden', () => {
    const s = buildIcs({ datum: '2027-01-16', uhrzeit: '19:00', ort: 'Vereinsheim', now });
    expect(lines(s)).toContain('DTSTART:20270116T180000Z');
    expect(lines(s)).toContain('DTEND:20270116T220000Z');
    expect(lines(s)).toContain('UID:tippfete-2027-01-16-1900@bundesliga-tipp-werries');
    expect(lines(s)).toContain('DTSTAMP:20261202T120000Z');
    expect(s.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(s.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('Sommerzeit: 19:00 Berlin = 17:00 UTC', () => {
    expect(lines(buildIcs({ datum: '2027-07-03', uhrzeit: '19:00', now }))).toContain('DTSTART:20270703T170000Z');
  });
  it('ohne Uhrzeit ganztägig (auch über Monatsende)', () => {
    const l = lines(buildIcs({ datum: '2027-01-31', now }));
    expect(l).toContain('DTSTART;VALUE=DATE:20270131');
    expect(l).toContain('DTEND;VALUE=DATE:20270201');
  });
  it('Sonderzeichen im Ort werden maskiert, ohne Ort keine LOCATION', () => {
    expect(icsText('Bei Müller, Hauptstr. 1; hinten\nKeller')).toBe('Bei Müller\\, Hauptstr. 1\; hinten\\nKeller');
    expect(buildIcs({ datum: '2027-01-16', now })).not.toContain('LOCATION');
  });
  it('lange Zeilen werden nach 75 Bytes umbrochen (Umlaute zählen doppelt)', () => {
    const folded = icsFold(`LOCATION:${'ä'.repeat(60)}`);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(' '))).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(`LOCATION:${'ä'.repeat(60)}`);
  });
  it('ungültiges Datum', () => {
    expect(() => buildIcs({ datum: 'quatsch' })).toThrow();
  });
});
