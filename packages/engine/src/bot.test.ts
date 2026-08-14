import { describe, it, expect } from 'vitest';
import { chooseAction } from './bot.js';
import type { GameView } from './views.js';
import { DEFAULT_OPTIONS } from './game.js';

function view(overrides: Partial<GameView> = {}): GameView {
  return {
    options: { ...DEFAULT_OPTIONS }, playerCount: 2, turn: 0, direction: 1,
    myHand: ['7S'], handCounts: [1, 1], pile: [], burnedCount: 0,
    phase: 'pose', challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null,
    slapWinner: null, retard: [0, 0], eliminated: [false, false], winner: null, actionCount: 0,
    ...overrides,
  };
}

describe('chooseAction — bot', () => {
  it('pose si c\'est son tour en phase pose', () => {
    const a = chooseAction(view({ turn: 0, phase: 'pose', myHand: ['7S'] }), 0);
    expect(a).toEqual({ type: 'pose' });
  });
  it('pose si c\'est son tour en phase defi', () => {
    const a = chooseAction(view({ turn: 1, phase: 'defi', myHand: ['7S'], challenger: 0, defiSeat: 1, defiRank: 'A', defiTriesLeft: 4 }), 1);
    expect(a).toEqual({ type: 'pose' });
  });
  it('retourne null si pas son tour', () => {
    const a = chooseAction(view({ turn: 1, phase: 'pose' }), 0);
    expect(a).toBeNull();
  });
  it('retourne null si main vide mais tour', () => {
    const a = chooseAction(view({ turn: 0, phase: 'pose', myHand: [] }), 0);
    expect(a).toBeNull();
  });
  it('slap si fenêtre de tap ouverte avec une paire visible', () => {
    const a = chooseAction(view({ turn: 0, phase: 'tap-window', pile: ['7S', '7H'], myHand: ['8D'] }), 0);
    expect(a?.type).toBe('slap');
  });
  it('ne slap pas si pas de déclencheur visible', () => {
    const a = chooseAction(view({ turn: 0, phase: 'tap-window', pile: ['7S', '8H'], myHand: ['8D'] }), 0);
    // Le bot est prudent : il ne tape que sur les déclencheurs évidents (paire sur le dessus).
    // Ici 7S/8H n'est pas une paire → pas de tap.
    expect(a).toBeNull();
  });
  it('retourne null en phase over', () => {
    const a = chooseAction(view({ phase: 'over', winner: 1 }), 0);
    expect(a).toBeNull();
  });
  it('retourne null si le siège est éliminé', () => {
    const a = chooseAction(view({ turn: 0, phase: 'pose', myHand: ['7S'], eliminated: [true, false] }), 0);
    expect(a).toBeNull();
  });
  it('ne slap pas en tap-window avec une seule carte sur le tas', () => {
    const a = chooseAction(view({ turn: 0, phase: 'tap-window', pile: ['7S'], myHand: ['8D'] }), 0);
    expect(a).toBeNull();
  });
});
