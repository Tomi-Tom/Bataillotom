import { describe, it, expect } from 'vitest';
import { sanitizeOptions, DEFAULT_OPTIONS, OPTION_IDS, createGame, applyAction } from './game.js';
import { createSeededRng } from './rng.js';
import { IllegalActionError } from './types.js';
import type { GameState } from './types.js';
import { MORT_SUBITE_POSES } from './rules.js';

function twoPlayer(): GameState {
  // 2 joueurs, mains contrôlées : seat 0 = ['7S','8H'], seat 1 = ['9D','KS']
  return {
    options: DEFAULT_OPTIONS, playerCount: 2, turn: 0, direction: 1,
    hands: [['7S', '8H'], ['9D', 'KS']], pile: [], burned: [],
    phase: 'pose', challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null,
    slapWinner: null, retard: [0, 0], eliminated: [false, false], winner: null, seed: '', actionCount: 0,
  };
}

describe('sanitizeOptions', () => {
  it('applique les défauts sur objet vide', () => {
    expect(sanitizeOptions({})).toEqual(DEFAULT_OPTIONS);
  });
  it('préserve les booléens fournis', () => {
    expect(sanitizeOptions({ sandwich: false }).sandwich).toBe(false);
  });
  it('ignore les clés inconnues', () => {
    expect(sanitizeOptions({ inconnu: true, sandwich: false }).sandwich).toBe(false);
  });
  it('refuse un non-booléen', () => {
    expect(() => sanitizeOptions({ sandwich: 'oui' })).toThrow(IllegalActionError);
  });
  it('null → défauts (pas une erreur)', () => {
    expect(sanitizeOptions(null)).toEqual(DEFAULT_OPTIONS);
  });
  it('tableau → défauts (ignoré silencieusement, pas un enregistrement)', () => {
    expect(sanitizeOptions([true, false])).toEqual(DEFAULT_OPTIONS);
  });
});

describe('OPTION_IDS', () => {
  it('a 10 identifiants', () => {
    expect(OPTION_IDS.length).toBe(10);
  });
});

