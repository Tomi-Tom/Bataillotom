import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_OPTIONS, type Card, type GameEvent } from '@bataillotom/engine';

vi.mock('./bruitages.js', async (original) => {
  const vrai = await original<typeof import('./bruitages.js')>();
  return {
    panDe: vrai.panDe,
    pose: vi.fn(),
    figure: vi.fn(),
    paie: vi.fn(),
    geste: vi.fn(),
    claque: vi.fn(),
    fausseClaque: vi.fn(),
    ramasse: vi.fn(),
    elimine: vi.fn(),
    victoire: vi.fn(),
    ambiance: vi.fn(),
  };
});

import * as sons from './bruitages.js';
import { GROSSE_PILE, oublierVerdicts, sonDeMonVerdict, sonsDuBattement, type TableSonore } from './declencheurs.js';

const pile = (n: number): Card[] => Array.from({ length: n }, () => '7S' as Card);

function table(partiel: Partial<TableSonore> = {}): TableSonore {
  return {
    mySeat: 0,
    playerCount: 4,
    options: DEFAULT_OPTIONS,
    avant: { pile: [], defi: null },
    reduit: false,
    maintenant: 1000,
    ...partiel,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  oublierVerdicts();
});

describe('les sons du récit', () => {
  it('un battement de clôture ne sonne pas', () => {
    sonsDuBattement(null, table());
    for (const f of Object.values(sons)) if (vi.isMockFunction(f)) expect(f).not.toHaveBeenCalled();
  });

  it('chaque pose sonne, adversaires compris, au contact de la carte et depuis son siège', () => {
    sonsDuBattement({ type: 'card-placed', seat: 1, card: '8H' }, table());
    expect(sons.pose).toHaveBeenLastCalledWith(-0.45, 0.13);
    sonsDuBattement({ type: 'card-placed', seat: 2, card: '9H' }, table());
    expect(sons.pose).toHaveBeenLastCalledWith(0, 0.13);
    sonsDuBattement({ type: 'card-placed', seat: 3, card: '9D' }, table());
    expect(sons.pose).toHaveBeenLastCalledWith(0.45, 0.13);
    // Ma propre carte vole plus vite : c'est mon geste.
    sonsDuBattement({ type: 'card-placed', seat: 0, card: '10D' }, table());
    expect(sons.pose).toHaveBeenLastCalledWith(0, 0.07);
    expect(sons.pose).toHaveBeenCalledTimes(4);
  });

  it('sans animation, la pose sonne tout de suite', () => {
    sonsDuBattement({ type: 'card-placed', seat: 2, card: '8H' }, table({ reduit: true }));
    expect(sons.pose).toHaveBeenLastCalledWith(0, 0);
  });

  it('une figure s’abat quand les figures paient, et se pose sinon', () => {
    sonsDuBattement({ type: 'card-placed', seat: 2, card: 'KH' }, table());
    expect(sons.figure).toHaveBeenCalledWith(0, 0.13);
    sonsDuBattement(
      { type: 'card-placed', seat: 2, card: 'KH' },
      table({ options: { ...DEFAULT_OPTIONS, figuresPaient: false } }),
    );
    expect(sons.pose).toHaveBeenCalledTimes(1);
  });

  it('pendant un défi, les cartes se paient', () => {
    const defi = { rank: 'K' as const, seat: 3, challenger: 2, triesLeft: 3 };
    sonsDuBattement({ type: 'card-placed', seat: 3, card: '8C' }, table({ avant: { pile: pile(2), defi } }));
    expect(sons.paie).toHaveBeenCalledWith(0.45, 0.13);
    expect(sons.pose).not.toHaveBeenCalled();
  });

  it('la claque d’un adversaire sonne au verdict, plus lourde sur une grosse pile', () => {
    const ev: GameEvent = { type: 'slap-resolved', winner: 1, retard: [] };
    sonsDuBattement(ev, table({ avant: { pile: pile(GROSSE_PILE - 1), defi: null } }));
    expect(sons.claque).toHaveBeenLastCalledWith(-0.45, false);
    sonsDuBattement(ev, table({ avant: { pile: pile(GROSSE_PILE), defi: null } }));
    expect(sons.claque).toHaveBeenLastCalledWith(-0.45, true);
  });

  it('ma claque gagnante ne sonne qu’une fois, à l’accusé ou au battement', () => {
    sonDeMonVerdict('gagne', 0, 12, 1000);
    expect(sons.claque).toHaveBeenCalledWith(0, true);
    sonsDuBattement({ type: 'slap-resolved', winner: 0, retard: [] }, table({ maintenant: 1300 }));
    expect(sons.claque).toHaveBeenCalledTimes(1);
    // Dans l'autre ordre : le battement d'abord, l'accusé se tait.
    sonsDuBattement({ type: 'slap-resolved', winner: 0, retard: [] }, table({ maintenant: 9000 }));
    sonDeMonVerdict('gagne', 0, 3, 9100);
    expect(sons.claque).toHaveBeenCalledTimes(2);
  });

  it('une brûlée sonne pour chacun, la mienne une seule fois', () => {
    sonsDuBattement({ type: 'false-slap', seat: 2 }, table());
    expect(sons.fausseClaque).toHaveBeenLastCalledWith(0);
    sonDeMonVerdict('brule', 0, 0, 2000);
    sonsDuBattement({ type: 'false-slap', seat: 0 }, table({ maintenant: 2100 }));
    expect(sons.fausseClaque).toHaveBeenCalledTimes(2);
  });

  it('le ramassage dit la taille du tas', () => {
    sonsDuBattement({ type: 'pile-won', winner: 3, count: 4 }, table());
    expect(sons.ramasse).toHaveBeenLastCalledWith(0.45, false);
    sonsDuBattement({ type: 'pile-won', winner: 0, count: 18 }, table());
    expect(sons.ramasse).toHaveBeenLastCalledWith(0, true);
  });

  it('élimination et victoire', () => {
    sonsDuBattement({ type: 'player-eliminated', seat: 1 }, table());
    expect(sons.elimine).toHaveBeenCalledWith(-0.45);
    sonsDuBattement({ type: 'game-over', winner: 0 }, table());
    expect(sons.victoire).toHaveBeenLastCalledWith(true);
    sonsDuBattement({ type: 'game-over', winner: 2 }, table());
    expect(sons.victoire).toHaveBeenLastCalledWith(false);
  });

  it('les tours qui passent et le défi lui-même ne font pas de bruit', () => {
    sonsDuBattement({ type: 'turn-passed', seat: 1 }, table());
    sonsDuBattement({ type: 'defi-failed', winner: 1 }, table());
    sonsDuBattement({ type: 'defi-started', challenger: 1, defiSeat: 2, rank: 'K', tries: 3 }, table());
    for (const f of Object.values(sons)) if (vi.isMockFunction(f)) expect(f).not.toHaveBeenCalled();
  });
});

describe('le panoramique', () => {
  it('suit la disposition des sièges, à 8', () => {
    // Moi au siège 0 : 1–2 à gauche, 3–5 en haut, 6–7 à droite.
    expect(sons.panDe(1, 0, 8)).toBe(-0.45);
    expect(sons.panDe(3, 0, 8)).toBe(-0.25);
    expect(sons.panDe(4, 0, 8)).toBe(0);
    expect(sons.panDe(5, 0, 8)).toBe(0.25);
    expect(sons.panDe(7, 0, 8)).toBe(0.45);
    expect(sons.panDe(0, 0, 8)).toBe(0);
    expect(sons.panDe(3, null, 8)).toBe(0);
  });
});
