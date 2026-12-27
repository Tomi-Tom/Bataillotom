/** Le terrain posé à plat : il ne bouge pas quand l'écran bascule. */
import { describe, expect, it } from 'vitest';

import { calculerCadre, placeDe, versCadre } from './cadre.js';

describe('Le terrain', () => {
  it('reste debout, et tourne à l’envers de l’écran', () => {
    expect(calculerCadre(390, 844, 0)).toEqual({ largeur: 390, hauteur: 844, angle: 0 });
    expect(calculerCadre(844, 390, 90)).toEqual({ largeur: 390, hauteur: 844, angle: -90 });
    expect(calculerCadre(844, 390, 270)).toEqual({ largeur: 390, hauteur: 844, angle: 90 });
  });

  it('donne à chacun une place, face à face d’abord, dans le sens de la montre', () => {
    const places = (n: number): string => Array.from({ length: n }, (_, s) => placeDe(s, n).zone).join('');
    expect(places(2)).toBe('ab');
    expect(places(3)).toBe('abc');
    expect(places(4)).toBe('abcd');
    expect(placeDe(0, 4).enFace).toBe(false);
    expect(placeDe(1, 4).enFace).toBe(true);
    expect(placeDe(2, 4).enFace).toBe(true);
    expect(placeDe(3, 4).enFace).toBe(false);
  });

  it('ramène un déplacement de l’écran dans le terrain couché', () => {
    const p = versCadre(10, 0, 90);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-10);
  });
});
