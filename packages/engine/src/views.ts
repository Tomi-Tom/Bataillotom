import type { RoomOptions, Phase, GameState } from './types.js';
import type { Card, Rank } from './deck.js';

// `GameState` est l'état complet côté moteur ; on le re-export ici pour que les
// consommateurs de vues (tests, serveur, client) n'aient pas à dépendre
// directement de types.js. `Rank` et `Card` ne sont pas re-exportés depuis ici
// car deck.ts les exporte déjà et index.ts les propage — un double export
// lèverait TS2308 ("already exported a member named 'Rank'").
export type { GameState } from './types.js';

/** Vue projetée par siège : le seul chemin de sortie de l'état.
 *  Ne fuit jamais les mains des autres ni le contenu de burned. */
export interface GameView {
  readonly options: RoomOptions;
  readonly playerCount: number;
  readonly turn: number;
  readonly direction: number;
  readonly myHand: readonly Card[];
  readonly handCounts: readonly number[];
  readonly pile: readonly Card[];
  readonly burnedCount: number;
  readonly phase: Phase;
  readonly challenger: number | null;
  readonly defiSeat: number | null;
  readonly defiTriesLeft: number;
  readonly defiRank: Rank | null;
  readonly slapWinner: number | null;
  readonly retard: readonly number[];
  readonly eliminated: readonly boolean[];
  readonly winner: number | null;
  readonly actionCount: number;
  /** Cartes posées depuis la distribution (mort subite, R24 bis). */
  readonly poses: number;
}

/**
 * Projette l'état complet vers la vue d'un siège.
 *
 * Garanties de non-fuite :
 * - `myHand` : la main du siège demandé (vide si siège invalide).
 * - `handCounts` : compte des autres mains, jamais leur contenu.
 * - `burnedCount` : les cartes brûlées sont opaques (compte seulement).
 * - `seed` : jamais exposée (la seed ne sort jamais du moteur).
 * - `pile`, `retard`, `eliminated`, `winner` : publics (affichés à tous).
 */
export function viewFor(state: GameState, seat: number): GameView {
  const myHand = seat >= 0 && seat < state.hands.length ? state.hands[seat]! : [];
  return {
    options: state.options,
    playerCount: state.playerCount,
    turn: state.turn,
    direction: state.direction,
    myHand,
    handCounts: state.hands.map((h) => h.length),
    pile: state.pile,
    burnedCount: state.burned.length,
    phase: state.phase,
    challenger: state.challenger,
    defiSeat: state.defiSeat,
    defiTriesLeft: state.defiTriesLeft,
    defiRank: state.defiRank,
    slapWinner: state.slapWinner,
    retard: state.retard,
    eliminated: state.eliminated,
    winner: state.winner,
    actionCount: state.actionCount,
    poses: state.poses ?? 0,
  };
}
