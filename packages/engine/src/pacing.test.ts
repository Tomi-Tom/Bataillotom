import { describe, it, expect } from 'vitest';
import { applyAction, DEFAULT_OPTIONS } from './game.js';
import { createSeededRng } from './rng.js';
import { displayHold, narrate, pileWonMs, tapWindowMs, POSE_MS, PACE } from './pacing.js';
import type { GameState } from './types.js';

const rng = createSeededRng(9);

describe('tempo partagé', () => {
  it('le ramassage grandit avec la pile, plafonné', () => {
    expect(pileWonMs(2)).toBe(PACE.pileWonBase + 16);
    expect(pileWonMs(25)).toBe(460);
    expect(pileWonMs(64)).toBe(PACE.pileWonMax);
  });

  it('une paire se lit plus vite qu’une suite', () => {
    expect(tapWindowMs('paire')).toBe(1500);
    expect(tapWindowMs('suite')).toBe(1800);
    expect(tapWindowMs('sandwich')).toBe(1800);
  });

  it('un défi perdu se raconte : la dernière carte est montrée avant que le tas parte', () => {
    const st: GameState = {
      options: { ...DEFAULT_OPTIONS }, playerCount: 2, turn: 1, direction: 1,
      hands: [['8D'], ['9C', '7C']], pile: ['JS'], burned: [], phase: 'defi',
      challenger: 0, defiSeat: 1, defiTriesLeft: 1, defiRank: 'J', slapWinner: null,
      retard: [0, 0], eliminated: [false, false], winner: null, seed: '', actionCount: 0,
    };
    const step = applyAction(st, { type: 'pose' }, rng, 1);
    expect(step.state.pile).toEqual([]);
    const beats = narrate(st, step.events);
    expect(step.events.map((e) => e.type)).toEqual(['card-placed', 'defi-failed', 'pile-won']);
    // Pendant la pose et l'annonce de l'échec, le 7 est sur le tas.
    expect(beats[0]!.pile).toEqual(['JS', '7C']);
    expect(beats[1]!.pile).toEqual(['JS', '7C']);
    expect(beats[1]!.atMs).toBe(POSE_MS);
    expect(beats[2]!.pile).toEqual([]);
    expect(beats[2]!.handCounts).toEqual([3, 1]);
    expect(displayHold(step.events)).toBe(POSE_MS + PACE.defiFailedHold + pileWonMs(2));
  });
});

describe('éliminations en série', () => {
  it('se chevauchent au lieu de s’additionner', () => {
    const events = [
      { type: 'player-eliminated', seat: 1 },
      { type: 'player-eliminated', seat: 2 },
      { type: 'player-eliminated', seat: 3 },
    ] as const;
    expect(displayHold(events)).toBe(PACE.eliminated + 2 * PACE.eliminatedNext);
  });
});
