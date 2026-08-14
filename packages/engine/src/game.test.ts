import { describe, it, expect } from 'vitest';
import { sanitizeOptions, DEFAULT_OPTIONS, OPTION_IDS, createGame } from './game.js';
import { createSeededRng } from './rng.js';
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

describe('createGame', () => {
  it('refuse playerCount < 2 ou > 8', () => {
    expect(() => createGame({ playerCount: 1 }, createSeededRng(1))).toThrow(IllegalActionError);
    expect(() => createGame({ playerCount: 9 }, createSeededRng(1))).toThrow(IllegalActionError);
  });
  it('distribue toutes les cartes (32) équitablement (±1)', () => {
    const s = createGame({ playerCount: 4 }, createSeededRng(7));
    const total = s.hands.flat().length + s.pile.length + s.burned.length;
    expect(total).toBe(32);
    const sizes = s.hands.map((h) => h.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });
  it('distribue 64 cartes si deuxJeux', () => {
    const s = createGame({ playerCount: 4, options: { deuxJeux: true } }, createSeededRng(7));
    const total = s.hands.flat().length + s.pile.length + s.burned.length;
    expect(total).toBe(64);
  });
  it('le tas et les burns sont vides au départ', () => {
    const s = createGame({ playerCount: 2 }, createSeededRng(1));
    expect(s.pile).toEqual([]);
    expect(s.burned).toEqual([]);
  });
  it('phase initiale = pose', () => {
    const s = createGame({ playerCount: 2 }, createSeededRng(1));
    expect(s.phase).toBe('pose');
  });
  it('turn est dans [0, playerCount[', () => {
    const s = createGame({ playerCount: 3 }, createSeededRng(1));
    expect(s.turn).toBeGreaterThanOrEqual(0);
    expect(s.turn).toBeLessThan(3);
  });
});
