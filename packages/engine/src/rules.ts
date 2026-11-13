import type { GameState, LegalMove, RoomOptions } from './types.js';
import { detectTriggers } from './triggers.js';

/**
 * Garde-fou de fin de partie (R24 bis) : passé ce nombre de cartes posées, les
 * éliminés ne reviennent plus en tapant.
 *
 * Le retour en tapant défait presque chaque élimination (97 % dans les longues
 * parties du fuzz) : à huit, le nombre de joueurs en lice oscille autour de
 * quatre ou cinq au lieu de descendre, et la partie n'a plus de raison de
 * finir. Mesuré (joueurs modélisés, défauts de Tom) : à huit avec Deux jeux,
 * médiane de huit heures, et 4 % des parties dépassent 200 000 poses. Fermer
 * les retours après 2 000 poses ne touche ni les parties à deux ou quatre avec
 * un jeu (aucune n'y arrive, ou presque), ni la médiane à huit (1 118 poses) ;
 * cela ramène le pire cas à 35 min avec un jeu, à 65 min avec Deux jeux à
 * huit.
 */
export const RETOURS_CLOS_APRES_POSES = 2000;

/**
 * Un joueur éliminé peut-il encore revenir en gagnant un tas ? Option
 * `slapIn`, au moins deux joueurs en lice (R24), et la partie n'a pas dépassé
 * {@link RETOURS_CLOS_APRES_POSES} cartes posées (R24 bis). Commun au moteur,
 * aux robots et au client : un bouton « Tapez pour revenir » ne ment jamais.
 */
export function retourOuvert(state: {
  readonly options: RoomOptions;
  readonly eliminated: readonly boolean[];
  readonly poses?: number;
}): boolean {
  const actifs = state.eliminated.filter((e) => !e).length;
  return state.options.slapIn && actifs >= 2 && (state.poses ?? 0) < RETOURS_CLOS_APRES_POSES;
}

/**
 * Source de vérité unique des coups jouables.
 *
 * Consommée par le client (boutons), le bot, l'autoplay.
 * Le tempo minimum est une garde serveur : legalMoves n'en sait rien.
 */
export function legalMoves(state: GameState, seat: number): LegalMove[] {
  const moves: LegalMove[] = [];
  if (state.phase === 'pose') {
    if (seat === state.turn && state.hands[seat]!.length > 0) {
      moves.push({ kind: 'pose' });
    }
  } else if (state.phase === 'defi') {
    // Pendant un défi, seul le defiSeat peut poser ; pas de tap.
    if (seat === state.defiSeat && state.hands[seat]!.length > 0) {
      moves.push({ kind: 'pose' });
    }
  } else if (state.phase === 'tap-window') {
    const triggers = detectTriggers(state.pile, state.burned, state.options);
    if (triggers.length === 0) return moves;
    const eliminated = state.eliminated[seat] ?? false;
    if (eliminated) {
      if (retourOuvert(state)) {
        moves.push({ kind: 'stand-in' });
      }
    } else {
      moves.push({ kind: 'slap' });
    }
  }

  return moves;
}
