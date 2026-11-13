/**
 * Sème un état de table pour l'audit visuel local (mobile ou Playwright),
 * sans passer par un second joueur ni par le réseau.
 *
 * Le salon exige deux joueurs prêts pour démarrer : un automate qui ne sait
 * que cliquer n'atteint jamais l'écran de table, et c'est pourtant l'écran
 * qu'il faut mesurer — c'est là que le jeu se joue. La graine court-circuite
 * le réseau et pousse une vue de fixture directement dans le magasin.
 *
 * **N'existe qu'en développement.** `import.meta.env.DEV` vaut `false` au
 * build de production, et Vite retire alors la branche entière : rien de tout
 * ceci ne part en ligne, et aucune adresse publique ne peut fabriquer une
 * table qui n'existe pas côté serveur.
 */

import { DEFAULT_OPTIONS, type Card, type GameView } from '@bataillotom/engine';

import { display } from './display.js';
import { useStore } from './store.js';

/**
 * La fixture : une fenêtre de tap ouverte sur une paire de 7, à trois joueurs.
 *
 * C'est le pire cas d'affichage et le moment le plus intéressant du jeu : le
 * tas porte de quoi montrer sa tranche, la bande basse dit TAPEZ, et les trois
 * bandeaux de siège sont occupés.
 */
const FIXTURE_VIEW: GameView = {
  options: DEFAULT_OPTIONS,
  playerCount: 3,
  turn: 1,
  direction: 1,
  myHand: ['7S', '8H', '9D', 'KC', 'AH'],
  handCounts: [5, 4, 6],
  pile: ['7H', '7D'],
  burnedCount: 1,
  phase: 'tap-window',
  challenger: null,
  defiSeat: null,
  defiTriesLeft: 0,
  defiRank: null,
  slapWinner: null,
  retard: [],
  eliminated: [false, false, false],
  winner: null,
  actionCount: 12,
  poses: 12,
};

/** Le tas de la fixture, allongé à la demande : `?tas=18` pour le pire cas. */
function pileDe(taille: number): readonly Card[] {
  const roue: Card[] = ['8S', '9H', '10D', 'JC', 'QS', 'KH', 'AD', '7C'];
  const cartes: Card[] = [];
  for (let i = 0; i < Math.max(0, taille - 2); i += 1) cartes.push(roue[i % roue.length]!);
  // Les deux dernières font la paire : c'est elle qui ouvre la fenêtre de tap.
  return [...cartes, '7H', '7D'];
}

export function seedFromQuery(search: string): void {
  if (!import.meta.env.DEV) return;
  // Le magasin, lisible par les scripts d'audit (développement seulement).
  if (typeof window !== 'undefined') {
    (window as unknown as { __bataillotom?: typeof useStore }).__bataillotom = useStore;
  }
  const params = new URLSearchParams(search);
  if (params.get('audit-table') !== '1') return;
  const tas = Number.parseInt(params.get('tas') ?? '', 10);
  let view: GameView =
    Number.isFinite(tas) && tas > 2 ? { ...FIXTURE_VIEW, pile: pileDe(tas) } : FIXTURE_VIEW;
  // `?joueurs=8` : la table pleine, pour mesurer la place des sièges.
  const joueurs = Number.parseInt(params.get('joueurs') ?? '', 10);
  if (Number.isFinite(joueurs) && joueurs >= 2 && joueurs <= 8) {
    view = {
      ...view,
      playerCount: joueurs,
      turn: joueurs - 1,
      handCounts: Array.from({ length: joueurs }, (_, i) => 5 + ((i * 3) % 7)),
      eliminated: Array.from({ length: joueurs }, () => false),
    };
  }
  // `?defi=K` : un défi de Roi en cours, auquel le dernier siège doit répondre.
  const defi = params.get('defi');
  if (defi === 'A' || defi === 'K' || defi === 'Q' || defi === 'J') {
    const figure = `${defi}S` as Card;
    view = {
      ...view,
      phase: 'defi',
      pile: [...view.pile.slice(0, -2), figure, '8D'],
      challenger: 0,
      defiSeat: view.playerCount - 1,
      defiRank: defi,
      defiTriesLeft: defi === 'A' ? 3 : defi === 'K' ? 2 : 1,
    };
  }
  // `?poses=1880` : la partie approche de la mort subite (R24 bis).
  const poses = Number.parseInt(params.get('poses') ?? '', 10);
  if (Number.isFinite(poses) && poses >= 0) view = { ...view, poses, actionCount: poses };
  useStore.setState({
    seat: 0,
    seatLive: true,
    roomCode: 'AUDT',
    myName: 'Tom',
    seats: Array.from({ length: view.playerCount }, (_, seat) => ({
      seat,
      name: seat === 0 ? 'Tom' : ['', 'Ginette', 'Marcel', 'Lulu', 'Bernadette', 'Jean-Pierre', 'Odile', 'Raymond'][seat] ?? '',
      occupied: true,
      ready: true,
      connected: true,
      isBot: seat > 3,
      standIn: false,
      disconnectedUntil: null,
    })),
  });
  display.settle(view);
}
