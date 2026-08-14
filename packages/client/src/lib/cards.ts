/**
 * Présentation des cartes : chemins d'assets webp.
 *
 * Les assets proviennent de Belotom et suivent la convention `${Card}.webp`
 * (rang puis enseigne, ex. `7S.webp`, `10H.webp`, `AH.webp`). Le type `Card` du
 * moteur est déjà au format `${Rank}${Suit}`, donc le chemin est direct.
 *
 * Le thème `classic` (enseignes rouges/noires) est le défaut. Le thème `four`
 * (quatre couleurs) existe aussi dans `public/cards/four/` mais n'est pas
 * activé ici — la bataille corse se joue sur la lecture des paires, le thème
 * classic suffit.
 */

import { rankOf, suitOf, type Card, type Rank, type Suit } from '@bataillotom/engine';

export type CardTheme = 'classic' | 'four';

const DEFAULT_THEME: CardTheme = 'classic';

/** Rangs tels qu'ils s'écrivent en français sur la carte. */
const RANK_LABELS: Record<Rank, string> = {
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '10',
  J: 'V',
  Q: 'D',
  K: 'R',
  A: 'A',
};

const RANK_NAMES: Record<Rank, string> = {
  '7': 'Sept',
  '8': 'Huit',
  '9': 'Neuf',
  '10': 'Dix',
  J: 'Valet',
  Q: 'Dame',
  K: 'Roi',
  A: 'As',
};

const SUIT_NAMES: Record<Suit, string> = {
  S: 'Pique',
  H: 'Cœur',
  D: 'Carreau',
  C: 'Trèfle',
};

const SUIT_SYMBOLS: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

/** Libellé court du rang (V/D/R/A). */
export function rankLabel(card: Card): string {
  return RANK_LABELS[rankOf(card)];
}

/** Symbole de l'enseigne. */
export function suitSymbol(card: Card): string {
  return SUIT_SYMBOLS[suitOf(card)];
}

/** Description complète pour les lecteurs d'écran (« As de Pique »). */
export function cardName(card: Card): string {
  return `${RANK_NAMES[rankOf(card)]} de ${SUIT_NAMES[suitOf(card)]}`;
}

/**
 * URL de l'asset webp d'une carte.
 *
 * Les fichiers réels dans `public/cards/classic/` sont nommés `${Card}.webp`
 * (ex. `7S.webp`, `10H.webp`, `AH.webp`) — vérifié au listing du dossier.
 */
export function cardUrl(card: Card, theme: CardTheme = DEFAULT_THEME): string {
  return `/cards/${theme}/${card}.webp`;
}

/**
 * Dos de carte.
 *
 * Aucun `back.webp` n'existe dans les assets Belotom : on dessine un dos
 * générique en CSS (voir `.card-back` dans styles.css) plutôt que de charger
 * une image absente. Cette constante est gardée pour d'éventuels futurs
 * assets, mais l'UI utilise la classe CSS pour le dos.
 */
export const CARD_BACK_URL = '/cards/classic/back.webp';

/** Précharge le jeu courant pour éviter tout pop visuel pendant la partie. */
export function preloadDeck(cards: readonly Card[], theme: CardTheme = DEFAULT_THEME): void {
  for (const card of cards) {
    const image = new Image();
    image.src = cardUrl(card, theme);
  }
}
