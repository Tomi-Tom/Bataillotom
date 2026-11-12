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
  const params = new URLSearchParams(search);
  if (params.get('audit-table') !== '1') return;
  const tas = Number.parseInt(params.get('tas') ?? '', 10);
  const view: GameView =
    Number.isFinite(tas) && tas > 2 ? { ...FIXTURE_VIEW, pile: pileDe(tas) } : FIXTURE_VIEW;
  useStore.setState({
    seat: 0,
    seatLive: true,
    roomCode: 'AUDT',
    myName: 'Tom',
    seats: [],
  });
  display.settle(view);
}
