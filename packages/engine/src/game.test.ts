import { describe, it, expect } from 'vitest';
import { sanitizeOptions, DEFAULT_OPTIONS, OPTION_IDS } from './game.js';
import { IllegalActionError } from './types.js';

describe('sanitizeOptions', () => {
  it('applique les défauts sur objet vide', () => {
    expect(sanitizeOptions({})).toEqual(DEFAULT_OPTIONS);
  });
  it('préserve les booléens fournis', () => {
    expect(sanitizeOptions({ sandwich: false }).sandwich).toBe(false);
  });
  it('ignore les clés inconnues', () => {
    expect(sanitizeOptions({ inconnu: true, sandwich: false }).sandwich).toBe(false);
  });
  it('refuse un non-booléen', () => {
    expect(() => sanitizeOptions({ sandwich: 'oui' })).toThrow(IllegalActionError);
  });
  it('null → défauts (pas une erreur)', () => {
    expect(sanitizeOptions(null)).toEqual(DEFAULT_OPTIONS);
  });
  it('tableau → défauts (ignoré silencieusement, pas un enregistrement)', () => {
    expect(sanitizeOptions([true, false])).toEqual(DEFAULT_OPTIONS);
  });
});

describe('OPTION_IDS', () => {
  it('a 8 identifiants', () => {
    expect(OPTION_IDS.length).toBe(8);
  });
});