describe('createGame', () => {
  it('refuse playerCount < 2 ou > 8', () => {
    expect(() => createGame({ playerCount: 1 }, createSeededRng(1))).toThrow(IllegalActionError);
    expect(() => createGame({ playerCount: 9 }, createSeededRng(1))).toThrow(IllegalActionError);
  });
  it('distribue toutes les cartes (32) équitablement (±1)', () => {
    const s = createGame({ playerCount: 4 }, createSeededRng(7));
    const total = s.hands.flat().length + s.pile.length + s.burned.length;
    expect(total).toBe(32);
    const sizes = s.hands.map((h) => h.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });
  it('distribue 64 cartes si deuxJeux', () => {
    const s = createGame({ playerCount: 4, options: { deuxJeux: true } }, createSeededRng(7));
    const total = s.hands.flat().length + s.pile.length + s.burned.length;
    expect(total).toBe(64);
  });
  it('le tas et les burns sont vides au départ', () => {
    const s = createGame({ playerCount: 2 }, createSeededRng(1));
    expect(s.pile).toEqual([]);
    expect(s.burned).toEqual([]);
  });
  it('phase initiale = pose', () => {
    const s = createGame({ playerCount: 2 }, createSeededRng(1));
    expect(s.phase).toBe('pose');
  });
  it('turn est dans [0, playerCount[', () => {
    const s = createGame({ playerCount: 3 }, createSeededRng(1));
    expect(s.turn).toBeGreaterThanOrEqual(0);
    expect(s.turn).toBeLessThan(3);
  });
});

describe('applyAction pose (simple)', () => {
  it('pose la carte du dessus de la main du turn', () => {
    const step = applyAction(twoPlayer(), { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.pile).toEqual(['8H']); // dessus de ['7S','8H']
    expect(step.state.hands[0]).toEqual(['7S']);
    expect(step.events.some((e) => e.type === 'card-placed')).toBe(true);
  });
  it('avance le tour si pas de déclencheur ni figure', () => {
    const step = applyAction(twoPlayer(), { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.turn).toBe(1);
    expect(step.state.phase).toBe('pose');
  });
  it('refuse pose si pas le tour', () => {
    expect(() => applyAction(twoPlayer(), { type: 'pose' }, createSeededRng(1), 1)).toThrow(IllegalActionError);
  });
  it('refuse pose hors phase pose', () => {
    const s = { ...twoPlayer(), phase: 'tap-window' as const };
    expect(() => applyAction(s, { type: 'pose' }, createSeededRng(1), 0)).toThrow(IllegalActionError);
  });
  it('ouvre tap-window si déclencheur (paire)', () => {
    // tas a déjà '7S', seat 0 pose '7H' → paire
    const s: GameState = { ...twoPlayer(), pile: ['7S'], hands: [['7H'], ['9D', 'KS']] };
    const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.phase).toBe('tap-window');
    expect(step.events.some((e) => e.type === 'trigger-revealed')).toBe(true);
  });
});

describe('applyAction slap — tap gagnant', () => {
  it('transfère le tas au gagnant', () => {
    const s: GameState = { ...twoPlayer(), pile: ['7H', '7S'], phase: 'tap-window' as const };
    const retard = [12, 0]; // seat 1 a gagné (0 ms), seat 0 a 12 ms de retard
    const step = applyAction(s, { type: 'slap', retard }, createSeededRng(1), 1);
    expect(step.state.hands[1]).toEqual(expect.arrayContaining(['9D', 'KS', '7H', '7S']));
    expect(step.state.pile).toEqual([]);
    expect(step.state.phase).toBe('pose');
    expect(step.state.turn).toBe(1); // le gagnant entame
    expect(step.state.retard).toEqual([12, 0]); // retard écrit (B2)
    expect(step.events.some((e) => e.type === 'slap-resolved')).toBe(true);
    expect(step.events.find((e) => e.type === 'slap-resolved')).toMatchObject({ winner: 1, retard: [12, 0] });
    expect(step.events.some((e) => e.type === 'pile-won')).toBe(true);
  });
  it('refuse slap sans déclencheur actif (→ burn, pas erreur)', () => {
    const s: GameState = { ...twoPlayer(), pile: ['7S', '8H'], phase: 'tap-window' as const };
    const step = applyAction(s, { type: 'slap' }, createSeededRng(1), 0);
    expect(step.events.some((e) => e.type === 'false-slap')).toBe(true);
    expect(step.state.burned.length).toBe(1); // la carte du dessus de seat 0 est brûlée
  });
  it('refuse slap hors fenêtre quand pas de résolution en cours (→ burn)', () => {
    const s: GameState = { ...twoPlayer(), pile: ['7S', '8H'], phase: 'pose' as const };
    const step = applyAction(s, { type: 'slap' }, createSeededRng(1), 0);
    expect(step.events.some((e) => e.type === 'false-slap')).toBe(true);
  });
  it('réintègre un éliminé si slapIn (stand-in)', () => {
    // 3 joueurs, seat 0 éliminé, seats 1 et 2 actifs (activeCount=2, exigé par legalMoves/applySlap).
    const s: GameState = {
      ...twoPlayer(), playerCount: 3, pile: ['7H', '7S'], phase: 'tap-window' as const,
      hands: [[], ['9D'], ['8C']], eliminated: [true, false, false], retard: [0, 0, 0],
    };
    const step = applyAction(s, { type: 'slap' }, createSeededRng(1), 0);
    expect(step.state.eliminated[0]).toBe(false);
    expect(step.state.hands[0]!.length).toBeGreaterThan(0);
    expect(step.events.some((e) => e.type === 'slap-in')).toBe(true);
  });
  it('R24 bis — chaque carte posée compte, pose d\'office comprise ; un état sans compteur part de zéro', () => {
    const s = twoPlayer();
    expect(createGame({ playerCount: 2 }, createSeededRng(3)).poses).toBe(0);
    const un = applyAction(s, { type: 'pose' }, createSeededRng(1), 0).state;
    expect(un.poses).toBe(1);
    const deux = applyAction(un, { type: 'timeout-pose' }, createSeededRng(1)).state;
    expect(deux.poses).toBe(2);
  });
});

describe('applyAction slap — trop tard sur vrai déclencheur (pas de burn)', () => {
  it('phase resolved : enregistre le retard, ne brûle pas', () => {
    // Le tas a déjà été gagné par seat 1 (slapWinner=1), seat 0 tape trop tard.
    const s: GameState = {
      ...twoPlayer(),
      pile: [], burned: [], phase: 'resolved' as const, slapWinner: 1,
      hands: [['7S', '8H'], ['9D', 'KS']], // seat 0 a encore ses cartes (pas brûlées)
    };
    const retard = [45, 0];
    const step = applyAction(s, { type: 'slap', retard }, createSeededRng(1), 0);
    expect(step.state.burned).toEqual([]); // pas de burn
    expect(step.state.hands[0]).toEqual(['7S', '8H']); // main intacte
    expect(step.state.retard).toEqual([45, 0]); // retard enregistré (B2)
    expect(step.events.some((e) => e.type === 'slap-resolved')).toBe(true);
    expect(step.events.some((e) => e.type === 'false-slap')).toBe(false);
  });
  it('phase pose après résolution (tas vide + slapWinner) : idem, pas de burn', () => {
    const s: GameState = {
      ...twoPlayer(),
      pile: [], burned: [], phase: 'pose' as const, slapWinner: 1,
      hands: [['7S', '8H'], ['9D', 'KS']], turn: 1,
    };
    const step = applyAction(s, { type: 'slap' }, createSeededRng(1), 0);
    expect(step.state.burned).toEqual([]); // pas de burn : slapWinner posé + tas vide → trop tard, pas faux tap
  });
  it('phase pose SANS slapWinner et SANS déclencheur : faux tap → burn', () => {
    const s: GameState = {
      ...twoPlayer(),
      pile: ['7S', '8H'], burned: [], phase: 'pose' as const, slapWinner: null,
      hands: [['7S', '8H'], ['9D', 'KS']],
    };
    const step = applyAction(s, { type: 'slap' }, createSeededRng(1), 0);
    expect(step.events.some((e) => e.type === 'false-slap')).toBe(true);
    expect(step.state.burned.length).toBe(1);
  });
});

describe('applyAction timeout-pose', () => {
  it('pose automatiquement pour le joueur courant', () => {
    const step = applyAction(twoPlayer(), { type: 'timeout-pose' }, createSeededRng(1));
    expect(step.state.pile.length).toBe(1);
  });
});

describe('applyAction timeout-defi', () => {
  it('le challenger ramasse le tas', () => {
    const s: GameState = { ...twoPlayer(), pile: ['AS'], phase: 'defi' as const,
      challenger: 0, defiSeat: 1, defiTriesLeft: 4, defiRank: 'A',
      hands: [['7S', '8H'], ['9D', 'KS']] };
    const step = applyAction(s, { type: 'timeout-defi' }, createSeededRng(1));
    expect(step.state.hands[0]).toEqual(expect.arrayContaining(['7S', '8H', 'AS']));
    expect(step.state.pile).toEqual([]);
    expect(step.events.some((e) => e.type === 'defi-failed')).toBe(true);
  });
});

describe('applyAction forfait', () => {
  it('termine la partie, le présent gagne', () => {
    const step = applyAction(twoPlayer(), { type: 'forfait', seat: 0 }, createSeededRng(1));
    expect(step.state.phase).toBe('over');
    expect(step.state.winner).toBe(1);
  });
});

describe('R13 — les cartes gagnées vont au fond de la main', () => {
  /**
   * Le dessus de la main est la FIN du tableau : `doPose` joue
   * `hand[hand.length - 1]`. Un tas ramassé qui atterrirait là serait reposé au
   * coup suivant, et le même valet reviendrait indéfiniment. Ce test fige le
   * sens du ramassage pour que personne ne l'inverse par mégarde.
   */
  it('le ramassage ne change pas la carte que le gagnant posera ensuite', () => {
    const rng = createSeededRng(1234);
    const fresh = createGame({ playerCount: 2, options: {} }, rng);

    // Une paire sur le tas : la fenêtre de tap est ouverte et le tap paie.
    // Une carte est une chaîne « rang + couleur » : deux 7 forment la paire.
    const pile = ['7H', '7S'] as GameState['pile'];

    const mine = fresh.hands[0] ?? [];
    const nextUp = mine[mine.length - 1];

    const armed: GameState = { ...fresh, pile, phase: 'tap-window' };
    const after = applyAction(armed, { type: 'slap' }, rng, 0);
    const hand = after.state.hands[0] ?? [];

    // La main a grossi du tas, et la prochaine carte à poser n'a pas changé.
    expect(hand.length).toBe(mine.length + pile.length);
    expect(hand[hand.length - 1]).toEqual(nextUp);
    // Les cartes ramassées sont bien au fond, donc jouées en dernier.
    expect(hand.slice(0, pile.length)).toEqual(pile);
  });
});

describe('R24 bis — mort subite à la 2 000ᵉ carte posée', () => {
  /** Trois joueurs, seat 0 au tour, à une carte du seuil. */
  function auSeuil(hands: string[][], patch: Partial<GameState> = {}): GameState {
    return {
      ...twoPlayer(), playerCount: 3, hands, retard: [0, 0, 0], eliminated: hands.map((h) => h.length === 0),
      pile: ['9C'], burned: ['8S', '8D'], poses: MORT_SUBITE_POSES - 1, ...patch,
    } as GameState;
  }

  it('la carte qui atteint le seuil termine la partie : le plus gros paquet gagne', () => {
    const s = auSeuil([['7S', '10H'], ['9D', 'KS', 'QH', '8C'], ['7C']]);
    const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.phase).toBe('over');
    expect(step.state.winner).toBe(1);
    expect(step.state.poses).toBe(MORT_SUBITE_POSES);
    expect(step.events.map((e) => e.type)).toEqual(['card-placed', 'mort-subite', 'game-over']);
    expect(step.events[1]).toEqual({ type: 'mort-subite', winner: 1, counts: [1, 4, 1], tied: false });
  });

  it('une carte plus tôt, rien ne change', () => {
    const s = auSeuil([['7S', '10H'], ['9D', 'KS', 'QH', '8C'], ['7C']], { poses: MORT_SUBITE_POSES - 2 });
    const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.phase).toBe('pose');
    expect(step.events.some((e) => e.type === 'mort-subite')).toBe(false);
  });

  it('passe avant le déclencheur ou le défi que la carte aurait ouvert', () => {
    // 9 sur 9 : une paire ; et un As aurait ouvert un défi.
    for (const top of ['9S', 'AS']) {
      const s = auSeuil([['8H', top], ['9D', 'KS', 'QH'], ['7C']]);
      const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0);
      expect(step.state.phase).toBe('over');
      expect(step.state.winner).toBe(1);
      expect(step.events.some((e) => e.type === 'trigger-revealed' || e.type === 'defi-started')).toBe(false);
    }
  });

  it('la pose d\'office compte aussi', () => {
    const s = auSeuil([['7S', '10H'], ['9D', 'KS', 'QH', '8C'], ['7C']]);
    const step = applyAction(s, { type: 'timeout-pose' }, createSeededRng(1));
    expect(step.state.phase).toBe('over');
    expect(step.state.winner).toBe(1);
  });

  it('à égalité, le sort départage — le même générateur, le même gagnant', () => {
    // Après la pose, seat 0 garde 2 cartes, seat 1 et seat 2 en ont 2 : trois ex aequo.
    const s = auSeuil([['7S', '10H', '9H'], ['9D', 'KS'], ['7C', '8C']]);
    const gagnants = new Set<number>();
    for (let graine = 1; graine <= 40; graine++) {
      const a = applyAction(s, { type: 'pose' }, createSeededRng(graine), 0);
      const b = applyAction(s, { type: 'pose' }, createSeededRng(graine), 0);
      expect(a.state.winner).toBe(b.state.winner);
      expect(a.events[1]).toMatchObject({ type: 'mort-subite', tied: true, counts: [2, 2, 2] });
      gagnants.add(a.state.winner!);
    }
    expect([...gagnants].sort()).toEqual([0, 1, 2]);
  });

  it('un éliminé sans carte ne gagne jamais', () => {
    const s = auSeuil([['7S', '10H'], [], ['7C', '8C', '9C']]);
    const step = applyAction(s, { type: 'pose' }, createSeededRng(1), 0);
    expect(step.state.winner).toBe(2);
  });
});
