import type { GameState, LegalMove } from './types.js';
import { detectTriggers } from './triggers.js';

/**
 * Source de vérité unique des coups jouables.
 *
 * Consommée par le client (boutons), le bot, l'autoplay.
 * Le tempo minimum est une garde serveur : legalMoves n'en sait rien.
 */
export function legalMoves(state: GameState, seat: number): LegalMove[] {
  const moves: LegalMove[] = [];
  const activeCount = state.eliminated.filter((e) => !e).length;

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
      if (state.options.slapIn && activeCount >= 2) {
        moves.push({ kind: 'stand-in' });
      }
    } else {
      moves.push({ kind: 'slap' });
    }
  }

  return moves;
}
