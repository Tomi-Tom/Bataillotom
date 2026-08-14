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
