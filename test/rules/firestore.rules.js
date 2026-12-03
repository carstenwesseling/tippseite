// Tests der Firestore-Regeln gegen den Emulator: `npm run test:rules` (braucht Java).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, addDoc, collection } from 'firebase/firestore';

let env;
const DAY = 24 * 60 * 60 * 1000;
const ADMIN = 'owner@example.com';
const tipDoc = (db, id) => doc(db, 'tipping', 'current', 'tips', id);
const tip = (name, extra = {}) => ({ name, tips: { a: { h: 2, g: 1 } }, updatedAt: Date.now(), locked: true, ...extra });

async function seed({ firstStart = Date.now() + DAY, open = true } = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', ADMIN), { name: 'Owner' });
    await setDoc(doc(db, 'tipping', 'current'), { title: 'Test', open, firstStart });
    await setDoc(doc(db, 'tippers', 'Anna'), { name: 'Anna', aktiv: true, sendExcel: false });
    await setDoc(doc(db, 'tippers', 'Bernd'), { name: 'Bernd', aktiv: true, sendExcel: true });
    await setDoc(doc(db, 'tippers', 'Carla'), { name: 'Carla', aktiv: false, sendExcel: false });
    await setDoc(doc(db, 'tipperMail', 'Bernd'), { email: 'bernd@example.com' });
  });
}

const guest = () => env.unauthenticatedContext().firestore();
const admin = () => env.authenticatedContext('owner', { email: ADMIN }).firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-tippseite',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

describe('Mailversand', () => {
  it('niemand darf Mails anlegen', async () => {
    await seed();
    const msg = { tipperId: 'Bernd', to: ['bernd@example.com'], message: { subject: 'x', text: 'y' } };
    await assertFails(addDoc(collection(guest(), 'mail'), msg));
    await assertFails(addDoc(collection(admin(), 'mail'), msg));
  });
});

describe('Tipps abgeben', () => {
  it('erlaubt: eigener Name, Runde offen, vor dem Anstoß', async () => {
    await seed();
    await assertSucceeds(setDoc(tipDoc(guest(), 'Anna'), tip('Anna')));
  });

  it('abgelehnt: Name passt nicht zum Tipper', async () => {
    await seed();
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Bernd')));
  });

  it('abgelehnt: Tipps sind keine Map oder zu viele', async () => {
    await seed();
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { tips: 'quatsch' })));
    const many = Object.fromEntries(Array.from({ length: 154 }, (_, i) => [`k${i}`, { h: 1, g: 1 }]));
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { tips: many })));
  });

  it('abgelehnt: falsche Typen oder zusätzliche Felder', async () => {
    await seed();
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { updatedAt: 'gestern' })));
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { locked: 'ja' })));
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { extra: 1 })));
  });

  it('abgelehnt: Tipper ohne Haken', async () => {
    await seed();
    await assertFails(setDoc(tipDoc(guest(), 'Carla'), tip('Carla')));
  });

  it('abgelehnt: nach dem ersten Anstoß oder bei geschlossener Runde', async () => {
    await seed({ firstStart: Date.now() - 1000 });
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna')));
    await seed({ open: false });
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna')));
  });

  it('abgeschickter Tipp ist gesperrt, Admin kann freischalten', async () => {
    await seed();
    await assertSucceeds(setDoc(tipDoc(guest(), 'Anna'), tip('Anna')));
    await assertFails(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { tips: {} })));
    await assertSucceeds(setDoc(tipDoc(admin(), 'Anna'), { locked: false }, { merge: true }));
    await assertSucceeds(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { tips: {} })));
  });

  it('Entwurf (nicht gesperrt) darf überschrieben werden', async () => {
    await seed();
    await assertSucceeds(setDoc(tipDoc(guest(), 'Anna'), tip('Anna', { locked: false })));
    await assertSucceeds(setDoc(tipDoc(guest(), 'Anna'), tip('Anna')));
  });
});

describe('Fan von (settings/fans)', () => {
  it('öffentlich lesbar, schreiben nur Admins', async () => {
    await seed();
    const data = { byName: { 'anna': { team: 'Borussia Dortmund', icon: 'https://x/bvb.svg' } }, updatedAt: Date.now() };
    await assertFails(setDoc(doc(guest(), 'settings', 'fans'), data));
    await assertSucceeds(setDoc(doc(admin(), 'settings', 'fans'), data));
    await assertSucceeds(getDoc(doc(guest(), 'settings', 'fans')));
  });
});

describe('Vereinslogos (teamLogos)', () => {
  it('öffentlich lesbar, schreiben nur Admins', async () => {
    await seed();
    const data = { name: 'Borussia Dortmund', data: 'data:image/png;base64,AAAA', source: 'https://x/bvb.png', updatedAt: Date.now() };
    await assertFails(setDoc(doc(guest(), 'teamLogos', 'dortmund'), data));
    await assertSucceeds(setDoc(doc(admin(), 'teamLogos', 'dortmund'), data));
    await assertSucceeds(getDoc(doc(guest(), 'teamLogos', 'dortmund')));
  });
});
