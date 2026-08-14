/** Cartes et ordres de la bataille corse. */

export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Suit = (typeof SUITS)[number];

/** Rangs dans l'ordre naturel de la bataille corse (pour les suites). */
export const RANKS = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
export type Rank = (typeof RANKS)[number];

/** Identifiant compact : rang puis couleur (AS, 10H, JC…). Compatible assets Belotom. */
export type Card = `${Rank}${Suit}`;

/** Ordre naturel pour les suites : 7 < 8 < 9 < 10 < V < D < R < A. */
export const NATURAL_RANK_ORDER: Record<Rank, number> = {
  '7': 1,
  '8': 2,
  '9': 3,
  '10': 4,
  J: 5,
  Q: 6,
  K: 7,
  A: 8,
};

/** Le jeu complet de 32 cartes, ordre stable. */
export const DECK: readonly Card[] = SUITS.flatMap((suit) =>
  RANKS.map((rank) => `${rank}${suit}` as Card),
);

export function suitOf(card: Card): Suit {
  return card[card.length - 1] as Suit;
}

export function rankOf(card: Card): Rank {
  return card.slice(0, -1) as Rank;
}

/** Une figure (J/Q/K/A) lance le défi si figuresPaient est actif. */
export function isFigure(rank: Rank): boolean {
  return rank === 'J' || rank === 'Q' || rank === 'K' || rank === 'A';
}

/**
 * Tentatives accordées au joueur suivant : As=4, R=3, D=2, V=1, autres=0.
 * Règle canonique : Joker=5 si deux jeux — mais le Joker n'existe pas en v1
 * (spec 1.4 hors périmètre, pas d'asset). Le type `Rank` est un union fermé
 * sans 'Joker', donc pas de case défensif ici. Si on ajoute le Joker plus tard,
 * ajouter 'Joker' à RANKS + un case 'Joker': return 5.
 */
export function triesFor(rank: Rank): number {
  switch (rank) {
    case 'A': return 4;
    case 'K': return 3;
    case 'Q': return 2;
    case 'J': return 1;
    default: return 0;
  }
}

/** Paquet mélangé : n copies de DECK (n=1 ou 2). */
export function createDeck(decks: number): Card[] {
  const cards: Card[] = [];
  for (let i = 0; i < decks; i++) cards.push(...DECK);
  return cards;
}

/** Mélange Fisher-Yates avec rng injecté (déterministe à graine fixée). */
export function shuffleDeck(deck: readonly Card[], rng: { nextInt(max: number): number }): Card[] {
  const out = [...deck];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.nextInt(i + 1);
    const tmp = out[i];
    out[i] = out[j]!;
    out[j] = tmp!;
  }
  return out;
}
