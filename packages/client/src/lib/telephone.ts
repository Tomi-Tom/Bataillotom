/**
 * Est-on sur un téléphone ?
 *
 * Un doigt et peu de place, dans l'un ou l'autre sens. Une fenêtre étroite sur
 * un ordinateur n'en est pas un : elle garde l'écran d'ordinateur, réduit.
 * C'est la seule porte entre les deux compositions d'écran.
 */

import { useEffect, useSyncExternalStore } from 'react';

export const REQUETE_TELEPHONE =
  '(pointer: coarse) and (max-width: 760px), (pointer: coarse) and (max-height: 500px)';

function requete(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(REQUETE_TELEPHONE);
}

export const estTelephone = (): boolean => requete()?.matches ?? false;

function suivre(prevenir: () => void): () => void {
  const media = requete();
  media?.addEventListener?.('change', prevenir);
  return () => media?.removeEventListener?.('change', prevenir);
}

export function useTelephone(): boolean {
  return useSyncExternalStore(suivre, estTelephone, () => false);
}

/** Publie la réponse sur la racine : la feuille `poche.css` ne vit que sous elle. */
export function useMarqueTelephone(): boolean {
  const telephone = useTelephone();
  useEffect(() => {
    const racine = document.documentElement;
    if (telephone) racine.dataset.telephone = 'true';
    else delete racine.dataset.telephone;
  }, [telephone]);
  return telephone;
}
