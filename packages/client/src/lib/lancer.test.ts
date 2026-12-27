import { describe, expect, it } from 'vitest';

import { JEU_TOUCHER, SEUIL_LANCER, deplacement, lireGeste } from './lancer.js';

describe('Lancer sa carte : le sens du geste dépend de la place du joueur', () => {
  it('de ma place, vers le haut de l’écran', () => {
    expect(deplacement(0, -40, 0).haut).toBeCloseTo(40);
    expect(deplacement(15, 0, 0).cote).toBeCloseTo(15);
  });

  it('du joueur assis en face, vers le bas de l’écran', () => {
    expect(deplacement(0, 40, 180).haut).toBeCloseTo(40);
    expect(deplacement(0, -40, 180).haut).toBeCloseTo(-40);
  });

  it('d’un quart de tour, sur le côté', () => {
    expect(deplacement(40, 0, 90).haut).toBeCloseTo(40);
    expect(deplacement(-40, 0, -90).haut).toBeCloseTo(40);
  });
});

describe('Lancer sa carte : ce que vaut le geste', () => {
  it('part dès le seuil, sans attendre que le doigt se lève', () => {
    expect(lireGeste(SEUIL_LANCER, 0, false)).toBe('part');
    expect(lireGeste(SEUIL_LANCER - 1, 0, false)).toBe('suit');
  });

  it('un simple toucher pose aussi, un doigt qui dérape de côté ne pose rien', () => {
    expect(lireGeste(2, 3, true)).toBe('touche');
    expect(lireGeste(0, JEU_TOUCHER + 5, true)).toBe('rien');
    expect(lireGeste(-40, 0, true)).toBe('rien');
  });
});
