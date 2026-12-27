import { describe, expect, it } from 'vitest';

import {
  DEFAULT_OPTIONS,
  PACE,
  POSE_MS,
  TEMPO_MIN_MS,
  createGame,
  createSeededRng,
  type Card,
  type GameState,
} from '@bataillotom/engine';

import { GRACE_FERMETURE_MS, RASSEMBLER_MS, creerArbitre, type Horloge, type Pas, type VerdictLocal } from './arbitre.js';

/** Une horloge qu'on avance à la main. */
function fausseHorloge() {
  let t = 1000;
  let taches: { a: number; faire: () => void }[] = [];
  const horloge: Horloge = {
    maintenant: () => t,
    apres(ms, faire) {
      const tache = { a: t + ms, faire };
      taches.push(tache);
      return () => {
        taches = taches.filter((x) => x !== tache);
      };
    },
  };
  const avancer = (ms: number): void => {
    const fin = t + ms;
    for (;;) {
      const suivante = taches.filter((x) => x.a <= fin).sort((a, b) => a.a - b.a)[0];
      if (suivante === undefined) break;
      taches = taches.filter((x) => x !== suivante);
      t = Math.max(t, suivante.a);
      suivante.faire();
    }
    t = fin;
  };
  return { horloge, avancer };
}

function etat(mains: Card[][], patch: Partial<GameState> = {}): GameState {
  return {
    ...createGame({ playerCount: mains.length, options: DEFAULT_OPTIONS, seed: '7' }, createSeededRng(7)),
    turn: 0,
    hands: mains,
    ...patch,
  };
}

function partie(initial: GameState, hasard = () => 0.5) {
  const h = fausseHorloge();
  const pas: Pas[] = [];
  const verdicts: [number, VerdictLocal][] = [];
  const reprises: (number | null)[] = [];
  const a = creerArbitre(
    initial,
    h.horloge,
    {
      pas: (p) => pas.push(p),
      verdict: (seat, v) => verdicts.push([seat, v]),
      reprise: (_, ms) => reprises.push(ms),
    },
    hasard,
  );
  a.reprendre();
  return { a, pas, verdicts, reprises, avancer: h.avancer, t: h.horloge.maintenant };
}

/** Deux 7 à venir coup sur coup : le second ouvre la fenêtre. */
const PAIRE: Card[][] = [
  ['8S', '9S', '7S'],
  ['8H', '10H', '7H'],
  ['9D', '10D', '8D'],
];

function ouvrirLaPaire(hasard?: () => number) {
  const p = partie(etat(PAIRE), hasard);
  p.a.poser(0);
  p.avancer(POSE_MS);
  p.a.poser(1);
  expect(p.a.etat().phase).toBe('tap-window');
  return p;
}

describe('L’arbitre d’un seul téléphone : qui a tapé le premier', () => {
  it('juge à l’horodatage des doigts, pas à l’ordre d’arrivée', () => {
    const p = ouvrirLaPaire();
    p.avancer(300);
    p.a.frapper(2, p.t());
    p.avancer(10);
    p.a.frapper(0, p.t() - 22);
    p.avancer(RASSEMBLER_MS);
    expect(p.a.etat().slapWinner).toBe(0);
    expect(p.verdicts).toEqual([
      [0, { genre: 'gagne', reaction: 288 }],
      [2, { genre: 'double', ecart: 12 }],
    ]);
  });

  it('départage au sort deux doigts posés au même instant', () => {
    for (const [tirage, gagnant] of [[[0.9, 0.1], 2], [[0.1, 0.9], 0]] as const) {
      const suite = [...tirage];
      const p = ouvrirLaPaire(() => suite.shift() ?? 0);
      p.avancer(300);
      p.a.frapper(0, p.t());
      p.a.frapper(2, p.t());
      p.avancer(RASSEMBLER_MS);
      expect(p.a.etat().slapWinner).toBe(gagnant);
    }
  });

  it('ne compte qu’une frappe par joueur, même s’il martèle', () => {
    const p = ouvrirLaPaire();
    p.avancer(300);
    p.a.frapper(1, p.t());
    p.a.frapper(1, p.t() + 5);
    p.avancer(RASSEMBLER_MS);
    expect(p.verdicts).toEqual([[1, { genre: 'gagne', reaction: 300 }]]);
  });

  it('un doigt posé juste avant la fermeture est jugé quand même', () => {
    const p = ouvrirLaPaire();
    const duree = p.pas.at(-1)!.fenetreMs!;
    expect(duree).toBe(POSE_MS + PACE.tapWindowPaire);
    p.avancer(duree - 5);
    p.a.frapper(2, p.t());
    p.avancer(RASSEMBLER_MS + 5);
    expect(p.a.etat().slapWinner).toBe(2);
  });
});

