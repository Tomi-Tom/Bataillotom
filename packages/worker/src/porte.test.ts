import { describe, expect, it } from 'vitest';

import { Debit, origineAdmise } from './porte.js';

describe('origineAdmise', () => {
  const liste = 'https://jeu.tombp.fr, https://jeu.vercel.app/';

  it('laisse tout passer sans liste', () => {
    expect(origineAdmise('https://ailleurs.example', undefined)).toBe(true);
    expect(origineAdmise('https://ailleurs.example', ' , ')).toBe(true);
  });

  it('admet les pages de la liste, barre finale ignorée', () => {
    expect(origineAdmise('https://jeu.tombp.fr', liste)).toBe(true);
    expect(origineAdmise('https://jeu.vercel.app', liste)).toBe(true);
  });

  it('refuse une autre page', () => {
    expect(origineAdmise('https://ailleurs.example', liste)).toBe(false);
    expect(origineAdmise('http://jeu.tombp.fr', liste)).toBe(false);
  });

  it('laisse passer une demande sans Origin', () => {
    expect(origineAdmise(null, liste)).toBe(true);
  });
});

describe('Debit', () => {
  it('accepte la rafale puis refuse', () => {
    const t = 0;
    const d = new Debit(3, 1, () => t);
    expect([d.accepter(), d.accepter(), d.accepter(), d.accepter()]).toEqual([true, true, true, false]);
  });

  it('se remplit avec le temps, sans dépasser la rafale', () => {
    let t = 0;
    const d = new Debit(2, 10, () => t);
    d.accepter();
    d.accepter();
    expect(d.accepter()).toBe(false);
    t = 100; // un jeton
    expect(d.accepter()).toBe(true);
    expect(d.accepter()).toBe(false);
    t = 60_000;
    expect([d.accepter(), d.accepter(), d.accepter()]).toEqual([true, true, false]);
  });

  it('tient un débit soutenu de vingt messages par seconde', () => {
    let t = 0;
    const d = new Debit(undefined, undefined, () => t);
    for (let i = 0; i < 2000; i++) {
      t += 50;
      expect(d.accepter()).toBe(true);
    }
  });
});
