import { describe, expect, it } from 'vitest';

import { MORT_SUBITE_POSES, type Card } from '@bataillotom/engine';

import {
  alreadyResolved,
  armedIndices,
  cardName,
  cardsWord,
  gaugeRatio,
  isRedSuit,
  mineCallLabel,
  mortSubiteLabel,
  finParMortSubite,
  centerCall,
  opponentOrder,
  seatLayout,
  rankLabel,
  seatStatusLabel,
  tapVerdict,
  verdictFromAck,
  triggerIndices,
  triggerLabel,
  type TapSnapshot,
} from './table.js';

describe('lecture d’une carte', () => {
  /**
   * L'index de rang est la seule information qui compte : les enseignes ne
   * déclenchent jamais rien (R7–R12). Le dix doit se lire « 10 », pas se
   * compter en anneaux concentriques.
   */
  it('donne l’index français du rang', () => {
    expect(rankLabel('10H')).toBe('10');
    expect(rankLabel('JS')).toBe('V');
    expect(rankLabel('QD')).toBe('D');
    expect(rankLabel('KC')).toBe('R');
    expect(rankLabel('AS')).toBe('A');
  });

  it('rougit cœur et carreau, et eux seuls', () => {
    expect(isRedSuit('9H')).toBe(true);
    expect(isRedSuit('9D')).toBe(true);
    expect(isRedSuit('9S')).toBe(false);
    expect(isRedSuit('9C')).toBe(false);
  });

  it('se dit en français pour les lecteurs d’écran', () => {
    expect(cardName('10H')).toBe('Dix de Cœur');
    expect(cardName('AS')).toBe('As de Pique');
  });
});

describe('l’ordre des sièges', () => {
  it('part de moi et suit le tour', () => {
    expect(opponentOrder(4, 2)).toEqual([3, 0, 1]);
    expect(opponentOrder(2, 0)).toEqual([1]);
  });

  it('ne rend personne à une table d’un seul', () => {
    expect(opponentOrder(1, 0)).toEqual([]);
  });
});

describe('les jauges', () => {
  it('mesurent la part du paquet, bornée', () => {
    expect(gaugeRatio(8, 32)).toBe(0.25);
    expect(gaugeRatio(40, 32)).toBe(1);
    expect(gaugeRatio(3, 0)).toBe(0);
  });

  it('accorde le mot', () => {
    expect(cardsWord(1)).toBe('1 carte');
    expect(cardsWord(6)).toBe('6 cartes');
  });
});

describe('les cartes qu’un déclencheur éclaire', () => {
  /**
   * Le liseré n'allume que les cartes concernées : la paire en éclaire deux,
   * la suite trois. Éclairer tout le tas ne dirait pas *pourquoi* on peut
   * taper — et c'est exactement ce qu'on doit lire sans fixer.
   */
  it('éclaire deux cartes pour une paire', () => {
    expect(triggerIndices('paire', 5)).toEqual([3, 4]);
  });

  it('éclaire trois cartes pour un sandwich et pour une suite', () => {
    expect(triggerIndices('sandwich', 5)).toEqual([2, 3, 4]);
    expect(triggerIndices('suite', 5)).toEqual([2, 3, 4]);
  });

  it('éclaire quatre cartes pour un quatre-mêmes', () => {
    expect(triggerIndices('quatreMemes', 6)).toEqual([2, 3, 4, 5]);
  });

  // Le seul déclencheur non contigu : le dessus répond au dessous.
  it('éclaire le dessus et le dessous pour un dessus-dessous', () => {
    expect(triggerIndices('topBottom', 7)).toEqual([0, 6]);
  });

  it('ne sort jamais du tas', () => {
    expect(triggerIndices('quatreMemes', 2)).toEqual([0, 1]);
    expect(triggerIndices('paire', 0)).toEqual([]);
  });

  it('fusionne deux déclencheurs simultanés sans doublon', () => {
    expect(armedIndices(['paire', 'sandwich'], 5)).toEqual([2, 3, 4]);
  });

  it('nomme le premier déclencheur détecté', () => {
    expect(triggerLabel(['suite', 'paire'])).toBe('Suite');
    expect(triggerLabel([])).toBeNull();
  });
});

