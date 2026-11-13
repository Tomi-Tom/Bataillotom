// @vitest-environment jsdom
/**
 * Premier test de rendu du client (partie 2 du plan de refonte).
 *
 * Il monte MyBand sur une vue de fixture, en phase `tap-window`, hors tour :
 * exactement l'état de `F01-fenetre-de-tap.png` dans l'audit, celui où la
 * bande basse disait « ATTENDEZ » (P1-1, corrigé tâche 1.1). Ce test ne
 * cherche plus à prouver le bug — il le garde corrigé.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { DEFAULT_OPTIONS, type GameView } from '@bataillotom/engine';

import { MyBand } from './MyBand.js';

afterEach(() => cleanup());

function fixtureView(patch: Partial<GameView> = {}): GameView {
  return {
    options: DEFAULT_OPTIONS,
    playerCount: 2,
    turn: 1,
    direction: 1,
    myHand: ['7S', '8H', '9D'],
    handCounts: [3, 3],
    pile: ['7H', '7D'],
    burnedCount: 0,
    phase: 'tap-window',
    challenger: null,
    defiSeat: null,
    defiTriesLeft: 0,
    defiRank: null,
    slapWinner: null,
    retard: [],
    eliminated: [false, false],
    winner: null,
    actionCount: 4,
    poses: 4,
    ...patch,
  };
}

describe('MyBand — monté sur une fixture de fenêtre de tap', () => {
  it('dit Tapez !, jamais ATTENDEZ, pendant une fenêtre ouverte hors tour', () => {
    render(
      <MyBand
        view={fixtureView()}
        seat={0}
        name="Tom"
        totalCards={6}
        rttMs={12}
        burnKey={0}
        onPose={() => undefined}
        register={() => undefined}
      />,
    );
    expect(screen.getByText('Tapez !')).toBeTruthy();
    expect(screen.queryByText('attendez')).toBeNull();
  });
});
