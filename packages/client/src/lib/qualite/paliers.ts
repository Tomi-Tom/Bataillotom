/**
 * Les trois paliers de rendu, communs à la collection.
 *
 * Ce dossier ne dépend ni de React ni de Belotom : il est écrit pour rejoindre
 * un jour `@tombp/arcade/quality`. Les jeux lisent le palier sur la racine du
 * document (`data-palier`), jamais l'inverse.
 *
 * Un palier ne change que des effets — matière, lumière, ombres, grain —, et
 * jamais la mise en page : changer de palier ne déplace pas une carte.
 */

export type Palier = 'bas' | 'moyen' | 'haut';

/** Le choix du joueur : un palier imposé, ou l'adaptation automatique. */
export type Choix = Palier | 'auto';

export const PALIERS: readonly Palier[] = ['bas', 'moyen', 'haut'];

/** Les noms montrés au joueur. */
export const NOMS: Record<Palier, string> = {
  bas: 'Économie',
  moyen: 'Équilibré',
  haut: 'Splendide',
};

export function descendre(palier: Palier): Palier {
  return PALIERS[Math.max(0, PALIERS.indexOf(palier) - 1)]!;
}

export function monter(palier: Palier): Palier {
  return PALIERS[Math.min(PALIERS.length - 1, PALIERS.indexOf(palier) + 1)]!;
}

export function estPalier(valeur: unknown): valeur is Palier {
  return valeur === 'bas' || valeur === 'moyen' || valeur === 'haut';
}
