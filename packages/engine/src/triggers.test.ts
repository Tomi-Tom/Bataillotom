import { describe, it, expect } from 'vitest';
import { detectTriggers, primaryTrigger, inertOptions } from './triggers.js';
import type { RoomOptions } from './types.js';

const ALL_ON: RoomOptions = {
  figuresPaient: true, sandwich: true, suite: true, mariage: true,
  topBottom: true, quatreMemes: true, slapIn: true, deuxJeux: false, claqueEnDefi: false, suivantApresFenetre: false,
};
const NONE: RoomOptions = { ...ALL_ON, sandwich: false, suite: false, mariage: false, topBottom: false, quatreMemes: false };

describe('detectTriggers', () => {
  it('paire : 2 cartes consécutives même rang', () => {
    expect(detectTriggers(['7S', '7H'], [], ALL_ON)).toContain('paire');
  });
  it('paire absente si rangs différents', () => {
    expect(detectTriggers(['7S', '8H'], [], ALL_ON)).not.toContain('paire');
  });
  it('sandwich : X-Y-X (3 cartes)', () => {
    expect(detectTriggers(['7S', 'KH', '7D'], [], ALL_ON)).toContain('sandwich');
    expect(detectTriggers(['7S', 'KH', '8D'], [], ALL_ON)).not.toContain('sandwich');
  });
  it('sandwich désactivé par l\'option', () => {
    expect(detectTriggers(['7S', 'KH', '7D'], [], NONE)).not.toContain('sandwich');
  });
  it('suite : 3 rangs consécutifs ascendant', () => {
    expect(detectTriggers(['7S', '8H', '9D'], [], ALL_ON)).toContain('suite');
  });
  it('suite : 3 rangs consécutifs descendant', () => {
    expect(detectTriggers(['9S', '8H', '7D'], [], ALL_ON)).toContain('suite');
  });
  it('suite non-circulaire : pas de A-7-8', () => {
    expect(detectTriggers(['AS', '7H', '8D'], [], ALL_ON)).not.toContain('suite');
  });
  it('suite désactivée par l\'option', () => {
    expect(detectTriggers(['7S', '8H', '9D'], [], NONE)).not.toContain('suite');
  });
  it('mariage : R puis D ou D puis R consécutifs', () => {
    expect(detectTriggers(['KH', 'QD'], [], ALL_ON)).toContain('mariage');
    expect(detectTriggers(['QH', 'KD'], [], ALL_ON)).toContain('mariage');
    expect(detectTriggers(['KH', 'AD'], [], ALL_ON)).not.toContain('mariage');
  });
  it('mariage ≠ paire (R et D rangs distincts)', () => {
    expect(detectTriggers(['KH', 'QD'], [], NONE)).not.toContain('mariage');
  });
  it('topBottom : dessus = dessous (≥2 cartes)', () => {
    expect(detectTriggers(['7S', 'KH', '7D'], [], ALL_ON)).toContain('topBottom');
  });
  it('topBottom : 1 seule carte → jamais', () => {
    expect(detectTriggers(['7S'], [], ALL_ON)).not.toContain('topBottom');
  });
  it('quatreMemes : 4 cartes même rang d\'affilée', () => {
    expect(detectTriggers(['7S', '7H', '7D', '7C'], [], ALL_ON)).toContain('quatreMemes');
  });
  it('quatreMemes implique paire aussi (les 2 premières)', () => {
    const t = detectTriggers(['7S', '7H', '7D', '7C'], [], ALL_ON);
    expect(t).toContain('quatreMemes');
    expect(t).toContain('paire');
  });
  it('cartes burned ignorées par tous les déclencheurs', () => {
    // Un burn ne crée jamais de déclencheur (pile vide → rien).
    expect(detectTriggers([], ['7S', '7H'], ALL_ON)).toEqual([]);
    // Un burn n'annule pas un déclencheur présent dans le pile.
    expect(detectTriggers(['7S', '7H'], ['8D'], ALL_ON)).toContain('paire');
  });
  it('tas trop court : pas de déclencheur sur 0 ou 1 carte', () => {
    expect(detectTriggers([], [], ALL_ON)).toEqual([]);
    expect(detectTriggers(['7S'], [], ALL_ON)).toEqual([]);
  });
  it('plusieurs déclencheurs possibles simultanément', () => {
    // 7-7-7 : paire + sandwich + quatreMemes ? Non, 3 cartes → paire + sandwich(topBottom aussi)
    const t = detectTriggers(['7S', '7H', '7D'], [], ALL_ON);
    expect(t).toContain('paire');
    expect(t).toContain('sandwich');
    expect(t).toContain('topBottom');
  });
});

describe('annonce et options sans effet', () => {
  it('annonce Quatre mêmes plutôt que la paire qu’il contient', () => {
    const triggers = detectTriggers(['8S', '8H', '8D', '8C'], [], ALL_ON);
    expect(triggers).toContain('paire');
    expect(primaryTrigger(triggers)).toBe('quatreMemes');
  });

  it('annonce la paire quand elle est seule', () => {
    expect(primaryTrigger(['paire'])).toBe('paire');
    expect(primaryTrigger([])).toBeNull();
  });

  it('dit que le Mariage est inerte quand les figures paient sans claque en défi', () => {
    expect(inertOptions({ ...ALL_ON, figuresPaient: true, claqueEnDefi: false })).toContain('mariage');
    expect(inertOptions({ ...ALL_ON, figuresPaient: true, claqueEnDefi: true })).not.toContain('mariage');
    expect(inertOptions({ ...ALL_ON, figuresPaient: false })).not.toContain('mariage');
  });

  it('dit que Quatre mêmes n’ouvre aucune fenêtre de plus que la paire', () => {
    expect(inertOptions({ ...ALL_ON, quatreMemes: true })).toContain('quatreMemes');
    expect(inertOptions({ ...ALL_ON, quatreMemes: false, mariage: false })).toEqual([]);
  });
});
