import { describe, it, expect } from 'vitest';
import { buildFanIndex, fanFor } from './fanindex.js';

const members = [
  { name: 'Müller, A.', aliases: ['Mueller,A.', 'A. Müller'], fan: { team: 'Borussia Dortmund', icon: 'https://x/bvb.svg' } },
  { name: 'Schmidt,K.', fan: { team: 'SC Preußen Münster' } },
  { name: 'Weber,P.' },
  { name: 'Leer,L.', fan: { team: '' } },
];

describe('Fan von', () => {
  const idx = buildFanIndex(members);
  it('Name und alle Aliase, Schreibweise egal', () => {
    expect(fanFor(idx, 'Müller,A.')).toEqual({ team: 'Borussia Dortmund', icon: 'https://x/bvb.svg' });
    expect(fanFor(idx, '  MÜLLER ,  a. ')).toMatchObject({ team: 'Borussia Dortmund' });
    expect(fanFor(idx, 'Mueller,A.')).toMatchObject({ team: 'Borussia Dortmund' });
    expect(fanFor(idx, 'A. Müller')).toMatchObject({ team: 'Borussia Dortmund' });
  });
  it('Verein ohne Logo, kein Verein, unbekannter Name', () => {
    expect(fanFor(idx, 'Schmidt,K.')).toEqual({ team: 'SC Preußen Münster' });
    expect(fanFor(idx, 'Weber,P.')).toBeNull();
    expect(fanFor(idx, 'Leer,L.')).toBeNull();
    expect(fanFor(idx, 'Niemand')).toBeNull();
    expect(fanFor(null, 'Müller,A.')).toBeNull();
    expect(buildFanIndex(null)).toEqual({});
  });
});
