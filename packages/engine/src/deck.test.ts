import { describe, it, expect } from 'vitest';
import { createSeededRng } from './rng.js';
import {
  SUITS, RANKS, NATURAL_RANK_ORDER, DECK, createDeck, shuffleDeck,
  rankOf, suitOf, triesFor, isFigure,
} from './deck.js';

describe('deck', () => {
  it('a 4 enseignes et 8 rangs', () => {
    expect(SUITS.length).toBe(4);
    expect(RANKS.length).toBe(8);
  });

  it('DECK contient 32 cartes uniques', () => {
    expect(DECK.length).toBe(32);
    expect(new Set(DECK).size).toBe(32);
  });

  it('createDeck(1) renvoie 32 cartes', () => {
    expect(createDeck(1).length).toBe(32);
  });

  it('createDeck(2) renvoie 64 cartes (2 jeux)', () => {
    expect(createDeck(2).length).toBe(64);
  });

  it('shuffleDeck préserve le compte et l\'unicité à graine fixée', () => {
    const rng = createSeededRng(42);
    const shuffled = shuffleDeck(createDeck(1), rng);
    expect(shuffled.length).toBe(32);
    expect(new Set(shuffled).size).toBe(32);
  });

  it('shuffleDeck est déterministe à graine fixée', () => {
    const a = shuffleDeck(createDeck(1), createSeededRng(42));
    const b = shuffleDeck(createDeck(1), createSeededRng(42));
    expect(a).toEqual(b);
  });

  it('rankOf et suitOf extraient correctement', () => {
    expect(rankOf('AS')).toBe('A');
    expect(suitOf('AS')).toBe('S');
    expect(rankOf('10H')).toBe('10');
    expect(suitOf('10H')).toBe('H');
  });

  it('NATURAL_RANK_ORDER : 7 < 8 < 9 < 10 < J < Q < K < A', () => {
    expect(NATURAL_RANK_ORDER['7']).toBeLessThan(NATURAL_RANK_ORDER['8']);
    expect(NATURAL_RANK_ORDER['8']).toBeLessThan(NATURAL_RANK_ORDER['9']);
    expect(NATURAL_RANK_ORDER['9']).toBeLessThan(NATURAL_RANK_ORDER['10']);
    expect(NATURAL_RANK_ORDER['10']).toBeLessThan(NATURAL_RANK_ORDER['J']);
    expect(NATURAL_RANK_ORDER['J']).toBeLessThan(NATURAL_RANK_ORDER['Q']);
    expect(NATURAL_RANK_ORDER['Q']).toBeLessThan(NATURAL_RANK_ORDER['K']);
    expect(NATURAL_RANK_ORDER['K']).toBeLessThan(NATURAL_RANK_ORDER['A']);
  });

  it('triesFor : As=4, R=3, D=2, V=1, autres=0 (Joker hors v1)', () => {
    expect(triesFor('A')).toBe(4);
    expect(triesFor('K')).toBe(3);
    expect(triesFor('Q')).toBe(2);
    expect(triesFor('J')).toBe(1);
    expect(triesFor('7')).toBe(0);
    expect(triesFor('10')).toBe(0);
  });

  it('isFigure : vrai pour J/Q/K/A, faux sinon', () => {
    expect(isFigure('J')).toBe(true);
    expect(isFigure('Q')).toBe(true);
    expect(isFigure('K')).toBe(true);
    expect(isFigure('A')).toBe(true);
    expect(isFigure('7')).toBe(false);
    expect(isFigure('10')).toBe(false);
  });
});
