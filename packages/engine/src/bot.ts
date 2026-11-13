import type { Action } from './types.js';
import type { GameView } from './views.js';
import { detectTriggers } from './triggers.js';
import { retourOuvert } from './rules.js';

/**
 * Bot simple. Décide une action depuis la vue d'un siège.
 *
 * - Pose si c'est son tour (phase pose/defi) et qu'il a des cartes.
 * - Tape quand la fenêtre est ouverte sur un déclencheur, quel qu'il soit,
 *   y compris éliminé tant que le retour en tapant est ouvert (R24, R24 bis).
 *   Le serveur décide ensuite s'il l'a **repéré** (paire presque toujours,
 *   sandwich souvent, suite une fois sur deux, selon le niveau : R37) et
 *   quand son doigt part.
 * - Sinon passe (null).
 *
 * Avant le 13 novembre, le robot ne tapait que les paires, et jamais pour
 * revenir : les chances de repérer un sandwich ou une suite (`BOT_SPOT`) ne
 * servaient à rien, et la moitié des fenêtres d'une table de robots
 * expiraient sans claque.
 *
 * `chooseAction` ne lève jamais : le serveur garde `legalMoves` comme source
 * de vérité ; le bot n'est qu'un suppléant.
 */
export function chooseAction(view: GameView, seat: number): Action | null {
  if (view.phase === 'over' || view.winner !== null) return null;
  const eliminated = view.eliminated[seat] ?? false;

  if (view.phase === 'tap-window' && detectTriggers(view.pile, [], view.options).length > 0) {
    if (!eliminated || retourOuvert(view)) return { type: 'slap' };
    return null;
  }
  if (eliminated) return null;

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
