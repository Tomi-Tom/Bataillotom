import { describe, it, expect } from 'vitest';
import { applyAction, DEFAULT_OPTIONS } from './game.js';
import { createSeededRng } from './rng.js';
import type { GameState, RoomOptions } from './types.js';

// Ces tests décrivent la mécanique du défi seule : sans claque pendant le défi.
const OPTS: RoomOptions = { ...DEFAULT_OPTIONS, claqueEnDefi: false };
const NO_FIG: RoomOptions = { ...DEFAULT_OPTIONS, figuresPaient: false, claqueEnDefi: false };

function defiState(opts: RoomOptions = OPTS): GameState {
  return {
    options: opts, playerCount: 2, turn: 0, direction: 1,
    hands: [['8H', 'AS'], ['9D', 'KS', '7S', '8S', '9S']], pile: [],
    burned: [], phase: 'pose', challenger: null, defiSeat: null,
    defiTriesLeft: 0, defiRank: null, slapWinner: null, retard: [0, 0],
    eliminated: [false, false], winner: null, seed: '', actionCount: 0,
  };
}

describe('Pénalité figure — défi complet', () => {
  it('une figure posée ouvre un défi (figuresPaient=true)', () => {
    const s = defiState(); // seat 0 pose AS (As) en premier
    const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.phase).toBe('defi');
    expect(step.state.challenger).toBe(0);
    expect(step.state.defiSeat).toBe(1);
    expect(step.state.defiTriesLeft).toBe(4); // As = 4 essais
    expect(step.state.defiRank).toBe('A');
    expect(step.events.some((e) => e.type === 'defi-started')).toBe(true);
  });

  it('échec du défi (essais épuisés) → le challenger ramasse le tas', () => {
    let s = defiState();
    s = applyAction(s, { type: 'pose' }, createSeededRng(1), 0).state; // AS posé → défi, defiSeat=1, 4 essais
    // seat 1 pose 4 non-figures → épuise les essais → challenger (0) ramasse.
    const s2 = { ...s, hands: [['8H'], ['7S', '8S', '9S', '10S', '7D']] } as GameState;
    let st = applyAction(s2, { type: 'pose' }, createSeededRng(1), 1).state; // 7S, essais 3
    st = applyAction(st, { type: 'pose' }, createSeededRng(1), 1).state;    // 8S, essais 2
    st = applyAction(st, { type: 'pose' }, createSeededRng(1), 1).state;    // 9S, essais 1
    st = applyAction(st, { type: 'pose' }, createSeededRng(1), 1).state;    // 10S, essais 0 → échec
    expect(st.phase).toBe('pose');
    expect(st.pile).toEqual([]);
    expect(st.hands[0]!.length).toBeGreaterThan(1); // challenger a ramassé le tas
    expect(st.slapWinner).toBe(0);
  });

  it('relay : une figure posée pendant un défi relance un nouveau défi', () => {
    let s = defiState();
    s = applyAction(s, { type: 'pose' }, createSeededRng(1), 0).state; // AS → défi sur seat 1
    // seat 1 pose une figure (K) → relay : seat 1 devient challenger, seat 0 doit répondre.
    const s2 = { ...s, hands: [['8H'], ['7S', 'KS']] } as GameState;
    const step = applyAction(s2, { type: 'pose' }, createSeededRng(1), 1);
    expect(step.state.phase).toBe('defi');
    expect(step.state.challenger).toBe(1);      // le relay fait de seat 1 le nouveau challenger
    expect(step.state.defiSeat).toBe(0);        // seat 0 doit répondre
    expect(step.state.defiTriesLeft).toBe(3);   // K = 3 essais
    expect(step.state.defiRank).toBe('K');
    expect(step.events.some((e) => e.type === 'defi-relayed')).toBe(true);
  });

  it('figuresPaient=false → aucune figure n\'ouvre de défi', () => {
    const s = defiState(NO_FIG);
    const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0); // pose AS
    expect(step.state.phase).toBe('pose'); // pas de défi
    expect(step.state.challenger).toBe(null);
    expect(step.state.defiRank).toBe(null);
  });

  it('timeout-defi → le challenger ramasse le tas', () => {
    let s = defiState();
    s = applyAction(s, { type: 'pose' }, createSeededRng(1), 0).state; // AS → défi
    const step = applyAction(s, { type: 'timeout-defi' }, createSeededRng(1));
    expect(step.state.phase).toBe('pose');
    expect(step.state.pile).toEqual([]);
    expect(step.state.slapWinner).toBe(0); // challenger
    expect(step.events.some((e) => e.type === 'defi-failed')).toBe(true);
  });
});
