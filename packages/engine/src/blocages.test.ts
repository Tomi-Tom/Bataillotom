/**
 * Les trois blocages relevés par l'audit des règles (12 nov.), transcrits tels
 * quels : chacun figeait la table ou rendait la partie infinie.
 */
import { describe, it, expect } from 'vitest';
import { applyAction, DEFAULT_OPTIONS } from './game.js';
import { createSeededRng } from './rng.js';
import type { GameState } from './types.js';
import type { Card } from './deck.js';

const rng = createSeededRng(1);

function table(hands: Card[][], over: Partial<GameState> = {}): GameState {
  const n = hands.length;
  return {
    options: { ...DEFAULT_OPTIONS, claqueEnDefi: false },
    playerCount: n,
    turn: 0,
    direction: 1,
    hands,
    pile: [],
    burned: [],
    phase: 'pose',
    challenger: null,
    defiSeat: null,
    defiTriesLeft: 0,
    defiRank: null,
    slapWinner: null,
    retard: new Array(n).fill(0),
    eliminated: new Array(n).fill(false),
    winner: null,
    seed: '',
    actionCount: 0,
    ...over,
  };
}

describe('A — fenêtre expirée après la dernière carte', () => {
  it('à deux : la partie se termine, le joueur qui a encore des cartes gagne', () => {
    // Le siège 0 pose son dernier 9 sur 9-7 : sandwich. Personne ne tape.
    let st = table([['9S'], ['8C', '10C']], { pile: ['9H', '7D'] });
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    expect(st.phase).toBe('tap-window');
    const step = applyAction(st, { type: 'tap-window-expired' }, rng);
    expect(step.state.phase).toBe('over');
    expect(step.state.winner).toBe(1);
    expect(step.events.map((e) => e.type)).toContain('game-over');
  });

  it('à trois : le tour passe au joueur suivant qui a des cartes, le poseur est éliminé', () => {
    let st = table([['9S'], ['8C', '10C'], ['JD', '8D']], { pile: ['9H', '7D'] });
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    const step = applyAction(st, { type: 'tap-window-expired' }, rng);
    expect(step.state.eliminated).toEqual([true, false, false]);
    expect(step.state.turn).toBe(1);
    expect(['pose', 'tap-window', 'defi']).toContain(step.state.phase);
  });

  it('refuse l’expiration hors fenêtre (erreur de programmation, pas de silence)', () => {
    const st = table([['9S'], ['8C']]);
    expect(() => applyAction(st, { type: 'tap-window-expired' }, rng)).toThrow();
  });

  it('une pose d’office sur une main vide ne lève plus : le tour passe', () => {
    const st = table([[], ['8C', '10C'], ['JD']], { turn: 0 });
    const step = applyAction(st, { type: 'timeout-pose' }, rng);
    expect(step.state.turn).toBe(1);
    expect(step.state.eliminated[0]).toBe(true);
  });
});

describe('B — le répondant d’un défi n’a plus de carte', () => {
  it('le challenger ramasse dans le même pas', () => {
    // Siège 0 pose un Roi ; siège 1 n'a qu'un 7.
    let st = table([['8C', 'KS'], ['7C'], ['9D', '10D']]);
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    expect(st.phase).toBe('defi');
    expect(st.defiSeat).toBe(1);
    const step = applyAction(st, { type: 'pose' }, rng, 1);
    const types = step.events.map((e) => e.type);
    expect(types).toContain('defi-failed');
    expect(types).toContain('pile-won');
    expect(step.state.turn).toBe(0);
    expect(step.state.hands[0]).toHaveLength(3);
    expect(step.state.phase).toBe('pose');
  });

  it('le défi saute un siège à main vide non encore marqué', () => {
    // Le siège 1 a une main vide (pas encore marqué) : c'est le 2 qui répond.
    let st = table([['8C', 'KS'], [], ['9D', '10D', 'JD']]);
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    expect(st.defiSeat).toBe(2);
    expect(st.turn).toBe(2);
  });

  it('si plus personne ne peut répondre, le poseur de la figure ramasse aussitôt', () => {
    // À deux : 0 pose un Roi, 1 relaie avec sa dernière carte (Dame), 0 n'a plus rien.
    let st = table([['KS'], ['QH']]);
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    const step = applyAction(st, { type: 'pose' }, rng, 1);
    expect(step.state.phase).toBe('over');
    expect(step.state.winner).toBe(1);
  });
});

describe('C — un faux tap n’élimine jamais que son auteur', () => {
  it('le challenger en attente n’est pas éliminé par le faux tap d’un autre', () => {
    let st = table([['KS'], ['7C', '8C', '9C', '10C'], ['7D', '8D', '9D', '10D', 'JD']]);
    st = applyAction(st, { type: 'pose' }, rng, 0).state; // Roi : 3 essais
    st = applyAction(st, { type: 'slap' }, rng, 2).state; // faux tap du siège 2
    expect(st.eliminated).toEqual([false, false, false]);
    for (let i = 0; i < 3; i++) st = applyAction(st, { type: 'pose' }, rng, 1).state;
    expect(st.eliminated[0]).toBe(false);
    expect(st.turn).toBe(0);
    expect(st.hands[0]!.length).toBeGreaterThan(0);
  });

  it('un gagnant de tas n’est jamais laissé « éliminé »', () => {
    // Le challenger (0, sans carte) a été marqué éliminé par erreur (état hérité) ;
    // l'issue du défi doit lever la marque.
    let st = table([['KS'], ['7C', '8C', '9C', '10C'], ['7D', '8D']]);
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    st = { ...st, eliminated: [true, false, false] };
    for (let i = 0; i < 3; i++) st = applyAction(st, { type: 'pose' }, rng, 1).state;
    expect(st.eliminated[0]).toBe(false);
  });
});
