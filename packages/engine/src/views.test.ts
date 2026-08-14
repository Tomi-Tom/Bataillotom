import { describe, it, expect } from 'vitest';
import { viewFor } from './views.js';
import { DEFAULT_OPTIONS } from './game.js';
import type { GameState, GameView } from './views.js';
import type { RoomOptions } from './types.js';

const OPTS: RoomOptions = { ...DEFAULT_OPTIONS };

function baseState(overrides: Partial<GameState> = {}): GameState {
  return {
    options: OPTS, playerCount: 2, turn: 0, direction: 1,
    hands: [['7S', '8H'], ['9D', 'KS']], pile: ['7C'], burned: ['7D'],
    phase: 'pose', challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null,
    slapWinner: null, retard: [0, 0], eliminated: [false, false], winner: null, seed: 'secret', actionCount: 5,
    ...overrides,
  };
}

describe('viewFor — projection par siège sans fuite', () => {
  it('montre ses propres cartes au seat 0', () => {
    const v = viewFor(baseState(), 0);
    expect(v.myHand).toEqual(['7S', '8H']);
  });
  it('cache les cartes des autres (count seulement)', () => {
    const v = viewFor(baseState(), 0);
    expect(v.handCounts).toEqual([2, 2]);
    expect(v).not.toHaveProperty('hands');
  });
  it('montre le tas (publique)', () => {
    const v = viewFor(baseState(), 0);
    expect(v.pile).toEqual(['7C']);
  });
  it('cache le contenu de burned (count seulement)', () => {
    const v = viewFor(baseState(), 0);
    expect(v.burnedCount).toBe(1);
    expect(v).not.toHaveProperty('burned');
  });
  it('cache la seed', () => {
    const v = viewFor(baseState(), 0);
    expect(v).not.toHaveProperty('seed');
  });
  it('montre la phase, le turn, le retard (public)', () => {
    const v = viewFor(baseState({ retard: [12, 0] }), 0);
    expect(v.phase).toBe('pose');
    expect(v.turn).toBe(0);
    expect(v.retard).toEqual([12, 0]);
  });
  it('montre les infos défi quand en défi', () => {
    const s = baseState({ phase: 'defi', challenger: 0, defiSeat: 1, defiTriesLeft: 4, defiRank: 'A' });
    const v = viewFor(s, 1);
    expect(v.phase).toBe('defi');
    expect(v.challenger).toBe(0);
    expect(v.defiSeat).toBe(1);
    expect(v.defiTriesLeft).toBe(4);
    expect(v.defiRank).toBe('A');
  });
  it('montre les éliminations', () => {
    const v = viewFor(baseState({ eliminated: [true, false] }), 0);
    expect(v.eliminated).toEqual([true, false]);
  });
  it('montre le winner en fin de partie', () => {
    const v = viewFor(baseState({ phase: 'over', winner: 1 }), 0);
    expect(v.phase).toBe('over');
    expect(v.winner).toBe(1);
  });
  it('montre playerCount et options', () => {
    const v = viewFor(baseState(), 0);
    expect(v.playerCount).toBe(2);
    expect(v.options).toEqual(OPTS);
  });
  it('type GameView ne contient ni hands ni burned ni seed (propriétés absentes)', () => {
    // Garde de compilation : on s'assure que GameView n'expose pas ces champs.
    // On utilise une assertion de type pour vérifier statiquement l'absence.
    type Forbidden = 'hands' | 'burned' | 'seed';
    type GameViewKeys = keyof GameView;
    type HasForbidden = Forbidden extends GameViewKeys ? true : false;
    // Si HasForbidden est true, la ligne suivante ne compile pas.
    const _check: HasForbidden extends false ? true : never = true;
    expect(_check).toBe(true);
  });
  it('renvoie une main vide si le siège est hors bornes', () => {
    const v = viewFor(baseState(), 99);
    expect(v.myHand).toEqual([]);
  });
});
