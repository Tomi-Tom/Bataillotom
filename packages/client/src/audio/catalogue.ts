/**
 * Les sons de la table, tels que Tom les a choisis à l'oreille (les ★ de la
 * page d'écoute, validés le 13 novembre).
 *
 * Recopié de `public/sounds/manifeste.json` (le pack livré avec ses licences)
 * pour ne pas charger un JSON de plus au premier geste : chaque moment du jeu,
 * ses prises (fichier, gain conseillé en dB) et l'écart de hauteur toléré.
 * Tous les fichiers existent en `.ogg` (Opus) et en `.m4a` (AAC, repli Safari).
 */

export type Moment =
  | 'pose'
  | 'figure'
  | 'paie'
  | 'geste'
  | 'claque'
  | 'claque-bois'
  | 'fausse-claque'
  | 'ramasse-petite'
  | 'ramasse-grosse'
  | 'elimine'
  | 'victoire'
  | 'ambiance';

export interface FicheMoment {
  /** Les prises du moment : nom de fichier sans extension, gain conseillé en dB. */
  fichiers: readonly (readonly [string, number])[];
  /** Variation aléatoire de hauteur, en pourcents (0 : son long, joué tel quel). */
  hauteurPct: number;
  /** Une boucle : sa durée exacte, en secondes (le reste est du rembourrage d'encodeur). */
  boucle?: number;
}

export const CATALOGUE: Record<Moment, FicheMoment> = {
  pose: { fichiers: [['pose-1', -4.6], ['pose-2', 1.1], ['pose-3', -0.3]], hauteurPct: 4 },
  figure: { fichiers: [['figure', 1.5]], hauteurPct: 3 },
  paie: { fichiers: [['paie-1', -5.9], ['paie-2', -6.8], ['paie-3', -1.9]], hauteurPct: 4 },
  geste: { fichiers: [['geste', -11.4]], hauteurPct: 4 },
  claque: {
    fichiers: [['claque-1', -10.9], ['claque-2', -3.1], ['claque-3', -6.5], ['claque-4', -4.2], ['claque-5', -0.4]],
    hauteurPct: 4,
  },
  'claque-bois': { fichiers: [['claque-bois', -3.1]], hauteurPct: 4 },
  'fausse-claque': { fichiers: [['fausse-claque', -3.6]], hauteurPct: 4 },
  'ramasse-petite': { fichiers: [['ramasse-petite', 0.2]], hauteurPct: 3 },
  'ramasse-grosse': { fichiers: [['ramasse-grosse', 2.0]], hauteurPct: 3 },
  elimine: { fichiers: [['elimine', -5.1]], hauteurPct: 0 },
  victoire: { fichiers: [['victoire', 2.0]], hauteurPct: 0 },
  ambiance: { fichiers: [['ambiance', -18.0]], hauteurPct: 0, boucle: 20 },
};

/**
 * Les sons qui servent dans la seconde : chargés d'abord. Le geste et la
 * claque avant tout — un réflexe sans son est un réflexe à l'aveugle.
 */
export const PRIORITAIRES: readonly Moment[] = ['geste', 'claque', 'pose', 'fausse-claque'];
