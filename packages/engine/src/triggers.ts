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

/**
 * Ordre d'annonce des déclencheurs, du plus remarquable au plus courant.
 *
 * Quand plusieurs déclencheurs tombent sur la même carte, c'est le plus rare
 * qu'on annonce. Sans cet ordre, « Quatre mêmes » n'était jamais annoncé : la
 * paire, toujours présente dans quatre cartes égales, passait devant.
 */
export const TRIGGER_PRIORITY: readonly TriggerKind[] = [
  'quatreMemes',
  'topBottom',
  'mariage',
  'suite',
  'sandwich',
  'paire',
];

/** Le déclencheur à annoncer parmi ceux qui tombent ensemble. */
export function primaryTrigger(triggers: readonly TriggerKind[]): TriggerKind | null {
  for (const kind of TRIGGER_PRIORITY) if (triggers.includes(kind)) return kind;
  return null;
}

/**
 * Options cochées qui ne peuvent rien changer à la partie, vu les autres.
 *
 * - **Mariage** : quand les figures paient et qu'on ne tape pas en défi, un
 *   Roi ou une Dame ouvre (ou relaie) toujours un défi, et aucun déclencheur
 *   n'est évalué pendant un défi. Roi et Dame ne peuvent donc jamais se suivre
 *   hors défi : 0 occurrence sur 6 000 parties simulées (audit du 12 nov.).
 * - **Quatre mêmes** : quatre cartes égales contiennent une paire. La fenêtre
 *   s'ouvre dès la deuxième carte ; l'option ne crée aucune fenêtre que la
 *   paire n'ouvre déjà. Elle ne change que l'annonce (voir
 *   {@link TRIGGER_PRIORITY}), quand trois fenêtres de suite ont expiré.
 *
 * Le client s'en sert pour griser l'option et dire pourquoi.
 */
export function inertOptions(options: RoomOptions): (keyof RoomOptions)[] {
  const inert: (keyof RoomOptions)[] = [];
  if (options.mariage && options.figuresPaient && !options.claqueEnDefi) inert.push('mariage');
  if (options.quatreMemes) inert.push('quatreMemes');
  return inert;
}
