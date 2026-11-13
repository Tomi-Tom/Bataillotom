/**
 * Le palier de rendu de la page, pour l'application.
 *
 * Une seule instance par page. Les composants lisent l'état avec `useQualite`
 * ; la feuille de style, elle, lit `data-palier` et `data-mouvement` sur la
 * racine.
 */

import { useSyncExternalStore } from 'react';

import { creerQualite, type Dependances, type EtatQualite, type Qualite } from './controleur.js';

export { CLE, creerQualite, type EtatQualite, type Mouvement } from './controleur.js';
export { estimer, GPU_FAIBLE, type Signaux } from './estimation.js';
export { descendre, monter, NOMS, PALIERS, type Choix, type Palier } from './paliers.js';
export { centile, frequence, Surveillance, verdictSonde } from './sonde.js';

let instance: Qualite | null = null;

/** L'instance de la page, créée au premier appel. */
export function qualite(dep?: Dependances): Qualite {
  instance ??= creerQualite(dep);
  return instance;
}

/** Pour les tests : oublie l'instance de la page. */
export function oublierQualite(): void {
  instance?.arreter();
  instance = null;
}

export function useQualite(): EtatQualite {
  const q = qualite();
  return useSyncExternalStore(q.abonner, q.etat, q.etat);
}
