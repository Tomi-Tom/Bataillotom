import { describe, it, expect } from 'vitest';
import { legalMoves, mortSubiteDans, MORT_SUBITE_POSES, MORT_SUBITE_PREAVIS } from './rules.js';
import type { GameState, RoomOptions } from './types.js';

const OPTS: RoomOptions = {
  figuresPaient: true, sandwich: true, suite: true, mariage: true,
  topBottom: true, quatreMemes: true, slapIn: true, deuxJeux: false, claqueEnDefi: false, suivantApresFenetre: false,
};

function makeState(partial: Partial<GameState> & Pick<GameState, 'playerCount' | 'turn' | 'phase' | 'hands' | 'pile' | 'eliminated'>): GameState {
  return {
    options: OPTS,
    direction: 1 as const,
    burned: [],
    challenger: null,
    defiSeat: null,
    defiTriesLeft: 0,
    defiRank: null,
    slapWinner: null,
    retard: [],
    winner: null,
    seed: 'test',
    actionCount: 0,
    ...partial,
  };
}

describe('legalMoves', () => {
  it('pose inclus seulement pour le joueur courant en phase pose', () => {
    const s = makeState({
      playerCount: 2, turn: 0, phase: 'pose',
      hands: [['7S', '8H'], ['9D']], pile: [], eliminated: [false, false],
    });
    expect(legalMoves(s, 0)).toContainEqual({ kind: 'pose' });
    expect(legalMoves(s, 1)).not.toContainEqual({ kind: 'pose' });
  });

  it('pose exclu si main vide', () => {
    const s = makeState({
      playerCount: 2, turn: 0, phase: 'pose',
      hands: [[], ['9D']], pile: [], eliminated: [true, false],
    });
    expect(legalMoves(s, 0)).not.toContainEqual({ kind: 'pose' });
  });

  it('slap inclus pour tous en phase tap-window', () => {
    const s = makeState({
      playerCount: 2, turn: 0, phase: 'tap-window',
      hands: [['7S'], ['9D']], pile: ['7H', '7S'], eliminated: [false, false],
    });
    expect(legalMoves(s, 0)).toContainEqual({ kind: 'slap' });
    expect(legalMoves(s, 1)).toContainEqual({ kind: 'slap' });
  });

  it('slap jamais inclus en phase defi', () => {
    const s = makeState({
      playerCount: 2, turn: 0, phase: 'defi', challenger: 0, defiSeat: 1, defiTriesLeft: 4, defiRank: 'A',
      hands: [['7S'], ['9D', 'KH']], pile: ['AS'], eliminated: [false, false],
    });
    expect(legalMoves(s, 0)).not.toContainEqual({ kind: 'slap' });
    expect(legalMoves(s, 1)).not.toContainEqual({ kind: 'slap' });
    // le defiSeat peut poser
    expect(legalMoves(s, 1)).toContainEqual({ kind: 'pose' });
  });

  // 3 joueurs, 1 éliminé (seat 0), 2 actifs → activeCount = 2 (exigé par legalMoves)
  it('stand-in inclus pour un éliminé si slapIn actif', () => {
    const s = makeState({
      playerCount: 3, turn: 1, phase: 'tap-window',
      hands: [[], ['7S'], ['8H']], pile: ['7H', '7D'], eliminated: [true, false, false],
    });
    expect(legalMoves(s, 0)).toContainEqual({ kind: 'stand-in' });
  });

  it('stand-in exclu si slapIn désactivé (mais activeCount ≥ 2)', () => {
    const s = makeState({
      playerCount: 3, turn: 1, phase: 'tap-window',
      hands: [[], ['7S'], ['8H']], pile: ['7H', '7D'], eliminated: [true, false, false],
      options: { ...OPTS, slapIn: false },
    });
    expect(legalMoves(s, 0)).not.toContainEqual({ kind: 'stand-in' });
  });

});

describe('R24 bis — préavis de mort subite', () => {
  it('se tait tant que la fin est loin', () => {
    expect(mortSubiteDans({ poses: 0 })).toBeNull();
    expect(mortSubiteDans({})).toBeNull();
    expect(mortSubiteDans({ poses: MORT_SUBITE_POSES - MORT_SUBITE_PREAVIS - 1 })).toBeNull();
  });
  it('compte les cartes restantes dans le préavis', () => {
    expect(mortSubiteDans({ poses: MORT_SUBITE_POSES - MORT_SUBITE_PREAVIS })).toBe(MORT_SUBITE_PREAVIS);
    expect(mortSubiteDans({ poses: MORT_SUBITE_POSES - 1 })).toBe(1);
    expect(mortSubiteDans({ poses: MORT_SUBITE_POSES })).toBeNull();
  });
});
