import { describe, it, expect } from 'vitest';
import { planLogoUpdates } from './logosync.js';
import { logoId } from './logos.js';

const teams = [
  { name: 'FC Bayern München', icon: 'https://x/bayern.svg' },
  { name: 'Borussia Dortmund', icon: 'https://x/bvb-neu.png' },
  { name: 'SC Freiburg', icon: 'https://x/scf.svg' },
  { name: 'Aufsteiger FC', icon: 'https://x/neu.png' },
  { name: 'Ohne Logo', icon: '' },
];
const index = {
  [logoId('FC Bayern München')]: { source: 'https://x/bayern.svg', ok: true },
  [logoId('Borussia Dortmund')]: { source: 'https://x/bvb-alt.png', ok: true }, // Link geändert
  [logoId('SC Freiburg')]: { source: 'https://x/scf.svg', ok: false }, // letztes Mal fehlgeschlagen
};

describe('Vereinslogos nachladen', () => {
  it('nur fehlende, geänderte und fehlgeschlagene; Vereine ohne Link nie', () => {
    expect(planLogoUpdates(teams, index).map((t) => t.name)).toEqual(['Borussia Dortmund', 'SC Freiburg', 'Aufsteiger FC']);
  });
  it('mit force alle (mit Link); leerer Index = alle', () => {
    expect(planLogoUpdates(teams, index, { force: true })).toHaveLength(4);
    expect(planLogoUpdates(teams, {})).toHaveLength(4);
  });
  it('derselbe Verein (andere Schreibweise) nur einmal', () => {
    expect(planLogoUpdates([{ name: 'FC Bayern München', icon: 'a' }, { name: 'Bayern', icon: 'b' }], {})).toHaveLength(1);
  });
});
