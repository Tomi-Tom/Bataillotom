// @vitest-environment jsdom
/**
 * Le tas, monté — et les gestes signature qui s'y jouent.
 *
 * Ce fichier sert les tâches 5.7 à 5.11 du plan de refonte : chaque geste y
 * ajoute une attente, sur la même fixture. Les gestes se vérifient par ce
 * qu'ils inscrivent dans le DOM (une variable CSS, une classe, un élément),
 * jamais par une capture : jsdom ne calcule pas de mise en page, mais il dit
 * très bien si deux cartes ont reçu deux inclinaisons différentes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { DEFAULT_OPTIONS, type GameView } from '@bataillotom/engine';

import { EMPTY_STAGE, type Stage } from '../lib/queue.js';
import { Table } from '../screens/Table.js';
import { PileStage } from './PileStage.js';

afterEach(() => cleanup());

function fixtureView(patch: Partial<GameView> = {}): GameView {
  return {
    options: DEFAULT_OPTIONS,
    playerCount: 2,
    turn: 1,
    direction: 1,
    myHand: ['7S', '8H', '9D'],
    handCounts: [3, 3],
    pile: ['7H', '7D', '8C'],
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
    ...patch,
  };
}

function fixtureStage(patch: Partial<Stage> = {}): Stage {
  return {
    ...EMPTY_STAGE,
    pile: ['7H', '7D', '8C'],
    handCounts: [3, 3],
    ...patch,
  };
}

function monter(stage: Stage = fixtureStage(), view: GameView = fixtureView()) {
  return render(
    <PileStage
      view={view}
      stage={stage}
      seat={0}
      tapDeadline={null}
      tapDurationMs={null}
      clockOffset={null}
      pressKey={0}
      seatPoint={() => ({ x: 0, y: -120 })}
      onTap={() => undefined}
      pileRef={() => undefined}
    />,
  );
}

describe('PileStage — les gestes du tas', () => {
  it('donne à chaque carte du tas une rotation résiduelle propre (geste 1)', () => {
    const { container } = monter();

    const rotations = [...container.querySelectorAll('.pile__slot')].map((el) =>
      (el as HTMLElement).style.getPropertyValue('--tilt'),
    );
    expect(rotations.length).toBeGreaterThan(1);
    expect(new Set(rotations).size).toBeGreaterThan(1);
  });

  it('garde la même inclinaison pour la même carte d’un rendu à l’autre', () => {
    const premier = monter();
    const avant = [...premier.container.querySelectorAll('.pile__slot')].map((el) =>
      (el as HTMLElement).style.getPropertyValue('--tilt'),
    );
    cleanup();
    const second = monter();
    const apres = [...second.container.querySelectorAll('.pile__slot')].map((el) =>
      (el as HTMLElement).style.getPropertyValue('--tilt'),
    );
    expect(apres).toEqual(avant);
  });

  it('éparpille les dos du tas en éventail plutôt qu’en ligne (geste 4)', () => {
    const { container } = monter(
      fixtureStage({ capture: { winner: 0, count: 6, cards: [], key: 1 } }),
    );

    const angles = [...container.querySelectorAll('.capture__card')].map((el) =>
      (el as HTMLElement).style.getPropertyValue('--fan-angle'),
    );
    expect(angles.length).toBeGreaterThan(1);
    expect(new Set(angles).size).toBeGreaterThan(1);
  });

  it('empile les brûlées en biais, pas en barre alignée (geste 5)', () => {
    const { container } = monter(fixtureStage({ burnedCount: 4 }));

    const rotations = [...container.querySelectorAll('.burned__card')].map((el) =>
      (el as HTMLElement).style.getPropertyValue('--corner-tilt'),
    );
    expect(rotations.length).toBeGreaterThan(1);
    expect(rotations.every((r) => r !== '')).toBe(true);
  });

  it('annonce le défi au-dessus du tas, sans voiler les cartes (audit table, § 1.6)', () => {
    const { container } = monter(
      fixtureStage({ defi: { rank: 'K', seat: 1, challenger: 0, triesLeft: 2 } }),
      fixtureView({ phase: 'defi', defiSeat: 1, defiTriesLeft: 2, defiRank: 'K' }),
    );

    // Le cartouche vit hors du tas, dans sa propre ligne.
    expect(container.querySelector('.stage__mark .defi')).not.toBeNull();
    expect(container.querySelector('.pile .defi')).toBeNull();
    expect(container.querySelector('.defi__label')?.textContent).toContain('Roi');
    expect(container.querySelectorAll('.defi__pip').length).toBe(3);
    expect(container.querySelector('.pile--veiled')).toBeNull();
  });

  it('allume le néon du bar quand une fenêtre de tap est ouverte (geste 2)', () => {
    const { container } = render(<Table view={fixtureView()} seat={0} />);
    expect(container.querySelector('.zinc--neon')).not.toBeNull();
  });

  it('éteint le néon dès que la fenêtre est refermée (geste 2)', () => {
    const { container } = render(<Table view={fixtureView({ phase: 'pose' })} seat={0} />);
    expect(container.querySelector('.zinc--neon')).toBeNull();
  });
});
