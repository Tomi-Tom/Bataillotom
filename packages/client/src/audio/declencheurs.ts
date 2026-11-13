/**
 * Ce qui fait du bruit, et quand.
 *
 * Deux horloges, comme pour l'image :
 *
 * - **le geste** : ma claque sonne dans le gestionnaire du `pointerdown`
 *   (`actions.ts`, juste après l'onde `pressFeedback`) — rien ne s'intercale ;
 * - **le récit** : tout le reste sonne quand la file d'affichage
 *   (`lib/display.ts`) joue le battement de l'évènement, c'est-à-dire au
 *   moment où l'écran le montre, calé sur le tempo publié par le serveur
 *   (`beat.atMs`, `beat.holdMs`). Jamais à la réception réseau : la file a
 *   souvent du retard sur le serveur, et c'est voulu.
 *
 * Tous les joueurs sonnent, pas seulement moi : on entend la table. La
 * victoire, elle, sonne à l'ouverture de l'écran de fin (`GameOver`), qui
 * paraît dès la vérité, avant la fin du récit.
 *
 * Une exception, mes propres verdicts : l'accusé de ma claque arrive souvent
 * avant le battement (la révélation du déclencheur est tenue à l'écran), et
 * c'est l'accusé qui affiche mon verdict. Mon « gagné » et ma brûlée sonnent
 * donc au premier des deux — accusé ou battement — et pas au second.
 *
 * Un récit qui s'effondre (onglet revenu, reconnexion) est appliqué d'un coup :
 * il ne sonne pas, sans quoi on entendrait toute la partie manquée en une
 * fraction de seconde.
 */

import { isFigure, PACE, rankOf, type GameEvent, type RoomOptions } from '@bataillotom/engine';

import { CARD_TRAVEL_MS } from '../anim/tokens.js';
import type { Stage } from '../lib/queue.js';
import * as sons from './bruitages.js';

/** À partir de combien de cartes une pile est « grosse » : le seuil du rebond. */
export const GROSSE_PILE = PACE.pileWonBounceFrom;

/** Ce qu'il faut savoir de la table pour choisir un son. */
export interface TableSonore {
  mySeat: number | null;
  playerCount: number;
  options: RoomOptions | null;
  /** La scène AVANT le battement : le tas qu'on voyait, le défi en cours. */
  avant: Pick<Stage, 'pile' | 'defi'>;
  /** Animations réduites : la carte est posée sans vol. */
  reduit: boolean;
  /** Horloge en millisecondes. */
  maintenant: number;
}

/** Fenêtre pendant laquelle l'accusé et le battement d'un même verdict se reconnaissent. */
const MEME_VERDICT_MS = 1500;
const verdictsJoues = new Map<string, number>();

/**
 * Vrai si ce verdict n'a pas encore sonné ; il est alors noté. Faux s'il
 * vient de sonner par l'autre chemin ; la note est alors consommée.
 */
function premierDesDeux(cle: string, maintenant: number): boolean {
  const avant = verdictsJoues.get(cle);
  if (avant !== undefined && maintenant - avant < MEME_VERDICT_MS) {
    verdictsJoues.delete(cle);
    return false;
  }
  verdictsJoues.set(cle, maintenant);
  return true;
}

/** Pour les tests. */
export function oublierVerdicts(): void {
  verdictsJoues.clear();
}

/** Mon verdict, à l'accusé de ma claque. */
export function sonDeMonVerdict(
  issue: 'gagne' | 'brule',
  mySeat: number | null,
  taillePile: number,
  maintenant: number,
): void {
  if (mySeat === null) return;
  if (issue === 'gagne') {
    if (premierDesDeux(`claque:${String(mySeat)}`, maintenant)) sons.claque(0, taillePile >= GROSSE_PILE);
  } else if (premierDesDeux(`brule:${String(mySeat)}`, maintenant)) {
    sons.fausseClaque(0);
  }
}

/** Le temps de vol d'une carte posée jusqu'au contact avec le tas, en secondes. */
export function volJusquAuContact(seat: number, table: TableSonore): number {
  if (table.reduit) return 0;
  return (seat === table.mySeat ? CARD_TRAVEL_MS : PACE.poseFlight) / 1000;
}

/** Les sons d'un battement que la file d'affichage vient de jouer. */
export function sonsDuBattement(event: GameEvent | null, table: TableSonore): void {
  if (event === null) return;
  const pan = (seat: number): number => sons.panDe(seat, table.mySeat, table.playerCount);

  switch (event.type) {
    case 'card-placed': {
      // Le son tombe au contact, pas au départ : la carte vole d'abord depuis
      // le siège de son poseur.
      const retard = volJusquAuContact(event.seat, table);
      if (table.options?.figuresPaient && isFigure(rankOf(event.card))) sons.figure(pan(event.seat), retard);
      else if (table.avant.defi !== null) sons.paie(pan(event.seat), retard);
      else sons.pose(pan(event.seat), retard);
      break;
    }
    case 'slap-resolved': {
      const mien = event.winner === table.mySeat;
      if (mien && !premierDesDeux(`claque:${String(event.winner)}`, table.maintenant)) break;
      sons.claque(pan(event.winner), table.avant.pile.length >= GROSSE_PILE);
      break;
    }
    case 'false-slap': {
      const mien = event.seat === table.mySeat;
      if (mien && !premierDesDeux(`brule:${String(event.seat)}`, table.maintenant)) break;
      sons.fausseClaque(pan(event.seat));
      break;
    }
    case 'pile-won':
      sons.ramasse(pan(event.winner), event.count >= GROSSE_PILE);
      break;
    case 'player-eliminated':
      sons.elimine(pan(event.seat));
      break;
    default:
      break;
  }
}
