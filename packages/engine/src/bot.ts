import type { Action } from './types.js';
import type { GameView } from './views.js';
import { rankOf } from './deck.js';

/**
 * Bot simple. Décide une action depuis la vue d'un siège.
 *
 * Stratégie (B7 — imports de types seuls) :
 * - Pose si c'est son tour (phase pose/defi) et qu'il a des cartes.
 * - Slap si une paire est visible sur le dessus du tas (déclencheur évident).
 *   Le bot est prudent : il ne tape que sur les paires (déclencheur toujours
 *   actif, non piloté par une option) — pas sur sandwich/suite/mariage, qui
 *   demanderaient de recompute avec les options et resteraient fragiles.
 * - Sinon passe (null).
 *
 * `chooseAction` ne lève jamais : le serveur garde `legalMoves` comme source
 * de vérité ; le bot n'est qu'un suppléant.
 */
export function chooseAction(view: GameView, seat: number): Action | null {
  if (view.phase === 'over' || view.winner !== null) return null;
  if (view.eliminated[seat] ?? false) return null;

  // Slap sur paire visible (top 2 du tas). La paire est le déclencheur le plus
  // évident et ne dépend d'aucune option — le bot ne se trompe pas dessus.
  if (view.phase === 'tap-window' && view.pile.length >= 2) {
    const top = view.pile[view.pile.length - 1]!;
    const prev = view.pile[view.pile.length - 2]!;
    if (rankOf(top) === rankOf(prev)) {
      return { type: 'slap' };
    }
  }

  // Pose si c'est son tour (phase pose ou defi) et qu'il a des cartes.
  if (
    view.turn === seat &&
    (view.phase === 'pose' || view.phase === 'defi') &&
    view.myHand.length > 0
  ) {
    return { type: 'pose' };
  }

  return null;
}