describe('le verdict d’un tap', () => {
  const armed = (extra: Partial<TapSnapshot> = {}): TapSnapshot => ({
    phase: 'tap-window',
    armed: true,
    resolved: false,
    reactionMs: 287,
    ...extra,
  });

  it('nomme la victoire et rend le temps de réaction mesuré', () => {
    const verdict = tapVerdict(armed(), { won: true, retard: 0 });
    expect(verdict.outcome).toBe('gagne');
    expect(verdict.reactionMs).toBe(287);
    expect(verdict.burns).toBe(false);
    expect(verdict.shakes).toBe(false);
  });

  /**
   * Se faire doubler ne coûte rien : pas de secousse, pas de carte brûlée. On
   * affiche son propre temps de réaction, mesuré localement — jamais le
   * `retard` du serveur, qui pour un second tappeur vaut son temps de réaction
   * et non son écart au gagnant.
   */
  it('distingue « doublé » de « gagné » sans rien facturer', () => {
    const verdict = tapVerdict(armed(), { won: false, retard: 340 });
    expect(verdict.outcome).toBe('double');
    expect(verdict.reactionMs).toBe(287);
    expect(verdict.reactionMs).not.toBe(340);
    expect(verdict.burns).toBe(false);
    expect(verdict.shakes).toBe(false);
  });

  /**
   * R20 ne punit pas un tap après résolution : on ne punit donc pas
   * visuellement, et on n'affiche surtout aucun chiffre. Le « +0 ms » de
   * l'écran précédent était un nombre sans signification.
   */
  it('rend « trop tard » fade et sans chiffre', () => {
    const verdict = tapVerdict({ phase: 'resolved', armed: false, resolved: true, reactionMs: 999 }, { won: false, retard: 0 });
    expect(verdict.outcome).toBe('trop-tard');
    expect(verdict.reactionMs).toBeNull();
    expect(verdict.shakes).toBe(false);
    expect(verdict.burns).toBe(false);
  });

  /**
   * Observé en jouant : un tap juste après un tas raflé annonçait « FAUX TAP —
   * une carte part aux brûlées » alors que le moteur, lui, passait par son cas
   * 2 et ne brûlait rien. Annoncer une sanction qui n'a pas lieu est aussi
   * trompeur que la taire.
   */
  it('ne crie pas au faux tap sur un tas qui vient d’être emporté', () => {
    const verdict = tapVerdict({ phase: 'pose', armed: false, resolved: true, reactionMs: null }, null);
    expect(verdict.outcome).toBe('trop-tard');
    expect(verdict.burns).toBe(false);
    expect(verdict.shakes).toBe(false);
  });

  it('appelle faux tap un tap hors de toute fenêtre (R21)', () => {
    const verdict = tapVerdict({ phase: 'pose', armed: false, resolved: false, reactionMs: null }, null);
    expect(verdict.outcome).toBe('faux-tap');
    expect(verdict.burns).toBe(true);
    expect(verdict.shakes).toBe(true);
    expect(verdict.reactionMs).toBeNull();
  });

  // R18 : pendant un défi les déclencheurs sont désactivés, et taper coûte
  // une carte. C'était le cas le plus mal rendu : « +2938 ms » dans le badge
  // rouge, pour une carte perdue dont le joueur ne savait rien.
  it('sait qu’un tap pendant un défi est interdit', () => {
    const verdict = tapVerdict({ phase: 'defi', armed: false, resolved: false, reactionMs: null }, null);
    expect(verdict.outcome).toBe('defi');
    expect(verdict.burns).toBe(true);
    expect(verdict.reactionMs).toBeNull();
  });

  it('laisse la victoire l’emporter, même dans un état inattendu', () => {
    const verdict = tapVerdict({ phase: 'pose', armed: false, resolved: false, reactionMs: null }, { won: true, retard: 0 });
    expect(verdict.outcome).toBe('gagne');
  });

  /** Chaque issue porte une forme : un verdict qui n'existe qu'en couleur est
   * un verdict que 8 % des hommes ne lisent pas. */
  it('donne à chaque issue une clé non chromatique distincte', () => {
    const cases: TapSnapshot[] = [
      { phase: 'tap-window', armed: true, resolved: false, reactionMs: 200 },
      { phase: 'tap-window', armed: true, resolved: false, reactionMs: 200 },
      { phase: 'resolved', armed: false, resolved: true, reactionMs: null },
      { phase: 'pose', armed: false, resolved: false, reactionMs: null },
      { phase: 'defi', armed: false, resolved: false, reactionMs: null },
    ];
    const shapes = [
      tapVerdict(cases[0]!, { won: true, retard: 0 }).shape,
      tapVerdict(cases[1]!, { won: false, retard: 0 }).shape,
      tapVerdict(cases[2]!, null).shape,
      tapVerdict(cases[3]!, null).shape,
      tapVerdict(cases[4]!, null).shape,
    ];
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});

describe('le tas déjà emporté', () => {
  /** Condition recopiée du cas 2 du moteur, à la virgule près. */
  const view = (patch: Record<string, unknown>) =>
    ({
      phase: 'pose',
      slapWinner: 1,
      pile: [],
      burnedCount: 0,
      ...patch,
    } as unknown as Parameters<typeof alreadyResolved>[0]);

  it('reconnaît la phase resolved', () => {
    expect(alreadyResolved(view({ phase: 'resolved' }), [])).toBe(true);
  });

  it('reconnaît la pose qui suit immédiatement un tas raflé', () => {
    expect(alreadyResolved(view({}), [])).toBe(true);
  });

  it('ne s’applique pas si un déclencheur est encore là', () => {
    expect(alreadyResolved(view({}), ['paire'])).toBe(false);
  });

  it('ne s’applique pas si le tas n’est pas vide', () => {
    expect(alreadyResolved(view({ pile: ['7S'] }), [])).toBe(false);
  });

  it('ne s’applique pas si des cartes ont été brûlées', () => {
    expect(alreadyResolved(view({ burnedCount: 2 }), [])).toBe(false);
  });

  it('ne s’applique pas avant le premier tas', () => {
    expect(alreadyResolved(view({ slapWinner: null }), [])).toBe(false);
  });
});

/** Garde-fou de type : le tas manipulé ici est bien fait de cartes du moteur. */
const SAMPLE: readonly Card[] = ['7S', '7H', '8D'];
describe('cohérence de type', () => {
  it('lit un tas du moteur', () => {
    expect(SAMPLE.map(rankLabel)).toEqual(['7', '7', '8']);
  });
});

describe('ce que dit la bande basse', () => {
  const view = (patch: Record<string, unknown>) =>
    ({
      phase: 'pose',
      turn: 0,
      defiSeat: null,
      myHand: ['7S'],
      eliminated: [false, false],
      options: { slapIn: true },
      ...patch,
    } as unknown as Parameters<typeof mineCallLabel>[0]);

  it('dit TAPEZ pendant la fenêtre de tap, même hors tour', () => {
    expect(mineCallLabel(view({ phase: 'tap-window', turn: 1 }), 0)).toEqual({
      text: 'Tapez !',
      variant: 'tap',
    });
  });

  it('dit Posez à son tour', () => {
    expect(mineCallLabel(view({}), 0).text).toBe('Posez');
  });

  it('dit attendez hors tour et hors fenêtre', () => {
    expect(mineCallLabel(view({ turn: 1 }), 0).text).toBe('attendez');
  });

  it('propose de revenir en tapant si éliminé et slapIn actif', () => {
    const eliminated = view({ turn: 1, eliminated: [true, false, false] });
    expect(mineCallLabel(eliminated, 0).text).toBe('Tapez pour revenir');
  });

  it('dit hors jeu si un seul joueur reste en lice (R24)', () => {
    expect(mineCallLabel(view({ turn: 1, eliminated: [true, false] }), 0).text).toBe('hors jeu');
  });

  it('dit hors jeu si éliminé sans slapIn', () => {
    const out = view({ turn: 1, eliminated: [true, false], options: { slapIn: false } });
    expect(mineCallLabel(out, 0).text).toBe('hors jeu');
  });
});

describe('le statut d’un siège (suppléance, P1-4)', () => {
  it('dit qu’un robot a pris la place, avant tout le reste', () => {
    expect(
      seatStatusLabel({ occupied: true, connected: false, standIn: true } as any),
    ).toBe('remplacé par un robot');
  });

  it('dit absent pour une coupure sans suppléance', () => {
    expect(
      seatStatusLabel({ occupied: true, connected: false, standIn: false } as any),
    ).toBe('absent');
  });

  it('ne dit rien pour un siège présent', () => {
    expect(
      seatStatusLabel({ occupied: true, connected: true, standIn: false } as any),
    ).toBeNull();
  });

  it('ne dit rien pour un siège vide ou inconnu', () => {
    expect(seatStatusLabel(undefined)).toBeNull();
  });
});

describe('seatLayout (audit table, § 4.3)', () => {
  it('assoit tout le monde autour du tas, sans en perdre un seul', () => {
    for (let n = 0; n <= 7; n++) {
      const adversaires = Array.from({ length: n }, (_, i) => i + 1);
      const { left, top, right } = seatLayout(adversaires);
      expect([...left, ...top, ...right]).toEqual(adversaires);
      expect(Math.max(left.length, right.length)).toBeLessThanOrEqual(2);
      expect(top.length).toBeLessThanOrEqual(3);
    }
  });

  it('met le joueur suivant à ma gauche, et le précédent à ma droite', () => {
    const { left, top, right } = seatLayout([1, 2, 3, 4, 5, 6, 7]);
    expect(left).toEqual([1, 2]);
    expect(top).toEqual([3, 4, 5]);
    expect(right).toEqual([6, 7]);
  });

  it('met un adversaire seul en face, deux de part et d’autre', () => {
    expect(seatLayout([1])).toEqual({ left: [], top: [1], right: [] });
    expect(seatLayout([1, 2])).toEqual({ left: [1], top: [], right: [2] });
  });
});

describe('le mot du centre (audit table, § 2.2)', () => {
  const view = (patch: Record<string, unknown>) =>
    ({
      phase: 'pose',
      turn: 1,
      defiSeat: null,
      defiRank: null,
      myHand: ['7S'],
      eliminated: [false, false],
      options: { slapIn: false },
      ...patch,
    } as unknown as Parameters<typeof centerCall>[0]);

  it('crie TAPEZ ! avec sa raison quand le déclencheur est à l’écran', () => {
    expect(centerCall(view({ phase: 'tap-window' }), [1, 2], 'Sandwich', 0)).toEqual({
      variant: 'tap',
      word: 'Tapez !',
      reason: 'Sandwich',
    });
  });

  it('ne crie rien avant que la carte du déclencheur soit visible', () => {
    expect(centerCall(view({ phase: 'tap-window' }), [], null, 0).variant).toBe('wait');
  });

  it('dit ATTENDEZ quand il n’y a rien à faire', () => {
    expect(centerCall(view({}), [], null, 0)).toMatchObject({ variant: 'wait', word: 'Attendez' });
  });

  it('dit à qui c’est de poser, défi compris', () => {
    expect(centerCall(view({ turn: 0 }), [], null, 0)).toMatchObject({ variant: 'turn', reason: 'Posez' });
    expect(
      centerCall(view({ phase: 'defi', defiSeat: 0, defiRank: 'K' }), [], null, 0),
    ).toMatchObject({ variant: 'turn', reason: 'Défi Roi' });
  });

  it('ne pousse pas un éliminé à taper s’il ne peut pas revenir', () => {
    const out = view({ phase: 'tap-window', eliminated: [true, false] });
    expect(centerCall(out, [1, 2], 'Paire', 0).variant).toBe('wait');
  });
});

describe('le verdict dit par le serveur (audit des règles, n° 10 et 11)', () => {
  const vu = (patch: Partial<Parameters<typeof verdictFromAck>[0]> = {}) => ({
    phase: 'tap-window' as const,
    armed: true,
    resolved: false,
    reactionMs: 380,
    ...patch,
  });

  it('affiche l’écart au gagnant quand on est doublé', () => {
    const v = verdictFromAck(vu(), { outcome: 'double', retard: 40, reactionMs: 352 }, false);
    expect(v).toMatchObject({ outcome: 'double', ecartMs: 40, reactionMs: 352, burns: false });
  });

  it('dit la carte brûlée d’un tap parti dans la fenêtre mais arrivé trop tard', () => {
    const v = verdictFromAck(vu(), { outcome: 'faux-tap', brule: true }, false);
    expect(v).toMatchObject({ headline: 'TROP TARD', burns: true });
  });

  it('ne montre rien pour un tap avalé par l’anti-rafale', () => {
    expect(verdictFromAck(vu({ armed: false, phase: 'pose' }), { outcome: 'ignore' }, false)).toBeNull();
  });

  it('ancien serveur : n’annonce pas de carte brûlée si aucune n’a brûlé', () => {
    const v = verdictFromAck(vu({ armed: false, phase: 'pose' }), null, false);
    expect(v?.burns).toBe(false);
  });

  it('ancien serveur : lit la brûlure dans le faux tap reçu avant l’accusé', () => {
    const v = verdictFromAck(vu(), { won: false, retard: 0 }, true);
    expect(v).toMatchObject({ headline: 'TROP TARD', burns: true });
  });

  it('ancien serveur : garde l’écart réel du doublé', () => {
    const v = verdictFromAck(vu(), { won: false, retard: 40 }, false);
    expect(v).toMatchObject({ outcome: 'double', ecartMs: 40 });
  });
});

describe('la mort subite (R24 bis)', () => {
  const view = (patch: Record<string, unknown>) =>
    ({
      phase: 'pose',
      poses: 0,
      winner: null,
      handCounts: [10, 12, 0],
      ...patch,
    } as unknown as Parameters<typeof mortSubiteLabel>[0]);

  it('se tait tant que la fin est loin', () => {
    expect(mortSubiteLabel(view({ poses: 100 }))).toBeNull();
  });
  it('prévient deux cents cartes avant, puis compte à rebours', () => {
    expect(mortSubiteLabel(view({ poses: MORT_SUBITE_POSES - 200 }))).toBe('Mort subite dans 200 cartes');
    expect(mortSubiteLabel(view({ poses: MORT_SUBITE_POSES - 2 }))).toBe('Mort subite dans 2 cartes');
    expect(mortSubiteLabel(view({ poses: MORT_SUBITE_POSES - 1 }))).toBe('Mort subite à la prochaine carte');
  });
  it('dit, à la fin, le paquet du gagnant', () => {
    expect(finParMortSubite(view({ phase: 'over', winner: 1, poses: MORT_SUBITE_POSES }))).toBe(12);
    expect(finParMortSubite(view({ phase: 'over', winner: 1, poses: 300 }))).toBeNull();
    expect(mortSubiteLabel(view({ phase: 'over', winner: 1, poses: MORT_SUBITE_POSES }))).toBeNull();
  });
});
