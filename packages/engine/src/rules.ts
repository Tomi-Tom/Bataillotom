import type { GameState, LegalMove, RoomOptions } from './types.js';
import { detectTriggers } from './triggers.js';

/**
 * Mort subite (R24 bis, choix de Tom du 13 novembre) : à la 2 000ᵉ carte
 * posée, la partie s'arrête et le plus gros paquet gagne.
 *
 * Le retour en tapant défait presque chaque élimination (97 % dans les longues
 * parties du fuzz) : à huit, le nombre de joueurs en lice oscille autour de
 * quatre ou cinq au lieu de descendre, et la partie n'a plus de raison de
 * finir (à huit avec Deux jeux : médiane de huit heures, 4 % des parties
 * au-delà de 200 000 poses). Le seuil laisse intactes les parties à deux et à
 * quatre avec un jeu, et la médiane à huit (1 118 poses).
 */
export const MORT_SUBITE_POSES = 2000;

/** À partir de combien de cartes restantes la table est prévenue. */
export const MORT_SUBITE_PREAVIS = 200;

/**
 * Cartes restant à poser avant la mort subite, ou `null` tant qu'il est trop
 * tôt pour l'annoncer (plus de {@link MORT_SUBITE_PREAVIS}).
 */
export function mortSubiteDans(state: { readonly poses?: number }): number | null {
  const reste = MORT_SUBITE_POSES - (state.poses ?? 0);
  return reste > 0 && reste <= MORT_SUBITE_PREAVIS ? reste : null;
}

/**
 * Un joueur éliminé peut-il encore revenir en gagnant un tas ? Option
 * `slapIn` et au moins deux joueurs en lice (R24). Commun au moteur, aux
 * robots et au client : un bouton « Tapez pour revenir » ne ment jamais.
 */
export function retourOuvert(state: {
  readonly options: RoomOptions;
  readonly eliminated: readonly boolean[];
}): boolean {
  const actifs = state.eliminated.filter((e) => !e).length;
  return state.options.slapIn && actifs >= 2;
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
