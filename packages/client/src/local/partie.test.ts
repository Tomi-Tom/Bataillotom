// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_OPTIONS } from '@bataillotom/engine';

import {
  lirePartie,
  lirePrenoms,
  nouvellePartie,
  oublierPartie,
  partieEnCours,
  sauverPartie,
  sauverPrenoms,
} from './partie.js';

beforeEach(() => localStorage.clear());

describe('La partie gardée sur le téléphone', () => {
  it('se retrouve à l’identique après un rechargement', () => {
    const p = nouvellePartie(['Léa', 'Tom', ''], DEFAULT_OPTIONS, 42);
    expect(p.prenoms).toEqual(['Léa', 'Tom', 'Joueur 3']);
    sauverPartie(p);
    expect(lirePartie()).toEqual(p);
    oublierPartie();
    expect(lirePartie()).toBeNull();
  });

  it('refuse une sauvegarde abîmée plutôt que de jouer avec un jeu incomplet', () => {
    const p = nouvellePartie(['Léa', 'Tom'], DEFAULT_OPTIONS, 42);
    sauverPartie({ ...p, etat: { ...p.etat, hands: [p.etat.hands[0]!.slice(1), p.etat.hands[1]!] } });
    expect(lirePartie()).toBeNull();
    localStorage.setItem('bataillotom.local.partie', '{"v":1');
    expect(lirePartie()).toBeNull();
  });

  it('ne propose pas de reprendre une partie finie', () => {
    const p = nouvellePartie(['Léa', 'Tom'], DEFAULT_OPTIONS, 42);
    sauverPartie({ ...p, etat: { ...p.etat, phase: 'over', winner: 0 } });
    expect(partieEnCours()).toBeNull();
    expect(lirePartie()).not.toBeNull();
  });

  it('retient les prénoms, sans toucher au pseudo du jeu en ligne', () => {
    localStorage.setItem('bataillotom.name', '"Tom"');
    expect(lirePrenoms('Tom')).toEqual(['Tom', '']);
    sauverPrenoms(['Léa', 'Marcel', 'Odile']);
    expect(lirePrenoms('Tom')).toEqual(['Léa', 'Marcel', 'Odile']);
    expect(localStorage.getItem('bataillotom.name')).toBe('"Tom"');
  });
});
