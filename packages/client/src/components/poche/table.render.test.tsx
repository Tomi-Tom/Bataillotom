// @vitest-environment jsdom
/**
 * La table au téléphone, montée : qui pose, qui tape, et combien de fois.
 *
 * Le premier test garde un défaut mesuré au doigt : toucher le tas envoyait
 * deux claques, une du tas et une du feutre autour. La seconde, arrivée après
 * la première, pouvait passer pour un faux tap.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { DEFAULT_OPTIONS, type GameView } from '@bataillotom/engine';

const actions = vi.hoisted(() => ({
  slap: vi.fn(),
  pose: vi.fn(),
  leaveTable: vi.fn(),
  rematch: vi.fn(),
}));
vi.mock('../../lib/actions.js', () => actions);

import { truthStage } from '../../lib/queue.js';
import { useStore } from '../../lib/store.js';
import { Table } from '../../screens/Table.js';

/** jsdom ne connaît pas les doigts : un évènement de souris qui porte son numéro. */
class Doigt extends MouseEvent {
  readonly pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}
window.PointerEvent = Doigt as unknown as typeof PointerEvent;

let doigt = true;

beforeEach(() => {
  doigt = true;
  vi.clearAllMocks();
  window.matchMedia = ((query: string) => ({
    matches: doigt && query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => cleanup());

function vue(patch: Partial<GameView> = {}): GameView {
  return {
    options: DEFAULT_OPTIONS,
    playerCount: 2,
    turn: 0,
    direction: 1,
    myHand: ['7S', '8H', '9D'],
    handCounts: [3, 3],
    pile: ['7H', 'KD'],
    burnedCount: 0,
    phase: 'pose',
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

function monter(patch: Partial<GameView> = {}) {
  const view = vue(patch);
  useStore.setState({ view, seat: 0, stage: truthStage(view), seats: [] });
  return render(<Table view={view} seat={0} />).container;
}

const toucher = (node: Element) => {
  fireEvent.pointerDown(node, { pointerId: 1, clientX: 100, clientY: 500 });
  fireEvent.pointerUp(node, { pointerId: 1, clientX: 100, clientY: 500 });
};

describe('La table au téléphone', () => {
  it('un doigt sur le tas, une seule claque', () => {
    const c = monter();
    toucher(c.querySelector('.pile')!);
    expect(actions.slap).toHaveBeenCalledTimes(1);
    expect(actions.pose).not.toHaveBeenCalled();
  });

  it('tout l’écran tape, les sièges compris', () => {
    const c = monter();
    toucher(c.querySelector('.seats')!);
    toucher(c.querySelector('.table__center')!);
    toucher(c.querySelector('.table')!);
    expect(actions.slap).toHaveBeenCalledTimes(3);
  });

  it('mon paquet pose, il ne tape jamais — même hors de mon tour', () => {
    toucher(monter().querySelector('.paquet__prise')!);
    expect(actions.pose).toHaveBeenCalledTimes(1);
    cleanup();
    toucher(monter({ turn: 1 }).querySelector('.paquet__prise')!);
    expect(actions.pose).toHaveBeenCalledTimes(1);
    expect(actions.slap).not.toHaveBeenCalled();
  });

  it('la carte part en route, sans attendre que le doigt se lève', () => {
    const prise = monter().querySelector('.paquet__prise')!;
    fireEvent.pointerDown(prise, { pointerId: 1, clientX: 100, clientY: 500 });
    fireEvent.pointerMove(prise, { pointerId: 1, clientX: 102, clientY: 460 });
    expect(actions.pose).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(prise, { pointerId: 1, clientX: 102, clientY: 420 });
    expect(actions.pose).toHaveBeenCalledTimes(1);
  });

  it('se pose aussi au clavier et au lecteur d’écran', () => {
    monter();
    fireEvent.click(screen.getByRole('button', { name: /Poser la carte du dessus/ }), { detail: 0 });
    expect(actions.pose).toHaveBeenCalledTimes(1);
  });
});

describe('La table à l’ordinateur', () => {
  it('garde sa bande basse, et le tas n’y envoie qu’une claque', () => {
    doigt = false;
    const c = monter();
    expect(c.querySelector('.mine')).not.toBeNull();
    expect(c.querySelector('.paquet')).toBeNull();
    toucher(c.querySelector('.pile')!);
    expect(actions.slap).toHaveBeenCalledTimes(1);
  });
});
