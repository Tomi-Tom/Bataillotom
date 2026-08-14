import type { TriggerKind, RoomOptions } from './types.js';
import { rankOf, NATURAL_RANK_ORDER, type Card } from './deck.js';

/**
 * Détecte les déclencheurs de tap actifs sur le tas visible.
 *
 * Les cartes `burned` ne participent JAMAIS (opaques, face cachée) — on les
 * ignore complètement et on ne travaille que sur `pile`. Le paramètre `burned`
 * est conservé dans la signature pour cohérence avec le spec (3.1 « Pourquoi
 * burned séparé ») et les tests, mais n'influence aucun déclencheur.
 *
 * Travaille sur les rangs, pas les enseignes.
 * L'As n'est pas circularisé : pas de suite A-7-8.
 */
export function detectTriggers(
  pile: readonly Card[],
  _burned: readonly Card[],
  options: RoomOptions,
): TriggerKind[] {
  const triggers: TriggerKind[] = [];
  const n = pile.length;
  if (n < 2) return triggers;

  const top = pile[n - 1]!;
  const topRank = rankOf(top);
  const prev = pile[n - 2]!;
  const prevRank = rankOf(prev);

  // paire (toujours actif — non piloté par une option)
  if (topRank === prevRank) triggers.push('paire');

  // sandwich (X-Y-X)
  if (options.sandwich && n >= 3) {
    const below = pile[n - 3]!;
    if (rankOf(below) === topRank) triggers.push('sandwich');
  }

  // suite (3 rangs consécutifs asc ou desc)
  if (options.suite && n >= 3) {
    const r1 = NATURAL_RANK_ORDER[rankOf(pile[n - 3]!)];
    const r2 = NATURAL_RANK_ORDER[prevRank];
    const r3 = NATURAL_RANK_ORDER[topRank];
    if (r1 !== undefined && r2 !== undefined && r3 !== undefined) {
      if (r2 - r1 === 1 && r3 - r2 === 1) triggers.push('suite');      // asc
      else if (r1 - r2 === 1 && r2 - r3 === 1) triggers.push('suite'); // desc
    }
  }

  // mariage (R-D ou D-R consécutifs)
  if (options.mariage) {
    const couple = new Set([prevRank, topRank]);
    if (couple.size === 2 && couple.has('K') && couple.has('Q')) triggers.push('mariage');
  }

  // topBottom (dessus = dessous, ≥2 cartes)
  if (options.topBottom && n >= 2) {
    if (rankOf(pile[0]!) === topRank) triggers.push('topBottom');
  }

  // quatreMemes (4 cartes consécutives même rang)
  if (options.quatreMemes && n >= 4) {
    const r3 = pile[n - 3]!;
    const r4 = pile[n - 4]!;
    if (rankOf(r4) === rankOf(r3) && rankOf(r3) === prevRank && prevRank === topRank) {
      triggers.push('quatreMemes');
    }
  }

  return triggers;
}
