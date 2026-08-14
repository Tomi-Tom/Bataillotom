import type { RoomOptions, GameState, Action, GameStep, GameEvent, Rng } from './types.js';
import { IllegalActionError } from './types.js';
import { createDeck, shuffleDeck, type Card, type Rank } from './deck.js';
import { detectTriggers } from './triggers.js';
import { isFigure, triesFor } from './deck.js';

export const DEFAULT_OPTIONS: RoomOptions = {
  figuresPaient: true,
  sandwich: true,
  suite: true,
  mariage: false,
  topBottom: false,
  quatreMemes: false,
  slapIn: true,
  deuxJeux: false,
};

export const OPTION_IDS: readonly (keyof RoomOptions)[] = [
  'figuresPaient',
  'sandwich',
  'suite',
  'mariage',
  'topBottom',
  'quatreMemes',
  'slapIn',
  'deuxJeux',
];

/** Normalise les options reçues du client : le serveur ne fait jamais confiance. */
export function sanitizeOptions(raw: unknown): RoomOptions {
  // On n'accepte que des enregistrements (objets non-tableaux). null, undefined,
  // tableaux, primitives → objet vide → on applique les défauts (pas d'erreur),
  // sauf si une clé fournie n'est pas un booléen (ça, c'est une erreur).
  const isRecord =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw);
  const source: Record<string, unknown> = isRecord
    ? (raw as Record<string, unknown>)
    : {};
  const options: RoomOptions = { ...DEFAULT_OPTIONS };
  for (const id of OPTION_IDS) {
    const value = source[id];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      throw new IllegalActionError(`Option « ${id} » : booléen attendu`);
    }
    options[id] = value;
  }
  return options;
}

export interface GameSetup {
  playerCount: number;
  options?: unknown;
  /** Graine optionnelle stockée pour traçabilité/rejouabilité. Le rng injecté reste la source d'aléa. */
  seed?: string;
}

/** Crée une partie. Le premier joueur est tiré au sort via le rng injecté (déterministe). */
export function createGame(setup: GameSetup, rng: Rng): GameState {
  const { playerCount } = setup;
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 8) {
    throw new IllegalActionError(`Nombre de joueurs invalide : ${String(playerCount)}`);
  }
  const options = sanitizeOptions(setup.options);
  const decks = options.deuxJeux ? 2 : 1;
  const deck = shuffleDeck(createDeck(decks), rng);

  // Distribution équitable : round-robin depuis le premier joueur.
  const hands: Card[][] = Array.from({ length: playerCount }, () => []);
  const first = rng.nextInt(playerCount);
  for (let i = 0; i < deck.length; i++) {
    const seat = (first + i) % playerCount;
    hands[seat]!.push(deck[i]!);
  }

  return {
    options,
    playerCount,
    turn: first,
    direction: 1,
    hands,
    pile: [],
    burned: [],
    phase: 'pose',
    challenger: null,
    defiSeat: null,
    defiTriesLeft: 0,
    defiRank: null,
    slapWinner: null,
    retard: new Array(playerCount).fill(0),
    eliminated: new Array(playerCount).fill(false),
    winner: null,
    seed: setup.seed ?? '',
    actionCount: 0,
  };
}
