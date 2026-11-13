/**
 * L'ambiance : un feu de cheminée, en boucle, très bas.
 *
 * **Coupée par défaut** : la bataille corse est un jeu de réflexe, et l'oreille
 * y travaille (le son du tas qui prend une carte est une aide au réflexe). Qui
 * veut le feu l'allume ; le réglage se mémorise par appareil. Allumée, elle
 * reste à peine perceptible (−18 dB sous un fichier déjà à −30 LUFS, une
 * quinzaine de dB sous les cartes), et le volume de la collection s'y applique
 * comme au reste : couper le son la coupe aussi.
 */

import { useEffect, useSyncExternalStore } from 'react';

import { ambiance } from './bruitages.js';

export const CLE_AMBIANCE = 'bataillotom.ambiance';

const abonnes = new Set<() => void>();

export function lireAmbiance(): boolean {
  try {
    return globalThis.localStorage?.getItem(CLE_AMBIANCE) === 'oui';
  } catch {
    return false;
  }
}

export function ecrireAmbiance(active: boolean): void {
  try {
    globalThis.localStorage?.setItem(CLE_AMBIANCE, active ? 'oui' : 'non');
  } catch {
    /* stockage refusé : le réglage vaut pour la session */
  }
  for (const abonne of abonnes) abonne();
}

function abonner(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

/** Le réglage, et de quoi le changer. */
export function useReglageAmbiance(): [boolean, (active: boolean) => void] {
  const active = useSyncExternalStore(abonner, lireAmbiance, () => false);
  return [active, ecrireAmbiance];
}

/**
 * Fait tourner l'ambiance tant que le réglage le permet et que l'onglet est
 * visible.
 */
export function useAmbiance(): void {
  const [active] = useReglageAmbiance();
  useEffect(() => {
    const appliquer = (): void => ambiance(active && !document.hidden);
    appliquer();
    document.addEventListener('visibilitychange', appliquer);
    return () => {
      document.removeEventListener('visibilitychange', appliquer);
      ambiance(false);
    };
  }, [active]);
}