describe('L’arbitre d’un seul téléphone : ce qui coûte, et ce qui ne coûte rien', () => {
  it('être battu de peu ou de beaucoup ne brûle aucune carte', () => {
    const p = ouvrirLaPaire();
    p.avancer(300);
    p.a.frapper(0, p.t());
    p.avancer(180);
    p.a.frapper(2, p.t());
    expect(p.verdicts.at(-1)).toEqual([2, { genre: 'double', ecart: 180 }]);
    expect(p.a.etat().burned).toHaveLength(0);
    expect(p.a.etat().hands[2]).toHaveLength(3);
  });

  it('taper juste après la fermeture non plus', () => {
    const p = ouvrirLaPaire();
    p.avancer(p.pas.at(-1)!.fenetreMs!);
    expect(p.a.etat().phase).not.toBe('tap-window');
    p.avancer(GRACE_FERMETURE_MS - 50);
    p.a.frapper(2, p.t());
    expect(p.verdicts).toEqual([[2, { genre: 'trop-tard' }]]);
    expect(p.a.etat().burned).toHaveLength(0);
  });

  it('taper pour rien brûle une carte, une seule pour une main crispée', () => {
    const p = partie(etat(PAIRE));
    p.a.poser(0);
    p.avancer(500);
    p.a.frapper(2, p.t());
    p.avancer(100);
    p.a.frapper(2, p.t());
    expect(p.verdicts).toEqual([[2, { genre: 'faux', elimine: false }]]);
    expect(p.a.etat().burned).toEqual(['8D']);
  });
});

describe('L’arbitre d’un seul téléphone : poser', () => {
  it('refuse la carte de celui dont ce n’est pas le tour', () => {
    const p = partie(etat(PAIRE));
    expect(p.a.poser(1)).toBe(false);
    expect(p.a.etat().pile).toHaveLength(0);
  });

  it('garde la carte lancée trop tôt : elle part quand le tas est calme', () => {
    const p = ouvrirLaPaire();
    p.avancer(300);
    p.a.frapper(1, p.t());
    p.avancer(RASSEMBLER_MS);
    expect(p.a.etat().turn).toBe(1);
    expect(p.a.poser(1)).toBe(true);
    expect(p.a.poser(1)).toBe(true);
    expect(p.a.etat().pile).toHaveLength(0);
    p.avancer(PACE.verdictIn + PACE.pileWonMax);
    expect(p.a.etat().pile).toHaveLength(1);
  });

  it('n’attend jamais personne : aucune carte ne part toute seule', () => {
    const p = partie(etat(PAIRE));
    p.avancer(120_000);
    expect(p.pas).toHaveLength(0);
  });
});

describe('L’arbitre d’un seul téléphone : la pause', () => {
  it('n’écoute plus personne, et rouvre la fenêtre entière au retour', () => {
    const p = ouvrirLaPaire();
    p.avancer(700);
    p.a.pause();
    p.a.frapper(0, p.t());
    p.avancer(60_000);
    expect(p.a.etat().phase).toBe('tap-window');
    expect(p.verdicts).toHaveLength(0);
    p.a.reprendre();
    expect(p.reprises.at(-1)).toBe(POSE_MS + PACE.tapWindowPaire);
    p.avancer(1000);
    p.a.frapper(0, p.t());
    p.avancer(RASSEMBLER_MS);
    expect(p.a.etat().slapWinner).toBe(0);
    // La paire se voyait pendant la pause : pas de record de réflexe.
    expect(p.verdicts.at(-1)).toEqual([0, { genre: 'gagne', reaction: null }]);
  });

  it('juge d’abord les doigts déjà posés', () => {
    const p = ouvrirLaPaire();
    p.avancer(200);
    p.a.frapper(2, p.t());
    p.a.pause();
    expect(p.a.etat().slapWinner).toBe(2);
  });
});

describe('L’arbitre d’un seul téléphone : des parties entières', () => {
  it.each([2, 3, 4])('à %i, mille coups ne bloquent jamais et ne perdent aucune carte', (n) => {
    for (let graine = 1; graine <= 12; graine++) {
      const des = createSeededRng(graine * 97);
      const p = partie(createGame({ playerCount: n, options: DEFAULT_OPTIONS, seed: String(graine) }, createSeededRng(graine)));
      let coups = 0;
      while (p.a.etat().phase !== 'over' && coups < 6000) {
        coups++;
        const e = p.a.etat();
        if (e.phase === 'tap-window') {
          p.avancer(150 + des.nextInt(400));
          for (let s = 0; s < n; s++) if (des.nextInt(3) > 0) p.a.frapper(s, p.t() + des.nextInt(20));
          p.avancer(des.nextInt(2) === 0 ? 2500 : 60);
        } else {
          p.a.poser(e.turn);
          p.avancer(100 + des.nextInt(500));
          if (des.nextInt(40) === 0) p.a.frapper(des.nextInt(n), p.t());
        }
        const f = p.a.etat();
        expect([...f.hands.flat(), ...f.pile, ...f.burned]).toHaveLength(32);
      }
      expect(p.a.etat().phase).toBe('over');
    }
  });
});
